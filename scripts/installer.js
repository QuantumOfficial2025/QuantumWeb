'use strict';
// Turns dist/QuantumWeb into the files of a release, in dist/release:
//   QuantumWeb-Setup-<version>.exe    for new users, and for updates that bring a new engine
//   QuantumWeb-App-<version>.qwapp    only our own files; installed copies fetch it by themselves
//   latest.json                       what installed copies read to find both
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { compile, windows } = require('./csc');

const root = path.join(__dirname, '..');
const app = path.join(root, 'dist/QuantumWeb');
const out = path.join(root, 'dist/release');
const { version, electron } = JSON.parse(fs.readFileSync(path.join(app, 'resources/app/package.json'), 'utf8'));
const size = (file) => `${(fs.statSync(file).size / 1048576).toFixed(1)} MB`;

/** The part of CHANGELOG.md about this version. */
function notesFor(v) {
  const text = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replace(/\r/g, '');
  const part = text.split(/^## /m).find((p) => p.startsWith(`${v}\n`));
  if (!part) throw new Error(`CHANGELOG.md has no "## ${v}" part.`);
  return part.slice(v.length).trim();
}

const notes = notesFor(version);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const files = {};
const appDir = path.join(app, 'resources/app');
for (const e of fs.readdirSync(appDir, { recursive: true, withFileTypes: true })) {
  if (!e.isFile()) continue;
  const file = path.join(e.parentPath, e.name);
  files[path.relative(appDir, file).replace(/\\/g, '/')] = fs.readFileSync(file).toString('base64');
}
const pack = path.join(out, `QuantumWeb-App-${version}.qwapp`);
fs.writeFileSync(pack, zlib.gzipSync(JSON.stringify({ version, electron, files }), { level: 9 }));

const zip = path.join(root, 'dist/app.zip');
fs.rmSync(zip, { force: true });
execFileSync(path.join(windows, 'System32/tar.exe'), ['-a', '-c', '-f', zip, '-C', app, '.'], { stdio: 'inherit' });
const setup = path.join(out, `QuantumWeb-Setup-${version}.exe`);
compile([path.join(root, 'installer/Setup.cs')], setup, { title: 'QuantumWeb Setup', version, resources: [[zip, 'app.zip'], [path.join(root, 'build/icon.png'), 'logo.png']] });
fs.rmSync(zip, { force: true });

const about = (file) => ({ file: path.basename(file), size: fs.statSync(file).size, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify({ version, electron, notes, app: about(pack), setup: about(setup) }, null, 2));
console.log(`Built ${path.basename(setup)} (${size(setup)}) and ${path.basename(pack)} (${size(pack)})`);
