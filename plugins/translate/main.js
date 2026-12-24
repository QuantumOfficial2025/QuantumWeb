const open = async (path, extra) => {
  const { to } = await quantum.settings.get();
  return quantum.tabs.create({ url: `https://translate.google.com/${path}?sl=auto&tl=${to}&${extra}` });
};
const page = (url) => (/^https?:/.test(url || '') ? open('translate', `u=${encodeURIComponent(url)}`) : quantum.ui.toast('This works on web pages only.'));

quantum.menus.add({ id: 'text', title: 'Translate selection', context: 'selection' }, ({ selection }) => open('', `op=translate&text=${encodeURIComponent(selection.slice(0, 3000))}`));
quantum.menus.add({ id: 'page', title: 'Translate this page', context: 'page' }, ({ pageUrl }) => page(pageUrl));
quantum.commands.register({ id: 'page', title: 'Translate this page' }, async () => page((await quantum.tabs.active())?.url));
