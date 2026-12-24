'use strict';
// Small scripts that run inside a web page, in an isolated world.
/* global document, window, CSS, getComputedStyle */

/** Point at something, click it, get a CSS selector back (or null on Escape). */
function pickElement() {
  if (window.qwPicking) return null;
  window.qwPicking = true;
  const box = document.createElement('div');
  box.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;background:#e8504a40;outline:2px solid #e8504a;border-radius:3px';
  const tip = document.createElement('div');
  tip.textContent = 'Click something to hide it. Esc to cancel.';
  tip.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;top:16px;left:50%;transform:translateX(-50%);background:#111;color:#fff;font:14px "Segoe UI",sans-serif;padding:8px 16px;border-radius:8px';
  document.documentElement.append(box, tip);

  const steady = (s) => s && s.length < 40 && !/\d{3,}|[A-Z0-9_-]{12,}/.test(s);
  const unique = (sel) => { try { return document.querySelectorAll(sel).length === 1; } catch { return false; } };
  const selectorFor = (el) => {
    if (steady(el.id) && unique(`#${CSS.escape(el.id)}`)) return `#${CSS.escape(el.id)}`;
    const parts = [];
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (e !== el && steady(e.id)) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
      const tag = e.localName;
      const classes = [...e.classList].filter(steady).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
      const twins = e.parentElement ? [...e.parentElement.children].filter((x) => x.localName === tag) : [];
      parts.unshift(`${CSS.escape(tag)}${classes}${twins.length > 1 ? `:nth-of-type(${twins.indexOf(e) + 1})` : ''}`);
      if (unique(parts.join(' > '))) break;
    }
    return parts.join(' > ');
  };

  return new Promise((resolve) => {
    let target = null;
    const move = (e) => {
      target = e.target instanceof window.Element && ![document.body, document.documentElement].includes(e.target) ? e.target : null;
      const r = target?.getBoundingClientRect();
      Object.assign(box.style, r ? { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` } : { display: 'none' });
    };
    const done = (value) => {
      window.qwPicking = false;
      box.remove();
      tip.remove();
      for (const [type, fn] of events) window.removeEventListener(type, fn, true);
      resolve(value);
    };
    const swallow = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const click = (e) => { swallow(e); move(e); done(target ? selectorFor(target) : null); };
    const key = (e) => { if (e.key === 'Escape') { swallow(e); done(null); } };
    const events = [['mousemove', move], ['mousedown', swallow], ['mouseup', swallow], ['pointerdown', swallow], ['click', click], ['keydown', key]];
    for (const [type, fn] of events) window.addEventListener(type, fn, true);
  });
}

/** Play or pause the most important video or audio on the page. Returns its new state. */
function toggleMedia() {
  const all = [...document.querySelectorAll('video, audio')].filter((m) => m.readyState > 0);
  const playing = all.filter((m) => !m.paused && !m.muted);
  if (playing.length) { playing.forEach((m) => { m.pause(); m.dataset.qwPaused = '1'; }); return 'paused'; }
  const pick = all.find((m) => m.dataset.qwPaused) || all.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (!pick) return '';
  delete pick.dataset.qwPaused;
  pick.play();
  return 'playing';
}

module.exports = { PICK: pickElement.toString(), MEDIA: toggleMedia.toString() };
