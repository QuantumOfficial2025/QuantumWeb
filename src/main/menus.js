'use strict';
const { Menu, clipboard } = require('electron');
const { isWeb, hostOf } = require('./util');

const clip = (s, n = 28) => (s.length > n ? `${s.slice(0, n - 1)}…` : s).replace(/&/g, '&&');
const popup = (template, win) => Menu.buildFromTemplate(template.filter(Boolean)).popup({ window: win.win });
const sep = { type: 'separator' };

function showPageMenu(tab, p) {
  const { win, app, wc } = tab;
  const t = [];
  const web = isWeb(tab.url);
  const selection = p.selectionText.trim();

  if (p.misspelledWord) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) t.push({ label: s, click: () => wc.replaceMisspelling(s) });
    t.push({ label: 'Add to dictionary', click: () => win.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, sep);
  }
  if (isWeb(p.linkURL)) {
    t.push(
      { label: 'Open link in new tab', click: () => win.createTab(p.linkURL, { background: true, opener: tab }) },
      { label: 'Open link in split view', click: () => win.splitWith(win.createTab(p.linkURL, { background: true, opener: tab })) },
      { label: 'Open link in new window', click: () => app.createWindow({ urls: [p.linkURL], isPrivate: win.isPrivate }) },
      !win.isPrivate && { label: 'Open link in private window', click: () => app.createWindow({ urls: [p.linkURL], isPrivate: true }) },
      sep,
      { label: 'Read link later', click: () => { app.library.readLater(p.linkURL, p.linkText?.trim().slice(0, 200)); win.toast('Saved to read later'); } },
      { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) },
      { label: 'Save link as…', click: () => wc.downloadURL(p.linkURL) }, sep,
    );
  }
  if (p.mediaType === 'image' && p.srcURL) {
    t.push(
      isWeb(p.srcURL) && { label: 'Open image in new tab', click: () => win.createTab(p.srcURL, { background: true, opener: tab }) },
      { label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) },
      isWeb(p.srcURL) && { label: 'Copy image address', click: () => clipboard.writeText(p.srcURL) },
      { label: 'Save image', click: () => wc.downloadURL(p.srcURL) }, sep,
    );
  }
  if (p.mediaType === 'video') t.push({ label: 'Picture in picture', click: () => win.run('page.pip') }, sep);

  if (p.isEditable) {
    t.push({ role: 'undo' }, { role: 'redo' }, sep, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle', label: 'Paste as plain text' }, { role: 'selectAll' }, sep);
  } else if (selection) {
    const engine = app.settings.search.engines.find((e) => e.id === app.settings.search.engine) || app.settings.search.engines[0];
    t.push({ role: 'copy' }, {
      label: `Search ${engine.name} for "${clip(selection)}"`,
      click: () => win.createTab(engine.url.replace('%s', encodeURIComponent(selection.slice(0, 500))), { opener: tab }),
    }, sep);
  }

  if (!p.isEditable && !p.linkURL && !selection && p.mediaType === 'none') {
    const h = wc.navigationHistory;
    t.push(
      { label: 'Back', enabled: h.canGoBack(), click: () => tab.go(-1) },
      { label: 'Forward', enabled: h.canGoForward(), click: () => tab.go(1) },
      { label: 'Reload', click: () => tab.reload() }, sep,
      { label: 'Bookmark this page', enabled: web, click: () => win.run('page.bookmark') },
      { label: 'Read later', enabled: web, click: () => win.run('page.readLater') },
      { label: 'Reader mode', enabled: web, click: () => win.run('page.reader') },
      { label: 'Screenshot', click: () => win.run('page.screenshot') },
      { label: 'Print…', click: () => win.run('page.print') },
      { label: 'Save page as…', enabled: web, click: () => win.run('page.save') },
      sep,
      { label: `Make a mod for ${clip(hostOf(tab.url) || 'this site')}`, enabled: web, click: () => win.createTab(`quantum://studio/?tab=mods&new=${encodeURIComponent(hostOf(tab.url))}`) },
      { label: 'Hide part of this page', enabled: web, click: () => win.run('page.hide') },
      { label: 'View source', enabled: web, click: () => win.run('page.source') },
    );
  }

  if (!win.isPrivate && web) {
    const context = p.linkURL ? 'link' : p.mediaType === 'image' ? 'image' : selection ? 'selection' : 'page';
    const items = app.plugins.menuItems().filter((m) => m.context === context);
    if (items.length) {
      t.push(sep, ...items.map((m) => ({
        label: `${m.icon ? `${m.icon} ` : ''}${m.title}`,
        click: () => app.plugins.send(m.plugin, 'menu', { id: m.id, linkUrl: p.linkURL, imageUrl: p.srcURL, selection, pageUrl: tab.url, tabId: tab.id }),
      })));
    }
  }
  t.push(sep, { label: 'Inspect', click: () => { wc.inspectElement(p.x, p.y); } });
  popup(t, win);
}

