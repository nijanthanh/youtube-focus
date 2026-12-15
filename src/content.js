// Content script on youtube.com. Never sees the API key: it sends {topic, videos} to the
// service worker and applies the verdicts. Fail open: tiles are visible until Jev says unrelated.
(() => {
  const DEBOUNCE_MS = 300;
  const BATCH_SIZE = 20;
  const MAX_PARALLEL = 3;

  const TILE_SELECTOR = [
    'ytd-video-renderer', 'ytd-compact-video-renderer', 'yt-lockup-view-model',
    // "People also search for" carousel on search pages (found in real Chrome: it was never filtered).
    'ytd-grid-video-renderer',
    // Shorts tiles (search results and sidebar); verified against the live DOM in the live test.
    'ytd-reel-item-renderer', 'ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2',
  ].join(', ');
  const WATCH_ID = /(?:[?&]v=|\/shorts\/)([\w-]{11})/;

  let state = { focusOn: false, topic: null, hasKey: false };
  let epoch = 0; // bumped on each page navigation or state change; stale answers are dropped
  let hidden = new Map(); // video id -> {id,title,channel,thumb,href}
  let warning = null; // null | 'key' | 'jev'
  let queue = [];
  let timer = null;
  let inflight = 0;

  const WATCH_TIMEOUT_MS = 4000; // slower than this and the video plays (fail open)
  const META_WAIT_MS = 2500;

  const send = (m) => chrome.runtime.sendMessage(m);
  const filtering = () => state.focusOn && !!state.topic;

  function pageKind() {
    if (location.pathname === '/results') return 'search';
    if (location.pathname === '/watch') return 'watch';
    return null;
  }

  // Search results anywhere on the search page; on the watch page only the sidebar (not the player).
  function candidateTiles() {
    const kind = pageKind();
    if (!kind) return [];
    const scope =
      kind === 'search'
        ? document
        : document.querySelector('#secondary, ytd-watch-next-secondary-results-renderer');
    if (!scope) return [];
    // Outermost only: Shorts tiles nest (ytm-shorts-lockup-view-model inside ...-v2).
    return [...scope.querySelectorAll(TILE_SELECTOR)].filter((t) => !t.parentElement?.closest(TILE_SELECTOR));
  }

  function readTile(tile) {
    const a = tile.querySelector('a[href*="/watch?v="], a[href*="/shorts/"]');
    const id = a && WATCH_ID.exec(a.getAttribute('href'))?.[1];
    if (!id) return null;
    const titleEl = tile.querySelector(
      '#video-title, a.yt-lockup-metadata-view-model__title, .yt-lockup-metadata-view-model__title, .shortsLockupViewModelHostMetadataTitle, #video-title-link, h3',
    );
    const title = (titleEl?.getAttribute('title') || titleEl?.textContent || '').trim();
    const channelEl = tile.querySelector(
      'ytd-channel-name #text, #channel-name #text, .yt-content-metadata-view-model__metadata-text, #channel-name',
    );
    const channel = (channelEl?.textContent || '').trim();
    if (!title) return null;
    return { id, title: title.slice(0, 200), channel: channel.slice(0, 100), thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, href: a.getAttribute('href').includes('/shorts/') ? `/shorts/${id}` : `/watch?v=${id}` };
  }

  function scan() {
    if (!filtering()) return;
    for (const tile of candidateTiles()) {
      if (tile.dataset.yfSeen) continue;
      const v = readTile(tile);
      if (!v) continue; // title not rendered yet; the next mutation rescans
      tile.dataset.yfSeen = v.id;
      queue.push({ ...v, tile });
    }
    if (queue.length && !timer) timer = setTimeout(flush, DEBOUNCE_MS);
  }

  function flush() {
    timer = null;
    while (queue.length && inflight < MAX_PARALLEL) runBatch(queue.splice(0, BATCH_SIZE));
    if (queue.length) timer = setTimeout(flush, DEBOUNCE_MS);
  }

  const SHELF_SELECTOR = 'grid-shelf-view-model, ytd-reel-shelf-renderer, ytd-shelf-renderer';

  // A shelf (for example the Shorts shelf) whose tiles are all hidden is hidden too, header included.
  function collapseShelves() {
    for (const shelf of document.querySelectorAll(SHELF_SELECTOR)) {
      const tiles = [...shelf.querySelectorAll(TILE_SELECTOR)].filter((t) => !t.parentElement?.closest(TILE_SELECTOR));
      if (tiles.length && tiles.every((t) => t.dataset.yf === 'hidden')) shelf.dataset.yf = 'hidden';
    }
  }

  async function runBatch(batch) {
    inflight++;
    const myEpoch = epoch;
    let res;
    try {
      res = await send({ type: 'classify', videos: batch.map(({ id, title, channel }) => ({ id, title, channel })) });
    } catch (e) {
      res = { error: String(e) };
    }
    inflight--;
    if (myEpoch !== epoch) return;
    if (res?.error) {
      warning = res.status === 401 ? 'key' : 'jev';
      renderIcon();
    } else {
      for (const v of batch) {
        const related = res.verdicts[v.id];
        if (related === false) {
          v.tile.dataset.yf = 'hidden';
          hidden.set(v.id, { id: v.id, title: v.title, channel: v.channel, thumb: v.thumb, href: v.href });
        } else {
          v.tile.dataset.yf = 'ok';
        }
      }
      collapseShelves();
      renderIcon();
    }
    if (queue.length) flush();
  }

  // ---- hidden-videos icon and panel ----
  const mastheadSlot = () =>
    document.querySelector('ytd-masthead #end #buttons') || document.querySelector('ytd-masthead #end');

  function ensureIcon() {
    let btn = document.getElementById('yf-btn');
    if (btn && document.contains(btn)) {
      // Re-home into the masthead if it has appeared since we fell back to floating.
      const slot = mastheadSlot();
      if (btn.classList.contains('yf-floating') && slot) { btn.classList.remove('yf-floating'); slot.prepend(btn); }
      return btn;
    }
    btn = document.createElement('button');
    btn.id = 'yf-btn';
    btn.title = 'Videos hidden by YouTube Focus';
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/></svg><span id="yf-count">0</span><span id="yf-warn" hidden>!</span>';
    btn.addEventListener('click', () => {
      const p = document.getElementById('yf-panel');
      p.hidden = !p.hidden;
      renderPanel();
    });
    const slot = mastheadSlot();
    if (slot) slot.prepend(btn);
    else { btn.classList.add('yf-floating'); document.documentElement.append(btn); }
    const panel = document.createElement('div');
    panel.id = 'yf-panel';
    panel.hidden = true;
    document.documentElement.append(panel);
    return btn;
  }

  function renderIcon() {
    if (!state.focusOn) return removeUi();
    ensureIcon();
    document.getElementById('yf-count').textContent = String(hidden.size);
    document.getElementById('yf-warn').hidden = !warning;
    renderPanel();
  }

  function renderPanel() {
    const panel = document.getElementById('yf-panel');
    if (!panel || panel.hidden) return;
    panel.textContent = '';
    if (warning) {
      const w = document.createElement('div');
      w.className = 'yf-warn-msg';
      if (warning === 'key') {
        w.append('Jev rejected the API key, so filtering is off. ');
        const a = document.createElement('a');
        a.textContent = 'Open options';
        a.addEventListener('click', () => send({ type: 'openOptions' }));
        w.append(a);
      } else {
        w.textContent = 'Jev is slow or unreachable. Videos are shown unfiltered until it answers.';
      }
      panel.append(w);
    }
    if (!hidden.size) {
      const e = document.createElement('div');
      e.textContent = 'Nothing hidden on this page.';
      panel.append(e);
    }
    for (const v of hidden.values()) {
      const a = document.createElement('a');
      a.className = 'yf-item';
      a.href = v.href;
      const img = document.createElement('img');
      img.src = v.thumb;
      const box = document.createElement('div');
      const t = document.createElement('div'); t.className = 'yf-title'; t.textContent = v.title;
      const c = document.createElement('div'); c.className = 'yf-channel'; c.textContent = v.channel;
      box.append(t, c);
      a.append(img, box);
      panel.append(a);
    }
  }

  function removeUi() {
    document.getElementById('yf-btn')?.remove();
    document.getElementById('yf-panel')?.remove();
  }

  // ---- watch page guard ----
  // Opening an off-topic /watch page replaces it with the block page. The video is paused while
  // Jev decides and resumed if it is allowed (or if Jev is slow or down: fail open).
  let guarding = false; // a check is in flight: keep the video paused
  let pausedByUs = false;
  let checkedId = null; // video id already guarded since the last reset
  const inflightWatch = new Map(); // `${topic}\n${id}` -> promise, so duplicate events share one Jev call

  const mainVideo = () => document.querySelector('video');

  function holdVideo() {
    const v = mainVideo();
    if (v && !v.paused) { v.pause(); pausedByUs = true; }
  }

  function releaseVideo() {
    guarding = false;
    const v = mainVideo();
    if (v && pausedByUs) v.play().catch(() => {});
    pausedByUs = false;
  }

  // Autoplay and the player's own scripts may start playback again while the check is pending.
  document.addEventListener('play', (e) => {
    if (guarding && e.target instanceof HTMLMediaElement) { e.target.pause(); pausedByUs = true; }
  }, true);

  const videoIdOfPage = () => new URLSearchParams(location.search).get('v');

  // Title and channel of the video this page is for. On SPA navigations the old metadata can linger,
  // so wait for the watch element to carry the new video id (when it exposes one).
  function readWatchMeta(id) {
    const flexy = document.querySelector('ytd-watch-flexy');
    const fresh = !flexy?.hasAttribute('video-id') || flexy.getAttribute('video-id') === id;
    const titleEl = document.querySelector('ytd-watch-metadata h1, #title h1, h1.ytd-watch-metadata');
    let title = fresh ? (titleEl?.textContent || '').trim() : '';
    if (!title && fresh) title = document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube$/, '').trim();
    const channelEl = document.querySelector(
      'ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a, #upload-info ytd-channel-name a, #owner #channel-name',
    );
    const channel = fresh ? (channelEl?.textContent || '').trim() : '';
    return title && title !== 'YouTube' ? { id, title: title.slice(0, 200), channel: channel.slice(0, 100) } : null;
  }

  async function waitForMeta(id, myEpoch) {
    const t0 = Date.now();
    for (;;) {
      if (myEpoch !== epoch) return null;
      const m = readWatchMeta(id);
      if (m && (m.channel || Date.now() - t0 > 600)) return m; // channel renders a beat after the title
      if (Date.now() - t0 > META_WAIT_MS) return m;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  function askJev(video) {
    const key = `${state.topic}\n${video.id}`;
    if (!inflightWatch.has(key)) {
      const p = send({ type: 'checkWatch', video }).catch((e) => ({ error: String(e) }));
      inflightWatch.set(key, p);
      p.finally(() => inflightWatch.delete(key));
    }
    return inflightWatch.get(key);
  }

  function showBanner(text, linkText, onLink) {
    let b = document.getElementById('yf-banner');
    if (!b) {
      b = document.createElement('div');
      b.id = 'yf-banner';
      document.documentElement.append(b);
    }
    b.textContent = text;
    if (linkText) {
      const a = document.createElement('a');
      a.textContent = ` ${linkText}`;
      a.addEventListener('click', onLink);
      b.append(a);
    }
    const x = document.createElement('button');
    x.textContent = '×';
    x.title = 'Dismiss';
    x.addEventListener('click', () => b.remove());
    b.append(x);
  }

  async function guardWatch() {
    document.getElementById('yf-banner')?.remove();
    const id = videoIdOfPage();
    if (!filtering() || pageKind() !== 'watch' || !id) return releaseVideo();
    if (checkedId === id) return;
    checkedId = id;
    const myEpoch = epoch;
    guarding = true;
    holdVideo();

    const video = await waitForMeta(id, myEpoch);
    if (myEpoch !== epoch) return;
    if (!video) { warning = 'jev'; renderIcon(); showBanner("Couldn't read this video, so it isn't checked."); return releaseVideo(); }

    let timer;
    const res = await Promise.race([
      askJev(video),
      new Promise((r) => { timer = setTimeout(() => r({ error: 'timeout', slow: true }), WATCH_TIMEOUT_MS); }),
    ]);
    clearTimeout(timer);
    if (myEpoch !== epoch) return;

    if (res?.error) {
      warning = res.status === 401 ? 'key' : 'jev';
      renderIcon();
      if (res.status === 401) showBanner('Jev rejected the API key, so this video was not checked.', 'Open options', () => send({ type: 'openOptions' }));
      else showBanner(res.slow ? 'Jev is slow, so this video was not checked.' : 'Jev is unreachable, so this video was not checked.');
      return releaseVideo();
    }
    if (res.related === false) {
      const q = new URLSearchParams({ v: id, title: video.title });
      return location.replace(`${chrome.runtime.getURL('src/blocked.html')}?${q}`); // video stays paused
    }
    releaseVideo();
  }

  // ---- lifecycle ----
  function reset() {
    epoch++;
    queue = [];
    clearTimeout(timer);
    timer = null;
    hidden = new Map();
    warning = null;
    checkedId = null;
    for (const t of document.querySelectorAll('[data-yf-seen], [data-yf]')) {
      delete t.dataset.yfSeen;
      delete t.dataset.yf;
    }
    document.getElementById('yf-panel')?.setAttribute('hidden', '');
  }

  function setHomeNote() {
    const note = state.topic ? `Focus mode: ${state.topic}. Use search to find videos.` : 'Focus mode is on.';
    document.querySelectorAll('ytd-browse[page-subtype="home"]').forEach((b) => b.setAttribute('data-yf-note', note));
  }

  function applyState(s) {
    const was = filtering();
    state = s;
    const root = document.documentElement;
    if (s.focusOn) {
      root.setAttribute('data-yf-focus', '');
      setHomeNote();
    } else {
      root.removeAttribute('data-yf-focus');
    }
    if (was || filtering()) reset();
    renderIcon();
    scan();
    guardWatch();
  }

  // Cheap debounce for DOM mutations: YouTube mutates constantly.
  let scanQueued = false;
  new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => { scanQueued = false; scan(); if (state.focusOn) { ensureIcon(); setHomeNote(); } });
  }).observe(document, { childList: true, subtree: true });

  // Pause early on SPA navigations so the old video does not keep playing while the next one is checked.
  document.addEventListener('yt-navigate-start', () => {
    if (filtering() && pageKind() === 'watch') { guarding = true; holdVideo(); }
  });

  document.addEventListener('yt-navigate-finish', () => {
    reset();
    applyState({ ...state });
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'stateChanged') applyState(msg.state);
  });

  send({ type: 'getState' }).then(applyState).catch(() => {});
})();
