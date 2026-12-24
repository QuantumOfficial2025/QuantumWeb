'use strict';
const { resolveInput, isWeb, hostOf } = require('./util');

/** Tiny arithmetic parser for the address bar ("12*(3+4)"). Never evaluates code. */
function calculate(text) {
  if (!/^[\d\s+\-*/().,^%]+$/.test(text) || !/\d\s*[+\-*/^%]\s*[\d(.-]/.test(text)) return null;
  const s = text.replace(/[\s,]/g, '');
  let i = 0;
  const expr = () => { let v = term(); while (s[i] === '+' || s[i] === '-') v = s[i++] === '+' ? v + term() : v - term(); return v; };
  const term = () => {
    let v = power();
    while (s[i] === '*' || s[i] === '/' || s[i] === '%') { const op = s[i++]; const r = power(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; }
    return v;
  };
  const power = () => { const v = unary(); if (s[i] === '^') { i++; return v ** power(); } return v; };
  const unary = () => { if (s[i] === '-') { i++; return -power(); } if (s[i] === '+') { i++; return unary(); } return atom(); };
  const atom = () => {
    if (s[i] === '(') { i++; const v = expr(); if (s[i++] !== ')') throw new Error('unbalanced'); return v; }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw new Error('number expected');
    i += m[0].length;
    return Number(m[0]);
  };
  try {
    const v = expr();
    return i === s.length && Number.isFinite(v) ? Number(v.toPrecision(12)) : null;
  } catch { return null; }
}

async function remoteSuggestions(app, text) {
  try {
    const res = await app.session.fetch(`https://duckduckgo.com/ac/?type=list&q=${encodeURIComponent(text)}`, { signal: AbortSignal.timeout(900), credentials: 'omit' });
    const data = await res.json();
    return Array.isArray(data?.[1]) ? data[1].filter((s) => typeof s === 'string').slice(0, 5) : [];
  } catch { return []; }
}

/** The address that best continues what was typed ("wea" -> weather.com), or null. */
function completion(app, typed) {
  const text = typed.toLowerCase();
  if (!text || /\s/.test(text) || text.includes('://')) return null;
  const now = Date.now();
  const deep = text.includes('/');
  const found = new Map();
  const add = (url, title, weight) => {
    const m = /^(https?:\/\/)(www\.)?([^/?#]+)(.*)$/i.exec(url);
    if (!m) return;
    const host = (text.startsWith('www.') ? (m[2] || '') : '') + m[3].toLowerCase();
    const full = deep ? host + m[4] : host;
    if (full.length <= text.length || !full.toLowerCase().startsWith(text)) return;
    const hit = found.get(full) || { text: full, title: '', url: deep ? url : `${m[1]}${m[2] || ''}${m[3]}/`, score: 0 };
    hit.score += weight;
    if (deep || m[4] === '/' || !m[4]) hit.title = title || hit.title;
    found.set(full, hit);
  };
  for (const e of app.history.index.values()) add(e.url, e.title, e.count / (1 + (now - e.last) / 12096e5));
  for (const b of app.bookmarks.flat()) add(b.url, b.title, 3);
  return [...found.values()].sort((a, b) => b.score - a.score || a.text.length - b.text.length)[0] || null;
}

/** `complete` asks for an address that can be filled in behind the cursor. */
async function suggest(app, win, raw, complete = false) {
  const text = String(raw || '').trim().slice(0, 500);
  if (!text) return [];
  const { search } = app.settings;
  const out = [];
  const seen = new Set();
  const push = (item) => { const k = `${item.type}|${item.url || item.title}`; if (!seen.has(k)) { seen.add(k); out.push(item); } };

  const space = text.indexOf(' ');
  if (space > 0) {
    const keyword = text.slice(0, space).toLowerCase();
    if (app.plugins.contributions().keywords.some((k) => k.keyword === keyword)) {
      const items = await app.plugins.omnibox(keyword, text.slice(space + 1));
      if (items.length) return items.map((i) => ({ type: 'plugin', ...i }));
    }
  }

  const url = resolveInput(text, search);
  const engine = search.engines.find((e) => space > 0 && e.keyword === text.slice(0, space).toLowerCase()) || search.engines.find((e) => e.id === search.engine) || search.engines[0];
  const rest = complete ? completion(app, String(raw).trimStart()) : null;
  if (rest) push({ type: 'url', title: rest.text, subtitle: rest.title || 'Go to site', url: rest.url, icon: app.favicons.get(rest.url), complete: rest.text });
  const isSearch = url === engine.url.replace('%s', encodeURIComponent(text)) || (space > 0 && engine.keyword === text.slice(0, space).toLowerCase());
  push(isSearch
    ? { type: 'search', title: engine.keyword === text.slice(0, space).toLowerCase() && space > 0 ? text.slice(space + 1) : text, subtitle: `Search ${engine.name}`, url }
    : { type: 'url', title: text, subtitle: 'Go to site', url });

  const sum = calculate(text);
  if (sum !== null) push({ type: 'calc', title: String(sum), subtitle: 'Press Enter to copy', copy: String(sum) });

  const words = text.toLowerCase().split(/\s+/);
  const match = (title, u) => { const hay = `${title} ${u}`.toLowerCase(); return words.every((w) => hay.includes(w)); };
  for (const t of win.tabs) if (t.id !== win.active && match(t.title, t.url)) { push({ type: 'tab', title: t.title, subtitle: 'Switch to tab', url: t.url, tabId: t.id, icon: t.favicon }); if (out.length > 4) break; }

  for (const b of app.bookmarks.flat().filter((x) => match(x.title, x.url)).slice(0, 4)) push({ type: 'bookmark', title: b.title, subtitle: b.url, url: b.url, icon: app.favicons.get(b.url) });
  const known = new Set(out.map((o) => o.url));
  for (const h of app.history.suggest(words, 6)) if (!known.has(h.url)) push({ type: 'history', title: h.title || hostOf(h.url), subtitle: h.url, url: h.url, icon: app.favicons.get(h.url) });

  if (search.suggestions && !win.isPrivate && isSearch && text.length > 1) {
    for (const s of await remoteSuggestions(app, text)) if (s.toLowerCase() !== text.toLowerCase()) push({ type: 'search', title: s, subtitle: `Search ${engine.name}`, url: engine.url.replace('%s', encodeURIComponent(s)) });
  }
  return out.filter((o) => !o.url || isWeb(o.url) || o.type !== 'history').slice(0, 9);
}

module.exports = { suggest, calculate, completion };
