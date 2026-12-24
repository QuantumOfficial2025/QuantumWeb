const key = (back = 0) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Days in a row up to today. Today not being ticked yet does not break a streak. */
function streak(days) {
  const has = new Set(days);
  let n = 0;
  for (let back = has.has(key()) ? 0 : 1; has.has(key(back)); back++) n++;
  return n;
}

async function draw() {
  const { habits } = await quantum.settings.get();
  const done = (await quantum.storage.get('done')) || {};
  const list = String(habits).split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 12);
  const ticked = list.filter((name) => done[name]?.includes(key())).length;
  quantum.widgets.set({
    id: 'today', title: 'Habits', note: list.length ? `${ticked} of ${list.length} today` : 'Add your habits in Studio > Plugins > Habits.',
    rows: list.map((name) => { const on = !!done[name]?.includes(key()); const run = streak(done[name] || []); return { icon: on ? '✅' : '⬜', text: name, sub: run > 1 ? `${run} days` : '', action: name, done: on }; }),
  }, async (name) => {
    const all = (await quantum.storage.get('done')) || {};
    const days = all[name] || [];
    all[name] = days.includes(key()) ? days.filter((d) => d !== key()) : [...days, key()].slice(-400);
    await quantum.storage.set('done', all);
    draw();
  });
}

let day = key();
setInterval(() => { if (key() !== day) { day = key(); draw(); } }, 60_000);
quantum.settings.onChanged(draw);
draw();
