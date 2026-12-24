'use strict';
const fs = require('fs');
const path = require('path');
const { dialog, clipboard } = require('electron');
const { isWeb, hostOf } = require('./util');
const { READER } = require('./reader');

const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const list = [];
const cmd = (id, title, keys, run) => list.push({ id, title, keys: keys ? [].concat(keys) : [], run });
const page = (fn) => (win) => { const t = win.activeTab; if (t?.wc) return fn(t, win); };
const webPage = (fn) => page((t, win) => (isWeb(t.url) ? fn(t, win) : win.toast('This works on web pages only.')));

cmd('tab.new', 'New tab', 'Ctrl+T', (w) => w.createTab());
cmd('tab.close', 'Close tab', ['Ctrl+W', 'Ctrl+F4'], (w) => w.activeTab && w.closeTab(w.activeTab));
cmd('tab.reopen', 'Reopen closed tab', 'Ctrl+Shift+T', (w) => w.reopen());
cmd('tab.next', 'Next tab', ['Ctrl+Tab', 'Ctrl+PageDown'], (w) => w.cycle(1));
cmd('tab.previous', 'Previous tab', ['Ctrl+Shift+Tab', 'Ctrl+PageUp'], (w) => w.cycle(-1));
cmd('tab.duplicate', 'Duplicate tab', 'Alt+Shift+D', (w) => w.activeTab && w.createTab(w.activeTab.url, { opener: w.activeTab }));
cmd('tab.pin', 'Pin or unpin tab', 'Alt+P', (w) => w.activeTab && w.setPinned(w.activeTab, !w.activeTab.pinned));
cmd('tab.mute', 'Mute or unmute tab', 'Ctrl+M', (w) => w.activeTab?.setMuted(!w.activeTab.muted));
cmd('tab.split', 'Split view on or off', 'Ctrl+Shift+E', (w) => w.toggleSplit());
cmd('tab.group', 'Put this tab in a new group', 'Alt+G', (w) => { if (w.activeTab) w.groupAndName([w.activeTab]); });
cmd('tab.groupBySite', 'Group tabs by site', '', (w) => w.groupBySite());
cmd('tab.toNewWindow', 'Move this tab to a new window', '', (w) => { if (w.activeTab) w.tearOff(w.activeTab); });
cmd('tab.recent', 'Recently closed tabs and windows', '', (w) => w.focusUi('recent'));
cmd('tab.ungroup', 'Take this tab out of its group', '', (w) => { if (w.activeTab) w.ungroup(w.activeTab); });
cmd('tab.saveSet', 'Save open tabs as a set', '', (w) => { const n = w.app.library.saveSet(w, new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })); w.toast(`Saved ${n} tab${n === 1 ? '' : 's'} to your library`); });
cmd('media.toggle', 'Play or pause music and video', '', (w) => w.toggleMedia(w.mediaTabs()[0] || w.activeTab));
cmd('tab.sleepOthers', 'Put other tabs to sleep', '', (w) => { const n = w.tabs.filter((t) => t.sleep()).length; w.toast(n ? `Put ${n} tab${n === 1 ? '' : 's'} to sleep` : 'No tabs to put to sleep'); });
for (let n = 1; n <= 8; n++) cmd(`tab.go${n}`, `Go to tab ${n}`, `Ctrl+${n}`, (w) => { const t = w.visibleTabs()[n - 1]; if (t) w.activate(t); });
cmd('tab.goLast', 'Go to last tab', 'Ctrl+9', (w) => { const t = w.visibleTabs().at(-1); if (t) w.activate(t); });

cmd('window.new', 'New window', 'Ctrl+N', (w) => w.app.createWindow());
cmd('window.private', 'New private window', 'Ctrl+Shift+N', (w) => w.app.createWindow({ isPrivate: true }));
cmd('window.close', 'Close window', 'Ctrl+Shift+W', (w) => w.win.close());
cmd('window.fullscreen', 'Full screen', 'F11', (w) => w.win.setFullScreen(!w.win.isFullScreen()));
cmd('window.zen', 'Focus mode (hide the toolbars)', 'Ctrl+Shift+F', (w) => w.setZen(!w.zen));
cmd('app.update', 'Check for updates', '', (w) => { w.openInternal('about'); w.app.updater.check().catch(() => {}); });
cmd('app.profiles', 'Switch profile', '', (w) => w.focusUi('profiles'));
cmd('app.quit', 'Quit QuantumWeb', 'Ctrl+Shift+Q', (w) => w.app.electron.quit());

