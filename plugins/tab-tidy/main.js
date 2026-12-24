const { tabs, commands, ui, clipboard, settings } = quantum;
const plural = (n) => `${n} tab${n === 1 ? '' : 's'}`;
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const normal = (url) => url.replace(/#.*$/, '').replace(/\/$/, '');

/** Tabs that share the active tab's window and workspace. */
async function nearby() {
  const all = await tabs.query();
  const now = await tabs.active();
  return now ? all.filter((t) => t.windowId === now.windowId && t.workspace === now.workspace) : [];
}

commands.register({ id: 'dedupe', title: 'Close duplicate tabs' }, async () => {
  const seen = new Map();
  const extra = [];
  // Keep the active or pinned copy when there is one.
  for (const t of (await nearby()).sort((a, b) => (b.active - a.active) || (b.pinned - a.pinned))) {
    if (seen.has(normal(t.url))) extra.push(t); else seen.set(normal(t.url), t);
  }
  const closing = extra.filter((t) => !t.pinned);
  for (const t of closing) await tabs.close(t.id);
  ui.toast(closing.length ? `Closed ${plural(closing.length)}` : 'No duplicates');
});

commands.register({ id: 'sort', title: 'Sort tabs by site' }, async () => {
  const list = (await nearby()).filter((t) => !t.pinned);
  if (!list.length) return;
  const first = Math.min(...list.map((t) => t.index));
  const sorted = [...list].sort((a, b) => host(a.url).localeCompare(host(b.url)) || a.title.localeCompare(b.title));
  for (let i = 0; i < sorted.length; i++) await tabs.move(sorted[i].id, first + i);
  ui.toast(`Sorted ${plural(sorted.length)}`);
});

commands.register({ id: 'copy', title: 'Copy all tabs as a list' }, async () => {
  const list = (await nearby()).filter((t) => /^https?:/.test(t.url));
  await clipboard.write(list.map((t) => `- [${t.title.replace(/[[\]]/g, '')}](${t.url})`).join('\n'));
  ui.toast(`Copied ${plural(list.length)}`);
});

tabs.onCreated(async () => {
  const { warnAt } = await settings.get();
  if (warnAt > 0 && (await tabs.query()).length === Number(warnAt)) ui.toast(`You have ${warnAt} tabs open. Ctrl+K, then "tidy" can help.`);
});
