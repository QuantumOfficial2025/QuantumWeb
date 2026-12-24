const el = (id) => document.getElementById(id);
const [left, mid, right] = el('word').children;
let words = [];
let at = 0;
let timer = null;
let speed = (await quantum.storage.get('speed')) || 320;

const TEXT = `(() => {
  const box = document.querySelector('article') || document.querySelector('main') || document.body;
  const parts = [...box.querySelectorAll('p')].map((p) => p.innerText.trim()).filter((t) => t.split(/\\s+/).length > 6);
  return (parts.length ? parts.join('\\n') : box.innerText).slice(0, 200000);
})()`;

function draw() {
  const word = words[at] || '';
  // Holding one letter still, a little left of the middle, lets the eye stay in one place.
  const pivot = Math.min(4, Math.floor((word.length + 1) / 4));
  left.textContent = word.slice(0, pivot);
  mid.textContent = word[pivot] || '';
  right.textContent = word.slice(pivot + 1);
  el('place').max = Math.max(0, words.length - 1);
  el('place').value = at;
  el('label').textContent = `${speed} words a minute`;
  const left_ = (words.length - at) / speed;
  el('info').textContent = words.length ? `${words.length.toLocaleString()} words, about ${left_ < 1 ? 'a minute' : `${Math.ceil(left_)} minutes`} left` : 'Open an article, then press Start.';
}

function stop() { clearTimeout(timer); timer = null; el('play').textContent = 'Start'; }
function step() {
  if (at >= words.length - 1) { at = 0; return stop(); }
  at++;
  draw();
  const pause = /[.!?]["')]?$/.test(words[at]) ? 2.2 : /[,;:]$/.test(words[at]) ? 1.5 : words[at].length > 9 ? 1.3 : 1;
  timer = setTimeout(step, (60000 / speed) * pause);
}
async function load() {
  stop();
  at = 0;
  words = [];
  try { const tab = await quantum.tabs.active(); if (tab) words = (await quantum.pages.run(TEXT, tab.id)).split(/\s+/).filter(Boolean); } catch { /* not a web page */ }
  draw();
}

el('play').onclick = async () => {
  if (timer) return stop();
  if (!words.length) await load();
  if (words.length) { el('play').textContent = 'Pause'; step(); }
};
el('back').onclick = () => { at = Math.max(0, at - 20); draw(); };
el('speed').value = speed;
el('speed').oninput = (e) => { speed = Number(e.target.value); quantum.storage.set('speed', speed); draw(); };
el('place').oninput = (e) => { at = Number(e.target.value); draw(); };
quantum.tabs.onActivated(load);
quantum.tabs.onUpdated(() => { if (!timer) load(); });
load();
