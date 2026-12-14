// Live end-to-end: real Chromium + real YouTube + real Jev. Usage: node test/live/youtube.e2e.mjs
// Needs playwright (npm i -D playwright && npx playwright install chromium) and a key (see key.mjs).
import fs from 'node:fs';
import { launch } from '../e2e/harness.mjs';
import { testKey } from './key.mjs';

const key = testKey();
fs.mkdirSync('test-results', { recursive: true });
const { ctx, extId } = await launch();
const ext = (p) => `chrome-extension://${extId}/src/${p}`;
const report = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'} - ${msg}`);

// 1. Options page against the real /v1/models
const opts = await ctx.newPage();
await opts.goto(ext('options.html'));
await opts.fill('#key', 'definitely-not-a-key'); await opts.click('#save');
await opts.waitForFunction(() => /401|failed/i.test(document.getElementById('status').textContent), null, { timeout: 30000 });
report(true, `bad key rejected: ${await opts.textContent('#status')}`);
await opts.fill('#key', key); await opts.click('#save');
await opts.waitForFunction(() => /Key works|rejected|failed/i.test(document.getElementById('status').textContent), null, { timeout: 30000 });
const keyOk = (await opts.textContent('#status')) === 'Key works.';
report(keyOk, `good key: ${await opts.textContent('#status')}`);
if (!keyOk) process.exit(1);

// 2. Focus on, gate with real topic checks
const popup = await ctx.newPage();
await popup.goto(ext('popup.html'));
await popup.check('#focus');
const yt = await ctx.newPage();
await yt.goto('https://www.youtube.com/').catch(() => {});
await yt.waitForURL(/gate\.html/);
report(true, 'youtube redirected to gate');
await yt.fill('#topic', 'watch super bowl halftime show'); await yt.click('button');
await yt.waitForFunction(() => /focused work|Couldn't|API key/.test(document.getElementById('msg').textContent), null, { timeout: 30000 });
const m1 = await yt.textContent('#msg');
report(/focused work/.test(m1), `super bowl topic -> ${m1}`);
await yt.fill('#topic', 'watch kubernetes tutorial'); await yt.click('button');
await yt.waitForURL('https://www.youtube.com/**', { timeout: 30000 });
report(!/gate\.html/.test(yt.url()), `kubernetes topic accepted -> ${yt.url()}`);

// Consent wall (EU) handling, best effort
async function consent(p) {
  const b = p.getByRole('button', { name: /reject all|decline/i }).first();
  if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
}

// 3. Home feed hidden
await consent(yt);
await yt.waitForSelector('ytd-browse[page-subtype="home"]', { timeout: 20000 }).catch(() => {});
const homeVisible = await yt.evaluate(() => {
  const g = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer');
  return g ? g.offsetParent !== null : 'no-grid-element';
});
report(homeVisible === false, `home feed hidden (grid visible=${homeVisible})`);
await yt.screenshot({ path: 'test-results/home.png' });

// 4. Search: mixed-intent query so some results should be unrelated to the topic
async function inspect(label) {
  await yt.waitForTimeout(12000); // let Jev answer (and retries if any)
  const info = await yt.evaluate(() => {
    const tiles = [...document.querySelectorAll('ytd-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model')];
    const title = (t) => (t.querySelector('#video-title, .yt-lockup-metadata-view-model__title, h3')?.textContent || '').trim().slice(0, 80);
    return {
      tiles: tiles.length,
      tagCounts: tiles.reduce((a, t) => ((a[t.tagName.toLowerCase()] = (a[t.tagName.toLowerCase()] || 0) + 1), a), {}),
      seen: tiles.filter((t) => t.dataset.yfSeen).length,
      ok: tiles.filter((t) => t.dataset.yf === 'ok').map(title),
      hidden: tiles.filter((t) => t.dataset.yf === 'hidden').map(title),
      icon: !!document.querySelector('#yf-btn'),
      count: document.getElementById('yf-count')?.textContent,
      warn: document.getElementById('yf-warn') ? !document.getElementById('yf-warn').hidden : null,
    };
  });
  console.log(`--- ${label}: tiles=${info.tiles} ${JSON.stringify(info.tagCounts)} seen=${info.seen} kept=${info.ok.length} hidden=${info.hidden.length} icon=${info.icon} count=${info.count} warn=${info.warn}`);
  console.log('  kept:', info.ok.slice(0, 8)); console.log('  hidden:', info.hidden.slice(0, 8));
  return info;
}
await yt.goto('https://www.youtube.com/results?search_query=python');
await consent(yt);
const s = await inspect('search "python" with topic "watch kubernetes tutorial"');
await yt.screenshot({ path: 'test-results/search.png' });
report(s.tiles > 0 && s.seen > 0, 'search tiles found by selectors and sent to Jev');
report(s.ok.length + s.hidden.length > 0 && !s.warn, 'Jev verdicts applied, no warning');
report(s.hidden.length > 0, 'at least one unrelated search result hidden');
report(s.icon && Number(s.count) === s.hidden.length, 'icon present with matching count');
if (s.icon) { await yt.click('#yf-btn'); await yt.screenshot({ path: 'test-results/panel.png' }); }

// 5. Watch page sidebar
const firstKept = await yt.evaluate(() => document.querySelector('[data-yf="ok"] a[href*="/watch?v="]')?.getAttribute('href'));
await yt.goto('https://www.youtube.com/results?search_query=kubernetes+tutorial');
await consent(yt);
const href = await yt.evaluate(() => document.querySelector('ytd-video-renderer a[href*="/watch?v="], yt-lockup-view-model a[href*="/watch?v="]')?.getAttribute('href'));
await yt.goto(`https://www.youtube.com${href}`);
const w = await inspect('watch page sidebar');
await yt.screenshot({ path: 'test-results/watch.png' });
report(w.tiles > 0 && w.seen > 0, 'sidebar tiles found and sent to Jev');
report(w.ok.length + w.hidden.length > 0 && !w.warn, 'sidebar verdicts applied');

await ctx.close();
