import { h, $, icon, call, startPage, bytes, attempt, hostOf } from '/assets/dom.js';

const list = h('div.items');
const act = (d, action) => () => attempt(() => call('downloadAction', d.id, action));
const LABEL = { completed: 'Done', cancelled: 'Cancelled', interrupted: 'Failed' };

function line(d) {
  const live = d.state === 'progressing';
  const status = live
    ? `${bytes(d.received)}${d.total ? ` of ${bytes(d.total)}` : ''}${d.paused ? ', paused' : d.speed ? `, ${bytes(d.speed)}/s` : ''}`
    : `${LABEL[d.state] || d.state}${d.state === 'completed' ? `, ${bytes(d.received)}` : ''}`;
  return h('div.item', null, icon('download'),
    h('div.main', null, d.state === 'completed' ? h('a', { href: '#', title: d.path, onclick: (e) => { e.preventDefault(); act(d, 'open')(); } }, d.name) : h('span', null, d.name), h('small', null, `${status} · ${hostOf(d.url) || 'this browser'}`),
      live && d.total > 0 && h('progress', { value: d.received, max: d.total, style: { width: '100%', 'accent-color': 'var(--accent)' } })),
    live && h('button', { onclick: act(d, d.paused ? 'resume' : 'pause') }, d.paused ? 'Resume' : 'Pause'), live && h('button', { onclick: act(d, 'cancel') }, 'Cancel'),
    !live && d.state !== 'completed' && h('button', { onclick: act(d, 'retry') }, 'Try again'), d.state === 'completed' && h('button', { onclick: act(d, 'show') }, 'Show in folder'),
    !live && h('button.plain', { title: 'Remove from list', ariaLabel: `Remove ${d.name} from list`, onclick: act(d, 'remove') }, icon('close', 16)));
}

const load = async () => { const all = await call('downloads'); list.replaceChildren(...(all.length ? all.map(line) : [h('p.empty', null, 'Files you download show up here.')])); };
window.quantum.on('changed', (kind) => { if (kind === 'downloads') load(); });
$('main').append(h('div.head', null, h('h1', null, 'Downloads'), h('button', { onclick: () => call('downloadsClear') }, 'Clear list')), list);
await startPage();
load();
