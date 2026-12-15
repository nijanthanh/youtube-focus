import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendEntry, buildEntry, createTracker, LOG_KEY, MAX_ENTRIES } from '../src/activity-log.js';
import { classifyVideos, checkTopic } from '../src/jev.js';

const videos = [
  { id: 'aaa', title: 'Kubernetes crash course', channel: 'TechWorld' },
  { id: 'bbb', title: 'Halftime show', channel: 'NFL' },
];
const ok = (body) => ({ ok: true, status: 200, json: async () => body, clone() { return this; } });
const fail = (status) => ({ ok: false, status, json: async () => ({}), clone() { return this; } });
const noSleep = async () => {};
const memStorage = () => {
  const d = {};
  return { d, get: async (k) => ({ [k]: d[k] }), set: async (o) => Object.assign(d, o) };
};

test('video entry: probabilities, shown/hidden decision, no key anywhere', async () => {
  const tr = createTracker(async () => ok({ answers: { aaa: { noul: 0.9 }, bbb: { noul: 0.1 } } }));
  await classifyVideos('SECRET-KEY', 'k8s', videos, { fetchImpl: tr.fetch, sleep: noSleep });
  tr.finish();
  const e = buildEntry({ purpose: 'videos', topic: 'k8s', videos, tracker: tr });
  assert.deepEqual(e.items.map((i) => [i.id, i.p, i.decision]), [['aaa', 0.9, 'shown'], ['bbb', 0.1, 'hidden']]);
  assert.equal(e.model, 'jev-latest');
  assert.equal(e.ok, true);
  assert.equal(e.request.questions.aaa.instructions.video.title, 'Kubernetes crash course');
  assert.ok(!JSON.stringify(e).includes('SECRET-KEY') && !JSON.stringify(e).includes('Bearer'));
});

test('topic entry records verdict, including the unclear band', async () => {
  const tr = createTracker(async () => ok({ answers: { valid: { noul: 0.5 } } }));
  await checkTopic('k', 'stuff', { fetchImpl: tr.fetch, sleep: noSleep });
  const e = buildEntry({ purpose: 'topic', topic: 'stuff', tracker: tr });
  assert.equal(e.items[0].decision, 'unclear');
});

test('error entry: attempts, status, failOpen, null response', async () => {
  const tr = createTracker(async () => fail(503));
  let err;
  await classifyVideos('k', 't', videos, { fetchImpl: tr.fetch, sleep: noSleep }).catch((x) => (err = x));
  const e = buildEntry({ purpose: 'videos', topic: 't', videos, tracker: tr, error: err, failOpen: true });
  assert.equal(e.ok, false);
  assert.equal(e.attempts, 4);
  assert.equal(e.httpStatus, 503);
  assert.equal(e.failOpen, true);
  assert.equal(e.response, null);
  assert.ok(e.items.every((i) => i.decision === null));
});

test('log is capped at MAX_ENTRIES, keeping the newest', async () => {
  const s = memStorage();
  const tr = createTracker(async () => ok({}));
  for (let i = 0; i < MAX_ENTRIES + 5; i++) await appendEntry({ ...buildEntry({ purpose: 'key', tracker: tr }), n: i }, s);
  assert.equal(s.d[LOG_KEY].length, MAX_ENTRIES);
  assert.equal(s.d[LOG_KEY][0].n, 5);
});

test('concurrent appends lose nothing', async () => {
  const s = memStorage();
  const tr = createTracker(async () => ok({}));
  await Promise.all(Array.from({ length: 10 }, () => appendEntry(buildEntry({ purpose: 'key', tracker: tr }), s)));
  assert.equal(s.d[LOG_KEY].length, 10);
});

test('watch entry: blocked/played decisions at the 0.3 threshold, failOpen on error', async () => {
  const one = [{ id: 'aaa', title: 'Halftime show', channel: 'NFL' }];
  for (const [p, decision] of [[0.3, 'blocked'], [0.31, 'played'], [0.9, 'played']]) {
    const tr = createTracker(async () => ok({ answers: { aaa: { noul: p } } }));
    await classifyVideos('k', 't', one, { fetchImpl: tr.fetch, sleep: noSleep });
    tr.finish();
    const e = buildEntry({ purpose: 'watch', topic: 't', videos: one, tracker: tr });
    assert.equal(e.items[0].decision, decision);
  }
  const tr = createTracker(async () => fail(500));
  const err = await classifyVideos('k', 't', one, { fetchImpl: tr.fetch, sleep: noSleep }).catch((x) => x);
  const e = buildEntry({ purpose: 'watch', topic: 't', videos: one, tracker: tr, error: err, failOpen: true });
  assert.equal(e.failOpen, true);
  assert.equal(e.ok, false);
});
