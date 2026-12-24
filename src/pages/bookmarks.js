import { h, $, icon, call, startPage, favicon, hostOf, attempt, promptBox, confirmBox } from '/assets/dom.js';

const main = $('main');
const search = h('input', { type: 'search', placeholder: 'Search bookmarks', ariaLabel: 'Search bookmarks', style: { width: '240px' } });
const list = h('div.items');
let data = { root: { children: [] }, icons: {} };
let dragging = null;

const flat = (n) => n.children.flatMap((c) => (c.children ? flat(c) : [c]));
const count = (n) => flat(n).length;

async function edit(b) {
  const got = await promptBox(b.url ? 'Edit bookmark' : 'Rename folder', [{ label: 'Name', value: b.title }, ...(b.url ? [{ label: 'Address', value: b.url }] : [])]);
  if (got) attempt(() => call('bookmarkUpdate', b.id, { title: got[0] || b.title, ...(b.url ? { url: got[1] } : {}) }));
}

async function remove(b) {
  const n = b.children ? count(b) : 0;
  if (n && !(await confirmBox(`Delete "${b.title}"?`, `The folder and its ${n} bookmark${n === 1 ? '' : 's'} will be deleted.`, 'Delete', true))) return;
  attempt(() => call('bookmarkRemove', b.id));
}

function line(b, parent, index) {
  const el = h('div.item', {
    draggable: true,
    ondragstart: (e) => { dragging = b.id; e.stopPropagation(); }, ondragover: (e) => { if (dragging && dragging !== b.id) { e.preventDefault(); e.stopPropagation(); el.style.boxShadow = b.children ? 'inset 0 0 0 2px var(--accent)' : 'inset 0 2px var(--accent)'; } },
    ondragleave: () => { el.style.boxShadow = ''; },
    ondrop: (e) => { e.preventDefault(); e.stopPropagation(); el.style.boxShadow = ''; if (dragging === b.id) return; attempt(() => (b.children ? call('bookmarkMove', dragging, b.id, b.children.length) : call('bookmarkMove', dragging, parent, index))); dragging = null; },
  }, b.children ? icon('folder') : favicon(data.icons[hostOf(b.url)]),
  h('div.main', null, b.children ? h('span', null, b.title) : h('a', { href: b.url, title: b.url }, b.title), h('small', null, b.children ? `${count(b)} bookmark${count(b) === 1 ? '' : 's'}` : hostOf(b.url))),
  h('button.plain', { title: 'Edit', ariaLabel: `Edit ${b.title}`, onclick: () => edit(b) }, icon('edit', 16)), h('button.plain', { title: 'Delete', ariaLabel: `Delete ${b.title}`, onclick: () => remove(b) }, icon('trash', 16)));
  return el;
}

const walk = (node) => node.children.map((b, i) => (b.children ? h('div', null, line(b, node.id, i), h('div', { style: { 'padding-left': '26px' } }, walk(b))) : line(b, node.id, i)));

function render() {
  const q = search.value.toLowerCase();
  const rows = q ? flat(data.root).filter((b) => `${b.title} ${b.url}`.toLowerCase().includes(q)).map((b) => line(b, 'bar', 0)) : walk(data.root);
  list.replaceChildren(...(rows.length ? rows : [h('p.empty', null, q ? 'No bookmark matches.' : 'No bookmarks yet. Press Ctrl+D on a page to add one, or import them from another browser.')]));
}

const load = async () => { data = await call('bookmarks'); render(); };
search.addEventListener('input', render);
window.quantum.on('changed', (kind) => { if (kind === 'bookmarks') load(); });

main.append(h('div.head', null, h('h1', null, 'Bookmarks'), search,
  h('button', { onclick: async () => { const got = await promptBox('Add bookmark', [{ label: 'Name' }, { label: 'Address', placeholder: 'example.com' }], 'Add'); if (got) attempt(() => call('bookmarkAdd', { title: got[0], url: got[1] })); } }, 'Add'),
  h('button', { onclick: async () => { const got = await promptBox('New folder', [{ label: 'Name' }], 'Create'); if (got) attempt(() => call('bookmarkAdd', { title: got[0], folder: true })); } }, 'New folder'),
  h('button', { onclick: () => attempt(() => call('bookmarksImport')) }, 'Import'), h('button', { onclick: () => attempt(() => call('bookmarksExport')) }, 'Export')), list);
await startPage();
load();
