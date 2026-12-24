import { h, $, icon, call, startPage, attempt, confirmBox, promptBox, modal, note, debounce } from '/assets/dom.js';

const query = new URLSearchParams(location.search);
let tab = query.get('tab') || 'plugins';
let editing = query.get('new') ? { name: `${query.get('new')} mod`, type: 'site', matches: [`*://${query.get('new')}/*`, `*://*.${query.get('new')}/*`], css: '', js: '', options: [] } : null;
let D = null;
const main = $('main');
const nav = $('nav');

const face = (glyph, fallback) => h('div.face', null, !glyph ? icon(fallback, 22) : glyph.startsWith('data:') ? h('img', { src: glyph, alt: '' }) : glyph);

/** Controls for the options a mod or plugin declares. */
function options(defs, values, save) {
  if (!defs.length) return null;
  return h('div.options', null, defs.map((o) => {
    const value = values[o.key];
    const out = h('span.muted', null, o.type === 'range' ? `${value}${o.unit || ''}` : '');
    const push = debounce((v) => attempt(() => save(o.key, v)), 120);
    let input;
    if (o.type === 'toggle') input = h('input', { type: 'checkbox', checked: !!value, onchange: (e) => push(e.target.checked) });
    else if (o.type === 'select') input = h('select', { onchange: (e) => push(e.target.value) }, (o.options || []).map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return h('option', { value: v, selected: v === value }, l); }));
    else if (o.type === 'color') input = h('input', { type: 'color', value, oninput: (e) => push(e.target.value) });
    else if (o.type === 'range') input = h('input', { type: 'range', min: o.min ?? 0, max: o.max ?? 100, step: o.step ?? 1, value, oninput: (e) => { const v = Number(e.target.value); out.textContent = `${v}${o.unit || ''}`; push(v); } });
    else if (o.type === 'list') input = h('textarea', { rows: 3, value: value || '', oninput: (e) => push(e.target.value) });
    else input = h('input', { type: o.type === 'number' ? 'number' : 'text', value: value ?? '', oninput: (e) => push(o.type === 'number' ? Number(e.target.value) : e.target.value) });
    return h('label', { class: o.type === 'list' ? 'wide' : '' }, h('span', null, o.label || o.key), input, out);
  }));
}

async function approve(p) {
  return confirmBox(`Turn on ${p.name}?`, h('div', null,
    h('p', null, p.permissions.length ? 'This plugin will be able to:' : 'This plugin asks for no special access.'),
    p.permissions.length > 0 && h('ul', null, p.permissions.map((x) => h('li', null, x.text, x.detail.length > 0 && h('div', null, h('code', null, x.detail.join(', ')))))),
    h('p.muted', null, 'Only turn on plugins from people you trust.')), 'Turn on');
}

function pluginCard(p) {
  const toggle = h('input', { type: 'checkbox', checked: p.enabled && !p.needsApproval, ariaLabel: `Turn ${p.name} on or off` });
  toggle.onchange = async () => {
    const on = toggle.checked;
    if (on && !p.builtin && p.needsApproval && !(await approve(p))) { toggle.checked = false; return; }
    await attempt(() => call('pluginToggle', p.id, on));
    draw();
  };
  const access = p.permissions.map((x) => x.key).join(', ');
  return h('div.addon', null, face(p.icon, 'puzzle'),
    h('div', null, h('h3', null, p.name, h('small', null, p.version)), h('p.desc', null, p.description), access && h('small.muted', null, `Can use: ${access}`),
      p.enabled && p.needsApproval && h('p.bad', null, 'Its permissions changed. Turn it on again to approve them.'), p.error && h('p.bad', null, p.error)),
    h('div.side', null,
      !p.builtin && h('button.plain', { title: 'Reload', ariaLabel: `Reload ${p.name}`, onclick: () => attempt(async () => { await call('pluginReload', p.id); note(`${p.name} reloaded`); draw(); }) }, icon('reload', 16)),
      !p.builtin && h('button.plain', { title: 'Open folder', ariaLabel: `Open folder of ${p.name}`, onclick: () => attempt(() => call('pluginFolder', p.id)) }, icon('folder', 16)),
      p.running && h('button.plain', { title: 'Log', ariaLabel: `Log of ${p.name}`, onclick: () => log(p) }, icon('code', 16)),
      !p.builtin && h('button.plain', { title: 'Remove', ariaLabel: `Remove ${p.name}`, onclick: async () => { if (await confirmBox(`Remove ${p.name}?`, 'Its files and settings will be deleted from your profile.', 'Remove', true)) { await attempt(() => call('pluginRemove', p.id)); draw(); } } }, icon('trash', 16)),
      toggle),
    p.enabled && !p.needsApproval && h('div.more', null, options(p.settings, p.values, (key, v) => call('pluginValue', p.id, key, v))));
}

