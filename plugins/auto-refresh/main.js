const running = new Map(); // tab id -> time of the next reload

async function draw() {
  const tab = await quantum.tabs.active();
  const at = tab && running.get(tab.id);
  quantum.toolbar.update('go', at ? { badge: String(Math.max(0, Math.ceil((at - Date.now()) / 1000))), title: 'Stop reloading this tab' } : { badge: '', title: 'Reload this tab again and again' });
}

async function toggle() {
  const tab = await quantum.tabs.active();
  if (!tab) return;
  const { seconds } = await quantum.settings.get();
  if (running.delete(tab.id)) quantum.ui.toast('Stopped reloading this tab');
  else { running.set(tab.id, Date.now() + seconds * 1000); quantum.ui.toast(`Reloading this tab every ${seconds} seconds`); }
  draw();
}

await quantum.toolbar.addButton({ id: 'go', icon: '🔁', title: 'Reload this tab again and again' }, toggle);
quantum.commands.register({ id: 'toggle', title: 'Start or stop reloading this tab' }, toggle);
quantum.tabs.onClosed(({ id }) => running.delete(id));
quantum.tabs.onActivated(draw);
setInterval(async () => {
  if (!running.size) return;
  const { seconds } = await quantum.settings.get();
  for (const [id, at] of running) {
    if (Date.now() < at) continue;
    running.set(id, Date.now() + seconds * 1000);
    try { await quantum.tabs.reload(id); } catch { running.delete(id); }
  }
  draw();
}, 1000);
