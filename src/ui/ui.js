import { h, $, icon, call, favicon, setStyle, debounce, hostOf, bytes, timeOf, dayOf } from '/assets/dom.js';
import { play } from '/assets/sounds.js';

let S = null;          // live window state from the main process
let I = null;          // settings, theme
let bookmarks = { root: { id: 'bar', children: [] }, icons: {} };
let asks = [];
let builtFor = '';
let nameGroup = '';    // a new group whose editor should open once its label is drawn

const app = $('#app');
const layer = $('#layer');
const content = $('#content');
const quietly = (promise) => promise.catch((err) => toast(err.message));
const api = (...args) => quietly(call(...args));
const run = (id) => api('run', id);
const tabById = (id) => S.tabs.find((t) => t.id === id);
const active = () => tabById(S.active);
const isBlank = (url) => !url || /^quantum:\/\/newtab\/?$/.test(url);
const shownTabs = () => S.tabs.filter((t) => t.workspace === S.workspace);

// ---------------------------------------------------------------- overlay and popups

const overlayFor = new Set();
function overlay(reason, on) {
  if (on) overlayFor.add(reason); else overlayFor.delete(reason);
  call('overlay', overlayFor.size > 0);
}

let closePopup = () => {};
const sound = (name) => { const s = I?.settings.sounds; if (s?.enabled) play(s.pack, name, s.volume); };

/** Show `el` next to `anchor` (or centred when there is none) until something else is clicked. */
function popup(el, { anchor = null, dim = false, onClose, align = 'left' } = {}) {
  closePopup();
  const back = h('div.backdrop', { class: dim ? 'dim' : '' });
  back.addEventListener('mousedown', (e) => { if (e.target === back) closePopup(); });
  back.append(el);
  layer.append(back);
  overlay('popup', true);
  if (anchor) {
    const a = anchor.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const x = align === 'right' ? a.right - r.width : a.left;
    const below = a.bottom + 4 + r.height < innerHeight || a.top < innerHeight / 2;
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    if (below) { el.style.top = `${a.bottom + 4}px`; el.style.maxHeight = `${innerHeight - a.bottom - 14}px`; } else el.style.bottom = `${innerHeight - a.top + 4}px`;
  }
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePopup(); call('focusPage'); } };
  addEventListener('keydown', onKey, true);
  closePopup = () => {
    closePopup = () => {};
    removeEventListener('keydown', onKey, true);
    back.remove();
    overlay('popup', false);
    onClose?.();
  };
}

const row = (glyph, title, { sub, key, onclick, oncontextmenu, sel, end } = {}) => h('button.row', { class: sel ? 'sel' : '', onclick, oncontextmenu, title: sub ? `${title}\n${sub}` : title },
  typeof glyph === 'string' ? (/^[\w-]+$/.test(glyph) ? icon(glyph, 16) : h('span.emoji', null, glyph)) : glyph, h('span.t', null, title), key && h('span.k', null, key), end);

let toastTimer;
function toast(text) {
  $('.toast')?.remove();
  clearTimeout(toastTimer);
  const omni = $('.omni');
  const visible = omni && omni.offsetWidth > 0 && !omni.classList.contains('focus');
  if (!visible && S?.htmlFullscreen) return;
  const el = h('div.toast', { class: visible ? '' : 'float', role: 'status', onclick: () => el.remove() }, text);
  if (visible) omni.append(el);
  else { document.body.append(el); overlay('toast', true); }
  toastTimer = setTimeout(() => { el.remove(); overlay('toast', false); }, 2600);
}

// ---------------------------------------------------------------- building the window

const TOOL = {
  back: { icon: 'back', title: 'Back (Alt+Left)\nRight-click for a list', run: () => run('nav.back'), menu: () => api('navMenu', -1), off: () => !S.page?.canGoBack },
  forward: { icon: 'forward', title: 'Forward (Alt+Right)\nRight-click for a list', run: () => run('nav.forward'), menu: () => api('navMenu', 1), off: () => !S.page?.canGoForward },
  reload: { icon: () => (active()?.loading ? 'stop' : 'reload'), title: 'Reload (Ctrl+R)', run: () => run(active()?.loading ? 'nav.stop' : 'nav.reload') },
  home: { icon: 'home', title: 'Home', run: () => run('nav.home') },
  sidebar: { icon: 'sidebar', title: 'Sidebar (Ctrl+B)', run: () => run('ui.sidebar'), on: () => !!S.panel },
  bookmark: { icon: 'star', title: 'Bookmark this page (Ctrl+D)', run: () => run('page.bookmark'), on: () => S.page?.bookmarked },
  shield: { icon: 'shield', title: 'Ad and tracker blocking', run: (b) => sitePopup(b), badge: () => S.page?.blocked || '', on: () => I.settings.privacy.blocker && !I.settings.privacy.blockerAllow.includes(hostOf(active()?.url || '')) },
  reader: { icon: 'book', title: 'Reader mode (F9)', run: () => run('page.reader'), on: () => S.page?.reader },
  dark: { icon: 'moon', title: 'Dark mode for this site', run: () => run('page.dark'), on: () => siteDark() },
  split: { icon: 'split', title: 'Split view (Ctrl+Shift+E)', run: () => run('tab.split'), on: () => !!S.split },
  screenshot: { icon: 'camera', title: 'Screenshot (Ctrl+Shift+S)', run: () => run('page.screenshot') },
  mute: { icon: () => (active()?.muted ? 'mute' : 'sound'), title: 'Mute this tab (Ctrl+M)', run: () => run('tab.mute') },
  zoom: { icon: 'zoom', title: 'Zoom', run: (b) => zoomPopup(b), badge: () => (S.page && S.page.zoom !== I.settings.pages.zoom ? S.page.zoom : '') },
  downloads: { icon: 'download', title: 'Downloads', run: (b) => downloadsPopup(b), badge: () => S.downloading || '', on: () => S.downloading > 0 },
  media: { icon: 'music', title: 'Music and video', run: (b) => mediaPopup(b), hide: () => !S.media.length, on: () => shownMedia().some((t) => t.audible) },
  later: { icon: 'clock', title: 'Read later (Alt+L)', run: () => run('page.readLater') },
  library: { icon: 'library', title: 'Library (Ctrl+Shift+L)', run: () => run('open.library') },
  passwords: { icon: 'key', title: 'Passwords', run: () => run('open.passwords') },
  hide: { icon: 'hide', title: 'Hide part of this page (Alt+H)', run: () => run('page.hide') },
  group: { icon: 'group', title: 'New tab group (Alt+G)', run: () => run('tab.group') },
  history: { icon: 'history', title: 'History (Ctrl+H)', run: () => run('open.history') },
  devtools: { icon: 'code', title: 'Developer tools (F12)', run: () => run('page.devtools') },
  palette: { icon: 'command', title: 'Command palette (Ctrl+K)', run: () => palette() },
  studio: { icon: 'studio', title: 'Studio: plugins, mods, extensions', run: () => run('open.studio') },
  plugins: { icon: 'puzzle', title: 'Plugins', run: (b) => pluginPopup(b) },
  menu: { icon: 'menu', title: 'Menu (Alt+F)', run: (b) => mainMenu(b) },
};

const shownMedia = () => S.tabs.filter((t) => S.media.includes(t.id));
const siteDark = () => I.settings.pages.forceDark !== I.settings.pages.forceDarkExcept.includes(hostOf(active()?.url || ''));

const tool = (id) => h('button.ib', { data: { tool: id }, title: TOOL[id].title, ariaLabel: TOOL[id].title.split('\n')[0], onclick: (e) => TOOL[id].run(e.currentTarget), oncontextmenu: TOOL[id].menu });
const ownButton = (b) => h('button.ib', { title: b.name, ariaLabel: b.name, data: { own: b.id }, onclick: () => run(`button:${b.id}`) }, h('span.emoji', null, b.icon));

