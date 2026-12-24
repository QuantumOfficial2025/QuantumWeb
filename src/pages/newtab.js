import { h, $, icon, call, startPage, setStyle, debounce, favicon, hostOf, promptBox, attempt } from '/assets/dom.js';

const main = $('main');
const drawer = $('#drawer');
let cfg = null;
let data = null;
let drawn = '';
let turn = 0;
let plugins = [];
let stopField = null;
const set = (key, value) => attempt(() => call('set', `newtab.${key}`, value));

// ---- widgets ----

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function inWords(d) {
  const NUMBERS = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
  const PARTS = ['', 'five', 'ten', 'quarter', 'twenty', 'twenty-five', 'half'];
  const step = Math.round(d.getMinutes() / 5);
  const past = step <= 6;
  const hour = NUMBERS[(d.getHours() + (past ? 0 : 1)) % 12];
  if (step === 0 || step === 12) return `${hour} o'clock`;
  return `${PARTS[past ? step : 12 - step]} ${past ? 'past' : 'to'} ${hour}`;
}

function clock() {
  clearInterval(clock.timer);
  if (cfg.clockStyle === 'analog') {
    const face = document.createElement('template');
    face.innerHTML = `<svg class="dial" viewBox="0 0 200 200" role="img" aria-label="Clock"><circle cx="100" cy="100" r="96" fill="none" stroke="var(--border)" stroke-width="3"/>${Array.from({ length: 12 }, (_, i) => `<path d="M100 12v${i % 3 ? 8 : 16}" stroke="${i % 3 ? 'var(--muted)' : 'currentColor'}" stroke-width="${i % 3 ? 2 : 4}" stroke-linecap="round" transform="rotate(${i * 30} 100 100)"/>`).join('')}<g stroke-linecap="round" stroke="currentColor"><path class="hh" d="M100 100V52" stroke-width="7"/><path class="mm" d="M100 100V30" stroke-width="5"/><path class="ss" d="M100 114V26" stroke-width="2" stroke="var(--accent)"/></g><circle cx="100" cy="100" r="5" fill="var(--accent)"/></svg>`;
    const el = face.content.firstChild;
    const tick = () => {
      const d = new Date();
      const [s, m] = [d.getSeconds(), d.getMinutes() + d.getSeconds() / 60];
      for (const [c, turned] of [['.hh', ((d.getHours() % 12) + m / 60) * 30], ['.mm', m * 6], ['.ss', s * 6]]) el.querySelector(c).setAttribute('transform', `rotate(${turned} 100 100)`);
    };
    tick();
    clock.timer = setInterval(tick, 1000);
    return el;
  }
  const words = cfg.clockStyle === 'words';
  const el = h('div.clock', { class: words ? 'words' : '', role: 'timer' });
  const tick = () => { const d = new Date(); el.textContent = words ? inWords(d) : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !cfg.clock24 }).replace(/\s?[AP]M$/i, ''); };
  tick();
  clock.timer = setInterval(tick, 2000);
  return el;
}

function greeting() {
  const hour = new Date().getHours();
  const part = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const date = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  return h('p.hello', null, `${part}${cfg.name ? `, ${cfg.name}` : ''}. It's ${date}.`);
}

function search() {
  const input = h('input', { placeholder: 'Search the web or type an address', ariaLabel: 'Search', autocomplete: 'off' });
  return h('form.search', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) call('open', input.value, { newTab: false }); } }, icon('search'), input);
}

const tile = (url, title, image, remove) => h('a.link', { href: url, title: url },
  h('div.tile', null, image ? favicon(image, 'globe', 24) : (title || '?')[0].toUpperCase()), h('span', null, title),
  h('button.plain.x', { title: 'Remove', ariaLabel: `Remove ${title}`, onclick: (e) => { e.preventDefault(); remove(); } }, icon('close', 14)));

async function shortcuts() {
  const list = cfg.shortcutList;
  const icons = await call('icons', list.map((s) => s.url));
  const add = async () => {
    const got = await promptBox('Add a shortcut', [{ label: 'Name', placeholder: 'Optional' }, { label: 'Address', placeholder: 'example.com' }], 'Add');
    if (!got || !got[1]) return;
    const url = /^https?:\/\//i.test(got[1]) ? got[1] : `https://${got[1]}`;
    set('shortcutList', [...list, { title: got[0] || hostOf(url) || got[1], url }]);
  };
  return h('div.links', null, list.map((s, i) => tile(s.url, s.title, icons[hostOf(s.url)], () => set('shortcutList', list.filter((_, n) => n !== i)))),
    h('button.link', { onclick: add }, h('div.tile', null, icon('plus')), h('span', null, 'Add shortcut')));
}

