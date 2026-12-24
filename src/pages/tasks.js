import { h, $, call, startPage, bytes } from '/assets/dom.js';

const body = h('tbody');
const total = h('p.muted');
const cell = { padding: '7px 12px', 'border-bottom': '1px solid var(--border)', 'text-align': 'left' };
const num = { ...cell, 'text-align': 'right', 'font-variant-numeric': 'tabular-nums' };

async function load() {
  if (document.hidden) return;
  const list = await call('tasks');
  total.textContent = `${list.length} processes using ${bytes(list.reduce((n, p) => n + p.memory, 0))}. Shared memory is counted more than once.`;
  body.replaceChildren(...list.map((p) => h('tr', null,
    h('td', { style: { ...cell, width: '99%' } }, p.names.map((n) => h('div', null, n.label))), h('td', { style: num }, bytes(p.memory)), h('td', { style: num }, `${p.cpu.toFixed(1)}%`), h('td', { style: { ...num, color: 'var(--muted)' } }, p.pid),
    h('td', { style: cell }, p.names.filter((n) => n.tabId).map((n) => h('button', { onclick: async () => { await call('taskEnd', n.tabId); load(); } }, 'Close tab'))))));
}

$('main').append(h('div.head', null, h('h1', null, 'Task manager')), total,
  h('div', { style: { 'overflow-x': 'auto', 'margin-top': '14px' } }, h('table', { style: { 'border-collapse': 'collapse', width: '100%' } }, h('thead', null, h('tr', null, h('th', { style: cell }, 'Task'), h('th', { style: num }, 'Memory'), h('th', { style: num }, 'CPU'), h('th', { style: num }, 'Process'), h('th', { style: cell }))), body)));
await startPage();
load();
setInterval(load, 2000);
