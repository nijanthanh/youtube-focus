// Minimal imitations of YouTube pages using the element names the content script targets.
// These prove the extension's logic; selectors against the real site are verified in the live test.
const tile = (tag, id, title, channel) =>
  `<${tag}><a href="/watch?v=${id}&list=RD${id}&start_radio=1"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a>
   <a id="video-title" title="${title}">${title}</a><ytd-channel-name><span id="text">${channel}</span></ytd-channel-name></${tag}>`;

export const VIDEOS = {
  related: [
    ['k8sAAAAAAA1', 'Kubernetes tutorial for beginners', 'TechWorld'],
    ['k8sAAAAAAA2', 'Docker and Kubernetes deep dive', 'DevOps Toolkit'],
  ],
  unrelated: [
    ['nflAAAAAAA1', 'Super Bowl halftime show full performance', 'NFL'],
    ['catAAAAAAA1', 'Funny cats compilation', 'Cats'],
  ],
};

const short = (id, title) =>
  `<ytm-shorts-lockup-view-model-v2><ytm-shorts-lockup-view-model><a href="/shorts/${id}"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a><span class="shortsLockupViewModelHostMetadataTitle">${title}</span><a href="/shorts/${id}"></a></ytm-shorts-lockup-view-model></ytm-shorts-lockup-view-model-v2>`;
export const SHORTS = [['shortGOOD01', 'Kubernetes pods in 60 seconds'], ['shortBAD001', 'Dance challenge goes wrong']];
const ad = '<ytd-ad-slot-renderer><a href="/watch?v=adVIDEO0001">Sponsored: Buy ERP now</a></ytd-ad-slot-renderer>';

export const searchPage = () => `<!doctype html><title>search</title>
<ytd-masthead><div id="end"><div id="buttons"><button id="avatar">me</button></div></div></ytd-masthead>
<ytd-search><div id="results">
${ad}
${[...VIDEOS.related, ...VIDEOS.unrelated].map(([i, t, c]) => tile('ytd-video-renderer', i, t, c)).join('\n')}
<grid-shelf-view-model id="shelf-mixed"><yt-shelf-header-layout>Shorts</yt-shelf-header-layout>${SHORTS.map(([i, t]) => short(i, t)).join('\n')}</grid-shelf-view-model>
<grid-shelf-view-model id="shelf-bad"><yt-shelf-header-layout>More Shorts</yt-shelf-header-layout>${short('shortBAD002', 'Prank gone wrong')}</grid-shelf-view-model>
</div></ytd-search>`;

// Main videos for /watch?v=<id>: title and channel as the real page renders them.
export const WATCH = {
  mainVIDEO01: ['Kubernetes cluster setup walkthrough', 'TechWorld'],
  badMAIN0001: ['Super Bowl halftime show full performance', 'NFL'],
  meh_MAIN001: ['meh video about nothing in particular', 'Misc'],
  bad2MAIN001: ['Celebrity gossip roundup', 'Gossip TV'],
  slowMAIN001: ['Super Bowl halftime show, slow check', 'NFL'],
};

// A one-second silent muted clip, so tests can observe the player being paused and resumed.
const wav = (() => {
  const n = 8000, b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return `data:audio/wav;base64,${b.toString('base64')}`;
})();

export const watchPage = (id = 'mainVIDEO01') => {
  const [title, channel] = WATCH[id] ?? ['Main video', 'Chan'];
  return `<!doctype html><title>${title} - YouTube</title>
<ytd-masthead><div id="end"><div id="buttons"><button id="avatar">me</button></div></div></ytd-masthead>
<ytd-watch-flexy video-id="${id}"><div id="player"><video id="main" src="${wav}" muted loop autoplay></video></div>
<ytd-watch-metadata><h1><yt-formatted-string>${title}</yt-formatted-string></h1><ytd-channel-name><a href="/@c">${channel}</a></ytd-channel-name></ytd-watch-metadata></ytd-watch-flexy>
<div id="secondary">${[...VIDEOS.related, ...VIDEOS.unrelated].map(([i, t, c]) => tile('ytd-compact-video-renderer', i, t, c)).join('\n')}</div>`;
};

export const homePage = () => `<!doctype html><title>home</title>
<ytd-masthead><div id="end"><div id="buttons"></div></div></ytd-masthead>
<ytd-browse page-subtype="home"><ytd-rich-grid-renderer><h2 id="feed">HOME FEED</h2></ytd-rich-grid-renderer></ytd-browse>`;