async function top() {
  const { items, icons } = await call('topSites');
  return h('section', null, h('h2.over', null, 'Most visited'), items.length
    ? h('div.links', null, items.map((s) => tile(s.url, s.title, icons[hostOf(s.url)], () => set('topHidden', [...cfg.topHidden, hostOf(s.url)]))))
    : h('p.muted', null, 'Sites you use often will show up here.'));
}

const card = (glyph, title, ...body) => h('section.card', null, h('h2', null, glyph, title), ...body);
const links = (items, icons, empty) => (items.length ? items.map((b) => h('a.wrow', { href: b.url, title: b.url }, favicon(icons[hostOf(b.url)]), h('span', null, b.title))) : h('p.muted', null, empty));

function notes() {
  const area = h('textarea', { value: cfg.noteText, placeholder: 'Write a note', ariaLabel: 'Notes' });
  area.addEventListener('input', debounce(() => set('noteText', area.value), 500));
  return card(icon('note', 16), 'Notes', area);
}

function todo() {
  const list = cfg.todoList;
  const input = h('input', { placeholder: 'Add a task', ariaLabel: 'Add a task' });
  return card(icon('check', 16), 'To do',
    list.map((t, i) => h('div.todo', { class: t.done ? 'done' : '' },
      h('button.mark', { ariaLabel: t.done ? 'Mark as not done' : 'Mark as done', onclick: () => set('todoList', list.map((x, n) => (n === i ? { ...x, done: !x.done } : x))) }, t.done ? icon('check', 13) : ''),
      h('span.t', null, t.text), h('button.plain', { ariaLabel: 'Remove task', onclick: () => set('todoList', list.filter((_, n) => n !== i)) }, icon('close', 13)))),
    h('form', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) set('todoList', [...list, { text: input.value.trim(), done: false }]); } }, input));
}

function calendar() {
  let offset = 0;
  const title = h('b');
  const grid = h('div.month');
  const paint = () => {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    title.textContent = first.toLocaleDateString([], { month: 'long', year: 'numeric' });
    const week = new Intl.Locale(navigator.language).getWeekInfo?.().firstDay % 7 || 0;
    const blank = (first.getDay() - week + 7) % 7;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    grid.replaceChildren(...Array.from({ length: 7 }, (_, i) => h('i', null, new Date(2023, 0, 1 + ((i + week) % 7)).toLocaleDateString([], { weekday: 'narrow' }))), ...Array.from({ length: blank }, () => h('span')),
      ...Array.from({ length: days }, (_, i) => h('span', { class: offset === 0 && i + 1 === now.getDate() ? 'today' : '' }, i + 1)));
  };
  const step = (by, glyph, label) => h('button.plain', { ariaLabel: label, title: label, onclick: () => { offset += by; paint(); } }, icon(glyph, 15));
  paint();
  return h('section.card', null, h('h2', null, icon('calendar', 16), title, h('span.gap'), step(-1, 'back', 'Previous month'), step(1, 'forward', 'Next month')), grid);
}

function countdown() {
  const target = /^\d{4}-\d\d-\d\d$/.test(cfg.countdownTo) ? new Date(`${cfg.countdownTo}T00:00`) : null;
  const change = async () => {
    const got = await promptBox('Count down to', [{ label: 'What for', value: cfg.countdownName, placeholder: 'Holiday' }, { label: 'Day', type: 'date', value: cfg.countdownTo || dayKey(new Date(Date.now() + 864e6)) }], 'Save');
    if (got) { await set('countdownName', got[0]); await set('countdownTo', got[1]); }
  };
  if (!target) return card(icon('flag', 16), 'Countdown', h('button', { onclick: change }, 'Choose a day'));
  const days = Math.round((target - new Date().setHours(0, 0, 0, 0)) / 864e5);
  const name = cfg.countdownName || target.toLocaleDateString([], { month: 'long', day: 'numeric' });
  return h('section.card', null, h('h2', null, icon('flag', 16), name, h('span.gap'), h('button.plain', { ariaLabel: 'Change countdown', title: 'Change', onclick: change }, icon('edit', 14))),
    h('div.value', null, days === 0 ? 'Today' : String(Math.abs(days))), h('p.muted', null, days === 0 ? 'It\'s here.' : `day${Math.abs(days) === 1 ? '' : 's'} ${days > 0 ? 'to go' : 'ago'}`));
}

async function later() {
  const lib = await call('library');
  return card(icon('clock', 16), 'Read later', links(lib.later.filter((x) => !x.done).slice(0, 6), lib.icons, 'Press Alt+L on a page to save it for later.'));
}