cmd('ui.omnibox', 'Go to address bar', ['Ctrl+L', 'Alt+D', 'F6'], (w) => w.focusUi('omnibox'));
cmd('ui.palette', 'Command palette', ['Ctrl+K', 'Ctrl+Shift+P'], (w) => w.focusUi('palette'));
cmd('ui.tabSearch', 'Search open tabs', 'Ctrl+Shift+A', (w) => w.focusUi('tabs'));
cmd('ui.menu', 'Open menu', 'Alt+F', (w) => w.focusUi('menu'));
cmd('ui.sidebar', 'Show or hide sidebar', 'Ctrl+B', (w) => w.togglePanel());
cmd('ui.bookmarksBar', 'Show or hide bookmarks bar', 'Ctrl+Shift+B', (w) => {
  const now = w.app.settings.toolbar.bookmarksBar;
  w.app.updateSettings({ toolbar: { bookmarksBar: now === 'always' ? 'never' : 'always' } });
});
cmd('ui.verticalTabs', 'Switch between top and side tabs', 'Ctrl+Shift+V', (w) => {
  const side = ['left', 'right'].includes(w.app.settings.tabs.position);
  w.app.updateSettings({ tabs: { position: side ? 'top' : 'left' } });
});
cmd('ui.nextTheme', 'Next theme', '', (w) => {
  const themes = w.app.themes();
  const next = themes[(themes.findIndex((t) => t.id === w.app.theme().id) + 1) % themes.length];
  w.app.updateSettings({ appearance: { theme: next.id, followSystem: false } });
  w.toast(`Theme: ${next.name}`);
});

cmd('workspace.next', 'Next workspace', 'Ctrl+Alt+Right', (w) => w.cycleWorkspace(1));
cmd('workspace.previous', 'Previous workspace', 'Ctrl+Alt+Left', (w) => w.cycleWorkspace(-1));
cmd('workspace.new', 'New workspace', '', (w) => w.newWorkspace());

cmd('nav.back', 'Back', ['Alt+Left', 'BrowserBack'], page((t) => t.go(-1)));
cmd('nav.forward', 'Forward', ['Alt+Right', 'BrowserForward'], page((t) => t.go(1)));
cmd('nav.reload', 'Reload', ['Ctrl+R', 'F5'], (w) => w.activeTab?.reload());
cmd('nav.hardReload', 'Reload without cache', ['Ctrl+Shift+R', 'Ctrl+F5'], (w) => w.activeTab?.reload(true));
cmd('nav.stop', 'Stop loading', '', page((t) => t.wc.stop()));
cmd('nav.home', 'Home', 'Alt+Home', (w) => w.activeTab?.load(w.app.settings.startup.homepage || 'quantum://newtab/'));

