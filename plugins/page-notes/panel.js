const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const area = document.querySelector('textarea');
const site = document.querySelector('#site');
let key = null;
let timer;

async function save() {
  clearTimeout(timer);
  timer = null;
  if (key === null) return;
  if (area.value) await quantum.storage.set(key, area.value); else await quantum.storage.remove(key);
  quantum.runtime.broadcast('saved');
}

async function show() {
  if (timer) await save(); // finish the old site's note before switching
  const tab = await quantum.tabs.active();
  const next = tab ? host(tab.url) : '';
  if (next === key) return;
  key = next;
  site.textContent = key || 'New tab';
  area.value = (await quantum.storage.get(key)) || '';
}

area.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(save, 400); });
quantum.runtime.onMessage(async (message) => { if (message === 'changed') area.value = (await quantum.storage.get(key)) || ''; });
quantum.tabs.onActivated(show);
quantum.tabs.onUpdated(show);
show();
