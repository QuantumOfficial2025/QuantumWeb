// The "looks" gallery, used by the welcome page and by Settings.
import { h, call, attempt, note } from '/assets/dom.js';

function mini(look, theme) {
  const c = theme.colors;
  const round = look.appearance.radius ?? 9;
  const { position = 'top', style = 'rounded' } = look.tabs || {};
  const below = look.toolbar?.position === 'bottom';
  const shape = { rounded: `${Math.min(6, round)}px`, pill: '9px', square: '0', underline: '0', slanted: '0' }[style];
  const tab = (on) => h('i', { style: {
    'border-radius': shape, background: style === 'underline' ? 'none' : on ? (style === 'pill' ? c.accent : c.surface) : c.raised, opacity: on ? 1 : 0.55,
    ...(style === 'underline' ? { 'border-bottom': `2px solid ${on ? c.accent : c.border}` } : {}), ...(style === 'slanted' ? { transform: 'skewX(-14deg)' } : {}),
  } });
  const strip = h('div.strip', { style: position === 'bottom' ? { 'padding-bottom': '5px' } : {} }, tab(true), tab(false), tab(false));
  const bar = h('div.bar', { style: { background: c.surface } }, h('i', { style: { background: c.bg } }), h('i', { style: { background: c.accent, flex: '0 0 6px' } }));
  const gap = look.appearance.contentInset ? 6 : 0;
  const page = h('div.page', { style: { background: theme.dark ? c.raised : c.surface, margin: gap ? `0 ${gap}px ${gap}px` : 0, 'border-radius': gap ? `${Math.min(9, round)}px` : 0 } },
    h('i', { style: { width: '55%', background: c.text } }), h('i', { style: { width: '80%', background: c.muted, opacity: 0.5 } }), h('i', { style: { width: '30%', background: c.accent } }));
  return h('div.mini', { style: { background: c.bg } }, position === 'top' && strip, !below && bar,
    h('div.body', null, position === 'left' && h('div.side', null, tab(true), tab(false), tab(false)), page), below && bar, position === 'bottom' && strip);
}

export function looksGallery(data, after) {
  const { appearance: a, tabs } = data.settings;
  const isOn = (l) => a.theme === l.appearance.theme && tabs.position === (l.tabs?.position || 'top') && tabs.style === (l.tabs?.style || 'rounded');
  return h('div.looks', null, data.looks.map((l) => h('button.look', {
    class: isOn(l) ? 'on' : '', ariaPressed: String(isOn(l)),
    onclick: () => attempt(async () => { await call('applyLook', l.id); after?.(); note(`${l.name} is on. You can still change every part of it.`); }),
  }, mini(l, data.themes.find((t) => t.id === l.appearance.theme)), h('div', null, h('b', null, l.name), h('small', null, l.text)))));
}
