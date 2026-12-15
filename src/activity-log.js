// Jev activity log: one entry per logical Jev call, kept in chrome.storage.local.
// Only the service worker writes it. Entries hold the request body and response JSON, never the
// API key or the Authorization header (the key only ever lives in the fetch headers, which are
// not recorded here).
import { hideVideo, topicVerdict } from './jev-questions.js';

export const LOG_KEY = 'jevLog';
export const MAX_ENTRIES = 200;

// Wraps fetch so a single logical Jev call (including retries) can be summarised afterwards.
// Records the request body, the last response's status and JSON, latency and attempt count.
export function createTracker(fetchImpl = fetch, now = () => Date.now()) {
  const t = { attempts: 0, body: null, httpStatus: 0, response: null, startedAt: now(), latencyMs: 0 };
  t.fetch = async (url, init) => {
    t.attempts++;
    try { t.body = init?.body ? JSON.parse(init.body) : null; } catch { t.body = null; }
    try {
      const res = await fetchImpl(url, init);
      t.httpStatus = res.status;
      if (res.ok) {
        try { t.response = await res.clone().json(); } catch { t.response = null; }
      }
      return res;
    } catch (e) {
      t.httpStatus = 0;
      throw e;
    }
  };
  t.finish = () => { t.latencyMs = now() - t.startedAt; };
  return t;
}

const noulOf = (response, id) => {
  const p = response?.answers?.[id]?.noul;
  return typeof p === 'number' ? p : null;
};

// purpose: 'topic' | 'videos' | 'watch' | 'key'. Pure: no storage, no key.
export function buildEntry({ purpose, topic, model, videos, tracker, error, failOpen, ts = Date.now() }) {
  const entry = {
    id: `${ts}-${Math.random().toString(36).slice(2, 8)}`,
    ts,
    purpose,
    topic: topic ?? null,
    model: tracker.body?.model ?? model ?? null,
    latencyMs: tracker.latencyMs,
    attempts: tracker.attempts,
    httpStatus: tracker.httpStatus,
    ok: !error,
    error: error ? String(error.message ?? error) : null,
    failOpen: !!failOpen,
    request: tracker.body,
    response: tracker.response,
  };
  if (purpose === 'topic') {
    const p = noulOf(tracker.response, 'valid');
    entry.items = [{ id: 'valid', question: 'topic valid?', p, decision: p === null ? null : topicVerdict(p) }];
  } else if (purpose === 'videos' || purpose === 'watch') {
    entry.items = (videos ?? []).map((v) => {
      const p = noulOf(tracker.response, v.id);
      return { id: v.id, title: v.title, channel: v.channel, p, decision: p === null ? null : hideVideo(p) ? (purpose === 'watch' ? 'blocked' : 'hidden') : (purpose === 'watch' ? 'played' : 'shown') };
    });
  } else {
    entry.items = [];
  }
  return entry;
}

// Serialised so concurrent calls never lose entries to a read-modify-write race.
let chain = Promise.resolve();
export function appendEntry(entry, storage = chrome.storage.local) {
  chain = chain.then(async () => {
    const { [LOG_KEY]: log = [] } = await storage.get(LOG_KEY);
    log.push(entry);
    await storage.set({ [LOG_KEY]: log.slice(-MAX_ENTRIES) });
  }).catch(() => {});
  return chain;
}
