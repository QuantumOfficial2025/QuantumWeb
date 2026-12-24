const half = (Number(mod.values.height) || 110) / 2;
const light = document.createElement('div');
light.style.cssText = `all:initial;display:none;position:fixed;left:0;width:100%;height:${half * 2}px;pointer-events:none;z-index:2147483645;box-shadow:0 0 0 200vmax rgb(0 0 0 / ${(Number(mod.values.dark) || 55) / 100})`;
document.documentElement.append(light);
let y = innerHeight / 3;
const place = () => { light.style.top = `${y - half}px`; };
addEventListener('mousemove', (e) => { y = e.clientY; place(); }, { passive: true });
addEventListener('keydown', (e) => {
  if (!e.altKey || e.ctrlKey || e.shiftKey || e.code !== 'KeyR') return;
  e.preventDefault();
  place();
  light.style.display = light.style.display === 'none' ? 'block' : 'none';
}, true);
