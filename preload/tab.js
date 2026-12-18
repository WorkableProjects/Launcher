// Preload for app tabs (S3). Sandboxed, exposes nothing to the page: no contextBridge, no globals.
// It reports the watched storage keys to main over vault:capture so the vault can keep a copy.
'use strict';
/* global window, document */

const { ipcRenderer, contextBridge } = require('electron');

contextBridge.exposeInMainWorld('__launcherPrompt', (message, defaultValue = '') =>
  ipcRenderer.sendSync('tab:prompt', { message: String(message || ''), defaultValue: String(defaultValue || '') }));

// Keep in step with VAULT_TARGETS in shared/contract.js (a sandboxed preload cannot load that file).
// test/s3-preload.test.js fails if the two lists differ.
const WATCHED = [{ area: 'session', key: 'cw:adminKey' }];

const last = new Map();

function read(area, key) {
  try {
    const store = area === 'local' ? window.localStorage : window.sessionStorage;
    const v = store.getItem(key);
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

function check(force) {
  for (const { area, key } of WATCHED) {
    const slot = area + '|' + key;
    const value = read(area, key);
    if (!force && last.has(slot) && last.get(slot) === value) continue;
    last.set(slot, value);
    try {
      ipcRenderer.send('vault:capture', { area, key, value });
    } catch {
      // main not listening: nothing to do
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  check(true);
  setInterval(() => check(false), 1000);
});
document.addEventListener('visibilitychange', () => check(false));
window.addEventListener('pagehide', () => check(false));
