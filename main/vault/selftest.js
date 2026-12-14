// Self-test for S3, run by scripts/check-s3.js (LAUNCHER_CHECK=s3). Uses in-memory stores, real safeStorage,
// a real session partition and a real WebContents loading preload/tab.js. Prints one "S3CHECK {json}" line.
'use strict';

const path = require('node:path');
const { createSecrets } = require('./secrets');
const { createVault } = require('./vault');

function memStore() {
  const files = {};
  return { read: (f) => (files[f] ? JSON.parse(JSON.stringify(files[f])) : null), write: async (f, d) => { files[f] = JSON.parse(JSON.stringify(d)); } };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, ms = 6000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await fn()) return true;
    await wait(100);
  }
  return false;
}

async function run({ ctx, crypto }) {
  const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
  const C = ctx.contract;
  const results = {};
  await app.whenReady();
  // Linux CI has no keyring: the test run (and only the test run) may use Electron's plain-text backend
  // so the vault flow can be exercised. The shipped app never calls this.
  results.plainTextBackendForTest = false;
  if (!crypto.isEncryptionAvailable() && process.platform === 'linux' && typeof safeStorage.setUsePlainTextEncryption === 'function') {
    safeStorage.setUsePlainTextEncryption(true);
    results.plainTextBackendForTest = true;
  }
  results.encryptionAvailable = crypto.isEncryptionAvailable();

  // Secrets
  const secrets = createSecrets({ store: memStore(), crypto, secretOwner: C.secretOwner, rendererSecrets: C.RENDERER_SECRETS });
  if (results.encryptionAvailable) {
    await secrets.set('webhook:selftest', 'https://example.test/hook');
    results.secretRoundTrip = secrets.get('webhook:selftest') === 'https://example.test/hook';
    await secrets.delete('webhook:selftest');
    results.secretDeleted = secrets.has('webhook:selftest') === false;
  } else {
    let msg = '';
    try {
      await secrets.set('webhook:selftest', 'x');
    } catch (e) {
      msg = e.message;
    }
    results.refusesWithoutEncryption = msg === '[FAILED] secure storage unavailable';
  }

  // Vault cycle through the real preload
  if (results.encryptionAvailable) {
    const events = [];
    const vault = createVault({ store: memStore(), crypto, targets: C.VAULT_TARGETS, emit: (c, p) => events.push([c, p]) });
    const captures = [];
    ipcMain.on('vault:capture', (event, payload) => {
      captures.push(payload);
      vault.capture({ sender: event.sender, tab: { repo: 'ChemistryWorks' } }, payload).catch((e) => console.log('capture error', e.message));
    });
    const win = new BrowserWindow({
      show: false,
      webPreferences: { partition: C.appPartition('ChemistryWorks'), preload: path.join(ctx.root, 'preload', 'tab.js'), sandbox: true, contextIsolation: true },
    });
    // data: pages have an opaque origin and no sessionStorage, so serve a page from loopback.
    const server = require('node:http').createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><title>cw</title><p>test</p>');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    const wc = win.webContents;
    results.pageSeesNoBridge = (await wc.executeJavaScript('typeof window.require + "/" + typeof window.ipcRenderer')) === 'undefined/undefined';
    await wc.executeJavaScript('sessionStorage.setItem("cw:adminKey", JSON.stringify("abc123")); 1');
    results.saved = await until(() => vault.list()[0].keys.length === 1);
    results.present = vault.list()[0].keys[0] && vault.list()[0].keys[0].present === true;
    await wc.executeJavaScript('sessionStorage.removeItem("cw:adminKey"); 1');
    results.wipedEvent = await until(() => events.some(([c, p]) => c === 'vault:wiped' && p.repo === 'ChemistryWorks' && p.restored === false));
    await vault.restore({ repo: 'ChemistryWorks', key: 'cw:adminKey' });
    results.restoredValue = (await wc.executeJavaScript('sessionStorage.getItem("cw:adminKey")')) === '"abc123"';
    await wait(1500); // let the preload's 1 s poll see the restored value
    // Lock (removed while open) is never restored on its own, even with restore on open switched on.
    const before = events.length;
    await wc.executeJavaScript('sessionStorage.removeItem("cw:adminKey"); 1');
    results.lockOffered = await until(() => events.slice(before).some(([, p]) => p.reason === 'removed' && p.restored === false));
    await wait(1200);
    results.lockStaysLocked = (await wc.executeJavaScript('sessionStorage.getItem("cw:adminKey")')) === null;
    // Reopen: a new tab has an empty sessionStorage; the key comes back without asking (default on).
    const win2 = new BrowserWindow({
      show: false,
      webPreferences: { partition: C.appPartition('ChemistryWorks'), preload: path.join(ctx.root, 'preload', 'tab.js'), sandbox: true, contextIsolation: true },
    });
    await win2.loadURL('http://127.0.0.1:' + server.address().port + '/');
    results.autoRestored = await until(() => events.some(([, p]) => p.reason === 'missing' && p.restored === true));
    results.autoRestoredValue = (await win2.webContents.executeJavaScript('sessionStorage.getItem("cw:adminKey")')) === '"abc123"';
    results.captureCount = captures.length;
    win2.destroy();
    win.destroy();
    server.close();
  }

  const ok = Object.entries(results).every(([k, v]) => k === 'captureCount' || k === 'encryptionAvailable' || k === 'plainTextBackendForTest' || typeof v !== 'boolean' || v === true);
  console.log('S3CHECK ' + JSON.stringify({ ok, results }));
  app.exit(ok ? 0 : 1);
}

module.exports = { run };
