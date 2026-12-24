const release = () => {
  for (const el of document.querySelectorAll('body *')) {
    const { position } = getComputedStyle(el);
    if (position !== 'fixed' && position !== 'sticky') continue;
    const r = el.getBoundingClientRect();
    // Only wide, short strips at the top or bottom: menus, dialogs and video players keep working.
    if (r.width < innerWidth * 0.6 || r.height > innerHeight * 0.35 || !r.height || (r.top > 8 && r.bottom < innerHeight - 8)) continue;
    el.style.setProperty('position', position === 'fixed' ? 'absolute' : 'static', 'important');
  }
};
let timer;
const soon = () => { clearTimeout(timer); timer = setTimeout(release, 250); };
release();
addEventListener('load', soon);
addEventListener('scroll', soon, { passive: true });
