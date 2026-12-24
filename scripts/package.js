'use strict';
// Builds a standalone copy of QuantumWeb: the Electron runtime plus our files.
// Result: dist/QuantumWeb/QuantumWeb.exe. The folder can be moved as a whole.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { compile } = require('./csc');

const root = path.join(__dirname, '..');
const runtime = path.join(root, 'node_modules/electron/dist');
const out = path.join(root, 'dist/QuantumWeb');
if (process.platform !== 'win32') throw new Error('This script packages for Windows only.');
if (!fs.existsSync(path.join(runtime, 'electron.exe'))) throw new Error('Electron is missing. Run "npm install" first.');

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(runtime, out, { recursive: true });
const exe = path.join(out, 'QuantumWeb.exe');
fs.renameSync(path.join(out, 'electron.exe'), exe);
fs.rmSync(path.join(out, 'resources/default_app.asar'), { force: true });

const { name, productName, version, description, main, license, repository } = require('../package.json');
const electron = fs.readFileSync(path.join(runtime, 'version'), 'utf8').trim().replace(/^v/, '');
const appDir = path.join(out, 'resources/app');
for (const item of ['src', 'plugins', 'mods', 'build', 'PLUGINS.md', 'README.md']) fs.cpSync(path.join(root, item), path.join(appDir, item), { recursive: true });
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name, productName, version, description, main, license, repository, electron }, null, 2));

// Windows shows these in the taskbar, Task Manager and "Open with".
const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-stamp-'));
try {
  const [face, stamp] = [path.join(tools, 'face.exe'), path.join(tools, 'stamp.exe')];
  compile([], face, { title: productName, version });
  compile([path.join(root, 'installer/Stamp.cs')], stamp, { title: 'Stamp', version, gui: false });
  execFileSync(stamp, [face, exe], { stdio: 'inherit' });
} finally { fs.rmSync(tools, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
compile([path.join(root, 'installer/Setup.cs')], path.join(out, 'Uninstall.exe'), { title: 'Remove QuantumWeb', version });
console.log(`Built ${exe} (version ${version}, Electron ${electron})`);
