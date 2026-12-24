if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
const canvas = document.createElement('canvas');
canvas.style.cssText = 'all:initial;position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483645';
document.documentElement.append(canvas);
const ctx = canvas.getContext('2d');
const size = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
size();
addEventListener('resize', size);
const flakes = Array.from({ length: Number(mod.values.amount) || 60 }, () => ({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2.6, s: 0.4 + Math.random() * 0.9, p: Math.random() * 6 }));
let last = performance.now();
// The browser pauses this by itself while the tab is in the background.
const frame = (now) => {
  const dt = Math.min(50, now - last) / 16;
  last = now;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = mod.values.color;
  for (const f of flakes) {
    f.y += (f.s * f.r * 0.45 * dt) / canvas.height;
    if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
    ctx.globalAlpha = 0.35 + f.r / 6;
    ctx.beginPath();
    ctx.arc(f.x * canvas.width + Math.sin(now / 1400 + f.p) * 14, f.y * canvas.height, f.r, 0, 7);
    ctx.fill();
  }
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
