const start = Number(mod.values['start-speed']) || 1;
let label;
const show = (text) => {
  label?.remove();
  label = document.createElement('div');
  label.textContent = text;
  label.style.cssText = 'position:fixed;z-index:2147483647;top:18px;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:8px;background:#000c;color:#fff;font:600 15px system-ui;pointer-events:none';
  document.documentElement.append(label);
  const mine = label;
  setTimeout(() => mine.remove(), 900);
};
const setAll = (rate) => {
  for (const v of document.querySelectorAll('video')) v.playbackRate = rate;
  show(rate + 'x');
};
document.addEventListener('play', (e) => { if (start !== 1 && e.target instanceof HTMLVideoElement) e.target.playbackRate = start; }, true);
document.addEventListener('keydown', (e) => {
  if (!e.altKey || e.ctrlKey || e.shiftKey || !['Period', 'Comma', 'Slash'].includes(e.code)) return;
  const video = document.querySelector('video');
  if (!video) return;
  e.preventDefault();
  setAll(e.code === 'Slash' ? 1 : Math.min(4, Math.max(0.25, video.playbackRate + (e.code === 'Period' ? 0.25 : -0.25))));
}, true);