function windowControls() {
  const mac = I.settings.appearance.windowControls === 'mac';
  const glyph = (d) => { const t = document.createElement('template'); t.innerHTML = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor">${d}</svg>`; return t.content.firstChild; };
  return h('div.controls', { class: mac ? 'mac' : '' },
    h('button.min', { ariaLabel: 'Minimize', onclick: () => api('windowControl', 'minimize') }, glyph('<path d="M0 5h10"/>')),
    h('button.max', { ariaLabel: 'Maximize', onclick: () => api('windowControl', 'maximize') }, glyph('<rect x=".5" y=".5" width="9" height="9" rx="1"/>')),
    h('button.x', { ariaLabel: 'Close', onclick: () => api('windowControl', 'close') }, glyph('<path d="m0 0 10 10M10 0 0 10"/>')));
}

const workspaceButton = () => h('button.wsbtn', { title: 'Workspaces', onclick: (e) => workspacePopup(e.currentTarget) });
const newTabButton = () => h('button.ib', { title: 'New tab (Ctrl+T)', ariaLabel: 'New tab', onclick: () => run('tab.new') }, icon('plus', 16));

function buildOmni() {
  const input = h('input', { type: 'text', spellcheck: false, autocomplete: 'off', placeholder: 'Search or enter address', ariaLabel: 'Address and search' });
  const omni = h('div.omni', { class: I.settings.toolbar.omniboxAlign === 'center' ? 'center' : '' },
    h('div.box', null,
      h('button.mini.site', { title: 'Site information', onclick: (e) => sitePopup(e.currentTarget) }),
      input,
      h('button.mini.keys', { hidden: true, title: 'Fill in a saved login', ariaLabel: 'Fill in a saved login', onclick: (e) => loginPopup(e.currentTarget) }, icon('key', 16)),
      h('button.mini.star', { title: 'Bookmark this page (Ctrl+D)', onclick: () => run('page.bookmark') }, icon('star', 16))),
    h('div.shown'), h('div.bar', { hidden: true }));

  let list = [];
  let sel = 0;
  let query = 0;
  let guess = ''; // the address last filled in behind the cursor
  const fillIn = (typed, full) => { input.value = typed + full.slice(typed.length); input.setSelectionRange(typed.length, input.value.length); };
  const pop = h('div.pop.suggest');
  const hide = () => { if (pop.isConnected) { pop.remove(); overlay('suggest', false); } list = []; };
  const draw = () => {
    const box = omni.getBoundingClientRect();
    pop.replaceChildren(...list.map((s, i) => row(
      s.icon ? favicon(s.icon) : { search: 'search', url: 'globe', tab: 'tab', bookmark: 'star', history: 'history', calc: 'command', plugin: 'puzzle' }[s.type],
      s.title, { sel: i === sel, key: s.subtitle && s.subtitle.length > 60 ? `${s.subtitle.slice(0, 58)}…` : s.subtitle })));
    [...pop.children].forEach((el, i) => el.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i, e.ctrlKey || e.button === 1); }));
    Object.assign(pop.style, { left: `${box.left}px`, width: `${box.width}px` });
    if (box.top < innerHeight / 2) { pop.style.top = `${box.bottom + 4}px`; pop.style.bottom = ''; } else { pop.style.bottom = `${innerHeight - box.top + 4}px`; pop.style.top = ''; }
    if (!pop.isConnected) { layer.append(pop); overlay('suggest', true); }
  };
  const leave = () => { hide(); input.blur(); };
  const pick = (i, newTab) => {
    const s = list[i];
    leave();
    if (!s) return;
    if (s.type === 'tab') return api('tabActivate', s.tabId);
    if (s.copy) { api('copy', s.copy); return toast('Copied'); }
    if (s.url) api('go', s.url, { newTab });
  };
  input.addEventListener('focus', () => {
    omni.classList.add('focus');
    input.placeholder = 'Search or enter address';
    input.value = isBlank(active()?.url) ? '' : active()?.url || '';
    input.select();
  });
  input.addEventListener('blur', () => {
    omni.classList.remove('focus');
    hide();
    query++;
    // The page may have changed while the box was being edited; an empty box would show its placeholder.
    input.value = isBlank(active()?.url) ? '' : active().url;
    guess = '';
  });
  input.addEventListener('input', async (e) => {
    if (I.settings.sounds.typing) sound('key');
    const q = ++query;
    const typed = input.value;
    // Never complete while something is being deleted, pasted or edited in the middle.
    const grow = e.inputType === 'insertText' && !e.isComposing && input.selectionStart === typed.length;
    // Keep the last guess while it still fits, so it does not flicker between keys.
    if (grow && guess.length > typed.length && guess.toLowerCase().startsWith(typed.toLowerCase())) fillIn(typed, guess); else guess = '';
    const found = await call('suggest', typed, grow).catch(() => []);
    if (q !== query || document.activeElement !== input) return;
    list = found;
    sel = 0;
    const next = (grow && list[0]?.complete) || '';
    if (next !== guess && input.selectionStart === typed.length && input.selectionEnd === input.value.length) { if (next) fillIn(typed, next); else input.value = typed; }
    guess = next;
    if (list.length) draw(); else hide();
  });
  input.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && list.length) {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      draw();
      const s = list[sel];
      input.value = s.type === 'search' || s.copy ? s.title : s.url;
      query++;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const text = input.value;
      query++;
      if (sel > 0 && list[sel]) return pick(sel, e.altKey);
      if (list[0]?.complete && text.toLowerCase() === list[0].complete.toLowerCase()) return pick(0, e.altKey);
      if (list[0]?.type === 'plugin' || (list[1]?.type === 'calc' && sel === 0)) return pick(list[0].type === 'plugin' ? 0 : 1);
      leave();
      if (text.trim()) api('go', text, { newTab: e.altKey });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (list.length) { hide(); query++; } else { leave(); api('focusPage'); }
    }
  });
  return omni;
}

function buildToolbar() {
  const { items } = I.settings.toolbar;
  const bar = h('div.toolbar.drag');
  const wanted = items.includes('omnibox') ? items : [...items, 'omnibox'];
  for (const id of wanted) {
    if (id === 'omnibox') bar.append(buildOmni());
    else if (id === 'plugins') bar.append(h('span.plugin-buttons', { style: { display: 'contents' } }), tool('plugins'));
    else if (TOOL[id]) bar.append(tool(id));
    else { const own = I.settings.buttons.find((b) => `button:${b.id}` === id); if (own) bar.append(ownButton(own)); }
  }
  // The menu is the way back to Settings, so it can never be removed completely.
  if (!wanted.includes('menu')) bar.append(tool('menu'));
  bar.querySelector('[data-tool=menu]').before(h('button.update', { hidden: true, onclick: (e) => updatePopup(e.currentTarget) }));
  if (S.isPrivate) bar.append(h('span.private-tag', null, icon('private', 16), 'Private'));
  return bar;
}

/** Lay the window out from scratch. Only runs when a layout setting changes. */
function build() {
  const { tabs, toolbar, appearance, sidebar } = I.settings;
  app.classList.toggle('wall', !!appearance.wallpaper);
  app.style.setProperty('--wall', appearance.wallpaper ? `url("quantum://ui/wallpaper?${encodeURIComponent(appearance.wallpaper)}")` : 'none');
  app.style.setProperty('--tint', `${appearance.wallpaperTint}%`);
  const key = JSON.stringify([tabs, { ...toolbar, bookmarksBar: 0, hiddenPluginButtons: 0 }, appearance.windowControls, appearance.density, appearance.contentInset, sidebar.side, sidebar.width, S.isPrivate, I.settings.buttons]);
  if (key === builtFor) return;
  builtFor = key;
  const top = $('#top');
  const bottom = $('#bottom');
  for (const el of [top, bottom, $('#left'), $('#right')]) el.replaceChildren();
  app.classList.toggle('private', S.isPrivate);
  app.classList.toggle('inset', appearance.contentInset > 0);
  app.classList.toggle('no-favicons', !tabs.showFavicons);
  for (const c of ['always', 'hover', 'never']) app.classList.toggle(`close-${c}`, tabs.showClose === c);
  Object.assign(app.dataset, { density: appearance.density, tabstyle: tabs.style });
  const vars = { '--inset': `${appearance.contentInset}px`, '--tab-min': `${tabs.minWidth}px`, '--tab-max': `${tabs.maxWidth}px`, '--side-tabs': `${tabs.sideWidth}px`, '--sidebar': `${sidebar.width}px` };
  for (const [k, v] of Object.entries(vars)) app.style.setProperty(k, v);

  const bar = buildToolbar();
  const side = ['left', 'right'].includes(tabs.position);
  const strip = h('div.tabs', { role: 'tablist', onwheel: wheelTabs });
  let tabHost;
  if (side) {
    tabHost = h('div.sidetabs', { class: tabs.sideWidth < 110 ? 'narrow' : '' },
      h('div.head', null, workspaceButton(), newTabButton()), strip,
      sizer((x) => { const w = Math.max(48, Math.min(480, tabs.position === 'left' ? x : innerWidth - x)); app.style.setProperty('--side-tabs', `${w}px`); return w; }, (w) => api('set', 'tabs.sideWidth', w)));
    $(`#${tabs.position}`).append(tabHost);
  } else {
    tabHost = h('div.tabstrip.drag', null, workspaceButton(), strip, newTabButton());
    (tabs.position === 'bottom' ? bottom : top).append(tabHost);
  }
  if (toolbar.position === 'bottom') bottom.prepend(bar); else top.append(bar);
  const extras = h('div', null, h('div.bookbar', { hidden: true }), h('div.infobars'));
  if (toolbar.position === 'bottom') bottom.prepend(extras); else top.append(extras);
  if (!top.querySelector('.drag')) top.prepend(h('div.titlebar.drag'));
  const first = top.querySelector('.drag');
  first.append(windowControls());
  top.classList.toggle('tabs-join', !side && tabs.position === 'top' && toolbar.position === 'top');

  const panel = h('aside.sidebar', { hidden: true }, h('div.rail'), h('h2'), h('div.body'),
    sizer((x) => {
      const r = $('.sidebar').getBoundingClientRect();
      const w = Math.max(200, Math.min(700, sidebar.side === 'left' ? x - r.left : r.right - x));
      app.style.setProperty('--sidebar', `${w}px`);
      return w;
    }, (w) => api('set', 'sidebar.width', w)));
  if (sidebar.side === 'left') $('#left').append(panel); else $('#right').prepend(panel);
  panelFor = '';
}

