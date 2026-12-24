'use strict';
const suite = require('./lib');

// Quits properly after the first run, then starts again with the same profile.
const first = {
  async 'set up tabs, workspaces and settings'(t) {
    t.win.createTab('quantum://history/');
    t.win.createTab('quantum://about/', { pinned: true });
    await t.until(() => t.win.activeTab.title.startsWith('About'), 'about page');
    t.win.newWorkspace('Second');
    t.win.updateWorkspace(t.win.workspace, { icon: '★' });
    const main = t.win.tabs.find((x) => x.url.includes('history'));
    t.win.updateGroup(t.win.groupTabs([main]).id, { name: 'Kept group' });
    t.browser.setSetting('appearance.theme', 'forest');
    t.browser.setSetting('shortcuts', { 'tab.new': ['Ctrl+Y'] });
    t.browser.bookmarks.add({ title: 'Kept', url: 'https://kept.example/' });
    t.eq(t.win.tabs.length, 4, 'tabs');
  },
};

const second = {
  async 'everything is back after a restart'(t) {
    t.eq(t.win.tabs.length, 4, 'tabs');
    t.eq(t.win.tabs.map((x) => x.pinned), [true, false, false, false], 'pins');
    t.eq(t.win.groups.map((g) => [g.name, t.win.members(g.id).length]), [['Kept group', 1]], 'tab group');
    t.eq(t.win.workspaces.map((w) => [w.name, w.icon]), [['Main', '●'], ['Second', '★']], 'workspaces');
    t.eq(t.win.workspace, t.win.workspaces[1].id, 'current workspace');
    t.eq(t.win.tabs.filter((x) => x.view).length, 1, 'only the active tab is loaded');
    t.eq([t.browser.theme().id, t.browser.settings.shortcuts['tab.new'], t.browser.bookmarks.flat()[0].title], ['forest', ['Ctrl+Y'], 'Kept'], 'settings and bookmarks');
    const asleep = t.win.tabs.find((x) => x.url.includes('history'));
    t.win.activate(asleep);
    await t.until(() => t.js(asleep.wc, 'document.querySelector("h1")?.textContent === "History"'), 'a restored tab to load');
  },
};

module.exports = process.env.QW_PHASE === 'second' ? suite(second) : suite(first, { keepRunning: true });
