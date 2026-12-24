'use strict';
// Every call the browser UI and the quantum:// pages can make. main.js checks the sender first.
const fs = require('fs');
const path = require('path');
const { dialog, clipboard, shell, app: electron, webContents } = require('electron');
const { resolveInput, isWeb, slug, readJson, isPlainObject, mimeOf } = require('./util');
const { TOOLBAR_ITEMS, SETTINGS, THEMES } = require('./defaults');
const { describe, normalize, byId } = require('./commands');
const { suggest } = require('./omnibox');
const { showTabMenu, showNavMenu, showBookmarkMenu, showBookmarkFolder } = require('./menus');
const { cleanButtons } = require('./buttons');
const { readPack, buildPack, applyPack, summary } = require('./packs');
const { newId } = require('./data');

const IMAGE = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg'];

module.exports = function makeApi(app) {
  const pickOpen = async (win, options) => (await dialog.showOpenDialog(win.win, options)).filePaths[0];
  const pickSave = async (win, options) => (await dialog.showSaveDialog(win.win, options)).filePath;
  // Saved passwords are only for the window itself and the Passwords page, not every quantum:// page.
  const forPasswords = (fn) => (c, ...args) => {
    if (!/^quantum:\/\/passwords\//.test(c.tab?.wc?.getURL() || '')) throw new Error('Not allowed here');
    return fn(c, ...args);
  };
  const modsChanged = () => { app.refreshPages(); app.broadcast('mods'); };

  // Only the window's own UI may call these.
  const uiOnly = {
    ready: ({ win }) => { win.uiReady(); },
    layout: ({ win }, layout) => win.setLayout(layout),
    overlay: ({ win }, on) => win.setOverlay(!!on),
    answer: ({ win }, id, value) => win.answer(id, value),
    windowControl: ({ win }, action) => {
      if (action === 'minimize') win.win.minimize();
      else if (action === 'maximize') { if (win.win.isFullScreen()) win.win.setFullScreen(false); else if (win.win.isMaximized()) win.win.unmaximize(); else win.win.maximize(); }
      else if (action === 'close') win.win.close();
    },
    suggest: ({ win }, text, complete) => suggest(app, win, text, !!complete),
    navMenu: ({ win }, step) => showNavMenu(win, step < 0 ? -1 : 1),
    tabDrop: ({ win }, id, point) => { const t = win.tab(id); if (t && Number.isFinite(point?.x) && Number.isFinite(point?.y)) win.dropTab(t, point); },
    go: ({ win }, text, { newTab = false } = {}) => {
      const url = resolveInput(text, app.settings.search);
      if (!url) return;
      if (newTab || !win.activeTab) win.createTab(url); else { win.activeTab.load(url); win.activeTab.wc?.focus(); }
    },
    focusPage: ({ win }) => win.activeTab?.wc?.focus(),
    tabActivate: ({ win }, id) => win.activate(win.tab(id)),
    tabClose: ({ win }, id) => win.closeTab(win.tab(id)),
    tabMove: ({ win }, id, index) => { const t = win.tab(id); if (t) win.moveTab(t, index); },
    tabMute: ({ win }, id) => { const t = win.tab(id); t?.setMuted(!t.muted); },
    tabMenu: ({ win }, id) => { const t = win.tab(id); if (t) showTabMenu(win, t); },
    tabPreview: ({ win }, id) => win.tab(id)?.preview() || '',
    tabMedia: ({ win }, id) => win.toggleMedia(win.tab(id)),
    groupUpdate: ({ win }, id, patch) => win.updateGroup(id, patch || {}),
    groupAction: ({ win }, id, action) => win.groupAction(id, action),
    fillLogin: ({ win }, id) => app.passwords.fill(win.activeTab, id),
    splitRatio: ({ win }, ratio) => { if (win.split) { win.split.ratio = Math.min(0.85, Math.max(0.15, Number(ratio) || 0.5)); win.changed(); } },
    workspaceSwitch: ({ win }, id) => win.switchWorkspace(id),
    workspaceNew: ({ win }, name) => win.newWorkspace(name),
    workspaceUpdate: ({ win }, id, patch) => win.updateWorkspace(id, patch || {}),
    workspaceRemove: ({ win }, id) => win.removeWorkspace(id),
    panel: ({ win }, key) => win.openPanel(key),
    find: ({ win }, text, options) => win.find(String(text), options),
    findStop: ({ win }) => win.stopFind(),
    pluginButton: (_c, plugin, id) => app.plugins.send(plugin, 'button', { id }),
    bookmarkMenu: ({ win }, id) => { const hit = app.bookmarks.locate(id); if (hit) showBookmarkMenu(win, hit.node); },
    bookmarkFolder: ({ win }, id) => { const n = app.bookmarks.folder(id); if (n) showBookmarkFolder(win, n); },
  };

  const shared = {
    init: ({ win }) => app.initData(win),
    run: ({ win }, id) => win.run(String(id)),
    commands: () => describe(app),
    // While Settings records a new shortcut, key presses must reach the page instead of running commands.
    captureKeys: ({ win, tab }, on) => { win.capturingKeys = on ? tab : null; },
    open: ({ win, tab }, url, { newTab = true, background = false } = {}) => {
      const target = resolveInput(url, app.settings.search);
      if (!target) return;
      if (newTab || !tab) win.createTab(target, { opener: tab || win.activeTab, background }); else tab.load(target);
    },
    copy: (_c, text) => clipboard.writeText(String(text)),

    // closed tabs and windows, newest first; `at` is the place in the list they came from
    recent: ({ win }) => ({
      tabs: win.closed.map(({ url, title, favicon, time }, at) => ({ url, title, favicon, time, at })).reverse(),
      windows: win.isPrivate ? [] : app.closedWindows.map(({ time, state }, at) => ({ time, at, count: state.tabs.length, title: state.tabs[state.active]?.title || state.tabs[0].title })).reverse(),
    }),
    reopenTab: ({ win }, at) => win.reopen(Number(at)),
    reopenWindow: (_c, at) => { const [w] = app.closedWindows.splice(Number(at), 1); if (w) app.createWindow({ state: w.state }); },

    // the user's own buttons
    buttonsSave: (_c, list) => {
      const next = cleanButtons(list);
      const gone = app.settings.buttons.filter((b) => !next.some((n) => n.id === b.id)).map((b) => `button:${b.id}`);
      const shortcuts = Object.fromEntries(Object.entries(app.settings.shortcuts).filter(([id]) => !gone.includes(id)));
      app.settings = { ...app.settings, buttons: next, shortcuts, toolbar: { ...app.settings.toolbar, items: app.settings.toolbar.items.filter((i) => !gone.includes(i)) } };
      app.settingsChanged('buttons');
      return next;
    },

    // profiles
    profiles: () => app.profiles.list(),
    profileOpen: (_c, id) => app.profiles.open(String(id)),
    profileCreate: (_c, name) => { const id = app.profiles.create(name); app.profiles.open(id); return id; },

    // packs
    packExport: async ({ win }, options) => {
      const pack = buildPack(app, options);
      const file = await pickSave(win, { defaultPath: `${slug(pack.name) || 'pack'}.quantumpack.json`, filters: [{ name: 'QuantumWeb pack', extensions: ['json'] }] });
      if (!file) return false;
      fs.writeFileSync(file, JSON.stringify(pack, null, 2));
      return true;
    },
    packOpen: async ({ win }) => {
      const file = await pickOpen(win, { filters: [{ name: 'QuantumWeb pack', extensions: ['json'] }], properties: ['openFile'] });
      if (!file) return null;
      if (fs.statSync(file).size > 20e6) throw new Error('That file is too big to be a pack.');
      app.pendingPack = readPack(app, readJson(file));
      return summary(app.pendingPack);
    },
    packApply: () => {
      const pack = app.pendingPack;
      app.pendingPack = null;
      if (!pack) throw new Error('Choose the pack again.');
      return applyPack(app, pack);
    },

    // new tab page
    widgets: ({ win }) => (win.isPrivate ? [] : app.plugins.widgets()),
    widgetAction: ({ win }, plugin, id, action) => { if (!win.isPrivate) app.plugins.send(String(plugin), 'widget', { id: String(id), action: String(action) }); },

    // settings and themes
    set: (_c, key, value) => app.setSetting(key, value),
    resetSettings: (_c, section) => {
      if (!(section in SETTINGS)) throw new Error('Unknown section');
      app.setSetting(section, structuredClone(SETTINGS[section]));
    },
    toolbarItems: () => TOOLBAR_ITEMS,
    setShortcut: (_c, id, keys) => {
      const next = { ...app.settings.shortcuts };
      if (keys === null) delete next[id];
      else {
        const wanted = [].concat(keys).map(normalize).filter(Boolean);
        for (const other of describe(app)) {
          if (other.id !== id && other.keys.some((k) => wanted.includes(normalize(k)))) next[other.id] = other.keys.filter((k) => !wanted.includes(normalize(k)));
        }
        next[id] = wanted;
      }
      app.setSetting('shortcuts', next);
    },
    saveTheme: (_c, theme) => {
      const clean = app.cleanTheme(theme);
      const list = app.settings.appearance.customThemes.filter((t) => t.id !== clean.id);
      app.setSetting('appearance', { ...app.settings.appearance, customThemes: [...list, clean], theme: clean.id, overrides: {}, followSystem: false });
      return clean.id;
    },
    deleteTheme: (_c, id) => {
      const a = app.settings.appearance;
      const patch = { customThemes: a.customThemes.filter((t) => t.id !== id) };
      for (const [key, fallback] of [['theme', 'quantum'], ['darkTheme', 'quantum'], ['lightTheme', 'daylight']]) if (a[key] === id) patch[key] = fallback;
      app.updateSettings({ appearance: patch });
    },
    exportTheme: async ({ win }) => {
      const t = app.theme();
      const file = await pickSave(win, { defaultPath: `${slug(t.name) || 'theme'}.quantumtheme.json`, filters: [{ name: 'QuantumWeb theme', extensions: ['json'] }] });
      if (file) { fs.writeFileSync(file, JSON.stringify({ name: t.name, dark: t.dark, colors: t.colors }, null, 2)); win.toast('Theme exported'); }
    },
    importTheme: async ({ win }) => {
      const file = await pickOpen(win, { filters: [{ name: 'QuantumWeb theme', extensions: ['json'] }], properties: ['openFile'] });
      if (!file) return null;
      const t = readJson(file);
      if (!isPlainObject(t.colors)) throw new Error('That file is not a QuantumWeb theme.');
      return shared.saveTheme(null, { ...t, id: undefined });
    },
    exportSettings: async ({ win }) => {
      const file = await pickSave(win, { defaultPath: 'quantumweb-settings.json', filters: [{ name: 'Settings', extensions: ['json'] }] });
      if (!file) return;
      const { plugins, extensions, ...rest } = app.settings;
      fs.writeFileSync(file, JSON.stringify({ quantumweb: 1, settings: rest }, null, 2));
      win.toast('Settings exported');
    },
    importSettings: async ({ win }) => {
      const file = await pickOpen(win, { filters: [{ name: 'Settings', extensions: ['json'] }], properties: ['openFile'] });
      if (!file) return;
      const data = readJson(file);
      if (!data.quantumweb || !isPlainObject(data.settings)) throw new Error('That file is not a QuantumWeb settings export.');
      // A settings file must not be able to turn on plugins, extensions or window scripts.
      const { plugins, extensions, ...rest } = data.settings;
      if (rest.mods) delete rest.mods.allowUiScripts;
      if (rest.appearance) delete rest.appearance.wallpaper; // the picture itself is not in the file
      app.importSettings(rest);
      win.toast('Settings imported');
    },
    pickImage: async ({ win }) => {
      const file = await pickOpen(win, { filters: [{ name: 'Images', extensions: IMAGE }], properties: ['openFile'] });
      if (!file) return;
      const dir = path.join(app.dataDir, 'backgrounds');
      fs.mkdirSync(dir, { recursive: true });
      const name = `${newId()}${path.extname(file).toLowerCase()}`;
      fs.copyFileSync(file, path.join(dir, name));
      for (const old of fs.readdirSync(dir)) if (old !== name) fs.rmSync(path.join(dir, old), { force: true });
      app.updateSettings({ newtab: { image: `file:${name}`, background: 'image' } });
    },
    backgroundImage: () => {
      const { image } = app.settings.newtab;
      if (!image) return '';
      if (isWeb(image)) return image;
      const file = path.join(app.dataDir, 'backgrounds', path.basename(image.replace(/^file:/, '')));
      try { return `data:${mimeOf(file)};base64,${fs.readFileSync(file).toString('base64')}`; } catch { return ''; }
    },
    pickWallpaper: async ({ win }) => {
      const file = await pickOpen(win, { filters: [{ name: 'Images', extensions: IMAGE }], properties: ['openFile'] });
      if (!file) return false;
      const dir = path.join(app.dataDir, 'wallpaper');
      const name = `${newId()}${path.extname(file).toLowerCase()}`;
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(file, path.join(dir, name));
      app.setSetting('appearance.wallpaper', `file:${name}`);
      for (const old of fs.readdirSync(dir)) if (old !== name) fs.rmSync(path.join(dir, old), { force: true });
      return true;
    },
    applyLook: (_c, id) => app.applyLook(id),
    undoLook: () => app.undoLook(),

    // library
    library: () => ({ later: app.library.later, sets: app.library.sets, icons: app.favicons.forUrls([...app.library.later, ...app.library.sets.flatMap((s) => s.tabs)].map((x) => x.url)) }),
    laterUpdate: (_c, id, done) => app.library.updateLater(id, done),
    laterRemove: (_c, id) => app.library.removeLater(id),
    setSave: ({ win }, name) => app.library.saveSet(win, name),
    setOpen: ({ win }, id) => app.library.openSet(win, id),
    setRemove: (_c, id) => app.library.removeSet(id),
    otherBrowsers: () => app.library.browsers(),
    importBrowser: (_c, id) => app.library.importFrom(String(id)),

    // passwords
    passwords: forPasswords(() => ({ list: app.passwords.list(), never: app.passwords.never() })),
    passwordReveal: forPasswords((_c, id) => app.passwords.reveal(id)),
    passwordCopy: forPasswords(async (_c, id) => clipboard.writeText(await app.passwords.reveal(id))),
    passwordSave: forPasswords((_c, { url, username, password }) => {
      const origin = app.passwords.originOf(/^https?:\/\//i.test(url) ? url : `https://${url}`);
      if (!origin || !password) throw new Error('Enter a web address and a password.');
      return app.passwords.save(origin, String(username || ''), String(password));
    }),
    passwordRemove: forPasswords((_c, id) => app.passwords.remove(id)),
    passwordAllow: forPasswords((_c, origin) => app.passwords.allowAgain(origin)),
    passwordImport: forPasswords(async ({ win }) => {
      const file = await pickOpen(win, { filters: [{ name: 'Password export', extensions: ['csv'] }], properties: ['openFile'] });
      return file ? app.passwords.importCsv(fs.readFileSync(file, 'utf8')) : null;
    }),
    pickFolder: async ({ win }) => (await pickOpen(win, { properties: ['openDirectory', 'createDirectory'] })) || '',

    // privacy
    clearData: async ({ win }, what = {}) => {
      const jobs = [];
      if (what.history) app.history.clear(Number(what.since) || 0);
      if (what.downloads) app.downloads.clear();
      if (what.cookies) jobs.push(app.session.clearStorageData(), app.session.clearAuthCache());
      if (what.cache) jobs.push(app.session.clearCache(), app.session.clearCodeCaches({}));
      if (what.permissions) { app.permissions.store.data = {}; app.permissions.store.save(); app.zoomStore.data = {}; app.zoomStore.save(); }
      if (what.history) { app.closedWindows = []; for (const w of app.windows) if (!w.isPrivate) w.closed = []; }
      await Promise.all(jobs);
      app.broadcast('history');
      win.toast('Browsing data cleared');
    },
    updateFilters: () => app.blocker.updateLists(app.session),
    blockerStats: () => ({ total: app.blocker.total, rules: app.blocker.rules.block.size }),
    sitePermissions: () => app.permissions.store.data,
    setSitePermission: (_c, origin, perm, value) => app.permissions.set(String(origin), String(perm), ['allow', 'block'].includes(value) ? value : ''),

    // history, bookmarks, downloads
    history: (_c, query, limit, before) => { const items = app.history.search(String(query || ''), Math.min(limit || 200, 1000), before || Infinity); return { items, icons: app.favicons.forUrls(items.map((i) => i.url)) }; },
    historyRemove: (_c, ids) => { app.history.remove(ids); app.broadcast('history'); },
    topSites: () => { const items = app.history.top(8, app.settings.newtab.topHidden); return { items, icons: app.favicons.forUrls(items.map((i) => i.url)) }; },
    icons: (_c, urls) => app.favicons.forUrls(urls || []),
    bookmarks: () => ({ root: app.bookmarks.root, icons: app.favicons.forUrls(app.bookmarks.flat().map((b) => b.url)) }),
    bookmarkAdd: (_c, node, parent) => {
      const url = node.folder ? undefined : resolveInput(node.url, app.settings.search);
      if (!node.folder && !isWeb(url)) throw new Error('Enter a web address.');
      app.bookmarks.add({ title: node.title, url, folder: node.folder }, parent);
      app.broadcast('bookmarks');
    },
    bookmarkUpdate: (_c, id, patch) => { if (patch.url !== undefined && !isWeb(patch.url)) throw new Error('Enter a full web address, starting with https://'); app.bookmarks.update(id, patch); app.broadcast('bookmarks'); },
    bookmarkRemove: (_c, id) => { app.bookmarks.remove(id); app.broadcast('bookmarks'); },
    bookmarkMove: (_c, id, parent, index) => { app.bookmarks.move(id, parent, index); app.broadcast('bookmarks'); },
    bookmarksExport: async ({ win }) => {
      const file = await pickSave(win, { defaultPath: 'bookmarks.html', filters: [{ name: 'Bookmarks', extensions: ['html'] }] });
      if (file) { fs.writeFileSync(file, app.bookmarks.exportHtml()); win.toast('Bookmarks exported'); }
    },
    bookmarksImport: async ({ win }) => {
      const file = await pickOpen(win, { filters: [{ name: 'Bookmarks file', extensions: ['html', 'htm'] }], properties: ['openFile'] });
      if (!file) return;
      const n = app.bookmarks.importHtml(fs.readFileSync(file, 'utf8'));
      win.toast(n ? `Imported ${n} bookmarks` : 'No bookmarks found in that file');
      app.broadcast('bookmarks');
    },
    downloads: () => app.downloads.store.data,
    downloadAction: ({ win }, id, action) => app.downloads.action(id, action, win),
    downloadsClear: () => app.downloads.clear(),

    // mods
    mods: () => app.mods.list(),
    modToggle: (_c, id, on) => { const { enabled } = app.settings.mods; app.setSetting('mods.enabled', on ? [...new Set([...enabled, id])] : enabled.filter((x) => x !== id)); modsChanged(); },
    modValue: (_c, id, key, value) => { app.setSetting('mods.values', { ...app.settings.mods.values, [id]: { ...app.settings.mods.values[id], [key]: value } }); modsChanged(); },
    modSave: (_c, mod) => { const id = app.mods.save(mod); modsChanged(); return id; },
    modRemove: (_c, id) => { app.mods.remove(id); app.setSetting('mods.enabled', app.settings.mods.enabled.filter((x) => x !== id)); modsChanged(); },
    modImport: async ({ win }, folder) => {
      const file = await pickOpen(win, folder ? { properties: ['openDirectory'] } : { filters: [{ name: 'Userscript or CSS', extensions: ['js', 'css'] }], properties: ['openFile'] });
      if (!file) return null;
      const id = app.mods.importFrom(file);
      modsChanged();
      return id;
    },

    // plugins
    plugins: () => app.plugins.list(),
    pluginToggle: (_c, id, on) => { app.plugins.setEnabled(id, !!on); app.settingsChanged(); app.broadcast('plugins'); },
    pluginValue: (_c, id, key, value) => {
      app.setSetting('plugins.values', { ...app.settings.plugins.values, [id]: { ...app.settings.plugins.values[id], [key]: value } });
      app.plugins.send(id, 'settings', app.plugins.valuesOf(app.plugins.plugins.get(id)));
    },
    pluginInstall: async ({ win }) => {
      const folder = await pickOpen(win, { properties: ['openDirectory'] });
      if (!folder) return null;
      if (!fs.existsSync(path.join(folder, 'manifest.json'))) throw new Error('That folder has no manifest.json.');
      const id = app.plugins.install(folder);
      app.broadcast('plugins');
      return id;
    },
    pluginCreate: (_c, name) => { const id = app.plugins.scaffold(String(name || '')); app.broadcast('plugins'); app.plugins.openFolder(id); return id; },
    pluginReload: (_c, id) => { app.plugins.reload(id); app.broadcast('plugins'); },
    pluginRemove: (_c, id) => { app.plugins.remove(id); app.settingsChanged(); app.broadcast('plugins'); },
    pluginFolder: (_c, id) => app.plugins.openFolder(id),
    pluginLog: (_c, id) => app.plugins.running.get(id)?.log || [],

    // Chrome extensions
    extensions: () => app.listExtensions(),
    extensionAdd: async ({ win }) => {
      const folder = await pickOpen(win, { properties: ['openDirectory'] });
      if (!folder) return null;
      const ext = await app.addExtension(folder);
      app.broadcast('plugins');
      return ext;
    },
    extensionRemove: (_c, folder) => { app.removeExtension(folder); app.broadcast('plugins'); },
    extensionOpen: ({ win }, id) => { if (!app.extensionPopup(id)) throw new Error('This extension has no popup.'); win.openPanel(`ext:${id}`); },

    // tools
    tasks: () => {
      const owners = new Map();
      const name = (pid, label, extra) => owners.set(pid, [...(owners.get(pid) || []), { label, ...extra }]);
      for (const w of app.windows) {
        for (const t of w.tabs) if (t.wc) name(t.wc.getOSProcessId(), t.title, { tabId: t.id });
        if (!w.gone) name(w.ui.webContents.getOSProcessId(), 'Browser window');
      }
      for (const [wcId, id] of app.plugins.senders) { const wc = webContents.fromId(wcId); if (wc) name(wc.getOSProcessId(), `Plugin: ${app.plugins.plugins.get(id)?.name || id}`); }
      return electron.getAppMetrics().map((m) => ({
        pid: m.pid, cpu: m.cpu.percentCPUUsage, memory: m.memory.workingSetSize * 1024,
        names: owners.get(m.pid) || [{ label: m.type === 'Browser' ? 'QuantumWeb' : m.type === 'Tab' ? 'Page' : m.name || m.type }],
      })).sort((a, b) => b.memory - a.memory);
    },
    taskEnd: (_c, tabId) => { for (const w of app.windows) { const t = w.tab(tabId); if (t) w.closeTab(t, true); } },
    about: () => ({ version: app.updater.version, chromium: process.versions.chrome, electron: process.versions.electron, node: process.versions.node, v8: process.versions.v8, profile: app.dataDir, themes: THEMES.length, commands: byId.size }),
    openProfileFolder: () => shell.openPath(app.dataDir),
    updateState: () => app.updater.describe(),
    updateCheck: () => app.updater.check(),
    updateInstall: () => app.updater.install(),
    defaultBrowser: () => ({ is: ['http', 'https'].every((p) => electron.isDefaultProtocolClient(p)), can: electron.isPackaged && fs.existsSync(path.join(path.dirname(process.execPath), 'files.txt')) }),
    // Windows does not let programs change this themselves; the page it opens has the button.
    makeDefaultBrowser: () => shell.openExternal('ms-settings:defaultapps?registeredAppUser=QuantumWeb'),
  };

  return { uiOnly, shared };
};
