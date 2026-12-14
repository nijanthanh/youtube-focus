import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClassifyRequest, buildTopicRequest, parseClassifyResponse, parseTopicResponse,
  callJev, classifyVideos, JevError,
} from '../src/jev.js';

const videos = [
  { id: 'aaa', title: 'Kubernetes crash course', channel: 'TechWorld' },
  { id: 'bbb', title: 'Halftime show', channel: 'NFL' },
];
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const fail = (status) => ({ ok: false, status, json: async () => ({}) });
const noSleep = async () => {};

test('topic request: state is {topic}, one noul question with criteria, references `topic`', () => {
  const r = buildTopicRequest('kubernetes tutorial');
  assert.equal(r.model, 'jev-latest');
  assert.deepEqual(r.state, { topic: 'kubernetes tutorial' });
  assert.equal(r.questions.valid.type, 'noul');
  assert.match(r.questions.valid.instructions, /`topic`/);
  assert.ok(r.questions.valid.criteria.true && r.questions.valid.criteria.false);
});

test('topic truth table: >=0.7 valid, <=0.3 invalid, between unclear', () => {
  const j = (n) => ({ answers: { valid: { type: 'noul', noul: n } } });
  assert.equal(parseTopicResponse(j(0.7)), 'valid');
  assert.equal(parseTopicResponse(j(0.69)), 'unclear');
  assert.equal(parseTopicResponse(j(0.5)), 'unclear');
  assert.equal(parseTopicResponse(j(0.31)), 'unclear');
  assert.equal(parseTopicResponse(j(0.3)), 'invalid');
});

test('classify request: shared state is only the topic; each question carries its own video', () => {
  const r = buildClassifyRequest('k8s', videos);
  assert.deepEqual(r.state, { topic: 'k8s' });
  assert.deepEqual(Object.keys(r.questions), ['aaa', 'bbb']);
  assert.deepEqual(r.questions.aaa.instructions.video, { title: 'Kubernetes crash course', channel: 'TechWorld' });
  assert.match(r.questions.aaa.instructions.question, /`video`.*`topic`/);
  assert.ok(!JSON.stringify(r.questions.aaa).includes('aaa')); // ids are not sent to the model
});

test('video truth table: hide only at <=0.3; the unsettled band stays visible (fail open)', () => {
  const j = (a, b) => ({ answers: { aaa: { noul: a }, bbb: { noul: b } } });
  assert.deepEqual(parseClassifyResponse(j(0.9, 0.3), videos), { aaa: true, bbb: false });
  assert.deepEqual(parseClassifyResponse(j(0.31, 0.5), videos), { aaa: true, bbb: true });
  assert.throws(() => parseClassifyResponse({ answers: { aaa: { noul: 1 } } }, videos), JevError);
});

test('retries 429 and 5xx then succeeds', async () => {
  const seq = [fail(429), fail(503), ok({ answers: { valid: { noul: 1 } } })];
  let n = 0;
  const out = await callJev('k', {}, { fetchImpl: async () => seq[n++], sleep: noSleep });
  assert.equal(n, 3);
  assert.equal(out.answers.valid.noul, 1);
});

test('gives up after 3 retries', async () => {
  let n = 0;
  await assert.rejects(callJev('k', {}, { fetchImpl: async () => (n++, fail(500)), sleep: noSleep }), JevError);
  assert.equal(n, 4);
});

test('401 is not retried and carries status', async () => {
  let n = 0;
  await assert.rejects(
    callJev('k', {}, { fetchImpl: async () => (n++, fail(401)), sleep: noSleep }),
    (e) => e.status === 401,
  );
  assert.equal(n, 1);
});

test('network error is retried', async () => {
  let n = 0;
  const f = async () => { if (n++ < 1) throw new TypeError('x'); return ok({ answers: { aaa: { noul: 1 }, bbb: { noul: 0 } } }); };
  const v = await classifyVideos('k', 't', videos, { fetchImpl: f, sleep: noSleep });
  assert.deepEqual(v, { aaa: true, bbb: false });
});

test('sends bearer key', async () => {
  let seen;
  await callJev('secret', { a: 1 }, { fetchImpl: async (_u, init) => (seen = init, ok({})), sleep: noSleep });
  assert.equal(seen.headers.Authorization, 'Bearer secret');
});
