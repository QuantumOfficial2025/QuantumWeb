'use strict';
const path = require('path');
const { WebContentsView, dialog, net } = require('electron');
const { isWeb, isInternal, parseUrl, hostOf } = require('./util');
const { showPageMenu } = require('./menus');
const { errorScript, messageFor, PASSING } = require('./error-page');

let nextId = 1;

const INTERNAL_TITLES = {
  newtab: 'New tab', settings: 'Settings', history: 'History', bookmarks: 'Bookmarks', downloads: 'Downloads', library: 'Library', passwords: 'Passwords', welcome: 'Welcome', studio: 'Studio', tasks: 'Task manager', about: 'About QuantumWeb',
};

/** One tab. `view` is null while the tab is asleep; `nav` keeps its history for waking up. */
class Tab {
  constructor(win, { url = 'quantum://newtab/', title = '', favicon = '', pinned = false, workspace, group = '', nav = null } = {}) {
    this.id = nextId++;
    this.win = win;
    this.app = win.app;
    this.view = null;
    this.url = url;
    this.title = title || this.fallbackTitle(url);
    this.favicon = favicon;
    this.pinned = pinned;
    this.workspace = workspace || win.workspace;
    this.nav = nav;
    this.group = pinned ? '' : group;
    this.thumb = '';
    this.mediaPaused = false;
    this.loading = false;
    this.audible = false;
    this.muted = false;
    this.blocked = 0;
    this.error = null;
    this.reader = false;
    this.lastActive = Date.now();
    this.find = null;
    this.tries = 0;        // automatic retries of a page that did not load
    this.method = 'GET';
  }

  // Electron clears view.webContents once the page is destroyed, so it can be missing as well as destroyed.
  get wc() { const wc = this.view?.webContents; return wc && !wc.isDestroyed() ? wc : null; }

  fallbackTitle(url) {
    if (isInternal(url)) return INTERNAL_TITLES[parseUrl(url)?.hostname] || 'QuantumWeb';
    return hostOf(url) || url;
  }

