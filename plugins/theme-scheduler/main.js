let applied = '';

// Only acts when day turns to night (or back), so a theme you pick by hand stays until then.
async function check(force) {
  const cfg = await quantum.settings.get();
  const hour = new Date().getHours();
  const part = hour >= cfg.from && hour < cfg.to ? 'day' : 'night';
  if (part === applied && !force) return;
  applied = part;
  const wanted = String(cfg[part]).trim().toLowerCase();
  const theme = (await quantum.theme.list()).find((t) => t.name.toLowerCase() === wanted || t.id === wanted);
  if (!theme) return quantum.ui.toast(`Theme Scheduler: there is no theme called "${cfg[part]}"`);
  if (theme.id !== await quantum.theme.get()) await quantum.theme.set(theme.id);
}

quantum.settings.onChanged(() => check(true));
setInterval(check, 60000, false);
check(false);
