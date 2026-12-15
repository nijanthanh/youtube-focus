// Offline end-to-end test of the content script: home feed, search + sidebar filtering,
// hidden-videos panel, fail-open on Jev errors, navigation reset. YouTube and Jev are mocked.
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { mockJevResponse } from './mock-jev.js';
import { searchPage, watchPage, homePage, VIDEOS, SHORTS, WATCH } from './fixtures.mjs';

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
const { ctx, sw, extId } = await launch();
let jevMode = 'ok'; // ok | 500 | 401 | slow (classify answers after 6 s)
const classifyCalls = [];
const watchCalls = []; // single-video classify requests (watch page guard)
await ctx.route('https://api.typesafe.ai/**', async (route) => {
  const req = route.request();
  if (jevMode === '401') return route.fulfill({ status: 401, json: {} });
  if (req.method() === 'GET') return route.fulfill({ json: {} });
  const body = JSON.parse(req.postData());
  if (!('valid' in body.questions)) {
    classifyCalls.push(Object.keys(body.questions));
    if (Object.keys(body.questions).length === 1) watchCalls.push(Object.keys(body.questions)[0]);
  }
  if (jevMode === 'slow' && !('valid' in body.questions)) await new Promise((r) => setTimeout(r, 6000));
  if (jevMode === '500' && !('valid' in body.questions)) return route.fulfill({ status: 500, json: {} });
  route.fulfill({ json: mockJevResponse(body) });
});
await ctx.route('https://www.youtube.com/**', (r) => {
  const u = new URL(r.request().url());
  const body = u.pathname === '/results' ? searchPage() : u.pathname === '/watch' ? watchPage(u.searchParams.get('v') ?? undefined) : homePage();
  r.fulfill({ contentType: 'text/html', body });
});

const results = [];
const step = async (name, fn) => { await fn(); results.push(name); console.log('ok -', name); };
const visible = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => e.offsetParent !== null).length);
const ids = [...VIDEOS.related, ...VIDEOS.unrelated, ...SHORTS, ['shortBAD002']].map((v) => v[0]);

// Setup: key, focus on, topic
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${extId}/src/options.html`);
await popup.fill('#key', 'k'); await popup.click('#save');
await popup.waitForFunction(() => document.getElementById('status').textContent === 'Key works.');
await popup.goto(`chrome-extension://${extId}/src/popup.html`);
await popup.check('#focus');
await popup.waitForFunction(() => document.getElementById('focus').checked);
const yt = await ctx.newPage();
await yt.goto('https://www.youtube.com/');
await yt.fill('#topic', 'kubernetes tutorial'); await yt.click('button');
await yt.waitForURL('https://www.youtube.com/');

await step('home feed is hidden with a topic note', async () => {
  await yt.waitForSelector('ytd-browse[page-subtype="home"]');
  assert.equal(await yt.isVisible('#feed'), false);
});

await yt.goto('https://www.youtube.com/results?search_query=kubernetes');
await step('search: unrelated tiles hidden, related stay', async () => {
  await yt.waitForFunction(() => document.querySelectorAll('[data-yf="hidden"]').length === 5);
  assert.equal(await visible(yt, 'ytd-video-renderer'), 2);
  assert.deepEqual(await yt.$$eval('[data-yf="ok"] a[id=video-title]', (e) => e.map((x) => x.title)),
    VIDEOS.related.map((v) => v[1]));
});
await step('all 7 tiles (4 videos + 3 Shorts, nested wrappers counted once) went out in a single batched request', async () => {
  assert.equal(classifyCalls.length, 1);
  assert.deepEqual(classifyCalls[0].sort(), [...ids].sort());
});
await step('icon sits in the masthead with the hidden count', async () => {
  assert.equal(await yt.evaluate(() => !!document.querySelector('#buttons > #yf-btn')), true);
  assert.equal(await yt.textContent('#yf-count'), '4');
});
await step('panel lists hidden videos with links', async () => {
  await yt.click('#yf-btn');
  const items = await yt.$$eval('#yf-panel .yf-item', (e) => e.map((a) => [a.getAttribute('href'), a.textContent]));
  assert.equal(items.length, 4);
  assert.ok(items.some(([h, t]) => h === '/shorts/shortBAD001' && t.includes('Dance challenge')));
  assert.ok(items[0][1].includes('Super Bowl') && items[0][1].includes('NFL'));
  assert.equal(items[0][0], '/watch?v=nflAAAAAAA1');
});

await step('ads are hidden outright and never sent to Jev; related Short stays visible', async () => {
  assert.equal(await yt.isVisible('ytd-ad-slot-renderer'), false);
  assert.ok(!classifyCalls[0].includes('adVIDEO0001'));
  assert.equal(await yt.isVisible('ytm-shorts-lockup-view-model:has(a[href="/shorts/shortGOOD01"])'), true);
});

