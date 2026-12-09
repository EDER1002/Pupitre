'use strict';
// Puente seguro entre la interfaz y el proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...args) => ipcRenderer.invoke(ch, ...args);
const listen = (ch) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(ch, fn);
  return () => ipcRenderer.removeListener(ch, fn);
};

contextBridge.exposeInMainWorld('pupitre', {
  getState: () => invoke('state:get'),
  onState: listen('state'),
  onToast: listen('toast'),

  saveTask: (task) => invoke('task:save', task),
  moveTask: (id, column, index) => invoke('task:move', id, column, index),
  deleteTask: (id) => invoke('task:delete', id),
  restoreTask: (task) => invoke('task:restore', task),
  taskCalendar: (id, on) => invoke('task:calendar', id, on),
  saveColumns: (cols) => invoke('columns:save', cols),
  deleteExamples: () => invoke('examples:delete'),
  saveSettings: (patch) => invoke('settings:save', patch),
  saveImage: (type, bytes) => invoke('images:save', { type, bytes }),

  secretsStatus: () => invoke('secrets:status'),

  claude: {
    setKey: (key) => invoke('claude:setKey', key),
    test: () => invoke('claude:test'),
    send: (text) => invoke('claude:send', text),
    stop: () => invoke('claude:stop'),
    reset: () => invoke('claude:reset'),
    onEvent: listen('claude:event'),
  },

  ai: {
    setKey: (provider, key) => invoke('ai:setKey', provider, key),
    test: (provider) => invoke('ai:test', provider),
    models: () => invoke('ai:models'),
  },

  google: {
    setClient: (id, secret) => invoke('google:setClient', id, secret),
    connect: () => invoke('google:connect'),
    cancel: () => invoke('google:cancel'),
    disconnect: () => invoke('google:disconnect'),
  },
  calendar: {
    list: (from, to) => invoke('calendar:list', from, to),
    create: (evt) => invoke('calendar:create', evt),
    remove: (id) => invoke('calendar:delete', id),
  },

  vault: {
    pick: () => invoke('vault:pick'),
    status: () => invoke('vault:status'),
    sync: () => invoke('vault:sync'),
  },
  notes: {
    search: (q) => invoke('notes:search', q),
    read: (rel) => invoke('notes:read', rel),
    resolve: (target) => invoke('notes:resolve', target),
    create: (title, content) => invoke('notes:create', title, content),
    open: (rel) => invoke('notes:open', rel),
  },

  openExternal: (url) => invoke('open:external', url),
  ytmLogout: () => invoke('ytm:logout'),
});
