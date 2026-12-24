'use strict';
const { contextBridge, ipcRenderer, webFrame } = require('electron');

/** Hold the right mouse button and draw: L, R, U, D and combinations. */
let gestures = false;
{
  let from = null;
  let route = '';
  let trail = null;
  let used = false;
  const end = () => { from = null; trail?.host.remove(); trail = null; };
  addEventListener('mousedown', (e) => { used = false; route = ''; from = gestures && e.isTrusted && e.button === 2 ? { x: e.clientX, y: e.clientY } : null; }, true);
  addEventListener('pointermove', (e) => {
    if (!from) return;
    if (!(e.buttons & 2)) return end();
    // On a busy page many moves arrive as one; the points inside it keep the corners of the drawing.
    const points = e.getCoalescedEvents?.() || [];
    for (const p of points.length ? points : [e]) follow(p);
  }, true);
  const follow = (e) => {
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    if (Math.hypot(dx, dy) < 28) return;
    const step = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : dy > 0 ? 'D' : 'U';
    if (!trail) {
      const host = document.createElement('div');
      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none';
      // Built piece by piece: sites with Trusted Types refuse innerHTML.
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      for (const [k, v] of [['width', '100%'], ['height', '100%']]) svg.setAttribute(k, v);
      for (const [k, v] of [['fill', 'none'], ['stroke', '#f2b84b'], ['stroke-width', '4'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) line.setAttribute(k, v);
      svg.append(line);
      host.attachShadow({ mode: 'closed' }).append(svg);
      document.documentElement.append(host);
      trail = { host, line, points: `${from.x},${from.y}` };
    }
    trail.points += ` ${e.clientX},${e.clientY}`;
    trail.line.setAttribute('points', trail.points);
    from = { x: e.clientX, y: e.clientY };
    if (route.at(-1) !== step) route += step;
    used = true;
  };
  addEventListener('mouseup', (e) => {
    if (e.button !== 2 || !from) return;
    if (route) ipcRenderer.send('gesture', route.slice(0, 6));
    end();
  }, true);
  // Windows opens the menu on release; a finished gesture must not open one.
  addEventListener('contextmenu', (e) => { if (used) { e.preventDefault(); e.stopImmediatePropagation(); used = false; } }, true);
  addEventListener('pageshow', (e) => { if (e.persisted) ipcRenderer.send('page-restored'); });
  ipcRenderer.on('page-gestures', (_e, on) => { gestures = !!on; });
}

if (location.protocol === 'quantum:') {
  gestures = !!ipcRenderer.sendSync('page-init', location.href)?.gestures;
  // Browser pages only. The main process checks the sender again on every call.
  contextBridge.exposeInMainWorld('quantum', {
    call: async (method, ...args) => {
      const { value, error } = await ipcRenderer.invoke('api', method, args);
      if (error) throw new Error(error);
      return value;
    },
    on: (channel, fn) => { if (['init', 'changed'].includes(channel)) ipcRenderer.on(channel, (_e, data) => fn(data)); },
  });
} else if (/^https?:$/.test(location.protocol)) {
  // Web pages get nothing exposed; this only applies the user's mods, dark mode and element hiding.
  const init = ipcRenderer.sendSync('page-init', location.href);
  let cssKey = null;
  const setCss = (css) => {
    if (cssKey) webFrame.removeInsertedCSS(cssKey);
    cssKey = css ? webFrame.insertCSS(css) : null;
  };
  const run = (scripts) => scripts.forEach((s, i) => {
    if (s.world === 'main') webFrame.executeJavaScript(s.code).catch(() => {});
    else webFrame.executeJavaScriptInIsolatedWorld(1000 + i, [{ code: s.code }]).catch(() => {});
  });
  if (init) {
    gestures = !!init.gestures;
    setCss(init.css);
    const early = init.scripts.filter((s) => s.runAt === 'start');
    if (early.length && document.documentElement) run(early);
    else if (early.length) {
      // <html> does not exist yet. The observer fires as soon as it does, before any page script.
      new MutationObserver((_m, observer) => {
        if (!document.documentElement) return;
        observer.disconnect();
        run(early);
      }).observe(document, { childList: true });
    }
    const late = init.scripts.filter((s) => s.runAt !== 'start');
    if (late.length) document.addEventListener('DOMContentLoaded', () => run(late), { once: true });
  }
  ipcRenderer.on('page-css', (_e, css) => setCss(css));

  // Sign-in forms: offer to save what was typed, and fill an account the user picked in the address bar.
  const shown = (el) => el.getClientRects().length > 0;
  const passwordsIn = (root) => [...root.querySelectorAll('input[type=password]')].filter(shown);
  const nameFor = (root, password) => {
    const fields = [...root.querySelectorAll('input:not([type]), input[type=text], input[type=email], input[type=tel]')].filter((f) => shown(f) && !f.readOnly && !f.disabled);
    const before = password ? fields.filter((f) => f.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING) : fields;
    return fields.find((f) => /username|email/.test(f.autocomplete)) || before.at(-1) || null;
  };
  const submitted = (e) => {
    if (!e.isTrusted) return;
    const root = e.target.closest?.('form') || document;
    const filled = passwordsIn(root).filter((f) => f.value);
    if (!filled.length) return;
    // Sign-up and change forms repeat the new password at the end.
    const password = filled.find((f) => f.autocomplete === 'new-password') || filled.at(-1);
    ipcRenderer.send('login-submitted', { username: nameFor(root, passwordsIn(root)[0])?.value || '', password: password.value });
  };
  addEventListener('submit', submitted, true);
  addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.type === 'password') submitted(e); }, true);
  addEventListener('click', (e) => { if (!e.target.closest?.('form') && e.target.closest?.('button, [role=button], input[type=submit]')) submitted(e); }, true);
  ipcRenderer.on('fill-credentials', (_e, { username, password }) => {
    const put = (el, value) => { if (!el) return; el.focus(); el.value = value; for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true })); };
    const field = passwordsIn(document)[0];
    if (username) put(nameFor(field?.form || document, field), username);
    put(field, password);
  });
}
