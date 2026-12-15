// Jev activity log page. Reads the log the service worker keeps in chrome.storage.local.
import { LOG_KEY } from './activity-log.js';

const $ = (id) => document.getElementById(id);
const PURPOSE = { topic: 'Topic check', videos: 'Video batch', watch: 'Watch page', key: 'Key check' };

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) n.append(k);
  return n;
}

function itemsTable(entry) {
  if (!entry.items?.length) return null;
  const isVideo = entry.purpose === 'videos' || entry.purpose === 'watch';
  const head = el('tr', {}, ...(isVideo ? ['Video', 'Channel'] : ['Question']).map((t) => el('th', { textContent: t })),
    el('th', { textContent: 'P(yes)' }), el('th', { textContent: 'Decision' }));
  const rows = entry.items.map((i) => el('tr', {},
    ...(isVideo ? [el('td', { textContent: i.title ?? i.id }), el('td', { textContent: i.channel ?? '' })]
      : [el('td', { textContent: i.question ?? i.id })]),
    el('td', { className: 'p', textContent: i.p == null ? 'n/a' : i.p.toFixed(2) }),
    el('td', { className: i.decision ?? '', textContent: i.decision ?? 'n/a' })));
  return el('table', {}, el('thead', {}, head), el('tbody', {}, ...rows));
}

function renderEntry(e) {
  const sum = el('summary', {},
    el('span', { className: 'purpose', textContent: PURPOSE[e.purpose] ?? e.purpose }),
    ...(e.topic ? [el('span', { className: 'topic', textContent: e.topic })] : []),
    el('span', { className: 'when', textContent: new Date(e.ts).toLocaleString() }),
    el('span', { className: 'meta', textContent: `${e.latencyMs} ms${e.attempts > 1 ? ` · ${e.attempts} attempts` : ''}${e.items?.length > 1 ? ` · ${e.items.length} videos` : ''}` }),
    ...(e.ok ? [] : [el('span', { className: 'tag err', textContent: e.httpStatus ? `error ${e.httpStatus}` : 'error' })]),
    ...(e.failOpen ? [el('span', { className: 'tag open', textContent: 'failed open' })] : []));
  const body = el('div', { className: 'body' });
  if (e.error) body.append(el('div', { className: 'errmsg', textContent: e.error }));
  const t = itemsTable(e);
  if (t) body.append(t);
  body.append(el('div', { className: 'meta', textContent: `model ${e.model ?? 'n/a'}` }),
    el('details', { className: 'raw' }, el('summary', { textContent: 'Raw JSON' }),
      el('pre', { textContent: JSON.stringify({ request: e.request, response: e.response }, null, 2) })));
  return el('details', { className: 'entry' + (e.ok ? '' : ' err') }, sum, body);
}

async function render() {
  const { [LOG_KEY]: log = [] } = await chrome.storage.local.get(LOG_KEY);
  $('count').textContent = `${log.length} ${log.length === 1 ? 'entry' : 'entries'}`;
  $('clear').disabled = !log.length;
  const open = new Set([...document.querySelectorAll('details[data-id][open]')].map((d) => d.dataset.id));
  const rawOpen = new Set([...document.querySelectorAll('details[data-id] details.raw[open]')].map((d) => d.closest('[data-id]').dataset.id));
  $('list').replaceChildren(...(log.length
    ? log.slice().reverse().map((e) => {
      const d = renderEntry(e);
      d.dataset.id = e.id;
      d.open = open.has(e.id);
      d.querySelector('details.raw').open = rawOpen.has(e.id);
      return d;
    })
    : [el('div', { className: 'empty', textContent: 'No Jev calls yet. Turn on focus mode and open YouTube.' })]));
}

$('clear').addEventListener('click', async () => { await chrome.storage.local.remove(LOG_KEY); });
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c[LOG_KEY]) render(); });
render();
