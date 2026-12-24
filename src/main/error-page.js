'use strict';
// Drawn inside Chromium's own blank error document, so back, forward and reload keep working.
/* global document, window, location, requestAnimationFrame, performance */

const MESSAGES = {
  '-105': ['This site can\'t be found', 'Check the address for typos.'], '-106': ['You\'re offline', 'Check your internet connection.'],
  '-102': ['The site refused to connect', 'It may be down, or something is blocking it.'], '-118': ['The site took too long to respond', 'It may be busy, or your connection is slow.'],
  '-7': ['The site took too long to respond', 'It may be busy, or your connection is slow.'], '-21': ['Your network changed', 'The page stopped loading when the connection switched.'],
  '-100': ['The connection was closed', 'The site hung up before the page arrived.'], '-101': ['The connection was reset', 'Something cut the connection to this site.'],
  '-109': ['The site can\'t be reached', 'Check your connection and the address.'], '-130': ['The proxy can\'t be reached', 'Check the proxy in Settings > Privacy.'],
  '-137': ['This site can\'t be found', 'The address lookup failed.'], '-310': ['Too many redirects', 'Clearing this site\'s cookies may help.'],
  '-312': ['This address is blocked', 'Browsers don\'t open this port, because other kinds of programs use it.'],
  '-324': ['The site sent nothing back', 'It may be having problems.'], '-6': ['That file doesn\'t exist', 'It may have been moved or deleted.'],
};
/** Problems that often go away by themselves. */
const PASSING = new Set([-7, -15, -21, -100, -101, -102, -104, -106, -109, -118, -137, -324]);

function messageFor(code) {
  if (code <= -200 && code > -300) return ['This connection isn\'t safe', 'The site\'s security certificate is not valid, so someone could be reading or changing what you see. QuantumWeb stopped the page from loading.'];
  return MESSAGES[code] || ['This page didn\'t load', 'Try again in a moment.'];
}

function draw(d) {
  const c = d.colors;
  const make = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; };
  const root = document.documentElement;
  root.replaceChildren(make('head', ''), make('body', 'margin:0'));
  root.style.cssText = `background:${c.bg};color:${c.text};font:15px/1.6 "Segoe UI",system-ui,sans-serif;color-scheme:${d.dark ? 'dark' : 'light'}`;
  document.title = d.name;
  const button = (label, fn, main) => {
    const b = make('button', `font:inherit;cursor:pointer;padding:7px 18px;border-radius:8px;border:1px solid ${main ? c.accent : c.border};background:${main ? c.accent : c.raised};color:${main ? c.onAccent : c.text}`, label);
    b.onclick = fn;
    return b;
  };
  const page = make('main', 'max-width:540px;margin:16vh auto 0;padding:0 28px');
  const status = make('p', `margin:0 0 18px;color:${c.muted};min-height:1.6em`);
  status.setAttribute('role', 'status');
  const line = make('div', 'display:flex;gap:8px;flex-wrap:wrap;margin:0 0 18px');
  const canvas = make('canvas', `display:none;width:100%;border-radius:10px;background:${c.surface};margin:0 0 6px;touch-action:none`);
  canvas.width = 960;
  canvas.height = 280;
  const tip = make('p', `display:none;margin:0 0 18px;color:${c.muted}`, 'Space or click to jump.');
  line.append(button('Try again', () => location.reload(), true));
  if (d.search) line.append(button('Search for it', () => { location.href = d.search; }));
  if (d.game) line.append(button('Play while you wait', (e) => { e.currentTarget.remove(); canvas.style.display = 'block'; tip.style.display = 'block'; play(); }));
  page.append(make('h1', 'font-size:27px;line-height:1.25;margin:0 0 10px;font-weight:600', d.title), make('p', 'margin:0 0 10px;font-weight:500;overflow-wrap:anywhere', d.url),
    make('p', `margin:0 0 14px;color:${c.muted}`, d.hint), status, line, canvas, tip, make('code', `font:12px Consolas,monospace;color:${c.muted}`, d.detail));
  document.body.append(page);

  let end = 0;
  window.qwStatus = (seconds, words) => {
    end = seconds ? Date.now() + seconds * 1000 : 0;
    const tick = () => { if (end) { const left = Math.ceil((end - Date.now()) / 1000); status.textContent = left > 0 ? `Trying again by itself in ${left} second${left === 1 ? '' : 's'}.` : 'Trying again.'; } };
    if (end) tick(); else status.textContent = words || 'Press Ctrl+R to try again.';
    clearInterval(window.qwTimer);
    if (end) window.qwTimer = setInterval(tick, 250);
  };
  window.qwStatus(d.wait, d.words);

  let best = 0;
  function play() {
    const g = canvas.getContext('2d');
    const floor = 236;
    let y = 0;
    let rise = 0;
    let score = 0;
    let next = 40;
    let blocks = [];
    let over = false;
    let last = performance.now();
    window.qwPlaying = true;
    const jump = () => { if (over) play(); else if (y === 0) rise = 17.5; };
    canvas.onpointerdown = jump;
    document.onkeydown = (e) => { if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); if (!e.repeat) jump(); } };
    const frame = (now) => {
      const step = Math.min(3, (now - last) / 16.7);
      last = now;
      const speed = 9 + Math.min(9, score / 130);
      score += step * 0.35;
      if (y > 0 || rise > 0) { y = Math.max(0, y + rise * step); rise -= 0.92 * step; if (y === 0) rise = 0; }
      next -= step;
      if (next <= 0) { blocks.push({ x: 980, w: 24 + Math.random() * 34, h: 34 + Math.random() * 46 }); next = 46 + Math.random() * 60; }
      blocks = blocks.filter((b) => b.x + b.w > -10);
      for (const b of blocks) { b.x -= speed * step; if (b.x < 134 && b.x + b.w > 106 && y < b.h - 6) over = true; }
      g.clearRect(0, 0, 960, 280);
      g.fillStyle = c.border;
      g.fillRect(0, floor + 20, 960, 3);
      g.fillStyle = c.accent2;
      for (const b of blocks) g.fillRect(b.x, floor + 20 - b.h, b.w, b.h);
      g.save();
      g.translate(120, floor - y);
      g.strokeStyle = c.accent;
      g.fillStyle = c.accent;
      g.lineWidth = 3;
      for (const turn of [score / 9, score / 9 + 1.57]) { g.beginPath(); g.ellipse(0, 0, 20, 8, turn, 0, 7); g.stroke(); }
      g.beginPath();
      g.arc(0, 0, 5, 0, 7);
      g.fill();
      g.restore();
      best = Math.max(best, Math.floor(score));
      g.fillStyle = c.muted;
      g.font = '26px "Segoe UI", sans-serif';
      g.textAlign = 'right';
      g.fillText(`${Math.floor(score)}   best ${best}`, 936, 42);
      if (over) {
        window.qwPlaying = false;
        g.textAlign = 'center';
        g.fillStyle = c.text;
        g.font = '600 34px "Segoe UI", sans-serif';
        g.fillText('Bumped! Space to go again', 480, 120);
      } else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}

/** The code to run in the error document. */
const errorScript = (data) => `(${draw})(${JSON.stringify(data)});void 0`;

module.exports = { errorScript, messageFor, PASSING };
