const tip = document.createElement('div');
tip.style.cssText = 'all:initial;display:none;position:fixed;left:0;bottom:0;max-width:60vw;padding:4px 10px;border-radius:0 7px 0 0;background:#1d2029;color:#e8eaf2;font:12px/1.5 "Segoe UI",system-ui;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;z-index:2147483646';
document.documentElement.append(tip);
document.addEventListener('mouseover', (e) => {
  const link = e.target.closest?.('a[href]');
  const url = link && typeof link.href === 'string' ? link.href : '';
  tip.style.display = url ? 'block' : 'none';
  if (url) { try { tip.textContent = decodeURI(url); } catch { tip.textContent = url; } }
}, { passive: true });
document.documentElement.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
