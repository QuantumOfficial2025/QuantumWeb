'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app: electron, session, ipcMain, nativeTheme, Menu, protocol, webContents, desktopCapturer } = require('electron');
const { JsonStore } = require('./store');
const { SETTINGS, THEMES, LOOKS } = require('./defaults');
const { merge, serveFile, parseUrl, isWeb, isInternal, hostOf, slug, readJson, safeJoin, mimeOf } = require('./util');
const { History, Bookmarks, Downloads, Permissions, Favicons, newId } = require('./data');
const { Blocker } = require('./blocker');
const { Mods } = require('./mods');
const { Plugins } = require('./plugins');
const { Passwords } = require('./passwords');
const { Library } = require('./library');
const { Profiles } = require('./profiles');
const { cleanButtons } = require('./buttons');
const { Updater } = require('./updater');
const { setTries } = require('./versions');
const { QWindow } = require('./window');
const makeApi = require('./api');

const PAGES = ['newtab', 'settings', 'history', 'bookmarks', 'downloads', 'library', 'passwords', 'welcome', 'studio', 'tasks', 'about'];
const PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

protocol.registerSchemesAsPrivileged([
  { scheme: 'quantum', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'quantum-plugin', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

class Browser {
  constructor() {
    this.electron = electron;
    this.rootDir = path.join(__dirname, '../..');
    this.dataDir = electron.getPath('userData');
    this.windows = [];
    this.contents = new Map();   // webContents id -> Tab
    this.uiWindows = new Map();  // webContents id -> QWindow
    this.httpAllowed = new Set();
    this.lastFocused = null;
    this.privateCount = 0;
    this.extensionErrors = {};
    this.settingsStore = this.store('settings.json', {});
    this.settings = merge(structuredClone(SETTINGS), this.migrate(this.settingsStore.data));
    this.sessionStore = this.store('session.json', { windows: [] });
    this.zoomStore = this.store('zoom.json', {});
    this.closedWindows = [];
    this.retryAfter = [3, 6, 12, 25, 60]; // seconds before each automatic retry
  }

  /** Bring settings saved by an older version up to date. */
  migrate(saved) {
    const items = saved.toolbar?.items;
    if (!Array.isArray(items) || saved.schema >= 2) return saved;
    // Version 2 added these two buttons; without this only new profiles would see them.
    const fresh = ['media', 'later'].filter((id) => !items.includes(id));
    const at = items.indexOf('omnibox') + 1 || items.length;
    return { ...saved, schema: 2, toolbar: { ...saved.toolbar, items: [...items.slice(0, at), ...fresh, ...items.slice(at)] } };
  }

  store(name, fallback) { return new JsonStore(path.join(this.dataDir, name), fallback); }

  start() {
    this.applyTheme();
    this.session = session.defaultSession;
    this.history = new History(this);
    this.bookmarks = new Bookmarks(this);
    this.favicons = new Favicons(this);
    this.permissions = new Permissions(this);
    this.downloads = new Downloads(this);
    this.blocker = new Blocker(this);
    this.mods = new Mods(this);
    this.plugins = new Plugins(this);
    this.passwords = new Passwords(this);
    this.library = new Library(this);
    this.profiles = new Profiles(this);
    this.updater = new Updater(this);
    this.api = makeApi(this);
    this.setupSession(this.session, false);
    this.applyNetwork();
    this.listen();

    const urls = this.argUrls(process.argv);
    const { mode, urls: startUrls } = this.settings.startup;
    const saved = mode === 'restore' || process.argv.includes('--restore-session') ? this.sessionStore.data.windows || [] : [];
    if (saved.length) for (const state of saved) this.createWindow({ state });
    else this.createWindow({ urls: mode === 'urls' && startUrls.length ? startUrls : [] });
    for (const u of urls) this.activeWindow().createTab(u);
    if (!this.settings.welcomed && !process.env.QW_TEST) this.welcome();

    this.plugins.startAll();
    this.loadExtensions();
    this.updater.start();
    this.sleepTimer = setInterval(() => this.sleepIdleTabs(), 60_000);
  }

  welcome() {
    this.setSetting('welcomed', true);
    const win = this.activeWindow();
    if (/^quantum:\/\/newtab\/?$/.test(win.activeTab?.url)) win.activeTab.load('quantum://welcome/'); else win.createTab('quantum://welcome/');
  }

  // ---- sessions ----

  setupSession(ses, isPrivate) {
    ses.protocol.handle('quantum', (req) => this.serveInternal(req));
    this.blocker.attach(ses);
    this.permissions.attach(ses, isPrivate);
    this.downloads.attach(ses, isPrivate);
    ses.setDisplayMediaRequestHandler(async (request, done) => {
      try {
        const wc = request.frame && webContents.fromFrame(request.frame);
        const win = wc && this.contents.get(wc.id)?.win;
        if (!win) return done(null);
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 240, height: 150 } });
        const id = await win.ask('screen', {
          origin: hostOf(request.securityOrigin), tabId: this.contents.get(wc.id).id,
          sources: sources.map((s) => ({ id: s.id, name: s.name, image: s.thumbnail.toDataURL() })),
        });
        const video = sources.find((s) => s.id === id);
        done(video ? { video, ...(request.audioRequested ? { audio: 'loopback' } : {}) } : null);
      } catch { done(null); }
    });
  }

  async serveInternal(req) {
    const u = parseUrl(req.url);
    const headers = { 'Content-Security-Policy': PAGE_CSP };
    const pages = path.join(__dirname, '../pages');
    if (!u) return new Response('Bad request', { status: 400 });
    if (u.hostname === 'ui' && u.pathname === '/wallpaper') return serveFile(path.join(this.dataDir, 'wallpaper'), path.basename(this.settings.appearance.wallpaper.replace(/^file:/, '')) || 'none', headers);
    if (u.pathname.startsWith('/assets/')) return serveFile(pages, u.pathname, headers);
    if (u.hostname === 'ui') return serveFile(path.join(__dirname, '../ui'), u.pathname, headers);
    if (!PAGES.includes(u.hostname)) return new Response('Not found', { status: 404 });
    return serveFile(pages, u.pathname === '/' ? `/${u.hostname}.html` : u.pathname, headers);
  }

  applyNetwork() {
    const { secureDns, dnsServer, proxy } = this.settings.privacy;
    try {
      electron.configureHostResolver({
        enableBuiltInResolver: true, secureDnsMode: secureDns,
        ...(secureDns !== 'off' && /^https:\/\//.test(dnsServer) ? { secureDnsServers: [dnsServer] } : {}),
      });
    } catch (err) { console.error('DNS settings were not applied:', err.message); }
    const ua = this.settings.pages.userAgent || this.defaultUserAgent();
    electron.userAgentFallback = ua;
    for (const ses of this.sessions()) {
      ses.setProxy(proxy ? { proxyRules: proxy, proxyBypassRules: '<local>' } : { mode: 'system' });
      ses.setUserAgent(ua);
    }
  }

  // Sites sniff for unknown tokens and break; identify as the Chromium version we really are.
  defaultUserAgent() {
    this.originalUserAgent ||= electron.userAgentFallback;
    return this.originalUserAgent.replace(/\s(?:quantumweb|Electron)\/\S+/gi, '');
  }

  sessions() { return [this.session, ...new Set(this.windows.filter((w) => w.isPrivate).map((w) => w.session))]; }

  // ---- windows ----

  /** `bring` is a live tab from another window that this one starts with. */
  createWindow({ urls = [], isPrivate = false, state = null, bring = null } = {}) {
    let ses = this.session;
    if (isPrivate) {
      ses = this.windows.find((w) => w.isPrivate)?.session;
      if (!ses) {
        ses = session.fromPartition(`private-${++this.privateCount}`); // no "persist:" prefix: memory only
        this.setupSession(ses, true);
        ses.setUserAgent(electron.userAgentFallback);
        if (this.settings.privacy.proxy) ses.setProxy({ proxyRules: this.settings.privacy.proxy, proxyBypassRules: '<local>' });
      }
    } else this.sessionFrozen = false;
    const win = new QWindow(this, { isPrivate, session: ses, state });
    this.windows.push(win);
    this.lastFocused = win;
    if (bring) bring.win.giveTab(bring, win);
    else if (state?.tabs?.length) {
      const ids = new Set(win.workspaces.map((w) => w.id));
      const tabs = state.tabs.map((t) => win.createTab(t.url, { ...t, workspace: ids.has(t.workspace) ? t.workspace : win.workspace, group: win.groups.some((g) => g.id === t.group) ? t.group : '', background: true, wake: false }));
      win.pruneGroups();
      win.activate(tabs[state.active] || tabs[0]);
    } else if (urls.length) urls.forEach((u, i) => win.createTab(u, { background: i > 0 }));
    else win.createTab(this.settings.startup.mode === 'restore' ? '' : this.settings.startup.homepage);
    return win;
  }

  activeWindow() { return this.windows.includes(this.lastFocused) ? this.lastFocused : this.windows[0] || null; }
  tabByContentsId(id) { return this.contents.get(id); }
  contentsById(id) { const wc = webContents.fromId(id); return wc && !wc.isDestroyed() ? wc : null; }

  windowClosing(win) {
    if (win.isPrivate || this.sessionFrozen) return;
    if (this.windows.filter((w) => !w.isPrivate && w !== win).length) {
      if (win.tabs.some((t) => isWeb(t.url))) this.closedWindows = [...this.closedWindows, { time: Date.now(), state: win.sessionState() }].slice(-8);
      return;
    }
    this.saveSessionNow(); // the last window: remember it as it is right now
    this.sessionFrozen = true;
  }

  windowClosed(win) {
    this.windows = this.windows.filter((w) => w !== win);
    this.uiWindows.forEach((w, id) => { if (w === win) this.uiWindows.delete(id); });
    if (win.isPrivate && !this.windows.some((w) => w.session === win.session)) {
      win.session.clearStorageData().catch(() => {});
      this.downloads.store.data = this.downloads.store.data.filter((d) => !d.private);
      this.downloads.store.save();
    }
    this.saveSession();
  }

  saveSession() {
    if (this.sessionFrozen || this.sessionTimer) return;
    this.sessionTimer = setTimeout(() => { this.sessionTimer = null; this.saveSessionNow(); }, 1500);
  }

  saveSessionNow() {
    if (this.sessionFrozen) return;
    const windows = this.windows.filter((w) => !w.isPrivate && !w.gone);
    if (!windows.length) return;
    this.sessionStore.data = { windows: windows.map((w) => w.sessionState()) };
    this.sessionStore.flush();
  }

  sleepIdleTabs() {
    const minutes = this.settings.tabs.sleepAfter;
    if (!minutes) return;
    for (const w of this.windows) for (const t of w.tabs) if (t.view && !t.pinned && !isInternal(t.url) && Date.now() - t.lastActive > minutes * 60_000) t.sleep();
  }

  argUrls(argv) {
    return argv.slice(1).flatMap((a) => {
      if (isWeb(a)) return [a];
      if (!a.startsWith('-') && /\.(html?|pdf|svg)$/i.test(a) && fs.existsSync(a)) return [pathToFileURL(path.resolve(a)).href];
      return [];
    });
  }

  // ---- settings and themes ----

  setSetting(key, value) {
    const parts = String(key).split('.');
    if (!(parts[0] in SETTINGS) || parts.some((p) => ['__proto__', 'constructor', 'prototype'].includes(p))) throw new Error(`Unknown setting "${key}"`);
    let node = this.settings;
    for (const p of parts.slice(0, -1)) node = node[p] ??= {};
    node[parts.at(-1)] = value;
    this.settingsChanged(key);
  }

  updateSettings(patch) { this.settings = merge(this.settings, patch); this.settingsChanged(Object.keys(patch)[0]); }

  importSettings(data) {
    this.settings = merge({ ...structuredClone(SETTINGS), plugins: this.settings.plugins, extensions: this.settings.extensions }, data);
    this.settings.buttons = cleanButtons(this.settings.buttons);
    this.settings.appearance.customThemes = [].concat(this.settings.appearance.customThemes || []).map((t) => this.cleanTheme(t));
    this.settingsChanged();
  }

  settingsChanged(key = '') {
    this.settingsStore.data = this.settings;
    this.settingsStore.save();
    if (!key || key.startsWith('appearance')) this.applyTheme();
    if (!key || key.startsWith('privacy')) { this.applyNetwork(); this.blocker.rebuild(); }
    if (key.startsWith('pages.userAgent')) this.applyNetwork();
    if (!key || /^(pages|privacy|mods|appearance)/.test(key)) this.refreshPages();
    if (!key || key.startsWith('gestures')) for (const t of this.contents.values()) t.wc?.send('page-gestures', this.settings.gestures.enabled);
    for (const w of this.windows) { w.send('init', this.initData(w)); w.refreshUiMods(); w.changed(); }
    this.toInternalPages('init', (w) => this.initData(w));
  }

  rememberLook() { const { appearance, tabs, toolbar, mods, sounds } = this.settings; this.beforeLook = structuredClone({ appearance, tabs, toolbar, mods, sounds }); }

  /** Switch the whole look at once. Themes, custom CSS, wallpaper and toolbar buttons are kept. */
  applyLook(id) {
    const look = LOOKS.find((l) => l.id === id);
    if (!look) throw new Error('No such look');
    const s = this.settings;
    const d = structuredClone(SETTINGS);
    const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
    this.rememberLook();
    this.settings = {
      ...s,
      appearance: { ...d.appearance, ...pick(s.appearance, ['customThemes', 'customCss', 'wallpaper', 'wallpaperTint', 'lightTheme', 'darkTheme']), ...look.appearance },
      tabs: { ...s.tabs, ...pick(d.tabs, ['position', 'style']), ...look.tabs },
      toolbar: { ...s.toolbar, ...pick(d.toolbar, ['position', 'omniboxAlign', 'bookmarksBar']), ...look.toolbar },
      mods: { ...s.mods, enabled: [...s.mods.enabled.filter((m) => this.mods.mods.get(m)?.type !== 'ui'), ...(look.mods || [])] },
      sounds: { ...s.sounds, enabled: false, ...look.sounds },
    };
    this.settingsChanged();
    return look.name;
  }

  undoLook() {
    if (!this.beforeLook) return false;
    this.settings = { ...this.settings, ...this.beforeLook };
    this.beforeLook = null;
    this.settingsChanged();
    return true;
  }

  themes() { return [...THEMES, ...this.settings.appearance.customThemes]; }

  theme() {
    const a = this.settings.appearance;
    const id = a.followSystem ? (nativeTheme.shouldUseDarkColors ? a.darkTheme : a.lightTheme) : a.theme;
    const base = this.themes().find((t) => t.id === id) || THEMES[0];
    const overrides = Object.fromEntries(Object.entries(a.overrides || {}).filter(([k, v]) => k in base.colors && /^#[0-9a-f]{6}$/i.test(v)));
    return { ...base, colors: { ...base.colors, ...overrides } };
  }

  cleanTheme(t) {
    const base = t?.dark === false ? THEMES[1] : THEMES[0];
    const colors = Object.fromEntries(Object.keys(base.colors).map((k) => [k, /^#[0-9a-f]{6}$/i.test(t?.colors?.[k]) ? t.colors[k] : base.colors[k]]));
    const name = String(t?.name || 'My theme').slice(0, 60);
    return { id: /^custom-[a-z0-9-]+$/.test(t?.id || '') ? t.id : `custom-${slug(name)}-${newId().slice(0, 4)}`, name, dark: t?.dark !== false, colors };
  }

  applyTheme() {
    nativeTheme.themeSource = this.settings.appearance.followSystem ? 'system' : this.theme().dark ? 'dark' : 'light';
    for (const w of this.windows) if (!w.gone) w.win.setBackgroundColor(this.theme().colors.bg);
  }

  /** Black or white, whichever reads better on the accent color. */
  onAccent() {
    const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
    return lum(this.theme().colors.accent) > 0.3 ? '#101014' : '#ffffff';
  }

  themeCss() {
    const { colors, dark } = this.theme();
    const a = this.settings.appearance;
    const onAccent = this.onAccent();
    const font = String(a.font || '').replace(/[;{}<>]/g, '');
    return `:root{color-scheme:${dark ? 'dark' : 'light'};${Object.entries(colors).map(([k, v]) => `--${k}:${v};`).join('')}--on-accent:${onAccent};`
      + `--radius:${Number(a.radius) || 0}px;--font-size:${Number(a.fontSize) || 13}px;--font:${font ? `${/^[\w\s-]+$/.test(font) ? `"${font}"` : font}, ` : ''}"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;}`;
  }

  initData(win) {
    return {
      settings: this.settings, themeCss: this.themeCss(), theme: this.theme(), themes: this.themes(), isPrivate: win.isPrivate, looks: LOOKS, canUndoLook: !!this.beforeLook,
      uiCss: `${this.mods.uiCss()}\n${this.settings.appearance.customCss}`,
    };
  }

  // ---- pages ----

  pageCss(url) {
    if (!isWeb(url)) return '';
    const { forceDark, forceDarkExcept, hidden } = this.settings.pages;
    const dark = forceDark !== forceDarkExcept.includes(hostOf(url));
    return [
      this.blocker.cssFor(url),
      (hidden[hostOf(url)] || []).map((s) => `${s}{display:none!important}`).join('\n'),
      dark ? 'html{background:#fff!important;filter:invert(.92) hue-rotate(180deg)!important;min-height:100%}img,video,picture,canvas,iframe,embed,object,svg image,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)!important}picture img{filter:none!important}' : '',
      this.mods.forPage(url).css,
    ].filter(Boolean).join('\n');
  }

  refreshPages() { for (const t of this.contents.values()) t.refreshCss(); }

  toInternalPages(channel, data) {
    for (const t of this.contents.values()) if (t.wc && isInternal(t.wc.getURL())) t.wc.send(channel, typeof data === 'function' ? data(t.win) : data);
  }

  /** Tell every window and internal page that something changed. */
  broadcast(kind) {
    for (const w of this.windows) { w.changed(); if (kind) w.send('changed', kind); }
    if (kind) this.toInternalPages('changed', kind);
  }

  pluginStopped(id) {
    for (const w of this.windows) if (w.panel.startsWith(`plugin:${id}:`)) w.openPanel('');
    this.broadcast('widgets');
  }

  // ---- Chrome extensions ----

  async loadExtensions() {
    for (const folder of this.settings.extensions) {
      try { await this.session.extensions.loadExtension(folder, { allowFileAccess: false }); delete this.extensionErrors[folder]; } catch (err) { this.extensionErrors[folder] = err.message; }
    }
    this.broadcast('plugins');
  }

  async addExtension(folder) {
    if (!fs.existsSync(path.join(folder, 'manifest.json'))) throw new Error('That folder has no manifest.json.');
    const ext = await this.session.extensions.loadExtension(folder, { allowFileAccess: false });
    this.setSetting('extensions', [...new Set([...this.settings.extensions, folder])]);
    return ext.name;
  }

  removeExtension(folder) {
    const ext = this.session.extensions.getAllExtensions().find((e) => path.resolve(e.path) === path.resolve(folder));
    if (ext) this.session.extensions.removeExtension(ext.id);
    this.setSetting('extensions', this.settings.extensions.filter((f) => f !== folder));
  }

  listExtensions() {
    const live = this.session.extensions.getAllExtensions();
    return this.settings.extensions.map((folder) => {
      const ext = live.find((e) => path.resolve(e.path) === path.resolve(folder));
      let manifest = ext?.manifest;
      try { manifest ||= readJson(path.join(folder, 'manifest.json')); } catch { manifest = {}; }
      const iconRel = Object.entries(manifest.icons || {}).sort((a, b) => b[0] - a[0])[0]?.[1];
      let icon = '';
      const iconFile = iconRel && safeJoin(folder, iconRel);
      try { if (iconFile) icon = `data:${mimeOf(iconFile)};base64,${fs.readFileSync(iconFile).toString('base64')}`; } catch { /* no icon */ }
      return {
        id: ext?.id || '', folder, icon, name: ext?.name || manifest.name || path.basename(folder), version: manifest.version || '', description: manifest.description || '',
        permissions: [...(manifest.permissions || []), ...(manifest.host_permissions || [])].map(String), popup: !!(ext && this.extensionPopup(ext.id)), error: this.extensionErrors[folder] || '',
      };
    });
  }

  extensionPopup(id) {
    const ext = this.session.extensions.getExtension(id);
    const page = ext && (ext.manifest.action || ext.manifest.browser_action)?.default_popup;
    return page ? `chrome-extension://${id}/${String(page).replace(/^\/+/, '')}` : '';
  }

  // ---- IPC ----

  listen() {
    ipcMain.handle('api', async (e, method, args) => {
      const win = this.uiWindows.get(e.sender.id);
      const tab = this.contents.get(e.sender.id);
      const frame = e.senderFrame;
      const trusted = frame && !frame.parent && (win ? frame.url.startsWith('quantum://ui/') : tab && isInternal(frame.url));
      if (!trusted) return { error: 'Not allowed' };
      const fn = (win && Object.hasOwn(this.api.uiOnly, method) && this.api.uiOnly[method]) || (Object.hasOwn(this.api.shared, method) && this.api.shared[method]);
      if (!fn) return { error: `Unknown call "${method}"` };
      try { return { value: await fn({ win: win || tab.win, tab }, ...(Array.isArray(args) ? args : [])) }; } catch (err) { return { error: err.message }; }
    });

    // Synchronous on purpose: styles and early scripts must be ready before the page draws.
    ipcMain.on('page-init', (e, url) => {
      // The reply is sent the first time returnValue is set, so it must be set exactly once.
      let reply = null;
      try {
        if (this.contents.has(e.sender.id)) reply = { css: this.pageCss(url), scripts: isWeb(url) ? this.mods.forPage(url).scripts : [], gestures: this.settings.gestures.enabled };
      } catch (err) { console.error('Mods were not applied:', err); }
      e.returnValue = reply;
    });

    ipcMain.on('page-restored', (e) => this.contents.get(e.sender.id)?.pageRestored());
    ipcMain.on('gesture', (e, path_) => {
      const tab = this.contents.get(e.sender.id);
      const { enabled, map } = this.settings.gestures;
      if (!tab || !enabled || !/^[UDLR]{1,6}$/.test(path_)) return;
      if (Object.hasOwn(map, path_) && map[path_]) tab.win.run(map[path_]); else tab.win.toast('Nothing is set for that gesture.');
    });
    ipcMain.on('login-submitted', (e, login) => {
      // The address comes from the frame itself, never from what the page says it is.
      const tab = this.contents.get(e.sender.id);
      const url = e.senderFrame && !e.senderFrame.parent && e.senderFrame.url;
      if (tab && url && login) this.passwords.offer(tab, url, login).catch((err) => console.error('Password was not saved:', err.message));
    });

    electron.on('login', async (e, wc, _request, auth, done) => {
      const tab = wc && this.contents.get(wc.id);
      if (!tab) return;
      e.preventDefault();
      const answer = await tab.win.ask('login', { tabId: tab.id, host: `${auth.host}${auth.port ? `:${auth.port}` : ''}`, realm: auth.realm, proxy: auth.isProxy });
      if (answer) done(answer.user, answer.password); else done();
    });
    let systemDark = nativeTheme.shouldUseDarkColors;
    nativeTheme.on('updated', () => {
      if (!this.settings.appearance.followSystem || systemDark === nativeTheme.shouldUseDarkColors) return;
      systemDark = nativeTheme.shouldUseDarkColors;
      this.settingsChanged('appearance');
    });

    electron.on('second-instance', (_e, argv) => {
      const urls = this.argUrls(argv);
      const win = this.activeWindow() || this.createWindow();
      for (const u of urls) win.createTab(u);
      if (!urls.length) this.createWindow(); else { if (win.win.isMinimized()) win.win.restore(); win.win.focus(); }
    });
    electron.on('window-all-closed', () => electron.quit());
    electron.on('before-quit', async (e) => {
      this.saveSessionNow();
      this.sessionFrozen = true;
      if (this.settings.privacy.clearOnExit && !this.cleared) {
        e.preventDefault();
        this.cleared = true;
        this.history.clear();
        await Promise.allSettled([this.session.clearStorageData(), this.session.clearCache()]);
        electron.quit();
      }
    });
    electron.on('will-quit', () => JsonStore.flushAll());
  }
}

// Without this, Electron answers any stray error with a blocking dialog. Log it and keep browsing.
process.on('uncaughtException', (err) => console.error('Unexpected error:', err));
process.on('unhandledRejection', (err) => console.error('Unexpected error:', err));

// Profiles keep everything (cookies, history, settings, plugins) fully separate.
const profile = arg('profile');
if (process.env.QW_PROFILE) electron.setPath('userData', path.resolve(process.env.QW_PROFILE));
else if (profile) electron.setPath('userData', path.join(electron.getPath('appData'), 'QuantumWeb Profiles', slug(profile) || 'default'));
electron.setName('QuantumWeb');
electron.setAppUserModelId('app.quantumweb.browser');
Menu.setApplicationMenu(null);
electron.enableSandbox();

if (!electron.requestSingleInstanceLock()) { setTries(path.join(__dirname, '../..'), 0); electron.quit(); }
else {
  electron.whenReady().then(() => {
    const browser = new Browser();
    browser.start();
    if (process.env.QW_TEST) require(path.resolve(process.env.QW_TEST))(browser);
  }).catch((err) => { console.error('QuantumWeb could not start:', err); electron.exit(1); });
}
