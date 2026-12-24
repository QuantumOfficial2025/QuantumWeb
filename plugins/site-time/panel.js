const period = document.querySelector('select');
const total = document.querySelector('#total');
const list = document.querySelector('#list');
const time = (s) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);

async function show() {
  const days = (await quantum.storage.get('days')) || {};
  const start = new Date();
  start.setDate(start.getDate() - Number(period.value) + 1);
  const from = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  const sum = {};
  for (const [day, sites] of Object.entries(days)) if (day >= from) for (const [site, s] of Object.entries(sites)) sum[site] = (sum[site] || 0) + s;
  const rows = Object.entries(sum).sort((a, b) => b[1] - a[1]);
  total.textContent = time(rows.reduce((n, [, s]) => n + s, 0));
  if (!rows.length) { const p = document.createElement('p'); p.textContent = 'Nothing yet. Sites show up here a few seconds after you open them.'; list.replaceChildren(p); return; }
  list.replaceChildren(...rows.slice(0, 40).map(([site, s]) => {
    const row = document.createElement('div');
    row.className = 'row';
    const text = document.createElement('div');
    for (const t of [site, time(s)]) { const span = document.createElement('span'); span.textContent = t; text.append(span); }
    const bar = document.createElement('i');
    bar.style.width = `${(s / rows[0][1]) * 100}%`;
    row.append(text, bar);
    return row;
  }));
}
period.addEventListener('change', show);
quantum.runtime.onMessage(show);
show();
