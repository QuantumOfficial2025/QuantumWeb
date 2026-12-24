'use strict';
// Ad and tracker blocking plus header/HTTPS policy. Understands the common subset of
// Adblock syntax: "||domain^" (with $third-party), "@@||domain^", hosts files,
// plain domains, and "site##selector" element hiding.
const fs = require('fs');
const path = require('path');
const { hostOf, isWeb, isLocalHost, parseUrl } = require('./util');

const BUILTIN = fs.readFileSync(path.join(__dirname, 'blocklist.txt'), 'utf8');

function parseFilters(text, into) {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('!') || line.startsWith('[') || (line.startsWith('#') && !line.startsWith('##'))) continue;

    const hide = line.indexOf('##');
    if (hide >= 0) {
      const selector = line.slice(hide + 2);
      if (/[{}]|\*\/|\/\*|:-abp|:has-text|:xpath|^\+js/.test(selector)) continue;
      const hosts = line.slice(0, hide).split(',').filter((h) => h && !h.startsWith('~'));
      if (!hosts.length && hide === 0) into.generic.push(selector);
      for (const h of hosts) (into.cosmetic.get(h) || into.cosmetic.set(h, []).get(h)).push(selector);
      continue;
    }
    const allow = line.startsWith('@@');
    const m = /^(?:@@)?\|\|([a-z0-9.-]+)\^?(?:\$(.*))?$/i.exec(line);
    if (m) {
      const opts = (m[2] || '').split(',').filter(Boolean);
      // Skip rules whose options we cannot honour, rather than over-blocking.
      if (opts.some((o) => o !== 'third-party' && o !== '3p')) continue;
      (allow ? into.allow : into.block).set(m[1].toLowerCase(), opts.length ? 'third' : 'all');
      continue;
    }
    const host = /^(?:(?:0\.0\.0\.0|127\.0\.0\.1)\s+)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i.exec(line);
    if (host && !/^\d+(\.\d+){3}$/.test(host[1])) into.block.set(host[1].toLowerCase(), 'third');
  }
}

/** Walk up the domain ("a.b.c" -> "b.c" -> "c") looking for a rule. */
function lookup(map, host) {
  for (let h = host; h; h = h.slice(h.indexOf('.') + 1)) {
    if (map.has(h)) return map.get(h);
    if (!h.includes('.')) break;
  }
  return undefined;
}

// Good enough "registrable domain" without shipping the public suffix list.
function siteOf(host) {
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const secondLevel = /^(co|com|org|net|gov|edu|ac|or|ne|go)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2;
  return parts.slice(secondLevel ? -3 : -2).join('.');
}

class Blocker {
  constructor(app) {
    this.app = app;
    this.listDir = path.join(app.dataDir, 'filters');
    this.total = 0;
    this.rebuild();
  }

  rebuild() {
    const rules = { block: new Map(), allow: new Map(), cosmetic: new Map(), generic: [] };
    parseFilters(BUILTIN, rules);
    const { filterLists, customFilters } = this.app.settings.privacy;
    for (const list of filterLists) {
      try { parseFilters(fs.readFileSync(path.join(this.listDir, `${list.id}.txt`), 'utf8'), rules); } catch { /* not downloaded yet */ }
    }
    parseFilters(customFilters || '', rules);
    this.rules = rules;
  }

  async updateLists(ses) {
    const lists = this.app.settings.privacy.filterLists;
    fs.mkdirSync(this.listDir, { recursive: true });
    const results = await Promise.all(lists.map(async (list) => {
      try {
        const res = await ses.fetch(list.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (text.length > 30e6) throw new Error('List is too large');
        fs.writeFileSync(path.join(this.listDir, `${list.id}.txt`), text);
        return { id: list.id, ok: true, updated: Date.now() };
      } catch (err) { return { id: list.id, ok: false, error: err.message }; }
    }));
    this.rebuild();
    return results;
  }

  siteAllowed(host) { return this.app.settings.privacy.blockerAllow.includes(host); }

  shouldBlock(url, pageUrl) {
    if (!this.app.settings.privacy.blocker || !isWeb(pageUrl)) return false;
    const host = parseUrl(url)?.hostname;
    const pageHost = hostOf(pageUrl);
    if (!host || this.siteAllowed(pageHost)) return false;
    const rule = lookup(this.rules.block, host);
    if (!rule || lookup(this.rules.allow, host)) return false;
    return rule === 'all' || siteOf(host) !== siteOf(pageHost);
  }

  cssFor(url) {
    const host = hostOf(url);
    if (!this.app.settings.privacy.blocker || !host || this.siteAllowed(host)) return '';
    const selectors = [...this.rules.generic];
    for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) selectors.push(...(this.rules.cosmetic.get(h) || []));
    // One rule per selector: a single invalid selector would void a whole group.
    return selectors.map((s) => `${s}{display:none!important}`).join('\n');
  }

  attach(ses) {
    const filter = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };
    ses.webRequest.onBeforeRequest(filter, (details, done) => {
      const isMain = details.resourceType === 'mainFrame';
      if (isMain) {
        const u = parseUrl(details.url);
        const owner = this.app.tabByContentsId(details.webContentsId);
        if (owner) owner.method = details.method; // a sent form must never be repeated by itself
        if (this.app.settings.privacy.httpsOnly && u?.protocol === 'http:' && !isLocalHost(u.hostname)
          && !this.app.httpAllowed.has(u.hostname)) {
          u.protocol = 'https:';
          return done({ redirectURL: u.href });
        }
        return done({});
      }
      const tab = this.app.tabByContentsId(details.webContentsId);
      if (tab && this.shouldBlock(details.url, tab.url)) {
        this.total++;
        tab.blocked++;
        tab.win.changed();
        return done({ cancel: true });
      }
      done({});
    });
    ses.webRequest.onBeforeSendHeaders(filter, (details, done) => {
      if (!this.app.settings.privacy.gpc) return done({});
      done({ requestHeaders: { ...details.requestHeaders, 'Sec-GPC': '1', DNT: '1' } });
    });
  }
}

module.exports = { Blocker, parseFilters, siteOf };
