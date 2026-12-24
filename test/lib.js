'use strict';
const http = require('http');
const { app } = require('electron');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Poll until fn() is truthy; the value is returned so it can be asserted on. */
async function until(fn, what, ms = 6000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (err) { last = err; }
    await sleep(40);
  }
  throw new Error(`Waited too long for: ${what}${last instanceof Error ? ` (${last.message})` : ''}`);
}

/** Two local sites on different ports, so cross-site behaviour can be tested offline. */
async function site(routes) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const route = routes[req.url.split('?')[0]];
    if (!route) { res.writeHead(404, { 'Content-Type': 'text/html' }); return res.end('<title>Missing</title>'); }
    if (typeof route === 'function') return route(req, res);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(route);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  return { url: `http://127.0.0.1:${server.address().port}`, port: server.address().port, hits, close: () => server.close() };
}

module.exports = function suite(tests, { keepRunning = false } = {}) {
  return async (browser) => {
    let failed = 0;
    // The app only logs stray errors; in a test they must count as failures.
    for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, (err) => { failed++; console.log(`FAIL stray error: ${err?.stack?.split('\n').slice(0, 3).join(' ') || err}`); });
    const win = browser.windows[0];
    const t = {
      browser, win, until, sleep, site,
      eq(actual, expected, what) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what || 'value'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); },
      ok(value, what) { if (!value) throw new Error(what || 'expected a truthy value'); },
      js: (wc, code) => wc.executeJavaScript(code, true),
      ui: (code) => win.ui.webContents.executeJavaScript(code, true),
      async open(url, options) { const tab = win.createTab(url, options); await until(() => tab.wc && !tab.loading && tab.wc.getURL() && !tab.wc.isLoading(), `loading ${url}`); return tab; },
      key(wc, keyCode, modifiers = []) { wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); if (keyCode.length === 1 && !modifiers.length) wc.sendInputEvent({ type: 'char', keyCode }); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); },
    };
    try {
      await until(() => win.ready, 'the window UI to start', 15_000);
      for (const [name, fn] of Object.entries(tests)) {
        const mark = Date.now();
        try { await fn(t); console.log(`ok ${name} (${Date.now() - mark}ms)`); } catch (err) { failed++; console.log(`FAIL ${name}: ${err.message}`); }
      }
    } catch (err) { failed++; console.log(`FAIL setup: ${err.message}`); }
    if (keepRunning && !failed) return app.quit();
    app.exit(failed ? 1 : 0);
  };
};
