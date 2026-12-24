const savedOn = (ms) => `saved ${dayOf(ms).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase())}`;
import { h, $, icon, call, startPage, favicon, hostOf, attempt, promptBox, confirmBox, note, dayOf } from '/assets/dom.js';

const main = $('main');
const later = h('div.items');
const sets = h('div.items');
const count = h('p.muted');

function laterRow(x, icons) {
  return h('div.item', { style: { opacity: x.done ? 0.55 : 1 } },
    h('input', { type: 'checkbox', checked: x.done, ariaLabel: `Mark ${x.title} as read`, title: 'Read', onchange: (e) => attempt(() => call('laterUpdate', x.id, e.target.checked)) }),
    favicon(icons[hostOf(x.url)]),
    h('div.main', null, h('a', { href: x.url, title: x.url, onclick: () => call('laterUpdate', x.id, true) }, x.title), h('small', null, `${hostOf(x.url)}, ${savedOn(x.time)}`)),
    h('button.plain', { title: 'Remove', ariaLabel: `Remove ${x.title}`, onclick: () => attempt(() => call('laterRemove', x.id)) }, icon('trash', 16)));
}

function setRow(s, icons) {
  const n = s.tabs.length;
  return h('div.item', null, icon('library'),
    h('div.main', null, h('span', null, s.name), h('small', { title: s.tabs.map((t) => t.title).join('\n') }, `${n} tab${n === 1 ? '' : 's'}, ${savedOn(s.time)}`)),
    s.tabs.slice(0, 6).map((t) => favicon(icons[hostOf(t.url)])),
    h('button', { onclick: () => attempt(() => call('setOpen', s.id)) }, 'Open'),
    h('button.plain', { title: 'Delete', ariaLabel: `Delete ${s.name}`, onclick: async () => { if (await confirmBox(`Delete "${s.name}"?`, 'The saved list is deleted. Tabs you have open stay open.', 'Delete', true)) attempt(() => call('setRemove', s.id)); } }, icon('trash', 16)));
}

async function load() {
  const data = await call('library');
  const unread = data.later.filter((x) => !x.done);
  count.textContent = data.later.length ? `${unread.length} to read` : '';
  later.replaceChildren(...(data.later.length ? [...unread, ...data.later.filter((x) => x.done)].map((x) => laterRow(x, data.icons)) : [h('p.empty', null, 'Press Alt+L on a page to keep it here, or right-click a link and choose Read link later.')]));
  sets.replaceChildren(...(data.sets.length ? data.sets.map((s) => setRow(s, data.icons)) : [h('p.empty', null, 'Save all the tabs in this workspace as a set, close them, and open them again whenever you like. Groups and pins are kept.')]));
}

main.append(h('div.head', null, h('h1', null, 'Library'),
  h('button.primary', { onclick: async () => {
    const got = await promptBox('Save open tabs', [{ label: 'Name', placeholder: 'Trip planning' }]);
    if (got) await attempt(async () => { const n = await call('setSave', got[0]); note(`Saved ${n} tab${n === 1 ? '' : 's'}`); });
  } }, 'Save open tabs')),
h('section.block', null, h('h2', null, 'Read later'), count, later), h('section.block', null, h('h2', null, 'Saved tabs'), sets));
window.quantum.on('changed', (kind) => { if (kind === 'library') load(); });
await startPage();
load();
