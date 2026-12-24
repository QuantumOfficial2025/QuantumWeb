// Shared helpers for the browser UI and the quantum:// pages.
const PATHS = {
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  forward: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  reload: '<path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/>',
  stop: '<path d="M6 6l12 12M18 6 6 18"/>',
  close: '<path d="M7 7l10 10M17 7 7 17"/>',
  home: '<path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M5 7h14M5 12h14M5 17h14"/>',
  star: '<path d="m12 4.5 2.3 4.8 5.2.7-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.500 10l5.200-.7z"/>',
  shield: '<path d="M12 4l7 2.500v5c0 4.200-2.800 7.200-7 8.500-4.200-1.300-7-4.300-7-8.500v-5z"/>',
  book: '<path d="M12 7c-1.800-1.300-4-1.800-7-1.800v12.600c3 0 5.200.500 7 1.800 1.800-1.300 4-1.800 7-1.800V5.200c-3 0-5.200.500-7 1.800zm0 0v12.600"/>',
  moon: '<path d="M19 14.500A7.500 7.500 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z"/>',
  split: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M12 5v14"/>',
  camera: '<path d="M4 8.500h3.500L9 6h6l1.500 2.500H20V18H4z"/><circle cx="12" cy="13" r="3"/>',
  sound: '<path d="M5 10v4h3l4 3.500v-11L8 10zM15.500 9.500a4 4 0 0 1 0 5M18 7a7.500 7.500 0 0 1 0 10"/>',
  mute: '<path d="M5 10v4h3l4 3.500v-11L8 10zM16 10l4 4m0-4-4 4"/>',
  zoom: '<circle cx="11" cy="11" r="6"/><path d="m15.500 15.500 4 4M8.500 11h5M11 8.500v5"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m15.500 15.500 4 4"/>',
  download: '<path d="M12 5v10m-4-4 4 4 4-4M5 19h14"/>',
  history: '<path d="M5 12a7 7 0 1 0 2.200-5.100L5 9m0-4v4h4m3-1v4.500l3 1.800"/>',
  code: '<path d="m8.500 8-4 4 4 4m7-8 4 4-4 4"/>',
  command: '<path d="m6 8 4 4-4 4m6 0h6"/>',
  studio: '<path d="M9 4v6l-4.500 7.500A1.700 1.700 0 0 0 6 20h12a1.700 1.700 0 0 0 1.500-2.500L15 10V4M8 4h8M7.500 14.500h9"/>',
  puzzle: '<path d="M10 6a2 2 0 1 1 4 0v1.500h4V11h-1a2 2 0 1 0 0 4h1v4H6v-4.500h1a2 2 0 1 0 0-4H6v-3h4z"/>',
  sidebar: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M9.500 5v14"/>',
  bookmark: '<path d="M7 5h10v14l-5-3.500L7 19z"/>',
  folder: '<path d="M4 7h5.500l2 2H20v9H4z"/>',
  note: '<path d="M6 4.500h12v11L14.500 19.500H6zM9 9h6m-6 3.500h4"/>',
  globe: '<circle cx="12" cy="12" r="7.500"/><path d="M4.500 12h15M12 4.500c2.500 2.300 3.500 4.700 3.500 7.500s-1 5.200-3.500 7.500c-2.500-2.300-3.500-4.700-3.500-7.500s1-5.200 3.500-7.500z"/>',
  lock: '<rect x="6.500" y="11" width="11" height="8" rx="1.500"/><path d="M9 11V8.500a3 3 0 0 1 6 0V11"/>',
  warning: '<path d="M12 5 3.500 19h17zM12 10.500v4m0 2v.5"/>',
  settings: '<path d="M5 8h8m4 0h2M5 16h2m4 0h8"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  private: '<path d="M4 11h16M7 11l1.500-5h7L17 11"/><circle cx="8" cy="15.500" r="2.500"/><circle cx="16" cy="15.500" r="2.500"/><path d="M10.500 15.500h3"/>',
  window: '<rect x="4" y="5.500" width="16" height="13" rx="2"/><path d="M4 9.500h16"/>',
  up: '<path d="m7 14 5-5 5 5"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  right: '<path d="m10 7 5 5-5 5"/>',
  pin: '<path d="M9 4.500h6l-1 6 3 3.500H7l3-3.500zM12 14v6"/>',
  trash: '<path d="M5 7.500h14M9.500 7.500V5h5v2.500M7 7.500 8 19h8l1-11.500"/>',
  edit: '<path d="m5 19 .8-3.800L15.500 5.500l3 3L8.800 18.200z"/>',
  print: '<path d="M7.500 9V4.500h9V9M7.500 16H5V9h14v7h-2.500M7.500 13.500h9v6h-9z"/>',
  find: '<path d="M5 6.500h14M5 11h6m-6 4.500h5"/><circle cx="15.500" cy="14.500" r="3"/><path d="m17.800 16.800 2 2"/>',
  tab: '<path d="M4 18V8.500h2.500L8 6h5.500L15 8.500h5V18z"/>',
  palette: '<path d="M12 4.500a7.500 7.500 0 1 0 0 15c1.500 0 1.800-1 1.300-2-.6-1.300.2-2.500 1.700-2.500h2a2.500 2.500 0 0 0 2.500-2.700C19.200 7.800 16 4.500 12 4.500z"/><path d="M8 11.500v.1M10.500 8v.1M14.500 8v.1"/>',
  grip: '<path d="M9 7v.1M9 12v.1M9 17v.1M15 7v.1M15 12v.1M15 17v.1"/>',
  play: '<path d="M8 5.500v13l10.500-6.500z"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  music: '<path d="M9 17.500V6.500l9-1.500v11"/><circle cx="6.800" cy="17.500" r="2.200"/><circle cx="15.800" cy="16" r="2.200"/>',
  key: '<circle cx="8.500" cy="14.500" r="3.500"/><path d="m11 12 7.500-7.500M15.500 7.500l2.500 2.500"/>',
  clock: '<circle cx="12" cy="12" r="7.500"/><path d="M12 7.500V12l3 2"/>',
  library: '<path d="M5 5h3.500v14H5zM8.500 5H12v14H8.500zM13.500 6l3.400-.9L20 18l-3.400.9z"/>',
  hide: '<path d="M4 12s3-5.500 8-5.500 8 5.500 8 5.500-3 5.500-8 5.500S4 12 4 12zM5 19 19 5"/>',
  group: '<rect x="4" y="9" width="7" height="9" rx="1.500"/><rect x="13" y="9" width="7" height="9" rx="1.500"/><path d="M4 5.500h16"/>',
  wand: '<path d="m5 19 9.500-9.500M16 4.500v3M14.500 6h3M19 10v2.500M17.800 11.300h2.500M10 4.500v2M9 5.500h2"/>',
  check: '<path d="m6 12.500 4 4 8-9"/>',
  person: '<circle cx="12" cy="8.500" r="3.500"/><path d="M5.500 19c.6-3.600 3-5.300 6.500-5.300s5.900 1.700 6.500 5.300"/>',
  expand: '<path d="M5 9.500V5h4.500M14.500 5H19v4.500M19 14.500V19h-4.500M9.500 19H5v-4.500"/>',
  calendar: '<rect x="4.500" y="6" width="15" height="13" rx="2"/><path d="M4.500 10.500h15M8.500 4v3.500M15.500 4v3.500"/>',
  flag: '<path d="M6 20V5c3-1.500 5 1.500 8 .5 1.500-.5 2.500-.8 4-.5v8c-3-.8-4.500 1-7 .8-2-.2-3-1-5-.3"/>',
  logo: '<ellipse cx="12" cy="12" rx="9" ry="3.800" transform="rotate(35 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.800" transform="rotate(-35 12 12)"/><circle cx="12" cy="12" r="1.700" fill="currentColor"/>',
};