async function bookmarks() {
  const { root, icons } = await call('bookmarks');
  const flat = (n) => n.children.flatMap((c) => (c.children ? flat(c) : [c]));
  return card(icon('star', 16), 'Bookmarks', links(flat(root).slice(0, 8), icons, 'Press Ctrl+D on a page to add one.'));
}

function pluginCard(w) {
  const act = (r) => () => call('widgetAction', w.plugin, w.id, r.action);
  const line = (r) => [r.icon && h('b.glyph', null, r.icon), h('span', { class: r.done ? 'struck' : '' }, r.text), r.sub && h('small', null, r.sub)];
  return card(w.icon ? h('span', null, w.icon) : icon('puzzle', 16), w.title, w.value && h('div.value', null, w.value), w.note && h('p.muted', null, w.note),
    w.rows.map((r) => (r.url ? h('a.wrow', { href: r.url }, line(r)) : r.action ? h('button.wrow', { onclick: act(r) }, line(r)) : h('div.wrow', null, line(r)))));
}

const WIDGETS = {
  clock: ['clock', 'Clock', clock, true], greeting: ['sound', 'Greeting and date', greeting, true], search: ['search', 'Search box', search, true], shortcuts: ['star', 'Shortcuts', shortcuts, true], top: ['history', 'Most visited', top, true],
  notes: ['note', 'Notes', notes], todo: ['check', 'To-do list', todo], calendar: ['calendar', 'Calendar', calendar], countdown: ['flag', 'Countdown', countdown], later: ['clock', 'Read later', later], bookmarks: ['star', 'Bookmarks', bookmarks],
};

const order = () => {
  const all = [...Object.keys(WIDGETS), ...plugins.map((w) => w.key)];
  const kept = cfg.order.filter((k) => all.includes(k));
  return [...kept, ...all.filter((k) => !kept.includes(k))];
};
const shown = (k) => (WIDGETS[k] ? !!cfg[k] : !cfg.hiddenWidgets.includes(k));

// ---- the panel for arranging the page ----

function drawDrawer() {
  if (drawer.hidden) return;
  const focus = document.activeElement?.dataset?.key;
  const list = order();
  const place = (k, at) => { const next = list.filter((x) => x !== k); next.splice(at, 0, k); set('order', next); };
  const line = (k, i) => {
    const w = plugins.find((p) => p.key === k);
    const name = w ? w.title : WIDGETS[k][1];
    const toggle = (e) => (w ? set('hiddenWidgets', e.target.checked ? cfg.hiddenWidgets.filter((x) => x !== k) : [...cfg.hiddenWidgets, k]) : set(k, e.target.checked));
    return h('div.arrange', {
      draggable: true, ondragstart: (e) => { e.dataTransfer.setData('text/plain', k); e.dataTransfer.effectAllowed = 'move'; }, ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('drop'); }, ondragleave: (e) => e.currentTarget.classList.remove('drop'),
      ondrop: (e) => { e.preventDefault(); const got = e.dataTransfer.getData('text/plain'); if (list.includes(got) && got !== k) place(got, list.filter((x) => x !== got).indexOf(k)); else e.currentTarget.classList.remove('drop'); },
    }, icon('grip', 16), h('span.grow', null, name),
    h('button.plain', { ariaLabel: `Move ${name} up`, title: 'Move up', data: { key: `up-${k}` }, disabled: i === 0, onclick: () => place(k, i - 1) }, icon('up', 14)), h('button.plain', { ariaLabel: `Move ${name} down`, title: 'Move down', data: { key: `down-${k}` }, disabled: i === list.length - 1, onclick: () => place(k, i + 1) }, icon('down', 14)),
    h('input', { type: 'checkbox', checked: shown(k), ariaLabel: name, data: { key: `on-${k}` }, onchange: toggle }));
  };
  const pick = (label, key, options) => h('label.set', null, h('span.what', null, label), h('select', { ariaLabel: label, data: { key }, onchange: (e) => set(key, e.target.value) }, options.map(([v, l]) => h('option', { value: v, selected: cfg[key] === v }, l))));
  const { scrollTop } = drawer;
  drawer.replaceChildren(h('div.head', null, h('h2.grow', null, 'Customize'), h('button.plain', { ariaLabel: 'Close', title: 'Close', data: { key: 'close' }, onclick: () => openDrawer(false) }, icon('close', 16))),
    h('div', null, list.map(line)),
    pick('Background', 'background', [['field', 'Moving field'], ['gradient', 'Gradient'], ['solid', 'Plain color'], ['image', 'Picture']]), pick('Clock', 'clockStyle', [['digital', 'Digital'], ['analog', 'With hands'], ['words', 'In words']]), pick('Position', 'align', [['left', 'Left'], ['center', 'Centered']]),
    h('div.line', { style: { 'margin-top': '14px' } }, h('button', { onclick: () => call('open', 'quantum://settings/#newtab', { newTab: false }) }, 'More settings'), h('button', { onclick: () => call('open', 'quantum://studio/', { newTab: false }) }, 'Get more widgets')));
  drawer.scrollTop = scrollTop;
  if (focus) drawer.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
}

