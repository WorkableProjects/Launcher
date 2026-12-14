// Secrets, vault and saved data (S3). Wires the pure modules to Electron and the IPC channels.
'use strict';

const { createSecrets } = require('./secrets');
const { createVault } = require('./vault');
const { createData } = require('./data');

let secretsApi = null;

function notReady() {
  return new Error('[FAILED] secrets not ready');
}

// Published as ctx.services.get('secrets'); valid once register() has run.
const services = {
  get: (name) => (secretsApi ? secretsApi.get(name) : Promise.reject(notReady())),
  set: (name, value) => (secretsApi ? secretsApi.set(name, value) : Promise.reject(notReady())),
  delete: (name) => (secretsApi ? secretsApi.delete(name) : Promise.reject(notReady())),
  has: (name) => (secretsApi ? secretsApi.has(name) : Promise.reject(notReady())),
};

function register(ctx) {
  const { safeStorage, dialog, app } = require('electron');
  const fs = require('node:fs');
  const C = ctx.contract;

  let logged = false;
  const crypto = {
    isEncryptionAvailable: () => {
      const ok = safeStorage.isEncryptionAvailable();
      if (ok && !logged && process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
        logged = true;
        ctx.log('safeStorage backend:', safeStorage.getSelectedStorageBackend());
      }
      return ok;
    },
    encryptString: (s) => safeStorage.encryptString(s),
    decryptString: (b) => safeStorage.decryptString(b),
  };

  secretsApi = createSecrets({
    store: ctx.store,
    crypto,
    secretOwner: C.secretOwner,
    rendererSecrets: C.RENDERER_SECRETS,
  });

  const vault = createVault({
    store: ctx.store,
    crypto,
    targets: C.VAULT_TARGETS,
    emit: (channel, payload) => ctx.emit(channel, payload),
    log: ctx.log,
  });

  const data = createData({
    userDataDir: app.getPath('userData'),
    fs,
    contract: C,
    vault,
    secrets: secretsApi,
    forRepo: (repo) => {
      const sessions = ctx.services.get('sessions');
      if (!sessions) throw new Error('[FAILED] sessions not available');
      return sessions.forRepo(repo);
    },
    dialog,
    getWindow: () => ctx.getMainWindow(),
    now: () => new Date().toISOString(),
  });

  // Secrets: the shell may check, set and delete any valid name, and read back only RENDERER_SECRETS.
  ctx.handle('secrets:has', (meta, name) => secretsApi.has(name));
  ctx.handle('secrets:get', (meta, name) => secretsApi.getForRenderer(name));
  // The shell may set or delete only RENDERER_WRITABLE_SECRETS; main modules use the service (S9).
  const writable = (name) => {
    if (!ctx.contract.RENDERER_WRITABLE_SECRETS.includes(name)) throw new Error('[FORBIDDEN] the app page may not change ' + String(name).split(':')[0]);
  };
  ctx.handle('secrets:set', (meta, name, value) => {
    writable(name);
    return secretsApi.set(name, value);
  });
  ctx.handle('secrets:delete', (meta, name) => {
    writable(name);
    return secretsApi.delete(name);
  });

  // Vault
  ctx.on('vault:capture', (meta, payload) => vault.capture(meta, payload));
  ctx.handle('vault:list', () => vault.list());
  ctx.handle('vault:restore', (meta, args) => vault.restore(args));
  ctx.handle('vault:forget', (meta, args) => vault.forget(args));
  ctx.handle('vault:getSettings', () => vault.getSettings());
  ctx.handle('vault:setAutoRestore', (meta, args) => vault.setAutoRestore(args));

  // Saved data
  ctx.handle('data:list', () => data.list());
  ctx.handle('data:clear', (meta, args) => data.clear(args));
  ctx.handle('data:export', (meta, args) => data.exportBackup(args));
  ctx.handle('data:import', (meta, args) => data.importBackup(args));

  if (process.env.LAUNCHER_CHECK === 's3') {
    require('./selftest').run({ ctx, secrets: secretsApi, vault, crypto }).catch((e) => {
      console.log('S3CHECK ' + JSON.stringify({ ok: false, error: e.message }));
      app.exit(1);
    });
  }
}

module.exports = { register, services };
