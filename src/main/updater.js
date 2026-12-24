'use strict';
// Finds new versions on the project's GitHub releases page and installs them.
// Most updates are a small package with QuantumWeb's own files. Only when the Chromium
// engine changes is the full installer fetched, which then runs without questions.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { net } = require('electron');
const { VERSION, TRIES, compare, infoOf, triesOf, setTries, unpacked } = require('./versions');

const FILE = /^QuantumWeb-[\w.-]{1,60}\.(exe|qwapp)$/;
const EVERY = 4 * 3600_000;
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

class Updater {
  constructor(app) {
    this.app = app;
    const info = infoOf(app.rootDir) || {};
    this.version = info.version;
    this.repo = info.repository || '';
    this.base = `https://github.com/${this.repo}/releases`;
    this.dir = path.join(process.resourcesPath, 'updates');
    this.enabled = app.electron.isPackaged && /^[\w-]+\/[\w.-]+$/.test(this.repo) && !process.env.QW_TEST;
    this.spawn = spawn;
    this.state = { status: 'idle', version: '', notes: '', progress: 0, kind: '', error: '' };
  }

  get mode() { return this.app.settings.updates.mode; }

  start() {
    setTries(this.app.rootDir, 0); // this version runs
    if (!this.enabled) return;
    this.tidy();
    this.sayUpdated();
    const look = () => { if (this.mode !== 'off') this.check().catch(() => {}); };
    setTimeout(look, 8000);
    setInterval(look, EVERY);
  }

  set(patch) {
    Object.assign(this.state, patch);
    this.app.broadcast('updates');
  }

  /** What the window shows; empty while there is nothing to do. */
  badge() {
    const { status, version, progress, kind } = this.state;
    return ['available', 'downloading', 'ready'].includes(status) ? { status, version, progress, kind } : null;
  }

  describe() { return { ...this.state, current: this.version, enabled: this.enabled, page: this.repo ? this.base : '', checked: this.checked || 0 }; }

  /** Look for a newer version. In automatic mode it is fetched right away. */
  async check() {
    if (!this.enabled) throw new Error('This copy was not installed with the QuantumWeb installer, so it can\'t update itself.');
    if (['checking', 'downloading', 'ready'].includes(this.state.status)) return this.describe();
    this.set({ status: 'checking', error: '' });
    try {
      const found = await this.latest();
      this.checked = Date.now();
      if (!found || compare(found.version, this.version) <= 0) { this.set({ status: 'latest', version: '' }); return this.describe(); }
      this.found = found;
      const kind = found.app && found.electron === process.versions.electron ? 'app' : 'setup';
      if (!found[kind]) throw new Error('The new version has no download for this computer.');
      this.set({ status: 'available', version: found.version, notes: found.notes, kind, progress: 0 });
      const folder = path.join(this.dir, found.version);
      if (kind === 'app' && fs.existsSync(folder)) {
        if (triesOf(folder) >= TRIES) this.set({ status: 'error', error: `Version ${found.version} did not start on this computer, so you are still on ${this.version}. The next version will be tried again.` });
        else this.set({ status: 'ready' });
      } else if (this.mode === 'auto') await this.download();
    } catch (err) { this.set({ status: 'error', error: err.message }); }
    return this.describe();
  }

  async get(url) {
    const res = await net.fetch(url, { credentials: 'omit', cache: 'no-store' });
    if (!res.ok && res.status !== 404) throw new Error(`The update server answered with error ${res.status}.`);
    return res;
  }

  /** The newest release, checked field by field. Null when nothing has been published. */
  async latest() {
    const res = await this.get(`${this.base}/latest/download/latest.json`);
    if (res.status === 404) return null;
    const m = await res.json();
    const file = (f) => (f && FILE.test(f.file) && /^[0-9a-f]{64}$/.test(f.sha256) && f.size > 0 && f.size < 1e9 ? { file: f.file, sha256: f.sha256, size: f.size } : null);
    if (!VERSION.test(m?.version)) throw new Error('The update information could not be read.');
    return { version: m.version, electron: String(m.electron || ''), notes: String(m.notes || '').slice(0, 20_000), app: file(m.app), setup: file(m.setup) };
  }

