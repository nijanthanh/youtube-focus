const $ = (id) => document.getElementById(id);

// Everything after "?next=" is the original URL (the redirect rule does not encode it).
function nextUrl() {
  const raw = location.search.startsWith('?next=') ? location.search.slice(6) : '';
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' && /(^|\.)youtube\.com$/.test(u.hostname)) return u.href;
  } catch {}
  return 'https://www.youtube.com/';
}

$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const topic = $('topic').value.trim();
  if (!topic) return;
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  $('msg').textContent = 'Checking…';
  const res = await chrome.runtime.sendMessage({ type: 'checkTopic', topic });
  btn.disabled = false;
  if (res.valid) location.replace(nextUrl());
  else if (res.verdict === 'unclear') $('msg').textContent = 'Be more specific about what you want to learn or work on.';
  else if (res.error) $('msg').textContent = res.status === 401 ? 'API key problem. Check the options page.' : "Couldn't check the topic, try again.";
  else $('msg').textContent = "That doesn't look like focused work.";
});