function sizer(move, done) {
  return h('div.sizer', {
    onpointerdown: (e) => {
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      overlay('drag', true);
      let w;
      el.onpointermove = (m) => { w = Math.round(move(m.clientX)); measure(); };
      el.onpointerup = () => { el.onpointermove = el.onpointerup = null; overlay('drag', false); if (w) done(w); };
    },
  });
}

// ---------------------------------------------------------------- rendering

const tabEls = new Map();
const chipEls = new Map();

/** The coloured label in front of a tab group. Click folds it, right-click edits it. */
function makeChip(id) {
  const el = h('button.group-chip', { onclick: () => api('groupUpdate', id, { collapsed: !S.groups.find((g) => g.id === id)?.collapsed }), oncontextmenu: () => groupPopup(el, id) });
  el.groupId = id;
  return el;
}

function drawChip(el, group, count) {
  el.textContent = group.name ? (group.collapsed ? `${group.name} ${count}` : group.name) : group.collapsed ? String(count) : '';
  el.classList.toggle('dot', !el.textContent);
  el.classList.toggle('folded', group.collapsed);
  el.title = `${group.name || 'Unnamed group'}: ${count} tab${count === 1 ? '' : 's'}\nClick to ${group.collapsed ? 'open' : 'fold'}, right-click to edit`;
  el.ariaLabel = `${group.name || 'Unnamed group'}, ${count} tabs`;
  el.ariaExpanded = String(!group.collapsed);
  el.style.setProperty('--group', group.color);
}

function renderTabs() {
  const strip = $('.tabs');
  const list = shownTabs();
  const split = S.split ? [S.split.a, S.split.b] : [];
  for (const [id, el] of tabEls) if (!list.some((t) => t.id === id) || el.parentNode !== strip) { el.remove(); tabEls.delete(id); }
  for (const [id, el] of chipEls) if (!list.some((t) => t.group === id) || el.parentNode !== strip) { el.remove(); chipEls.delete(id); }
  let at = 0;
  const place = (el) => { if (strip.children[at] !== el) strip.insertBefore(el, strip.children[at] || null); at++; };
  let folded = 0;
  list.forEach((t, i) => {
    const group = t.group && S.groups.find((g) => g.id === t.group);
    if (group && list[i - 1]?.group !== t.group) {
      let chip = chipEls.get(group.id);
      if (!chip) { chip = makeChip(group.id); chipEls.set(group.id, chip); }
      drawChip(chip, group, list.filter((x) => x.group === group.id).length);
      place(chip);
    }
    let el = tabEls.get(t.id);
    if (!el) { el = makeTab(t.id); tabEls.set(t.id, el); }
    place(el);
    el.hidden = !!group?.collapsed;
    if (el.hidden) folded++;
    el.style.setProperty('--group', group ? group.color : 'transparent');
    el.className = `tab${t.id === S.active ? ' active' : ''}${split.includes(t.id) ? ' shown' : ''}${t.pinned ? ' pinned' : ''}${t.asleep ? ' asleep' : ''}${group ? ' grouped' : ''}${el.classList.contains('dragging') ? ' dragging' : ''}`;
    // The preview card already shows the title and address.
    el.title = I.settings.tabs.previews ? '' : `${t.title}\n${t.url}${t.asleep ? '\nAsleep' : ''}`;
    el.ariaLabel = t.title;
    el.setAttribute('aria-selected', t.id === S.active);
    const sig = `${t.loading}|${t.favicon}|${t.audible}|${t.muted}`;
    if (el.sig !== sig) {
      el.sig = sig;
      const [fav, , aud] = el.children;
      fav.replaceChildren(t.loading ? h('span.spinner') : t.favicon ? favicon(t.favicon) : icon(t.url.startsWith('quantum:') ? 'logo' : 'globe', 16));
      aud.hidden = !t.audible && !t.muted;
      aud.replaceChildren(icon(t.muted ? 'mute' : 'sound', 14));
    }
    if (el.children[1].textContent !== t.title) el.children[1].textContent = t.title;
  });
  const pins = list.filter((t) => t.pinned).length;
  const chips = [...chipEls.values()].reduce((n, el) => n + el.offsetWidth + 2, 0);
  strip.style.setProperty('--tabs-width', `calc(${list.length - pins - folded} * (var(--tab-max) + 2px) + ${pins} * (var(--tab) + 6px) + ${chips}px)`);
  if (nameGroup && chipEls.has(nameGroup)) { const id = nameGroup; nameGroup = ''; groupPopup(chipEls.get(id), id); }
  const now = tabEls.get(S.active);
  if (now &&now !== renderTabs.last) { renderTabs.last = now; now.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  const ws = S.workspaces.find((w) => w.id === S.workspace);
  const btn = $('.wsbtn');
  btn.replaceChildren(h('span', null, ws.icon), S.workspaces.length > 1 ? h('b', null, ws.name) : '');
  btn.style.setProperty('--ws', ws.color || 'var(--accent)');
}

function makeTab(id) {
  const el = h('div.tab', { role: 'tab' }, h('span.fav'), h('span.title'),
    h('button.aud', { hidden: true, title: 'Mute or unmute', onclick: (e) => { e.stopPropagation(); api('tabMute', id); } }),
    h('button.x', { title: 'Close tab', ariaLabel: 'Close tab', onclick: (e) => { e.stopPropagation(); api('tabClose', id); } }, icon('close', 14)));
  el.addEventListener('contextmenu', () => { hideCard(); api('tabMenu', id); });
  el.addEventListener('mouseenter', () => showCard(el, id));
  el.addEventListener('mouseleave', hideCard);
  el.addEventListener('auxclick', (e) => { if (e.button === 1) api('tabClose', id); });
  el.addEventListener('dblclick', () => { if (I.settings.tabs.doubleClickCloses) api('tabClose', id); });
  el.addEventListener('pointerdown', (e) => {
    hideCard();
    if (e.button !== 0 || e.target.closest('button')) return;
    if (id !== S.active) api('tabActivate', id);
    dragTab(e, el, id);
  });
  return el;
}

// Preview card: waits a moment so it stays out of the way when the pointer is only passing by.
let cardTimer;
let cardFor = 0;
function hideCard() {
  clearTimeout(cardTimer);
  cardFor = 0;
  if ($('.tabcard')) { $('.tabcard').remove(); overlay('card', false); }
}
function showCard(el, id) {
  hideCard();
  if (!I.settings.tabs.previews) return;
  cardFor = id;
  cardTimer = setTimeout(async () => {
    const image = id === S.active ? '' : await call('tabPreview', id).catch(() => '');
    const t = tabById(id);
    if (cardFor !== id || !t || !el.isConnected || layer.childElementCount) return;
    const card = h('div.tabcard', null, image && h('img', { src: image, alt: '' }), h('b', null, t.title), h('span', null, hostOf(t.url) || t.url, t.asleep ? ' (asleep)' : ''));
    document.body.append(card);
    overlay('card', true);
    const a = el.getBoundingClientRect();
    const r = card.getBoundingClientRect();
    const strip = el.closest('.sidetabs');
    const x = strip ? (I.settings.tabs.position === 'left' ? a.right + 8 : a.left - r.width - 8) : a.left;
    const y = strip ? a.top : a.bottom + 6 + r.height < innerHeight ? a.bottom + 6 : a.top - r.height - 6;
    Object.assign(card.style, { left: `${Math.max(6, Math.min(x, innerWidth - r.width - 6))}px`, top: `${Math.max(6, Math.min(y, innerHeight - r.height - 6))}px` });
  }, 550);
}

function dragTab(start, el, id) {
  const strip = el.parentNode;
  const vertical = !!strip.closest('.sidetabs');
  let index = -1;
  let target = null; // the tab it would go in front of
  let mark = null;
  let ghost = null;
  let out = false;   // far enough from the tab bar to leave this window
  const move = (e) => {
    if (!mark) {
      if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 6) return;
      el.setPointerCapture(start.pointerId);
      el.classList.add('dragging');
      mark = h('div.drop-mark');
      ghost = h('div.drag-ghost', { hidden: true }, icon('window', 15), h('span', null, tabById(id)?.title || ''));
      document.body.append(mark, ghost);
      overlay('drag', true);
    }
    const area = strip.closest('.tabstrip, .sidetabs').getBoundingClientRect();
    out = e.clientX < area.left - 40 || e.clientX > area.right + 40 || e.clientY < area.top - 40 || e.clientY > area.bottom + 40;
    mark.hidden = out;
    ghost.hidden = !out;
    if (out) return void Object.assign(ghost.style, { left: `${Math.max(4, Math.min(e.clientX + 12, innerWidth - 230))}px`, top: `${Math.max(4, Math.min(e.clientY + 14, innerHeight - 44))}px` });
    const others = shownTabs().map((t) => tabEls.get(t.id)).filter((o) => o && !o.hidden);
    index = others.findIndex((o) => { const r = o.getBoundingClientRect(); return vertical ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2; });
    if (index < 0) index = others.length;
    const ref = (others[index] || others.at(-1)).getBoundingClientRect();
    const after = index === others.length;
    target = others[index] || null;
    Object.assign(mark.style, vertical
      ? { left: `${ref.left}px`, width: `${ref.width}px`, height: '2px', top: `${after ? ref.bottom : ref.top - 1}px` }
      : { top: `${ref.top + 4}px`, height: `${ref.height - 8}px`, width: '2px', left: `${after ? ref.right : ref.left - 1}px` });
  };
  const up = (e) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    el.classList.remove('dragging');
    if (!mark) return;
    mark.remove();
    ghost.remove();
    overlay('drag', false);
    if (e.type === 'pointercancel') return;
    if (out) { api('tabDrop', id, { x: e.screenX, y: e.screenY }); return; }
    const list = shownTabs();
    const before = list.find((t) => tabEls.get(t.id) === target);
    const from = list.findIndex((t) => t.id === id);
    const to = before ? list.indexOf(before) : list.length;
    if (from < 0 || to === from || to === from + 1) return;
    // Main counts positions in the whole window, with the moved tab already taken out.
    const rest = S.tabs.filter((t) => t.id !== id);
    api('tabMove', id, before ? rest.indexOf(before) : rest.length);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}

