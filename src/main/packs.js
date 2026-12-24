'use strict';
// A pack is one file with a look, mods and buttons in it, for sharing a setup.
// It can never turn on plugins, extensions, window scripts or any mod that contains a script.
const { isPlainObject } = require('./util');
const { cleanButtons } = require('./buttons');

const CHOICES = {
  appearance: { density: ['compact', 'normal', 'roomy'], windowControls: ['windows', 'mac'] },
  tabs: { position: ['top', 'bottom', 'left', 'right'], style: ['rounded', 'pill', 'square', 'underline', 'slanted'] },
  toolbar: { position: ['top', 'bottom'], omniboxAlign: ['left', 'center'], bookmarksBar: ['always', 'newtab', 'never'] },
};
const NUMBERS = { fontSize: [10, 20], radius: [0, 24], contentInset: [0, 24] };
const text = (v, max) => String(v ?? '').slice(0, max);

function cleanLook(look) {
  const out = {};
  for (const [part, keys] of Object.entries(CHOICES)) {
    out[part] = {};
    for (const [key, allowed] of Object.entries(keys)) if (allowed.includes(look?.[part]?.[key])) out[part][key] = look[part][key];
  }
  for (const [key, [min, max]] of Object.entries(NUMBERS)) {
    const v = Number(look?.appearance?.[key]);
    if (look?.appearance?.[key] !== undefined && Number.isFinite(v)) out.appearance[key] = Math.min(max, Math.max(min, v));
  }
  if (typeof look?.appearance?.font === 'string') out.appearance.font = text(look.appearance.font, 100);
  return out;
}

const cleanMod = (m) => ({
  name: text(m.name, 80) || 'Mod', description: text(m.description, 300), author: text(m.author, 80), version: text(m.version, 20) || '1.0.0', icon: text(m.icon, 8),
  type: m.type === 'ui' ? 'ui' : 'site', matches: (Array.isArray(m.matches) ? m.matches : []).slice(0, 200).map((x) => text(x, 300)), runAt: m.runAt === 'start' ? 'start' : 'end',
  world: m.world === 'main' ? 'main' : 'isolated', options: (Array.isArray(m.options) ? m.options : []).filter((o) => isPlainObject(o) && /^[\w-]+$/.test(o.key || '')).slice(0, 60),
  css: text(m.css, 600_000), js: text(m.js, 600_000),
});

/** Check a pack read from a file and return a clean copy of it. */
function readPack(app, data) {
  if (!isPlainObject(data) || !data.quantumpack) throw new Error('That file is not a QuantumWeb pack.');
  return {
    name: text(data.name, 60) || 'Unnamed pack', author: text(data.author, 60),
    look: isPlainObject(data.look) ? cleanLook(data.look) : null,
    theme: isPlainObject(data.theme?.colors) ? app.cleanTheme({ ...data.theme, id: undefined }) : null,
    css: text(data.css, 200_000),
    mods: (Array.isArray(data.mods) ? data.mods : []).filter(isPlainObject).slice(0, 60).map(cleanMod),
    buttons: cleanButtons(data.buttons).map((b) => ({ ...b, id: undefined })),
  };
}

/** What the user sees before saying yes. */
const summary = (p) => ({
  name: p.name, author: p.author, theme: p.theme?.name || '', look: !!p.look, css: !!p.css.trim(),
  mods: p.mods.map((m) => ({ name: m.name, script: !!m.js.trim(), where: m.type === 'ui' ? 'Browser window' : m.matches.join(', ') || 'Every site' })), buttons: p.buttons.map((b) => b.name),
});

function buildPack(app, { name, author, look = true, css = false, mods = [], buttons = false } = {}) {
  const s = app.settings;
  const theme = app.theme();
  return {
    quantumpack: 1, name: text(name, 60) || 'My pack', author: text(author, 60),
    ...(look ? { theme: { name: theme.name, dark: theme.dark, colors: theme.colors }, look: cleanLook(s) } : {}),
    ...(css ? { css: s.appearance.customCss } : {}),
    mods: mods.map((id) => app.mods.mods.get(id)).filter(Boolean).map((m) => cleanMod({ ...m, options: m.options.map((o) => ({ ...o, default: app.mods.valuesOf(m)[o.key] })) })),
    buttons: buttons ? s.buttons : [],
  };
}

function applyPack(app, pack) {
  const s = app.settings;
  app.rememberLook();
  const enabled = new Set(s.mods.enabled);
  let off = 0;
  for (const m of pack.mods) {
    // Importing the same pack twice must not pile up copies.
    const same = [...app.mods.mods.values()].find((x) => x.name === m.name && x.css.trim() === m.css.trim() && x.js.trim() === m.js.trim());
    const id = same ? same.id : app.mods.save(m);
    if (m.js.trim()) { if (!enabled.has(id)) off++; } else enabled.add(id);
  }
  const appearance = { ...s.appearance, ...pack.look?.appearance };
  if (pack.theme) Object.assign(appearance, { customThemes: [...s.appearance.customThemes, pack.theme], theme: pack.theme.id, overrides: {}, followSystem: false });
  if (pack.css.trim()) appearance.customCss = pack.css;
  app.settings = {
    ...s, appearance, tabs: { ...s.tabs, ...pack.look?.tabs }, toolbar: { ...s.toolbar, ...pack.look?.toolbar },
    mods: { ...s.mods, enabled: [...enabled] }, buttons: [...s.buttons, ...cleanButtons(pack.buttons)],
  };
  app.settingsChanged();
  app.broadcast('mods');
  return { off, buttons: pack.buttons.length };
}

module.exports = { readPack, buildPack, applyPack, summary };
