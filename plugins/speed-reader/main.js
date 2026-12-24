quantum.panels.add({ id: 'reader', title: 'Speed reader', icon: '⚡', page: 'panel.html' });
quantum.commands.register({ id: 'open', title: 'Speed read this page' }, () => quantum.panels.open('reader'));
