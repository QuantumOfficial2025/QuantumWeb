'use strict';
const fs = require('fs');
const path = require('path');
const suite = require('./lib');

let s;
const form = '<title>Sign in</title><body style="margin:0"><form action="/done"><input name="user" autocomplete="username"><input name="pw" type="password"><button>Go</button></form>';
const mouse = (wc, type, x, y, button, extra = {}) => wc.sendInputEvent({ type, x, y, button, clickCount: 1, ...extra });

module.exports = suite({
  async 'tab groups: make, order, fold, save'(t) {
    s = await t.site({ '/': '<title>One</title><p>hello</p>', '/two': '<title>Two</title>', '/login': form, '/done': '<title>Done</title>', '/parts': '<title>Parts</title><body style="margin:0"><div class="banner" style="height:100px">Banner</div><p>Text</p>', '/play': '<title>Play</title><audio loop></audio>' });
    const { win } = t;
    const tabs = [win.activeTab];
    for (const p of ['/', '/two', '/done']) tabs.push(await t.open(`${s.url}${p}`));
    const [a, b, c, d] = tabs;
    const g = win.groupTabs([b, d]);
    t.eq(win.tabs.map((x) => x.id), [a, b, d, c].map((x) => x.id), 'members sit together');
    win.moveTab(c, 2);
    t.eq(c.group, g.id, 'dropping a tab inside joins the group');
    win.moveTab(c, 0);
    t.eq(c.group, '', 'dragging it out leaves the group');
    win.updateGroup(g.id, { name: 'Trip', color: '#6bcf82' });
    await t.until(async () => (await t.ui('document.querySelector(".group-chip")?.textContent')) === 'Trip', 'the label');
    win.activate(b);
    await t.ui('document.querySelector(".group-chip").click()');
    await t.until(() => win.groups[0].collapsed && ![b.id, d.id].includes(win.active), 'folding moves on to another tab');
    await t.until(() => t.ui('[...document.querySelectorAll(".tab.grouped")].every((e) => e.offsetWidth === 0)'), 'folded tabs are hidden');
    t.eq(win.sessionState().groups, [{ id: g.id, name: 'Trip', color: '#6bcf82', collapsed: true }], 'saved');
    win.activate(d);
    t.ok(!win.groups[0].collapsed, 'opening a member unfolds it');
    win.groupAction(g.id, 'close');
    await t.until(() => win.tabs.length === 2 && !win.groups.length, 'group closed');
    win.closeTab(c);
    await t.until(() => win.tabs.length === 1, 'cleanup');
  },
  async 'group editor and grouping by site'(t) {
    await t.open(`${s.url}/`);
    await t.win.run('tab.group');
    await t.until(() => t.ui('!!document.querySelector(".pop input[aria-label=\'Group name\']")'), 'editor');
    await t.ui('(() => { const i = document.querySelector(".pop input"); i.value = "Work"; i.dispatchEvent(new Event("input")); })()');
    await t.until(() => t.win.groups[0]?.name === 'Work', 'name saved');
    await t.ui('document.querySelector(".backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))');
    await t.win.run('tab.ungroup');
    t.eq(t.win.groups, [], 'empty groups disappear');
    await t.open(`${s.url}/two`);
    await t.win.run('tab.groupBySite');
    t.eq(t.win.tabs.filter((x) => x.group).length, 2, 'both pages of the site');
    t.win.groupAction(t.win.groups[0].id, 'close');
    await t.until(() => t.win.tabs.length === 1, 'cleanup');
  },
  async 'saves a login, encrypted, and fills it only on that site'(t) {
    const { passwords } = t.browser;
    const tab = await t.open(`${s.url}/login`);
    const sign = () => t.js(tab.wc, 'document.querySelector("[name=user]").value = "sam"; document.querySelector("[name=pw]").value = "Hunter-2-secret"; document.querySelector("button").click()');
    await sign();
    await t.until(() => t.ui('document.querySelector(".permission")?.innerText.includes("sam")'), 'the offer');
    await t.ui('[...document.querySelectorAll(".permission .btn")].find((b) => b.textContent === "Save").click()');
    await t.until(() => passwords.list().length === 1, 'saved');
    passwords.store.flush();
    const onDisk = fs.readFileSync(path.join(t.browser.dataDir, 'passwords.json'), 'utf8');
    t.ok(onDisk.includes('sam') && !onDisk.includes('Hunter'), 'the file holds no readable password');
    await t.until(() => tab.url.includes('/done') && !tab.loading, 'signed in');
    tab.load(`${s.url}/login`);
    await t.until(async () => tab.url.endsWith('/login') && !tab.loading && (await t.ui('!document.querySelector(".omni .keys").hidden')), 'key in the address bar');
    const [{ id }] = passwords.list();
    await passwords.fill(tab, id);
    await t.until(async () => JSON.stringify(await t.js(tab.wc, '[...document.querySelectorAll("input")].map((i) => i.value)')) === '["sam","Hunter-2-secret"]', 'filled');
    await sign();
    await t.until(() => tab.url.includes('/done'), 'second sign-in');
    await t.sleep(150);
    t.ok(!(await t.ui('!!document.querySelector(".permission")')), 'a known login is not offered again');
    const other = await t.site({ '/': form });
    const elsewhere = await t.open(`${other.url}/`);
    let refused = '';
    try { await passwords.fill(elsewhere, id); } catch (err) { refused = err.message; }
    t.ok(refused.includes('different site'), 'another site gets nothing');
    t.win.closeTab(elsewhere);
    t.win.closeTab(tab);
    other.close();
  },
  async 'only the Passwords page can read passwords'(t) {
    const { id } = t.browser.passwords.list()[0];
    const read = (tab) => t.js(tab.wc, `quantum.call('passwordReveal', '${id}').catch((e) => 'refused: ' + e.message)`);
    const settings = await t.open('quantum://settings/');
    t.eq(await read(settings), 'refused: Not allowed here', 'settings page');
    const page = await t.open('quantum://passwords/');
    t.eq(await read(page), 'Hunter-2-secret', 'passwords page');
    await t.until(() => t.js(page.wc, 'document.querySelector("main").innerText.includes("sam")'), 'listed');
    t.win.closeTab(settings);
    t.win.closeTab(page);
  },
  async 'never asks on a site after "Never here", or in private windows'(t) {
    const { passwords } = t.browser;
    const other = await t.site({ '/': form, '/done': '<title>Done</title>' });
    const tab = await t.open(`${other.url}/`);
    const sign = (x, user) => t.js(x.wc, `document.querySelector("[name=user]").value = "${user}"; document.querySelector("[name=pw]").value = "abc"; document.querySelector("button").click()`);
    await sign(tab, 'kim');
    await t.until(() => t.ui('!!document.querySelector(".permission")'), 'offer');
    await t.ui('[...document.querySelectorAll(".permission .btn")].find((b) => b.textContent === "Never here").click()');
    await t.until(() => passwords.never().includes(other.url), 'remembered');
    const priv = t.browser.createWindow({ isPrivate: true, urls: [`${s.url}/login`] });
    await t.until(() => priv.ready && priv.activeTab.title === 'Sign in' && !priv.activeTab.loading, 'private page');
    await sign(priv.activeTab, 'lee');
    await t.until(() => priv.activeTab.url.includes('/done'), 'private sign-in');
    await t.sleep(150);
    t.eq(priv.asks.size, 0, 'no question in a private window');
    priv.win.close();
    t.browser.lastFocused = t.win;
    t.win.closeTab(tab);
    other.close();
  },
  async 'mouse gestures run commands'(t) {
    const tab = await t.open(`${s.url}/`);
    tab.load(`${s.url}/two`);
    await t.until(() => tab.title === 'Two' && !tab.loading, 'second page');
    const draw = (points) => {
      mouse(tab.wc, 'mouseDown', ...points[0], 'right');
      for (let i = 1; i < points.length; i++) for (let k = 1; k <= 4; k++) mouse(tab.wc, 'mouseMove', ...[0, 1].map((n) => Math.round(points[i - 1][n] + ((points[i][n] - points[i - 1][n]) * k) / 4)), 'right', { modifiers: ['rightButtonDown'] });
      mouse(tab.wc, 'mouseUp', ...points.at(-1), 'right');
    };
    t.browser.setSetting('gestures.enabled', true);
    await t.sleep(120);
    draw([[400, 200], [200, 200]]);
    await t.until(() => tab.title === 'One', 'left goes back');
    await t.until(() => !tab.loading, 'page ready');
    await t.sleep(150);
    const count = t.win.tabs.length;
    draw([[300, 100], [300, 260], [480, 260]]);
    await t.until(() => t.win.tabs.length === count - 1, 'down, right closes the tab');
    t.browser.setSetting('gestures.enabled', false);
  },
  async 'hiding part of a page lasts, and can be undone'(t) {
    const tab = await t.open(`${s.url}/parts`);
    const display = () => t.js(tab.wc, 'getComputedStyle(document.querySelector(".banner")).display');
    const picking = t.win.run('page.hide');
    await t.until(() => t.js(tab.wc, 'document.documentElement.innerText.includes("Esc to cancel")'), 'picker');
    mouse(tab.wc, 'mouseMove', 60, 40, 'left');
    mouse(tab.wc, 'mouseDown', 60, 40, 'left');
    mouse(tab.wc, 'mouseUp', 60, 40, 'left');
    await picking;
    t.eq(t.browser.settings.pages.hidden, { '127.0.0.1': ['div.banner'] }, 'rule');
    await t.until(async () => (await display()) === 'none', 'hidden now');
    tab.reload();
    await t.sleep(100);
    await t.until(async () => !tab.loading && (await display()) === 'none', 'hidden after a reload');
    t.eq(tab.title, 'Parts', 'a reload keeps the title');
    await t.win.run('page.unhide');
    await t.until(async () => (await display()) === 'block', 'back again');
    t.win.closeTab(tab);
  },
  async 'media can be paused from another tab'(t) {
    const tab = await t.open(`${s.url}/play`);
    // One second of an almost silent tone.
    await t.js(tab.wc, `(async () => { const n = 8000; const d = new DataView(new ArrayBuffer(44 + n * 2)); const w = (o, x) => [...x].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
      w(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, n, true); d.setUint32(28, n * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); w(36, 'data'); d.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) d.setInt16(44 + i * 2, Math.sin(i / 5) * 40, true);
      const a = document.querySelector('audio'); a.src = URL.createObjectURL(new Blob([d.buffer], { type: 'audio/wav' })); await a.play(); })()`);
    const paused = () => t.js(tab.wc, 'document.querySelector("audio").paused');
    const home = await t.open('quantum://about/');
    await t.win.toggleMedia(tab);
    t.eq([await paused(), tab.mediaPaused], [true, true], 'paused');
    await t.until(() => t.ui('!document.querySelector("[data-tool=media]").hidden'), 'media button');
    await t.win.toggleMedia(tab);
    t.eq([await paused(), tab.mediaPaused], [false, false], 'playing again');
    t.win.closeTab(tab);
    t.win.closeTab(home);
  },
  async 'read later and saved tab sets'(t) {
    const { library } = t.browser;
    const a = await t.open(`${s.url}/`);
    await t.win.run('page.readLater');
    t.eq(library.later.map((x) => [x.title, x.done]), [['One', false]], 'read later');
    const b = await t.open(`${s.url}/two`);
    t.win.updateGroup(t.win.groupTabs([a, b]).id, { name: 'Pair' });
    t.eq(library.saveSet(t.win, 'My set'), 2, 'saved tabs');
    const page = await t.open('quantum://library/');
    await t.until(() => t.js(page.wc, 'document.querySelector("main").innerText.includes("My set") && document.querySelector("main").innerText.includes("One")'), 'library page');
    t.win.groupAction(t.win.groups[0].id, 'close');
    await t.until(() => !t.win.groups.length, 'closed');
    library.openSet(t.win, library.sets[0].id);
    t.eq([t.win.groups[0].name, t.win.members(t.win.groups[0].id).map((x) => x.url)], ['Pair', [`${s.url}/`, `${s.url}/two`]], 'opened with its group');
    t.win.groupAction(t.win.groups[0].id, 'close');
    t.win.closeTab(page);
  },
  async 'looks change everything at once and can be undone'(t) {
    const { browser } = t;
    browser.updateSettings({ appearance: { theme: 'forest', customCss: '/* mine */' } });
    browser.applyLook('sidecar');
    t.eq([browser.theme().id, browser.settings.tabs.position, browser.settings.appearance.contentInset, browser.settings.appearance.customCss], ['grape', 'left', 8, '/* mine */'], 'applied');
    await t.until(() => t.ui('!!document.querySelector("#left .sidetabs .tab")'), 'side tabs');
    browser.undoLook();
    t.eq([browser.theme().id, browser.settings.tabs.position], ['forest', 'top'], 'undone');
    await t.until(() => t.ui('!!document.querySelector("#top .tab")'), 'top tabs');
  },
  async 'wallpaper shows behind the bars'(t) {
    const dir = path.join(t.browser.dataDir, 'wallpaper');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(t.browser.rootDir, 'build/icon.png'), path.join(dir, 'w.png'));
    t.browser.setSetting('appearance.wallpaper', 'file:w.png');
    await t.until(() => t.ui('getComputedStyle(document.querySelector("#top")).backgroundImage.includes("quantum://ui/wallpaper")'), 'style');
    t.eq(await t.ui('new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = "quantum://ui/wallpaper?x"; })'), true, 'picture loads');
    t.eq(await t.ui('getComputedStyle(document.querySelector("#app")).backgroundImage'), 'none', 'the page area stays see-through');
    t.browser.setSetting('appearance.wallpaper', '');
  },
});
