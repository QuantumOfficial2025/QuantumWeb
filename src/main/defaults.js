'use strict';

const theme = (id, name, dark, bg, surface, raised, text, muted, accent, accent2, border) =>
  ({ id, name, dark, colors: { bg, surface, raised, text, muted, accent, accent2, border } });

const THEMES = [
  theme('quantum', 'Quantum', true, '#12141c', '#1b1e29', '#262a38', '#eceef5', '#949ab0', '#f2b84b', '#e8734a', '#2e3344'),
  theme('daylight', 'Daylight', false, '#e6e9ef', '#f8f9fb', '#ffffff', '#1c2230', '#5f6a80', '#2f62d9', '#0f8f8a', '#d0d5df'),
  theme('paper', 'Paper', false, '#e9e4d8', '#f7f3ea', '#fffdf7', '#2f2a22', '#766d5e', '#a8471f', '#567033', '#d6cebd'),
  theme('midnight', 'Midnight OLED', true, '#000000', '#0b0b0d', '#18181c', '#f2f2f4', '#8d8d97', '#6ea8ff', '#b58cff', '#232329'),
  theme('nord', 'Fjord', true, '#2b303b', '#353b49', '#414859', '#e8ecf3', '#a5afc2', '#8cc4d6', '#a9c48f', '#4a5265'),
  theme('forest', 'Forest', true, '#121a15', '#1a251e', '#25332a', '#e6efe8', '#8fa696', '#7fd08a', '#d9c25f', '#2d3d33'),
  theme('ocean', 'Deep Ocean', true, '#0b1a24', '#112632', '#1a3544', '#e2f1f7', '#83a5b5', '#3cc3d9', '#58e0a8', '#1f3f50'),
  theme('sakura', 'Sakura', false, '#f6e3e8', '#fdf4f6', '#ffffff', '#3b2029', '#8c6672', '#c93a68', '#7a5bb5', '#ecccd5'),
  theme('synth', 'Synthwave', true, '#1a1029', '#25173a', '#33214e', '#f8ecff', '#ab93c9', '#ff5fa8', '#3fe0e8', '#432c66'),
  theme('ember', 'Ember', true, '#1b1210', '#271a17', '#362421', '#f8e9e4', '#b3948b', '#ff7847', '#ffc24d', '#432d29'),
  theme('terminal', 'Terminal', true, '#07100a', '#0c1810', '#132518', '#c9f7d3', '#6ba47a', '#3dfc75', '#e2f04f', '#1b3323'),
  theme('lavender', 'Lavender', false, '#e4e1f3', '#f5f3fc', '#ffffff', '#27233d', '#6b6588', '#6549c9', '#c2458d', '#d2cde8'),
  theme('graphite', 'Graphite', true, '#1c1c1e', '#262629', '#323236', '#f1f1f3', '#a3a3ab', '#d8d8de', '#8ab4f8', '#3d3d42'),
  theme('crimson', 'Crimson', true, '#140a0d', '#1f1014', '#2e181e', '#fbeaee', '#b88d97', '#ff3b5c', '#ffb03b', '#42222b'),
  theme('toxic', 'Toxic', true, '#0d1007', '#161b0c', '#222913', '#f1f7e2', '#9ba884', '#b6f22e', '#35e0a1', '#343e1f'),
  theme('grape', 'Grape Soda', true, '#150f24', '#1f1735', '#2d224b', '#f1ecff', '#a497c6', '#a78bff', '#ff8fd0', '#3c2f61'),
  theme('coffee', 'Coffee', true, '#1b1613', '#26201b', '#352d26', '#f5ece2', '#ad9d8d', '#dca46a', '#9ec27f', '#443a31'),
  theme('arctic', 'Arctic', false, '#dfe9ef', '#f2f7fa', '#ffffff', '#152630', '#56707f', '#0b7a99', '#5b5bd6', '#c8d8e1'),
  theme('mint', 'Mint', false, '#dcebe3', '#f1f9f4', '#ffffff', '#14291f', '#547064', '#0d7f58', '#b0541f', '#c5ddd0'),
  theme('peach', 'Peach', false, '#f8e2d6', '#fff4ed', '#ffffff', '#3a2117', '#85604f', '#c4491d', '#8a4fa3', '#f0d0c0'),
  theme('newsprint', 'Newsprint', false, '#dedede', '#f4f4f4', '#ffffff', '#111111', '#5c5c5c', '#111111', '#b3261e', '#c4c4c4'),
  theme('bubblegum', 'Bubblegum', false, '#d9e9fb', '#fdeef7', '#ffffff', '#33203c', '#7b6085', '#c02a86', '#1f73c4', '#ecc9e0'),
  theme('vapor', 'Vapor', true, '#101c2e', '#182a42', '#233a59', '#eaf6ff', '#94b1cb', '#ff8ad4', '#7df0e2', '#2f4b70'),
  theme('contrast', 'High Contrast', true, '#000000', '#000000', '#1a1a1a', '#ffffff', '#e0e0e0', '#ffff00', '#00ffff', '#ffffff'),
];