  webPreferences() {
    const p = this.app.settings.pages;
    return {
      session: this.win.session, preload: path.join(__dirname, '../preload/page.js'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, plugins: true,
      spellcheck: p.spellcheck, zoomFactor: p.zoom / 100, defaultFontSize: p.fontSize, minimumFontSize: p.minFontSize,
      autoplayPolicy: p.autoplay ? 'no-user-gesture-required' : 'document-user-activation-required',
      ...(p.defaultFont ? { defaultFontFamily: { standard: p.defaultFont, sansSerif: p.defaultFont } } : {}),
    };
  }

  /** Create the live page. `adopt` takes over a webContents Chromium made for window.open(). */
  wake(adopt) {
    if (this.view) return;
    const webPreferences = this.webPreferences();
    this.view = adopt ? new WebContentsView({ webPreferences, webContents: adopt }) : new WebContentsView({ webPreferences });
    this.view.setBackgroundColor(isInternal(this.url) ? this.app.theme().colors.bg : '#ffffff');
    this.view.setVisible(false);
    this.win.addView(this.view);
    this.app.contents.set(this.view.webContents.id, this);
    this.listen(this.view.webContents);
    if (this.muted) this.wc.setAudioMuted(true);
    if (adopt) return;
    if (this.nav?.entries?.length) {
      this.wc.navigationHistory.restore({ entries: this.nav.entries, index: this.nav.index }).catch(() => {});
      this.nav = null;
    } else this.load(this.url);
  }

  history() {
    if (!this.wc) return this.nav;
    const h = this.wc.navigationHistory;
    const entries = h.getAllEntries();
    return entries.length ? { entries, index: h.getActiveIndex() } : null;
  }

  sleep() {
    if (!this.wc || this.win.isShown(this) || this.audible) return false;
    this.nav = this.history();
    const { view } = this;
    clearTimeout(this.retryTimer);
    this.view = null;
    this.loading = false;
    this.win.removeView(view);
    view.webContents.close();
    this.win.changed();
    return true;
  }

  load(url, again = false) {
    clearTimeout(this.retryTimer);
    if (!again) this.tries = 0;
    this.error = null;
    this.reader = false;
    if (!this.view) { this.url = url; this.nav = null; return this.wake(); }
    this.url = url;
    this.win.changed();
    this.wc.loadURL(url).catch(() => { /* reported through did-fail-load */ });
  }

  reload(hard = false) {
    if (!this.view) return this.wake();
    this.reader = false;
    if (this.error) return this.load(this.error.url);
    if (hard) this.wc.reloadIgnoringCache(); else this.wc.reload();
  }

  go(delta) {
    const h = this.wc?.navigationHistory;
    if (h?.canGoToOffset(delta)) h.goToOffset(delta);
  }

  setMuted(on) {
    this.muted = on;
    this.wc?.setAudioMuted(on);
    this.win.changed();
  }

  zoom(step) {
    if (!this.wc) return;
    const levels = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
    const now = this.wc.getZoomFactor();
    const base = this.app.settings.pages.zoom / 100;
    const next = step === 0 ? base : step > 0 ? levels.find((l) => l > now + 0.01) : [...levels].reverse().find((l) => l < now - 0.01);
    if (next) {
      this.wc.setZoomFactor(next);
      const { zooms } = this;
      const host = hostOf(this.url);
      if (Math.abs(next - base) < 0.005) delete zooms[host]; else if (host) zooms[host] = next;
      if (!this.win.isPrivate) this.app.zoomStore.save();
    }
    this.win.toast(`Zoom ${Math.round((next || now) * 100)}%`);
    this.win.changed();
  }

  /** Zoom levels the user picked, by site. Private windows forget theirs. */
  get zooms() { return this.win.isPrivate ? this.win.zooms : this.app.zoomStore.data; }

  applyZoom() {
    const want = this.zooms[hostOf(this.url)] || this.app.settings.pages.zoom / 100;
    if (Math.abs(this.wc.getZoomFactor() - want) > 0.005) this.wc.setZoomFactor(want);
  }

  /** Small picture of the page for the hover card. Falls back to the last one we took. */
  async preview() {
    if (this.wc && !this.error) {
      const image = await Promise.race([this.wc.capturePage(undefined, { stayHidden: true }).catch(() => null), new Promise((r) => { setTimeout(r, 500, null); })]);
      if (image && !image.isEmpty()) this.thumb = `data:image/jpeg;base64,${image.resize({ width: 280, quality: 'good' }).toJPEG(72).toString('base64')}`;
    }
    return this.thumb;
  }

  /** A page kept in memory for "back" missed every change made while it was away. */
  pageRestored() { this.refreshCss(); this.wc?.send('page-gestures', this.app.settings.gestures.enabled); }

  refreshCss() { if (this.wc && isWeb(this.url)) this.wc.send('page-css', this.app.pageCss(this.url)); }

  /** The title Chromium holds for this page, or '' when it only has the address. */
  knownTitle(url) {
    const title = this.wc?.getTitle() || '';
    return title && !url.includes(title) ? title : '';
  }

  listen(wc) {
    const { app, win } = this;
    const wcId = wc.id;
    const { view } = this;
    const changed = () => this.win.changed();

    wc.on('did-start-loading', () => { this.loading = true; changed(); });
    wc.on('did-stop-loading', () => {
      this.loading = false;
      // Reloading a page whose title stayed the same sends no title event.
      if (!this.error && this.title === this.fallbackTitle(this.url)) this.title = this.knownTitle(this.url) || this.title;
      changed();
    });
    wc.on('did-start-navigation', (e) => {
      if (e.isMainFrame && this.win.capturingKeys === this) this.win.capturingKeys = null;
      if (e.isMainFrame && !e.isSameDocument) { clearTimeout(this.retryTimer); this.blocked = 0; this.error = null; this.reader = false; this.mediaPaused = false; changed(); }
    });
    wc.on('did-navigate', (_e, url) => {
      if (this.error) return;
      const oldHost = hostOf(this.url);
      this.url = url;
      this.tries = 0;
      this.applyZoom();
      if (hostOf(url) !== oldHost || isInternal(url)) this.favicon = win.isPrivate || isInternal(url) ? '' : app.favicons.get(url);
      const known = this.knownTitle(url);
      this.title = known || this.fallbackTitle(url);
      if (!win.isPrivate) app.history.add(url, known);
      this.emitUpdate();
      changed();
      app.saveSession();
    });
    wc.on('did-navigate-in-page', (_e, url, isMain) => {
      if (!isMain) return;
      this.url = url;
      if (!win.isPrivate) app.history.add(url, this.title);
      this.emitUpdate();
      changed();
      app.saveSession();
    });
    wc.on('page-title-updated', (_e, title) => {
      if (this.error) return;
      this.title = title || this.fallbackTitle(this.url);
      if (!win.isPrivate) app.history.setTitle(this.url, title);
      this.emitUpdate();
      changed();
    });
    wc.on('page-favicon-updated', async (_e, icons) => {
      const pageUrl = this.url;
      if (!icons.length || isInternal(pageUrl)) return;
      const data = await app.favicons.load(win.session, icons[0], pageUrl, !win.isPrivate);
      if (data && hostOf(this.url) === hostOf(pageUrl)) { this.favicon = data; changed(); }
    });
    wc.on('audio-state-changed', (e) => { this.audible = e.audible; if (e.audible) this.mediaPaused = false; changed(); });
    wc.on('zoom-changed', (_e, dir) => this.zoom(dir === 'in' ? 1 : -1));
    wc.on('focus', () => this.win.pageFocused(this));

    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3: the user or page cancelled it
      this.showError({ code, description, url });
    });
    wc.on('render-process-gone', (_e, details) => {
      if (details.reason === 'clean-exit') return;
      this.error = { code: 0, description: details.reason, url: this.url, crashed: true };
      this.title = 'Page crashed';
      this.win.toast('This page crashed. Reload to try again.');
      changed();
    });
    wc.on('unresponsive', async () => {
      if (await this.win.ask('confirm', { title: 'This page is not responding', text: this.title, ok: 'Close page', cancel: 'Wait' })) this.win.closeTab(this, true);
    });

