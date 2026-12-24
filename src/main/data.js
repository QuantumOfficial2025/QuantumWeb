'use strict';
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { shell, dialog } = require('electron');
const { hostOf, isWeb, parseUrl } = require('./util');

const newId = () => randomUUID().slice(0, 12);

class History {
  constructor(app) {
    this.store = app.store('history.json', []);
    this.index = new Map(); // url -> { url, title, count, last }
    for (const v of this.store.data) this.addToIndex(v);
  }

  addToIndex(v) {
    const e = this.index.get(v.url) || { url: v.url, title: '', count: 0, last: 0 };
    e.title = v.title || e.title;
    e.count++;
    e.last = Math.max(e.last, v.time);
    this.index.set(v.url, e);
  }

  reindex() { this.index.clear(); for (const v of this.store.data) this.addToIndex(v); }

  add(url, title) {
    if (!isWeb(url)) return;
    const list = this.store.data;
    const last = list[list.length - 1];
    if (last && last.url === url && Date.now() - last.time < 30_000) { last.time = Date.now(); return; }
    const visit = { id: newId(), url, title: title || '', time: Date.now() };
    list.push(visit);
    if (list.length > 20_000) { list.splice(0, 1000); this.reindex(); } else this.addToIndex(visit);
    this.store.save();
  }

  setTitle(url, title) {
    const list = this.store.data;
    for (let i = list.length - 1; i >= Math.max(0, list.length - 30); i--) {
      if (list[i].url === url) { list[i].title = title; break; }
    }
    const e = this.index.get(url);
    if (e) { e.title = title; this.store.save(); }
  }

