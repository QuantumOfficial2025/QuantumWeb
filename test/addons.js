'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const suite = require('./lib');

let s;
const color = (t, tab) => t.js(tab.wc, 'getComputedStyle(document.body).color');

module.exports = suite({
  async 'site mods: styles, scripts and options'(t) {
    s = await t.site({
      '/': '<title>Page</title><body><script>window.early = document.documentElement.dataset.early; window.secret = 7</script><p>text</p><article><p>word word word</p></article>',
      '/ads': '<title>Ads</title><body><div class="ad-box">ad</div><script src="http://tracker.localhost:PORT/t.js"></script><script src="/own.js"></script>',
      '/own.js': (_q, r) => { r.writeHead(200, { 'Content-Type': 'text/javascript' }); r.end('window.own = 1'); },
      '/t.js': (_q, r) => { r.writeHead(200, { 'Content-Type': 'text/javascript' }); r.end('window.tracked = 1'); },
    });
    const { mods } = t.browser;
    const id = mods.save({ name: 'Test mod', type: 'site', matches: [`${s.url}/*`], runAt: 'start', css: 'body { color: var(--tint); }', js: 'document.documentElement.dataset.early = mod.values.tint; window.leak = 1; // comment', options: [{ key: 'tint', type: 'color', default: '#ff0000' }] });
    t.browser.setSetting('mods.enabled', [...t.browser.settings.mods.enabled, id]);
    const tab = await t.open(`${s.url}/`);
    t.eq(await color(t, tab), 'rgb(255, 0, 0)', 'color');
    t.eq(await t.js(tab.wc, '[window.early, typeof window.leak]'), ['#ff0000', 'undefined'], 'runs before the page, apart from it');
    t.browser.setSetting('mods.values', { [id]: { tint: '#0000ff' } });
    await t.until(async () => (await color(t, tab)) === 'rgb(0, 0, 255)', 'live option change');
    t.browser.setSetting('mods.enabled', []);
    await t.until(async () => (await color(t, tab)) === 'rgb(0, 0, 0)', 'turning it off');
    t.browser.setSetting('mods.values', { [id]: { tint: 'red;} body{display:none' } });
    t.ok(mods.cssOf(mods.mods.get(id)).startsWith(':root{--tint:red bodydisplay:none;}\n'), 'option values cannot add rules');
  },
  async 'imports a userscript'(t) {
    const file = path.join(os.tmpdir(), `qw-${Date.now()}.user.js`);
    fs.writeFileSync(file, `// ==UserScript==\n// @name Script One\n// @match ${s.url}/*\n// @grant none\n// ==/UserScript==\nGM_setValue('n', (GM_getValue('n', 0)) + 1); document.title = 'n' + GM_getValue('n') + window.secret;`);
    const id = t.browser.mods.importFrom(file);
    fs.rmSync(file);
    t.ok(!t.browser.mods.isEnabled(id), 'imported scripts start off');
    t.browser.setSetting('mods.enabled', [id]);
    const tab = await t.open(`${s.url}/`);
    await t.until(() => tab.title === 'n17', `script result, title is ${tab.title}`);
    t.browser.setSetting('mods.enabled', []);
    t.browser.mods.remove(id);
  },
  async 'window mods restyle the browser'(t) {
    const width = () => t.ui('getComputedStyle(document.querySelector(".tab.active")).width');
    const before = await width();
    t.browser.setSetting('mods.enabled', ['big-active-tab']);
    await t.until(async () => (await width()) === '280px' && before !== '280px', `active tab width (was ${before})`);
    t.browser.setSetting('mods.enabled', []);
    const id = t.browser.mods.save({ name: 'UI script', type: 'ui', css: '', js: 'window.pwned = 1' });
    t.browser.setSetting('mods.enabled', [id]);
    t.eq(t.browser.mods.uiScripts().length, 0, 'window scripts are off unless allowed');
    t.browser.setSetting('mods.enabled', []);
  },
  async 'every bundled mod is valid'(t) {
    const all = [...t.browser.mods.mods.values()].filter((m) => m.builtin);
    t.eq(all.length, 28, 'count');
    t.browser.setSetting('mods.enabled', all.map((m) => m.id));
    const errors = [];
    const tab = t.win.createTab('about:blank');
    tab.wc.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
    tab.load(`${s.url}/`);
    await t.until(() => tab.title === 'Page' && !tab.loading, 'page with every mod');
    await t.sleep(200);
    t.eq(errors, [], 'script errors');
    t.eq(await t.js(tab.wc, 'document.querySelectorAll("button[aria-label=\'Back to top\']").length'), 1, 'back to top');
    t.browser.setSetting('mods.enabled', []);
  },
  async 'bundled plugins all start cleanly'(t) {
    const { plugins } = t.browser;
    const ids = [...plugins.plugins.keys()];
    t.eq(ids.length, 17, 'count');
    for (const id of ids) plugins.setEnabled(id, true);
    // Seventeen processes start here, which takes a while when every suite runs at once.
    const count = () => { const c = plugins.contributions(); return `${c.buttons.length} buttons, ${c.commands.length} commands`; };
    try { await t.until(() => plugins.contributions().buttons.length === 6 && plugins.contributions().commands.length >= 14, 'buttons and commands', 15_000); } catch (err) { throw new Error(`${err.message}; got ${count()}`); }
    await t.sleep(500);
    t.eq([...plugins.running].filter(([, r]) => r.error).map(([id, r]) => `${id}: ${r.error}`), [], 'errors');
    await t.until(() => t.ui('document.querySelectorAll(".plugin-buttons .ib").length === 6'), 'buttons in the toolbar');
  },
  async 'converter, page palette and speech work'(t) {
    const { plugins } = t.browser;
    const { suggest } = require('../src/main/omnibox');
    for (const [q, want] of [['cv 10 km to mi', '6.213712 mi'], ['cv 72 f', '22.22222 c'], ['cv 5 ft in', '60 in'], ['cv 1 gb to mib', '953.6743 mib'], ['cv 3 km to kg', 'That conversion is not known']]) t.eq((await suggest(t.browser, t.win, q))[0]?.title, want, q);
    const tab = await t.open(`${s.url}/`);
    await t.js(tab.wc, 'document.body.style.background = "#123456"');
    t.win.openPanel('plugin:page-palette:palette');
    await t.until(() => t.js(t.win.panelView.webContents, 'document.querySelector("#colors").innerText.includes("#123456")'), 'colors');
    t.win.openPanel('');
    const speech = await plugins.running.get('read-aloud').view.webContents.executeJavaScript('new Promise((r) => { const u = new SpeechSynthesisUtterance("one"); u.volume = 0; u.onend = () => r("ok"); u.onerror = (e) => r(e.error); speechSynthesis.speak(u); setTimeout(() => r("no answer"), 5000); })', false);
    t.eq(speech, 'ok', 'speech');
    t.win.closeTab(tab);
  },
  async 'plugin commands, page access and address bar keyword'(t) {
    const { plugins } = t.browser;
    const tab = await t.open(`${s.url}/`);
    await t.win.run('plugin:dev-toolkit:outline');
    await t.until(() => t.js(tab.wc, '!!document.querySelector("#qw-outline")'), 'outlines');
    const { suggest } = require('../src/main/omnibox');
    const items = await suggest(t.browser, t.win, 'dev hello');
    t.ok(items.some((i) => i.type === 'plugin' && i.copy === 'aGVsbG8='), `Base64 in ${JSON.stringify(items.map((i) => i.title))}`);
    t.win.createTab(`${s.url}/`, { background: true });
    t.win.createTab(`${s.url}/`, { background: true });
    const same = () => t.win.tabs.filter((x) => x.url === `${s.url}/`).length;
    t.ok(same() >= 3, 'duplicates');
    await t.win.run('plugin:tab-tidy:dedupe');
    await t.until(() => same() === 1, 'duplicates closed');
    t.ok(plugins.running.has('tab-tidy'), 'still running');
  },
  async 'plugin panel in the sidebar'(t) {
    t.win.openPanel('plugin:page-notes:notes');
    await t.until(() => t.win.panelView?.getBounds().width > 100 && t.win.panelView.getVisible(), 'panel placed');
    const wc = t.win.panelView.webContents;
    await t.until(async () => (await t.js(wc, 'document.querySelector("#site").textContent')) === '127.0.0.1', 'site name');
    await t.js(wc, '(() => { const a = document.querySelector("textarea"); a.value = "remember"; a.dispatchEvent(new Event("input")); })()');
    await t.until(() => t.browser.plugins.storageFor('page-notes').data['127.0.0.1'] === 'remember', 'note saved');
    t.browser.plugins.setEnabled('page-notes', false);
    t.eq([t.win.panel, t.win.panelView], ['', null], 'panel closes with its plugin');
  },
  async 'plugin settings reach the plugin'(t) {
    t.browser.setSetting('plugins.values', { 'focus-timer': { work: 50 } });
    await t.win.run('plugin:focus-timer:toggle');
    await t.until(() => t.browser.plugins.contributions().buttons.find((b) => b.id === 'timer').badge === '50', 'timer badge');
  },
  async 'creating a plugin gives a working one'(t) {
    const { plugins } = t.browser;
    const id = plugins.scaffold('Fresh One');
    plugins.setEnabled(id, true);
    await t.until(() => plugins.contributions().buttons.some((b) => b.plugin === id), 'its button');
    t.eq(plugins.running.get(id).error, '', 'error');
    plugins.remove(id);
  },
  async 'loads an unpacked Chrome extension'(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-ext-'));
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Ext', version: '1.2', action: { default_popup: 'p.html' }, content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['c.js'] }] }));
    fs.writeFileSync(path.join(dir, 'c.js'), 'document.documentElement.dataset.ext = "yes"');
    fs.writeFileSync(path.join(dir, 'p.html'), '<title>Pop</title>');
    await t.browser.addExtension(dir);
    const tab = await t.open(`${s.url}/`);
    t.eq(await t.js(tab.wc, 'document.documentElement.dataset.ext'), 'yes', 'content script');
    const [ext] = t.browser.listExtensions();
    t.eq([ext.name, ext.version, ext.popup], ['Ext', '1.2', true], 'listing');
    t.win.openPanel(`ext:${ext.id}`);
    await t.until(() => t.win.panelView?.webContents.getTitle() === 'Pop', 'popup in the sidebar');
    t.win.openPanel('');
    t.browser.removeExtension(dir);
    t.eq(t.browser.listExtensions(), [], 'removed');
    fs.rmSync(dir, { recursive: true, force: true });
  },
  async 'blocks trackers and hides ad boxes'(t) {
    const { port } = s;
    t.browser.setSetting('privacy.customFilters', '||tracker.localhost^\n127.0.0.1##.ad-box');
    const html = `<title>Ads</title><div class="ad-box">ad</div><script src="http://tracker.localhost:${port}/t.js"></script><script src="/own.js"></script>`;
    const other = await t.site({ '/': html, '/own.js': (_q, r) => { r.writeHead(200, { 'Content-Type': 'text/javascript' }); r.end('window.own = 1'); } });
    const tab = await t.open(`${other.url}/`);
    const state = () => t.js(tab.wc, '[typeof window.tracked, window.own, getComputedStyle(document.querySelector(".ad-box")).display]');
    t.eq(await state(), ['undefined', 1, 'none'], 'blocked');
    t.eq(tab.blocked, 1, 'counter');
    await t.win.run('page.blocker');
    await t.until(async () => !tab.loading && JSON.stringify(await state()) === '["number",1,"block"]', 'site exception');
  },
});