await step('a shelf with all tiles hidden collapses; a mixed shelf stays', async () => {
  assert.equal(await yt.isVisible('#shelf-bad'), false);
  assert.equal(await yt.isVisible('#shelf-mixed'), true);
});

await step('tiles added later (scrolling) are classified', async () => {
  await yt.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = `<ytd-video-renderer><a href="/watch?v=newBADvid01"></a><a id="video-title" title="Celebrity gossip">Celebrity gossip</a></ytd-video-renderer>
      <ytd-video-renderer><a href="/watch?v=newGOODvid1"></a><a id="video-title" title="Kubernetes ingress explained">Kubernetes ingress explained</a></ytd-video-renderer>`;
    document.getElementById('results').append(...d.children);
  });
  await yt.waitForFunction(() => document.querySelectorAll('[data-yf]').length === 10);
  assert.equal(await yt.textContent('#yf-count'), '5');
});

await step('page navigation resets the hidden list', async () => {
  await yt.evaluate(() => document.dispatchEvent(new Event('yt-navigate-finish')));
  await yt.waitForFunction(() => document.querySelectorAll('[data-yf]').length === 10);
  assert.equal(await yt.textContent('#yf-count'), '5'); // same DOM re-classified, not accumulated
});

await yt.goto('https://www.youtube.com/watch?v=mainVIDEO01');
await step('watch page: sidebar filtered, main player untouched', async () => {
  await yt.waitForFunction(() => document.querySelectorAll('#secondary [data-yf="hidden"]').length === 2);
  assert.equal(await yt.evaluate(() => document.querySelector('#player').dataset.yf), undefined);
});

// ---- watch page guard ----
const videoPaused = () => yt.evaluate(() => document.getElementById('main').paused);
const blockedUrl = new RegExp(`^chrome-extension://${extId}/src/blocked\\.html`);

await step('on-topic video: plays, no banner, one single-video Jev call', async () => {
  await yt.waitForFunction(() => { const v = document.getElementById('main'); return v && !v.paused; });
  assert.equal(await yt.$('#yf-banner'), null);
  assert.deepEqual(watchCalls, ['mainVIDEO01']);
});

await step('off-topic video: replaced by the block page with topic and title', async () => {
  await yt.goto('https://www.youtube.com/watch?v=badMAIN0001');
  await yt.waitForURL(blockedUrl);
  await yt.waitForFunction(() => document.getElementById('topic').textContent === 'kubernetes tutorial');
  assert.equal(await yt.textContent('#title'), WATCH.badMAIN0001[0]);
  assert.equal(await yt.textContent('h1'), 'Not related to your topic');
  assert.ok(watchCalls.includes('badMAIN0001'));
});

await step('block page: titles are rendered as text, not HTML', async () => {
  await yt.goto(`chrome-extension://${extId}/src/blocked.html?v=badMAIN0001&title=${encodeURIComponent('<img src=x onerror=document.title=1>')}`);
  assert.equal(await yt.textContent('#title'), '<img src=x onerror=document.title=1>');
  assert.equal(await yt.$('#title img'), null);
});

await step('Watch anyway: opens the video and it is not blocked again', async () => {
  await yt.goto('https://www.youtube.com/watch?v=badMAIN0001'); // blocked again
  await yt.waitForURL(blockedUrl);
  await yt.click('#anyway');
  await yt.waitForURL('https://www.youtube.com/watch?v=badMAIN0001');
  await yt.waitForFunction(() => { const v = document.getElementById('main'); return v && !v.paused; });
  const calls = watchCalls.length;
  await yt.reload();
  await yt.waitForSelector('#secondary [data-yf]');
  await yt.waitForTimeout(500);
  assert.equal(yt.url(), 'https://www.youtube.com/watch?v=badMAIN0001');
  assert.equal(watchCalls.length, calls); // allowed videos are not sent to Jev again
});

await step('borderline video (0.5) plays', async () => {
  await yt.goto('https://www.youtube.com/watch?v=meh_MAIN001');
  await yt.waitForFunction(() => { const v = document.getElementById('main'); return v && !v.paused; });
  assert.ok(yt.url().includes('meh_MAIN001'));
});

await step('SPA navigation (yt-navigate-*) to an off-topic video pauses the old one and blocks the new one', async () => {
  await yt.goto('https://www.youtube.com/watch?v=mainVIDEO01');
  await yt.waitForFunction(() => { const v = document.getElementById('main'); return v && !v.paused; });
  await yt.evaluate(() => document.dispatchEvent(new Event('yt-navigate-start')));
  await yt.waitForFunction(() => document.getElementById('main').paused);
  await yt.evaluate(([id, title]) => { // what YouTube does: new URL, then new metadata, then yt-navigate-finish
    history.pushState({}, '', `/watch?v=${id}`);
    document.querySelector('ytd-watch-flexy').setAttribute('video-id', id);
    document.querySelector('ytd-watch-metadata h1').textContent = title;
    document.dispatchEvent(new Event('yt-navigate-finish'));
  }, ['bad2MAIN001', WATCH.bad2MAIN001[0]]);
  await yt.waitForURL(blockedUrl);
  assert.equal(await yt.textContent('#title'), WATCH.bad2MAIN001[0]);
});

