// Offline end-to-end test of the extension shell: options, popup toggle, gate redirect, topic check.
// YouTube and api.typesafe.ai are mocked, so this needs no network and no real key.
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { mockJevResponse } from './mock-jev.js';

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
const { ctx, extId } = await launch();
const jevCalls = [];
await ctx.route('https://api.typesafe.ai/**', async (route) => {
  const req = route.request();
  if (req.headers().authorization !== 'Bearer test-key') return route.fulfill({ status: 401, json: {} });
  if (req.method() === 'GET') return route.fulfill({ json: { data: [] } });
  const body = JSON.parse(req.postData());
  jevCalls.push(body);
  route.fulfill({ json: mockJevResponse(body) });
});
await ctx.route('https://www.youtube.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>yt</title><h1>YOUTUBE</h1>' }));

const ext = (p) => `chrome-extension://${extId}/src/${p}`;
const results = [];
const step = async (name, fn) => { await fn(); results.push(name); console.log('ok -', name); };

// Options: bad key rejected, good key saved
const opts = await ctx.newPage();
await opts.goto(ext('options.html'));
await step('options rejects a bad key', async () => {
  await opts.fill('#key', 'bad'); await opts.click('#save');
  await opts.waitForFunction(() => document.getElementById('status').textContent.includes('401'));
});
await step('options accepts a good key', async () => {
  await opts.fill('#key', 'test-key'); await opts.click('#save');
  await opts.waitForFunction(() => document.getElementById('status').textContent === 'Key works.');
});

// Popup: toggle focus on
const popup = await ctx.newPage();
await popup.goto(ext('popup.html'));
await step('popup toggle enabled with key, turns focus on', async () => {
  assert.equal(await popup.isDisabled('#focus'), false);
  await popup.check('#focus');
  await popup.waitForFunction(() => document.getElementById('focus').checked);
});

// Gate: YouTube redirects to the gate, bad topic rejected, good topic returns to original URL
const yt = await ctx.newPage();
await yt.goto('https://www.youtube.com/results?search_query=k8s&x=1');
await step('youtube redirects to gate when focus on and no topic', async () => {
  assert.ok(yt.url().startsWith(ext('gate.html')), yt.url());
});
await step('gate rejects invalid topic and stays', async () => {
  await yt.fill('#topic', 'super bowl halftime show'); await yt.click('button');
  await yt.waitForFunction(() => document.getElementById('msg').textContent.includes("doesn't look like focused"));
  assert.ok(yt.url().startsWith(ext('gate.html')));
});
await step('gate asks for a more specific topic when Jev is unsure, and stays blocked', async () => {
  await yt.fill('#topic', 'maybe something'); await yt.click('button');
  await yt.waitForFunction(() => document.getElementById('msg').textContent.includes('more specific'));
  assert.ok(yt.url().startsWith(ext('gate.html')));
});
await step('gate accepts valid topic and returns to original URL', async () => {
  await yt.fill('#topic', 'kubernetes tutorial'); await yt.click('button');
  await yt.waitForURL('https://www.youtube.com/results?search_query=k8s&x=1');
});
await step('youtube loads freely once a topic is set', async () => {
  await yt.goto('https://www.youtube.com/'); assert.equal(yt.url(), 'https://www.youtube.com/');
});
await step('Jev topic requests carried the topic', async () => {
  assert.deepEqual(jevCalls.map((c) => c.state.topic), ['super bowl halftime show', 'maybe something', 'kubernetes tutorial']);
});

// Change topic re-gates
await popup.reload();
await step('Change topic re-gates youtube', async () => {
  await popup.click('#change');
  await popup.waitForFunction(() => document.getElementById('topic').hidden);
  await yt.goto('https://www.youtube.com/').catch(() => {}); // the redirect may interrupt the navigation
  await yt.waitForURL(/gate\.html/); assert.ok(yt.url().startsWith(ext('gate.html')));
});

// Focus off removes the gate
await step('focus off removes the gate', async () => {
  await popup.reload(); await popup.uncheck('#focus');
  await popup.waitForFunction(() => !document.getElementById('focus').checked);
  await yt.goto('https://www.youtube.com/'); assert.equal(yt.url(), 'https://www.youtube.com/');
});

// Jev failure keeps the gate closed
await step('Jev outage keeps the topic gate blocked', async () => {
  await ctx.unroute('https://api.typesafe.ai/**');
  await ctx.route('https://api.typesafe.ai/**', (r) => r.fulfill({ status: 400, json: {} }));
  await popup.reload(); await popup.check('#focus');
  await popup.waitForFunction(() => document.getElementById('focus').checked);
  await yt.goto('https://www.youtube.com/').catch(() => {});
  await yt.waitForURL(/gate\.html/);
  await yt.fill('#topic', 'kubernetes tutorial'); await yt.click('button');
  await yt.waitForFunction(() => document.getElementById('msg').textContent.includes("Couldn't check"));
  assert.ok(yt.url().startsWith(ext('gate.html')));
});

await ctx.close();
console.log(`\n${results.length} steps passed`);
