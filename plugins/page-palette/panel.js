const site = document.querySelector('#site');
const colors = document.querySelector('#colors');
const fonts = document.querySelector('#fonts');

const SCAN = `(() => {
  const colors = {}; const fonts = {};
  const add = (map, key, n) => { if (key) map[key] = (map[key] || 0) + n; };
  for (const el of [...document.querySelectorAll('body, body *')].slice(0, 4000)) {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const s = getComputedStyle(el);
    add(colors, s.backgroundColor, Math.sqrt(box.width * box.height));
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) { add(colors, s.color, 60); add(fonts, s.fontFamily.split(',')[0].replace(/["']/g, ''), 1); }
  }
  const top = (map, n) => Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
  return { colors: top(colors, 40), fonts: top(fonts, 8) };
})()`;

const hex = (css) => {
  const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(css);
  return m && m[4] !== '0' ? `#${m.slice(1, 4).map((v) => Number(v).toString(16).padStart(2, '0')).join('')}` : '';
};

async function show() {
  const tab = await quantum.tabs.active();
  try {
    if (!tab || tab.loading) return;
    const found = await quantum.pages.run(SCAN, tab.id);
    site.textContent = new URL(tab.url).hostname;
    colors.replaceChildren(...[...new Set(found.colors.map(hex).filter(Boolean))].slice(0, 24).map((c) => {
      const b = document.createElement('button');
      const swatch = document.createElement('i');
      swatch.style.background = c;
      b.append(swatch, c);
      b.onclick = async () => { await quantum.clipboard.write(c); quantum.ui.toast(`Copied ${c}`); };
      return b;
    }));
    fonts.replaceChildren(...found.fonts.map((f) => { const d = document.createElement('div'); d.textContent = f; d.style.fontFamily = `"${f}"`; return d; }));
  } catch {
    site.textContent = 'Open a web page to see its colors and fonts.';
    colors.replaceChildren();
    fonts.replaceChildren();
  }
}

let timer;
const soon = () => { clearTimeout(timer); timer = setTimeout(show, 700); };
quantum.tabs.onActivated(show);
quantum.tabs.onUpdated(soon);
show();