  search(query = '', limit = 300, before = Infinity) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    for (let i = this.store.data.length - 1; i >= 0 && out.length < limit; i--) {
      const v = this.store.data[i];
      if (v.time >= before) continue;
      const hay = `${v.title} ${v.url}`.toLowerCase();
      if (words.every((w) => hay.includes(w))) out.push(v);
    }
    return out;
  }

  suggest(words, limit) {
    const now = Date.now();
    const hits = [];
    for (const e of this.index.values()) {
      const url = e.url.toLowerCase();
      if (!words.every((w) => url.includes(w) || e.title.toLowerCase().includes(w))) continue;
      const host = hostOf(e.url);
      const days = (now - e.last) / 864e5;
      hits.push({ ...e, score: Math.log2(e.count + 1) * 2 + 4 / (1 + days) + (host.startsWith(words[0]) ? 6 : 0) + (url.endsWith(`${host}/`) ? 1 : 0) });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Sites visited most, newer visits counting for more. */
  top(limit, skip = []) {
    const now = Date.now();
    const sites = new Map();
    for (const e of this.index.values()) {
      const m = /^(https?:\/\/)([^/?#]+)/i.exec(e.url);
      const host = m && hostOf(e.url);
      if (!host || skip.includes(host)) continue;
      const score = e.count / (1 + (now - e.last) / 6048e5);
      const s = sites.get(host) || { title: host, url: `${m[0]}/`, score: 0 };
      s.score += score;
      sites.set(host, s);
    }
    return [...sites.values()].sort((a, b) => b.score - a.score).slice(0, limit).map(({ title, url }) => ({ title, url }));
  }

  remove(ids) {
    const drop = new Set(ids);
    this.store.data = this.store.data.filter((v) => !drop.has(v.id));
    this.reindex();
    this.store.save();
  }

  clear(since = 0) {
    this.store.data = this.store.data.filter((v) => v.time < since);
    this.reindex();
    this.store.save();
  }
}

class Bookmarks {
  constructor(app) {
    this.store = app.store('bookmarks.json', { id: 'bar', title: 'Bookmarks', children: [] });
  }

  get root() { return this.store.data; }

  flat() {
    const out = [];
    const walk = (node, folder) => {
      for (const c of node.children) if (c.children) walk(c, c.title); else out.push({ id: c.id, title: c.title, url: c.url, folder });
    };
    walk(this.root, '');
    return out;
  }

  locate(id, node = this.root) {
    for (let i = 0; i < node.children.length; i++) {
      const c = node.children[i];
      if (c.id === id) return { node: c, parent: node, index: i };
      const deep = c.children && this.locate(id, c);
      if (deep) return deep;
    }
    return null;
  }

  folder(id) { return id && id !== 'bar' ? this.locate(id)?.node : this.root; }
  byUrl(url) { return this.flat().find((b) => b.url === url); }

  add({ title, url, folder = false }, parentId = 'bar') {
    const parent = this.folder(parentId);
    if (!parent?.children) throw new Error('That folder no longer exists.');
    const node = folder ? { id: newId(), title: title || 'New folder', children: [] } : { id: newId(), title: title || url, url };
    parent.children.push(node);
    this.store.save();
    return node;
  }

  update(id, { title, url }) {
    const hit = this.locate(id);
    if (!hit) return;
    if (title !== undefined) hit.node.title = String(title);
    if (url !== undefined && hit.node.url) hit.node.url = String(url);
    this.store.save();
  }

  remove(id) {
    const hit = this.locate(id);
    if (hit) { hit.parent.children.splice(hit.index, 1); this.store.save(); }
  }

  move(id, parentId, index) {
    const hit = this.locate(id);
    const parent = this.folder(parentId);
    if (!hit || !parent?.children || hit.node === parent || (hit.node.children && this.locate(parentId, hit.node))) return;
    hit.parent.children.splice(hit.index, 1);
    if (hit.parent === parent && hit.index < index) index--;
    parent.children.splice(Math.max(0, Math.min(index ?? parent.children.length, parent.children.length)), 0, hit.node);
    this.store.save();
  }

  /** The bookmark file format every browser can read and write. */
  exportHtml() {
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const walk = (node, pad) => node.children.map((c) => (c.children
      ? `${pad}<DT><H3>${esc(c.title)}</H3>\n${pad}<DL><p>\n${walk(c, `${pad}    `)}${pad}</DL><p>\n`
      : `${pad}<DT><A HREF="${esc(c.url)}">${esc(c.title)}</A>\n`)).join('');
    return `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n${walk(this.root, '    ')}</DL><p>\n`;
  }

  importHtml(html) {
    const un = (s) => s.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e])).trim();
    const top = { id: newId(), title: `Imported ${new Date().toLocaleDateString()}`, children: [] };
    const stack = [top];
    let pending = null;
    let count = 0;
    for (const m of html.matchAll(/<H3[^>]*>([\s\S]*?)<\/H3>|<A\s[^>]*?HREF="([^"]*)"[^>]*>([\s\S]*?)<\/A>|<(\/?)DL>/gi)) {
      const here = stack[stack.length - 1];
      if (m[1] !== undefined) { pending = { id: newId(), title: un(m[1]), children: [] }; here.children.push(pending); }
      else if (m[2] !== undefined) { const url = un(m[2]); if (isWeb(url)) { here.children.push({ id: newId(), title: un(m[3]) || url, url }); count++; } }
      else if (m[4]) { if (stack.length > 1) stack.pop(); }
      else { stack.push(pending || here); pending = null; }
    }
    if (count) { this.root.children.push(top); this.store.save(); }
    return count;
  }
}

const RISKY = /\.(exe|msi|msix|bat|cmd|com|scr|ps1|vbs|vbe|js|jse|wsf|hta|lnk|reg|jar|cpl|dll|appx)$/i;

class Downloads {
  constructor(app) {
    this.app = app;
    this.store = app.store('downloads.json', []);
    this.items = new Map(); // id -> live DownloadItem
    for (const d of this.store.data) if (d.state === 'progressing') d.state = 'interrupted';
  }

