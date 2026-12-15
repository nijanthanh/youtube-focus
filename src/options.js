const $ = (id) => document.getElementById(id);
const setStatus = (t, kind = '') => { $('status').textContent = t; $('status').className = 'status ' + kind; };
const send = (m) => chrome.runtime.sendMessage(m);

chrome.storage.local.get('apiKey').then(({ apiKey }) => {
  if (apiKey) setStatus('A key is saved. Paste a new one to replace it.', 'ok');
});

$('save').addEventListener('click', async () => {
  const apiKey = $('key').value.trim();
  if (!apiKey) { setStatus('Paste a key first.', 'err'); return; }
  setStatus('Checking…');
  const res = await send({ type: 'checkKey', apiKey });
  if (res.ok) {
    await chrome.storage.local.set({ apiKey });
    await send({ type: 'keySaved' });
    $('key').value = '';
    setStatus('Key works.', 'ok');
  } else {
    setStatus(res.status === 401 ? 'Key rejected (401).' : `Check failed: ${res.error}`, 'err');
  }
});
