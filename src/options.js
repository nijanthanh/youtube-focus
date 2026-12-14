const $ = (id) => document.getElementById(id);
const send = (m) => chrome.runtime.sendMessage(m);

chrome.storage.local.get('apiKey').then(({ apiKey }) => {
  if (apiKey) $('status').textContent = 'A key is saved. Paste a new one to replace it.';
});

$('save').addEventListener('click', async () => {
  const apiKey = $('key').value.trim();
  if (!apiKey) { $('status').textContent = 'Paste a key first.'; return; }
  $('status').textContent = 'Checking…';
  const res = await send({ type: 'checkKey', apiKey });
  if (res.ok) {
    await chrome.storage.local.set({ apiKey });
    await send({ type: 'keySaved' });
    $('key').value = '';
    $('status').textContent = 'Key works.';
  } else {
    $('status').textContent = res.status === 401 ? 'Key rejected (401).' : `Check failed: ${res.error}`;
  }
});
