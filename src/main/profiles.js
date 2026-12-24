'use strict';
// Each profile is a folder of its own and runs as its own copy of the browser.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { slug, readJson, validId } = require('./util');

class Profiles {
  constructor(app, root) {
    this.app = app;
    this.root = root || path.join(app.electron.getPath('appData'), 'QuantumWeb Profiles');
    this.spawn = spawn;
  }

  nameOf(id) {
    try { return String(readJson(path.join(this.root, id, 'profile.json')).name).slice(0, 40); } catch { return id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()); }
  }

  /** The folder in use, '' for the main profile. */
  get current() { return path.resolve(path.dirname(this.app.dataDir)) === path.resolve(this.root) ? path.basename(this.app.dataDir) : ''; }

  list() {
    let ids = [];
    try { ids = fs.readdirSync(this.root, { withFileTypes: true }).filter((d) => d.isDirectory() && validId(d.name)).map((d) => d.name); } catch { /* none yet */ }
    return [{ id: '', name: 'Main' }, ...ids.map((id) => ({ id, name: this.nameOf(id) }))].map((p) => ({ ...p, current: p.id === this.current }));
  }

  create(name) {
    const clean = String(name || '').trim().slice(0, 40);
    if (!clean) throw new Error('Give the profile a name.');
    const base = slug(clean) || 'profile';
    let id = base;
    for (let n = 2; fs.existsSync(path.join(this.root, id)); n++) id = `${base}-${n}`;
    fs.mkdirSync(path.join(this.root, id), { recursive: true });
    fs.writeFileSync(path.join(this.root, id, 'profile.json'), JSON.stringify({ name: clean }));
    return id;
  }

  /** Start it, or bring up a new window of it when it is already running. */
  open(id) {
    if (!this.list().some((p) => p.id === id)) throw new Error('That profile no longer exists.');
    const args = [...(this.app.electron.isPackaged ? [] : [this.app.rootDir]), ...(id ? [`--profile=${id}`] : [])];
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('QW_')));
    const child = this.spawn(process.execPath, args, { detached: true, stdio: 'ignore', env });
    child.on('error', (err) => this.app.activeWindow()?.toast(`That profile didn't start: ${err.message}`));
    child.unref();
  }
}

module.exports = { Profiles };