function openDrawer(on) {
  drawer.hidden = !on;
  document.body.classList.toggle('arranging', on);
  drawDrawer();
  if (!on) $('#customize').focus();
}

$('#customize').append(icon('settings', 20));
$('#customize').onclick = () => openDrawer(drawer.hidden);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden && !document.querySelector('dialog')) openDrawer(false); });

/** Slow drifting particles that link up when close: the default background. */
function field(theme) {
  const canvas = $('#field');
  const ctx = canvas.getContext('2d');
  let dots = [];
  let frame = 0;
  const still = document.documentElement.classList.contains('still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const size = () => {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    dots = Array.from({ length: Math.min(90, Math.round((innerWidth * innerHeight) / 17000)) }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, vx: (Math.random() - 0.5) * 0.22, vy: (Math.random() - 0.5) * 0.22, r: Math.random() * 1.6 + 0.6 }));
  };
  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const d of dots) {
      d.x = (d.x + d.vx + canvas.width) % canvas.width;
      d.y = (d.y + d.vy + canvas.height) % canvas.height;
    }
    ctx.strokeStyle = theme.colors.accent;
    for (let i = 0; i < dots.length; i++) {
      for (let j = i + 1; j < dots.length; j++) {
        const gap = Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y);
        if (gap > 130) continue;
        ctx.globalAlpha = (1 - gap / 130) * 0.2;
        ctx.beginPath();
        ctx.moveTo(dots[i].x, dots[i].y);
        ctx.lineTo(dots[j].x, dots[j].y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = theme.colors.accent;
    for (const d of dots) { ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 7); ctx.fill(); }
    if (!still) frame = requestAnimationFrame(draw);
  };
  const resize = () => { size(); if (still) draw(); };
  size();
  draw();
  addEventListener('resize', resize);
  return () => { cancelAnimationFrame(frame); removeEventListener('resize', resize); ctx.clearRect(0, 0, canvas.width, canvas.height); };
}

let backdrop = '';
async function drawBackground() {
  const sig = JSON.stringify([cfg.background, cfg.image, cfg.dim, data.theme.colors, data.settings.appearance.animations]);
  if (sig === backdrop) return;
  backdrop = sig;
  document.body.dataset.bg = cfg.background;
  stopField?.();
  stopField = cfg.background === 'field' ? field(data.theme) : null;
  const image = cfg.background === 'image' ? await call('backgroundImage') : '';
  document.body.classList.toggle('photo', !!image);
  $('#photo').style.backgroundImage = image ? `linear-gradient(rgb(0 0 0 / ${cfg.dim / 100}), rgb(0 0 0 / ${cfg.dim / 100})), url("${image.replace(/["\\\n]/g, encodeURIComponent)}")` : '';
}

async function render(next) {
  data = next;
  cfg = data.settings.newtab;
  const sig = JSON.stringify([cfg, plugins, data.theme.colors, data.settings.appearance.animations]);
  if (sig === drawn) return;
  // Saving a note comes back here as a settings change; redrawing would steal the cursor.
  const typing = document.activeElement?.matches?.('main textarea') && drawn;
  drawn = sig;
  if (typing) return;
  const mine = ++turn;
  setStyle('custom', cfg.customCss);
  document.body.classList.toggle('center', cfg.align === 'center');
  drawBackground();
  drawDrawer();
  const parts = await Promise.all(order().filter(shown).map(async (k) => [k, await (WIDGETS[k] ? WIDGETS[k][2]() : pluginCard(plugins.find((w) => w.key === k)))]));
  if (mine !== turn) return; // a newer change is already being drawn
  const rows = [];
  for (const [k, el] of parts) {
    if (WIDGETS[k]?.[3]) { rows.push(el); continue; }
    if (!rows.at(-1)?.classList.contains('cards')) rows.push(h('div.cards'));
    rows.at(-1).append(el);
  }
  main.replaceChildren(...rows);
}

const again = debounce(() => { if (data) { drawn = ''; render(data); } }, 60);
const loadPlugins = async () => { plugins = await call('widgets').catch(() => []); };
window.quantum.on('changed', async (kind) => {
  if (kind === 'widgets') { const before = JSON.stringify(plugins); await loadPlugins(); if (JSON.stringify(plugins) !== before) again(); }
  if ((kind === 'library' && cfg?.later) || (kind === 'bookmarks' && cfg?.bookmarks)) again();
});
await loadPlugins();
startPage(render);