/** Right-click on Back or Forward: the pages that way, nearest first. */
function showNavMenu(win, step) {
  const h = win.activeTab?.wc?.navigationHistory;
  if (!h) return;
  const now = h.getActiveIndex();
  const pages = h.getAllEntries().map((e, i) => ({ ...e, i })).filter((e) => (step < 0 ? e.i < now : e.i > now));
  if (step < 0) pages.reverse();
  popup([
    ...pages.slice(0, 15).map((e) => ({ label: clip(e.title || e.url, 60), click: () => win.activeTab?.go(e.i - now) })),
    sep, { label: 'Show all history', click: () => win.openInternal('history') },
  ], win);
}

function showTabMenu(win, tab) {
  const { app } = win;
  const windows = app.windows.filter((w) => w !== win && !w.gone && w.isPrivate === win.isPrivate);
  const others = win.workspaces.filter((w) => w.id !== tab.workspace);
  const groups = win.groups.filter((g) => g.id !== tab.group && win.members(g.id)[0]?.workspace === tab.workspace);
  const peers = win.visibleTabs();
  popup([
    { label: 'New tab next to this', click: () => win.createTab('', { opener: tab }) },
    { label: 'Duplicate', click: () => win.createTab(tab.url, { opener: tab }) },
    { label: tab.pinned ? 'Unpin' : 'Pin', click: () => win.setPinned(tab, !tab.pinned) },
    { label: tab.muted ? 'Unmute' : 'Mute', click: () => tab.setMuted(!tab.muted) },
    { label: 'Reload', click: () => tab.reload() }, sep,
    win.isShown(tab) && win.split
      ? { label: 'Close split view', click: () => win.closeSplit() }
      : { label: 'Open in split view', enabled: win.activeTab !== tab, click: () => win.splitWith(tab) },
    { label: 'Put to sleep', enabled: !!tab.view && !win.isShown(tab), click: () => { if (!tab.sleep()) win.toast('A tab that is playing sound can\'t sleep.'); } },
    groups.length
      ? { label: 'Add to group', submenu: [{ label: 'New group', click: () => win.groupAndName([tab]) }, sep, ...groups.map((g) => ({ label: clip(g.name || 'Unnamed group'), click: () => win.groupTabs([tab], g.id) }))] }
      : { label: 'Add to new group', click: () => win.groupAndName([tab]) },
    tab.group && { label: 'Remove from group', click: () => win.ungroup(tab) },
    others.length ? { label: 'Move to workspace', submenu: others.map((w) => ({ label: `${w.icon} ${w.name}`, click: () => win.moveToWorkspace(tab, w.id) })) } : null,
    { label: 'Move to new window', enabled: win.tabs.length > 1, click: () => win.tearOff(tab) },
    windows.length ? { label: 'Move to window', submenu: windows.map((w) => ({ label: `${clip(w.activeTab?.title || 'Window', 40)} (${w.tabs.length})`, click: () => { win.giveTab(tab, w); w.win.focus(); } })) } : null, sep,
    { label: 'Close', click: () => win.closeTab(tab) },
    { label: 'Close other tabs', enabled: peers.length > 1, click: () => { for (const t of peers) if (t !== tab && !t.pinned) win.closeTab(t); } },
    { label: 'Close tabs after this', click: () => { for (const t of peers.slice(peers.indexOf(tab) + 1)) if (!t.pinned) win.closeTab(t); } },
    { label: 'Reopen closed tab', enabled: win.closed.length > 0, click: () => win.reopen() },
  ], win);
}

function showBookmarkMenu(win, node) {
  const { app } = win;
  const urls = node.children ? node.children.filter((c) => c.url).map((c) => c.url) : [node.url];
  popup([
    { label: node.children ? `Open all (${urls.length})` : 'Open in new tab', enabled: urls.length > 0, click: () => { for (const u of urls.slice(0, 25)) win.createTab(u, { background: true }); } },
    !node.children && { label: 'Open in private window', click: () => app.createWindow({ urls, isPrivate: true }) },
    !node.children && { label: 'Copy address', click: () => clipboard.writeText(node.url) }, sep,
    { label: 'Edit in bookmark manager', click: () => win.openInternal('bookmarks') },
    { label: 'Delete', click: () => { app.bookmarks.remove(node.id); app.broadcast('bookmarks'); } },
  ], win);
}

function showBookmarkFolder(win, node) {
  const build = (n) => (n.children.length ? n.children.map((c) => (c.children
    ? { label: clip(c.title, 50), submenu: build(c) }
    : { label: clip(c.title || c.url, 50), click: () => win.createTab(c.url) })) : [{ label: 'Empty', enabled: false }]);
  popup(build(node), win);
}

module.exports = { showPageMenu, showTabMenu, showNavMenu, showBookmarkMenu, showBookmarkFolder };
