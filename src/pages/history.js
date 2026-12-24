import { h, $, icon, call, startPage, favicon, hostOf, dayOf, timeOf, debounce, attempt } from '/assets/dom.js';

const main = $('main');
const search = h('input', { type: 'search', placeholder: 'Search history', ariaLabel: 'Search history', style: { width: '260px' } });
const list = h('div.items');
const more = h('button', { hidden: true }, 'Show older');
let oldest = Infinity;
let lastDay = '';

async function load(reset) {
  if (reset) { oldest = Infinity; lastDay = ''; }
  const { items, icons } = await call('history', search.value, 200, oldest === Infinity ? 0 : oldest);
  if (reset) list.replaceChildren();
  for (const v of items) {
    const day = dayOf(v.time);
    if (day !== lastDay) { lastDay = day; list.append(h('h2.day', null, day)); }
    const el = h('div.item', null, h('span.when', null, timeOf(v.time)), favicon(icons[hostOf(v.url)]),
      h('div.main', null, h('a', { href: v.url, title: v.url }, v.title || v.url), h('small', null, hostOf(v.url))),
      h('button.plain', { title: 'Remove', ariaLabel: `Remove ${v.title || v.url}`, onclick: () => attempt(async () => { await call('historyRemove', [v.id]); el.remove(); }) }, icon('close', 16)));
    list.append(el);
    oldest = v.time;
  }
  more.hidden = items.length < 200;
  if (!list.childElementCount) list.append(h('p.empty', null, search.value ? 'Nothing in your history matches.' : 'Pages you visit show up here.'));
}

/** Closed tabs and windows from this session; clicking one brings it back with its own history. */
const recent = h('section');
async function drawRecent() {
  const { tabs, windows } = await call('recent');
  const chip = (glyph, title, tip, fn) => h('button', { title: tip, onclick: () => attempt(fn) }, glyph, h('span', null, title));
  recent.replaceChildren(...(tabs.length + windows.length ? [h('h2.day', null, 'Recently closed'), h('div.chips', null,
    windows.slice(0, 3).map((w) => chip(icon('window', 16), `Window with ${w.count} tab${w.count === 1 ? '' : 's'}`, w.title, () => call('reopenWindow', w.at))),
    tabs.slice(0, 8).map((t) => chip(favicon(t.favicon), t.title, t.url, () => call('reopenTab', t.at))))] : []));
}

more.onclick = () => load(false);
search.addEventListener('input', debounce(() => load(true), 150));
main.append(h('div.head', null, h('h1', null, 'History'), search, h('button', { onclick: () => call('open', 'quantum://settings/#privacy', { newTab: false }) }, 'Clear data')), recent, list, more);
await startPage();
load(true);
drawRecent();
addEventListener('focus', drawRecent);
window.quantum.on('changed', (kind) => { if (kind === 'history') { load(true); drawRecent(); } });