export const iconNames = Object.keys(PATHS);

export function icon(name, size = 18) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || PATHS.globe}</svg>`;
  return t.content.firstChild;
}

/** h('button.primary', { onclick, title }, 'Text', child) */
export function h(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = `${el.className} ${v}`.trim();
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'data') Object.assign(el.dataset, v);
    else if (k.startsWith('on') || (k in el && !['list', 'form', 'type', 'width', 'height'].includes(k))) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const call = (...args) => window.quantum.call(...args);
export const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export function setStyle(id, css) {
  let el = document.getElementById(id);
  if (!el) { el = document.createElement('style'); el.id = id; document.head.append(el); }
  if (el.textContent !== css) el.textContent = css;
}

export function favicon(src, fallback = 'globe', size = 16) {
  if (!src) return icon(fallback, size);
  const img = h('img.favicon', { src, alt: '', width: size, height: size, draggable: false });
  img.onerror = () => img.replaceWith(icon(fallback, size));
  return img;
}

export const bytes = (n) => {
  if (!n) return '0 B';
  const i = Math.min(4, Math.floor(Math.log2(n) / 10));
  return `${(n / 1024 ** i).toFixed(i && n / 1024 ** i < 100 ? 1 : 0)} ${['B', 'KB', 'MB', 'GB', 'TB'][i]}`;
};

export const timeOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function dayOf(ms) {
  const day = new Date(ms).setHours(0, 0, 0, 0);
  const diff = Math.round((new Date().setHours(0, 0, 0, 0) - day) / 864e5);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

let noteTimer;
/** Short message at the bottom of a quantum:// page. */
export function note(text, bad = false) {
  document.querySelector('.note')?.remove();
  document.body.append(h('div.note', { class: bad ? 'bad' : '', role: 'status' }, text));
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => document.querySelector('.note')?.remove(), bad ? 6000 : 2600);
}

/** Run something and show its error to the user if it fails. */
export const attempt = async (fn) => { try { return await fn(); } catch (err) { note(err.message, true); return undefined; } };

/** Modal built on <dialog>. Resolves with the value passed to close(), or null when dismissed. */
export function modal(build) {
  return new Promise((resolve) => {
    let value = null;
    const dlg = h('dialog.modal');
    const close = (v) => { value = v; dlg.close(); };
    dlg.append(...[build(close)].flat());
    dlg.addEventListener('close', () => { dlg.remove(); resolve(value); });
    dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) dlg.close(); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

export const confirmBox = (title, text, ok = 'OK', danger = false) => modal((close) => [
  h('h2', null, title), typeof text === 'string' ? h('p', null, text) : text,
  h('div.actions', null, h('button', { onclick: () => close(false) }, 'Cancel'), h(`button.${danger ? 'danger' : 'primary'}`, { onclick: () => close(true) }, ok)),
]);

export const promptBox = (title, fields, ok = 'Save') => modal((close) => {
  const inputs = fields.map((f) => h('input', { type: f.type || 'text', value: f.value || '', placeholder: f.placeholder || '', autofocus: f === fields[0] }));
  return h('form', { onsubmit: (e) => { e.preventDefault(); close(inputs.map((i) => i.value.trim())); } },
    h('h2', null, title), fields.map((f, i) => h('label.field', null, h('span', null, f.label), inputs[i])),
    h('div.actions', null, h('button', { type: 'button', onclick: () => close(null) }, 'Cancel'), h('button.primary', { type: 'submit' }, ok)));
});

/** Start a quantum:// page: apply the theme now and whenever it changes. */
export async function startPage(onInit) {
  const apply = (data) => { setStyle('theme', data.themeCss); document.documentElement.classList.toggle('still', !data.settings.appearance.animations); onInit?.(data); };
  window.quantum.on('init', apply);
  const data = await call('init');
  apply(data);
  return data;
}
