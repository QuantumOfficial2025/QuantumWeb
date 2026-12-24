'use strict';
// Read-later list, saved tab sets, and one-click bookmark import from other browsers.
const fs = require('fs');
const path = require('path');
const { newId } = require('./data');
const { isWeb } = require('./util');

const local = process.env.LOCALAPPDATA || '';
const BROWSERS = {
  chrome: { name: 'Chrome', dir: path.join(local, 'Google/Chrome/User Data') },
  edge: { name: 'Edge', dir: path.join(local, 'Microsoft/Edge/User Data') },
  brave: { name: 'Brave', dir: path.join(local, 'BraveSoftware/Brave-Browser/User Data') },
  vivaldi: { name: 'Vivaldi', dir: path.join(local, 'Vivaldi/User Data') },
};

class Library {
  constructor(app) {
    this.app = app;
    this.store = app.store('library.json', { later: [], sets: [] });
  }

  get later() { return this.store.data.later; }
  get sets() { return this.store.data.sets; }
  changed() { this.store.save(); this.app.broadcast('library'); }

  readLater(url, title) {
    if (!isWeb(url)) throw new Error('Only web pages can be saved for later.');
    this.store.data.later = [{ id: newId(), url, title: title || url, time: Date.now(), done: false }, ...this.later.filter((x) => x.url !== url)];
    this.changed();
  }

  updateLater(id, done) { const x = this.later.find((l) => l.id === id); if (x) { x.done = !!done; this.changed(); } }
  removeLater(id) { this.store.data.later = this.later.filter((x) => x.id !== id); this.changed(); }

  saveSet(win, name) {
    const tabs = win.visibleTabs().filter((t) => isWeb(t.url));
    if (!tabs.length) throw new Error('There are no web pages open to save.');
    const used = new Set(tabs.map((t) => t.group));
    this.sets.unshift({
      id: newId(), name: String(name || '').slice(0, 80) || `${tabs.length} tabs`, time: Date.now(),
      groups: win.groups.filter((g) => used.has(g.id)).map(({ id, name: n, color }) => ({ id, name: n, color })),
      tabs: tabs.map((t) => ({ url: t.url, title: t.title, pinned: t.pinned, group: t.group })),
    });
    this.changed();
    return tabs.length;
  }

  openSet(win, id) {
    const set = this.sets.find((s) => s.id === id);
    if (!set) return;
    const groups = new Map(set.groups.map((g) => [g.id, win.addGroup(g.name, g.color).id]));
    const opened = set.tabs.map((t) => win.createTab(t.url, { title: t.title, favicon: this.app.favicons.get(t.url), pinned: t.pinned, group: groups.get(t.group) || '', background: true, wake: false }));
    if (opened[0]) win.activate(opened[0]);
  }

  removeSet(id) { this.store.data.sets = this.sets.filter((s) => s.id !== id); this.changed(); }

  // ---- other browsers ----

  bookmarkFile(id) {
    const b = BROWSERS[id];
    return b && ['Default', 'Profile 1'].map((p) => path.join(b.dir, p, 'Bookmarks')).find((f) => fs.existsSync(f));
  }

  /** Which browsers are installed. Only looks whether a bookmark file exists; it is read on import. */
  browsers() { return Object.entries(BROWSERS).filter(([id]) => this.bookmarkFile(id)).map(([id, { name }]) => ({ id, name })); }

  importFrom(id) {
    const file = this.bookmarkFile(id);
    if (!file) throw new Error('No bookmarks found for that browser.');
    const { node, count } = convert(JSON.parse(fs.readFileSync(file, 'utf8')), `From ${BROWSERS[id].name}`);
    if (count) { this.app.bookmarks.root.children.push(node); this.app.bookmarks.store.save(); this.app.broadcast('bookmarks'); }
    return count;
  }
}

/** Chromium's bookmark JSON -> our tree. */
function convert(data, title) {
  let count = 0;
  const walk = (n) => {
    if (n.type === 'url') { if (!isWeb(n.url)) return null; count++; return { id: newId(), title: n.name || n.url, url: n.url }; }
    const children = (n.children || []).map(walk).filter(Boolean);
    return children.length ? { id: newId(), title: n.name || 'Folder', children } : null;
  };
  const roots = data.roots || {};
  const bar = roots.bookmark_bar ? walk({ ...roots.bookmark_bar, type: 'folder' }) : null;
  const rest = ['other', 'synced'].map((k) => roots[k] && walk({ ...roots[k], type: 'folder' })).filter(Boolean);
  return { node: { id: newId(), title, children: [...(bar?.children || []), ...rest] }, count };
}

module.exports = { Library, convert };
