import { h, $, icon, call, startPage, attempt } from '/assets/dom.js';

const update = h('section', { role: 'status', style: { margin: '22px 0 0' } });
async function drawUpdate() {
  const u = await call('updateState');
  const check = (label = 'Check for updates') => h('button', { onclick: () => attempt(() => call('updateCheck')) }, label);
  const install = (label) => h('button.primary', { onclick: () => attempt(() => call('updateInstall')) }, label);
  const [text, action] = !u.enabled ? ['This copy does not update itself. Use the installer to get updates.', null] : {
    idle: ['', check()], checking: ['Looking for a new version...', null], latest: ['You have the newest version.', check('Check again')], available: [`Version ${u.version} is out.`, install('Update now')],
    downloading: [`Downloading version ${u.version}: ${Math.round(u.progress * 100)}%`, null], ready: [`Version ${u.version} is ready. Your tabs come back after the restart.`, install('Restart now')], error: [u.error, check('Try again')],
  }[u.status];
  update.replaceChildren(h('div.line', null, text && h('span', null, text), action, u.page && h('button', { onclick: () => call('open', u.page) }, 'What\'s new')));
}
window.quantum.on('changed', (kind) => { if (kind === 'updates') drawUpdate(); });

await startPage();
const a = await call('about');
const rows = [['QuantumWeb', a.version], ['Chromium', a.chromium], ['Electron', a.electron], ['V8', a.v8], ['Node.js', a.node], ['Profile', a.profile]];
$('main').append(
  h('div', { style: { color: 'var(--accent)' } }, icon('logo', 76)), h('h1', { style: { margin: '14px 0 6px' } }, 'QuantumWeb'), h('p.muted', null, `A Chromium browser you can take apart. ${a.themes} themes and ${a.commands} commands built in.`), update,
  h('dl', { style: { display: 'grid', 'grid-template-columns': 'max-content 1fr', gap: '8px 28px', margin: '28px 0' } }, rows.flatMap(([k, v]) => [h('dt.muted', null, k), h('dd', { style: { margin: 0, 'user-select': 'text', 'overflow-wrap': 'anywhere' } }, v)])),
  h('div.line', null, h('button', { onclick: () => attempt(() => call('openProfileFolder')) }, 'Open profile folder'), h('button', { onclick: () => call('open', 'quantum://studio/') }, 'Open Studio')));
drawUpdate();
