'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const suite = require('./lib');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-up-'));
const engine = process.versions.electron;
const routes = {};
let s;
let u;
let quits = 0;

const pack = (version, files = {}, electron = engine) => zlib.gzipSync(JSON.stringify({ version, electron, files: Object.fromEntries(Object.entries({ 'package.json': JSON.stringify({ version, electron }), 'src/main/main.js': '// new', ...files }).map(([k, v]) => [k, Buffer.from(v).toString('base64')])) }));
const send = (data) => (_q, r) => { r.writeHead(200, { 'Content-Length': data.length }); r.end(data); };
function publish(version, { data = pack(version), electron = engine, setup = Buffer.from('MZ setup'), sha } = {}) {
  const about = (file, d) => ({ file, size: d.length, sha256: sha || crypto.createHash('sha256').update(d).digest('hex') });
  const [a, b] = [`QuantumWeb-App-${version}.qwapp`, `QuantumWeb-Setup-${version}.exe`];
  routes['/latest/download/latest.json'] = send(Buffer.from(JSON.stringify({ version, electron, notes: '**New**\n- Thing', app: about(a, data), setup: about(b, setup) })));
  routes[`/download/v${version}/${a}`] = send(data);
  routes[`/download/v${version}/${b}`] = send(setup);
}
const again = () => { u.state.status = 'idle'; return u.check(); };

module.exports = suite({
  async 'nothing published or nothing newer means up to date'(t) {
    s = await t.site(routes);
    u = t.browser.updater;
    t.ok(!u.enabled, 'a copy started from source does not update itself');
    Object.assign(u, { enabled: true, base: s.url, dir: path.join(dir, 'updates'), version: '1.1.0' });
    t.browser.electron = { ...t.browser.electron, quit: () => { quits++; }, relaunch: (o) => { u.relaunched = o; } };
    t.eq((await u.check()).status, 'latest', 'no release yet');
    publish('1.1.0');
    t.eq((await again()).status, 'latest', 'same version');
    publish('1.0.9');
    t.eq((await again()).status, 'latest', 'an older version is never installed');
  },
  async 'an update downloads by itself and shows a button'(t) {
    publish('1.2.0', { data: pack('1.2.0', { 'src/pages/x/y.html': 'hello' }) });
    t.eq((await again()).status, 'ready', 'status');
    t.eq(fs.readFileSync(path.join(u.dir, '1.2.0/src/pages/x/y.html'), 'utf8'), 'hello', 'content');
    t.eq(fs.readdirSync(u.dir), ['1.2.0'], 'no leftovers');
    await t.until(() => t.ui('!document.querySelector(".update").hidden'), 'the button');
    await t.ui('document.querySelector(".update").click()');
    const text = await t.until(() => t.ui('document.querySelector(".updatepop")?.innerText'), 'the popup');
    t.ok(text.includes('1.2.0 is ready') && text.includes('Thing'), text);
    await t.ui('[...document.querySelectorAll(".updatepop button")].find((b) => b.textContent === "Restart now").click()');
    await t.until(() => quits === 1, 'the restart');
    t.ok(u.relaunched.args.includes('--restore-session'), 'tabs come back');
  },
  async 'a damaged or dishonest package is refused'(t) {
    publish('1.3.0', { sha: '0'.repeat(64) });
    t.ok((await again()).error.includes('damaged'), 'wrong checksum');
    publish('1.3.0', { data: pack('1.3.0', { '../../evil.js': 'x' }) });
    t.ok((await again()).error.includes('bad file name'), 'path outside the folder');
    t.ok(!fs.existsSync(path.join(dir, 'evil.js')) && !fs.existsSync(path.join(u.dir, '1.3.0')), 'nothing written');
    publish('1.3.0', { data: pack('1.4.0') });
    t.ok((await again()).error.includes('another version'), 'mislabeled package');
    routes['/latest/download/latest.json'] = send(Buffer.from(JSON.stringify({ version: '1.3.0', electron: engine, app: { file: '../../x.qwapp', size: 5, sha256: '0'.repeat(64) } })));
    t.ok((await again()).error.includes('no download'), 'bad file name in the list');
  },
  async 'asking first, and turning updates off'(t) {
    t.browser.setSetting('updates.mode', 'ask');
    publish('1.4.0');
    t.eq((await again()).status, 'available', 'waits for the user');
    t.ok(!fs.existsSync(path.join(u.dir, '1.4.0')), 'nothing downloaded');
    await u.install();
    t.ok(fs.existsSync(path.join(u.dir, '1.4.0')) && quits === 2, 'installs when told');
    fs.writeFileSync(path.join(u.dir, '1.4.0/.tries'), '3');
    t.ok((await again()).error.includes('did not start'), 'a version that never started is not offered again');
  },
  async 'a new engine uses the full installer'(t) {
    publish('2.0.0', { electron: '99.0.0' });
    t.eq([(await again()).status, u.state.kind], ['available', 'setup'], 'kind');
    let ran;
    u.spawn = (file, args) => { ran = { file, args }; const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => c.emit('spawn')); return c; };
    await u.install();
    t.eq([path.basename(ran.file), ran.args[0], fs.readFileSync(ran.file, 'utf8'), quits], ['QuantumWeb-Setup-2.0.0.exe', '/update', 'MZ setup', 3], 'started');
    fs.writeFileSync(ran.file, 'swapped');
    let refused = '';
    try { await u.install(); } catch (err) { refused = err.message; }
    t.ok(refused.includes('changed after'), 'a swapped installer is not started');
    fs.rmSync(path.dirname(ran.file), { recursive: true, force: true });
    s.close();
    fs.rmSync(dir, { recursive: true, force: true });
  },
});
