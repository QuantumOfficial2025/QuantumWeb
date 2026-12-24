quantum.panels.add({ id: 'palette', title: 'Page palette', icon: '🎨', page: 'panel.html' });
quantum.toolbar.addButton({ id: 'palette', title: 'Colors and fonts on this page', icon: '🎨' }, () => quantum.panels.open('palette'));
quantum.commands.register({ id: 'open', title: 'Show colors and fonts on this page' }, () => quantum.panels.open('palette'));