    wc.on('will-frame-navigate', (e) => {
      // Web pages may never open or embed the browser's own pages.
      const from = e.initiator?.url || wc.getURL();
      if ((isInternal(e.url) && !isInternal(from)) || /^file:/i.test(e.url) && !/^file:/i.test(from)) e.preventDefault();
    });
    wc.on('will-redirect', (e) => { if (!isWeb(e.url) && /^(quantum|file)/i.test(e.url)) e.preventDefault(); });
    wc.on('will-prevent-unload', (e) => {
      const choice = dialog.showMessageBoxSync(this.win.win, {
        type: 'question', buttons: ['Leave', 'Stay'], defaultId: 0, cancelId: 1, title: 'Leave this page?', message: 'Changes you made may not be saved.',
      });
      if (choice === 0) e.preventDefault(); else this.closing = false;
    });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (url && url !== 'about:blank' && !isWeb(url) && !url.startsWith('blob:')) return { action: 'deny' };
      return {
        action: 'allow', outlivesOpener: true,
        overrideBrowserWindowOptions: { webPreferences: this.webPreferences() },
        createWindow: (options) => this.win.adoptTab(options.webContents, url, { opener: this, background: disposition === 'background-tab' }).view.webContents,
      };
    });
    wc.on('context-menu', (_e, params) => showPageMenu(this, params));
    wc.on('before-input-event', (e, input) => this.win.handleKey(e, input, this));
    wc.on('found-in-page', (_e, r) => { if (this.find) { this.find = { ...this.find, index: r.activeMatchOrdinal, count: r.matches }; changed(); } });
    wc.on('enter-html-full-screen', () => this.win.setHtmlFullscreen(this));
    wc.on('leave-html-full-screen', () => this.win.setHtmlFullscreen(null));
    wc.once('destroyed', () => {
      app.contents.delete(wcId);
      if (this.view === view) this.win.tabGone(this);
    });
  }

  emitUpdate() {
    if (!this.win.isPrivate) this.app.plugins.emit('tab-updated', { id: this.id, url: this.url, title: this.title }, 'tabs');
  }

  showError(error) {
    this.error = error;
    this.url = error.url;
    this.title = this.fallbackTitle(error.url);
    this.view.setBackgroundColor(this.app.theme().colors.bg);
    this.win.changed();
    const wait = this.shouldRetry(error) ? this.app.retryAfter[this.tries++] : 0;
    const { colors, dark } = this.app.theme();
    const [title, hint] = messageFor(error.code);
    const { search } = this.app.settings;
    const engine = search.engines.find((e) => e.id === search.engine) || search.engines[0];
    const host = hostOf(error.url);
    this.wc.executeJavaScript(errorScript({
      colors: { ...colors, onAccent: this.app.onAccent() }, dark, title, hint, url: error.url.slice(0, 300), name: host || title, detail: `${error.description || 'ERR_FAILED'} (${error.code})`,
      wait, game: PASSING.has(error.code) || error.code === -105, search: error.code === -105 && host ? engine.url.replace('%s', encodeURIComponent(host)) : '',
    })).catch(() => {});
    clearTimeout(this.retryTimer);
    if (wait) this.retryTimer = setTimeout(() => this.retry(), wait * 1000);
  }

  /** Only for trouble that tends to pass, and never for a form that was being sent. */
  shouldRetry({ code, url }) {
    if (this.tries >= this.app.retryAfter.length || !isWeb(url) || this.method !== 'GET') return false;
    // A name that can't be found is usually a typo, unless the site has worked before.
    return PASSING.has(code) || (code === -105 && this.app.history.top(Infinity).some((s) => s.title === hostOf(url)));
  }

  async retry() {
    if (!this.error || !this.wc) return;
    const later = (ms, words) => {
      this.wc?.executeJavaScript(`window.qwStatus?.(0, ${JSON.stringify(words)});void 0`).catch(() => {});
      this.retryTimer = setTimeout(() => this.retry(), ms);
    };
    if (!net.isOnline()) return later(2000, 'Waiting for your internet connection to come back.');
    const playing = await this.wc.executeJavaScript('window.qwPlaying === true').catch(() => false);
    if (!this.error || !this.wc) return;
    if (playing) return later(2000, 'Trying again when your game is over.');
    this.load(this.error.url, true);
  }

  snapshot() {
    return { id: this.id, title: this.title, url: this.url, favicon: this.favicon, pinned: this.pinned, loading: this.loading, audible: this.audible, muted: this.muted, asleep: !this.view, workspace: this.workspace, group: this.group, mediaPaused: this.mediaPaused };
  }
}

module.exports = { Tab };
