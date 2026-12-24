'use strict';
const path = require('path');
const { BaseWindow, WebContentsView, screen } = require('electron');
const { Tab } = require('./tab');
const { byId, accelOf, keymap } = require('./commands');
const { isWeb, isInternal, parseUrl, hostOf } = require('./util');
const { newId } = require('./data');
const { PICK, MEDIA } = require('./page-tools');
const { runButton } = require('./buttons');

const GROUP_COLORS = ['#6ea8ff', '#ff7a6b', '#f2b84b', '#6bcf82', '#c78bff', '#3cc3d9', '#ff7fc0', '#a3a9b8'];
let nextWindow = 1;
let nextAsk = 1;
/** Close a view's page if it still has one; Electron drops view.webContents after it is destroyed. */
const closeView = (view) => { const wc = view?.webContents; if (wc && !wc.isDestroyed()) wc.close(); };
const BUILTIN_PANELS =['bookmarks', 'history', 'downloads', 'notes'];

/**
 * A browser window: one transparent, full-size UI view plus one view per awake tab.
 * The UI normally sits *below* the pages. While a menu or suggestion list is open it is
 * raised above them, so popups can overlap the page without a second renderer.
 */
class QWindow {
  constructor(app, { isPrivate = false, session, state = null }) {
    this.id = nextWindow++;
    this.app = app;
    this.isPrivate = isPrivate;
    this.session = session;
    this.tabs = [];
    this.active = null;
    this.split = null;            // { a, b, ratio } of tab ids
    this.closed = [];
    this.zen = false;
    this.htmlFullscreen = null;
    this.panel = '';
    this.panelView = null;
    this.layout = null;
    this.overlay = false;
    this.asks = new Map();
    this.ready = false;
    this.pending = [];
    this.zooms = {};
    this.lastInWorkspace = {};
    this.workspaces = state?.workspaces?.length ? state.workspaces : [{ id: 'main', name: 'Main', icon: '●', color: '' }];
    this.workspace = this.workspaces.some((w) => w.id === state?.workspace) ? state.workspace : this.workspaces[0].id;
    this.groups = Array.isArray(state?.groups) ? state.groups : [];

    this.win = new BaseWindow({
      ...this.startBounds(state?.bounds), minWidth: 500, minHeight: 360, frame: false, show: false,
      title: 'QuantumWeb', backgroundColor: app.theme().colors.bg, icon: path.join(app.rootDir, 'build/icon.png'),
    });
    this.ui = new WebContentsView({
      webPreferences: { preload: path.join(__dirname, '../preload/ui.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    this.ui.setBackgroundColor('#00000000');
    this.win.contentView.addChildView(this.ui);
    const ui = this.ui.webContents;
    app.uiWindows.set(ui.id, this);
    ui.on('before-input-event', (e, input) => this.handleKey(e, input, null));
    ui.on('will-navigate', (e) => e.preventDefault());
    ui.setWindowOpenHandler(() => ({ action: 'deny' }));
    ui.on('did-finish-load', () => {
      const css = app.mods.uiCss();
      if (css) this.refreshUiMods();
      for (const code of app.mods.uiScripts()) ui.executeJavaScript(code).catch(() => {});
    });
    ui.on('console-message', (e) => { if (e.level === 'error') console.error('[ui]', e.message, `${e.sourceId}:${e.lineNumber}`); });
    ui.loadURL('quantum://ui/index.html');

    const resize = () => this.place();
    this.win.on('resize', resize);
    for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur']) {
      this.win.on(ev, () => { this.place(); this.changed(); });
    }
    this.win.on('focus', () => { if (app.lastFocused !== this) app.previousFocus = app.lastFocused; app.lastFocused = this; });
    this.win.on('leave-full-screen', () => { if (this.htmlFullscreen) this.htmlFullscreen.wc?.executeJavaScript('document.exitFullscreen()').catch(() => {}); });
    this.win.on('app-command', (_e, command) => {
      if (command === 'browser-backward') this.activeTab?.go(-1);
      if (command === 'browser-forward') this.activeTab?.go(1);
    });
    this.win.on('close', () => app.windowClosing(this));
    this.win.on('closed', () => this.dispose());

    if (state?.maximized) this.win.maximize();
    this.place();
  }

  startBounds(saved) {
    const size = { width: 1280, height: 820 };
    if (!saved) return size;
    const area = screen.getDisplayMatching(saved).workArea;
    const onScreen = saved.x < area.x + area.width - 80 && saved.x + saved.width > area.x + 80 && saved.y >= area.y - 10 && saved.y < area.y + area.height - 60;
    return onScreen ? saved : { ...size, width: saved.width, height: saved.height };
  }

  dispose() {
    this.gone = true;
    for (const { resolve } of this.asks.values()) resolve(null);
    for (const t of this.tabs) { const { wc } = t; t.view = null; wc?.close(); }
    closeView(this.panelView);
    closeView(this.ui);
    this.app.windowClosed(this);
  }

  // ---- talking to the UI ----

  send(channel, data) {
    if (this.gone) return;
    if (!this.ready) { if (channel !== 'state') this.pending.push([channel, data]); return; }
    this.ui.webContents.send(channel, data);
  }

  uiReady() {
    this.ready = true;
    for (const [c, d] of this.pending.splice(0)) this.send(c, d);
    this.pushState();
    if (!this.win.isVisible() && !process.env.QW_HIDDEN) this.win.show();
  }

  toast(text) { this.send('toast', String(text)); }

  ask(kind, data) {
    const id = nextAsk++;
    return new Promise((resolve) => {
      this.asks.set(id, { resolve, tabId: data.tabId });
      this.send('ask', { id, kind, data });
    });
  }

  answer(id, value) { const a = this.asks.get(id); if (a) { this.asks.delete(id); a.resolve(value); } }

  focusUi(what) { this.ui.webContents.focus(); this.send('focus-ui', what); }

  changed() {
    if (this.stateTimer || this.gone) return;
    this.stateTimer = setTimeout(() => { this.stateTimer = null; this.pushState(); }, 16);
  }

  pushState() {
    if (this.gone) return;
    const t = this.activeTab;
    const h = t?.wc?.navigationHistory;
    this.send('state', {
      windowId: this.id, isPrivate: this.isPrivate, maximized: this.win.isMaximized(), fullscreen: this.win.isFullScreen(), focused: this.win.isFocused(),
      zen: this.zen, htmlFullscreen: !!this.htmlFullscreen, workspaces: this.workspaces, workspace: this.workspace,
      tabs: this.tabs.map((x) => x.snapshot()), active: this.active, split: this.splitShown() ? this.split : null, panel: this.panel, canReopen: this.closed.length > 0, groups: this.groups,
      media: this.mediaTabs().map((x) => x.id),
      page: t ? {
        canGoBack: !!h?.canGoBack(), canGoForward: !!h?.canGoForward(), blocked: t.blocked, reader: t.reader, find: t.find,
        zoom: t.wc ? Math.round(t.wc.getZoomFactor() * 100) : 100, bookmarked: !!this.app.bookmarks.byUrl(t.url), error: !!t.error,
        hidden: (this.app.settings.pages.hidden[hostOf(t.url)] || []).length,
        logins: this.isPrivate || !this.app.passwords.enabled ? [] : this.app.passwords.forOrigin(this.app.passwords.originOf(t.url)).map(({ id, username }) => ({ id, username })),
      } : null,
      plugins: this.app.plugins.contributions(),
      downloading: this.app.downloads.items.size,
      progress: this.app.downloads.progress(),
      update: this.isPrivate ? null : this.app.updater.badge(),
    });
    if (t) this.win.setTitle(`${t.title} - QuantumWeb${this.isPrivate ? ' (Private)' : ''}`);
  }

  refreshUiMods() { this.send('ui-css', `${this.app.mods.uiCss()}\n${this.app.settings.appearance.customCss}`); }

  // ---- views and layout ----

  addView(view) { this.win.contentView.addChildView(view); if (this.overlay) this.win.contentView.addChildView(this.ui); }
  removeView(view) { if (!this.gone) this.win.contentView.removeChildView(view); }

  setLayout(layout) { this.layout = layout; this.place(); }

  setOverlay(on) {
    if (this.overlay === on || this.gone) return;
    this.overlay = on;
    if (on) this.win.contentView.addChildView(this.ui); else this.win.contentView.addChildView(this.ui, 0);
  }

  isShown(tab) { return tab.id === this.active || (this.splitShown() && (tab.id === this.split.a || tab.id === this.split.b)); }
  splitShown() { return !!this.split && (this.active === this.split.a || this.active === this.split.b); }

  place() {
    if (this.gone || this.win.isMinimized()) return;
    const { width, height } = this.win.getContentBounds();
    this.ui.setBounds({ x: 0, y: 0, width, height });
    const rect = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.max(0, Math.round(r.width)), height: Math.max(0, Math.round(r.height)) });
    const full = this.htmlFullscreen;
    const l = this.layout;
    for (const t of this.tabs) {
      if (!t.view) continue;
      let r = null;
      if (full) r = t === full ? { x: 0, y: 0, width, height } : null;
      else if (l && this.isShown(t)) r = this.splitShown() && t.id === this.split.b ? l.second : l.main;
      if (r && r.width > 0 && r.height > 0) {
        t.view.setBounds(rect(r));
        t.view.setBorderRadius(full ? 0 : l.radius || 0);
        t.view.setVisible(true);
      } else t.view.setVisible(false);
    }
    if (this.panelView) {
      const show = !full && l?.panel;
      if (show) this.panelView.setBounds(rect(l.panel));
      this.panelView.setVisible(!!show);
    }
  }

  setHtmlFullscreen(tab) {
    if (this.htmlFullscreen === tab) return;
    if (tab) this.wasFullscreen = this.win.isFullScreen();
    this.htmlFullscreen = tab;
    this.win.setFullScreen(tab ? true : !!this.wasFullscreen);
    this.place();
    this.changed();
  }

  setZen(on) { this.zen = on; this.changed(); this.toast(on ? 'Focus mode: move the pointer to the top edge to see the toolbars' : 'Focus mode off'); }

  // ---- tabs ----

  get activeTab() { return this.tabs.find((t) => t.id === this.active) || null; }
  tab(id) { return this.tabs.find((t) => t.id === id); }
  visibleTabs() { return this.tabs.filter((t) => t.workspace === this.workspace); }

  insert(tab, opener) {
    let at = this.tabs.length;
    if (tab.pinned) at = this.tabs.filter((t) => t.pinned).length;
    else if (opener && this.app.settings.tabs.openNextToCurrent && this.tabs.includes(opener)) at = Math.max(this.tabs.indexOf(opener) + 1, this.tabs.filter((t) => t.pinned).length);
    this.tabs.splice(at, 0, tab);
  }

  createTab(url, { background = false, opener = null, wake = true, ...rest } = {}) {
    const nextTo = opener && this.app.settings.tabs.openNextToCurrent;
    const tab = new Tab(this, { group: nextTo ? opener.group : '', ...rest, url: url || 'quantum://newtab/', workspace: rest.workspace || opener?.workspace || this.workspace });
    this.insert(tab, opener);
    if (!background) {
      this.activate(tab);
      if (!url || /^quantum:\/\/newtab\/?$/.test(url)) this.focusUi('omnibox');
    } else if (wake) tab.wake();
    this.changed();
    this.app.saveSession();
    if (!this.isPrivate) this.app.plugins.emit('tab-created', { id: tab.id, url: tab.url, title: tab.title }, 'tabs');
    return tab;
  }

  /** Take over a page opened by window.open(), keeping its link to the opener. */
  adoptTab(webContents, url, { opener, background }) {
    const tab = new Tab(this, { url: url || 'about:blank', workspace: opener.workspace, group: this.app.settings.tabs.openNextToCurrent ? opener.group : '' });
    this.insert(tab, opener);
    tab.wake(webContents);
    if (!background) this.activate(tab);
    this.changed();
    return tab;
  }

  activate(tab, focus = true) {
    if (!tab || !this.tabs.includes(tab)) return;
    const before = this.activeTab;
    if (before) before.lastActive = Date.now();
    if (before && before !== tab && this.app.settings.tabs.previews) before.preview();
    const group = this.groups.find((g) => g.id === tab.group);
    if (group) group.collapsed = false;
    this.workspace = tab.workspace;
    this.active = tab.id;
    this.lastInWorkspace[tab.workspace] = tab.id;
    tab.lastActive = Date.now();
    tab.wake();
    if (this.splitShown()) for (const id of [this.split.a, this.split.b]) this.tab(id)?.wake();
    this.place();
    if (focus) tab.wc?.focus();
    this.changed();
    if (before !== tab && !this.isPrivate) this.app.plugins.emit('tab-activated', { id: tab.id, url: tab.url, title: tab.title }, 'tabs');
  }

  pageFocused(tab) {
    this.send('page-focused');
    if (this.splitShown() && tab.id !== this.active && this.isShown(tab)) this.activate(tab, false);
  }

  cycle(step) {
    const folded = new Set(this.groups.filter((g) => g.collapsed).map((g) => g.id));
    const list = this.visibleTabs().filter((t) => t === this.activeTab || !folded.has(t.group));
    if (list.length) this.activate(list[(list.indexOf(this.activeTab) + step + list.length) % list.length]);
  }

  /** Ask the page to close (it may object via "beforeunload"); tabGone() finishes the job. */
  closeTab(tab, force = false) {
    if (!tab || !this.tabs.includes(tab)) return;
    if (!tab.wc) return this.tabGone(tab);
    if (tab.closing && !force) return;
    tab.closing = true;
    tab.wc.close({ waitForBeforeUnload: !force && !tab.error });
  }

  tabGone(tab) {
    const index = this.tabs.indexOf(tab);
    if (index < 0 || this.gone) return;
    const { view } = tab;
    tab.view = null;
    clearTimeout(tab.retryTimer);
    if (view) this.removeView(view);
    if (!this.isPrivate || isWeb(tab.url)) {
      this.closed.push({ url: tab.url, title: tab.title, favicon: tab.favicon, pinned: tab.pinned, workspace: tab.workspace, group: tab.group, index, time: Date.now() });
      if (this.closed.length > 30) this.closed.shift();
    }
    this.takeOut(tab);
    if (this.gone) return;
    if (!this.isPrivate) this.app.plugins.emit('tab-closed', { id: tab.id, url: tab.url, title: tab.title }, 'tabs');
  }

  /** Remove a tab from this window's lists and show another one. Its page is left alone. */
  takeOut(tab, leaving = false) {
    const peers = this.visibleTabs();
    const at = peers.indexOf(tab);
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    this.pruneGroups();
    if (this.htmlFullscreen === tab) this.setHtmlFullscreen(null);
    if (this.split && (this.split.a === tab.id || this.split.b === tab.id)) {
      const rest = this.tab(this.split.a === tab.id ? this.split.b : this.split.a);
      this.split = null;
      if (rest && this.active === tab.id) this.activate(rest);
    }
    for (const [id, a] of this.asks) if (a.tabId === tab.id) { this.answer(id, null); this.send('ask-cancel', id); }
    if (this.active === tab.id) {
      this.active = null;
      const next = peers[at + 1] || peers[at - 1];
      if (next) this.activate(next);
      else if (leaving && !this.tabs.length) return; // giveTab() closes the empty window
      else if (this.app.settings.tabs.closeWindowWithLast && !this.tabs.length) return this.win.close();
      else this.createTab();
    }
    this.changed();
    this.app.saveSession();
  }

  // ---- moving tabs between windows: the page itself moves, so nothing reloads ----

  giveTab(tab, target, index = target.tabs.length) {
    if (!this.tabs.includes(tab) || target === this || target.gone) return false;
    if (target.isPrivate !== this.isPrivate) { this.toast('Tabs can\'t move between normal and private windows.'); return false; }
    if (this.htmlFullscreen === tab) this.setHtmlFullscreen(null);
    if (tab.view) this.removeView(tab.view);
    this.takeOut(tab, true);
    target.receive(tab, index);
    if (!this.tabs.length) this.win.close();
    return true;
  }

  receive(tab, index) {
    Object.assign(tab, { win: this, workspace: this.workspace, group: '' });
    if (tab.view) this.addView(tab.view);
    this.tabs.push(tab);
    this.moveTab(tab, index);
    this.activate(tab);
  }

  tearOff(tab, point = null) {
    if (this.tabs.length < 2) return null;
    const { width, height, x, y } = this.win.getNormalBounds();
    return this.app.createWindow({ isPrivate: this.isPrivate, bring: tab, state: { bounds: { x: Math.round(point ? point.x - 120 : x + 40), y: Math.round(point ? point.y - 18 : y + 40), width, height } } });
  }

  /** A tab was let go outside the tab bar: over another window it moves there, otherwise it gets its own. */
  dropTab(tab, point) {
    const inside = (w) => { const b = w.win.getBounds(); return point.x >= b.x && point.x < b.x + b.width && point.y >= b.y && point.y < b.y + b.height; };
    const over = this.app.windows.filter((w) => w !== this && !w.gone && !w.win.isMinimized() && inside(w));
    // This window was just clicked, so it is in front wherever it overlaps another one.
    const target = !inside(this) && (over.find((w) => w === this.app.previousFocus) || over[0]);
    if (target) { if (this.giveTab(tab, target)) target.win.focus(); } else this.tearOff(tab, point);
  }

  reopen(at = this.closed.length - 1) {
    const [last] = this.closed.splice(at, 1);
    if (!last) return;
    const { index, url, time, ...rest } = last;
    if (!this.workspaces.some((w) => w.id === rest.workspace)) rest.workspace = this.workspace;
    if (!this.groups.some((g) => g.id === rest.group)) rest.group = '';
    const tab = this.createTab(url, rest);
    if (rest.group) this.gatherGroup(rest.group); else this.moveTab(tab, index);
  }

  /** `index` counts within the whole window; pinned tabs always stay first. */
  moveTab(tab, index) {
    const from = this.tabs.indexOf(tab);
    if (from < 0) return;
    this.tabs.splice(from, 1);
    const pins = this.tabs.filter((t) => t.pinned).length;
    const at = tab.pinned ? Math.min(index, pins) : Math.max(index, pins);
    this.tabs.splice(Math.max(0, Math.min(at, this.tabs.length)), 0, tab);
    this.settleGroup(tab);
    this.changed();
    this.app.saveSession();
  }

  // ---- tab groups: members always sit next to each other ----

  members(id) { return this.tabs.filter((t) => t.group === id); }

  addGroup(name, color) {
    const group = { id: newId(), name: String(name || '').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(color) ? color : GROUP_COLORS[this.groups.length % GROUP_COLORS.length], collapsed: false };
    this.groups.push(group);
    return group;
  }

  groupTabs(tabs, id) {
    const list = tabs.filter((t) => this.tabs.includes(t) && t.workspace === tabs[0].workspace);
    if (!list.length) return null;
    const group = this.groups.find((g) => g.id === id) || this.addGroup();
    for (const t of list) { t.pinned = false; t.group = group.id; }
    this.gatherGroup(group.id);
    return group;
  }

  /** Pull all members together behind the first one, after the pinned tabs. */
  gatherGroup(id) {
    const inside = this.members(id);
    if (inside.length) {
      const rest = this.tabs.filter((t) => t.group !== id);
      const before = this.tabs.slice(0, this.tabs.indexOf(inside[0])).filter((t) => t.group !== id);
      // Never land in the middle of another group.
      let at = Math.max(before.length, rest.filter((t) => t.pinned).length);
      while (at > 0 && at < rest.length && rest[at].group && rest[at].group === rest[at - 1].group) at++;
      this.tabs = [...rest.slice(0, at), ...inside, ...rest.slice(at)];
    }
    this.pruneGroups();
    this.changed();
    this.app.saveSession();
  }

  /** After a move: join the group the tab was dropped into, or leave the one it was dragged out of. */
  settleGroup(tab) {
    const peers = this.tabs.filter((t) => t.workspace === tab.workspace);
    const i = peers.indexOf(tab);
    const near = [peers[i - 1], peers[i + 1]].filter(Boolean).map((t) => t.group);
    if (tab.pinned) tab.group = '';
    else if (near.length === 2 && near[0] && near[0] === near[1]) tab.group = near[0];
    else if (tab.group && this.members(tab.group).length > 1 && !near.includes(tab.group)) tab.group = '';
    this.pruneGroups();
  }

  ungroup(tab) {
    const id = tab.group;
    if (!id) return;
    const last = this.members(id).at(-1);
    tab.group = '';
    if (last !== tab) { this.tabs.splice(this.tabs.indexOf(tab), 1); this.tabs.splice(this.tabs.indexOf(last) + 1, 0, tab); }
    this.pruneGroups();
    this.changed();
    this.app.saveSession();
  }

  pruneGroups() { this.groups = this.groups.filter((g) => this.tabs.some((t) => t.group === g.id)); }

  updateGroup(id, patch) {
    const g = this.groups.find((x) => x.id === id);
    if (!g) return;
    if (typeof patch.name === 'string') g.name = patch.name.slice(0, 40);
    if (/^#[0-9a-f]{6}$/i.test(patch.color || '')) g.color = patch.color;
    if (typeof patch.collapsed === 'boolean') {
      g.collapsed = patch.collapsed;
      if (g.collapsed && this.activeTab?.group === id) {
        const next = this.visibleTabs().find((t) => t.group !== id && !this.groups.find((x) => x.id === t.group)?.collapsed);
        if (next) this.activate(next); else g.collapsed = false;
      }
    }
    this.changed();
    this.app.saveSession();
  }

  groupAction(id, action) {
    const inside = this.members(id);
    if (action === 'ungroup') { for (const t of inside) t.group = ''; this.pruneGroups(); this.changed(); this.app.saveSession(); }
    if (action === 'close') for (const t of inside) this.closeTab(t);
    if (action === 'sleep') this.toast(`Put ${inside.filter((t) => t.sleep()).length} tabs to sleep`);
    if (action === 'newTab') { this.createTab('', { opener: inside.at(-1), group: id }); this.gatherGroup(id); }
  }

  /** Group the tabs and open the small editor so they can be named right away. */
  groupAndName(tabs) { const g = this.groupTabs(tabs); if (g) this.send('focus-ui', `group:${g.id}`); }

  groupBySite() {
    const sites = new Map();
    for (const t of this.visibleTabs()) if (!t.pinned && !t.group && isWeb(t.url)) sites.set(hostOf(t.url), [...(sites.get(hostOf(t.url)) || []), t]);
    let made = 0;
    for (const [host, list] of sites) {
      if (list.length < 2) continue;
      const name = host.split('.').slice(-2)[0];
      this.groupTabs(list, this.addGroup(name.charAt(0).toUpperCase() + name.slice(1)).id);
      made++;
    }
    this.toast(made ? `Made ${made} group${made === 1 ? '' : 's'}` : 'No site has two loose tabs open');
  }

  /** Tabs that play sound, plus ones paused or muted from the media menu. */
  mediaTabs() { return this.tabs.filter((t) => t.view && (t.audible || t.mediaPaused)); }

  async toggleMedia(tab) {
    const state = await tab?.wc?.executeJavaScriptInIsolatedWorld(1901, [{ code: `(${MEDIA})()` }], true);
    if (!tab) return;
    tab.mediaPaused = state === 'paused';
    if (!state) this.toast('No video or music found on this page.');
    this.changed();
  }

  /** Let the user click a part of the page; it stays hidden on that site from then on. */
  async hidePart(tab) {
    const host = hostOf(tab.url);
    tab.wc.focus();
    const selector = await tab.wc.executeJavaScriptInIsolatedWorld(1901, [{ code: `(${PICK})()` }], true).catch(() => null);
    if (typeof selector !== 'string' || !selector || /[{}]/.test(selector)) return;
    // Private windows leave nothing behind, so there it only lasts until the page is reloaded.
    if (this.isPrivate) { tab.wc?.insertCSS(`${selector}{display:none!important}`); return; }
    const { hidden } = this.app.settings.pages;
    this.app.setSetting('pages.hidden', { ...hidden, [host]: [...new Set([...(hidden[host] || []), selector])] });
    this.toast('Hidden on this site. The site menu can bring it back.');
  }

  setPinned(tab, on) { tab.pinned = on; this.moveTab(tab, on ? 1e6 : this.tabs.filter((t) => t.pinned).length); }

  openInternal(name, hash = '') {
    const existing = this.tabs.find((t) => isInternal(t.url) && parseUrl(t.url)?.hostname === name);
    if (!existing) return this.createTab(`quantum://${name}/${hash}`);
    if (hash) existing.load(`quantum://${name}/${hash}`);
    this.activate(existing);
  }

  // ---- split view ----

  splitWith(tab) {
    const current = this.activeTab;
    if (!tab || !current || tab === current) return;
    tab.workspace = current.workspace;
    this.split = { a: current.id, b: tab.id, ratio: 0.5 };
    this.activate(tab);
  }

  closeSplit() { this.split = null; this.place(); this.changed(); }

  toggleSplit() {
    if (this.splitShown()) return this.closeSplit();
    const others = this.visibleTabs().filter((t) => t.id !== this.active).sort((a, b) => b.lastActive - a.lastActive);
    this.splitWith(others[0] || this.createTab('', { background: true }));
  }

  // ---- workspaces ----

  switchWorkspace(id) {
    if (!this.workspaces.some((w) => w.id === id) || id === this.workspace) return;
    this.workspace = id;
    const list = this.visibleTabs();
    const next = list.find((t) => t.id === this.lastInWorkspace[id]) || list[0];
    if (next) this.activate(next); else this.createTab();
    this.app.saveSession();
  }

  cycleWorkspace(step) {
    const i = this.workspaces.findIndex((w) => w.id === this.workspace);
    this.switchWorkspace(this.workspaces[(i + step + this.workspaces.length) % this.workspaces.length].id);
  }

  newWorkspace(name, icon, color) {
    const id = newId();
    this.workspaces.push({ id, name: name || `Workspace ${this.workspaces.length + 1}`, icon: icon || ['◆', '▲', '■', '★', '✚', '⬟'][this.workspaces.length % 6], color: color || '' });
    this.switchWorkspace(id);
  }

  updateWorkspace(id, patch) {
    const w = this.workspaces.find((x) => x.id === id);
    if (!w) return;
    for (const k of ['name', 'icon', 'color']) if (typeof patch[k] === 'string') w[k] = patch[k].slice(0, 40);
    this.changed();
    this.app.saveSession();
  }

  removeWorkspace(id) {
    if (this.workspaces.length < 2) return this.toast('You need at least one workspace.');
    const target = this.workspaces.find((w) => w.id !== id);
    for (const t of this.tabs) if (t.workspace === id) t.workspace = target.id;
    this.workspaces = this.workspaces.filter((w) => w.id !== id);
    if (this.workspace === id) { this.workspace = target.id; if (!this.activeTab) this.createTab(); }
    this.toast(`Its tabs moved to ${target.name}`);
    this.changed();
    this.app.saveSession();
  }

  moveToWorkspace(tab, id) {
    const wasActive = this.active === tab.id;
    if (this.split && [this.split.a, this.split.b].includes(tab.id)) this.split = null;
    const peers = this.visibleTabs().filter((t) => t !== tab);
    tab.workspace = id;
    tab.group = '';
    this.pruneGroups();
    if (wasActive) { this.active = null; if (peers[0]) this.activate(peers[0]); else this.createTab(); }
    this.place();
    this.changed();
    this.app.saveSession();
  }

  // ---- sidebar ----

  togglePanel() { this.openPanel(this.panel ? '' : this.lastPanel || 'bookmarks'); }

  openPanel(key) {
    if (key === this.panel) key = '';
    if (this.panelView) {
      const { panelView } = this;
      this.panelView = null;
      this.removeView(panelView);
      closeView(panelView);
    }
    this.panel = key || '';
    if (key) this.lastPanel = key;
    const view = key && !BUILTIN_PANELS.includes(key) ? this.makePanelView(key) : null;
    if (key && !BUILTIN_PANELS.includes(key) && !view) this.panel = '';
    if (view) {
      this.panelView = view;
      view.setVisible(false);
      view.webContents.on('before-input-event', (e, input) => this.handleKey(e, input, null));
      this.addView(view);
    }
    this.place();
    this.changed();
  }

  makePanelView(key) {
    const [kind, id, panelId] = key.split(':');
    if (kind === 'plugin') {
      const panel = this.app.plugins.contributions().panels.find((p) => p.key === key);
      if (!panel) return null;
      const view = this.app.plugins.createView(id);
      view.webContents.on('dom-ready', () => view.webContents.insertCSS(this.app.themeCss()));
      view.webContents.loadURL(`quantum-plugin://${id}/${panel.page.replace(/^\/+/, '')}`).catch(() => {});
      return view;
    }
    const url = kind === 'web' ? this.app.settings.sidebar.webPanels[Number(id)]?.url : kind === 'ext' ? this.app.extensionPopup(id) : '';
    if (!url || panelId) return null;
    const view = new WebContentsView({ webPreferences: { session: kind === 'ext' ? this.app.session : this.session, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    view.webContents.setWindowOpenHandler(({ url: u }) => { if (isWeb(u)) this.createTab(u); return { action: 'deny' }; });
    view.webContents.on('will-frame-navigate', (e) => { if (!isWeb(e.url) && !e.url.startsWith('chrome-extension://') && !/^(about|blob|data):/.test(e.url)) e.preventDefault(); });
    view.webContents.loadURL(url).catch(() => {});
    return view;
  }

  // ---- keyboard and commands ----

  handleKey(e, input, tab) {
    if (input.type !== 'keyDown' || (tab && this.capturingKeys === tab)) return;
    if (input.key === 'Escape' && tab && !input.shift) {
      if (tab.find) { this.stopFind(tab); return; }
      if (tab.loading) tab.wc?.stop();
      return;
    }
    const accel = accelOf(input);
    // Plain typing must always reach the page; only F-keys and modified keys can be shortcuts.
    if (!accel || (!input.control && !input.alt && !input.meta && accel.replace('Shift+', '').length === 1)) return;
    // AltGr shows up as Ctrl+Alt on Windows and is used to type characters on many layouts.
    if (input.control && input.alt && input.key.length === 1 && !/[a-z0-9]/i.test(input.key)) return;
    const id = keymap(this.app).get(accel);
    if (!id) return;
    e.preventDefault();
    if (input.isAutoRepeat && !/^(tab\.(next|previous)|page\.zoom)/.test(id)) return;
    this.run(id);
  }

  async run(id) {
    try {
      if (id.startsWith('plugin:')) {
        const [, plugin, command] = id.split(':');
        return this.app.plugins.send(plugin, 'command', { id: command });
      }
      if (id.startsWith('button:')) return await runButton(this, id.slice(7));
      await byId.get(id)?.run(this);
    } catch (err) {
      console.error(`Command ${id} failed:`, err);
      this.toast(`That didn't work: ${err.message}`);
    }
  }

  find(text, { forward = true, next = false } = {}) {
    const t = this.activeTab;
    if (!t?.wc) return;
    t.find = { text, index: 0, count: 0 };
    if (text) t.wc.findInPage(text, { forward, findNext: !next }); else t.wc.stopFindInPage('clearSelection');
    this.changed();
  }

  stopFind(tab = this.activeTab) {
    if (!tab?.find) return;
    tab.find = null;
    tab.wc?.stopFindInPage('keepSelection');
    tab.wc?.focus();
    this.changed();
  }

  sessionState() {
    return {
      bounds: this.win.getNormalBounds(), maximized: this.win.isMaximized(), workspaces: this.workspaces, workspace: this.workspace, groups: this.groups,
      active: this.tabs.indexOf(this.activeTab),
      tabs: this.tabs.map((t) => {
        const nav = t.history();
        return { url: t.url, title: t.title, favicon: t.favicon, pinned: t.pinned, workspace: t.workspace, group: t.group, nav: nav && !t.error ? { index: nav.index, entries: nav.entries.map(({ url, title }) => ({ url, title })) } : null };
      }),
    };
  }
}

module.exports = { QWindow };
