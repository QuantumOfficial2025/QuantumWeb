'use strict';
const fs = require('fs');
const path = require('path');

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Deep-merge `extra` over a copy of `base`. Arrays and scalars are replaced. */
function merge(base, extra) {
  if (!isPlainObject(base) || !isPlainObject(extra)) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const key of Object.keys(extra)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    out[key] = key in base ? merge(base[key], extra[key]) : extra[key];
  }
  return out;
}

function parseUrl(s) {
  try { return new URL(s); } catch { return null; }
}

const isWeb = (url) => /^https?:\/\//i.test(url || '');
const isInternal = (url) => /^quantum:\/\//i.test(url || '');
const hostOf = (url) => (parseUrl(url)?.hostname || '').replace(/^www\./, '');

const isLocalHost = (host) =>
  /^(localhost|127(\.\d+){3}|\[::1\]|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/.test(host)
  || host.endsWith('.localhost') || host.endsWith('.local');

/** Turn address-bar text into a URL: a real address, a keyword search, or a search. */
function resolveInput(text, search) {
  const input = String(text || '').trim();
  if (!input) return null;
  if (/^(https?|quantum|file|view-source|chrome-extension):/i.test(input)) return input;
  if (/^(about:blank)$/i.test(input)) return input;
  // Never run javascript:/data: typed or pasted into the address bar; search for it instead.

  const space = input.indexOf(' ');
  if (space > 0) {
    const engine = search.engines.find((e) => e.keyword && e.keyword === input.slice(0, space).toLowerCase());
    if (engine) return engine.url.replace('%s', encodeURIComponent(input.slice(space + 1).trim()));
  }

  if (!/\s/.test(input)) {
    const candidate = parseUrl(`http://${input}`);
    if (candidate) {
      const host = candidate.hostname;
      const typedHost = input.split(/[/?#]/)[0].replace(/:\d+$/, '');
      const ipv4 = /^\d+(\.\d+){3}$/.test(typedHost);
      const localName = /^(localhost|\[::1\]|.+\.local(host)?)$/i.test(typedHost);
      const withPort = /^[a-z0-9-]+:\d{2,5}([/?#]|$)/i.test(input);
      if (ipv4 || localName || withPort) return candidate.href;
      const tld = /\.([a-z\u00a1-\uffff][a-z0-9\u00a1-\uffff-]+)\.?$/i.exec(typedHost)?.[1].toLowerCase();
      // "node.js" or "notes.txt" is far more likely to be a search than a site.
      const fileLike = /^(js|ts|jsx|tsx|txt|json|html?|css|exe|pdf|png|jpe?g|gif|svg|docx?|xlsx?)$/;
      if (host && tld && !fileLike.test(tld) && !typedHost.includes('@')) return `https://${input}`;
    }
  }
  const engine = search.engines.find((e) => e.id === search.engine) || search.engines[0];
  return engine.url.replace('%s', encodeURIComponent(input));
}

/** Chrome-style match patterns: "*://*.example.com/path*", "<all_urls>". */
function matchPattern(pattern, url) {
  const u = parseUrl(url);
  if (!u || !isWeb(url)) return false;
  if (pattern === '<all_urls>' || pattern === '*') return true;
  const m = /^(\*|https?):\/\/(\*|(?:\*\.)?[^/*]+)(\/.*)$/.exec(pattern);
  if (!m) return false;
  const [, scheme, host, pathGlob] = m;
  if (scheme !== '*' && `${scheme}:` !== u.protocol) return false;
  if (host !== '*') {
    if (host.startsWith('*.')) {
      const base = host.slice(2);
      if (u.hostname !== base && !u.hostname.endsWith(`.${base}`)) return false;
    } else if (host !== u.hostname && host !== u.host) return false;
  }
  return globToRegExp(pathGlob).test(u.pathname + u.search);
}

const globToRegExp = (glob) =>
  new RegExp(`^${glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*')}$`);

const matchesAny = (patterns, url) => (patterns || []).some((p) => matchPattern(p, url));

/** Resolve `rel` inside `root`; null when it would escape it. */
function safeJoin(root, rel) {
  let decoded;
  try { decoded = decodeURIComponent(rel); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const base = path.resolve(root);
  const full = path.resolve(base, `.${path.sep}${decoded.replace(/^[/\\]+/, '')}`);
  return full === base || full.startsWith(base + path.sep) ? full : null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const mimeOf = (file) => MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';

async function serveFile(root, rel, headers = {}) {
  const file = safeJoin(root, rel);
  if (!file) return new Response('Forbidden', { status: 403 });
  try {
    const body = await fs.promises.readFile(file);
    return new Response(body, { headers: { 'Content-Type': mimeOf(file), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', ...headers } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const validId = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(s);
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

module.exports = {
  merge, isPlainObject, parseUrl, isWeb, isInternal, hostOf, isLocalHost, resolveInput, matchPattern, matchesAny,
  safeJoin, serveFile, mimeOf, slug, validId, readJson,
};
