// Jev (TypeSafe System One) client. Pure functions plus a fetch wrapper.
// Only the service worker imports this; the API key never reaches youtube.com.

export const BASE_URL = 'https://api.typesafe.ai';
export const ENDPOINT = `${BASE_URL}/v1/systemone`;
export const MODEL = 'jev-latest';

// Guesses from the spec, to be tuned on real pages.
export const TOPIC_THRESHOLD = 0.6;
export const VIDEO_THRESHOLD = 0.5;
export const BATCH_SIZE = 20;
export const TIMEOUT_MS = 5000;
export const BACKOFF_MS = [1000, 2000, 4000];

export class JevError extends Error {
  constructor(message, { status = 0, retryable = false } = {}) {
    super(message);
    this.name = 'JevError';
    this.status = status;
    this.retryable = retryable;
  }
}

export function buildTopicRequest(topic) {
  return {
    model: MODEL,
    state: { topic },
    questions: {
      valid: {
        type: 'noul',
        instructions:
          'The user wants to open YouTube in focus mode for this topic. Is it a learning, work or skill-building purpose, rather than entertainment, sports, celebrity, gaming or general browsing?',
      },
    },
  };
}

export function buildClassifyRequest(topic, videos) {
  const state = { topic, videos: {} };
  const questions = {};
  for (const v of videos) {
    state.videos[v.id] = { title: v.title, channel: v.channel };
    questions[v.id] = {
      type: 'noul',
      instructions: `Is video ${v.id} directly or adjacently related to the topic, so it would help someone focused on it?`,
    };
  }
  return { model: MODEL, state, questions };
}

function noulOf(json, id) {
  const p = json?.answers?.[id]?.noul;
  if (typeof p !== 'number' || Number.isNaN(p)) {
    throw new JevError(`Jev response missing answer for "${id}"`);
  }
  return p;
}

export function parseTopicResponse(json) {
  return noulOf(json, 'valid') >= TOPIC_THRESHOLD;
}

// Returns {id: true|false}. true means related (keep visible).
export function parseClassifyResponse(json, videos) {
  const verdicts = {};
  for (const v of videos) verdicts[v.id] = noulOf(json, v.id) >= VIDEO_THRESHOLD;
  return verdicts;
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(url, init, { fetchImpl, timeoutMs, retries, backoff, sleep }) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(backoff[Math.min(attempt - 1, backoff.length - 1)]);
    try {
      const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return await res.json();
      const retryable = res.status === 429 || res.status >= 500;
      lastErr = new JevError(`Jev HTTP ${res.status}`, { status: res.status, retryable });
      if (!retryable) throw lastErr;
    } catch (e) {
      if (e instanceof JevError) {
        if (!e.retryable) throw e;
        lastErr = e;
      } else {
        lastErr = new JevError(`Jev request failed: ${e.name}`, { retryable: true });
      }
    }
  }
  throw lastErr;
}

export function callJev(apiKey, body, opts = {}) {
  return request(
    ENDPOINT,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    },
    {
      fetchImpl: opts.fetchImpl ?? fetch,
      timeoutMs: opts.timeoutMs ?? TIMEOUT_MS,
      retries: opts.retries ?? BACKOFF_MS.length,
      backoff: opts.backoff ?? BACKOFF_MS,
      sleep: opts.sleep ?? defaultSleep,
    },
  );
}

export async function checkTopic(apiKey, topic, opts) {
  return parseTopicResponse(await callJev(apiKey, buildTopicRequest(topic), opts));
}

export async function classifyVideos(apiKey, topic, videos, opts) {
  if (videos.length === 0) return {};
  return parseClassifyResponse(await callJev(apiKey, buildClassifyRequest(topic, videos), opts), videos);
}

// Options page key check: GET /v1/models. Throws JevError on failure.
export async function checkKey(apiKey, opts = {}) {
  await request(
    `${BASE_URL}/v1/models`,
    { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } },
    {
      fetchImpl: opts.fetchImpl ?? fetch,
      timeoutMs: opts.timeoutMs ?? TIMEOUT_MS,
      retries: 0,
      backoff: [],
      sleep: defaultSleep,
    },
  );
  return true;
}
