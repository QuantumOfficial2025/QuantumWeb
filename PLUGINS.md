# Making plugins and mods

**Mod or plugin?** A mod is a bit of CSS or JavaScript that changes how something looks or acts. A plugin adds a feature: a button, a sidebar panel, a command. Start with a mod if it is enough.

## Mods

The quickest way is **Studio > Mods > New mod**. On disk a mod is a folder in your profile's `mods` folder:

```
my-mod/
  mod.json
  style.css    optional
  script.js    optional
```

```json
{
  "name": "Big text",
  "description": "Larger text on example.com",
  "type": "site",
  "matches": ["*://*.example.com/*"],
  "runAt": "end",
  "world": "isolated",
  "options": [
    { "key": "size", "label": "Size", "type": "range", "min": 12, "max": 30, "default": 18, "unit": "px" }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `type` | `site` for web pages, `ui` for the browser window |
| `matches` | Address patterns, like Chrome's match patterns |
| `runAt` | `start` runs before the page's own scripts, `end` when the page is ready |
| `world` | `isolated` keeps your script apart from the page's; `main` shares its variables |
| `options` | Controls shown in Studio: `range`, `color`, `toggle`, `select`, `text`, `number` |

Options become CSS variables (`var(--size)`) and, in scripts, `mod.values.size`.

For `ui` mods, useful selectors are `.tab`, `.tab.active`, `.tabstrip`, `.toolbar`, `.omni`, `.bookbar`, `.sidebar` and `.pop`. Theme colors are `var(--bg)`, `--surface`, `--raised`, `--text`, `--muted`, `--accent`, `--accent2` and `--border`. Scripts in `ui` mods stay off until you allow them at the bottom of the Mods page, because they can control the whole browser.

Imported `.user.js` files may use `GM_addStyle`, `GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_setClipboard`, `GM_openInTab` and `GM_log`. `@require` and `GM_xmlhttpRequest` are not supported. Imported `.user.css` files (Stylus) may use `@var` options and `@-moz-document` with `domain`, `url-prefix` and `url`; Less and Stylus code is not supported.

## Plugins

**Studio > Plugins > Create plugin** writes a working one and opens its folder. Edit `main.js`, then press the reload button in Studio. The `<>` button shows its log.

```json
{
  "id": "my-plugin",
  "name": "My plugin",
  "version": "1.0.0",
  "description": "What it does",
  "icon": "🧪",
  "main": "main.js",
  "permissions": ["tabs", "pages", "network"],
  "hosts": ["https://*.example.com/*"],
  "network": ["https://api.example.com"],
  "settings": [
    { "key": "greeting", "label": "Greeting", "type": "text", "default": "Hello" }
  ]
}
```

`settings` are drawn for you in Studio. Types: `text`, `number`, `toggle`, `select`, `color`, `range`, `list`.

`main.js` is a JavaScript module that runs in the background for as long as the plugin is on. It has normal web APIs, no Node.js, and a global `quantum` object. Every call returns a promise.

### Always available

```js
quantum.commands.register({ id, title, shortcut: 'Alt+J' }, () => {});
quantum.toolbar.addButton({ id, icon: '🧪', title, badge }, () => {});
quantum.toolbar.update(id, { icon, title, badge });
quantum.toolbar.remove(id);
quantum.panels.add({ id, title, icon, page: 'panel.html' });  // the page can use quantum.* too
quantum.panels.open(id);
quantum.menus.add({ id, title, context: 'page' }, (info) => {});  // page, selection, link or image
quantum.omnibox.register({ keyword: 'hi', title }, async (text) => [{ title, subtitle, url, copy }]);
quantum.widgets.set({ id, title, icon, value, note, rows: [{ text, sub, icon, url, action, done }] }, (action) => {});  // a card on the new tab page
quantum.widgets.remove(id);
quantum.ui.toast('Done');
quantum.settings.get();
quantum.settings.onChanged((values) => {});
quantum.storage.get(key);  quantum.storage.set(key, value);  quantum.storage.remove(key);  // 5 MB
quantum.runtime.broadcast(message);  quantum.runtime.onMessage((message) => {});  // background and panel
```

Call `widgets.set` again with the same id to change a card. A row with a `url` is a link; a row with an `action` is a button, and your function gets that text when it is pressed.

Menu handlers get `{ selection, linkUrl, imageUrl, pageUrl, tabId }`. Panel pages can use the theme's CSS variables.

### With a permission

| Permission | Calls |
| --- | --- |
| `tabs` | `tabs.query()`, `active()`, `create({ url, active })`, `update(id, { url, pinned, muted })`, `close(id)`, `activate(id)`, `move(id, index)`, `reload(id)`, `sleep(id)`, `group(ids, { name, color })`, `readLater(id)`, and the events `onCreated`, `onUpdated`, `onActivated`, `onClosed` |
| `pages` | `pages.run(code, tabId)` returns the result, `pages.insertCSS(css, tabId)`. Only on addresses in `hosts` |
| `network` | `fetch()` to the servers in `network`. They must allow cross-origin requests |
| `bookmarks` | `bookmarks.list()`, `bookmarks.add({ title, url })` |
| `history` | `history.search(text, limit)` |
| `theme` | `theme.list()`, `theme.get()`, `theme.set(id)` |
| `notifications` | `notifications.show({ title, body })` |
| `clipboard` | `clipboard.write(text)` |

Plugins never see private windows. The bundled plugins in `plugins/` are short and make good examples: `page-notes` has a panel, `dev-toolkit` an address bar keyword, `focus-timer` settings and a badge, `habits` a widget you can click, `weather` a widget with data from the internet, `read-aloud` a selection menu, `site-time` storage shared by a background script and a panel.

A tab is `{ id, url, title, group, windowFocused, ... }`. `group` is the id of its tab group, or empty.
