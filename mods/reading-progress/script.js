const bar = document.createElement('div');
bar.style.cssText = `all:initial;position:fixed;top:0;left:0;width:100%;height:${Number(mod.values.height) || 3}px;transform-origin:0 0;transform:scaleX(0);pointer-events:none;z-index:2147483646`;
bar.style.background = mod.values.color;
document.documentElement.append(bar);
const draw = () => {
  const room = document.documentElement.scrollHeight - innerHeight;
  bar.style.transform = `scaleX(${room > innerHeight * 0.5 ? Math.min(1, scrollY / room) : 0})`;
};
addEventListener('scroll', draw, { passive: true });
addEventListener('resize', draw);
draw();