async function log(p) {
  const lines = await call('pluginLog', p.id);
  modal((close) => [h('h2', null, `${p.name} log`), h('textarea.code', { rows: 14, readOnly: true, value: lines.join('\n') || 'Nothing logged yet.' }), h('div.actions', null, h('button.primary', { onclick: () => close(true) }, 'Close'))]);
}

function modCard(m) {
  const where = m.type === 'ui' ? '' : m.matches.join(', ');
  return h('div.addon', null, face(m.icon, 'palette'),
    h('div', null, h('h3', null, m.name, h('small', null, m.version)), h('p.desc', null, m.description), where && where !== '*://*/*' && h('small.muted', null, `Runs on ${where}`),
      m.type === 'ui' && m.js && !D.settings.mods.allowUiScripts && h('p.bad', null, 'Its script is off until you allow window scripts below.')),
    h('div.side', null,
      h('button.plain', { title: m.builtin ? 'Duplicate and edit' : 'Edit', ariaLabel: `Edit ${m.name}`, onclick: () => { editing = m.builtin ? { ...m, id: undefined, builtin: false, name: `${m.name} copy` } : m; draw(); } }, icon('edit', 16)),
      !m.builtin && h('button.plain', { title: 'Remove', ariaLabel: `Remove ${m.name}`, onclick: async () => { if (await confirmBox(`Remove ${m.name}?`, 'Its CSS and script will be deleted.', 'Remove', true)) { await attempt(() => call('modRemove', m.id)); draw(); } } }, icon('trash', 16)),
      h('input', { type: 'checkbox', checked: m.enabled, ariaLabel: `Turn ${m.name} on or off`, onchange: async (e) => { await attempt(() => call('modToggle', m.id, e.target.checked)); if (m.js && m.type === 'site') note('Reload open pages to see the change.'); draw(); } })),
    m.enabled && h('div.more', null, options(m.options, m.values, (key, v) => call('modValue', m.id, key, v))));
}

function modEditor(m) {
  const field = (label, el) => h('label.field', null, h('span', null, label), el);
  const name = h('input', { value: m.name });
  const description = h('input', { value: m.description || '' });
  const type = h('select', null, [['site', 'Websites'], ['ui', 'The browser window']].map(([v, l]) => h('option', { value: v, selected: m.type === v }, l)));
  const matches = h('input.code', { value: (m.matches || ['*://*/*']).join(', ') });
  const runAt = h('select', null, [['end', 'When the page is ready'], ['start', 'Before the page loads']].map(([v, l]) => h('option', { value: v, selected: m.runAt === v }, l)));
  const world = h('select', null, [['isolated', 'Kept apart from the page (safer)'], ['main', 'Together with the page\'s own scripts']].map(([v, l]) => h('option', { value: v, selected: m.world === v }, l)));
  const css = h('textarea.code', { value: m.css, spellcheck: false, placeholder: 'body { font-size: 18px; }' });
  const js = h('textarea.code', { value: m.js, spellcheck: false, placeholder: "document.querySelector('.banner')?.remove();" });
  const site = h('div.two', null, field('Runs on (separate with commas)', matches), field('Script runs', runAt), field('Script runs in', world));
  const sync = () => { site.hidden = type.value === 'ui'; };
  type.onchange = sync;
  sync();
  for (const area of [css, js]) area.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); } });
  const save = async () => {
    const id = await attempt(() => call('modSave', { ...m, name: name.value, description: description.value, type: type.value, matches: matches.value.split(','), runAt: runAt.value, world: world.value, css: css.value, js: js.value }));
    if (!id) return;
    if (!m.id) await attempt(() => call('modToggle', id, true));
    m.id = id;
    note(js.value && type.value === 'site' ? 'Saved. Reload the page to run the script.' : 'Saved');
  };
  return h('div.editor', null,
    h('div.head', { style: { margin: 0 } }, h('h1', null, m.id ? 'Edit mod' : 'New mod'), h('button', { onclick: () => { editing = null; draw(); } }, 'Back'), h('button.primary', { onclick: save }, 'Save')),
    h('div.two', null, field('Name', name), field('Description', description), field('Changes', type)), site, field('CSS', css), field('JavaScript', js),
    h('div.tip', null, 'For the browser window, useful selectors are ', h('code', null, '.tab'), ', ', h('code', null, '.toolbar'), ', ', h('code', null, '.omni'), ', ', h('code', null, '.sidebar'), ' and ', h('code', null, '.bookbar'), '. CSS changes show up as soon as you save.'));
}