await step('SPA navigation to an on-topic video resumes playback', async () => {
  await yt.goto('https://www.youtube.com/watch?v=mainVIDEO01');
  await yt.waitForFunction(() => { const v = document.getElementById('main'); return v && !v.paused; });
  await yt.evaluate(() => document.dispatchEvent(new Event('yt-navigate-start')));
  await yt.waitForFunction(() => document.getElementById('main').paused);
  await yt.evaluate(() => {
    history.pushState({}, '', '/watch?v=meh_MAIN001');
    document.querySelector('ytd-watch-flexy').setAttribute('video-id', 'meh_MAIN001');
    document.querySelector('ytd-watch-metadata h1').textContent = 'meh video about nothing in particular';
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await yt.waitForFunction(() => !document.getElementById('main').paused);
  assert.ok(yt.url().includes('meh_MAIN001'));
});

await step('Jev calls for watch pages show up in the activity log', async () => {
  const log = await sw.evaluate(async () => (await chrome.storage.local.get('jevLog')).jevLog);
  const watch = log.filter((e) => e.purpose === 'watch');
  assert.ok(watch.length >= 4);
  const blocked = watch.find((e) => e.items[0].title === WATCH.badMAIN0001[0]);
  assert.equal(blocked.items[0].decision, 'blocked');
  assert.equal(watch.find((e) => e.items[0].title === WATCH.mainVIDEO01[0]).items[0].decision, 'played');
  assert.ok(!JSON.stringify(log).includes('Bearer'));
});

// Fail open
jevMode = '500';
await yt.goto('https://www.youtube.com/results?search_query=kubernetes');
await step('Jev 500s: all tiles stay visible and icon shows warning (fail open)', async () => {
  await yt.waitForFunction(() => !document.getElementById('yf-warn').hidden, null, { timeout: 20000 });
  assert.equal(await visible(yt, 'ytd-video-renderer'), 4);
  assert.equal(await visible(yt, 'ytm-shorts-lockup-view-model'), 3);
  assert.equal(await yt.textContent('#yf-count'), '0');
});
jevMode = '401';
await yt.goto('https://www.youtube.com/results?search_query=kubernetes');
await step('Jev 401: tiles visible, warning links to options', async () => {
  await yt.waitForFunction(() => !document.getElementById('yf-warn').hidden);
  assert.equal(await visible(yt, 'ytd-video-renderer'), 4);
  await yt.click('#yf-btn');
  assert.ok((await yt.textContent('#yf-panel .yf-warn-msg')).includes('API key'));
});

await step('Jev 401 on a watch page: video plays, banner points at the API key', async () => {
  await yt.goto('https://www.youtube.com/watch?v=k401MAIN001');
  await yt.waitForSelector('#yf-banner');
  assert.ok((await yt.textContent('#yf-banner')).includes('API key'));
  assert.equal(await videoPaused(), false);
});
jevMode = 'slow';
await step('Jev slow: video is held, then plays after the timeout with a banner (fail open)', async () => {
  await yt.goto('https://www.youtube.com/watch?v=slowMAIN001');
  await yt.waitForTimeout(1500);
  assert.equal(await videoPaused(), true);
  await yt.waitForSelector('#yf-banner', { timeout: 8000 });
  assert.ok((await yt.textContent('#yf-banner')).includes('slow'));
  await yt.waitForFunction(() => !document.getElementById('main').paused);
  assert.ok(yt.url().includes('slowMAIN001'));
});

jevMode = 'ok';
// Focus off removes everything
await popup.reload(); await popup.uncheck('#focus');
await popup.waitForFunction(() => !document.getElementById('focus').checked);
await step('focus off: watch pages are not checked or blocked', async () => {
  const calls = watchCalls.length;
  await yt.goto('https://www.youtube.com/watch?v=bad2MAIN001');
  await yt.waitForTimeout(800);
  assert.ok(yt.url().startsWith('https://www.youtube.com/watch'));
  assert.equal(watchCalls.length, calls);
});
await yt.goto('https://www.youtube.com/results?search_query=kubernetes');
await step('focus off: no filtering, no icon', async () => {
  await yt.waitForTimeout(1000);
  assert.equal(await visible(yt, 'ytd-video-renderer'), 4);
  assert.equal(await yt.$('#yf-btn'), null);
});

await ctx.close();
console.log(`\n${results.length} steps passed`);