  async download() {
    const { found, state: { kind } } = this;
    if (!found || this.state.status !== 'available') return;
    this.set({ status: 'downloading', progress: 0 });
    try {
      const want = found[kind];
      const res = await this.get(`${this.base}/download/v${found.version}/${want.file}`);
      if (!res.ok) throw new Error('The update file is missing.');
      const parts = [];
      let got = 0;
      let shown = 0;
      for await (const chunk of res.body) {
        parts.push(chunk);
        got += chunk.length;
        if (got > want.size) break;
        if (Date.now() - shown > 300) { shown = Date.now(); this.set({ progress: got / want.size }); }
      }
      const data = Buffer.concat(parts);
      if (data.length !== want.size || sha256(data) !== want.sha256) throw new Error('The update arrived damaged and was thrown away.');
      if (kind === 'app') this.unpack(data, found.version);
      else {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'QuantumWeb-update-'));
        this.setupFile = path.join(folder, want.file);
        fs.writeFileSync(this.setupFile, data);
      }
      this.set({ status: 'ready', progress: 1 });
    } catch (err) { this.set({ status: 'error', error: err.message }); }
  }

  /** Written to a temporary folder first, so a half-written update can never be started. */
  unpack(data, version) {
    const pack = JSON.parse(zlib.gunzipSync(data, { maxOutputLength: 300e6 }));
    if (pack.version !== version || pack.electron !== process.versions.electron) throw new Error('The update package is for another version.');
    const target = path.join(this.dir, version);
    const part = `${target}.part-${process.pid}`;
    fs.rmSync(part, { recursive: true, force: true });
    try {
      for (const [name, content] of Object.entries(pack.files)) {
        const file = path.resolve(part, name);
        if (!file.startsWith(part + path.sep) || /[:\\\0]/.test(name)) throw new Error('The update package has a bad file name.');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, Buffer.from(content, 'base64'));
      }
      if (infoOf(part)?.version !== version) throw new Error('The update package is incomplete.');
      if (!fs.existsSync(target)) fs.renameSync(part, target); // another profile may have been faster
    } catch (err) {
      if (['EPERM', 'EACCES'].includes(err.code)) throw new Error('QuantumWeb can\'t write to its own folder. Download the new installer instead.');
      throw err;
    } finally { fs.rmSync(part, { recursive: true, force: true }); }
  }

  /** Restart into the new version, with all tabs. */
  async install() {
    if (this.state.status === 'available') await this.download();
    if (this.state.status !== 'ready') throw new Error(this.state.error || 'There is no update to install.');
    const profile = process.argv.filter((a) => a.startsWith('--profile='));
    if (this.state.kind === 'app') this.app.electron.relaunch({ args: [...profile, '--restore-session'] });
    else {
      // The file sat in a temporary folder, so make sure it is still the one that was checked.
      if (sha256(fs.readFileSync(this.setupFile)) !== this.found.setup.sha256) { this.set({ status: 'error', error: 'The installer changed after it was downloaded, so it was not started.' }); throw new Error(this.state.error); }
      const child = this.spawn(this.setupFile, ['/update', `/dir=${path.dirname(process.execPath)}`, ...profile.map((p) => `/profile=${p.slice(10)}`)], { detached: true, stdio: 'ignore' });
      await new Promise((ok, no) => { child.once('spawn', ok); child.once('error', no); });
      child.unref();
    }
    this.app.electron.quit();
  }

  /** Keep the two newest updates: one may still be in use by another profile. */
  tidy() {
    try {
      const keep = new Set(unpacked(this.dir).slice(0, 2));
      keep.add(this.version);
      for (const name of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) {
        const folder = path.join(this.dir, name);
        const old = /\.part-\d+$/.test(name) ? Date.now() - fs.statSync(folder).mtimeMs > 864e5 : VERSION.test(name) && !keep.has(name);
        if (old) fs.rmSync(folder, { recursive: true, force: true });
      }
    } catch (err) { console.error('Old updates were not removed:', err.message); }
  }

  /** After an update: tell the user, and correct the version in Windows' list of apps. */
  sayUpdated() {
    const store = this.app.store('version.json', {});
    const before = store.data.version;
    if (before === this.version) return;
    store.data = { version: this.version };
    store.save();
    if (!before || compare(this.version, before) < 0) return;
    this.app.activeWindow()?.toast(`QuantumWeb was updated to ${this.version}`);
    if (fs.existsSync(path.join(path.dirname(process.execPath), 'files.txt'))) {
      execFile('reg', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\QuantumWeb', '/v', 'DisplayVersion', '/d', this.version, '/f'], () => {});
    }
  }
}

module.exports = { Updater };