/** Pick what goes into a pack file, or look into one before adding it. */
async function share() {
  const mods = await call('mods');
  const chosen = new Set(mods.filter((m) => m.enabled).map((m) => m.id));
  const name = h('input', { value: 'My pack', maxLength: 60 });
  const author = h('input', { value: '', maxLength: 60, placeholder: 'Optional' });
  const field = (label, el) => h('label.field', null, h('span', null, label), el);
  const box = (label, hint, checked) => { const input = h('input', { type: 'checkbox', checked, ariaLabel: label }); return [input, h('div.set', null, h('div.what', null, h('div', null, label), h('small', null, hint)), input)]; };
  const [look, lookRow] = box('Theme and layout', 'Colors, fonts, rounding, where the tabs and toolbar are.', true);
  const [css, cssRow] = box('Custom window CSS', 'What you wrote in Settings > Appearance.', false);
  const [buttons, buttonsRow] = box('My buttons', 'The addresses they open are included.', false);
  const load = async () => {
    const p = await call('packOpen');
    if (!p) return;
    const parts = [p.theme && `The theme "${p.theme}"`, p.look && 'Layout, font and size settings', p.css && 'Custom CSS for the browser window (replaces yours)', p.buttons.length && `${p.buttons.length} button${p.buttons.length === 1 ? '' : 's'}: ${p.buttons.join(', ')}`].filter(Boolean);
    const scripts = p.mods.some((m) => m.script);
    const ok = await confirmBox(`Add "${p.name}"?`, h('div', null, p.author && h('p.muted', null, `By ${p.author}`), h('p', null, 'It contains:'),
      h('ul', null, parts.map((x) => h('li', null, x)), p.mods.map((m) => h('li', null, `Mod: ${m.name}${m.script ? ' (has a script, stays off)' : ''}`, h('div', null, h('code', null, m.where))))),
      h('p.muted', null, scripts ? 'Mods with scripts are added but stay off, so you can look at them first.' : 'Nothing in it can run code.')), 'Add');
    if (!ok) return;
    const { off } = await call('packApply');
    note(`Added.${off ? ` ${off} mod${off === 1 ? '' : 's'} with scripts wait for you under Mods.` : ''} Settings > Appearance can undo the look.`);
  };
  return [
    h('div.head', null, h('h1', null, 'Share'), h('button.primary', { onclick: () => attempt(load) }, 'Load a pack')),
    h('p.muted', null, 'A pack is one file with a look, mods and buttons in it. Send it to a friend or keep it for yourself. Passwords, history and plugins are never part of one.'),
    h('h2.group', null, 'Make a pack'), h('div.editor', null, h('div.two', null, field('Name', name), field('Made by', author))), lookRow, cssRow, buttonsRow,
    h('h2.group', null, 'Mods to include'), h('div.picks', null, mods.map((m) => h('label', null, h('input', { type: 'checkbox', checked: chosen.has(m.id), onchange: (e) => { if (e.target.checked) chosen.add(m.id); else chosen.delete(m.id); } }), h('span', null, `${m.icon} ${m.name}`)))),
    h('div.line', { style: { 'margin-top': '20px' } }, h('button.primary', { onclick: () => attempt(async () => { if (await call('packExport', { name: name.value, author: author.value, look: look.checked, css: css.checked, buttons: buttons.checked, mods: [...chosen] })) note('Pack saved'); }) }, 'Save pack file')),
  ];
}

