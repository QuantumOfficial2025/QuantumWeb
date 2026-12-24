'use strict';
// Saved logins. Passwords are encrypted with the Windows account key (DPAPI, through
// safeStorage), so the file is useless to other users or on another computer.
// Nothing is filled until the user picks an account, and only on the exact same origin.
const { safeStorage } = require('electron');
const { parseUrl, isLocalHost } = require('./util');
const { newId } = require('./data');

class Passwords {
  constructor(app) {
    this.app = app;
    this.store = app.store('passwords.json', { logins: [], never: [] });
    this.recent = new WeakMap(); // tab -> last login it offered, so one sign-in asks once
  }

  get enabled() { return this.app.settings.passwords.enabled; }

  /** Origin of a page we may save for: encrypted, or on this computer/network. */
  originOf(url) {
    const u = parseUrl(url);
    return u && (u.protocol === 'https:' || (u.protocol === 'http:' && isLocalHost(u.hostname))) ? u.origin : '';
  }

  forOrigin(origin) { return origin ? this.store.data.logins.filter((l) => l.origin === origin) : []; }
  list() { return this.store.data.logins.map(({ id, origin, username, saved }) => ({ id, origin, username, saved })); }
  never() { return this.store.data.never; }

  async reveal(id) {
    const login = this.store.data.logins.find((l) => l.id === id);
    if (!login) throw new Error('That login no longer exists.');
    try { return (await safeStorage.decryptStringAsync(Buffer.from(login.secret, 'base64'))).result; } catch { throw new Error('This password was saved by a different Windows account and can\'t be opened.'); }
  }

  async save(origin, username, password) {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Windows encryption is not available, so passwords can\'t be saved safely.');
    const secret = (await safeStorage.encryptStringAsync(password)).toString('base64');
    const { logins } = this.store.data;
    const old = logins.find((l) => l.origin === origin && l.username === username);
    if (old) Object.assign(old, { secret, saved: Date.now() }); else logins.push({ id: newId(), origin, username, secret, saved: Date.now() });
    this.store.save();
    this.app.broadcast('passwords');
  }

  remove(id) { this.store.data.logins = this.store.data.logins.filter((l) => l.id !== id); this.store.save(); this.app.broadcast('passwords'); }
  allowAgain(origin) { this.store.data.never = this.store.data.never.filter((o) => o !== origin); this.store.save(); this.app.broadcast('passwords'); }

  /** Called when a page's sign-in form is sent. */
  async offer(tab, url, { username, password }) {
    const origin = this.originOf(url);
    if (!this.enabled || tab.win.isPrivate || !origin || this.never().includes(origin)) return;
    if (typeof password !== 'string' || !password || password.length > 1000) return;
    const user = String(username || '').slice(0, 300);
    const key = `${origin}\n${user}\n${password}`;
    if (this.recent.get(tab) === key) return;
    this.recent.set(tab, key);
    const old = this.forOrigin(origin).find((l) => l.username === user);
    if (old) { try { if (await this.reveal(old.id) === password) return; } catch { /* unreadable: offer to replace it */ } }
    const answer = await tab.win.ask('password', { tabId: tab.id, origin, username: user, update: !!old });
    if (answer === 'save') {
      try { await this.save(origin, user, password); tab.win.toast('Password saved'); } catch (err) { tab.win.toast(err.message); }
    }
    if (answer === 'never') { this.never().push(origin); this.store.save(); }
  }

  async fill(tab, id) {
    const login = this.store.data.logins.find((l) => l.id === id);
    const password = login && await this.reveal(id);
    // Checked last, against the page loaded at this very moment: it may have changed while decrypting.
    if (!login || !tab?.wc || this.originOf(tab.wc.mainFrame.url) !== login.origin) throw new Error('That login belongs to a different site.');
    tab.wc.send('fill-credentials', { username: login.username, password });
    tab.wc.focus();
  }

  /** CSV as exported by Chrome, Edge, Brave and Firefox. */
  async importCsv(text) {
    const rows = parseCsv(text.replace(/^\uFEFF/, ''));
    const head = (rows.shift() || []).map((c) => c.trim().toLowerCase());
    const [url, user, pass] = [['url', 'login_uri', 'website'], ['username', 'login_username', 'user'], ['password', 'login_password']].map((names) => head.findIndex((c) => names.includes(c)));
    if (url < 0 || pass < 0) throw new Error('That file has no "url" and "password" columns.');
    let count = 0;
    for (const r of rows) {
      const origin = this.originOf(r[url]);
      if (origin && r[pass]) { await this.save(origin, r[user] || '', r[pass]); count++; }
    }
    return count;
  }
}

function parseCsv(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.some(Boolean));
}

module.exports = { Passwords, parseCsv };
