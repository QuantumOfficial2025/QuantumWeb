'use strict';
const suite = require('./lib');

let s;
const errors = [];

module.exports = suite({
  async 'typing in the address bar opens a page'(t) {
    s = await t.site({ '/': '<title>Typed</title>', '/b': '<title>Other</title>' });
    const ui = t.win.ui.webContents;
    ui.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
    t.win.focusUi('omnibox');
    await t.until(() => t.ui('document.activeElement === document.querySelector(".omni input")'), 'focus');
    for (const c of s.url.replace('http://', '')) t.key(ui, c);
    await t.until(() => t.ui('document.querySelectorAll(".suggest .row").length > 0'), 'suggestions');
    t.ok(t.win.overlay, 'the UI is raised over the page');
    t.key(ui, 'Enter');
    await t.until(() => t.win.activeTab.title === 'Typed', 'the page');
    await t.until(() => !t.win.overlay, 'the UI to drop back');
    t.eq(await t.ui('document.querySelector(".omni .shown").textContent'), s.url.replace('http://', ''), 'shown address');
  },
  async 'shortcuts work from the page and can be changed'(t) {
    const count = t.win.tabs.length;
    t.key(t.win.activeTab.wc, 'T', ['control']);
    await t.until(() => t.win.tabs.length === count + 1, 'Ctrl+T');
    const { shared } = t.browser.api;
    shared.setShortcut(null, 'tab.new', ['Ctrl+Shift+T']);
    const by = Object.fromEntries(shared.commands().map((c) => [c.id, c.keys]));
    t.eq([by['tab.new'], by['tab.reopen']], [['Ctrl+Shift+T'], []], 'a taken shortcut moves');
    await t.until(() => t.win.activeTab.wc && !t.win.activeTab.loading, 'new tab page');
    t.key(t.win.activeTab.wc, 'T', ['control']);
    await t.sleep(200);
    t.eq(t.win.tabs.length, count + 1, 'old shortcut is free');
    t.key(t.win.activeTab.wc, 'T', ['control', 'shift']);
    await t.until(() => t.win.tabs.length === count + 2, 'new shortcut');
    shared.setShortcut(null, 'tab.new', null);
    shared.setShortcut(null, 'tab.reopen', null);
    t.eq(t.browser.settings.shortcuts, {}, 'back to defaults');
  },
  async 'command palette runs commands'(t) {
    t.win.focusUi('palette');
    await t.until(() => t.ui('document.querySelectorAll(".palette .row").length > 20'), 'the list');
    await t.ui('(() => { const i = document.querySelector(".palette input"); i.value = "theme fjord"; i.dispatchEvent(new Event("input")); })()');
    await t.until(() => t.ui('document.querySelectorAll(".palette .row").length === 1'), 'one match');
    await t.ui('document.querySelector(".palette .row").click()');
    await t.until(() => t.browser.theme().id === 'nord', 'theme');
    await t.until(async () => (await t.ui('getComputedStyle(document.documentElement).getPropertyValue("--bg")')).trim() === '#2b303b', 'window colors');
    t.browser.updateSettings({ appearance: { theme: 'quantum' } });
  },
  async 'every menu opens'(t) {
    for (const [open, wants] of [['document.querySelector("[data-tool=menu]").click()', 'New private window'], ['document.querySelector(".wsbtn").click()', 'New workspace'], ['document.querySelector("[data-tool=plugins]").click()', 'Manage plugins'], ['document.querySelector(".site").click()', '']]) {
      await t.ui(open);
      const text = await t.until(() => t.ui('document.querySelector(".pop")?.innerText'), open);
      t.ok(text.includes(wants), text);
      const box = await t.ui('(() => { const r = document.querySelector(".pop").getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.top >= 0, r.bottom <= innerHeight]; })()');
      t.eq(box, [true, true, true, true], `${wants} menu is on screen`);
      await t.ui('document.querySelector(".backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))');
      await t.until(() => t.ui('!document.querySelector(".pop")'), 'menu to close');
    }
  },
  async 'every layout places the page correctly'(t) {
    const [w, h] = [t.win.win.getContentBounds().width, t.win.win.getContentBounds().height];
    for (const tabs of ['top', 'bottom', 'left', 'right']) {
      for (const toolbar of ['top', 'bottom']) {
        t.browser.updateSettings({ tabs: { position: tabs }, toolbar: { position: toolbar } });
        await t.until(async () => {
          const got = await t.ui(`(() => { const c = document.querySelector('#content').getBoundingClientRect(); return { x: Math.round(c.x), y: Math.round(c.y), width: Math.round(c.width), height: Math.round(c.height), controls: document.querySelectorAll('.controls').length, inTop: !!document.querySelector('#top .controls') }; })()`);
          const b = t.win.activeTab.view.getBounds();
          return got.controls === 1 && got.inTop && Math.abs(b.x - got.x) <= 1 && Math.abs(b.y - got.y) <= 1 && Math.abs(b.width - got.width) <= 1 && Math.abs(b.height - got.height) <= 1
            && b.y >= 28 && b.width > w * 0.6 && b.height > h * 0.7;
        }, `tabs ${tabs}, toolbar ${toolbar}`);
      }
    }
    t.browser.updateSettings({ tabs: { position: 'top' }, toolbar: { position: 'top' } });
  },
  async 'dragging a tab reorders it'(t) {
    while (t.win.tabs.length > 1) { t.win.closeTab(t.win.tabs[0]); const n = t.win.tabs.length; await t.until(() => t.win.tabs.length < n || n === 1, 'closing'); }
    for (const p of ['/', '/b']) await t.open(`${s.url}${p}`);
    const order = () => t.win.tabs.map((x) => x.title);
    const before = order();
    await t.until(() => t.ui('document.querySelectorAll(".tab").length === 3'), 'three tabs');
    const [from, to] = await t.ui('[...document.querySelectorAll(".tab")].filter((_, i) => i !== 1).map((e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 4), y: Math.round(r.y + r.height / 2) }; })');
    const wc = t.win.ui.webContents;
    wc.sendInputEvent({ type: 'mouseDown', ...to, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 6; i++) wc.sendInputEvent({ type: 'mouseMove', x: Math.round(to.x + ((from.x - 10 - to.x) * i) / 6), y: to.y, button: 'left', modifiers: ['leftButtonDown'] });
    await t.sleep(80);
    wc.sendInputEvent({ type: 'mouseUp', x: from.x - 10, y: from.y, button: 'left', clickCount: 1 });
    await t.until(() => order().join() === [before[2], before[0], before[1]].join(), `order, now ${order()}`);
  },
  async 'focus mode hides the bars'(t) {
    t.win.setZen(true);
    await t.until(() => t.win.activeTab.view.getBounds().y <= 4, 'page at the top');
    t.win.setZen(false);
    await t.until(() => t.win.activeTab.view.getBounds().y > 40, 'bars back');
  },
  async 'every browser page draws without errors'(t) {
    const pages = ['newtab', 'settings', 'history', 'bookmarks', 'downloads', 'studio', 'studio/?tab=mods', 'studio/?tab=extensions', 'studio/?tab=share', 'studio/?tab=mods&new=example.com', 'library', 'passwords', 'welcome', 'tasks', 'about'];
    for (const p of pages) {
      const bad = [];
      const tab = await t.open('about:blank');
      tab.wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') bad.push(e.message); });
      tab.load(`quantum://${p.includes('/') ? p : `${p}/`}`);
      await t.until(async () => tab.wc.getURL().startsWith('quantum:') && (await t.js(tab.wc, 'document.querySelector("main")?.innerText.trim().length || 0')) > 15, `${p} content`);
      await t.sleep(120);
      t.eq(bad, [], `${p} errors`);
      t.ok(await t.js(tab.wc, 'document.documentElement.scrollWidth <= innerWidth'), `${p} scrolls sideways`);
      t.win.closeTab(tab);
    }
  },
  async 'every settings section draws and controls save'(t) {
    const tab = await t.open('quantum://settings/');
    const bad = [];
    tab.wc.on('console-message', (e) => { if (e.level === 'error') bad.push(e.message); });
    await t.until(() => t.js(tab.wc, 'document.querySelectorAll("nav button").length === 12'), 'sections');
    t.browser.setSetting('gestures.enabled', true);
    for (let i = 0; i < 12; i++) {
      await t.js(tab.wc, `document.querySelectorAll("nav button")[${i}].click()`);
      await t.sleep(60);
      t.ok((await t.js(tab.wc, 'document.querySelector("main").innerText.length')) > 40, `section ${i}`);
      const unlabeled = await t.js(tab.wc, '[...document.querySelectorAll("main input, main select, main textarea, main button")].filter((e) => !e.ariaLabel && !e.innerText.trim() && !e.closest("label")).length');
      t.eq(unlabeled, 0, `controls without a name in section ${i}`);
    }
    t.eq(bad, [], 'errors');
    await t.js(tab.wc, 'document.querySelectorAll("nav button")[1].click(); document.querySelector("[aria-label=\'Tab shape\']").value = "pill"; document.querySelector("[aria-label=\'Tab shape\']").dispatchEvent(new Event("change"))');
    await t.until(() => t.browser.settings.tabs.style === 'pill', 'setting saved');
    await t.until(() => t.ui('document.querySelector("#app").dataset.tabstyle === "pill"'), 'window updated');
    await t.js(tab.wc, 'document.querySelectorAll("nav button")[2].click(); [...document.querySelectorAll(".zone")][1].querySelector(".chip").click()');
    await t.until(() => t.browser.settings.toolbar.items.length === 14, 'toolbar button added');
    t.browser.setSetting('gestures.enabled', false);
  },
  async 'custom themes: save, use, delete'(t) {
    const { shared } = t.browser.api;
    t.browser.setSetting('appearance.overrides', { accent: '#123456' });
    const id = shared.saveTheme(null, { name: 'Mine', dark: true, colors: { ...t.browser.theme().colors, bg: 'url(evil)' } });
    t.eq([t.browser.theme().id, t.browser.theme().colors.accent, t.browser.theme().colors.bg, t.browser.settings.appearance.overrides], [id, '#123456', '#12141c', {}], 'saved theme');
    shared.deleteTheme(null, id);
    t.eq(t.browser.theme().id, 'quantum', 'fallback');
  },
  async 'the window UI logged no errors'(t) { t.eq(errors, [], 'errors'); },
});
