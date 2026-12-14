// Jev (TypeSafe System One) client. Pure functions plus a fetch wrapper.
// Only the service worker imports this; the API key never reaches youtube.com.
// Question wording and thresholds live in jev-questions.js.
import { hideVideo, topicQuestions, topicState, topicVerdict, videoQuestion, videoState } from './jev-questions.js';


export const BASE_URL = 'https://api.typesafe.ai';
export const ENDPOINT = `${BASE_URL}/v1/systemone`;
export const MODEL = 'jev-latest';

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
  return { model: MODEL, state: topicState(topic), questions: topicQuestions() };
}

export function buildClassifyRequest(topic, videos) {
  const questions = {};
  for (const v of videos) questions[v.id] = videoQuestion(v);
  return { model: MODEL, state: videoState(topic), questions };
}

function noulOf(json, id) {
  const p = json?.answers?.[id]?.noul;
  if (typeof p !== 'number' || Number.isNaN(p)) {
    throw new JevError(`Jev response missing answer for "${id}"`);
  }
  return p;
}

// 'valid' | 'invalid' | 'unclear'
export function parseTopicResponse(json) {
  return topicVerdict(noulOf(json, 'valid'));
}

// Returns {id: true|false}. true means keep visible; false means hide.
export function parseClassifyResponse(json, videos) {
  const verdicts = {};
  for (const v of videos) verdicts[v.id] = !hideVideo(noulOf(json, v.id));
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
