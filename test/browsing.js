'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { session } = require('electron');
const suite = require('./lib');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let s;

module.exports = suite({
  async 'loads a page and records title, icon and history'(t) {
    s = await t.site({
      '/': '<title>Home page</title><link rel="icon" href="/icon.png"><a id="next" href="/two">two</a><p>needle and needle</p>',
      '/two': '<title>Second</title><a id="pop" href="/popup" target="_blank" rel="opener">pop</a>',
      '/popup': '<title>Popup</title><script>document.title = window.opener ? "has opener" : "no opener"</script>',
      '/icon.png': (_q, r) => { r.writeHead(200, { 'Content-Type': 'image/png' }); r.end(PNG); },
      '/file.bin': (_q, r) => { r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="file.bin"' }); r.end(Buffer.alloc(5000, 1)); },
      '/article': `<title>Story</title><nav>${'<a href="/">menu link</a> '.repeat(20)}</nav><main><h1>Story</h1>${'<p>This sentence is long enough to look like a real paragraph of an article, which is what the reader needs.</p>'.repeat(20)}<script>window.x=1</script></main>`,
      '/ask': '<title>Unload</title><p>hi</p>',
    });
    const tab = await t.open(`${s.url}/`);
    t.eq(tab.title, 'Home page', 'title');
    await t.until(() => tab.favicon.startsWith('data:image/png'), 'favicon');
    t.ok(t.browser.history.search('Home page').length === 1, 'history entry');
  },
  async 'back, forward and reload'(t) {
    const tab = t.win.activeTab;
    await t.js(tab.wc, 'document.querySelector("#next").click()');
    await t.until(() => tab.title === 'Second' && !tab.loading, 'second page');
    tab.go(-1);
    await t.until(() => tab.title === 'Home page', 'going back');
    tab.go(1);
    await t.until(() => tab.title === 'Second', 'going forward');
    const before = s.hits.filter((h) => h === '/two').length;
    tab.reload();
    await t.until(() => s.hits.filter((h) => h === '/two').length > before, 'reload');
  },
  async 'links that open a new tab keep their opener'(t) {
    const count = t.win.tabs.length;
    await t.js(t.win.activeTab.wc, 'document.querySelector("#pop").click()');
    const tab = await t.until(() => t.win.tabs.length === count + 1 && t.win.tabs.find((x) => x.title === 'has opener'), 'popup tab');
    t.ok(t.win.activeTab === tab, 'popup is active');
  },
  async 'close and reopen'(t) {
    const tab = t.win.activeTab;
    const { url } = tab;
    const count = t.win.tabs.length;
    t.win.closeTab(tab);
    await t.until(() => t.win.tabs.length === count - 1, 'tab to close');
    t.win.reopen();
    await t.until(() => t.win.activeTab.url === url, 'tab to come back');
    t.win.closeTab(t.win.activeTab);
    await t.until(() => t.win.tabs.length === count - 1, 'tab to close again');
  },
  async 'failed page shows an explanation and can be left'(t) {
    const tab = await t.open(`${s.url}/`);
    tab.load('http://127.0.0.1:1/');
    await t.until(() => tab.error, 'the error');
    const text = await t.until(async () => { const b = await t.js(tab.wc, 'document.body.innerText'); return b.includes('Ctrl+R') && b; }, 'error text');
    t.ok(text.includes('http://127.0.0.1:1/'), 'shows the address');
    t.eq(tab.url, 'http://127.0.0.1:1/', 'address bar');
    tab.go(-1);
    await t.until(() => tab.title === 'Home page' && !tab.error, 'going back from the error');
  },
  async 'find in page'(t) {
    t.win.run('page.find');
    t.win.find('needle');
    await t.until(() => t.win.activeTab.find?.count === 2, 'two matches');
    t.win.stopFind();
    t.eq(t.win.activeTab.find, null, 'find state');
  },
  async 'pin, move and mute'(t) {
    const tab = t.win.activeTab;
    t.win.setPinned(tab, true);
    t.eq(t.win.tabs.indexOf(tab), 0, 'pinned tab goes first');
    t.win.moveTab(t.win.tabs[1], 0);
    t.eq(t.win.tabs.indexOf(tab), 0, 'nothing goes before a pin');
    t.win.setPinned(tab, false);
    tab.setMuted(true);
    t.ok(tab.wc.isAudioMuted(), 'muted');
    tab.setMuted(false);
  },
  async 'split view shows both pages'(t) {
    const a = t.win.activeTab;
    const b = await t.open(`${s.url}/two`, { background: true });
    t.win.splitWith(b);
    await t.until(() => t.win.layout?.second && b.view.getBounds().width > 100, 'split layout');
    const [ra, rb] = [a.view.getBounds(), b.view.getBounds()];
    t.ok(a.view.getVisible() && b.view.getVisible(), 'both visible');
    t.ok(ra.x + ra.width <= rb.x, 'side by side');
    t.win.closeSplit();
    await t.until(() => !a.view.getVisible(), 'one page again');
  },
  async 'workspaces keep tabs apart'(t) {
    const before = t.win.visibleTabs().length;
    t.win.newWorkspace('Work');
    await t.until(() => t.win.visibleTabs().length === 1, 'a fresh workspace');
    const { workspace } = t.win;
    t.win.switchWorkspace('main');
    t.eq(t.win.visibleTabs().length, before, 'main tabs untouched');
    t.win.removeWorkspace(workspace);
    t.eq(t.win.visibleTabs().length, before + 1, 'tabs of a removed workspace move over');
  },
  async 'sleep and wake keep history'(t) {
    const tab = await t.open(`${s.url}/`);
    await t.js(tab.wc, 'document.querySelector("#next").click()');
    await t.until(() => tab.title === 'Second' && !tab.loading, 'second page');
    t.ok(!tab.sleep(), 'the visible tab cannot sleep');
    t.win.activate(t.win.tabs[0]);
    t.ok(tab.sleep() && !tab.view, 'asleep');
    t.win.activate(tab);
    await t.until(() => tab.wc?.navigationHistory.canGoBack() && !tab.loading, 'history after waking');
    tab.go(-1);
    await t.until(() => tab.title === 'Home page', 'going back after waking');
  },
  async 'downloads'(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-dl-'));
    t.browser.setSetting('downloads.folder', dir);
    for (let i = 0; i < 2; i++) { t.win.session.downloadURL(`${s.url}/file.bin`); await t.until(() => t.browser.downloads.store.data.filter((d) => d.state === 'completed').length === i + 1, 'download'); }
    t.eq(fs.readdirSync(dir).sort(), ['file (1).bin', 'file.bin'], 'files get unique names');
    t.eq(fs.statSync(path.join(dir, 'file.bin')).size, 5000, 'size');
    fs.rmSync(dir, { recursive: true, force: true });
  },
  async 'reader mode'(t) {
    const tab = await t.open(`${s.url}/article`);
    await t.win.run('page.reader');
    t.ok(tab.reader, 'reader is on');
    const got = await t.js(tab.wc, '({ p: document.querySelectorAll("article p").length, nav: document.body.innerText.includes("menu link"), h1: document.querySelectorAll("h1").length })');
    t.eq(got, { p: 21, nav: false, h1: 1 }, 'article content');
    await t.win.run('page.reader');
    await t.until(() => !tab.reader && !tab.loading, 'reader off');
  },
  async 'zoom and dark mode'(t) {
    const tab = t.win.activeTab;
    tab.zoom(1);
    t.eq(Math.round(tab.wc.getZoomFactor() * 100), 110, 'zoom');
    tab.zoom(0);
    const filter = () => t.js(tab.wc, 'getComputedStyle(document.documentElement).filter');
    await t.win.run('page.dark');
    await t.until(async () => (await filter()).includes('invert'), 'dark filter');
    await t.win.run('page.dark');
    await t.until(async () => (await filter()) === 'none', 'filter removed');
  },
  async 'private windows leave nothing behind'(t) {
    const count = t.browser.history.store.data.length;
    const w = t.browser.createWindow({ isPrivate: true, urls: [`${s.url}/two?secret`] });
    await t.until(() => w.activeTab?.title === 'Second', 'private page');
    await t.js(w.activeTab.wc, 'document.cookie = "a=1; max-age=9999"');
    t.eq((await session.defaultSession.cookies.get({ url: s.url })).length, 0, 'cookies in the normal profile');
    t.eq(t.browser.history.store.data.length, count, 'history');
    t.ok(!JSON.stringify(t.browser.windows.filter((x) => !x.isPrivate).map((x) => x.sessionState())).includes('secret'), 'session');
    t.browser.saveSessionNow();
    t.ok(!JSON.stringify(t.browser.sessionStore.data).includes('secret'), 'saved session');
    w.win.close();
    await t.until(() => t.browser.windows.length === 1, 'private window to close');
  },
  async 'bookmarks survive export and import'(t) {
    const { bookmarks } = t.browser;
    const folder = bookmarks.add({ title: 'A & "B"', folder: true });
    bookmarks.add({ title: 'One <1>', url: 'https://one.example/?a=1&b=2' }, folder.id);
    bookmarks.add({ title: 'Two', url: 'https://two.example/' });
    const html = bookmarks.exportHtml();
    t.eq(bookmarks.importHtml(html), 2, 'imported count');
    const copy = bookmarks.root.children.at(-1);
    t.eq([copy.children[0].title, copy.children[0].children[0].title, copy.children[0].children[0].url, copy.children[1].title], ['A & "B"', 'One <1>', 'https://one.example/?a=1&b=2', 'Two'], 'round trip');
    bookmarks.move(folder.id, folder.id, 0);
    t.ok(bookmarks.locate(folder.id), 'a folder cannot be moved into itself');
  },
});