const VIEWS = {
  plugins: ['puzzle', 'Plugins', async () => {
    const list = await call('plugins');
    const mine = list.filter((p) => !p.builtin);
    return [
      h('div.head', null, h('h1', null, 'Plugins'),
        h('button', { onclick: () => attempt(async () => { const id = await call('pluginInstall'); if (id) { await draw(); note('Installed. Turn it on when you are ready.'); } }) }, 'Install from folder'),
        h('button.primary', { onclick: async () => { const got = await promptBox('Create a plugin', [{ label: 'Name', placeholder: 'My plugin' }], 'Create'); if (got) { await attempt(() => call('pluginCreate', got[0])); draw(); note('Created. Edit main.js in the folder that opened, then press reload.'); } } }, 'Create plugin')),
      h('p.muted', null, 'Plugins add features: toolbar buttons, sidebar panels, commands, menu items. Each one runs in its own sandbox and can only do what it asked for.'),
      mine.length > 0 && h('h2.group', null, 'Yours'), mine.length > 0 && h('div', null, mine.map(pluginCard)),
      h('h2.group', null, 'Included'), h('div', null, list.filter((p) => p.builtin).map(pluginCard)),
    ];
  }],
  mods: ['palette', 'Mods', async () => {
    if (editing) return [modEditor(editing)];
    const list = await call('mods');
    const part = (title, items) => (items.length ? [h('h2.group', null, title), h('div', null, items.map(modCard))] : []);
    return [
      h('div.head', null, h('h1', null, 'Mods'),
        h('button', { onclick: () => attempt(async () => { if (await call('modImport')) { await draw(); note('Imported. Look it over, then turn it on.'); } }) }, 'Import script or CSS'),
        h('button', { onclick: () => attempt(async () => { if (await call('modImport', true)) draw(); }) }, 'Import folder'),
        h('button.primary', { onclick: () => { editing = { name: '', type: 'site', matches: ['*://*/*'], css: '', js: '', options: [] }; draw(); } }, 'New mod')),
      h('p.muted', null, 'Mods change how things look and act, with a little CSS or JavaScript. They work on websites or on the browser window itself. Tampermonkey-style .user.js and Stylus-style .user.css files can be imported.'),
      ...part('Yours', list.filter((m) => !m.builtin)), ...part('Browser window', list.filter((m) => m.builtin && m.type === 'ui')), ...part('Websites', list.filter((m) => m.builtin && m.type === 'site')),
      h('div.set', { style: { 'margin-top': '26px' } }, h('div.what', null, h('div', null, 'Allow window mods to run scripts'), h('small', null, 'A script in the browser window can control the whole browser. Takes effect in new windows.')),
        h('input', { type: 'checkbox', checked: D.settings.mods.allowUiScripts, ariaLabel: 'Allow window mods to run scripts', onchange: async (e) => {
          if (e.target.checked && !(await confirmBox('Allow window scripts?', 'Mods that change the browser window will be able to see everything you do in it. Only allow this if you wrote or checked every window mod you use.', 'Allow', true))) { e.target.checked = false; return; }
          await attempt(() => call('set', 'mods.allowUiScripts', e.target.checked));
          draw();
        } })),
    ];
  }],
  share: ['library', 'Share', share],
  extensions: ['studio', 'Chrome extensions', async () => {
    const list = await call('extensions');
    return [
      h('div.head', null, h('h1', null, 'Chrome extensions'), h('button.primary', { onclick: () => attempt(async () => {
        const name = await call('extensionAdd');
        if (name) { await draw(); note(`${name} added`); }
      }) }, 'Load unpacked extension')),
      h('p.muted', null, 'Load an extension from a folder that has a manifest.json. Extensions built mostly on content scripts and storage tend to work. Many others will not, because the engine supports only part of Chrome\'s extension system, and the Chrome Web Store can\'t install into QuantumWeb.'),
      h('div', { style: { 'margin-top': '20px' } }, list.length ? list.map((e) => h('div.addon', null, face(e.icon, 'puzzle'),
        h('div', null, h('h3', null, e.name, h('small', null, e.version)), h('p.desc', null, e.description), h('small.muted', null, e.folder), e.permissions.length > 0 && h('p.muted', null, `Asks for: ${e.permissions.join(', ')}`), e.error && h('p.bad', null, `Did not load: ${e.error}`)),
        h('div.side', null, e.popup && h('button', { onclick: () => attempt(() => call('extensionOpen', e.id)) }, 'Open'), h('button.plain', { title: 'Remove', ariaLabel: `Remove ${e.name}`, onclick: async () => { if (await confirmBox(`Remove ${e.name}?`, 'It is taken out of QuantumWeb. The folder on your disk is not touched.', 'Remove', true)) { await attempt(() => call('extensionRemove', e.folder)); draw(); } } }, icon('trash', 16))))) : h('p.empty', null, 'No extensions loaded.')),
    ];
  }],
};

async function draw() {
  if (!VIEWS[tab]) tab = 'plugins';
  nav.replaceChildren(h('h1', null, 'Studio'), ...Object.entries(VIEWS).map(([id, [glyph, label]]) => h('button', { class: id === tab ? 'on' : '', onclick: () => { tab = id; editing = null; history.replaceState(null, '', `?tab=${id}`); draw(); } }, icon(glyph), label)));
  const parts = await attempt(() => VIEWS[tab][2]());
  if (parts) main.replaceChildren(...parts.flat().filter(Boolean));
}

window.quantum.on('changed', debounce((kind) => { if (kind === 'plugins' && tab !== 'mods') draw(); }, 300));
D = await startPage((data) => { D = data; });
draw();
