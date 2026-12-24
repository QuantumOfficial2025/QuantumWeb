'use strict';
// Publishes the version in package.json: tests, builds, tags it v<version> and makes the GitHub release.
//   1. raise "version" in package.json and describe it in CHANGELOG.md
//   2. commit
//   3. npm run release
// Installed copies find the release by themselves within a few hours.
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const { version } = require('../package.json');
const tag = `v${version}`;
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit' });
const read = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const node = (file) => run(process.execPath, [path.join(__dirname, file)]);

if (read('git', ['status', '--porcelain'])) throw new Error('Commit your changes first, so the tag matches what is built.');
if (read('git', ['ls-remote', '--tags', 'origin', tag])) throw new Error(`${tag} is already published. Raise "version" in package.json.`);
node('../test/run.js');
node('package.js');
node('installer.js');
const { notes } = require('../dist/release/latest.json');
const files = ['QuantumWeb-Setup-', 'QuantumWeb-App-'].map((n, i) => `dist/release/${n}${version}.${i ? 'qwapp' : 'exe'}`);
run('git', ['push', 'origin', 'HEAD']);
run('git', ['tag', '-a', tag, '-m', `QuantumWeb ${version}`]);
run('git', ['push', 'origin', tag]);
// A draft first: "latest" must never point at a release whose files are still being uploaded.
run('gh', ['release', 'create', tag, ...files, 'dist/release/latest.json', '--draft', '--verify-tag', '--title', `QuantumWeb ${version}`, '--notes',
  `${notes}\n\n**New here?** Download \`QuantumWeb-Setup-${version}.exe\` and open it.\n**Already have QuantumWeb?** You don't need to download anything. It updates by itself.`]);
run('gh', ['release', 'edit', tag, '--draft=false', '--latest']);
console.log(`Released ${tag}`);
