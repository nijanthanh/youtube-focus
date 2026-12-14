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

export const watchPage = () => `<!doctype html><title>watch</title>
<ytd-masthead><div id="end"><div id="buttons"><button id="avatar">me</button></div></div></ytd-masthead>
<div id="player"><ytd-video-renderer><a href="/watch?v=mainVIDEO01"></a><a id="video-title">Main video</a></ytd-video-renderer></div>
<div id="secondary">${[...VIDEOS.related, ...VIDEOS.unrelated].map(([i, t, c]) => tile('ytd-compact-video-renderer', i, t, c)).join('\n')}</div>`;

export const homePage = () => `<!doctype html><title>home</title>
<ytd-masthead><div id="end"><div id="buttons"></div></div></ytd-masthead>
<ytd-browse page-subtype="home"><ytd-rich-grid-renderer><h2 id="feed">HOME FEED</h2></ytd-rich-grid-renderer></ytd-browse>`;
