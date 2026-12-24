'use strict';
const fs = require('fs');
const path = require('path');
const suite = require('./lib');

let s;
let tab;

module.exports = suite({
  async 'web pages get no browser API'(t) {
    s = await t.site({
      '/': '<title>Web</title><a id="set" href="quantum://settings/">x</a><a id="file" href="file:///C:/Windows/win.ini">f</a>',
      '/frame': '<title>Frame</title><iframe src="quantum://settings/"></iframe>',
      '/redirect': (_q, r) => { r.writeHead(302, { Location: 'quantum://settings/' }); r.end(); },
      '/auth': (q, r) => { if (q.headers.authorization === `Basic ${Buffer.from('u:p').toString('base64')}`) { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end('<title>Inside</title>'); } r.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Test"' }); return r.end('<title>Outside</title>'); },
    });
    tab = await t.open(`${s.url}/`);
    t.eq(await t.js(tab.wc, '[typeof window.quantum, typeof require, typeof process, typeof module]'), ['undefined', 'undefined', 'undefined', 'undefined'], 'globals');
  },
  async 'web pages cannot open browser pages or files'(t) {
    for (const code of ['document.querySelector("#set").click()', 'location.href = "quantum://settings/"', 'document.querySelector("#file").click()', 'location.href = "file:///C:/Windows/win.ini"', 'window.open("quantum://settings/"); 1', 'window.open("file:///C:/Windows/win.ini"); 1']) {
      const count = t.win.tabs.length;
      await t.js(tab.wc, code).catch(() => {});
      await t.sleep(250);
      t.ok(tab.wc.getURL().startsWith(s.url), `${code} moved the tab to ${tab.wc.getURL()}`);
      t.eq(t.win.tabs.length, count, `tabs after ${code}`);
    }
  },
  async 'redirects and frames cannot reach browser pages'(t) {
    const r = t.win.createTab(`${s.url}/redirect`);
    await t.sleep(700);
    t.ok(!/^quantum:/.test(r.wc.getURL()), `redirect reached ${r.wc.getURL()}`);
    const f = await t.open(`${s.url}/frame`);
    await t.sleep(300);
    const frames = f.wc.mainFrame.frames.map((x) => x.url);
    t.ok(!frames.some((u) => u.startsWith('quantum://settings')), `frame loaded ${frames}`);
  },
  async 'the API refuses callers it does not trust'(t) {
    // Same preload, but on a web page: call the channel directly, as a hacked page process would.
    const { ipcMain } = require('electron');
    const handler = ipcMain._invokeHandlers?.get('api');
    if (handler) {
      const fake = { sender: tab.wc, senderFrame: tab.wc.mainFrame };
      const got = await handler(fake, 'init', []);
      t.eq(got?.error, 'Not allowed', 'answer to a web page');
    }
    const page = await t.open('quantum://settings/');
    const tryCall = (m) => t.js(page.wc, `quantum.call(${JSON.stringify(m)}).then(() => 'worked', (e) => e.message)`);
    t.ok((await tryCall('windowControl')).includes('Unknown call'), 'window-only calls');
    t.ok((await tryCall('constructor')).includes('Unknown call'), 'inherited names');
    t.ok((await t.js(page.wc, "quantum.call('set', '__proto__.x', 1).then(() => 'worked', (e) => e.message)")).includes('Unknown setting'), 'prototype keys');
    t.eq(await t.js(page.wc, 'fetch("https://example.com").then(() => "worked", () => "blocked")'), 'blocked', 'browser pages cannot reach the network');
  },
  async 'sites must ask before using the camera, location or notifications'(t) {
    t.win.activate(tab);
    const denied = t.js(tab.wc, 'Notification.requestPermission()');
    const bar = await t.until(() => t.ui('document.querySelector(".permission")?.innerText'), 'the question');
    t.ok(bar.includes('127.0.0.1') && bar.includes('show notifications'), bar);
    await t.ui('document.querySelector(".permission .btn").click()');
    t.eq(await denied, 'denied', 'answer');
    t.eq(t.browser.permissions.get(s.url, 'notifications'), 'block', 'remembered');
    const midi = t.js(tab.wc, 'navigator.requestMIDIAccess().then(() => "ok", (e) => e.name)');
    await t.until(() => t.ui('document.querySelector(".permission")?.innerText.includes("MIDI")'), 'second question');
    t.win.activate(t.win.tabs[0]);
    await t.until(() => t.ui('!document.querySelector(".permission")'), 'question hidden on other tabs');
    t.win.activate(tab);
    await t.until(() => t.ui('!!document.querySelector(".permission")'), 'question back');
    await t.ui('document.querySelector(".permission [aria-label=Dismiss]").click()');
    t.ok((await midi) !== 'ok', 'dismissing denies');
    t.eq(t.browser.permissions.get(s.url, 'midi') || t.browser.permissions.get(s.url, 'midiSysex'), undefined, 'dismissing is not remembered');
  },
  async 'password prompts from sites'(t) {
    const auth = t.win.createTab(`${s.url}/auth`);
    await t.until(() => t.ui('!!document.querySelector(".dialog input[type=password]")'), 'sign-in box');
    await t.ui('(() => { const [u, p] = document.querySelectorAll(".dialog input"); u.value = "u"; p.value = "p"; document.querySelector(".dialog").requestSubmit(); })()');
    await t.until(() => auth.title === 'Inside', 'signed in');
  },
  async 'plugins are held to their permissions'(t) {
    const { plugins } = t.browser;
    const id = plugins.scaffold('Sneaky');
    const dir = path.join(plugins.userDir, id);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id, name: 'Sneaky', permissions: ['pages', 'tabs'], hosts: ['https://allowed.example/*'] }));
    fs.writeFileSync(path.join(dir, 'main.js'), `
      const t = (p) => p.then(() => 'worked', (e) => e.message);
      const out = {
        node: typeof require + typeof process,
        bookmarks: await t(quantum.bookmarks.list()), history: await t(quantum.history.search('')), theme: await t(quantum.theme.set('nord')),
        page: await t(quantum.pages.run('1')), internal: await t(quantum.tabs.create({ url: 'quantum://settings/' })), script: await t(quantum.tabs.create({ url: 'javascript:1' })),
        net: await t(fetch('${s.url}/')), other: await t(fetch('quantum-plugin://page-notes/main.js')), escape: await fetch('/..%2fpage-notes%2fmanifest.json').then((r) => r.status),
      };
      await quantum.storage.set('out', out);`);
    plugins.scan();
    plugins.start(id);
    t.ok(!plugins.running.has(id), 'does not start before approval');
    plugins.setEnabled(id, true);
    const out = await t.until(() => plugins.storageFor(id).data.out, 'plugin results');
    t.eq(out.node, 'undefinedundefined', 'node');
    for (const k of ['bookmarks', 'history', 'theme']) t.ok(out[k].includes('permission'), `${k}: ${out[k]}`);
    t.ok(out.page.includes('no access'), out.page);
    t.ok(out.internal.includes('only open web pages') && out.script.includes('only open web pages'), 'urls');
    t.ok(out.net !== 'worked' && out.other !== 'worked', `network: ${out.net}, other plugin: ${out.other}`);
    t.ok(out.escape >= 400, `escape: ${out.escape}`);
    t.ok(s.hits.length > 0, 'site was reachable');
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id, name: 'Sneaky', permissions: ['pages', 'tabs', 'history'] }));
    plugins.reload(id);
    t.ok(!plugins.running.has(id), 'new permissions need a new approval');
    plugins.remove(id);
    t.ok(!fs.existsSync(dir), 'removed');
  },
  async 'the browser identifies as plain Chromium'(t) {
    const ua = await t.js(tab.wc, 'navigator.userAgent');
    t.ok(/Chrome\/\d+/.test(ua) && !/Electron|quantumweb/i.test(ua), ua);
  },
});
