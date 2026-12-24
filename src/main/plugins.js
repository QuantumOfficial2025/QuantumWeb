'use strict';
// Each plugin runs in its own sandboxed, hidden page with its own origin
// (quantum-plugin://<id>/). It has no Node access; everything goes through the
// checked API below, limited to the permissions in its manifest that the user approved.
const fs = require('fs');
const path = require('path');
const { WebContentsView, session, ipcMain, Notification, clipboard, shell } = require('electron');
const { readJson, validId, serveFile, matchesAny, isWeb, slug, parseUrl } = require('./util');

const PERMISSIONS = {
  tabs: 'See and control your open tabs, including their addresses and titles',
  pages: 'Read and change pages on the sites listed below',
  bookmarks: 'Read and add bookmarks',
  history: 'Read your browsing history',
  notifications: 'Show desktop notifications',
  clipboard: 'Write to your clipboard',
  theme: 'Change the browser theme',
  network: 'Connect to the servers listed below',
};

const NEEDS = {
  'tabs.query': 'tabs', 'tabs.active': 'tabs', 'tabs.create': 'tabs', 'tabs.update': 'tabs', 'tabs.close': 'tabs',
  'tabs.activate': 'tabs', 'tabs.move': 'tabs', 'tabs.reload': 'tabs', 'tabs.sleep': 'tabs', 'tabs.group': 'tabs', 'tabs.readLater': 'tabs',
  'pages.run': 'pages', 'pages.insertCSS': 'pages',
  'bookmarks.list': 'bookmarks', 'bookmarks.add': 'bookmarks',
  'history.search': 'history', 'notifications.show': 'notifications', 'clipboard.write': 'clipboard',
  'theme.list': 'theme', 'theme.get': 'theme', 'theme.set': 'theme',
};

class Plugins {
  constructor(app) {
    this.app = app;
    this.userDir = path.join(app.dataDir, 'plugins');
    this.dirs = [{ dir: path.join(app.rootDir, 'plugins'), builtin: true }, { dir: this.userDir, builtin: false }];
    this.running = new Map();   // id -> { view, commands, buttons, panels, menus, keywords }
    this.senders = new Map();   // webContents id -> plugin id
    this.storage = new Map();
    this.replies = new Map();
    this.replyId = 0;
    this.scan();

    this.session = session.fromPartition('quantum-plugins');
    this.session.setPermissionRequestHandler((_wc, _p, done) => done(false));
    this.session.setPermissionCheckHandler(() => false);
    this.session.protocol.handle('quantum-plugin', (req) => this.serve(req));

    ipcMain.handle('plugin', async (e, method, args) => {
      const id = this.senders.get(e.sender.id);
      const fromPlugin = e.senderFrame && e.senderFrame.url.startsWith(`quantum-plugin://${id}/`);
      if (!id || !fromPlugin) return { error: 'Unknown plugin' };
      try { return { value: await this.call(id, method, Array.isArray(args) ? args : []) }; } catch (err) { return { error: err.message }; }
    });
    ipcMain.on('plugin-reply', (e, replyId, value) => {
      const pending = this.replies.get(replyId);
      if (pending && pending.id === this.senders.get(e.sender.id)) { this.replies.delete(replyId); pending.resolve(value); }
    });
  }

