'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = ['state', 'init', 'changed', 'toast', 'ask', 'ask-cancel', 'focus-ui', 'page-focused', 'ui-css'];

contextBridge.exposeInMainWorld('quantum', {
  call: async (method, ...args) => {
    const { value, error } = await ipcRenderer.invoke('api', method, args);
    if (error) throw new Error(error);
    return value;
  },
  on: (channel, fn) => { if (CHANNELS.includes(channel)) ipcRenderer.on(channel, (_e, data) => fn(data)); },
});