const ENGINES = [
  { id: 'google', name: 'Google', keyword: 'g', url: 'https://www.google.com/search?q=%s' },
  { id: 'duckduckgo', name: 'DuckDuckGo', keyword: 'd', url: 'https://duckduckgo.com/?q=%s' },
  { id: 'bing', name: 'Bing', keyword: 'b', url: 'https://www.bing.com/search?q=%s' },
  { id: 'brave', name: 'Brave Search', keyword: 'br', url: 'https://search.brave.com/search?q=%s' },
  { id: 'startpage', name: 'Startpage', keyword: 'sp', url: 'https://www.startpage.com/do/search?q=%s' },
  { id: 'wikipedia', name: 'Wikipedia', keyword: 'w', url: 'https://en.wikipedia.org/w/index.php?search=%s' },
  { id: 'youtube', name: 'YouTube', keyword: 'yt', url: 'https://www.youtube.com/results?search_query=%s' },
  { id: 'github', name: 'GitHub', keyword: 'gh', url: 'https://github.com/search?q=%s' },
];

// One-click combinations. Each starts from the default look, so they never mix with each other.
const LOOKS = [
  { id: 'classic', name: 'Classic', text: 'Tabs on top, everything where you expect it.', appearance: { theme: 'quantum' } },
  { id: 'sidecar', name: 'Sidecar', text: 'Side tabs and pages that float in the window.', appearance: { theme: 'grape', contentInset: 8, radius: 12 }, tabs: { position: 'left', style: 'rounded' }, toolbar: { omniboxAlign: 'center' } },
  { id: 'arcade', name: 'Arcade', text: 'Slanted neon tabs, with sounds.', appearance: { theme: 'crimson', radius: 3 }, tabs: { style: 'slanted' }, mods: ['neon-glow'], sounds: { enabled: true, pack: 'arcade' } },
  { id: 'bare', name: 'Bare', text: 'Small, flat and out of the way.', appearance: { theme: 'graphite', density: 'compact', radius: 4 }, tabs: { style: 'underline' }, toolbar: { omniboxAlign: 'center', bookmarksBar: 'never' }, mods: ['quiet-toolbar'] },
  { id: 'hacker', name: 'Hacker', text: 'Green on black, in monospace.', appearance: { theme: 'terminal', density: 'compact', radius: 0 }, tabs: { style: 'square' }, mods: ['mono-ui'], sounds: { enabled: true, pack: 'typewriter' } },
  { id: 'retro', name: 'Retro 95', text: 'Gray bevels, like it is 1995.', appearance: { theme: 'newsprint', radius: 0 }, tabs: { style: 'square' }, mods: ['retro-95'] },
  { id: 'cozy', name: 'Cozy', text: 'Big soft shapes in warm colors.', appearance: { theme: 'peach', density: 'roomy', radius: 18, contentInset: 6 }, tabs: { style: 'pill' } },
  { id: 'dock', name: 'Dock', text: 'All controls at the bottom of the window.', appearance: { theme: 'ocean', radius: 14 }, tabs: { position: 'bottom', style: 'pill' }, toolbar: { position: 'bottom' } },
];

const TOOLBAR_ITEMS = ['back', 'forward', 'reload', 'home', 'sidebar', 'omnibox', 'media', 'later', 'library', 'passwords', 'hide', 'group', 'bookmark', 'shield', 'reader',
  'dark', 'split', 'screenshot', 'mute', 'zoom', 'downloads', 'history', 'devtools', 'palette', 'studio', 'plugins', 'menu'];

