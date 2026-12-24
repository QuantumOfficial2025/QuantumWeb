const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

// A dot on the button shows that the current site has a note.
async function mark() {
  const tab = await quantum.tabs.active();
  const note = tab && await quantum.storage.get(host(tab.url));
  quantum.toolbar.update('notes', { badge: note ? '•' : '' });
}

quantum.panels.add({ id: 'notes', title: 'Page notes', icon: '📝', page: 'panel.html' });
quantum.commands.register({ id: 'open', title: 'Open notes for this site', shortcut: 'Alt+N' }, () => quantum.panels.open('notes'));
await quantum.toolbar.addButton({ id: 'notes', title: 'Notes for this site', icon: '📝' }, () => quantum.panels.open('notes'));

quantum.menus.add({ id: 'save', title: 'Add selection to page notes', context: 'selection' }, async ({ selection, pageUrl }) => {
  const key = host(pageUrl);
  const old = await quantum.storage.get(key);
  await quantum.storage.set(key, `${old ? `${old}\n\n` : ''}${selection}`);
  quantum.runtime.broadcast('changed');
  quantum.ui.toast('Added to page notes');
});

quantum.tabs.onActivated(mark);
quantum.tabs.onUpdated(mark);
quantum.runtime.onMessage(mark);
mark();
