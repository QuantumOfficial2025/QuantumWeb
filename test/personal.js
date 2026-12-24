'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { nativeImage } = require('electron');
const suite = require('./lib');
const { readPack, applyPack, buildPack } = require('../src/main/packs');
const { Profiles } = require('../src/main/profiles');

let s;
let dead;
const input = (t) => t.ui('(() => { const i = document.querySelector(".omni input"); return [i.value, i.selectionStart, i.selectionEnd]; })()');

module.exports = suite({
  async 'the address bar completes known sites'(t) {
    s = await t.site({
      '/': '<title>One</title><script>window.stamp = Math.random()</script><p>one</p>', '/two': '<title>Two</title>', '/tall': '<title>Tall</title><body style="margin:0"><div style="height:3000px;background:linear-gradient(red,blue)"></div>',
      '/form': '<title>Form</title><form method="post" action="/two"><button>go</button></form>',
    });
    const { history } = t.browser;
    for (const page of ['today', 'week', 'map']) history.add(`https://www.weather-example.test/${page}`, 'Weather');
    history.add('https://web-other.test/', 'Other');
    const ui = t.win.ui.webContents;
    const type = async (text) => { for (const c of text) { t.key(ui, c); await t.sleep(20); } };
    t.win.focusUi('omnibox');
    await t.until(() => t.ui('document.activeElement === document.querySelector(".omni input")'), 'focus');
    await t.ui('document.querySelector(".omni input").select()');
    await type('we');
    await t.until(async () => (await input(t))[0] === 'weather-example.test', 'completion');
    t.eq(await input(t), ['weather-example.test', 2, 20], 'the rest is selected');
    await type('b');
    await t.until(async () => (await input(t))[0] === 'web-other.test', 'a better match while typing on');
    t.key(ui, 'Backspace');
    await t.sleep(250);
    t.eq((await input(t))[0], 'web', 'deleting is not undone');
    t.key(ui, 'Escape');
    t.key(ui, 'Escape');
    const { completion } = require('../src/main/omnibox');
    t.eq([completion(t.browser, 'weather-example.test/to')?.text, completion(t.browser, 'we are'), completion(t.browser, 'zzz')], ['weather-example.test/today', null, null], 'paths, sentences and unknown text');
  },
  async 'settings links open the right section, also when settings is open'(t) {
    t.win.openInternal('settings', '#toolbar');
    const tab = await t.until(() => t.win.activeTab.wc?.getURL().includes('settings') && t.win.activeTab, 'settings');
    const current = () => t.js(tab.wc, 'document.querySelector("nav button.on")?.textContent');
    await t.until(async () => (await current()) === 'Toolbar', 'the toolbar section');
    t.win.openInternal('settings', '#privacy');
    await t.until(async () => (await current()) === 'Privacy', 'the privacy section');
    t.eq(t.win.tabs.filter((x) => x.url.includes('settings')).length, 1, 'one settings tab');
    await t.js(tab.wc, '(() => { const i = document.querySelector("nav input"); i.value = "rounding"; i.dispatchEvent(new Event("input")); })()');
    await t.until(() => t.js(tab.wc, 'document.querySelectorAll(".hit").length > 0'), 'search results');
    await t.js(tab.wc, 'document.querySelector(".hit").click()');
    await t.until(async () => (await current()) === 'Appearance' && t.js(tab.wc, '!!document.querySelector(".found")'), 'the setting');
    t.win.closeTab(tab);
  },
  async 'a page that failed loads by itself once the site is back'(t) {
    const http = require('http');
    const probe = http.createServer();
    await new Promise((r) => { probe.listen(0, '127.0.0.1', r); });
    const { port } = probe.address();
    await new Promise((r) => { probe.close(r); });
    t.browser.retryAfter = [0.3, 0.5, 1, 1, 1];
    const tab = t.win.createTab(`http://127.0.0.1:${port}/`);
    await t.until(() => tab.error && tab.tries > 0, 'the first retry');
    await t.until(() => t.js(tab.wc, '[...document.querySelectorAll("button")].map((b) => b.textContent).join().includes("Try again,Play")'), 'the buttons');
    dead = http.createServer((_q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<title>Back again</title>'); });
    await new Promise((r) => { dead.listen(port, '127.0.0.1', r); });
    await t.until(() => tab.title === 'Back again', 'the page');
    t.eq([tab.error, tab.tries], [null, 0], 'state');
    dead.closeAllConnections();
    dead.close();
    tab.method = 'POST';
    t.ok(!tab.shouldRetry({ code: -102, url: 'http://a.test/' }), 'a sent form is never repeated');
    tab.method = 'GET';
    t.ok(!tab.shouldRetry({ code: -105, url: 'http://typo.test/' }) && !tab.shouldRetry({ code: -201, url: 'https://a.test/' }), 'typos and bad certificates');
    t.win.closeTab(tab);
  },
  async 'a tab moves to another window without reloading'(t) {
    const tab = await t.open(`${s.url}/`);
    const stamp = await t.js(tab.wc, 'window.stamp');
    const count = t.win.tabs.length;
    const other = t.win.tearOff(tab);
    t.eq([t.win.tabs.length, other.tabs.length, tab.win === other], [count - 1, 1, true], 'moved');
    await t.until(() => other.ready && tab.view.getVisible() && tab.view.getBounds().width > 100, 'its place in the new window');
    t.eq(await t.js(tab.wc, 'window.stamp'), stamp, 'same page');
    const b = t.win.win.getBounds();
    other.giveTab(tab, t.win);
    t.ok(t.win.tabs.includes(tab) && t.win.activeTab === tab, 'and back');
    await t.until(() => t.browser.windows.length === 1, 'the empty window to close');
    t.eq(await t.js(tab.wc, 'window.stamp'), stamp, 'still the same page');
    t.win.dropTab(tab, { x: b.x + b.width + 400, y: b.y + 50 });
    await t.until(() => t.browser.windows.length === 2 && tab.win !== t.win, 'dropping outside makes a window');
    const w = tab.win;
    const priv = t.browser.createWindow({ isPrivate: true });
    t.ok(!w.giveTab(tab, priv), 'never into a private window');
    priv.win.close();
    w.createTab(`${s.url}/two`);
    await t.until(() => w.activeTab.title === 'Two', 'a second tab');
    w.win.close();
    await t.until(() => t.browser.windows.length === 1, 'windows to close');
  },
  async 'closed tabs and windows can be picked from a list'(t) {
    const { shared } = t.browser.api;
    const { windows } = shared.recent({ win: t.win });
    t.eq([windows.length, windows[0].count], [1, 2], 'the closed window');
    shared.reopenWindow({ win: t.win }, windows[0].at);
    await t.until(() => t.browser.windows.length === 2, 'the window');
    const back = t.browser.windows[1];
    t.eq(back.tabs.length, 2, 'its tabs');
    back.win.close();
    await t.until(() => t.browser.windows.length === 1, 'closing');
    const a = await t.open(`${s.url}/?a`);
    const b = await t.open(`${s.url}/?b`);
    t.win.closeTab(a);
    t.win.closeTab(b);
    await t.until(() => t.win.closed.at(-1)?.url.endsWith('?b'), 'both closed');
    const { tabs } = shared.recent({ win: t.win });
    shared.reopenTab({ win: t.win }, tabs[1].at);
    await t.until(() => t.win.activeTab.url.endsWith('?a'), 'the older one');
  },
  async 'own buttons run their steps and sit in the toolbar'(t) {
    const { shared } = t.browser.api;
    const [b] = shared.buttonsSave(null, [{ name: 'Go', icon: '🚀', steps: [{ type: 'theme', id: 'forest' }, { type: 'wait', seconds: 0.2 }, { type: 'open', url: `${s.url}/two`, where: 'tab' }] }]);
    const id = `button:${b.id}`;
    t.browser.setSetting('toolbar.items', [...t.browser.settings.toolbar.items, id]);
    t.browser.setSetting('shortcuts', { [id]: ['Alt+G'] });
    t.ok(shared.commands().some((c) => c.id === id), 'in the palette');
    await t.until(() => t.ui(`!!document.querySelector('[data-own="${b.id}"]')`), 'the toolbar button');
    await t.ui(`document.querySelector('[data-own="${b.id}"]').click()`);
    await t.until(() => t.win.activeTab.title === 'Two' && t.browser.theme().id === 'forest', 'the steps');
    const count = t.win.tabs.length;
    t.key(t.win.activeTab.wc, 'G', ['alt']);
    await t.until(() => t.win.tabs.length === count + 1, 'its shortcut');
    shared.buttonsSave(null, []);
    t.eq([t.browser.settings.toolbar.items.includes(id), t.browser.settings.shortcuts], [false, {}], 'deleting cleans up');
    t.browser.updateSettings({ appearance: { theme: 'quantum' } });
  },
  async 'packs carry a setup and nothing dangerous'(t) {
    const { browser } = t;
    const pack = readPack(browser, JSON.parse(JSON.stringify({
      quantumpack: 1, name: 'P', look: { appearance: { radius: 999, theme: 'x', customCss: 'x' }, tabs: { position: 'left', style: 'nope' }, plugins: { enabled: ['x'] } }, theme: { name: 'Odd', dark: true, colors: { bg: '#101010', accent: 'url(x)' } },
      mods: [{ name: 'Styles', type: 'site', matches: ['*://a.test/*'], css: 'p{}' }, { name: 'Script', type: 'site', matches: ['*://a.test/*'], js: 'x()' }], buttons: [{ name: 'B', steps: [{ type: 'js' }, { type: 'command', id: 'tab.new' }] }],
      settings: { mods: { allowUiScripts: true }, plugins: { enabled: ['tab-tidy'] } },
    })));
    const before = structuredClone(browser.settings);
    t.eq(applyPack(browser, pack).off, 1, 'scripts that stay off');
    const now = browser.settings;
    t.eq([now.appearance.radius, now.tabs.position, now.tabs.style, browser.theme().name, now.appearance.customCss], [24, 'left', before.tabs.style, 'Odd', ''], 'look');
    const mod = (name) => [...browser.mods.mods.values()].find((m) => m.name === name);
    t.eq([browser.mods.isEnabled(mod('Styles').id), browser.mods.isEnabled(mod('Script').id)], [true, false], 'mods');
    t.eq([now.plugins, now.mods.allowUiScripts, now.buttons.at(-1).steps.length], [before.plugins, before.mods.allowUiScripts, 1], 'nothing else');
    applyPack(browser, pack);
    t.eq([...browser.mods.mods.values()].filter((m) => m.name === 'Styles').length, 1, 'no copies when added twice');
    const made = buildPack(browser, { name: 'Mine', look: true, mods: [mod('Styles').id], buttons: true });
    t.eq([readPack(browser, made).mods[0].css, made.theme.name, 'plugins' in made], ['p{}', 'Odd', false], 'round trip');
    browser.undoLook();
    t.ok(browser.theme().name === 'Odd', 'undo goes back one step');
    browser.updateSettings({ appearance: { theme: 'quantum' }, tabs: { position: 'top' } });
    let error = '';
    try { readPack(browser, { settings: {} }); } catch (err) { error = err.message; }
    t.ok(error.includes('not a QuantumWeb pack'), 'other files');
  },
  async 'profiles are created and started'(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-prof-'));
    const p = new Profiles(t.browser, root);
    const started = [];
    p.spawn = (_exe, args, o) => { started.push([args.at(-1), Object.keys(o.env).some((k) => k.startsWith('QW_'))]); return { on() {}, unref() {} }; };
    const id = p.create('My Work!');
    t.eq([id, p.create('my work')], ['my-work', 'my-work-2'], 'folders');
    p.open(id);
    t.eq([started, p.list().map((x) => x.name)], [[['--profile=my-work', false]], ['Main', 'My Work!', 'my work']], 'started');
    let error = '';
    try { p.open('../x'); } catch (err) { error = err.message; }
    t.ok(error, 'unknown profiles are refused');
    fs.rmSync(root, { recursive: true, force: true });
  },
  async 'the new tab page shows, orders and hides widgets'(t) {
    const { browser } = t;
    browser.updateSettings({ newtab: { calendar: true, countdown: true, countdownTo: '2030-01-01', later: true, bookmarks: true, top: true, clockStyle: 'words', align: 'center', order: ['calendar', 'clock'] } });
    const tab = await t.open('quantum://newtab/');
    const bad = [];
    tab.wc.on('console-message', (e) => { if (e.level === 'error') bad.push(e.message); });
    await t.until(() => t.js(tab.wc, 'document.querySelectorAll("main .card").length === 4 && document.querySelectorAll(".month .today").length === 1'), 'the cards');
    t.ok(await t.js(tab.wc, 'document.querySelector("main").firstElementChild.classList.contains("cards") && !!document.querySelector(".clock.words")'), 'the calendar is first');
    browser.plugins.setEnabled('habits', true);
    await t.until(() => t.js(tab.wc, 'document.querySelector("main").innerText.includes("Drink water")'), 'a plugin widget', 12_000);
    await t.js(tab.wc, '[...document.querySelectorAll("button.wrow")].find((b) => b.innerText.includes("Read")).click()');
    await t.until(() => t.js(tab.wc, 'document.querySelector("main").innerText.includes("1 of 3 today")'), 'ticking a habit');
    await t.js(tab.wc, 'document.querySelector("#customize").click()');
    await t.until(() => t.js(tab.wc, 'document.querySelectorAll("#drawer .arrange").length === 12'), 'the panel');
    await t.js(tab.wc, 'document.querySelector("#drawer input[aria-label=\'Habits\']").click()');
    await t.until(() => browser.settings.newtab.hiddenWidgets.length === 1 && t.js(tab.wc, '!document.querySelector("main").innerText.includes("Drink water")'), 'hiding it');
    await t.js(tab.wc, 'document.querySelector("#drawer [data-key=up-greeting]").click()');
    await t.until(() => browser.settings.newtab.order.indexOf('greeting') === 1, 'moving up');
    t.eq(bad, [], 'errors');
    browser.plugins.setEnabled('habits', false);
    t.win.closeTab(tab);
  },
  async 'zoom is remembered for each site'(t) {
    const zoom = () => Math.round(t.win.activeTab.wc.getZoomFactor() * 100);
    const tab = await t.open(`${s.url}/`);
    tab.zoom(1);
    t.eq(zoom(), 110, 'zoomed');
    await t.open('quantum://about/');
    t.eq(zoom(), 100, 'other pages');
    await t.open(`${s.url}/two`);
    t.eq(zoom(), 110, 'same site');
    t.win.activeTab.zoom(0);
    t.eq(t.browser.zoomStore.data, {}, 'reset forgets it');
  },
  async 'bookmarking asks for a name and folder'(t) {
    const { bookmarks } = t.browser;
    const folder = bookmarks.add({ title: 'Recipes', folder: true });
    const tab = await t.open(`${s.url}/two`);
    await t.win.run('page.bookmark');
    await t.until(() => t.ui('document.querySelector(".pop form, form.pop")?.querySelector("input")?.value === "Two"'), 'the editor');
    await t.ui(`(() => { const f = document.querySelector("form.pop"); f.querySelector("input").value = "Soup"; f.querySelector("select").value = ${JSON.stringify(folder.id)}; f.requestSubmit(); })()`);
    await t.until(() => bookmarks.folder(folder.id).children[0]?.title === 'Soup', 'name and folder');
    await t.win.run('page.bookmark');
    await t.until(() => t.ui('document.querySelector("form.pop input")?.value === "Soup"'), 'the editor again');
    await t.ui('[...document.querySelectorAll("form.pop button")].find((b) => b.textContent === "Remove").click()');
    await t.until(() => !bookmarks.byUrl(tab.url), 'removing');
  },
  async 'every page of the menu fits and downloads show'(t) {
    const fits = () => t.ui('(() => { const p = document.querySelector(".pop"); const r = p.getBoundingClientRect(); const cut = [...p.querySelectorAll(".row .t")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent); return [r.top >= 0 && r.bottom <= innerHeight && p.scrollHeight <= p.clientHeight + 2, cut]; })()');
    const close = async () => { await t.ui('document.querySelector(".backdrop")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))'); await t.until(() => t.ui('!document.querySelector(".pop")'), 'closing'); };
    t.win.win.setContentSize(1100, 720);
    await t.until(() => t.ui('innerHeight === 720'), 'a small window');
    for (const page of ['', 'Page tools', 'Make it yours', 'Profiles']) {
      t.win.focusUi('menu');
      await t.until(() => t.ui('document.querySelectorAll(".pop .row").length > 10'), 'the menu');
      if (page) { await t.ui(`[...document.querySelectorAll(".pop .row")].find((r) => r.innerText.trim() === ${JSON.stringify(page)}).click()`); await t.until(() => t.ui('!!document.querySelector(".pop .back")'), page); }
      t.eq(await fits(), [true, []], `${page || 'main'} menu`);
      await close();
    }
    await t.ui('document.querySelector("[data-tool=downloads]").click()');
    await t.until(() => t.ui('document.querySelector(".pop")?.innerText.includes("All downloads")'), 'the downloads popup');
    await close();
  },
  async 'a screenshot of the whole page'(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-shot-'));
    t.browser.setSetting('downloads.folder', dir);
    // Chromium only draws windows that are shown, so this one is shown far outside the screen.
    t.win.win.setSkipTaskbar(true);
    t.win.win.setPosition(-9000, 0);
    t.win.win.showInactive();
    const tab = await t.open(`${s.url}/tall`);
    await t.win.run('page.fullshot');
    const [name] = await t.until(() => { const f = fs.readdirSync(dir); return f.length && f; }, 'the file');
    const { height } = nativeImage.createFromPath(path.join(dir, name)).getSize();
    const ratio = await t.js(tab.wc, 'devicePixelRatio');
    t.ok(height === 3000 || height === Math.round(3000 * ratio), `height ${height}`);
    fs.rmSync(dir, { recursive: true, force: true });
  },
});
