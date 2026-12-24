import { h, $, icon, call, startPage, attempt, note } from '/assets/dom.js';
import { looksGallery } from '/assets/looks.js';
import { play } from '/assets/sounds.js';

const main = $('main');
let D = null;
const browsers = h('div.line', { style: { 'margin-top': '14px' } });
const looks = h('div');

const toggle = (path, title, hint, after) => {
  const value = path.split('.').reduce((o, k) => o[k], D.settings);
  return h('div.set', null, h('div.what', null, h('div', null, title), h('small', null, hint)),
    h('input', { type: 'checkbox', checked: !!value, ariaLabel: title, onchange: (e) => { attempt(() => call('set', path, e.target.checked)); if (e.target.checked) after?.(); } }));
};
const row = (glyph, title, text, label, fn) => h('div.item', null, icon(glyph, 22), h('div.main', null, h('span', null, title), h('small', null, text)), h('button', { onclick: () => attempt(fn) }, label));

function drawLooks() {
  looks.replaceChildren(looksGallery(D), ...(D.canUndoLook ? [h('button', { onclick: () => attempt(() => call('undoLook')) }, 'Go back to my look')] : []));
}

async function drawBrowsers() {
  const found = await call('otherBrowsers');
  browsers.replaceChildren(...found.map((b) => h('button', { onclick: (e) => {
    const button = e.currentTarget;
    attempt(async () => { const n = await call('importBrowser', b.id); button.disabled = n > 0; note(n ? `Added ${n} bookmarks from ${b.name}` : `${b.name} has no bookmarks`); });
  } }, `Bring in bookmarks from ${b.name}`)), h('button', { onclick: () => attempt(() => call('bookmarksImport')) }, 'Import a bookmarks file'), h('button', { onclick: () => call('open', 'quantum://passwords/') }, 'Import passwords'));
}

D = await startPage((data) => { const first = !D; D = data; if (!first) drawLooks(); });
main.append(h('h1', null, 'Make QuantumWeb yours'), h('p.muted', null, 'Pick a look to start from. Everything in it can be changed later, piece by piece.'), looks,
  h('section.block', null, h('h2', null, 'Bring your things'), h('p.muted', null, 'Bookmarks are copied. Your other browser stays as it is.'), browsers),
  h('section.block', null, h('h2', null, 'How it feels'),
    toggle('gestures.enabled', 'Mouse gestures', 'Hold the right mouse button and draw: left goes back, up opens a tab, down then right closes it.'),
    toggle('sounds.enabled', 'Sounds', 'Small sounds for tabs, typing and finished downloads.', () => play(D.settings.sounds.pack, 'open', D.settings.sounds.volume)),
    toggle('tabs.previews', 'Tab previews', 'Point at a tab to see a picture of it.'),
    toggle('passwords.enabled', 'Offer to save passwords', 'They stay on this computer, encrypted with your Windows account.')),
  h('section.block', null, h('h2', null, 'Go further'), h('div.items', { style: { 'margin-top': '10px' } },
    row('puzzle', 'Plugins', 'Time on sites, read aloud, snippets, a focus timer and more.', 'Browse plugins', () => call('open', 'quantum://studio/')),
    row('palette', 'Mods', 'Snow on every page, a Windows 95 window, no more sticky headers.', 'Browse mods', () => call('open', 'quantum://studio/?tab=mods')),
    row('settings', 'Settings', 'Themes, wallpaper, toolbar buttons, shortcuts and gestures.', 'Open settings', () => call('open', 'quantum://settings/')))));
drawLooks();
drawBrowsers();