cmd('page.find', 'Find in page', ['Ctrl+F', 'F3'], page((t, w) => { t.find ||= { text: '', index: 0, count: 0 }; w.changed(); w.focusUi('find'); }));
cmd('page.bookmark', 'Bookmark this page', 'Ctrl+D', webPage((t, w) => {
  const { bookmarks } = w.app;
  if (!bookmarks.byUrl(t.url)) { bookmarks.add({ title: t.title, url: t.url }); w.app.broadcast('bookmarks'); }
  w.focusUi('bookmark'); // name, folder and Remove
}));
cmd('page.readLater', 'Read this page later', 'Alt+L', webPage((t, w) => { w.app.library.readLater(t.url, t.title); w.toast('Saved to read later'); }));
cmd('page.hide', 'Hide part of this page', 'Alt+H', webPage((t, w) => w.hidePart(t)));
cmd('page.unhide', 'Show the parts you hid on this site', '', webPage((t, w) => {
  const { [hostOf(t.url)]: gone, ...rest } = w.app.settings.pages.hidden;
  if (!gone) return w.toast('Nothing is hidden on this site.');
  w.app.setSetting('pages.hidden', rest);
  w.toast('Everything is back');
}));
cmd('page.zoomIn', 'Zoom in', ['Ctrl+=', 'Ctrl++', 'Ctrl+Shift++'], page((t) => t.zoom(1)));
cmd('page.zoomOut', 'Zoom out', 'Ctrl+-', page((t) => t.zoom(-1)));
cmd('page.zoomReset', 'Reset zoom', 'Ctrl+0', page((t) => t.zoom(0)));
cmd('page.print', 'Print', 'Ctrl+P', page((t) => t.wc.print()));
cmd('page.save', 'Save page as', 'Ctrl+S', webPage(async (t, w) => {
  const name = `${t.title.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80) || 'page'}.html`;
  const { filePath } = await dialog.showSaveDialog(w.win, { defaultPath: name, filters: [{ name: 'Web page', extensions: ['html'] }] });
  if (filePath) { await t.wc.savePage(filePath, 'HTMLComplete'); w.toast('Page saved'); }
}));
cmd('page.pdf', 'Save page as PDF', '', page(async (t, w) => {
  const { filePath } = await dialog.showSaveDialog(w.win, { defaultPath: `${hostOf(t.url) || 'page'}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (filePath) { await fs.promises.writeFile(filePath, await t.wc.printToPDF({ printBackground: true })); w.toast('PDF saved'); }
}));
cmd('page.screenshot', 'Screenshot this page', 'Ctrl+Shift+S', page(async (t, w) => {
  const image = await t.wc.capturePage();
  const dir = w.app.settings.downloads.folder || w.app.electron.getPath('downloads');
  const file = path.join(dir, `QuantumWeb ${stamp()}.png`);
  await fs.promises.writeFile(file, image.toPNG());
  clipboard.writeImage(image);
  w.toast(`Screenshot copied and saved as ${path.basename(file)}`);
}));
cmd('page.fullshot', 'Screenshot the whole page, top to bottom', 'Alt+Shift+S', page(async (t, w) => {
  const png = await wholePage(t.wc);
  const dir = w.app.settings.downloads.folder || w.app.electron.getPath('downloads');
  const file = path.join(dir, `QuantumWeb ${stamp()}.png`);
  await fs.promises.writeFile(file, png);
  w.toast(`Whole page saved as ${path.basename(file)}`);
}));
cmd('page.reader', 'Reader mode', 'F9', webPage(async (t, w) => {
  if (t.reader) { t.reload(); return; }
  const c = w.app.theme();
  const ok = await t.wc.executeJavaScriptInIsolatedWorld(1900, [{ code: `(${READER})(${JSON.stringify({ colors: c.colors, dark: c.dark })})` }]);
  if (ok) { t.reader = true; w.changed(); } else w.toast('No article found on this page.');
}));
cmd('page.dark', 'Dark mode for this site', 'Alt+Shift+N', webPage((t, w) => {
  const p = w.app.settings.pages;
  const host = hostOf(t.url);
  const has = p.forceDarkExcept.includes(host);
  // The list holds the sites that differ from the global setting, so one list covers both directions.
  w.app.setSetting('pages.forceDarkExcept', has ? p.forceDarkExcept.filter((h) => h !== host) : [...p.forceDarkExcept, host]);
}));
cmd('page.pip', 'Picture in picture', 'Alt+Shift+P', webPage(async (t, w) => {
  const ok = await t.wc.executeJavaScript(`(async()=>{if(document.pictureInPictureElement){await document.exitPictureInPicture();return true}
    const v=[...document.querySelectorAll('video')].filter(v=>v.readyState>1).sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0];
    if(!v)return false;v.disablePictureInPicture=false;await v.requestPictureInPicture();return true})()`, true).catch(() => false);
  if (!ok) w.toast('No playing video found on this page.');
}));
cmd('page.source', 'View page source', 'Ctrl+U', webPage((t, w) => w.createTab(`view-source:${t.url}`, { opener: t })));
cmd('page.devtools', 'Developer tools', ['F12', 'Ctrl+Shift+I'], page((t) => t.wc.toggleDevTools()));
cmd('page.copyUrl', 'Copy page address', 'Ctrl+Shift+C', (w) => { if (w.activeTab) { clipboard.writeText(w.activeTab.url); w.toast('Address copied'); } });
cmd('page.blocker', 'Turn blocking on or off for this site', '', webPage((t, w) => {
  const allow = w.app.settings.privacy.blockerAllow;
  const host = hostOf(t.url);
  w.app.setSetting('privacy.blockerAllow', allow.includes(host) ? allow.filter((h) => h !== host) : [...allow, host]);
  t.reload();
}));

cmd('open.settings', 'Settings', 'Ctrl+,', (w) => w.openInternal('settings'));
cmd('open.studio', 'Studio: plugins, mods and extensions', 'Ctrl+Shift+X', (w) => w.openInternal('studio'));
cmd('open.history', 'History', 'Ctrl+H', (w) => w.openInternal('history'));
cmd('open.bookmarks', 'Bookmark manager', 'Ctrl+Shift+O', (w) => w.openInternal('bookmarks'));
cmd('open.downloads', 'Downloads', 'Ctrl+J', (w) => w.openInternal('downloads'));
cmd('open.library', 'Library: read later and saved tabs', 'Ctrl+Shift+L', (w) => w.openInternal('library'));
cmd('open.passwords', 'Passwords', '', (w) => w.openInternal('passwords'));
cmd('open.welcome', 'Welcome page', '', (w) => w.openInternal('welcome'));
cmd('open.tasks', 'Task manager', 'Shift+Escape', (w) => w.openInternal('tasks'));
cmd('open.clear', 'Clear browsing data', 'Ctrl+Shift+Delete', (w) => w.openInternal('settings', '#privacy'));
cmd('open.buttons', 'Make your own buttons', '', (w) => w.openInternal('settings', '#buttons'));

/** Everything on the page, including what is scrolled out of view. */
async function wholePage(wc) {
  const d = wc.debugger;
  if (d.isAttached()) throw new Error('close the developer tools first.');
  d.attach('1.3');
  try {
    const { cssContentSize: s } = await d.sendCommand('Page.getLayoutMetrics');
    // Chromium can't draw pictures taller than about 16,000 pixels.
    let timer;
    const late = new Promise((_ok, no) => { timer = setTimeout(() => no(new Error('the page took too long to draw.')), 20_000); });
    const shot = d.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.min(s.width, 8000), height: Math.min(s.height, 16_000), scale: 1 } });
    const { data } = await Promise.race([shot, late]).finally(() => clearTimeout(timer));
    return Buffer.from(data, 'base64');
  } finally { d.detach(); }
}

const byId = new Map(list.map((c) => [c.id, c]));

const NAMES = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' };

/** "Ctrl+Shift+T" style name for a key press. */
function accelOf(input) {
  let key = /^Digit\d$/.test(input.code) && (input.control || input.alt) ? input.code.slice(5) : NAMES[input.key] || input.key;
  if (!key || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead', 'Process'].includes(key)) return '';
  if (key.length === 1) key = key.toUpperCase();
  return `${input.control || input.meta ? 'Ctrl+' : ''}${input.alt ? 'Alt+' : ''}${input.shift ? 'Shift+' : ''}${key}`;
}

/** Tidy a shortcut written by hand ("shift+ctrl+t") into the order accelOf() uses. */
function normalize(accel) {
  const text = String(accel || '').trim();
  if (!text) return '';
  const plus = text.endsWith('++') || text === '+';
  const parts = (plus ? text.slice(0, -1) : text).split('+').map((p) => p.trim()).filter(Boolean);
  let key = plus ? '+' : parts.pop() || '';
  const mods = parts.map((p) => p.toLowerCase());
  if (key.length === 1) key = key.toUpperCase();
  return `${mods.some((m) => ['ctrl', 'control', 'cmd', 'meta'].includes(m)) ? 'Ctrl+' : ''}${mods.includes('alt') ? 'Alt+' : ''}${mods.includes('shift') ? 'Shift+' : ''}${key}`;
}

/** Shortcut -> command id, with user overrides applied and plugin shortcuts filling the gaps. */
function keymap(app) {
  const map = new Map();
  for (const c of app.plugins.contributions().commands) if (c.shortcut) map.set(normalize(c.shortcut), c.key);
  const overrides = app.settings.shortcuts;
  for (const c of list) if (!(c.id in overrides)) for (const k of c.keys) map.set(k, c.id);
  for (const [id, keys] of Object.entries(overrides)) for (const k of [].concat(keys)) if (normalize(k)) map.set(normalize(k), id);
  return map;
}

function describe(app) {
  const overrides = app.settings.shortcuts;
  return [
    ...list.map((c) => ({ id: c.id, title: c.title, keys: c.id in overrides ? [].concat(overrides[c.id]).filter(Boolean) : c.keys, defaults: c.keys })),
    ...app.settings.buttons.map((b) => ({ id: `button:${b.id}`, title: `My button: ${b.name}`, keys: [].concat(overrides[`button:${b.id}`] || []).filter(Boolean), defaults: [], icon: b.icon })),
    ...app.plugins.contributions().commands.map((c) => {
      const own = c.shortcut ? [normalize(c.shortcut)] : [];
      return { id: c.key, title: `${c.name}: ${c.title}`, keys: c.key in overrides ? [].concat(overrides[c.key]).filter(Boolean) : own, defaults: own, icon: c.icon };
    }),
  ];
}

module.exports = { commands: list, byId, accelOf, normalize, keymap, describe };
