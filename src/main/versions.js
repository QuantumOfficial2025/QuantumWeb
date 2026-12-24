'use strict';
// Which copy of the program to start. Setup installs one; each update after that is unpacked
// next to it in a folder of its own, so a running browser never has its files changed.
const fs = require('fs');
const path = require('path');

const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const TRIES = 3; // starts without ever showing a window before a version is given up

/** Above zero when a is newer than b. */
function compare(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const infoOf = (folder) => { try { return JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')); } catch { return null; } };
const triesOf = (folder) => { try { return Number(fs.readFileSync(path.join(folder, '.tries'), 'utf8')) || 0; } catch { return 0; } };
const setTries = (folder, n) => { try { if (n) fs.writeFileSync(path.join(folder, '.tries'), String(n)); else fs.rmSync(path.join(folder, '.tries'), { force: true }); } catch { /* read-only copy */ } };

/** Unpacked updates, newest first. */
function unpacked(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { /* none yet */ }
  return names.filter((n) => VERSION.test(n)).sort((a, b) => compare(b, a));
}

/** The folder to start: the newest update that fits this engine and works, else the installed copy. */
function choose(own, dir, electron) {
  const base = infoOf(own)?.version || '0.0.0';
  for (const version of unpacked(dir)) {
    const folder = path.join(dir, version);
    const info = infoOf(folder);
    if (compare(version, base) > 0 && info?.version === version && info.electron === electron && triesOf(folder) < TRIES) return folder;
  }
  return own;
}

module.exports = { VERSION, TRIES, compare, infoOf, triesOf, setTries, unpacked, choose };
