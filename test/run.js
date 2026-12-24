'use strict';
// Runs every suite at the same time. Each one is its own QuantumWeb process with a
// throwaway profile, so suites cannot affect each other or your real profile.
//   node test/run.js            all suites
//   node test/run.js browsing   just the named ones
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const LIMIT = 40_000;

/** The app starts several processes; on Windows kill() would only stop the first. */
function stop(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']); else child.kill();
}

function run(command, args, env, name) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: root, env: { ...process.env, ...env } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { out += `\nTimed out after ${LIMIT / 1000}s`; stop(child); }, LIMIT);
    child.on('close', (code) => { clearTimeout(timer); resolve({ name, code: code ?? 1, out }); });
  });
}

async function app(name, phases = [name]) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `quantumweb-test-${name}-`));
  let result = { name, code: 0, out: '' };
  for (const phase of phases) {
    // The switch lets hidden windows take clicks: Chromium otherwise ignores input until a page has been drawn.
    const r = await run(require('electron'), ['.', '--allow-pre-commit-input'], { QW_PROFILE: profile, QW_TEST: path.join(__dirname, `${name}.js`), QW_PHASE: phase, QW_HIDDEN: '1' }, name);
    result = { name, code: result.code || r.code, out: result.out + r.out };
  }
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return result;
}

const SUITES = {
  unit: () => run(process.execPath, [path.join(__dirname, 'unit.js')], {}, 'unit'),
  browsing: () => app('browsing'),
  security: () => app('security'),
  addons: () => app('addons'),
  ui: () => app('ui'),
  extras: () => app('extras'),
  personal: () => app('personal'),
  updates: () => app('updates'),
  restart: () => app('restart', ['first', 'second']),
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SUITES);
  const started = Date.now();
  const results = await Promise.all(names.map((n) => SUITES[n]()));
  let passed = 0;
  let failed = 0;
  for (const { name, code, out } of results) {
    const lines = out.split(/\r?\n/);
    const ok = lines.filter((l) => l.startsWith('ok ')).length;
    const bad = lines.filter((l) => l.startsWith('FAIL ')).length;
    passed += ok;
    failed += bad || (code ? 1 : 0);
    console.log(`${code || bad ? 'FAILED' : 'passed'}  ${name}: ${ok} ok${bad ? `, ${bad} failed` : ''}`);
    if (code || bad || process.env.VERBOSE) console.log(lines.filter((l) => l && (process.env.VERBOSE || !l.startsWith('ok '))).map((l) => `    ${l}`).join('\n'));
  }
  console.log(`\n${passed} passed, ${failed} failed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(failed ? 1 : 0);
})();
