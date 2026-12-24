'use strict';
// Mods are folders with a mod.json plus style.css and/or script.js.
//   type "ui"   -> restyles the browser window itself
//   type "site" -> runs on web pages that match `matches`
const fs = require('fs');
const path = require('path');
const { matchesAny, readJson, slug, validId } = require('./util');

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };

class Mods {
  constructor(app) {
    this.app = app;
    this.userDir = path.join(app.dataDir, 'mods');
    this.dirs = [{ dir: path.join(app.rootDir, 'mods'), builtin: true }, { dir: this.userDir, builtin: false }];
    this.scan();
  }

  scan() {
    this.mods = new Map();
    for (const { dir, builtin } of this.dirs) {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const id of names) {
        if (!validId(id)) continue;
        const folder = path.join(dir, id);
        try {
          const m = readJson(path.join(folder, 'mod.json'));
          this.mods.set(id, {
            id, builtin, folder,
            name: String(m.name || id), description: String(m.description || ''), author: String(m.author || ''),
            version: String(m.version || '1.0.0'), icon: String(m.icon || ''),
            type: m.type === 'ui' ? 'ui' : 'site',
            matches: Array.isArray(m.matches) && m.matches.length ? m.matches.map(String) : ['*://*/*'],
            runAt: m.runAt === 'start' ? 'start' : 'end',
            world: m.world === 'main' ? 'main' : 'isolated',
            options: Array.isArray(m.options) ? m.options : [],
            css: readText(path.join(folder, 'style.css')),
            js: readText(path.join(folder, 'script.js')),
          });
        } catch (err) {
          if (fs.existsSync(path.join(folder, 'mod.json'))) console.error(`Mod "${id}" was skipped:`, err.message);
        }
      }
    }
  }

  isEnabled(id) { return this.app.settings.mods.enabled.includes(id); }

  list() {
    return [...this.mods.values()].map(({ folder, ...m }) => ({ ...m, enabled: this.isEnabled(m.id), values: this.valuesOf(m) }));
  }

  valuesOf(mod) {
    const saved = this.app.settings.mods.values[mod.id] || {};
    return Object.fromEntries(mod.options.filter((o) => o && o.key).map((o) => [o.key, saved[o.key] ?? o.default]));
  }

  cssOf(mod) {
    if (!mod.css) return '';
    const vars = mod.options.filter((o) => o && /^[\w-]+$/.test(o.key || '')).map((o) => {
      const value = String(this.valuesOf(mod)[o.key] ?? '').replace(/[;{}<>]/g, '');
      return `--${o.key}:${value}${o.unit && /^[a-z%]{1,4}$/.test(o.unit) ? o.unit : ''};`;
    }).join('');
    return `${vars ? `:root{${vars}}\n` : ''}${mod.css}`;
  }

  wrap(mod) {
    const info = JSON.stringify({ id: mod.id, name: mod.name, version: mod.version, values: this.valuesOf(mod) });
    // The newline before "}" keeps a trailing // comment from swallowing it.
    return `(function(){const mod=Object.freeze(${info});try{(function(){${mod.js}\n}).call(window)}`
      + `catch(e){console.error("[QuantumWeb mod "+mod.name+"]",e)}})();`;
  }

  active(type) { return [...this.mods.values()].filter((m) => m.type === type && this.isEnabled(m.id)); }

  uiCss() { return this.active('ui').map((m) => this.cssOf(m)).join('\n'); }

  uiScripts() {
    return this.app.settings.mods.allowUiScripts ? this.active('ui').filter((m) => m.js).map((m) => this.wrap(m)) : [];
  }

  forPage(url) {
    const mods = this.active('site').filter((m) => matchesAny(m.matches, url));
    return {
      css: mods.map((m) => this.cssOf(m)).filter(Boolean).join('\n'),
      scripts: mods.filter((m) => m.js).map((m) => ({ code: this.wrap(m), world: m.world, runAt: m.runAt })),
    };
  }

  /** Create or update a user mod from the in-app editor. */
  save(input) {
    const name = String(input.name || '').trim();
    if (!name) throw new Error('Give the mod a name.');
    let id = input.id;
    if (id) {
      if (!validId(id)) throw new Error('Invalid mod id.');
      if (this.mods.get(id)?.builtin) throw new Error('Built-in mods are read-only. Duplicate it to edit.');
    } else {
      const base = slug(name) || 'mod';
      id = base;
      for (let n = 2; this.mods.has(id); n++) id = `${base}-${n}`;
    }
    const folder = path.join(this.userDir, id);
    fs.mkdirSync(folder, { recursive: true });
    const meta = {
      name, description: input.description || '', author: input.author || '', version: input.version || '1.0.0', icon: input.icon || '',
      type: input.type === 'ui' ? 'ui' : 'site', matches: (input.matches || []).map((s) => String(s).trim()).filter(Boolean),
      runAt: input.runAt === 'start' ? 'start' : 'end', world: input.world === 'main' ? 'main' : 'isolated', options: input.options || [],
    };
    fs.writeFileSync(path.join(folder, 'mod.json'), JSON.stringify(meta, null, 2));
    fs.writeFileSync(path.join(folder, 'style.css'), input.css || '');
    fs.writeFileSync(path.join(folder, 'script.js'), input.js || '');
    this.scan();
    return id;
  }

  remove(id) {
    const mod = this.mods.get(id);
    if (!mod || mod.builtin) throw new Error('Only mods you added can be removed.');
    fs.rmSync(path.join(this.userDir, id), { recursive: true, force: true });
    this.scan();
  }

  /** Import a mod folder, a .css file, or a Tampermonkey-style .user.js file. */
  importFrom(file) {
    if (fs.statSync(file).isDirectory()) {
      const meta = readJson(path.join(file, 'mod.json'));
      return this.save({ ...meta, id: undefined, css: readText(path.join(file, 'style.css')), js: readText(path.join(file, 'script.js')) });
    }
    const text = fs.readFileSync(file, 'utf8');
    const base = path.basename(file).replace(/(\.user)?\.(js|css)$/i, '');
    if (/\.css$/i.test(file) && text.includes('==UserStyle==')) return parseUserstyle(text, base).map((m) => this.save(m))[0];
    if (/\.css$/i.test(file)) return this.save({ name: base, type: 'site', matches: ['*://*/*'], css: text });
    return this.save(parseUserscript(text, base));
  }
}

