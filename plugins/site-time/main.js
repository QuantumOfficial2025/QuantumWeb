const STEP = 5; // seconds between samples
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const host = (url) => { try { const u = new URL(url); return u.protocol.startsWith('http') ? u.hostname.replace(/^www\./, '') : ''; } catch { return ''; } };

quantum.panels.add({ id: 'time', title: 'Time on sites', icon: '📊', page: 'panel.html' });
quantum.commands.register({ id: 'open', title: 'Show time spent on sites' }, () => quantum.panels.open('time'));

setInterval(async () => {
  const tab = await quantum.tabs.active();
  const site = tab?.windowFocused ? host(tab.url) : '';
  if (!site) return;
  const day = today();
  const all = (await quantum.storage.get('days')) || {};
  all[day] ||= {};
  const before = all[day][site] || 0;
  all[day][site] = before + STEP;
  for (const old of Object.keys(all).sort().slice(0, -30)) delete all[old];
  await quantum.storage.set('days', all);
  quantum.runtime.broadcast('time');
  const limit = Number((await quantum.settings.get()).limit) * 60;
  if (limit > 0 && before < limit && before + STEP >= limit) quantum.ui.toast(`You have spent ${limit / 60} minutes on ${site} today`);
}, STEP * 1000);
