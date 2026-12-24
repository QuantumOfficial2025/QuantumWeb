let phase = 'off'; // off | work | rest
let endsAt = 0;

const draw = () => {
  const left = Math.ceil((endsAt - Date.now()) / 60000);
  quantum.toolbar.update('timer', phase === 'off'
    ? { icon: '⏳', badge: '', title: 'Start a focus session' }
    : { icon: phase === 'work' ? '🎯' : '☕', badge: String(left), title: `${phase === 'work' ? 'Working' : 'Break'}: ${left} min left. Click to stop.` });
};

async function start(next) {
  const cfg = await quantum.settings.get();
  phase = next;
  endsAt = Date.now() + (next === 'work' ? cfg.work : cfg.rest) * 60000;
  draw();
}

function stop() {
  phase = 'off';
  draw();
  quantum.ui.toast('Focus session stopped');
}

const toggle = async () => {
  if (phase !== 'off') return stop();
  await start('work');
  quantum.ui.toast('Focus session started');
};

await quantum.toolbar.addButton({ id: 'timer', icon: '⏳', title: 'Start a focus session' }, toggle);
quantum.commands.register({ id: 'toggle', title: 'Start or stop focus session' }, toggle);

setInterval(async () => {
  if (phase === 'off') return;
  if (Date.now() < endsAt) return draw();
  const done = phase;
  await start(done === 'work' ? 'rest' : 'work');
  quantum.notifications.show(done === 'work' ? { title: 'Time for a break', body: 'Nice work. Step away for a bit.' } : { title: 'Break is over', body: 'Back to it.' });
}, 5000);

async function guard({ id, url }) {
  if (phase !== 'work') return;
  const { sites } = await quantum.settings.get();
  const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
  const blocked = sites.split(/\s+/).map((s) => s.trim().replace(/^www\./, '')).filter(Boolean).some((s) => host === s || host.endsWith(`.${s}`));
  if (!blocked) return;
  await quantum.tabs.close(id);
  quantum.ui.toast(`${host} is closed until your break`);
}
quantum.tabs.onUpdated(guard);
quantum.tabs.onActivated(guard);
