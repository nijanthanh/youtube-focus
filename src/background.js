// Service worker: owns all state and is the only code that calls Jev.
import { checkKey, checkTopic, classifyVideos, JevError, MODEL } from './jev.js';
import { appendEntry, buildEntry, createTracker } from './activity-log.js';

const GATE_RULE_ID = 1;
const local = chrome.storage.local;
const session = chrome.storage.session;

async function getState() {
  const { apiKey, focusOn } = await local.get(['apiKey', 'focusOn']);
  const { topic } = await session.get('topic');
  return { hasKey: !!apiKey, focusOn: !!focusOn, topic: topic ?? null };
}

// Focus on and no topic: send top-level youtube.com navigations to the gate.
async function syncGateRule() {
  const { focusOn, topic } = await getState();
  const addRules = [];
  if (focusOn && !topic) {
    const gate = chrome.runtime.getURL('src/gate.html');
    addRules.push({
      id: GATE_RULE_ID,
      priority: 1,
      action: { type: 'redirect', redirect: { regexSubstitution: `${gate}?next=\\1` } },
      condition: {
        regexFilter: '^(https?://([a-z0-9-]+\\.)?youtube\\.com/.*)$',
        resourceTypes: ['main_frame'],
      },
    });
  }
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [GATE_RULE_ID], addRules });
}

async function broadcast() {
  const state = await getState();
  const tabs = await chrome.tabs.query({ url: '*://*.youtube.com/*' });
  for (const t of tabs) chrome.tabs.sendMessage(t.id, { type: 'stateChanged', state }).catch(() => {});
  return state;
}

async function changed() {
  await syncGateRule();
  return broadcast();
}

const errInfo = (e) => ({ error: e.message, status: e instanceof JevError ? e.status : 0 });

// Runs one logical Jev call and records it (request, response, latency, errors) in the activity log.
// Logging never changes the outcome: the result or error is passed through untouched.
async function logged(meta, run) {
  const tracker = createTracker();
  let error = null;
  try {
    return await run({ fetchImpl: tracker.fetch });
  } catch (e) {
    error = e;
    throw e;
  } finally {
    tracker.finish();
    if (tracker.attempts > 0) await appendEntry(buildEntry({
      ...meta, model: MODEL, tracker, error,
      failOpen: !!error && (meta.purpose === 'videos' || meta.purpose === 'watch'), // tiles show / video plays when Jev errors
    }));
  }
}

const handlers = {
  getState: () => getState(),

  async setFocus({ on }) {
    if (on) {
      const { hasKey } = await getState();
      if (!hasKey) return { error: 'No API key saved' };
    }
    await local.set({ focusOn: !!on });
    await session.remove(['topic', 'allowed']);
    return changed();
  },

  async clearTopic() {
    await session.remove(['topic', 'allowed']);
    return changed();
  },

  async checkTopic({ topic }) {
    const { apiKey } = await local.get('apiKey');
    if (!apiKey) return { error: 'No API key saved', status: 401 };
    const clean = String(topic ?? '').trim().slice(0, 200);
    if (!clean) return { verdict: 'invalid', valid: false };
    try {
      const verdict = await logged({ purpose: 'topic', topic: clean }, (o) => checkTopic(apiKey, clean, o)); // 'valid' | 'invalid' | 'unclear'
      if (verdict === 'valid') {
        await session.set({ topic: clean });
        await changed();
      }
      return { verdict, valid: verdict === 'valid' };
    } catch (e) {
      return errInfo(e);
    }
  },

  async classify({ videos }) {
    const { apiKey } = await local.get('apiKey');
    const { topic } = await session.get('topic');
    if (!apiKey) return { error: 'No API key saved', status: 401 };
    if (!topic) return { verdicts: {} };
    try {
      return { verdicts: await logged({ purpose: 'videos', topic, videos }, (o) => classifyVideos(apiKey, topic, videos, o)) };
    } catch (e) {
      return errInfo(e);
    }
  },

  // Watch page guard: one video, same question and thresholds as the tiles. `related: false`
  // means block; an error means the content script lets the video play (fail open).
  async checkWatch({ video }) {
    const { apiKey } = await local.get('apiKey');
    const { topic } = await session.get('topic');
    if (!apiKey) return { error: 'No API key saved', status: 401 };
    if (!topic) return { related: true };
    const { allowed } = await session.get('allowed');
    if (allowed?.topic === topic && allowed.ids.includes(video.id)) return { related: true, allowed: true };
    try {
      const verdicts = await logged({ purpose: 'watch', topic, videos: [video] }, (o) => classifyVideos(apiKey, topic, [video], o));
      return { related: verdicts[video.id] !== false };
    } catch (e) {
      return errInfo(e);
    }
  },

  // "Watch anyway" on the block page: allowed for this topic only (session storage, gone on topic change).
  async allowVideo({ id }) {
    const { topic } = await session.get('topic');
    if (!topic || !/^[\w-]{11}$/.test(String(id))) return { error: 'No topic or bad id' };
    const { allowed } = await session.get('allowed');
    const ids = allowed?.topic === topic ? allowed.ids : [];
    if (!ids.includes(id)) ids.push(id);
    await session.set({ allowed: { topic, ids } });
    return { ok: true };
  },

  async checkKey({ apiKey }) {
    try {
      await logged({ purpose: 'key' }, (o) => checkKey(apiKey, o));
      return { ok: true };
    } catch (e) {
      return errInfo(e);
    }
  },

  async openOptions() {
    await chrome.runtime.openOptionsPage();
    return {};
  },

  async keySaved() {
    const { hasKey } = await getState();
    if (!hasKey) await local.set({ focusOn: false });
    return changed();
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const h = handlers[msg?.type];
  if (!h) return false;
  h(msg).then(sendResponse, (e) => sendResponse(errInfo(e)));
  return true;
});

chrome.runtime.onInstalled.addListener(syncGateRule);
chrome.runtime.onStartup.addListener(async () => {
  // topic lives in session storage and is gone after a browser restart.
  await syncGateRule();
});
