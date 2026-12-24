const button = document.createElement('button');
button.textContent = '↑';
button.setAttribute('aria-label', 'Back to top');
button.style.cssText = 'all:initial;position:fixed;right:18px;bottom:18px;width:40px;height:40px;border-radius:50%;background:#222c;color:#fff;font:20px/40px system-ui;text-align:center;cursor:pointer;z-index:2147483646;display:none';
button.onclick = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
document.body.append(button);
addEventListener('scroll', () => { button.style.display = scrollY > innerHeight * 1.5 ? 'block' : 'none'; }, { passive: true });