  attach(ses, isPrivate) {
    ses.on('will-download', (_e, item, wc) => {
      const { folder, ask } = this.app.settings.downloads;
      const name = item.getFilename();
      if (!ask) {
        const dir = folder && fs.existsSync(folder) ? folder : this.app.electron.getPath('downloads');
        const { name: base, ext } = path.parse(name);
        let target = path.join(dir, name);
        for (let n = 1; fs.existsSync(target) || [...this.items.values()].some((i) => i.getSavePath() === target); n++) target = path.join(dir, `${base} (${n})${ext}`);
        item.setSavePath(target);
      }
      const rec = {
        id: newId(), url: item.getURL(), name, path: item.getSavePath(), state: 'progressing',
        received: 0, total: item.getTotalBytes(), started: Date.now(), speed: 0, paused: false, private: isPrivate,
      };
      this.store.data.unshift(rec);
      this.store.data.length = Math.min(this.store.data.length, 500);
      this.items.set(rec.id, item);
      const win = (wc && this.app.tabByContentsId(wc.id)?.win) || this.app.activeWindow();
      let mark = { time: Date.now(), bytes: 0 };
      item.on('updated', (_ev, state) => {
        const now = Date.now();
        const received = item.getReceivedBytes();
        if (now - mark.time > 900) { rec.speed = ((received - mark.bytes) / (now - mark.time)) * 1000; mark = { time: now, bytes: received }; }
        Object.assign(rec, {
          received, total: item.getTotalBytes(), paused: item.isPaused(), path: item.getSavePath(),
          name: path.basename(item.getSavePath() || name), state: state === 'interrupted' ? 'interrupted' : 'progressing',
        });
        this.notify();
      });
      item.once('done', (_ev, state) => {
        Object.assign(rec, { state, received: item.getReceivedBytes(), path: item.getSavePath(), name: path.basename(item.getSavePath() || name), speed: 0, finished: Date.now() });
        this.items.delete(rec.id);
        win?.toast(state === 'completed' ? `Downloaded ${rec.name}` : `Download ${state}: ${rec.name}`);
        this.notify();
      });
      win?.toast(`Downloading ${name}`);
      this.notify();
    });
  }

  /** How far all running downloads are together, 0 to 1. */
  progress() {
    const live = this.store.data.filter((d) => this.items.has(d.id) && d.total > 0);
    const total = live.reduce((n, d) => n + d.total, 0);
    return total ? live.reduce((n, d) => n + d.received, 0) / total : 0;
  }

  notify() { this.store.save(); this.app.broadcast('downloads'); }
  get(id) { return this.store.data.find((d) => d.id === id); }

  async action(id, action, win) {
    const rec = this.get(id);
    const item = this.items.get(id);
    if (!rec) return;
    if (action === 'pause') item?.pause();
    else if (action === 'resume') item?.resume();
    else if (action === 'cancel') item?.cancel();
    else if (action === 'remove') { item?.cancel(); this.store.data = this.store.data.filter((d) => d !== rec); }
    else if (action === 'retry') win.session.downloadURL(rec.url);
    else if (action === 'show') shell.showItemInFolder(rec.path);
    else if (action === 'open') {
      if (!fs.existsSync(rec.path)) return win.toast('That file has been moved or deleted.');
      if (RISKY.test(rec.path)) {
        const { response } = await dialog.showMessageBox(win.win, {
          type: 'warning', buttons: ['Cancel', 'Open anyway'], defaultId: 0, cancelId: 0, title: 'Open this file?',
          message: `"${rec.name}" can run programs on your computer.`, detail: `It came from ${parseUrl(rec.url)?.hostname || 'an unknown site'}. Only open it if you trust where it came from.`,
        });
        if (response !== 1) return;
      }
      const err = await shell.openPath(rec.path);
      if (err) win.toast(err);
    }
    this.notify();
  }

  clear() { this.store.data = this.store.data.filter((d) => d.state === 'progressing'); this.notify(); }
}

/** Per-site permission choices, asked once and remembered. */
class Permissions {
  constructor(app) {
    this.app = app;
    this.store = app.store('permissions.json', {});
  }

  static label = {
    camera: 'use your camera', microphone: 'use your microphone', geolocation: 'know your location', notifications: 'show notifications',
    'clipboard-read': 'read your clipboard', midi: 'use your MIDI devices', midiSysex: 'use your MIDI devices', 'idle-detection': 'know when you are away',
    'window-management': 'manage windows on your displays', openExternal: 'open another app', 'storage-access': 'use its cookies on this site',
    'top-level-storage-access': 'use its cookies on this site', keyboardLock: 'capture your keyboard', fileSystem: 'edit files you choose',
    'speaker-selection': 'choose an audio output',
  };

