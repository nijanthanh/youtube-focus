// Live end-to-end: real Chromium + real YouTube + real Jev. Usage: node test/live/youtube.e2e.mjs
// Needs playwright (npm i -D playwright && npx playwright install chromium) and a key (see key.mjs).
import fs from 'node:fs';
import { launch } from '../e2e/harness.mjs';
import { testKey } from './key.mjs';

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1'; // lets ctx.route intercept the service worker's Jev calls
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
    const SEL = 'ytd-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model, ytd-reel-item-renderer, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2';
    const tiles = [...document.querySelectorAll(SEL)].filter((t) => !t.parentElement?.closest(SEL)); // outermost, as the extension counts them
    const title = (t) => (t.querySelector('#video-title, .yt-lockup-metadata-view-model__title, .shortsLockupViewModelHostMetadataTitle, h3')?.textContent || '').trim().slice(0, 80);
    return {
      tiles: tiles.length,
      tagCounts: tiles.reduce((a, t) => ((a[t.tagName.toLowerCase()] = (a[t.tagName.toLowerCase()] || 0) + 1), a), {}),
      seen: tiles.filter((t) => t.dataset.yfSeen).length,
      ok: tiles.filter((t) => t.dataset.yf === 'ok').map(title),
      hidden: tiles.filter((t) => t.dataset.yf === 'hidden').map(title),
      hiddenUniqueIds: new Set(tiles.filter((t) => t.dataset.yf === 'hidden').map((t) => t.dataset.yfSeen)).size, // the icon counts distinct videos
      shortsTiles: tiles.filter((t) => /short|reel/i.test(t.tagName) || t.querySelector('a[href*="/shorts/"]')).length,
      shortsHidden: tiles.filter((t) => (/short|reel/i.test(t.tagName) || t.querySelector('a[href*="/shorts/"]')) && t.dataset.yf === 'hidden').length,
      emptyShelves: [...document.querySelectorAll('grid-shelf-view-model, ytd-reel-shelf-renderer')].filter((s) => s.offsetParent !== null && ![...s.querySelectorAll('a[href*="/shorts/"]')].some((a) => a.offsetParent !== null)).length,
      icon: !!document.querySelector('#yf-btn'),
      count: document.getElementById('yf-count')?.textContent,
      warn: document.getElementById('yf-warn') ? !document.getElementById('yf-warn').hidden : null,
    };
  });
  console.log(`--- ${label}: tiles=${info.tiles} ${JSON.stringify(info.tagCounts)} seen=${info.seen} kept=${info.ok.length} hidden=${info.hidden.length} shorts=${info.shortsTiles} shortsHidden=${info.shortsHidden} emptyShelves=${info.emptyShelves} icon=${info.icon} count=${info.count} warn=${info.warn}`);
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
report(s.icon && Number(s.count) === s.hiddenUniqueIds, `icon count equals distinct hidden videos (${s.count} vs ${s.hiddenUniqueIds} distinct, ${s.hidden.length} tiles, Shorts included)`);
report(s.shortsTiles > 0, `search page has real Shorts tiles to test (${s.shortsTiles})`);
report(s.shortsTiles > 0 && s.shortsHidden > 0, `unrelated Shorts hidden (${s.shortsHidden}/${s.shortsTiles})`);
report(s.emptyShelves === 0, `no empty Shorts shelf left visible (${s.emptyShelves})`);
if (s.icon) { await yt.click('#yf-btn'); await yt.screenshot({ path: 'test-results/panel.png' }); }

// 5. Watch page sidebar
const firstKept = await yt.evaluate(() => document.querySelector('[data-yf="ok"] a[href*="/watch?v="]')?.getAttribute('href'));
await yt.goto('https://www.youtube.com/results?search_query=kubernetes+tutorial');
await consent(yt);
await yt.waitForSelector('ytd-video-renderer a[href*="/watch?v="], yt-lockup-view-model a[href*="/watch?v="]', { timeout: 20000 });
const href = await yt.evaluate(() => document.querySelector('ytd-video-renderer a[href*="/watch?v="], yt-lockup-view-model a[href*="/watch?v="]')?.getAttribute('href'));
await yt.goto(`https://www.youtube.com${href}`);
const w = await inspect('watch page sidebar');
await yt.screenshot({ path: 'test-results/watch.png' });
report(w.tiles > 0 && w.seen > 0, 'sidebar tiles found and sent to Jev');
report(w.ok.length + w.hidden.length > 0 && !w.warn, 'sidebar verdicts applied');

// 6. On-topic search stays visible; ads and Shorts
await yt.goto('https://www.youtube.com/results?search_query=kubernetes+tutorial');
await consent(yt);
const k = await inspect('search "kubernetes tutorial" (on-topic)');
await yt.screenshot({ path: 'test-results/search-kubernetes.png' });
report(k.ok.length >= 5 && k.ok.length > k.hidden.length, `on-topic search results stay visible (kept ${k.ok.length}, hidden ${k.hidden.length})`);
console.log('  hidden on-topic query (review for false positives):', k.hidden);
const extras = await yt.evaluate(() => {
  const AD = 'ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-video-renderer, ytd-display-ad-renderer, ytd-search-pyv-renderer, ytd-banner-promo-renderer';
  const ads = [...document.querySelectorAll(AD)];
  const shortLinks = [...document.querySelectorAll('a[href*="/shorts/"]')].filter((a) => !a.closest('ytd-mini-guide-entry-renderer, ytd-guide-entry-renderer'));
  // nearest ancestor with a custom-element tag name, to learn what real Shorts tiles are called
  const holder = (a) => { let e = a; while (e && !(e.tagName.includes('-') && /short|reel|lockup|video-renderer/i.test(e.tagName))) e = e.parentElement; return e; };
  const tags = {};
  for (const a of shortLinks) { const h = holder(a); const t = h ? h.tagName.toLowerCase() : 'none'; tags[t] = tags[t] || { n: 0, classified: 0 }; tags[t].n++; if (h?.dataset.yf) tags[t].classified++; }
  return { adCount: ads.length, adsVisible: ads.filter((a) => a.offsetParent !== null).length, shortLinks: shortLinks.length, tags };
});
console.log('  extras:', JSON.stringify(extras));
report(extras.adsVisible === 0, `no ad elements visible (${extras.adCount} ad elements present)`);
// 7. Fail open on real YouTube: block Jev entirely
await ctx.route('https://api.typesafe.ai/v1/systemone', (r) => r.abort());
await yt.goto('https://www.youtube.com/results?search_query=python');
await consent(yt);
await yt.waitForTimeout(25000); // 3 retries with 1+2+4 s backoff
const fo = await yt.evaluate(() => ({
  hidden: document.querySelectorAll('[data-yf="hidden"]').length,
  warn: document.getElementById('yf-warn') ? !document.getElementById('yf-warn').hidden : null,
  visibleTiles: [...document.querySelectorAll('ytd-video-renderer')].filter((t) => t.offsetParent !== null).length,
}));
await yt.screenshot({ path: 'test-results/failopen.png' });
report(fo.hidden === 0 && fo.warn === true && fo.visibleTiles > 0, `fail open with Jev blocked: ${JSON.stringify(fo)}`);

await ctx.close();
