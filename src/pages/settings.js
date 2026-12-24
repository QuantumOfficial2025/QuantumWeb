import { h, $, icon, call, startPage, attempt, confirmBox, promptBox, note, debounce, iconNames } from '/assets/dom.js';
import { looksGallery } from '/assets/looks.js';
import { PACKS, play } from '/assets/sounds.js';

let D = null; // init data
let section = location.hash.slice(1) || 'look';
const main = $('main');
const nav = $('nav');
const get = (path) => path.split('.').reduce((o, k) => o?.[k], D.settings);
const set = (path, value) => {
  // Reflect the change here at once so controls that depend on it stay in step.
  const keys = path.split('.');
  keys.slice(0, -1).reduce((o, k) => o[k], D.settings)[keys.at(-1)] = value;
  return attempt(() => call('set', path, value));
};

// ---- controls ----

const setting = (title, hint, control, stack) => h('div.set', { class: stack ? 'stack' : '' }, h('div.what', null, h('div', null, title), hint && h('small', null, hint)), control);
const toggle = (path, title, hint, after) => setting(title, hint, h('input', { type: 'checkbox', checked: !!get(path), ariaLabel: title, onchange: async (e) => { await set(path, e.target.checked); after?.(); } }));
const select = (path, title, options, hint, after) => setting(title, hint, h('select', { ariaLabel: title, onchange: async (e) => { await set(path, e.target.value); after?.(); } },
  options.map(([v, label]) => h('option', { value: v, selected: get(path) === v }, label))));
const range = (path, title, [min, max, step = 1], unit = 'px', hint) => {
  const show = (v) => (typeof unit === 'function' ? unit(v) : `${v}${unit}`);
  const out = h('output', null, show(get(path)));
  const save = debounce((v) => set(path, v), 80);
  return setting(title, hint, h('div.line', null, h('input', { type: 'range', min, max, step, value: get(path), ariaLabel: title, oninput: (e) => { const v = Number(e.target.value); out.textContent = show(v); save(v); } }), out));
};
const text = (path, title, placeholder = '', hint) => setting(title, hint, h('input', { value: get(path) || '', placeholder, ariaLabel: title, style: { width: '260px' }, onchange: (e) => set(path, e.target.value.trim()) }));
const code = (path, title, placeholder, hint) => setting(title, hint, h('textarea.code', { rows: 7, spellcheck: false, value: get(path) || '', placeholder, ariaLabel: title, onchange: (e) => set(path, e.target.value) }), true);
const block = (title, hint, ...children) => h('section.block', null, h('h2', null, title), hint && h('p.muted', null, hint), children);
const button = (label, fn, cls = '') => h(`button${cls ? `.${cls}` : ''}`, { onclick: () => attempt(fn) }, label);

// ---- sections ----

function themeCard(t) {
  const c = t.colors;
  const pick = async () => { await set('appearance.overrides', {}); await set('appearance.followSystem', false); await set('appearance.theme', t.id); draw(); };
  return h('button.theme', { class: D.theme.id === t.id ? 'on' : '', ariaPressed: String(D.theme.id === t.id), onclick: pick },
    h('div.demo', { style: { background: c.bg } }, h('i.t1', { style: { background: c.surface } }), h('div.t2', { style: { background: c.surface } }, h('i', { style: { width: '42%', background: c.text } }), h('i', { style: { width: '20%', background: c.accent } }), h('i', { style: { width: '12%', background: c.accent2 } }))),
    h('span', null, t.name),
    t.id.startsWith('custom-') && h('button.plain.del', { title: 'Delete theme', ariaLabel: `Delete ${t.name}`, onclick: async (e) => { e.stopPropagation(); if (await confirmBox(`Delete "${t.name}"?`, 'This theme will be removed from your list.', 'Delete', true)) { await attempt(() => call('deleteTheme', t.id)); draw(); } } }, icon('trash', 15)));
}

const COLORS = { bg: 'Window', surface: 'Toolbar', raised: 'Menus', text: 'Text', muted: 'Quiet text', accent: 'Accent', accent2: 'Second accent', border: 'Lines' };