function wheelTabs(e) {
  const strip = e.currentTarget;
  if (I.settings.tabs.wheelSwitches) run(e.deltaY > 0 ? 'tab.next' : 'tab.previous');
  else if (!strip.closest('.sidetabs')) strip.scrollLeft += e.deltaY;
}

function renderToolbar() {
  for (const b of document.querySelectorAll('[data-tool]')) {
    const t = TOOL[b.dataset.tool];
    const name = typeof t.icon === 'function' ? t.icon() : t.icon;
    const badge = String(t.badge?.() ?? '');
    const sig = `${name}|${badge}`;
    if (b.sig !== sig) { b.sig = sig; b.replaceChildren(icon(name), badge ? h('span.badge', null, badge) : ''); }
    b.classList.toggle('on', !!t.on?.());
    b.disabled = !!t.off?.();
    b.hidden = !!t.hide?.();
  }
  const up = $('.update');
  if (up) {
    const { status, version, progress } = S.update || {};
    up.hidden = !status;
    up.title = status === 'ready' ? `Restart to use QuantumWeb ${version}` : `QuantumWeb ${version} is out`;
    up.textContent = status === 'downloading' ? `Updating ${Math.round(progress * 100)}%` : 'Update';
  }
  const host = $('.plugin-buttons');
  if (host) {
    const list = S.isPrivate ? [] : S.plugins.buttons.filter((b) => !I.settings.toolbar.hiddenPluginButtons.includes(b.key));
    const sig = JSON.stringify(list);
    if (host.sig !== sig) {
      host.sig = sig;
      host.replaceChildren(...list.map((b) => h('button.ib', { title: `${b.title} (${b.name})`, ariaLabel: b.title, onclick: () => api('pluginButton', b.plugin, b.id) }, h('span.emoji', null, b.icon || '◆'), b.badge && h('span.badge', null, b.badge))));
    }
  }

  for (const z of document.querySelectorAll('.zoomvalue')) z.textContent = `${S.page?.zoom ?? 100}%`;
  const t = active();
  const omni = $('.omni');
  const url = t?.url || '';
  if (omni.sig !== `${S.active}|${url}`) {
    const changedTab = !omni.sig?.startsWith(`${S.active}|`);
    omni.sig = `${S.active}|${url}`;
    const input = omni.querySelector('input');
    const typing = document.activeElement === input;
    if (!typing || changedTab) { input.value = isBlank(url) ? '' : url; if (typing) input.select(); }
    input.placeholder = isBlank(url) || typing ? 'Search or enter address' : '';
    const shown = omni.querySelector('.shown');
    shown.replaceChildren();
    if (!isBlank(url)) {
      const m = /^([a-z-]+:\/\/)(www\.)?([^/?#]+)(.*)$/i.exec(url);
      const web = m && /^https?:/i.test(url);
      const pretty = (s) => { try { return decodeURI(s); } catch { return s; } };
      if (web && !I.settings.toolbar.showFullUrl) shown.append(h('b', null, m[3]), pretty(m[4] === '/' ? '' : m[4]));
      else if (m) shown.append(m[1] + (m[2] || ''), h('b', null, m[3]), pretty(m[4]));
      else shown.append(url);
    }
  }
  const site = omni.querySelector('.site');
  const kind = isBlank(url) ? 'search' : url.startsWith('https:') ? 'lock' : url.startsWith('http:') ? 'warning' : url.startsWith('quantum:') ? 'logo' : 'globe';
  if (site.sig !== kind) { site.sig = kind; site.replaceChildren(icon(kind, 16)); site.classList.toggle('bad', kind === 'warning'); }
  const star = omni.querySelector('.star');
  star.hidden = !/^https?:/.test(url);
  star.classList.toggle('on', !!S.page?.bookmarked);
  omni.querySelector('.keys').hidden = !S.page?.logins.length;
  omni.querySelector('.bar').hidden = !t?.loading;
}

function renderBookmarks() {
  const mode = I.settings.toolbar.bookmarksBar;
  const bar = $('.bookbar');
  bar.hidden = !(mode === 'always' || (mode === 'newtab' && isBlank(active()?.url)));
  if (bar.hidden) return;
  const sig = JSON.stringify([bookmarks.root.children, Object.keys(bookmarks.icons).length]);
  if (bar.sig === sig) return;
  bar.sig = sig;
  const items = bookmarks.root.children;
  bar.replaceChildren(...(items.length ? items.map((b) => h('button', {
    title: b.url ? `${b.title}\n${b.url}` : b.title,
    onclick: (e) => (b.children ? api('bookmarkFolder', b.id) : e.ctrlKey ? api('open', b.url, { background: true }) : api('go', b.url)),
    onauxclick: (e) => { if (e.button === 1 && b.url) api('open', b.url, { background: true }); },
    oncontextmenu: () => api('bookmarkMenu', b.id),
  }, b.children ? icon('folder', 16) : favicon(bookmarks.icons[hostOf(b.url)]), h('span', null, b.title))) : [h('span.hint', null, 'Press Ctrl+D on any page to keep it here.')]));
}

function renderBars() {
  const host = $('.infobars');
  const ask = asks.find((a) => ['permission', 'password'].includes(a.kind) && a.data.tabId === S.active);
  let bar = host.querySelector('.permission');
  if (bar && bar.askId !== ask?.id) { bar.remove(); bar = null; }
  if (ask && !bar) {
    const reply = (v) => { asks = asks.filter((a) => a !== ask); api('answer', ask.id, v); render(); };
    bar = ask.kind === 'password' ? h('div.infobar.permission', { role: 'alert' }, icon('key'),
      h('span.grow', null, ask.data.update ? 'Update the saved password' : 'Save this password', ask.data.username && ' for ', ask.data.username && h('b', null, ask.data.username), ` on ${hostOf(ask.data.origin)}?`),
      !ask.data.update && h('button.btn', { onclick: () => reply('never') }, 'Never here'), h('button.btn.primary', { onclick: () => reply('save') }, ask.data.update ? 'Update' : 'Save'),
      h('button.ib', { ariaLabel: 'Not now', onclick: () => reply(null) }, icon('close', 16)))
      : h('div.infobar.permission', { role: 'alert' }, icon('shield'), h('span.grow', null, h('b', null, hostOf(ask.data.origin)), ` wants to ${ask.data.text}.`),
      h('button.btn', { onclick: () => reply('block') }, ask.data.once ? 'Don\'t open' : 'Block'), h('button.btn', { onclick: () => reply('allow') }, ask.data.once ? 'Open' : 'Allow'),
      h('button.ib', { ariaLabel: 'Dismiss', onclick: () => reply(null) }, icon('close', 16)));
    bar.askId = ask.id;
    host.append(bar);
  }

  const find = S.page?.find;
  let fb = host.querySelector('.findbar');
  if (!find || (fb && fb.tabId !== S.active)) { fb?.remove(); fb = null; }
  if (find && !fb) {
    const input = h('input.text', { value: find.text, placeholder: 'Find in page', ariaLabel: 'Find in page' });
    const step = (forward) => api('find', input.value, { forward, next: true });
    input.addEventListener('input', debounce(() => api('find', input.value), 120));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') step(!e.shiftKey); if (e.key === 'Escape') { e.stopPropagation(); api('findStop'); } });
    fb = h('div.infobar.findbar', null, icon('find'), input, h('span.count'),
      h('button.ib', { ariaLabel: 'Previous match', onclick: () => step(false) }, icon('up', 16)), h('button.ib', { ariaLabel: 'Next match', onclick: () => step(true) }, icon('down', 16)),
      h('span.grow'), h('button.ib', { ariaLabel: 'Close', onclick: () => api('findStop') }, icon('close', 16)));
    fb.tabId = S.active;
    host.append(fb);
    input.focus();
    input.select();
  }
  if (fb) fb.querySelector('.count').textContent = find.text ? (find.count ? `${find.index} of ${find.count}` : 'No matches') : '';
}

function render() {
  if (!S || !I) return;
  build();
  const bare = S.htmlFullscreen || S.zen || false;
  app.classList.toggle('bare', !!bare);
  app.classList.toggle('away', !S.focused);
  app.classList.toggle('zen', S.zen && !S.htmlFullscreen);
  $('#zen-edge').hidden = !(S.zen && !S.htmlFullscreen);
  if (!bare) unpeek();
  renderTabs();
  renderToolbar();
  renderBookmarks();
  renderBars();
  renderPanel();

  const split = S.split;
  content.classList.toggle('is-split', !!split);
  $('#divider').hidden = $('#slot-b').hidden = !split;
  if (split && !dividing) { $('#slot-a').style.flexGrow = split.ratio; $('#slot-b').style.flexGrow = 1 - split.ratio; }
  $('#slot-a').classList.toggle('active', !!split && split.a === S.active);
  $('#slot-b').classList.toggle('active', !!split && split.b === S.active);
  measure();
}

/** Tell the main process where the page (and sidebar view) should go. */
let lastLayout = '';
function measure() {
  if (!S) return;
  const inner = (el, pad) => { const r = el.getBoundingClientRect(); return { x: r.left + pad, y: r.top + pad, width: r.width - pad * 2, height: r.height - pad * 2 }; };
  const pad = S.split ? 2 : 0;
  const view = $('.sidebar:not([hidden]) .body.view');
  const layout = {
    main: inner($('#slot-a'), pad), second: S.split ? inner($('#slot-b'), pad) : null, panel: view ? inner(view, 0) : null,
    radius: I.settings.appearance.contentInset > 0 || S.split ? I.settings.appearance.radius : 0,
  };
  const key = JSON.stringify(layout);
  if (key !== lastLayout) { lastLayout = key; call('layout', layout); }
}
new ResizeObserver(measure).observe(content);
addEventListener('resize', measure);

let dividing = false;
$('#divider').addEventListener('pointerdown', (e) => {
  const el = e.currentTarget;
  el.setPointerCapture(e.pointerId);
  dividing = true;
  overlay('drag', true);
  const r = content.getBoundingClientRect();
  let ratio = S.split.ratio;
  el.onpointermove = (m) => {
    ratio = Math.min(0.85, Math.max(0.15, (m.clientX - r.left) / r.width));
    $('#slot-a').style.flexGrow = ratio;
    $('#slot-b').style.flexGrow = 1 - ratio;
    measure();
  };
  el.onpointerup = () => { el.onpointermove = el.onpointerup = null; dividing = false; overlay('drag', false); api('splitRatio', ratio); };
});

function unpeek() { if (app.classList.contains('peek')) { app.classList.remove('peek'); overlay('peek', false); } }
$('#zen-edge').addEventListener('mouseenter', () => { app.classList.add('peek'); overlay('peek', true); });
addEventListener('mousemove', (e) => {
  if (app.classList.contains('peek') && !layer.childElementCount && e.clientY > $('#top').getBoundingClientRect().bottom + 24 && !$('.omni.focus')) unpeek();
});

// ---------------------------------------------------------------- sidebar

const PANELS = { bookmarks: ['star', 'Bookmarks'], history: ['history', 'History'], downloads: ['download', 'Downloads'], notes: ['note', 'Notes'] };
let panelFor = '';

function renderPanel(force) {
  const side = $('.sidebar');
  side.hidden = !S.panel;
  if (!S.panel) { panelFor = ''; return; }
  const web = I.settings.sidebar.webPanels.map((p, i) => ({ key: `web:${i}`, title: p.title || hostOf(p.url), glyph: icon('globe') }));
  const plugin = S.plugins.panels.map((p) => ({ key: p.key, title: p.title, glyph: h('span.emoji', null, p.icon || '◆') }));
  const all = [...Object.entries(PANELS).map(([key, [i, title]]) => ({ key, title, glyph: icon(i) })), ...plugin, ...web];
  const sig = JSON.stringify([S.panel, all.map((p) => p.key + p.title)]);
  if (sig === panelFor && !force) return;
  panelFor = sig;
  side.querySelector('.rail').replaceChildren(
    ...all.map((p) => h('button.ib', { class: p.key === S.panel ? 'on' : '', title: p.title, ariaLabel: p.title, onclick: () => p.key !== S.panel && api('panel', p.key) }, p.glyph)),
    h('span', { style: { flex: 1 } }), h('button.ib', { title: 'Close sidebar', ariaLabel: 'Close sidebar', onclick: () => api('panel', '') }, icon('close', 16)));
  const builtin = S.panel in PANELS;
  side.querySelector('h2').textContent = all.find((p) => p.key === S.panel)?.title || 'Extension';
  const body = side.querySelector('.body');
  body.classList.toggle('view', !builtin);
  body.replaceChildren();
  if (builtin) fillPanel(S.panel, body);
}

async function fillPanel(name, body) {
  const open = (url) => (e) => (e.ctrlKey ? api('open', url, { background: true }) : api('go', url));
  if (name === 'notes') {
    const area = h('textarea', { placeholder: 'Write anything. It is saved on this computer.', value: I.settings.sidebar.notes || '' });
    area.addEventListener('input', debounce(() => api('set', 'sidebar.notes', area.value), 500));
    return body.replaceChildren(area);
  }
  if (name === 'bookmarks') {
    const walk = (node) => node.children.map((b) => (b.children
      ? h('details', { open: true }, h('summary.row', null, icon('folder', 16), h('span.t', null, b.title)), h('div.indent', null, walk(b)))
      : row(favicon(bookmarks.icons[hostOf(b.url)]), b.title, { sub: b.url, onclick: open(b.url), oncontextmenu: () => api('bookmarkMenu', b.id) })));
    return body.replaceChildren(...(bookmarks.root.children.length ? walk(bookmarks.root) : [h('p.empty', null, 'No bookmarks yet. Press Ctrl+D on a page to add one.')]));
  }
  if (name === 'history') {
    const { items, icons } = await call('history', '', 120);
    let day = '';
    const rows = items.flatMap((v) => {
      const d = dayOf(v.time);
      const line = row(favicon(icons[hostOf(v.url)]), v.title || v.url, { sub: v.url, onclick: open(v.url), end: h('span.s', null, timeOf(v.time)) });
      if (d === day) return [line];
      day = d;
      return [h('p.empty', null, d), line];
    });
    return body.replaceChildren(...(rows.length ? rows : [h('p.empty', null, 'Pages you visit show up here.')]));
  }
  const list = await call('downloads');
  body.replaceChildren(...(list.length ? list.slice(0, 60).map((d) => row('download', d.name, {
    sub: d.url, onclick: () => api('downloadAction', d.id, d.state === 'completed' ? 'open' : 'show'),
    end: h('span.s', null, d.state === 'progressing' ? (d.total ? `${Math.round((d.received / d.total) * 100)}%` : bytes(d.received)) : d.state === 'completed' ? bytes(d.received) : d.state),
  })) : [h('p.empty', null, 'Files you download show up here.')]));
}

// ---------------------------------------------------------------- menus

const item = (glyph, title, fn, key) => row(glyph, title, { key, onclick: () => { closePopup(); fn(); } });

/** The menu shows one page at a time; `start` opens it on one of the inner pages. */
async function mainMenu(anchor = $('[data-tool=menu]'), start = 'main') {
  const pop = h('div.pop.menu', { style: { width: '310px' } });
  const cmd = (glyph, title, id, key) => item(glyph, title, () => run(id), key);
  const more = (glyph, title, page) => row(glyph, title, { onclick: () => show(page), end: icon('right', 15) });
  const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
  const zoomRow = () => h('div.row.zoomrow', null, icon('zoom', 16), h('span.t', null, 'Zoom'),
    h('button.ib', { ariaLabel: 'Zoom out', title: 'Zoom out (Ctrl+-)', onclick: () => run('page.zoomOut') }, '−'), h('button.zoomvalue', { title: 'Reset zoom (Ctrl+0)', onclick: () => run('page.zoomReset') }, `${S.page?.zoom ?? 100}%`),
    h('button.ib', { ariaLabel: 'Zoom in', title: 'Zoom in (Ctrl++)', onclick: () => run('page.zoomIn') }, '+'), h('button.ib', { ariaLabel: 'Full screen', title: 'Full screen (F11)', onclick: () => { closePopup(); run('window.fullscreen'); } }, icon('expand', 15)));
  const PAGES = {
    main: ['', () => [
      cmd('plus', 'New tab', 'tab.new', 'Ctrl+T'), cmd('window', 'New window', 'window.new', 'Ctrl+N'), cmd('private', 'New private window', 'window.private', 'Ctrl+Shift+N'), h('hr'),
      more('history', 'History', 'history'), cmd('star', 'Bookmarks', 'open.bookmarks', 'Ctrl+Shift+O'), cmd('download', 'Downloads', 'open.downloads', 'Ctrl+J'),
      cmd('library', 'Library', 'open.library', 'Ctrl+Shift+L'), cmd('key', 'Passwords', 'open.passwords'), h('hr'),
      zoomRow(), cmd('find', 'Find in page', 'page.find', 'Ctrl+F'), cmd('print', 'Print', 'page.print', 'Ctrl+P'), more('wand', 'Page tools', 'tools'), h('hr'),
      more('palette', 'Make it yours', 'style'), cmd('studio', 'Plugins and mods', 'open.studio', 'Ctrl+Shift+X'), item('command', 'All commands', () => palette(), 'Ctrl+K'), more('person', 'Profiles', 'profiles'), h('hr'),
      cmd('settings', 'Settings', 'open.settings', 'Ctrl+,'), cmd('close', 'Quit', 'app.quit', 'Ctrl+Shift+Q')]],
    tools: ['Page tools', () => [
      cmd('book', 'Reader mode', 'page.reader', 'F9'), cmd('split', 'Split view', 'tab.split', 'Ctrl+Shift+E'), cmd('moon', 'Dark mode for this site', 'page.dark', 'Alt+Shift+N'), cmd('hide', 'Hide part of this page', 'page.hide', 'Alt+H'), cmd('window', 'Picture in picture', 'page.pip', 'Alt+Shift+P'), h('hr'),
      cmd('camera', 'Screenshot', 'page.screenshot', 'Ctrl+Shift+S'), cmd('camera', 'Screenshot whole page', 'page.fullshot', 'Alt+Shift+S'), cmd('download', 'Save page', 'page.save', 'Ctrl+S'), cmd('note', 'Save as PDF', 'page.pdf'), cmd('clock', 'Read later', 'page.readLater', 'Alt+L'), h('hr'),
      cmd('command', 'Task manager', 'open.tasks', 'Shift+Esc'), cmd('code', 'Developer tools', 'page.devtools', 'F12'), cmd('trash', 'Clear browsing data', 'open.clear', 'Ctrl+Shift+Del')]],
    style: ['Make it yours', () => [
      cmd('wand', 'Looks and ideas', 'open.welcome'), cmd('palette', 'Next theme', 'ui.nextTheme'), cmd('sidebar', 'Side tabs or top tabs', 'ui.verticalTabs', 'Ctrl+Shift+V'), cmd('window', 'Focus mode', 'window.zen', 'Ctrl+Shift+F'), h('hr'),
      cmd('plus', 'Make your own buttons', 'open.buttons'), item('settings', 'Arrange the toolbar', () => api('open', 'quantum://settings/#toolbar')), item('library', 'Share or load a pack', () => api('open', 'quantum://studio/?tab=share'))]],
    history: ['History', async () => {
      const { tabs, windows } = await call('recent');
      return [cmd('history', 'All history', 'open.history', 'Ctrl+H'), h('hr'), tabs.length + windows.length ? h('p.empty', null, 'Recently closed') : h('p.empty', null, 'Tabs you close show up here.'),
        ...windows.slice(0, 3).map((w) => row('window', `${w.count} tab${w.count === 1 ? '' : 's'}: ${w.title}`, { key: ago(w.time), onclick: () => { closePopup(); api('reopenWindow', w.at); } })),
        ...tabs.slice(0, 12).map((t) => row(t.favicon ? favicon(t.favicon) : 'tab', t.title, { sub: t.url, key: ago(t.time), onclick: () => { closePopup(); api('reopenTab', t.at); } }))];
    }],
    profiles: ['Profiles', async () => {
      const list = await call('profiles');
      const name = h('input.text', { placeholder: 'New profile name', ariaLabel: 'New profile name', maxLength: 40, style: { flex: 1, 'min-width': 0 } });
      const add = h('form', { style: { display: 'flex', gap: '6px', padding: '4px 8px' }, onsubmit: (e) => { e.preventDefault(); if (name.value.trim()) { closePopup(); api('profileCreate', name.value); toast(`Starting ${name.value.trim()}`); } } }, name, h('button.btn', { type: 'submit' }, 'Create'));
      return [...list.map((p) => row('person', p.name, { sel: p.current, key: p.current ? 'This window' : '', onclick: () => { closePopup(); if (!p.current) { api('profileOpen', p.id); toast(`Starting ${p.name}`); } } })), h('hr'), add,
        h('p.empty', null, 'Each profile has its own history, sign-ins, settings and plugins.')];
    }],
  };
  const show = async (page) => {
    const [title, fill] = PAGES[page];
    const items = await fill();
    pop.replaceChildren(...(title ? [h('button.row.back', { onclick: () => show('main') }, icon('back', 16), h('b.t', null, title)), h('hr')] : []), ...items);
    pop.scrollTop = 0;
    pop.querySelector('input')?.focus();
  };
  await show(start);
  popup(pop, { anchor, align: 'right' });
}

async function updatePopup(anchor) {
  const u = await call('updateState');
  // Release notes are simple Markdown; only headings, list items and plain text are drawn.
  const lines = u.notes.split('\n').filter((l) => l.trim()).map((l) => {
    const clean = l.replace(/[*`]/g, '').trim();
    return l.startsWith('- ') ? h('li', null, clean.slice(2)) : h(/^\*\*/.test(l) ? 'b' : 'p', null, clean);
  });
  const busy = u.status === 'downloading';
  popup(h('div.pop.updatepop', { style: { width: '340px', padding: '14px' } }, h('b.title', null, u.status === 'ready' ? `QuantumWeb ${u.version} is ready` : `QuantumWeb ${u.version} is out`),
    h('p.empty', { style: { padding: 0 } }, busy ? 'It is being downloaded. You can keep browsing.' : 'Your tabs come back after the restart.'), h('div.notes', null, lines),
    h('div.end', null, h('button.btn', { onclick: () => closePopup() }, 'Later'), !busy && h('button.btn.primary', { onclick: () => { closePopup(); if (u.status !== 'ready') toast('Downloading the update'); api('updateInstall'); } }, u.status === 'ready' ? 'Restart now' : 'Update now'))), { anchor, align: 'right' });
}

let refreshDownloads = null;
async function downloadsPopup(anchor) {
  const host = h('div.pop', { style: { width: '350px' } });
  const act = (d, action) => (e) => { e.stopPropagation(); api('downloadAction', d.id, action); };
  const small = (glyph, title, fn) => h('button.ib', { title, ariaLabel: title, onclick: fn }, icon(glyph, 16));
  const line = (d) => {
    const live = d.state === 'progressing';
    const left = live && d.speed && d.total ? Math.ceil((d.total - d.received) / d.speed) : 0;
    const status = live ? `${bytes(d.received)}${d.total ? ` of ${bytes(d.total)}` : ''}${d.paused ? ', paused' : left ? `, ${left < 90 ? `${left} s` : `${Math.round(left / 60)} min`} left` : ''}` : d.state === 'completed' ? bytes(d.received) : d.state === 'cancelled' ? 'Cancelled' : 'Failed';
    return h('div.row.dl', null, icon(d.state === 'completed' ? 'check' : live ? 'download' : 'warning', 16),
      h('button.t', { title: d.path || d.name, onclick: () => { if (d.state === 'completed') { closePopup(); api('downloadAction', d.id, 'open'); } } }, h('span', null, d.name), h('small', null, status),
        live && h('i.meter', null, h('i', { style: { width: d.total ? `${(d.received / d.total) * 100}%` : '100%' } }))),
      live && small(d.paused ? 'play' : 'pause', d.paused ? 'Resume' : 'Pause', act(d, d.paused ? 'resume' : 'pause')), live && small('close', 'Cancel', act(d, 'cancel')),
      d.state === 'completed' && small('folder', 'Show in folder', act(d, 'show')), !live && d.state !== 'completed' && small('reload', 'Try again', act(d, 'retry')), !live && small('close', 'Remove from list', act(d, 'remove')));
  };
  const fill = async () => {
    const list = (await call('downloads')).slice(0, 6);
    host.replaceChildren(...(list.length ? list.map(line) : [h('p.empty', null, 'Files you download show up here.')]), h('hr'), item('download', 'All downloads', () => run('open.downloads'), 'Ctrl+J'));
  };
  await fill();
  popup(host, { anchor, align: 'right', onClose: () => { refreshDownloads = null; } });
  refreshDownloads = debounce(() => quietly(fill()), 120);
}

/** Name, folder and Remove for the bookmark of this page. */
async function bookmarkPopup() {
  await loadBookmarks();
  const url = active()?.url;
  const folders = [['bar', 'Bookmarks bar']];
  let hit = null;
  const walk = (node, depth) => node.children.forEach((c) => {
    if (c.children) { folders.push([c.id, `${'\u2003'.repeat(depth)}${c.title}`]); walk(c, depth + 1); } else if (!hit && c.url === url) hit = { ...c, parent: node === bookmarks.root ? 'bar' : node.id };
  });
  walk(bookmarks.root, 1);
  if (!hit) return;
  const name = h('input.text', { value: hit.title, ariaLabel: 'Bookmark name', style: { width: '100%' } });
  const folder = h('select.text', { ariaLabel: 'Folder', style: { width: '100%' } }, folders.map(([id, title]) => h('option', { value: id, selected: id === hit.parent }, title)));
  let removed = false;
  const onClose = async () => {
    if (removed) return;
    if (name.value.trim() && name.value.trim() !== hit.title) await api('bookmarkUpdate', hit.id, { title: name.value.trim() });
    if (folder.value !== hit.parent) await api('bookmarkMove', hit.id, folder.value, 1e6);
  };
  const star = $('.omni .star');
  const seen = star?.offsetWidth > 0;
  popup(h('form.pop', { class: seen ? '' : 'dialog', style: { width: '300px', padding: '14px' }, onsubmit: (e) => { e.preventDefault(); closePopup(); api('focusPage'); } },
    h('b.title', null, 'Bookmark saved'), h('label.line', null, 'Name', name), h('label.line', null, 'Folder', folder),
    h('div.end', null, h('button.btn', { type: 'button', onclick: () => { removed = true; closePopup(); api('bookmarkRemove', hit.id); toast('Bookmark removed'); } }, 'Remove'), h('button.btn.primary', { type: 'submit' }, 'Done'))),
  { anchor: seen ? star : null, align: 'right', dim: !seen, onClose });
  name.focus();
  name.select();
}

const COLORS = ['#6ea8ff', '#ff7a6b', '#f2b84b', '#6bcf82', '#c78bff', '#3cc3d9', '#ff7fc0', '#a3a9b8'];
const swatches = (colors, now, fn) => h('div.swatches', null, colors.map((c) => h('button', { ariaLabel: c || 'Accent color', class: (now || '') === c ? 'on' : '', style: { background: c || 'var(--accent)' }, onclick: () => fn(c) })));

function groupPopup(anchor, id) {
  hideCard();
  const g = S.groups.find((x) => x.id === id);
  if (!g) return;
  const name = h('input.text', { value: g.name, placeholder: 'Name this group', ariaLabel: 'Group name', maxLength: 40, style: { width: '100%' } });
  const act = (action) => () => api('groupAction', id, action);
  name.addEventListener('input', debounce(() => api('groupUpdate', id, { name: name.value }), 150));
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { api('groupUpdate', id, { name: name.value }); closePopup(); } });
  popup(h('div.pop', { style: { width: '250px' } }, h('div', { style: { padding: '4px 8px' } }, name),
    swatches(COLORS, g.color, (color) => { closePopup(); api('groupUpdate', id, { color }); }), h('hr'),
    item('plus', 'New tab in group', act('newTab')), item('moon', 'Put group to sleep', act('sleep')), item('group', 'Ungroup', act('ungroup')), item('close', 'Close group', act('close'))), { anchor });
  name.focus();
}

function loginPopup(anchor) {
  const { logins } = S.page;
  popup(h('div.pop', { style: { width: '280px' } }, h('div.head', null, h('b', null, 'Sign in with'), h('p', null, hostOf(active().url))),
    logins.map((l) => item('key', l.username || 'No username', () => api('fillLogin', l.id))), h('hr'), item('settings', 'Manage passwords', () => run('open.passwords'))), { anchor, align: 'right' });
}

function mediaPopup(anchor) {
  const line = (t) => h('div.row', null, t.favicon ? favicon(t.favicon) : icon('music', 16),
    h('button.t', { style: { 'text-align': 'left' }, title: 'Go to this tab', onclick: () => { closePopup(); api('tabActivate', t.id); } }, t.title),
    h('button.ib', { title: t.mediaPaused ? 'Play' : 'Pause', ariaLabel: t.mediaPaused ? 'Play' : 'Pause', onclick: () => { closePopup(); api('tabMedia', t.id); } }, icon(t.mediaPaused ? 'play' : 'pause', 16)),
    h('button.ib', { title: t.muted ? 'Unmute' : 'Mute', ariaLabel: t.muted ? 'Unmute' : 'Mute', onclick: () => { closePopup(); api('tabMute', t.id); } }, icon(t.muted ? 'mute' : 'sound', 16)));
  popup(h('div.pop', { style: { width: '340px' } }, shownMedia().map(line)), { anchor, align: 'right' });
}

function zoomPopup(anchor) {
  const step = (id) => () => run(id);
  popup(h('div.pop', { style: { display: 'flex', 'align-items': 'center', gap: '4px' } },
    h('button.btn', { onclick: step('page.zoomOut'), ariaLabel: 'Zoom out' }, '−'), h('span.zoomvalue', null, `${S.page?.zoom ?? 100}%`), h('button.btn', { onclick: () => { closePopup(); run('page.zoomReset'); } }, 'Reset'), h('button.btn', { onclick: step('page.zoomIn'), ariaLabel: 'Zoom in' }, '+')), { anchor, align: 'right' });
}

async function sitePopup(anchor) {
  const t = active();
  const url = t?.url || '';
  const host = hostOf(url);
  const web = /^https?:/.test(url);
  if (!web) {
    return popup(h('div.pop', { style: { width: '300px' } }, h('div.head', null, h('b', null, 'QuantumWeb page'), h('p', null, 'This page is part of the browser.'))), { anchor });
  }
  const perms = (await call('sitePermissions'))[new URL(url).origin] || {};
  const { privacy } = I.settings;
  const toggle = (title, on, fn) => { const s = h('span.switch', { class: on ? 'on' : '' }); return h('button.row', { onclick: () => { s.classList.toggle('on'); fn(); } }, h('span.t', null, title), s); };
  popup(h('div.pop', { style: { width: '320px' } },
    h('div.head', null, h('b', null, host), h('p', null, S.page?.error ? 'This page did not load.' : url.startsWith('https:') ? 'Your connection to this site is encrypted.' : 'Not encrypted. Don\'t enter passwords or card details here.')),
    h('hr'),
    privacy.blocker
      ? toggle(`Block ads and trackers (${S.page?.blocked || 0} here)`, !privacy.blockerAllow.includes(host), () => { closePopup(); run('page.blocker'); })
      : row('shield', 'Blocking is off. Turn it on', { onclick: () => { closePopup(); api('set', 'privacy.blocker', true); } }),
    toggle('Dark mode for this site', siteDark(), () => run('page.dark')),
    ...Object.entries(perms).map(([p, v]) => toggle(`Allow ${p.replace(/-/g, ' ')}`, v === 'allow', () => api('setSitePermission', new URL(url).origin, p, v === 'allow' ? 'block' : 'allow'))),
    h('hr'),
    S.page?.hidden > 0 && item('hide', `Bring back ${S.page.hidden} hidden part${S.page.hidden === 1 ? '' : 's'}`, () => run('page.unhide')),
    item('hide', 'Hide part of this page', () => run('page.hide')),
    item('edit', 'Make a mod for this site', () => api('open', `quantum://studio/?tab=mods&new=${encodeURIComponent(host)}`))), { anchor });
}

function pluginPopup(anchor) {
  const { buttons } = S.plugins;
  const hidden = I.settings.toolbar.hiddenPluginButtons;
  popup(h('div.pop', { style: { width: '300px' } },
    S.isPrivate ? h('p.empty', null, 'Plugins are off in private windows.')
      : buttons.length ? buttons.map((b) => h('div.row', null,
        h('button', { style: { display: 'flex', gap: '9px', flex: 1, 'min-width': 0, 'text-align': 'left' }, onclick: () => { closePopup(); api('pluginButton', b.plugin, b.id); } }, h('span.emoji', null, b.icon || '◆'), h('span.t', null, b.title)),
        h('button.ib', { class: hidden.includes(b.key) ? '' : 'on', title: 'Show in toolbar', ariaLabel: 'Show in toolbar', onclick: () => { closePopup(); api('set', 'toolbar.hiddenPluginButtons', hidden.includes(b.key) ? hidden.filter((k) => k !== b.key) : [...hidden, b.key]); } }, icon('pin', 16))))
        : h('p.empty', null, 'No plugin has added a button yet.'),
    h('hr'), item('studio', 'Manage plugins and mods', () => run('open.studio'), 'Ctrl+Shift+X')), { anchor, align: 'right' });
}

function workspacePopup(anchor) {
  const colors = ['', '#e8734a', '#f2b84b', '#7fd08a', '#3cc3d9', '#6ea8ff', '#c78bff', '#ff5fa8'];
  const count = (id) => S.tabs.filter((t) => t.workspace === id).length;
  const now = S.workspaces.find((w) => w.id === S.workspace);
  const name = h('input.text', { value: now.name, ariaLabel: 'Workspace name', style: { flex: 1, 'min-width': 0 } });
  const glyph = h('input.text', { value: now.icon, maxLength: 4, ariaLabel: 'Workspace icon', style: { width: '46px', 'text-align': 'center' } });
  const save = () => api('workspaceUpdate', now.id, { name: name.value.trim() || now.name, icon: glyph.value.trim() || now.icon });
  name.addEventListener('change', save);
  glyph.addEventListener('change', save);
  popup(h('div.pop', { style: { width: '290px' } },
    S.workspaces.map((w) => row(h('span', { style: { color: w.color || 'var(--accent)' } }, w.icon), w.name, { sel: w.id === S.workspace, key: `${count(w.id)} tab${count(w.id) === 1 ? '' : 's'}`, onclick: () => { closePopup(); api('workspaceSwitch', w.id); } })),
    item('plus', 'New workspace', () => api('workspaceNew')), h('hr'),
    h('div', { style: { display: 'flex', gap: '6px', padding: '4px 8px' } }, glyph, name),
    swatches(colors, now.color, (color) => { closePopup(); api('workspaceUpdate', now.id, { color }); }),
    S.workspaces.length > 1 && item('trash', 'Remove this workspace', () => api('workspaceRemove', now.id))), { anchor });
}

async function palette(mode = 'all') {
  const commands = await call('commands');
  const input = h('input', { placeholder: mode === 'tabs' ? 'Search open tabs' : 'Type a command, tab or bookmark', ariaLabel: 'Command palette' });
  const results = h('div.results');
  let list = [];
  let sel = 0;
  const score = (text, words) => { const t = text.toLowerCase(); return words.every((w) => t.includes(w)) ? (t.startsWith(words[0] || '') ? 2 : 1) : 0; };
  const draw = () => {
    results.replaceChildren(...list.map((x, i) => row(x.glyph, x.title, { key: x.key, sel: i === sel, onclick: () => pick(i) })));
    results.children[sel]?.scrollIntoView({ block: 'nearest' });
    if (!list.length) results.append(h('p.empty', null, 'Nothing matches.'));
  };
  const search = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const tabs = S.tabs.map((t) => ({ glyph: t.favicon ? favicon(t.favicon) : 'tab', title: t.title, key: hostOf(t.url), text: `${t.title} ${t.url}`, go: () => api('tabActivate', t.id) }));
    const rest = mode === 'tabs' ? [] : [
      ...commands.map((c) => ({ glyph: c.icon || 'command', title: c.title, key: c.keys[0] || '', text: c.title, go: () => run(c.id) })),
      ...I.themes.map((t) => ({ glyph: 'palette', title: `Theme: ${t.name}`, text: `theme ${t.name}`, go: () => { api('set', 'appearance.overrides', {}); api('set', 'appearance.followSystem', false); api('set', 'appearance.theme', t.id); } })),
      ...I.looks.map((l) => ({ glyph: 'wand', title: `Look: ${l.name}`, text: `look ${l.name}`, go: () => api('applyLook', l.id) })),
      ...(words.length ? flatten(bookmarks.root).map((b) => ({ glyph: 'star', title: b.title, key: hostOf(b.url), text: `${b.title} ${b.url}`, go: () => api('open', b.url) })) : []),
    ];
    list = [...(mode === 'tabs' || words.length ? tabs : []), ...rest].map((x) => ({ ...x, s: score(x.text, words) })).filter((x) => x.s).sort((a, b) => b.s - a.s).slice(0, 60);
    sel = 0;
    draw();
  };
  const pick = (i) => { closePopup(); list[i]?.go(); };
  input.addEventListener('input', search);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % (list.length || 1); draw(); }
    if (e.key === 'Enter') pick(sel);
  });
  popup(h('div.pop.palette', { role: 'dialog' }, input, results), { dim: true });
  search();
  input.focus();
}

const flatten = (node) => node.children.flatMap((c) => (c.children ? flatten(c) : [c]));

function askDialog(ask) {
  const { kind, data } = ask;
  let answered = false;
  const reply = (v) => { answered = true; closePopup(); api('answer', ask.id, v); };
  const onClose = () => { asks = asks.filter((a) => a !== ask); if (!answered) api('answer', ask.id, null); };
  let el;
  if (kind === 'login') {
    const user = h('input.text', { placeholder: 'Username', autocomplete: 'off' });
    const password = h('input.text', { type: 'password', placeholder: 'Password', autocomplete: 'off' });
    el = h('form.pop.dialog', { onsubmit: (e) => { e.preventDefault(); reply({ user: user.value, password: password.value }); } },
      h('h2', null, 'Sign in'), h('p', null, `${data.host} asks for a username and password${data.realm ? `: "${data.realm}"` : ''}.`), user, password,
      h('div.end', null, h('button.btn', { type: 'button', onclick: () => reply(null) }, 'Cancel'), h('button.btn.primary', { type: 'submit' }, 'Sign in')));
  } else if (kind === 'screen') {
    el = h('div.pop.dialog.wide', null, h('h2', null, 'Share your screen'), h('p', null, `Choose what ${data.origin} can see.`),
      h('div.sources', null, data.sources.map((s) => h('button', { onclick: () => reply(s.id) }, h('img', { src: s.image, alt: '' }), h('span', null, s.name)))),
      h('div.end', null, h('button.btn', { onclick: () => reply(null) }, 'Don\'t share')));
  } else {
    el = h('div.pop.dialog', null, h('h2', null, data.title), h('p', null, data.text),
      h('div.end', null, h('button.btn', { onclick: () => reply(false) }, data.cancel || 'Cancel'), h('button.btn.primary', { onclick: () => reply(true) }, data.ok || 'OK')));
  }
  popup(el, { dim: true, onClose });
  el.querySelector('input, .primary')?.focus();
}

// ---------------------------------------------------------------- events from the main process

const loadBookmarks = async () => { bookmarks = await call('bookmarks'); if (S) { renderBookmarks(); if (S.panel === 'bookmarks') renderPanel(true); } };

quantum.on('init', (data) => {
  I = data;
  setStyle('theme', data.themeCss);
  setStyle('mods', data.uiCss);
  document.documentElement.classList.toggle('still', !data.settings.appearance.animations);
  render();
});
quantum.on('ui-css', (css) => setStyle('mods', css));
quantum.on('state', (state) => {
  const old = S;
  S = state;
  if (old && I.settings.sounds.enabled) {
    const change = S.tabs.length - old.tabs.length;
    if (old.downloading > S.downloading) sound('done');
    else if (change > 0) sound('open');
    else if (change < 0) sound('close');
    else if (old.active !== S.active) sound('switch');
  }
  if (cardFor && !tabById(cardFor)) hideCard();
  render();
});
quantum.on('toast', toast);
quantum.on('page-focused', () => { if (!$('.pop.dialog')) closePopup(); });
quantum.on('ask', (ask) => { asks.push(ask); if (['permission', 'password'].includes(ask.kind)) render(); else askDialog(ask); });
quantum.on('ask-cancel', (id) => { asks = asks.filter((a) => a.id !== id); render(); });
quantum.on('changed', (kind) => {
  if (kind === 'bookmarks') loadBookmarks();
  if (kind === 'downloads') refreshDownloads?.();
  if (kind === S?.panel && kind !== 'bookmarks') renderPanel(true);
});
quantum.on('focus-ui', (what) => {
  if (what === 'omnibox') {
    if (S?.zen) { app.classList.add('peek'); overlay('peek', true); }
    const input = $('.omni input');
    if (document.activeElement === input) input.select(); else input?.focus();
  } else if (what === 'find') { const f = $('.findbar input'); f?.focus(); f?.select(); }
  else if (what === 'palette' || what === 'tabs') palette(what === 'tabs' ? 'tabs' : 'all');
  else if (what === 'menu') mainMenu();
  else if (what === 'recent') mainMenu(undefined, 'history');
  else if (what === 'profiles') mainMenu(undefined, 'profiles');
  else if (what === 'bookmark') bookmarkPopup();
  else if (what.startsWith('group:')) { nameGroup = what.slice(6); if (S) render(); }
});

I = await call('init');
setStyle('theme', I.themeCss);
setStyle('mods', I.uiCss);
document.documentElement.classList.toggle('still', !I.settings.appearance.animations);
await loadBookmarks();
await call('ready');
