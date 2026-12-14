// Shell preload (S0). Sandboxed: it cannot load local files, so it asks main once for the
// channels this page may use and exposes exactly those as window.launcher.
//
//   launcher.<namespace>.<method>(...args)   invoke and send channels, e.g. launcher.tabs.open({...})
//   launcher.on('<event channel>', cb)       returns an unsubscribe function
//   launcher.role                            'shell'
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const BOOTSTRAP_CHANNEL = 'contract:bootstrap'; // keep in step with shared/contract.js

const boot = ipcRenderer.sendSync(BOOTSTRAP_CHANNEL) || { role: null, channels: [] };
const api = { role: boot.role };
const events = new Set();

for (const { name, kind } of boot.channels) {
  if (kind === 'event') {
    events.add(name);
    continue;
  }
  const [ns, method] = name.split(':');
  api[ns] = api[ns] || {};
  api[ns][method] =
    kind === 'invoke' ? (...args) => ipcRenderer.invoke(name, ...args) : (...args) => ipcRenderer.send(name, ...args);
}

api.on = (channel, cb) => {
  if (!events.has(channel)) throw new Error('[INVALID] not an event channel: ' + channel);
  if (typeof cb !== 'function') throw new Error('[INVALID] callback required');
  const listener = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

for (const ns of Object.keys(api)) if (api[ns] && typeof api[ns] === 'object') Object.freeze(api[ns]);
contextBridge.exposeInMainWorld('launcher', Object.freeze(api));
