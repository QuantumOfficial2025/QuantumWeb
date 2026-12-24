const add = async (text, from) => {
  const items = (await quantum.storage.get('items')) || [];
  await quantum.storage.set('items', [{ id: crypto.randomUUID(), text, from, time: Date.now() }, ...items].slice(0, 500));
  quantum.runtime.broadcast('changed');
  quantum.ui.toast('Saved to snippets');
};
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

quantum.panels.add({ id: 'list', title: 'Snippets', icon: '📌', page: 'panel.html' });
quantum.menus.add({ id: 'text', title: 'Save to snippets', context: 'selection' }, ({ selection, pageUrl }) => add(selection, host(pageUrl)));
quantum.menus.add({ id: 'link', title: 'Save link to snippets', context: 'link' }, ({ linkUrl, pageUrl }) => add(linkUrl, host(pageUrl)));
quantum.commands.register({ id: 'open', title: 'Open snippets', shortcut: 'Alt+S' }, () => quantum.panels.open('list'));