const GM_SHIM = `
const GM_info={script:{name:mod.name,version:mod.version},scriptHandler:'QuantumWeb'};
const unsafeWindow=window;
const GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).append(s);return s};
const GM_getValue=(k,d)=>{const v=localStorage.getItem('qw:'+mod.id+':'+k);return v===null?d:JSON.parse(v)};
const GM_setValue=(k,v)=>localStorage.setItem('qw:'+mod.id+':'+k,JSON.stringify(v));
const GM_deleteValue=(k)=>localStorage.removeItem('qw:'+mod.id+':'+k);
const GM_setClipboard=(t)=>navigator.clipboard.writeText(String(t));
const GM_openInTab=(u)=>window.open(u,'_blank');
const GM_log=(...a)=>console.log(...a);
`;

function parseUserscript(text, fallbackName) {
  const block = /\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/.exec(text)?.[1] || '';
  const tags = {};
  for (const m of block.matchAll(/^\s*\/\/\s*@([\w-]+)[ \t]*(.*)$/gm)) (tags[m[1]] ||= []).push(m[2].trim());
  const matches = [...(tags.match || []), ...(tags.include || [])].filter((p) => p === '*' || p === '<all_urls>' || /^(\*|https?):\/\//.test(p));
  if (!matches.length) throw new Error('This script has no @match line, so there is no page to run it on.');
  const unsupported = ['require', 'resource'].filter((t) => tags[t]);
  const grants = (tags.grant || []).filter((g) => g !== 'none');
  return {
    name: tags.name?.[0] || fallbackName,
    description: (tags.description?.[0] || '') + (unsupported.length ? ` (Note: @${unsupported.join(', @')} is not supported)` : ''),
    author: tags.author?.[0] || '', version: tags.version?.[0] || '1.0.0',
    type: 'site', matches,
    runAt: tags['run-at']?.[0] === 'document-start' ? 'start' : 'end',
    world: !grants.length || grants.includes('unsafeWindow') ? 'main' : 'isolated',
    js: `${GM_SHIM}\n${text}`,
  };
}

/** One control of a user style ("@var range size "Text size" [16, 10, 30, 1, 'px']") as a mod option. */
function styleOption([, type, key, label, raw]) {
  const o = { key, label: label.replace(/^(["'])(.*)\1$/, '$2') };
  const value = raw.trim();
  if (type === 'color') return { ...o, type: 'color', default: /^#[0-9a-f]{3}$/i.test(value) ? value.replace(/[0-9a-f]/gi, '$&$&') : value };
  if (type === 'checkbox') return { ...o, type: 'select', options: [['1', 'On'], ['0', 'Off']], default: value === '1' ? '1' : '0' };
  if (type === 'text') return { ...o, type: 'text', default: value.replace(/^(["'])(.*)\1$/, '$2') };
  let data;
  try { data = JSON.parse(value.replace(/'/g, '"')); } catch { return Number.isFinite(Number(value)) ? { ...o, type: 'number', default: Number(value) } : null; }
  if (type === 'range' || type === 'number') {
    const [first, min, max, step] = data.filter((n) => typeof n === 'number');
    return { ...o, type, default: first, min: min ?? 0, max: max ?? 100, step: step ?? 1, unit: data.find((n) => typeof n === 'string') || '' };
  }
  if (type !== 'select') return null;
  // A star marks the default; "name:Label" gives a value its own label.
  const items = Array.isArray(data) ? data.map((x) => { const [v, l] = String(x).split(':'); return [v.replace(/\*$/, ''), (l || v).replace(/\*$/, ''), String(x).endsWith('*')]; })
    : Object.entries(data).map(([k, v]) => [String(v), k.replace(/\*$/, '').replace(/^.*:/, ''), k.endsWith('*')]);
  return items.length ? { ...o, type: 'select', options: items.map(([v, l]) => [v, l]), default: (items.find((x) => x[2]) || items[0])[0] } : null;
}

/** "@-moz-document" conditions as match patterns. Null when none of them can be expressed. */
function styleMatches(rule) {
  const out = [];
  for (const [, kind, raw] of rule.matchAll(/(domain|url-prefix|url|regexp)\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^)]*)\s*\)/g)) {
    const v = raw.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
    if (kind === 'domain' && /^[\w.-]+$/.test(v)) out.push(`*://${v}/*`, `*://*.${v}/*`);
    else if (kind === 'url-prefix' && (!v || /^https?:?\/{0,2}$/.test(v))) out.push('*://*/*');
    else if (kind === 'url-prefix' && /^https?:\/\/[^/]+\.[a-z]{2,}(:\d+)?$/i.test(v)) out.push(`${v}/*`);
    else if (kind === 'url-prefix' && /^https?:\/\/[^/]+\//.test(v)) out.push(`${v}*`);
    else if (kind === 'url' && /^https?:\/\/[^/]+\//.test(v)) out.push(v);
  }
  return out.length ? [...new Set(out)] : null;
}

/** Stylus-style .user.css. Each group of sites in the file becomes a mod of its own. */
function parseUserstyle(text, fallbackName) {
  const block = /==UserStyle==([\s\S]*?)==\/UserStyle==/.exec(text)?.[1] || '';
  const tag = (name) => new RegExp(`^[\\s*]*@${name}[ \\t]+(.+)$`, 'm').exec(block)?.[1].trim() || '';
  const language = tag('preprocessor') || 'default';
  if (language !== 'default') throw new Error(`This style is written in ${language}, which QuantumWeb can't read. Look for a plain CSS version.`);
  const options = [...block.matchAll(/^[\s*]*@(?:var|advanced)[ \t]+(\w+)[ \t]+([\w-]+)[ \t]+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+)[ \t]*(.*)$/gm)].map(styleOption).filter(Boolean);
  const css = text.replace(/\/\*\s*==UserStyle==[\s\S]*?==\/UserStyle==\s*\*\//, '');
  // Comments and strings may contain braces, so they are stepped over as one piece.
  const skip = (i) => {
    if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); return e < 0 ? css.length : e + 2; }
    if (css[i] !== '"' && css[i] !== "'") return 0;
    let e = i + 1;
    while (e < css.length && css[e] !== css[i]) e += css[e] === '\\' ? 2 : 1;
    return e + 1;
  };
  const groups = new Map();
  let shared = '';
  let unknown = 0;
  for (let i = 0; i < css.length;) {
    const over = skip(i);
    if (over) { shared += css.slice(i, over); i = over; continue; }
    if (!css.startsWith('@-moz-document', i)) { shared += css[i++]; continue; }
    let open = i + 14;
    while (open < css.length && css[open] !== '{') open = skip(open) || open + 1;
    let end = open + 1;
    for (let depth = 1; end < css.length && depth;) { const s = skip(end); if (s) { end = s; continue; } if (css[end] === '{') depth++; if (css[end] === '}') depth--; end++; }
    const matches = styleMatches(css.slice(i + 14, open));
    if (matches) { const key = JSON.stringify(matches); groups.set(key, `${groups.get(key) || ''}${css.slice(open + 1, end - 1).trim()}\n`); } else unknown++;
    i = end;
  }
  shared = shared.replace(/@namespace[^;]*;/g, '').trim();
  const real = shared.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!groups.size) {
    if (unknown || !real) throw new Error('QuantumWeb doesn\'t understand which sites this style is for.');
    groups.set('["*://*/*"]', '');
  }
  const name = tag('name') || fallbackName;
  return [...groups].map(([key, body]) => {
    const matches = JSON.parse(key);
    const site = /:\/\/(?:\*\.)?([^/]+)/.exec(matches[0])[1];
    return { name: groups.size > 1 ? `${name} (${site})` : name, description: tag('description'), author: tag('author'), version: tag('version') || '1.0.0', type: 'site', matches, options, css: `${real ? `${shared}\n` : ''}${body}` };
  });
}

module.exports = { Mods, parseUserscript, parseUserstyle };
