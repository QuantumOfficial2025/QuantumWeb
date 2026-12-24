const COUNT = `(() => {
  const root = document.querySelector('article, main, [role=main]') || document.body;
  const text = [...root.querySelectorAll('p, li, h1, h2, h3, blockquote')].map((e) => e.textContent.trim()).join(' ');
  return { words: text.split(/\\s+/).filter(Boolean).length, headings: root.querySelectorAll('h1, h2, h3').length };
})()`;

let last = null;
let timer;

async function measure() {
  last = null;
  const tab = await quantum.tabs.active();
  if (!tab || !/^https?:/.test(tab.url)) return quantum.toolbar.update('time', { badge: '', title: 'Reading time' });
  try {
    const { speed } = await quantum.settings.get();
    const got = await quantum.pages.run(COUNT, tab.id);
    last = { ...got, minutes: Math.max(1, Math.round(got.words / speed)) };
    quantum.toolbar.update('time', { badge: got.words > 200 ? `${last.minutes}m` : '', title: `${got.words.toLocaleString()} words` });
  } catch { quantum.toolbar.update('time', { badge: '', title: 'Reading time' }); }
}

const soon = () => { clearTimeout(timer); timer = setTimeout(measure, 900); };
await quantum.toolbar.addButton({ id: 'time', icon: '📖', title: 'Reading time' }, async () => {
  await measure();
  quantum.ui.toast(last ? `${last.minutes} min read, ${last.words.toLocaleString()} words, ${last.headings} headings` : 'Nothing to read here');
});
quantum.tabs.onActivated(soon);
quantum.tabs.onUpdated(soon);
soon();
