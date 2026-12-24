'use strict';
const assert = require('assert');
const path = require('path');
const { resolveInput, matchPattern, merge, safeJoin, slug } = require('../src/main/util');
const { parseFilters, siteOf } = require('../src/main/blocker');
const { calculate } = require('../src/main/omnibox');
const { accelOf, normalize, commands } = require('../src/main/commands');
const { parseUserscript, parseUserstyle } = require('../src/main/mods');
const { compare, choose, setTries } = require('../src/main/versions');
const { cleanButtons } = require('../src/main/buttons');
const os = require('os');
const { SETTINGS, THEMES, LOOKS, TOOLBAR_ITEMS } = require('../src/main/defaults');
const { parseCsv } = require('../src/main/passwords');
const { convert } = require('../src/main/library');
const fs = require('fs');

const tests = {
  'address bar input'() {
    const cases = {
      'example.com': 'https://example.com', 'example.com:8080/a?b=1': 'https://example.com:8080/a?b=1', 'https://a.b/c': 'https://a.b/c',
      localhost: 'http://localhost/', 'localhost:3000/x': 'http://localhost:3000/x', '127.0.0.1:5000': 'http://127.0.0.1:5000/', 'myhost:8080': 'http://myhost:8080/', 'quantum://settings/': 'quantum://settings/',
    };
    for (const [input, want] of Object.entries(cases)) assert.equal(resolveInput(input, SETTINGS.search), want, input);
    for (const input of ['hello world', 'node.js', 'what is 1.5', '10', 'me@example.com', 'javascript:alert(1)', 'data:text/html,hi', 'C++']) {
      assert.ok(resolveInput(input, SETTINGS.search).startsWith('https://www.google.com/search?q='), input);
    }
    assert.equal(resolveInput('w orbit speed', SETTINGS.search), 'https://en.wikipedia.org/w/index.php?search=orbit%20speed');
    assert.equal(resolveInput('   ', SETTINGS.search), null);
  },
  'match patterns'() {
    assert.ok(matchPattern('*://*.example.com/*', 'https://a.example.com/x'));
    assert.ok(matchPattern('*://*.example.com/*', 'https://example.com/'));
    assert.ok(!matchPattern('*://*.example.com/*', 'https://badexample.com/'));
    assert.ok(!matchPattern('https://example.com/*', 'http://example.com/'));
    assert.ok(matchPattern('https://example.com/a*c', 'https://example.com/abbc'));
    assert.ok(!matchPattern('https://example.com/a.c', 'https://example.com/abc'));
    assert.ok(matchPattern('http://127.0.0.1:8080/*', 'http://127.0.0.1:8080/x'));
    assert.ok(!matchPattern('<all_urls>', 'quantum://settings/'));
  },
  'settings merge ignores prototype keys'() {
    const out = merge({ a: { b: 1, c: [1] } }, JSON.parse('{"a":{"c":[2]},"__proto__":{"bad":1}}'));
    assert.deepEqual(out, { a: { b: 1, c: [2] } });
    assert.equal({}.bad, undefined);
  },
  'files cannot escape their folder'() {
    const root = path.resolve('x/root');
    assert.equal(safeJoin(root, '/a/b.js'), path.join(root, 'a', 'b.js'));
    for (const bad of ['/../secret', '/..%2f..%2fsecret', '/a/../../secret', '/%00', '/..\\..\\secret', '/%E0%A4%A']) assert.equal(safeJoin(root, bad), null, bad);
  },
  'filter lists'() {
    const r = { block: new Map(), allow: new Map(), cosmetic: new Map(), generic: [] };
    parseFilters('! note\n||ads.com^\n||third.com^$third-party\n||img.com^$image\n@@||good.ads.com^\n0.0.0.0 hosts.com\nplain.net\nsite.com##.ad\n##.everywhere\nx.com##+js(foo)', r);
    assert.deepEqual([...r.block], [['ads.com', 'all'], ['third.com', 'third'], ['hosts.com', 'third'], ['plain.net', 'third']]);
    assert.ok(r.allow.has('good.ads.com'));
    assert.deepEqual(r.cosmetic.get('site.com'), ['.ad']);
    assert.deepEqual(r.generic, ['.everywhere']);
    assert.ok(!r.cosmetic.has('x.com'));
    assert.equal(siteOf('a.b.co.uk'), 'b.co.uk');
    assert.equal(siteOf('cdn.news.com'), 'news.com');
  },
  calculator() {
    for (const [q, want] of [['2+2', 4], ['12*(3+4)', 84], ['0.1+0.2', 0.3], ['2^3^2', 512], ['-3*2', -6], ['10/4', 2.5], ['10%4', 2], ['-2^2', -4]]) assert.equal(calculate(q), want, q);
    for (const q of ['1/0', '2+', 'alert(1)', '2026', '(1+2', '1..2+1']) assert.equal(calculate(q), null, q);
  },
  shortcuts() {
    assert.equal(accelOf({ key: 't', code: 'KeyT', control: true }), 'Ctrl+T');
    assert.equal(accelOf({ key: 'T', code: 'KeyT', control: true, shift: true }), 'Ctrl+Shift+T');
    assert.equal(accelOf({ key: '!', code: 'Digit1', control: true, shift: true }), 'Ctrl+Shift+1');
    assert.equal(accelOf({ key: 'Control', code: 'ControlLeft', control: true }), '');
    assert.equal(normalize('shift+ctrl+t'), 'Ctrl+Shift+T');
    assert.equal(normalize('Ctrl++'), 'Ctrl++');
    const seen = new Map();
    for (const c of commands) for (const k of c.keys) { assert.ok(!seen.has(k), `${k} is used by ${seen.get(k)} and ${c.id}`); assert.equal(normalize(k), k); seen.set(k, c.id); }
  },
  userscripts() {
    const m = parseUserscript('// ==UserScript==\n// @name Hi\n// @match https://a.com/*\n// @run-at document-start\n// @grant GM_addStyle\n// ==/UserScript==\nx()', 'f');
    assert.deepEqual([m.name, m.matches, m.runAt, m.world], ['Hi', ['https://a.com/*'], 'start', 'isolated']);
    assert.throws(() => parseUserscript('alert(1)', 'f'), /@match/);
  },
  userstyles() {
    const css = `/* ==UserStyle==\n@name Tidy\n@version 2.0.0\n@var color tint "Tint" #abc\n@var range size 'Text size' [16, 10, 30, 1, 'px']\n@var select face "Font" ["serif:With feet", "sans*"]\n==/UserStyle== */\n@-moz-document domain("a.com"), url-prefix("https://b.org/x") {\n  p::before { content: "}"; } /* } */\n  @media print { p { color: red } }\n}\n@-moz-document domain("c.net") { b { color: var(--tint) } }`;
    const [one, two] = parseUserstyle(css, 'f');
    assert.deepEqual([one.name, one.version, one.matches], ['Tidy (a.com)', '2.0.0', ['*://a.com/*', '*://*.a.com/*', 'https://b.org/x*']]);
    assert.ok(one.css.includes('content: "}"') && one.css.trim().endsWith('@media print { p { color: red } }'), one.css);
    assert.equal(two.css.trim(), 'b { color: var(--tint) }');
    assert.deepEqual(one.options.map((o) => [o.key, o.type, o.default]), [['tint', 'color', '#aabbcc'], ['size', 'range', 16], ['face', 'select', 'sans']]);
    assert.deepEqual(one.options[2].options, [['serif', 'With feet'], ['sans', 'sans']]);
    assert.throws(() => parseUserstyle('/* ==UserStyle==\n@name X\n@preprocessor less\n==/UserStyle== */ a{}', 'f'), /less/);
    assert.throws(() => parseUserstyle('/* ==UserStyle==\n@name X\n==/UserStyle== */ @-moz-document regexp("x.*") { a{} }', 'f'), /which sites/);
  },
  'buttons keep only known steps'() {
    const [b] = cleanButtons([{ id: '../x', name: 'N', steps: [{ type: 'command', id: 'tab.new' }, { type: 'command', id: 'button:loop' }, { type: 'js', code: '1' }, { type: 'constructor' }, { type: 'wait', seconds: 999 }, { type: 'open', url: 'a.com', where: 'x' }] }]);
    assert.match(b.id, /^[\w-]+$/);
    assert.deepEqual(b.steps, [{ type: 'command', id: 'tab.new' }, { type: 'wait', seconds: 30 }, { type: 'open', url: 'a.com', where: 'tab' }]);
  },
  'the newest working version starts'() {
    assert.ok(compare('1.10.0', '1.9.9') > 0 && compare('1.2.3', '1.2.3') === 0 && compare('0.9.0', '1.0.0') < 0);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-ver-'));
    const make = (folder, version, electron = '45') => { fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ version, electron })); return folder; };
    try {
      const own = make(path.join(dir, 'own'), '1.1.0');
      const updates = path.join(dir, 'updates');
      assert.equal(choose(own, updates, '45'), own, 'no updates');
      make(path.join(updates, '1.0.5'), '1.0.5');
      make(path.join(updates, '1.3.0.part-1'), '1.3.0');
      assert.equal(choose(own, updates, '45'), own, 'older or unfinished');
      const two = make(path.join(updates, '1.2.0'), '1.2.0');
      make(path.join(updates, '1.9.0'), '1.9.0', '46');
      const ten = make(path.join(updates, '1.10.0'), '1.10.0');
      assert.equal(choose(own, updates, '45'), ten, 'newest');
      setTries(ten, 3);
      assert.equal(choose(own, updates, '45'), two, 'one that never started is skipped');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  'themes are readable'() {
    const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    for (const { name, colors: c } of THEMES) {
      for (const back of ['bg', 'surface', 'raised']) {
        assert.ok(contrast(c.text, c[back]) >= 7, `${name}: text on ${back} is ${contrast(c.text, c[back]).toFixed(1)}`);
        assert.ok(contrast(c.muted, c[back]) >= 3.6, `${name}: quiet text on ${back} is ${contrast(c.muted, c[back]).toFixed(1)}`);
      }
    }
  },
  'looks only use things that exist'() {
    for (const l of LOOKS) {
      assert.ok(THEMES.some((x) => x.id === l.appearance.theme), `${l.name}: theme`);
      for (const m of l.mods || []) assert.ok(fs.existsSync(path.join(__dirname, '../mods', m, 'mod.json')), `${l.name}: mod ${m}`);
      for (const part of ['appearance', 'tabs', 'toolbar', 'sounds']) for (const k of Object.keys(l[part] || {})) assert.ok(k in SETTINGS[part], `${l.name}: ${part}.${k}`);
    }
    for (const id of Object.values(SETTINGS.gestures.map)) assert.ok(commands.some((c) => c.id === id), `gesture command ${id}`);
    for (const id of SETTINGS.toolbar.items) assert.ok(TOOLBAR_ITEMS.includes(id), id);
  },
  'password files'() {
    assert.deepEqual(parseCsv('url,username,password\r\nhttps://a.com,"x, ""y""","p\nq"\r\n\r\n'), [['url', 'username', 'password'], ['https://a.com', 'x, "y"', 'p\nq']]);
  },
  'bookmarks from other browsers'() {
    const { node, count } = convert({ roots: { bookmark_bar: { children: [{ type: 'url', name: 'A', url: 'https://a.com/' }, { type: 'folder', name: 'F', children: [{ type: 'url', name: 'B', url: 'https://b.com/' }, { type: 'url', name: 'bad', url: 'javascript:1' }] }] }, other: { name: 'Other', children: [] } } }, 'From X');
    assert.equal(count, 2);
    assert.deepEqual([node.title, node.children.map((c) => c.title), node.children[1].children.length], ['From X', ['A', 'F'], 1]);
  },
  slugs() { assert.equal(slug('My Plugin! (v2)'), 'my-plugin-v2'); },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`ok ${name}`); } catch (err) { failed++; console.log(`FAIL ${name}: ${err.message.split('\n').slice(0, 6).join(' ')}`); }
}
process.exit(failed ? 1 : 0);
