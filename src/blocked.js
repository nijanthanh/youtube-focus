// Block page for off-topic /watch pages. Query: ?v=<video id>&title=<title>. Everything is rendered
// with textContent; the id is validated before it is turned into a URL.
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const id = params.get('v') ?? '';
const validId = /^[\w-]{11}$/.test(id);

$('title').textContent = params.get('title') || '(untitled)';
chrome.runtime.sendMessage({ type: 'getState' }).then((s) => { $('topic').textContent = s?.topic ?? '(none)'; });

$('back').addEventListener('click', () => {
  if (history.length > 1) history.back();
  else location.replace('https://www.youtube.com/');
});

$('anyway').addEventListener('click', async () => {
  if (!validId) return;
  $('anyway').disabled = true;
  const res = await chrome.runtime.sendMessage({ type: 'allowVideo', id });
  if (res?.error) { $('anyway').disabled = false; $('msg').textContent = "Couldn't allow this video."; return; }
  location.replace(`https://www.youtube.com/watch?v=${id}`);
});
