'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = async (method, ...args) => {
  const { value, error } = await ipcRenderer.invoke('plugin', method, args);
  if (error) throw new Error(error);
  return value;
};

const handlers = { commands: new Map(), buttons: new Map(), menus: new Map(), keywords: new Map(), widgets: new Map() };
const listeners = new Map(); // event -> Set of callbacks

ipcRenderer.on('plugin-event', async (_e, event, data) => {
  if (event === 'command') return handlers.commands.get(data.id)?.();
  if (event === 'button') return handlers.buttons.get(data.id)?.();
  if (event === 'widget') return handlers.widgets.get(data.id)?.(data.action);
  if (event === 'menu') return handlers.menus.get(data.id)?.(data);
  if (event === 'omnibox') {
    let result = [];
    try { result = await handlers.keywords.get(data.keyword)?.(data.text); } catch (err) { console.error(err); }
    return ipcRenderer.send('plugin-reply', data.replyId, result || []);
  }
  for (const fn of listeners.get(event) || []) fn(data);
});

const on = (event, fn) => { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(fn); };
const register = (map, method) => (def, fn) => { map.set(String(def?.id), fn); return call(method, def); };

contextBridge.exposeInMainWorld('quantum', {
  commands: { register: register(handlers.commands, 'commands.register') },
  toolbar: {
    addButton: register(handlers.buttons, 'toolbar.addButton'),
    update: (id, patch) => call('toolbar.update', id, patch),
    remove: (id) => call('toolbar.remove', id),
  },
  panels: { add: (def) => call('panels.add', def), open: (id) => call('panels.open', id) },
  widgets: { set: register(handlers.widgets, 'widgets.set'), remove: (id) => call('widgets.remove', id) },
  menus: { add: register(handlers.menus, 'menus.add') },
  omnibox: { register: (def, fn) => { handlers.keywords.set(String(def?.keyword), fn); return call('omnibox.register', def); } },
  tabs: {
    query: () => call('tabs.query'), active: () => call('tabs.active'), create: (o) => call('tabs.create', o), update: (id, o) => call('tabs.update', id, o),
    close: (id) => call('tabs.close', id), activate: (id) => call('tabs.activate', id), move: (id, index) => call('tabs.move', id, index),
    reload: (id) => call('tabs.reload', id), sleep: (id) => call('tabs.sleep', id),
    group: (ids, o) => call('tabs.group', ids, o), readLater: (id) => call('tabs.readLater', id),
    onCreated: (fn) => on('tab-created', fn), onUpdated: (fn) => on('tab-updated', fn), onActivated: (fn) => on('tab-activated', fn), onClosed: (fn) => on('tab-closed', fn),
  },
  pages: { run: (code, tabId) => call('pages.run', code, tabId), insertCSS: (css, tabId) => call('pages.insertCSS', css, tabId) },
  storage: { get: (key) => call('storage.get', key), set: (key, value) => call('storage.set', key, value), remove: (key) => call('storage.remove', key) },
  settings: { get: () => call('settings.get'), onChanged: (fn) => on('settings', fn) },
  bookmarks: { list: () => call('bookmarks.list'), add: (b) => call('bookmarks.add', b) },
  history: { search: (text, limit) => call('history.search', text, limit) },
  theme: { list: () => call('theme.list'), get: () => call('theme.get'), set: (id) => call('theme.set', id) },
  notifications: { show: (n) => call('notifications.show', n) },
  clipboard: { write: (text) => call('clipboard.write', text) },
  ui: { toast: (text) => call('ui.toast', text) },
  runtime: { broadcast: (message) => call('runtime.broadcast', message), onMessage: (fn) => on('message', fn) },
});
