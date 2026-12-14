// Service worker: owns all state and is the only code that calls Jev.
import { checkKey, checkTopic, classifyVideos, JevError } from './jev.js';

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

const handlers = {
  getState: () => getState(),

  async setFocus({ on }) {
    if (on) {
      const { hasKey } = await getState();
      if (!hasKey) return { error: 'No API key saved' };
    }
    await local.set({ focusOn: !!on });
    await session.remove('topic');
    return changed();
  },

  async clearTopic() {
    await session.remove('topic');
    return changed();
  },

  async checkTopic({ topic }) {
    const { apiKey } = await local.get('apiKey');
    if (!apiKey) return { error: 'No API key saved', status: 401 };
    const clean = String(topic ?? '').trim().slice(0, 200);
    if (!clean) return { verdict: 'invalid', valid: false };
    try {
      const verdict = await checkTopic(apiKey, clean); // 'valid' | 'invalid' | 'unclear'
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
      return { verdicts: await classifyVideos(apiKey, topic, videos) };
    } catch (e) {
      return errInfo(e);
    }
  },

  async checkKey({ apiKey }) {
    try {
      await checkKey(apiKey);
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
