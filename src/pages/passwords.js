import { h, $, icon, call, startPage, attempt, modal, promptBox, confirmBox, note } from '/assets/dom.js';

const main = $('main');
const search = h('input', { type: 'search', placeholder: 'Search passwords', ariaLabel: 'Search passwords', style: { width: '220px' } });
const list = h('div.items');
const extra = h('div');
let data = { list: [], never: [] };
const site = (origin) => origin.replace(/^https?:\/\/(www\.)?/, '');

const show = async (l) => {
  const password = await attempt(() => call('passwordReveal', l.id));
  if (password === undefined) return;
  modal((close) => [h('h2', null, site(l.origin)), h('label.field', null, h('span', null, 'Username'), h('input', { value: l.username, readOnly: true })), h('label.field', null, h('span', null, 'Password'), h('input.code', { value: password, readOnly: true })),
    h('div.actions', null, h('button.primary', { onclick: () => close(true) }, 'Close'))]);
};

async function edit(l) {
  const got = await promptBox(l ? `Change password for ${site(l.origin)}` : 'Add a password', [
    ...(l ? [] : [{ label: 'Website', placeholder: 'example.com' }, { label: 'Username' }]), { label: 'Password', type: 'password' }]);
  if (!got) return;
  const [url, username, password] = l ? [l.origin, l.username, got[0]] : got;
  await attempt(async () => { await call('passwordSave', { url, username, password }); note('Password saved'); });
}

function render() {
  const q = search.value.toLowerCase();
  const rows = data.list.filter((l) => `${l.origin} ${l.username}`.toLowerCase().includes(q)).sort((a, b) => site(a.origin).localeCompare(site(b.origin)));
  list.replaceChildren(...(rows.length ? rows.map((l) => h('div.item', null, icon('key'),
    h('div.main', null, h('a', { href: l.origin }, site(l.origin)), h('small', null, l.username || 'No username')),
    h('button', { onclick: () => attempt(async () => { await call('passwordCopy', l.id); note('Password copied'); }) }, 'Copy password'), h('button', { onclick: () => show(l) }, 'Show'),
    h('button.plain', { title: 'Change', ariaLabel: `Change password for ${site(l.origin)}`, onclick: () => edit(l) }, icon('edit', 16)),
    h('button.plain', { title: 'Delete', ariaLabel: `Delete password for ${site(l.origin)}`, onclick: async () => { if (await confirmBox('Delete this password?', `${l.username || 'This login'} on ${site(l.origin)}. This cannot be undone.`, 'Delete', true)) attempt(() => call('passwordRemove', l.id)); } }, icon('trash', 16))))
    : [h('p.empty', null, q ? 'No password matches.' : 'Sign in to a site and QuantumWeb will offer to save the password. You can also import the CSV file that Chrome, Edge or Firefox exports.')]));
  extra.replaceChildren(...(data.never.length ? [h('section.block', null, h('h2', null, 'Never saved'), h('div.items', null, data.never.map((o) => h('div.item', null, h('div.main', null, h('span', null, site(o))), h('button', { onclick: () => attempt(() => call('passwordAllow', o)) }, 'Ask again')))))] : []));
}

const load = async () => { data = await call('passwords'); render(); };
search.addEventListener('input', render);
window.quantum.on('changed', (kind) => { if (kind === 'passwords') load(); });

main.append(h('div.head', null, h('h1', null, 'Passwords'), search, h('button', { onclick: () => edit() }, 'Add'),
  h('button', { onclick: () => attempt(async () => { const n = await call('passwordImport'); if (n !== null) note(`Imported ${n} password${n === 1 ? '' : 's'}. Delete the CSV file now: anyone can read it.`); }) }, 'Import CSV')),
h('p.muted', { style: { 'margin-bottom': '18px' } }, 'Encrypted with your Windows account and kept only on this computer. Anyone using your unlocked Windows account can see them here. A key appears in the address bar on sites you have a login for.'), list, extra);
await startPage();
load();
