'use strict';
// Buttons the user builds from steps. Steps can only do what the user could do by hand:
// run a command, open a page, change the theme, wait. No code, so they are safe to share.
const { resolveInput, isWeb, isInternal } = require('./util');
const { newId } = require('./data');

const text = (v, max) => String(v ?? '').trim().slice(0, max);

const STEP = {
  command: (s) => (s.id && !String(s.id).startsWith('button:') ? { type: 'command', id: text(s.id, 120) } : null),
  open: (s) => (text(s.url, 2000) ? { type: 'open', url: text(s.url, 2000), where: ['tab', 'here', 'background'].includes(s.where) ? s.where : 'tab' } : null),
  theme: (s) => (s.id ? { type: 'theme', id: text(s.id, 80) } : null),
  wait: (s) => ({ type: 'wait', seconds: Math.min(30, Math.max(0.2, Number(s.seconds) || 1)) }),
};

/** Keep only what is understood. Used for the editor, for imported files and before running. */
function cleanButtons(list) {
  return (Array.isArray(list) ? list : []).slice(0, 60).map((b) => ({
    id: /^[\w-]{1,40}$/.test(b?.id || '') ? b.id : newId(),
    name: text(b?.name, 60) || 'My button',
    icon: text(b?.icon, 8) || '▶',
    steps: (Array.isArray(b?.steps) ? b.steps : []).slice(0, 20).map((s) => (Object.hasOwn(STEP, s?.type) ? STEP[s.type](s) : null)).filter(Boolean),
  }));
}

async function runButton(win, id) {
  const { app } = win;
  const [button] = cleanButtons(app.settings.buttons.filter((b) => b.id === id));
  if (!button) throw new Error('That button no longer exists.');
  if (!button.steps.length) return win.toast(`"${button.name}" has no steps yet.`);
  for (const s of button.steps) {
    if (win.gone) return undefined;
    if (s.type === 'command') await win.run(s.id);
    else if (s.type === 'wait') await new Promise((r) => { setTimeout(r, s.seconds * 1000); });
    else if (s.type === 'theme') {
      if (!app.themes().some((t) => t.id === s.id)) throw new Error('That theme is gone.');
      app.updateSettings({ appearance: { theme: s.id, followSystem: false } });
    } else {
      const url = resolveInput(s.url, app.settings.search);
      if (!isWeb(url) && !isInternal(url)) throw new Error('Buttons can only open web pages.');
      if (s.where === 'here' && win.activeTab) win.activeTab.load(url); else win.createTab(url, { background: s.where === 'background' });
    }
  }
  return undefined;
}

module.exports = { cleanButtons, runButton };
