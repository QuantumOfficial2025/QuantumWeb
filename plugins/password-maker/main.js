quantum.panels.add({ id: 'maker', title: 'Password maker', icon: '🎲', page: 'panel.html' });
quantum.commands.register({ id: 'open', title: 'Make a password' }, () => quantum.panels.open('maker'));