const SECTIONS = {
  look: ['palette', 'Appearance', () => [
    block('Looks', 'Theme, layout, tabs and sounds in one click. Your own themes, custom CSS and toolbar buttons are kept.', looksGallery(D, draw),
      D.canUndoLook && h('div.line', null, button('Go back to my look', async () => { await call('undoLook'); draw(); }))),
    block('Theme', 'Changes apply to every window right away.',
      h('div.themes', null, D.themes.map(themeCard)),
      toggle('appearance.followSystem', 'Match Windows light and dark mode', '', draw),
      ...(get('appearance.followSystem') ? [
        select('appearance.lightTheme', 'Light theme', D.themes.filter((t) => !t.dark).map((t) => [t.id, t.name])),
        select('appearance.darkTheme', 'Dark theme', D.themes.filter((t) => t.dark).map((t) => [t.id, t.name]))] : [])),
    block('Colors', 'Adjust the current theme, then save it as your own.',
      h('div.colors', null, Object.entries(COLORS).map(([k, label]) => h('label', null, h('input', { type: 'color', value: D.theme.colors[k], oninput: debounce((e) => set('appearance.overrides', { ...get('appearance.overrides'), [k]: e.target.value }), 60) }), label))),
      h('div.line', null,
        button('Save as new theme', async () => { const got = await promptBox('Name your theme', [{ label: 'Name', value: `My ${D.theme.name}` }]); if (got) { await call('saveTheme', { name: got[0] || 'My theme', dark: D.theme.dark, colors: D.theme.colors }); draw(); note('Theme saved'); } }, 'primary'),
        button('Undo color changes', async () => { await set('appearance.overrides', {}); draw(); }),
        button('Export theme', () => call('exportTheme')), button('Import theme', async () => { if (await call('importTheme')) { draw(); note('Theme imported'); } }))),
    block('Shape and type', '',
      select('appearance.density', 'Size of bars and buttons', [['compact', 'Compact'], ['normal', 'Normal'], ['roomy', 'Roomy']]),
      range('appearance.radius', 'Corner rounding', [0, 20]), range('appearance.fontSize', 'Text size', [11, 18]),
      text('appearance.font', 'Font', 'Segoe UI', 'Any font installed on this computer.'),
      range('appearance.contentInset', 'Gap around pages', [0, 16], 'px', 'Pages float inside the window with rounded corners.'),
      select('appearance.windowControls', 'Window buttons', [['windows', 'Windows style, right'], ['mac', 'Mac style, left']]),
      toggle('appearance.animations', 'Animations')),
    block('Wallpaper', 'A picture behind the tabs and toolbar.',
      h('div.line', { style: { 'margin-top': '14px' } }, button(get('appearance.wallpaper') ? 'Change picture' : 'Choose picture', async () => { if (await call('pickWallpaper')) draw(); }), get('appearance.wallpaper') && button('Remove', async () => { await set('appearance.wallpaper', ''); draw(); })),
      get('appearance.wallpaper') && range('appearance.wallpaperTint', 'Cover with theme color', [30, 90, 5], '%', 'More cover makes text easier to read.')),
    block('Custom window CSS', '', code('appearance.customCss', 'Style any part of the browser window', '.tab.active { font-weight: 600; }', 'Colors are available as var(--accent), var(--surface) and so on. For something you can turn on and off, make a mod in Studio.')),
  ]],
  tabs: ['tab', 'Tabs', () => [
    block('Tabs', '',
      select('tabs.position', 'Tab bar position', [['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left side'], ['right', 'Right side']]),
      select('tabs.style', 'Tab shape', [['rounded', 'Rounded'], ['pill', 'Pill'], ['square', 'Square'], ['underline', 'Underline'], ['slanted', 'Slanted']]),
      range('tabs.maxWidth', 'Widest tab', [80, 400]), range('tabs.minWidth', 'Narrowest tab', [36, 160]), range('tabs.sideWidth', 'Side tab bar width', [48, 480], 'px', 'Below 110 pixels only icons are shown.'),
      select('tabs.showClose', 'Close button', [['always', 'On every tab'], ['hover', 'On hover and the active tab'], ['never', 'Never']]),
      toggle('tabs.showFavicons', 'Show site icons')),
    block('Behavior', '',
      toggle('tabs.previews', 'Show a preview when pointing at a tab'),
      toggle('tabs.openNextToCurrent', 'Open links next to the current tab'), toggle('tabs.doubleClickCloses', 'Double-click a tab to close it'),
      toggle('tabs.wheelSwitches', 'Scroll over the tab bar to switch tabs'), toggle('tabs.closeWindowWithLast', 'Close the window with its last tab'),
      range('tabs.sleepAfter', 'Put unused tabs to sleep after', [0, 240, 5], (v) => (v ? `${v} min` : 'Never'), 'Sleeping tabs free their memory and reload when you open them.')),
  ]],
  toolbar: ['settings', 'Toolbar', () => [
    block('Buttons', 'Drag buttons between the two boxes, or click one to move it.', toolbarEditor()),
    block('Layout', '',
      select('toolbar.position', 'Toolbar position', [['top', 'Top'], ['bottom', 'Bottom']]),
      select('toolbar.omniboxAlign', 'Address bar', [['left', 'Full width'], ['center', 'Centered']]),
      toggle('toolbar.showFullUrl', 'Always show full addresses'),
      select('toolbar.bookmarksBar', 'Bookmarks bar', [['always', 'Always show'], ['newtab', 'Only on new tabs'], ['never', 'Never show']]),
      select('sidebar.side', 'Sidebar position', [['left', 'Left'], ['right', 'Right']])),
    block('Sites in the sidebar', 'Keep a chat, music player or translator one click away.', webPanels()),
  ]],
  buttons: ['wand', 'My buttons', () => [
    block('My buttons', 'A button does one or more things in a row. Put it in the toolbar, give it a shortcut, draw it as a gesture, or run it from the command palette.', ownButtons()),
  ]],
  newtab: ['plus', 'New tab page', () => [
    block('Background', '',
      select('newtab.background', 'Background', [['field', 'Moving field'], ['gradient', 'Gradient'], ['solid', 'Plain color'], ['image', 'Picture']], '', draw),
      ...(get('newtab.background') === 'image' ? [
        setting('Picture', 'Choose a file, or paste the address of an image.', h('div.line', null, button('Choose file', () => call('pickImage')),
          h('input', { placeholder: 'https://…', ariaLabel: 'Image address', value: /^https?:/.test(get('newtab.image')) ? get('newtab.image') : '', onchange: (e) => set('newtab.image', e.target.value.trim()) }))),
        range('newtab.dim', 'Darken picture', [0, 90], '%')] : [])),
    block('What to show', '',
      toggle('newtab.clock', 'Clock'), toggle('newtab.clock24', '24-hour clock'), toggle('newtab.greeting', 'Greeting and date'), text('newtab.name', 'Your name', 'Optional', 'Used in the greeting. It stays on this computer.'),
      toggle('newtab.search', 'Search box'), toggle('newtab.shortcuts', 'Shortcuts'), toggle('newtab.top', 'Most visited sites'), toggle('newtab.notes', 'Notes'), toggle('newtab.todo', 'To-do list'),
      toggle('newtab.calendar', 'Calendar'), toggle('newtab.countdown', 'Countdown to a day'), toggle('newtab.later', 'Read later'), toggle('newtab.bookmarks', 'Bookmarks'),
      h('p.muted', { style: { 'margin-top': '10px' } }, 'To change the order, press the button in the corner of a new tab and drag. Plugins can add more.')),
    block('Layout', '',
      select('newtab.clockStyle', 'Clock', [['digital', 'Digital'], ['analog', 'With hands'], ['words', 'In words']]), select('newtab.align', 'Position', [['left', 'Left'], ['center', 'Centered']])),
    block('Custom CSS', '', code('newtab.customCss', 'Style the new tab page', '.clock { font-weight: 700; }')),
  ]],
  feel: ['wand', 'Gestures and sounds', () => [
    block('Mouse gestures', 'Hold the right mouse button, draw a line, let go.', toggle('gestures.enabled', 'Use mouse gestures', '', draw), get('gestures.enabled') && gestures()),
    block('Sounds', '',
      toggle('sounds.enabled', 'Play sounds', 'For opening, closing and switching tabs, and finished downloads.', draw),
      ...(get('sounds.enabled') ? [
        select('sounds.pack', 'Sound set', Object.entries(PACKS).map(([id, [name]]) => [id, name]), '', () => play(get('sounds.pack'), 'open', get('sounds.volume'))),
        range('sounds.volume', 'Volume', [5, 100, 5], '%'), toggle('sounds.typing', 'Typing sounds in the address bar'),
        h('div.line', null, [['open', 'Open'], ['close', 'Close'], ['switch', 'Switch'], ['key', 'Type'], ['done', 'Download done']].map(([id, label]) => button(`Hear "${label}"`, () => play(get('sounds.pack'), id, get('sounds.volume')))))] : [])),
  ]],
  search: ['search', 'Search', () => [
    block('Search', '',
      select('search.engine', 'Search engine', get('search.engines').map((e) => [e.id, e.name])),
      toggle('search.suggestions', 'Search suggestions while typing', 'Sends what you type in the address bar to DuckDuckGo. Never used in private windows.')),
    block('Search engines', 'Type a keyword, a space and your search. "w orbit" looks up orbit on Wikipedia. Use %s where the search text goes.', engines()),
  ]],
  startup: ['home', 'Startup', () => [
    block('When QuantumWeb starts', '',
      select('startup.mode', 'Open', [['restore', 'My tabs from last time'], ['newtab', 'My home page'], ['urls', 'A set of pages']], '', draw),
      get('startup.mode') === 'urls' && setting('Pages', 'One address per line.', h('textarea.code', { rows: 4, value: get('startup.urls').join('\n'), ariaLabel: 'Pages', onchange: (e) => set('startup.urls', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)) }), true),
      text('startup.homepage', 'Home page', 'quantum://newtab/')),
    block('Updates', '',
      select('updates.mode', 'New versions', [['auto', 'Download by themselves'], ['ask', 'Tell me first'], ['off', 'Never look']], 'They are used the next time QuantumWeb starts. Turning this off also means no security fixes.'),
      setting('Version', '', button('Check now', () => call('run', 'app.update')))),
    block('Default browser', '', defaultBrowser()),
  ]],
  privacy: ['shield', 'Privacy', () => [
    block('Clear browsing data', 'This cannot be undone.', clearData()),
    block('Ads and trackers', '',
      toggle('privacy.blocker', 'Block ads and trackers', 'Uses a small built-in list. Add bigger lists below for stronger blocking.'),
      setting('Sites where blocking is off', 'One site per line.', h('textarea.code', { rows: 3, value: get('privacy.blockerAllow').join('\n'), ariaLabel: 'Sites where blocking is off', onchange: (e) => set('privacy.blockerAllow', e.target.value.split('\n').map((s) => s.trim().replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')).filter(Boolean)) }), true),
      filterLists(),
      code('privacy.customFilters', 'My filters', '||ads.example.com^\nexample.com##.banner', 'Block a domain with ||domain^, allow one with @@||domain^, hide an element with site##selector.')),
    block('Connection', '',
      toggle('privacy.httpsOnly', 'Always use encrypted connections', 'Upgrades every site to HTTPS. Sites without it will not load.'),
      toggle('privacy.gpc', 'Ask sites not to sell or share my data', 'Sends the Global Privacy Control and Do Not Track signals.'),
      select('privacy.secureDns', 'Encrypted DNS', [['off', 'Off'], ['automatic', 'When available'], ['secure', 'Always']]),
      text('privacy.dnsServer', 'DNS server', 'https://…/dns-query'),
      text('privacy.proxy', 'Proxy', 'socks5://127.0.0.1:1080', 'Leave empty to use the Windows proxy settings.'),
      toggle('privacy.clearOnExit', 'Clear history, cookies and cache when I quit', 'You will be signed out of sites each time.')),
    block('Passwords', '', toggle('passwords.enabled', 'Offer to save and fill passwords', 'Kept on this computer, encrypted with your Windows account.'), h('div.line', null, button('Manage passwords', () => call('open', 'quantum://passwords/')))),
    block('Site permissions', 'Choices you made when a site asked for something.', permissions()),
  ]],
  pages: ['globe', 'Web pages', () => [
    block('Reading', '',
      toggle('pages.forceDark', 'Dark mode on every site', 'Inverts light pages. Use the moon button or site menu to make an exception.'),
      range('pages.zoom', 'Default zoom', [50, 200, 10], '%', 'Applies to tabs you open from now on.'), range('pages.fontSize', 'Default font size', [10, 28]), range('pages.minFontSize', 'Smallest font size', [0, 20], (v) => (v ? `${v}px` : 'Off')),
      text('pages.defaultFont', 'Default font', 'Site default')),
    block('Hidden parts', 'Things you hid with "Hide part of this page".', hiddenParts()),
    block('Behavior', '',
      toggle('pages.spellcheck', 'Check spelling'), toggle('pages.autoplay', 'Let videos play by themselves'),
      text('pages.userAgent', 'User agent', 'Default', 'How the browser introduces itself to sites. Leave empty unless a site needs something else.')),
    block('Downloads', '',
      setting('Save files to', get('downloads.folder') || 'Your Downloads folder', h('div.line', null, button('Change', async () => { const f = await call('pickFolder'); if (f) { await set('downloads.folder', f); draw(); } }), get('downloads.folder') && button('Reset', async () => { await set('downloads.folder', ''); draw(); }))),
      toggle('downloads.ask', 'Ask where to save each file')),
  ]],
  keys: ['command', 'Shortcuts', () => [block('Keyboard shortcuts', 'Click a shortcut, then press the new keys. Backspace removes it, Escape cancels.', shortcuts())]],
  backup: ['download', 'Backup', () => [
    block('Settings file', 'Move your setup to another computer, or keep a copy. It holds your settings, themes, shortcuts and toolbar. It does not hold passwords, cookies, history or plugins.',
      h('div.line', { style: { 'margin-top': '14px' } }, button('Export settings', () => call('exportSettings'), 'primary'), button('Import settings', async () => { await call('importSettings'); draw(); }))),
    block('Bookmarks', 'Uses the same file format as Chrome, Edge and Firefox.', h('div.line', { style: { 'margin-top': '14px' } }, button('Import bookmarks', () => call('bookmarksImport')), button('Export bookmarks', () => call('bookmarksExport')))),
    block('Profiles', 'Each profile keeps its own history, sign-ins, settings, plugins and mods. Good for work, school or someone else.', profiles()),
    block('Start over', 'Puts one group of settings back to how it was at first.', h('div.line', { style: { 'margin-top': '14px' } },
      [['appearance', 'Appearance'], ['gestures', 'Gestures'], ['sounds', 'Sounds'], ['tabs', 'Tabs'], ['toolbar', 'Toolbar'], ['newtab', 'New tab page'], ['shortcuts', 'Shortcuts'], ['privacy', 'Privacy'], ['pages', 'Web pages']].map(([k, label]) => button(`Reset ${label.toLowerCase()}`, async () => {
        const extra = { appearance: ' Themes you made will be deleted.', newtab: ' Notes, to-dos and shortcuts on that page will be deleted.' }[k] || '';
        if (await confirmBox(`Reset ${label.toLowerCase()}?`, `Your ${label.toLowerCase()} settings go back to the defaults.${extra}`, 'Reset', true)) { await call('resetSettings', k); note('Done'); }
      })))),
    block('Profile folder', 'Everything QuantumWeb stores is in one folder on this computer.', h('div.line', { style: { 'margin-top': '14px' } }, button('Open profile folder', () => call('openProfileFolder')), button('About QuantumWeb', () => call('open', 'quantum://about/')))),
  ]],
};

// ---- bigger editors ----

const TOOL_NAMES = { media: 'Music and video', later: 'Read later', library: 'Library', passwords: 'Passwords', hide: 'Hide part', group: 'New group', back: 'Back', forward: 'Forward', reload: 'Reload', home: 'Home', sidebar: 'Sidebar', omnibox: 'Address bar', bookmark: 'Bookmark', shield: 'Blocking', reader: 'Reader', dark: 'Dark mode', split: 'Split view', screenshot: 'Screenshot', mute: 'Mute', zoom: 'Zoom', downloads: 'Downloads', history: 'History', devtools: 'Developer tools', palette: 'Commands', studio: 'Studio', plugins: 'Plugins', menu: 'Menu' };
const TOOL_ICONS = { media: 'music', later: 'clock', passwords: 'key', bookmark: 'star', reader: 'book', dark: 'moon', screenshot: 'camera', mute: 'sound', downloads: 'download', devtools: 'code', palette: 'command', plugins: 'puzzle', omnibox: 'search' };
const LOCKED = ['omnibox', 'menu'];
const ownById = (id) => get('buttons').find((b) => `button:${b.id}` === id);
const toolName = (id) => TOOL_NAMES[id] || ownById(id)?.name || '';

function toolbarEditor() {
  const host = h('div');
  const render = () => {
    const used = get('toolbar.items');
    const free = [...Object.keys(TOOL_NAMES), ...get('buttons').map((b) => `button:${b.id}`)].filter((id) => !used.includes(id));
    const save = async (next) => { await set('toolbar.items', next); render(); };
    const place = (id, before) => { const next = used.filter((x) => x !== id); const at = before ? next.indexOf(before) : next.length; next.splice(at < 0 ? next.length : at, 0, id); save(next); };
    const chip = (id, on) => h('button.chip', {
      draggable: true, title: LOCKED.includes(id) && on ? 'Always in the toolbar. Drag to move it.' : on ? 'Click to remove' : 'Click to add',
      onclick: () => (on ? (LOCKED.includes(id) ? note(`${toolName(id)} always stays in the toolbar.`) : save(used.filter((x) => x !== id))) : place(id)),
      ondragstart: (e) => e.dataTransfer.setData('text/plain', id), ondragover: (e) => { e.preventDefault(); if (on) e.currentTarget.classList.add('drop'); },
      ondragleave: (e) => e.currentTarget.classList.remove('drop'), ondrop: (e) => { if (!on) return; e.preventDefault(); e.stopPropagation(); const got = e.dataTransfer.getData('text/plain'); if (toolName(got) && got !== id) place(got, id); },
    }, ownById(id) ? h('span', null, ownById(id).icon) : icon(iconNames.includes(TOOL_ICONS[id] || id) ? TOOL_ICONS[id] || id : 'globe', 16), toolName(id));
    const zone = (label, ids, on) => h('div', null, h('h3', null, label), h('div.zone', {
      ondragover: (e) => e.preventDefault(),
      ondrop: (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (!toolName(id)) return; if (on) place(id); else if (!LOCKED.includes(id)) save(used.filter((x) => x !== id)); },
    }, ids.map((id) => chip(id, on))));
    host.replaceChildren(h('div', { style: { height: '14px' } }), zone('In the toolbar', used.filter(toolName), true), zone('Not shown', free, false));
  };
  render();
  return host;
}

const PLACES = [['tab', 'in a new tab'], ['here', 'in this tab'], ['background', 'in the background']];
const IDEAS = [
  { name: 'Morning', icon: '☀️', steps: [{ type: 'open', url: 'https://www.bbc.com/news', where: 'tab' }, { type: 'open', url: 'https://www.youtube.com', where: 'background' }] },
  { name: 'Focus', icon: '🎯', steps: [{ type: 'command', id: 'tab.sleepOthers' }, { type: 'command', id: 'page.reader' }, { type: 'command', id: 'window.zen' }] },
  { name: 'Clean up', icon: '🧹', steps: [{ type: 'command', id: 'tab.saveSet' }, { type: 'command', id: 'tab.groupBySite' }, { type: 'command', id: 'tab.sleepOthers' }] },
  { name: 'Party', icon: '🎉', steps: [{ type: 'theme', id: 'synth' }, { type: 'wait', seconds: 1 }, { type: 'theme', id: 'bubblegum' }, { type: 'wait', seconds: 1 }, { type: 'theme', id: 'vapor' }] },
];

function ownButtons() {
  const host = h('div', { style: { 'margin-top': '14px' } });
  let commands = [];
  const save = async (list) => { const next = await attempt(() => call('buttonsSave', list)); if (next) D.settings.buttons = next; render(); };
  const editor = (b) => {
    const list = get('buttons');
    const update = (patch) => save(list.map((x) => (x.id === b.id ? { ...x, ...patch } : x)));
    const steps = (next) => update({ steps: next });
    const line = (s, i) => {
      const change = (patch) => steps(b.steps.map((x, n) => (n === i ? { ...x, ...patch } : x)));
      const swap = (to) => { const next = [...b.steps]; [next[i], next[to]] = [next[to], next[i]]; steps(next); };
      const pick = (label, options, value, key) => h('select.grow', { ariaLabel: label, onchange: (e) => change({ [key]: e.target.value }) }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
      const what = {
        command: () => [h('span.verb', null, 'Do'), pick('Command', commands.filter((c) => !c.id.startsWith('button:')).map((c) => [c.id, c.title]), s.id, 'id')],
        open: () => [h('span.verb', null, 'Open'), h('input.grow', { value: s.url, ariaLabel: 'Address', onchange: (e) => change({ url: e.target.value }) }), pick('Where', PLACES, s.where, 'where')],
        theme: () => [h('span.verb', null, 'Theme'), pick('Theme', D.themes.map((t) => [t.id, t.name]), s.id, 'id')],
        wait: () => [h('span.verb', null, 'Wait'), h('input', { type: 'number', min: 0.2, max: 30, step: 0.1, value: s.seconds, ariaLabel: 'Seconds', style: { width: '80px' }, onchange: (e) => change({ seconds: e.target.value }) }), h('span.grow', null, 'seconds')],
      }[s.type]();
      return h('div.step', null, h('span.num', null, i + 1), ...what,
        h('button.plain', { ariaLabel: 'Move up', title: 'Move up', disabled: i === 0, onclick: () => swap(i - 1) }, icon('up', 15)), h('button.plain', { ariaLabel: 'Move down', title: 'Move down', disabled: i === b.steps.length - 1, onclick: () => swap(i + 1) }, icon('down', 15)),
        h('button.plain', { ariaLabel: 'Remove step', title: 'Remove step', onclick: () => steps(b.steps.filter((_, n) => n !== i)) }, icon('close', 15)));
    };
    const inBar = get('toolbar.items').includes(`button:${b.id}`);
    return h('section.own', null,
      h('div.line', null, h('input', { value: b.icon, maxLength: 8, ariaLabel: 'Icon', title: 'Icon. Press Win + . for emoji', style: { width: '56px', 'text-align': 'center' }, onchange: (e) => update({ icon: e.target.value }) }),
        h('input.grow', { value: b.name, ariaLabel: 'Button name', onchange: (e) => update({ name: e.target.value }) }),
        button('Try it', () => call('run', `button:${b.id}`)),
        button(inBar ? 'Take out of toolbar' : 'Add to toolbar', async () => {
          const items = get('toolbar.items').filter((x) => x !== `button:${b.id}`);
          if (!inBar) { const at = items.indexOf('omnibox') + 1 || items.length; items.splice(at, 0, `button:${b.id}`); }
          await set('toolbar.items', items);
          render();
        }),
        h('button.plain', { ariaLabel: `Delete ${b.name}`, title: 'Delete', onclick: async () => { if (await confirmBox(`Delete "${b.name}"?`, 'It also leaves the toolbar, and its shortcut is freed.', 'Delete', true)) { D.settings.toolbar.items = get('toolbar.items').filter((x) => x !== `button:${b.id}`); save(list.filter((x) => x.id !== b.id)); } } }, icon('trash', 16))),
      b.steps.map(line),
      h('div.line', { style: { 'margin-top': '8px' } }, h('span.muted', null, 'Add a step:'), button('Command', () => steps([...b.steps, { type: 'command', id: 'tab.new' }])),
        button('Open a page', async () => { const got = await promptBox('Open a page', [{ label: 'Address', placeholder: 'example.com' }], 'Add'); if (got?.[0]) steps([...b.steps, { type: 'open', url: got[0], where: 'tab' }]); }),
        button('Theme', () => steps([...b.steps, { type: 'theme', id: D.theme.id }])), button('Wait', () => steps([...b.steps, { type: 'wait', seconds: 1 }]))));
  };
  const add = (b) => save([...get('buttons'), b]);
  const render = () => {
    const list = get('buttons');
    host.replaceChildren(h('div.line', null, button('New button', () => add({ name: 'My button', icon: '⭐', steps: [] }), 'primary'), h('span.muted', null, 'or start from an idea:'), ...IDEAS.map((x) => button(`${x.icon} ${x.name}`, () => add(x)))),
      ...list.map(editor));
  };
  call('commands').then((all) => { commands = all; render(); });
  render();
  return host;
}

function defaultBrowser() {
  const host = h('div', { style: { 'margin-top': '10px' } });
  call('defaultBrowser').then(({ is, can }) => host.replaceChildren(is ? h('p.muted', null, 'QuantumWeb is your default browser.')
    : can ? setting('Open links with QuantumWeb', 'Windows opens its own page, where you press "Set default".', button('Open Windows settings', () => call('makeDefaultBrowser')))
      : h('p.muted', null, 'This works once QuantumWeb is installed with its installer.')));
  return host;
}

function profiles() {
  const host = h('div', { style: { 'margin-top': '10px' } });
  call('profiles').then((list) => host.replaceChildren(
    h('div.items', null, list.map((p) => h('div.item', null, icon('person'), h('div.main', null, h('span', null, p.name), h('small', null, p.current ? 'You are using this one' : 'Opens in its own window')), !p.current && button('Open', () => call('profileOpen', p.id))))),
    button('New profile', async () => { const got = await promptBox('New profile', [{ label: 'Name', placeholder: 'Work' }], 'Create'); if (got?.[0]) { await call('profileCreate', got[0]); note(`Starting ${got[0]}`); draw(); } })));
  return host;
}

function gestures() {
  const NAMES = { L: 'Left', R: 'Right', U: 'Up', D: 'Down' };
  const ARROWS = { L: '←', R: '→', U: '↑', D: '↓' };
  const host = h('div.keys', { style: { 'grid-template-columns': '70px 1fr auto auto' } });
  const save = async (map) => { await set('gestures.map', map); render(); };
  let commands = [];
  const render = () => {
    const map = get('gestures.map');
    host.replaceChildren(...Object.keys(map).filter((k) => map[k]).flatMap((path) => {
      const label = [...path].map((c) => NAMES[c]).join(', then ').toLowerCase();
      return [h('span', { style: { 'font-size': '1.3em', 'letter-spacing': '3px' }, ariaHidden: 'true' }, [...path].map((c) => ARROWS[c]).join('')), h('span', null, label.charAt(0).toUpperCase() + label.slice(1)),
        h('select', { ariaLabel: `Gesture ${label}`, onchange: (e) => save({ ...map, [path]: e.target.value }) }, commands.map((c) => h('option', { value: c.id, selected: c.id === map[path] }, c.title))),
        // Kept as an empty entry: a removed default would come back at the next start.
        h('button.plain', { ariaLabel: `Remove gesture ${label}`, onclick: () => save({ ...map, [path]: '' }) }, icon('trash', 16))];
    }));
  };
  call('commands').then((all) => { commands = all; render(); });
  return h('div', null, host, h('div.line', { style: { 'margin-top': '12px' } }, button('Add a gesture', async () => {
    const got = await promptBox('Add a gesture', [{ label: 'Directions, using L, R, U and D', placeholder: 'DRU' }], 'Add');
    if (!got) return;
    const path = got[0].toUpperCase().replace(/[^UDLR]/g, '').replace(/(.)\1+/g, '$1').slice(0, 6);
    if (!path) throw new Error('Use the letters L, R, U and D, for example DR for down, then right.');
    save({ ...get('gestures.map'), [path]: get('gestures.map')[path] || 'tab.new' });
  })));
}

function hiddenParts() {
  const all = Object.entries(get('pages.hidden'));
  if (!all.length) return h('p.muted', { style: { 'margin-top': '10px' } }, 'Nothing is hidden. Press Alt+H on a page to start.');
  return h('div.items', { style: { 'margin-top': '10px' } }, all.map(([site, list]) => h('div.item', null, icon('hide'), h('div.main', null, h('span', null, site), h('small', { title: list.join('\n') }, `${list.length} part${list.length === 1 ? '' : 's'}`)),
    button('Show again', async () => { const { [site]: _gone, ...rest } = get('pages.hidden'); await set('pages.hidden', rest); draw(); }))));
}

function webPanels() {
  const list = get('sidebar.webPanels');
  const save = async (next) => { await set('sidebar.webPanels', next); draw(); };
  return h('div', { style: { 'margin-top': '10px' } },
    list.map((p, i) => h('div.item', null, icon('globe'), h('div.main', null, h('span', null, p.title), h('small', null, p.url)), h('button.plain', { ariaLabel: `Remove ${p.title}`, onclick: () => save(list.filter((_, n) => n !== i)) }, icon('trash', 16)))),
    button('Add a site', async () => {
      const got = await promptBox('Add a site to the sidebar', [{ label: 'Name' }, { label: 'Address', placeholder: 'example.com' }], 'Add');
      if (!got?.[1]) return;
      const url = /^https?:\/\//i.test(got[1]) ? got[1] : `https://${got[1]}`;
      new URL(url);
      save([...list, { title: got[0] || got[1], url }]);
    }));
}

function engines() {
  const list = get('search.engines');
  const save = (next) => set('search.engines', next);
  const edit = (i, key) => (e) => { const next = list.map((x, n) => (n === i ? { ...x, [key]: key === 'keyword' ? e.target.value.trim().toLowerCase() : e.target.value.trim() } : x)); if (key === 'url' && !/^https?:\/\/.*%s/.test(next[i].url)) return note('The address must start with https:// and contain %s.', true); list.splice(0, list.length, ...next); save(next); };
  return h('div', { style: { 'margin-top': '12px' } },
    list.map((e, i) => h('div.engine', null, h('input', { value: e.name, ariaLabel: 'Name', onchange: edit(i, 'name') }), h('input', { value: e.keyword, ariaLabel: 'Keyword', onchange: edit(i, 'keyword') }), h('input.code', { value: e.url, ariaLabel: 'Address', onchange: edit(i, 'url') }),
      h('button.plain', { ariaLabel: `Remove ${e.name}`, disabled: list.length < 2 || e.id === get('search.engine'), title: e.id === get('search.engine') ? 'This is your search engine' : 'Remove', onclick: async () => { await save(list.filter((_, n) => n !== i)); draw(); } }, icon('trash', 16)))),
    button('Add search engine', async () => {
      const got = await promptBox('Add a search engine', [{ label: 'Name' }, { label: 'Keyword', placeholder: 'mdn' }, { label: 'Address with %s', placeholder: 'https://developer.mozilla.org/search?q=%s' }], 'Add');
      if (!got) return;
      if (!got[0] || !/^https?:\/\/.*%s/.test(got[2])) throw new Error('Add a name, and an address that starts with https:// and contains %s.');
      await save([...list, { id: `custom-${Date.now()}`, name: got[0], keyword: got[1].toLowerCase(), url: got[2] }]);
      draw();
    }));
}

function filterLists() {
  const list = get('privacy.filterLists');
  const status = h('p.muted');
  call('blockerStats').then((s) => { status.textContent = `${s.rules.toLocaleString()} blocked domains loaded. ${s.total.toLocaleString()} requests blocked since QuantumWeb started.`; });
  const update = async () => {
    status.textContent = 'Downloading lists…';
    const results = await call('updateFilters');
    const failed = results.filter((r) => !r.ok);
    await set('privacy.filterLists', get('privacy.filterLists').map((l) => { const r = results.find((x) => x.id === l.id); return r?.ok ? { ...l, updated: r.updated } : l; }));
    draw();
    note(failed.length ? `${failed.length} list could not be downloaded: ${failed[0].error}` : 'Filter lists updated', failed.length > 0);
  };
  const add = async (name, url) => { await set('privacy.filterLists', [...list, { id: `list-${Date.now()}`, name, url }]); await update(); };
  const known = [['EasyList', 'https://easylist.to/easylist/easylist.txt'], ['EasyPrivacy', 'https://easylist.to/easylist/easyprivacy.txt']].filter(([, url]) => !list.some((l) => l.url === url));
  return h('div.set.stack', null, h('div.what', null, h('div', null, 'Filter lists'), status),
    h('div', null, list.map((l) => h('div.item', null, icon('shield'), h('div.main', null, h('span', null, l.name), h('small', null, l.updated ? `Updated ${new Date(l.updated).toLocaleDateString()}` : 'Not downloaded yet')), h('button.plain', { ariaLabel: `Remove ${l.name}`, onclick: async () => { await set('privacy.filterLists', list.filter((x) => x !== l)); draw(); } }, icon('trash', 16))))),
    h('div.line', null, known.map(([name, url]) => button(`Add ${name}`, () => add(name, url))),
      button('Add by address', async () => { const got = await promptBox('Add a filter list', [{ label: 'Name' }, { label: 'Address', placeholder: 'https://…/list.txt' }], 'Add'); if (!got) return; if (!/^https:\/\//.test(got[1])) throw new Error('The address must start with https://'); await add(got[0] || 'Filter list', got[1]); }),
      list.length > 0 && button('Update lists', update)));
}

function clearData() {
  const kinds = [['history', 'History', true], ['cookies', 'Cookies and site data (signs you out)', false], ['cache', 'Cached files', true], ['downloads', 'Download list (files are kept)', false], ['permissions', 'Site permissions', false]];
  const boxes = Object.fromEntries(kinds.map(([k, label, on]) => [k, h('input', { type: 'checkbox', checked: on, ariaLabel: label })]));
  const since = h('select', { ariaLabel: 'How much history' }, [['3600000', 'Last hour of history'], ['86400000', 'Last day of history'], ['604800000', 'Last week of history'], ['0', 'All history']].map(([v, l]) => h('option', { value: v, selected: v === '0' }, l)));
  return h('div', null, kinds.map(([k, label]) => setting(label, '', k === 'history' ? h('div.line', null, since, boxes[k]) : boxes[k])),
    h('div.line', null, button('Clear data', async () => {
      const what = Object.fromEntries(kinds.map(([k]) => [k, boxes[k].checked]));
      if (!Object.values(what).some(Boolean)) return note('Choose something to clear.');
      if (await confirmBox('Clear this data?', `${kinds.filter(([k]) => what[k]).map(([, l]) => l).join(', ')}. This cannot be undone.`, 'Clear', true)) { await call('clearData', { ...what, since: Number(since.value) ? Date.now() - Number(since.value) : 0 }); note('Cleared'); }
    }, 'danger')));
}

function permissions() {
  const host = h('div', { style: { 'margin-top': '10px' } });
  const load = async () => {
    const all = Object.entries(await call('sitePermissions')).flatMap(([origin, p]) => Object.entries(p).map(([perm, value]) => ({ origin, perm, value })));
    host.replaceChildren(...(all.length ? all.map(({ origin, perm, value }) => h('div.perm', null, h('span.grow', null, origin.replace(/^https?:\/\//, ''), h('span.muted', null, `  ${perm.replace(/-/g, ' ')}`)),
      h('select', { ariaLabel: `${perm} for ${origin}`, onchange: async (e) => { await call('setSitePermission', origin, perm, e.target.value); load(); } }, [['allow', 'Allow'], ['block', 'Block'], ['', 'Ask again']].map(([v, l]) => h('option', { value: v, selected: v === value }, l))))) : [h('p.muted', null, 'No site has asked for anything yet.')]));
  };
  load();
  return host;
}

function shortcuts() {
  const search = h('input', { placeholder: 'Find a command', ariaLabel: 'Find a command', style: { width: '100%', 'margin-top': '14px' } });
  const grid = h('div.keys');
  let all = [];
  const render = () => {
    const q = search.value.toLowerCase();
    grid.replaceChildren(...all.filter((c) => c.title.toLowerCase().includes(q) || c.keys.join(' ').toLowerCase().includes(q)).flatMap((c) => {
      const changed = JSON.stringify(c.keys) !== JSON.stringify(c.defaults);
      const key = h('button.key', { ariaLabel: `Shortcut for ${c.title}` }, c.keys.join('  or  ') || 'None');
      const record = () => {
        key.classList.add('rec');
        key.textContent = 'Press keys';
        call('captureKeys', true);
        const done = async (keys) => { call('captureKeys', false); removeEventListener('keydown', onKey, true); key.removeEventListener('blur', cancel); if (keys !== undefined) await attempt(() => call('setShortcut', c.id, keys)); load(); };
        const cancel = () => done();
        const onKey = (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
          if (e.key === 'Escape') return done();
          if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey) return done([]);
          const isF = /^F\d+$/.test(e.key);
          if (!e.ctrlKey && !e.altKey && !isF) return note('Use Ctrl, Alt or a function key.', true);
          const name = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' }[e.key] || (/^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key);
          done([`${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${name.length === 1 ? name.toUpperCase() : name}`]);
        };
        addEventListener('keydown', onKey, true);
        key.addEventListener('blur', cancel);
      };
      key.onclick = record;
      return [h('span', null, c.title), key, h('button.plain', { title: 'Back to default', ariaLabel: `Reset shortcut for ${c.title}`, disabled: !changed, onclick: async () => { await attempt(() => call('setShortcut', c.id, null)); load(); } }, icon('reload', 15))];
    }));
  };
  const load = async () => { all = await call('commands'); render(); };
  search.addEventListener('input', render);
  load();
  return h('div', null, search, grid);
}

// ---- page ----

const search = h('input', { type: 'search', placeholder: 'Search settings', ariaLabel: 'Search settings', style: { margin: '0 0 10px' } });

/** Every setting in every section that matches, as links that lead to it. */
function results(text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = Object.entries(SECTIONS).flatMap(([id, [glyph, label, build]]) => {
    const blocks = build().filter(Boolean);
    return blocks.flatMap((b) => {
      const title = b.querySelector('h2')?.textContent || '';
      const rows = [...b.querySelectorAll('.set > .what')].map((w) => [w.firstChild.textContent, w.querySelector('small')?.textContent || '']);
      return [[title, b.querySelector(':scope > .muted')?.textContent || ''], ...rows].map(([name, hint]) => ({ id, glyph, label, title, name, hint, hay: `${label} ${title} ${name} ${hint}`.toLowerCase(), own: `${name} ${hint}`.toLowerCase() }));
    });
  }).filter((x) => x.name && words.every((w) => x.hay.includes(w)) && words.some((w) => x.own.includes(w)));
  const seen = new Set();
  return hits.filter((x) => { const k = `${x.id}|${x.name}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 40).map((x) => h('button.hit', { onclick: () => { search.value = ''; go(x.id, x.name); } }, icon(x.glyph), h('span', null, h('b', null, x.name), h('small', null, x.name === x.title ? x.label : `${x.label} > ${x.title}`, x.hint && `. ${x.hint}`))));
}

function go(id, name) {
  section = id;
  history.replaceState(null, '', `#${id}`);
  draw();
  const row = name && [...main.querySelectorAll('.set > .what > div:first-child, h2')].find((x) => x.textContent === name);
  if (!row) return scrollTo(0, 0);
  const target = row.closest('.set') || row;
  target.scrollIntoView({ block: 'center' });
  target.classList.add('found');
}

search.addEventListener('input', () => {
  if (!search.value.trim()) return draw();
  const found = results(search.value);
  for (const b of nav.querySelectorAll('button')) b.classList.remove('on');
  main.replaceChildren(h('h2', null, 'Results'), ...(found.length ? found : [h('p.empty', null, 'No setting matches. Try another word.')]));
});

function draw() {
  if (!SECTIONS[section]) section = 'look';
  // The search box stays in place, so typing in it is never interrupted.
  if (!nav.contains(search)) nav.append(h('h1', null, 'Settings'), search);
  for (const b of nav.querySelectorAll('button')) b.remove();
  nav.append(...Object.entries(SECTIONS).map(([id, [glyph, label]]) => h('button', { class: id === section ? 'on' : '', ariaCurrent: id === section ? 'page' : 'false', onclick: () => { search.value = ''; go(id); } }, icon(glyph), label)));
  main.replaceChildren(...SECTIONS[section][2]().filter(Boolean));
}

addEventListener('hashchange', () => { section = location.hash.slice(1); search.value = ''; draw(); scrollTo(0, 0); });

let lastTheme = '';
D = await startPage((data) => {
  const first = !D;
  D = data;
  const sig = JSON.stringify([data.theme.id, data.themes.length]);
  if (!first && sig !== lastTheme && section === 'look' && !search.value) draw();
  lastTheme = sig;
});
draw();