const SETTINGS = {
  appearance: {
    theme: 'quantum',
    followSystem: false,
    lightTheme: 'daylight',
    darkTheme: 'quantum',
    overrides: {},
    customThemes: [],
    font: '',
    fontSize: 13,
    radius: 9,
    density: 'normal',        // compact | normal | roomy
    animations: true,
    windowControls: 'windows', // windows | mac
    contentInset: 0,          // gap around the page, in px
    wallpaper: '',            // picture behind the bars: file:<name>
    wallpaperTint: 55,
    customCss: '',
  },
  tabs: {
    position: 'top',          // top | bottom | left | right
    style: 'rounded',         // rounded | pill | square | underline | slanted
    minWidth: 60,
    maxWidth: 220,
    sideWidth: 220,
    showClose: 'hover',       // always | hover | never
    showFavicons: true,
    openNextToCurrent: true,
    doubleClickCloses: false,
    wheelSwitches: false,
    previews: true,
    closeWindowWithLast: false,
    sleepAfter: 30,           // minutes, 0 = never
  },
  toolbar: {
    position: 'top',          // top | bottom
    items: ['back', 'forward', 'reload', 'home', 'omnibox', 'media', 'later', 'shield', 'downloads', 'sidebar', 'studio', 'plugins', 'menu'],
    hiddenPluginButtons: [],
    omniboxAlign: 'left',     // left | center
    showFullUrl: false,
    bookmarksBar: 'newtab',   // always | newtab | never
  },
  sidebar: { side: 'left', width: 300, webPanels: [] },
  newtab: {
    background: 'field',      // field | gradient | solid | image
    image: '',
    dim: 35,
    clock: true,
    clock24: false,
    greeting: true,
    name: '',
    search: true,
    shortcuts: true,
    shortcutList: [
      { title: 'YouTube', url: 'https://www.youtube.com/' },
      { title: 'GitHub', url: 'https://github.com/' },
      { title: 'Wikipedia', url: 'https://www.wikipedia.org/' },
      { title: 'Reddit', url: 'https://www.reddit.com/' },
    ],
    notes: false,
    noteText: '',
    todo: false,
    todoList: [],
    top: false,               // most visited sites
    topHidden: [],
    calendar: false,
    countdown: false,
    countdownName: '',
    countdownTo: '',          // 2027-01-31
    later: false,
    bookmarks: false,
    order: [],                // widget ids, first to last; anything missing follows in the usual order
    hiddenWidgets: [],        // plugin widgets the user switched off
    clockStyle: 'digital',    // digital | analog | words
    align: 'left',            // left | center
    customCss: '',
  },
  search: { engine: 'google', engines: ENGINES, suggestions: false },
  startup: { mode: 'restore', homepage: 'quantum://newtab/', urls: [] }, // restore | newtab | urls
  privacy: {
    blocker: true,
    blockerAllow: [],
    customFilters: '',
    filterLists: [],
    httpsOnly: false,
    gpc: true,
    clearOnExit: false,
    secureDns: 'automatic',   // off | automatic | secure
    dnsServer: 'https://cloudflare-dns.com/dns-query',
    proxy: '',
  },
  pages: {
    forceDark: false,
    forceDarkExcept: [],
    hidden: {},               // site -> selectors the user chose to hide
    defaultFont: '',
    fontSize: 16,
    minFontSize: 0,
    zoom: 100,
    userAgent: '',
    spellcheck: true,
    autoplay: true,
  },
  downloads: { folder: '', ask: false },
  shortcuts: {},              // command id -> accelerator override
  buttons: [],                // made by the user, see buttons.js
  gestures: {                 // hold the right mouse button and draw
    enabled: false,
    map: { L: 'nav.back', R: 'nav.forward', U: 'tab.new', DR: 'tab.close', UD: 'nav.reload', DL: 'tab.reopen', UL: 'tab.previous', UR: 'tab.next', D: 'page.readLater' },
  },
  sounds: { enabled: false, pack: 'soft', volume: 35, typing: true },
  passwords: { enabled: true },
  updates: { mode: 'auto' },  // auto | ask | off
  welcomed: false,
  schema: 2,                  // see Browser.migrate()
  mods: { enabled: ['scrollbars', 'link-peek'], values: {}, allowUiScripts: false },
  plugins: { enabled: ['page-notes', 'tab-tidy', 'dev-toolkit'], granted: {}, values: {} },
  extensions: [],             // unpacked Chrome extension folders
};

module.exports = { THEMES, LOOKS, ENGINES, TOOLBAR_ITEMS, SETTINGS };