  static harmless = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'background-sync', 'accelerometer', 'gyroscope', 'magnetometer', 'sensors', 'accessibility-events', 'payment-handler', 'mediaKeySystem']);

  get(origin, perm) { return this.store.data[origin]?.[perm]; }

  set(origin, perm, value) {
    const site = (this.store.data[origin] ||= {});
    if (value) site[perm] = value; else delete site[perm];
    if (!Object.keys(site).length) delete this.store.data[origin];
    this.store.save();
  }

  attach(ses, isPrivate) {
    const temp = new Map(); // private windows never write choices to disk
    const recall = (origin, p) => (isPrivate ? temp.get(`${origin} ${p}`) : this.get(origin, p));
    const names = (permission, d) => {
      if (permission !== 'media') return [permission];
      const types = d?.mediaTypes || (d?.mediaType ? [d.mediaType] : []);
      const out = [types.includes('video') && 'camera', types.includes('audio') && 'microphone'].filter(Boolean);
      return out.length ? out : ['camera', 'microphone'];
    };

    ses.setPermissionCheckHandler((_wc, permission, origin, details) => {
      if (Permissions.harmless.has(permission)) return true;
      const o = parseUrl(origin)?.origin;
      return !!o && names(permission, details).every((p) => recall(o, p) === 'allow');
    });

    ses.setPermissionRequestHandler(async (wc, permission, done, details) => {
      if (Permissions.harmless.has(permission)) return done(true);
      const tab = this.app.tabByContentsId(wc.id);
      const origin = parseUrl(details.securityOrigin || details.requestingUrl || wc.getURL())?.origin;
      const wanted = names(permission, details);
      if (!tab || !origin || origin === 'null' || !wanted.every((p) => Permissions.label[p])) return done(false);
      if (permission !== 'openExternal') {
        const known = wanted.map((p) => recall(origin, p));
        if (known.includes('block')) return done(false);
        if (known.every((v) => v === 'allow')) return done(true);
      }
      const target = permission === 'openExternal' ? parseUrl(details.externalURL)?.protocol : '';
      const answer = await tab.win.ask('permission', {
        tabId: tab.id, origin, text: `${wanted.map((p) => Permissions.label[p]).join(' and ')}${target ? ` (${target} link)` : ''}`,
        once: permission === 'openExternal',
      });
      if (permission !== 'openExternal' && (answer === 'allow' || answer === 'block')) {
        for (const p of wanted) { if (isPrivate) temp.set(`${origin} ${p}`, answer); else this.set(origin, p, answer); }
      }
      done(answer === 'allow');
    });
  }
}

class Favicons {
  constructor(app) {
    this.store = app.store('favicons.json', {});
  }

  get(url) { return this.store.data[hostOf(url)] || ''; }

  forUrls(urls) {
    const out = {};
    for (const u of urls) { const h = hostOf(u); if (h && !(h in out)) out[h] = this.store.data[h] || ''; }
    return out;
  }

  /** Fetched through the tab's own session, then kept as a data: URL so the UI never touches the network. */
  async load(ses, iconUrl, pageUrl, remember) {
    try {
      let data = iconUrl;
      if (!iconUrl.startsWith('data:')) {
        const res = await ses.fetch(iconUrl);
        const type = (res.headers.get('content-type') || 'image/x-icon').split(';')[0];
        if (!res.ok || !/^image\//.test(type)) return '';
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.length || buf.length > 60_000) return '';
        data = `data:${type};base64,${buf.toString('base64')}`;
      }
      if (!/^data:image\//.test(data) || data.length > 90_000) return '';
      const host = hostOf(pageUrl);
      if (remember && host) {
        const d = this.store.data;
        delete d[host];
        d[host] = data;
        const keys = Object.keys(d);
        if (keys.length > 600) delete d[keys[0]];
        this.store.save();
      }
      return data;
    } catch { return ''; }
  }
}

module.exports = { History, Bookmarks, Downloads, Permissions, Favicons, newId };