  scan() {
    this.plugins = new Map();
    for (const { dir, builtin } of this.dirs) {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const id of names) {
        if (!validId(id)) continue;
        try { this.plugins.set(id, this.readManifest(path.join(dir, id), id, builtin)); } catch (err) {
          if (fs.existsSync(path.join(dir, id, 'manifest.json'))) console.error(`Plugin "${id}" was skipped:`, err.message);
        }
      }
    }
  }

  readManifest(folder, id, builtin) {
    const m = readJson(path.join(folder, 'manifest.json'));
    const strings = (v) => (Array.isArray(v) ? v.map(String) : []);
    return {
      id, folder, builtin,
      name: String(m.name || id), version: String(m.version || '1.0.0'), description: String(m.description || ''),
      author: String(m.author || ''), icon: String(m.icon || ''), main: String(m.main || 'main.js'),
      permissions: strings(m.permissions).filter((p) => p in PERMISSIONS),
      hosts: strings(m.hosts),
      network: strings(m.network).filter((n) => /^(https:\/\/[a-z0-9.*-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/i.test(n)),
      settings: Array.isArray(m.settings) ? m.settings.filter((s) => s && s.key) : [],
    };
  }

  /** What the user approves. A change here means they are asked again. */
  fingerprint(p) { return JSON.stringify([p.permissions, p.hosts, p.network]); }

  describe(p) {
    return {
      id: p.id, name: p.name, version: p.version, description: p.description, author: p.author, icon: p.icon, builtin: p.builtin,
      settings: p.settings, values: this.valuesOf(p), enabled: this.app.settings.plugins.enabled.includes(p.id),
      running: this.running.has(p.id), error: this.running.get(p.id)?.error || '',
      permissions: p.permissions.map((key) => ({ key, text: PERMISSIONS[key], detail: key === 'pages' ? p.hosts : key === 'network' ? p.network : [] })),
      needsApproval: !p.builtin && this.app.settings.plugins.granted[p.id] !== this.fingerprint(p),
    };
  }

  list() { return [...this.plugins.values()].map((p) => this.describe(p)); }

  valuesOf(p) {
    const saved = this.app.settings.plugins.values[p.id] || {};
    return Object.fromEntries(p.settings.map((s) => [s.key, saved[s.key] ?? s.default]));
  }

  async serve(req) {
    const u = parseUrl(req.url);
    const p = u && this.plugins.get(u.hostname);
    if (!p) return new Response('Not found', { status: 404 });
    const net = p.permissions.includes('network') ? p.network.join(' ') : '';
    const csp = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${net}; `
      + `connect-src 'self' ${net}; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
    const headers = { 'Content-Security-Policy': csp };
    if (u.pathname === '/_background.html') {
      const src = `/${p.main.split('/').map(encodeURIComponent).join('/')}`;
      return new Response(`<!doctype html><meta charset="utf-8"><script type="module" src="${src}"></script>`,
        { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return serveFile(p.folder, u.pathname, headers);
  }

  createView(id) {
    const view = new WebContentsView({
      webPreferences: {
        session: this.session, preload: path.join(__dirname, '../preload/plugin.js'),
        sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required', // lets a background plugin play sound or speak
      },
    });
    const wc = view.webContents;
    const wcId = wc.id;
    this.senders.set(wcId, id);
    wc.once('destroyed', () => this.senders.delete(wcId));
    wc.on('will-navigate', (e) => { if (!e.url.startsWith(`quantum-plugin://${id}/`)) e.preventDefault(); });
    wc.setWindowOpenHandler(({ url }) => {
      if (isWeb(url)) this.app.activeWindow()?.createTab(url);
      return { action: 'deny' };
    });
    return view;
  }

  startAll() { for (const id of this.app.settings.plugins.enabled) this.start(id); }

  start(id) {
    const p = this.plugins.get(id);
    if (!p || this.running.has(id) || this.describe(p).needsApproval) return;
    const view = this.createView(id);
    const run = { view, widgets: new Map(), commands: new Map(), buttons: new Map(), panels: new Map(), menus: new Map(), keywords: new Map(), error: '', log: [] };
    this.running.set(id, run);
    view.webContents.on('console-message', (e) => {
      run.log.push(`${e.level}: ${e.message}`);
      if (run.log.length > 100) run.log.shift();
      if (e.level === 'error') { run.error = e.message; this.app.broadcast(); }
    });
    view.webContents.on('render-process-gone', () => { run.error = 'The plugin crashed.'; this.app.broadcast(); });
    view.webContents.loadURL(`quantum-plugin://${id}/_background.html`).catch((err) => { run.error = err.message; });
  }

  stop(id) {
    const run = this.running.get(id);
    if (!run) return;
    this.running.delete(id);
    const wc = run.view.webContents;
    if (wc && !wc.isDestroyed()) wc.close();
    this.app.pluginStopped(id);
  }

  setEnabled(id, on) {
    const p = this.plugins.get(id);
    if (!p) throw new Error('That plugin is not installed.');
    const s = this.app.settings.plugins;
    s.enabled = s.enabled.filter((x) => x !== id);
    if (on) {
      s.enabled.push(id);
      s.granted[id] = this.fingerprint(p);
      this.start(id);
    } else this.stop(id);
  }

  reload(id) {
    this.stop(id);
    this.scan();
    if (this.app.settings.plugins.enabled.includes(id)) this.start(id);
  }

  /** Copy a plugin folder into the profile. It stays off until the user approves it. */
  install(folder) {
    const id = slug(readJson(path.join(folder, 'manifest.json')).id || path.basename(folder));
    if (!validId(id)) throw new Error('The manifest needs an "id" made of letters, numbers and dashes.');
    if (this.plugins.get(id)?.builtin) throw new Error(`"${id}" is the id of a built-in plugin.`);
    this.readManifest(folder, id, false);
    const target = path.join(this.userDir, id);
    if (path.resolve(folder) !== path.resolve(target)) {
      this.stop(id);
      const staging = `${target}.new`;
      fs.rmSync(staging, { recursive: true, force: true });
      fs.cpSync(folder, staging, { recursive: true, filter: (f) => !/[\\/](node_modules|\.git)$/.test(f) });
      fs.rmSync(target, { recursive: true, force: true });
      fs.renameSync(staging, target);
    }
    this.scan();
    return id;
  }

  remove(id) {
    const p = this.plugins.get(id);
    if (!p || p.builtin) throw new Error('Only plugins you added can be removed.');
    this.stop(id);
    const s = this.app.settings.plugins;
    s.enabled = s.enabled.filter((x) => x !== id);
    delete s.granted[id];
    delete s.values[id];
    fs.rmSync(path.join(this.userDir, id), { recursive: true, force: true });
    this.scan();
  }

  /** Write a small working plugin the user can start editing. */
  scaffold(name) {
    const base = slug(name) || 'my-plugin';
    let id = base;
    for (let n = 2; this.plugins.has(id); n++) id = `${base}-${n}`;
    const folder = path.join(this.userDir, id);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({
      id, name: name || 'My plugin', version: '1.0.0', description: 'Says hello from the toolbar.', icon: '🧪', main: 'main.js',
      permissions: ['tabs'], hosts: [], settings: [{ key: 'greeting', label: 'Greeting', type: 'text', default: 'Hello' }],
    }, null, 2));
    fs.writeFileSync(path.join(folder, 'main.js'), `// Full API: PLUGINS.md in the QuantumWeb folder.
quantum.toolbar.addButton({ id: 'hello', icon: '🧪', title: 'Say hello' }, async () => {
  const { greeting } = await quantum.settings.get();
  const tab = await quantum.tabs.active();
  quantum.ui.toast(\`\${greeting}! You are on "\${tab?.title}"\`);
});

quantum.commands.register({ id: 'hello', title: 'Say hello' }, () => quantum.ui.toast('Hello from a command'));
`);
    this.scan();
    return id;
  }

  // ---- registered UI, read by the browser window ----

  contributions() {
    const out = { buttons: [], panels: [], commands: [], keywords: [] };
    for (const [id, run] of this.running) {
      const name = this.plugins.get(id)?.name || id;
      for (const b of run.buttons.values()) out.buttons.push({ ...b, key: `plugin:${id}:${b.id}`, plugin: id, name });
      for (const p of run.panels.values()) out.panels.push({ ...p, key: `plugin:${id}:${p.id}`, plugin: id, name });
      for (const c of run.commands.values()) out.commands.push({ ...c, key: `plugin:${id}:${c.id}`, plugin: id, name });
      for (const k of run.keywords.values()) out.keywords.push({ ...k, plugin: id, name });
    }
    return out;
  }

  /** Cards for the new tab page. Plain data, so a plugin can't put its own code there. */
  widgets() {
    return [...this.running].flatMap(([id, run]) => [...run.widgets.values()].map((w) => ({ ...w, key: `plugin:${id}:${w.id}`, plugin: id })));
  }

  menuItems() {
    return [...this.running].flatMap(([id, run]) => [...run.menus.values()].map((m) => ({ ...m, plugin: id })));
  }

  send(id, event, data) {
    const wc = this.running.get(id)?.view.webContents;
    if (wc && !wc.isDestroyed()) wc.send('plugin-event', event, data);
  }

  emit(event, data, permission) {
    for (const id of this.running.keys()) if (!permission || this.plugins.get(id)?.permissions.includes(permission)) this.send(id, event, data);
  }

  ask(id, event, data, timeout = 1500) {
    const replyId = ++this.replyId;
    return new Promise((resolve) => {
      this.replies.set(replyId, { id, resolve });
      setTimeout(() => { if (this.replies.delete(replyId)) resolve(null); }, timeout);
      this.send(id, event, { ...data, replyId });
    });
  }

  async omnibox(keyword, text) {
    for (const [id, run] of this.running) {
      if (!run.keywords.has(keyword)) continue;
      const items = await this.ask(id, 'omnibox', { keyword, text });
      return (Array.isArray(items) ? items : []).slice(0, 8).map((i) => ({
        title: String(i.title || ''), subtitle: String(i.subtitle || ''),
        url: isWeb(i.url) ? i.url : '', copy: i.copy === undefined ? '' : String(i.copy),
      }));
    }
    return [];
  }

  storageFor(id) {
    if (!this.storage.has(id)) this.storage.set(id, this.app.store(`plugin-data/${id}.json`, {}));
    return this.storage.get(id);
  }

  // ---- the API plugins call ----

  async call(id, method, args) {
    const p = this.plugins.get(id);
    const run = this.running.get(id);
    if (!p || !run) throw new Error('Plugin is not running');
    const need = NEEDS[method];
    if (need && !p.permissions.includes(need)) throw new Error(`"${method}" needs the "${need}" permission in manifest.json`);
    const { app } = this;
    const [a, b] = args;

    const publicTab = (t) => ({
      id: t.id, title: t.title, url: t.url, active: t.win.activeTab === t, pinned: t.pinned, audible: t.audible,
      muted: t.muted, loading: t.loading, sleeping: !t.view, workspace: t.workspace, group: t.win.groups.find((g) => g.id === t.group)?.name || '', windowId: t.win.id, windowFocused: t.win.win.isFocused(), index: t.win.tabs.indexOf(t),
    });
    const tabs = () => app.windows.filter((w) => !w.isPrivate).flatMap((w) => w.tabs);
    const tab = (tabId) => {
      const t = tabId === undefined || tabId === null ? app.activeWindow()?.activeTab : tabs().find((x) => x.id === tabId);
      if (!t || t.win.isPrivate) throw new Error('No such tab');
      return t;
    };
    const pageTab = (tabId) => {
      const t = tab(tabId);
      if (!t.view) throw new Error('That tab is asleep');
      const url = t.view.webContents.getURL();
      if (!isWeb(url) || !matchesAny(p.hosts, url)) throw new Error('This plugin has no access to that page');
      return t;
    };
    const text = (v, max = 200) => String(v ?? '').slice(0, max);
    const register = (map, def, extra) => {
      if (!def || !def.id) throw new Error('An "id" is required');
      map.set(text(def.id, 64), { id: text(def.id, 64), title: text(def.title || p.name), icon: text(def.icon || p.icon, 8), ...extra });
      app.broadcast();
    };

    switch (method) {
      case 'commands.register': return register(run.commands, a, { shortcut: text(a?.shortcut, 40) });
      case 'toolbar.addButton': return register(run.buttons, a, { badge: text(a?.badge, 5) });
      case 'toolbar.update': {
        const button = run.buttons.get(a);
        if (!button) throw new Error('No such button');
        for (const key of ['title', 'icon', 'badge']) if (b && key in b) button[key] = text(b[key], key === 'title' ? 200 : 8);
        return app.broadcast();
      }
      case 'toolbar.remove': run.buttons.delete(a); return app.broadcast();
      case 'panels.add': return register(run.panels, a, { page: text(a?.page || 'panel.html') });
      case 'panels.open': return app.activeWindow()?.openPanel(`plugin:${id}:${a}`);
      case 'menus.add': return register(run.menus, a, { context: ['page', 'selection', 'link', 'image'].includes(a?.context) ? a.context : 'page' });
      case 'omnibox.register':
        run.keywords.set(text(a?.keyword, 20), { keyword: text(a?.keyword, 20), title: text(a?.title || p.name) });
        return app.broadcast();
      case 'widgets.set': {
        if (!a?.id) throw new Error('An "id" is required');
        const rows = (Array.isArray(a.rows) ? a.rows : []).slice(0, 12).map((r) => ({ text: text(r?.text), sub: text(r?.sub, 80), icon: text(r?.icon, 8), url: isWeb(r?.url) ? text(r.url, 2000) : '', action: text(r?.action, 80), done: !!r?.done }));
        run.widgets.set(text(a.id, 64), { id: text(a.id, 64), title: text(a.title || p.name, 60), icon: text(a.icon || p.icon, 8), value: text(a.value, 40), note: text(a.note, 200), rows });
        return app.broadcast('widgets');
      }
      case 'widgets.remove': run.widgets.delete(text(a, 64)); return app.broadcast('widgets');
      case 'ui.toast': return app.activeWindow()?.toast(text(a, 300));
      case 'runtime.broadcast':
        for (const [wcId, owner] of this.senders) if (owner === id) app.contentsById(wcId)?.send('plugin-event', 'message', a);
        return undefined;

      case 'settings.get': return this.valuesOf(p);
      case 'storage.get': { const { data } = this.storageFor(id); return a === undefined ? data : data[a]; }
      case 'storage.set': {
        const s = this.storageFor(id);
        const next = { ...s.data, [text(a, 200)]: b };
        if (JSON.stringify(next).length > 5e6) throw new Error('Plugin storage is limited to 5 MB');
        s.data = next;
        return s.save();
      }
      case 'storage.remove': { const s = this.storageFor(id); delete s.data[a]; return s.save(); }

      case 'tabs.query': return tabs().map(publicTab);
      case 'tabs.active': { const t = app.activeWindow()?.activeTab; return t && !t.win.isPrivate ? publicTab(t) : null; }
      case 'tabs.create': {
        const url = text(a?.url || 'quantum://newtab/', 4000);
        if (!isWeb(url) && url !== 'quantum://newtab/') throw new Error('Plugins can only open web pages');
        const win = app.windows.find((w) => !w.isPrivate) || app.createWindow();
        return publicTab(win.createTab(url, { background: a?.active === false }));
      }
      case 'tabs.update': {
        const t = tab(a);
        if (b?.url) { if (!isWeb(b.url)) throw new Error('Plugins can only open web pages'); t.load(b.url); }
        if (typeof b?.pinned === 'boolean') t.win.setPinned(t, b.pinned);
        if (typeof b?.muted === 'boolean') t.setMuted(b.muted);
        return publicTab(t);
      }
      case 'tabs.close': return tab(a).win.closeTab(tab(a));
      case 'tabs.activate': return tab(a).win.activate(tab(a));
      case 'tabs.move': return tab(a).win.moveTab(tab(a), Number(b) || 0);
      case 'tabs.reload': return tab(a).reload();
      case 'tabs.sleep': return tab(a).sleep();
      case 'tabs.group': {
        const list = [].concat(a).map((x) => tab(x));
        if (!list.length) throw new Error('Give at least one tab id');
        const same = list.filter((t) => t.win === list[0].win);
        const group = same[0].win.groupTabs(same);
        return same[0].win.updateGroup(group.id, { name: text(b?.name, 40), color: text(b?.color, 7) });
      }
      case 'tabs.readLater': return app.library.readLater(tab(a).url, tab(a).title);
      case 'pages.run': {
        const t = pageTab(b);
        return t.view.webContents.executeJavaScriptInIsolatedWorld(2000 + [...this.plugins.keys()].indexOf(id), [{ code: String(a) }]);
      }
      case 'pages.insertCSS': return pageTab(b).view.webContents.insertCSS(String(a));

      case 'bookmarks.list': return app.bookmarks.flat();
      case 'bookmarks.add':
        if (!isWeb(a?.url)) throw new Error('Only web pages can be bookmarked');
        return app.bookmarks.add({ title: text(a.title || a.url), url: a.url });
      case 'history.search': return app.history.search(text(a), Math.min(Number(b) || 50, 500));
      case 'notifications.show': return new Notification({ title: text(a?.title || p.name), body: text(a?.body, 500) }).show();
      case 'clipboard.write': return clipboard.writeText(text(a, 1e6));
      case 'theme.list': return app.themes().map(({ id: tid, name, dark }) => ({ id: tid, name, dark }));
      case 'theme.get': return app.settings.appearance.theme;
      case 'theme.set':
        if (!app.themes().some((t) => t.id === a)) throw new Error('No such theme');
        return app.updateSettings({ appearance: { theme: a, followSystem: false } });
      default: throw new Error(`Unknown method "${text(method)}"`);
    }
  }

  openFolder(id) {
    const p = this.plugins.get(id);
    if (p) shell.openPath(p.folder);
  }
}

module.exports = { Plugins, PERMISSIONS };
