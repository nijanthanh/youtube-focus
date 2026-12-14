const $ = (id) => document.getElementById(id);
const send = (m) => chrome.runtime.sendMessage(m);

async function reloadYouTubeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && /^https?:\/\/([^/]*\.)?youtube\.com\//.test(tab.url)) chrome.tabs.reload(tab.id);
}

function render(s) {
  $('focus').checked = s.focusOn;
  $('focus').disabled = !s.hasKey;
  $('nokey').hidden = s.hasKey;
  $('topic').hidden = !(s.focusOn && s.topic);
  $('topicText').textContent = s.topic ?? '';
}

$('focus').addEventListener('change', async (e) => {
  const res = await send({ type: 'setFocus', on: e.target.checked });
  if (res.error) $('err').textContent = res.error;
  render(await send({ type: 'getState' }));
  reloadYouTubeTab();
});
$('change').addEventListener('click', async () => {
  render(await send({ type: 'clearTopic' }));
  reloadYouTubeTab();
});
$('opts').addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });

send({ type: 'getState' }).then(render);
