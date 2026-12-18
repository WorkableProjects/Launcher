// Updater (S7): custom in-app updates for an ad-hoc-signed app. Wires the engine to Electron.
//
// Test mode (Linux checks): LAUNCHER_UPDATE_TEST=1 turns the flow on for any platform, with the feed from
// LAUNCHER_UPDATE_FEED (http://127.0.0.1:<port>/latest.json) and a fake bundle folder (ending in .app) from
// LAUNCHER_UPDATE_BUNDLE. Both variables are ignored when the app is packaged.
'use strict';

const { resolveRedirects } = require('../net-hops');

const path = require('node:path');
const fs = require('node:fs');
const { spawn, execFile } = require('node:child_process');
const logic = require('./logic');
const { createEngine } = require('./engine');
const { createInstaller } = require('./installer');

const FIRST_CHECK_MS = 15 * 1000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15 * 1000;
const IDLE_TIMEOUT_MS = 30 * 1000;
const QUIT_INSTALL_MAX_MS = 20 * 1000;
const MAX_MANIFEST_BYTES = 256 * 1024;
const DISABLED_MESSAGE = 'Updates run only in the installed macOS app.';
const ALLOWED_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];

let engineRef = null;

function disabledState(current) {
  return { status: 'idle', current, version: null, progress: null, error: null, releaseUrl: null };
}

// Published as ctx.services.get('updates'); valid once register() has run.
const services = {
  getState: () => (engineRef ? engineRef.getState() : disabledState('')),
  check: () => (engineRef ? engineRef.check({ user: true }) : Promise.resolve({ ...disabledState(''), error: DISABLED_MESSAGE })),
};

function execFileP(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 120000, maxBuffer: 1 << 20 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

function register(ctx) {
  const { app, net } = require('electron');
  const testMode = process.env.LAUNCHER_UPDATE_TEST === '1' && !app.isPackaged;
  const real = app.isPackaged && process.platform === 'darwin';
  const enabled = !ctx.smoke && (real || testMode);
  const platform = real ? 'darwin' : 'test';
  const updatesDir = path.join(ctx.dataDir, 'updates');

  let feedUrl = logic.FEED_URL;
  let urlPrefix;
  let bundlePath = process.platform === 'darwin' ? logic.bundlePathFromExec(process.execPath) : null;
  if (testMode) {
    feedUrl = process.env.LAUNCHER_UPDATE_FEED || '';
    bundlePath = process.env.LAUNCHER_UPDATE_BUNDLE || '';
    try {
      urlPrefix = new URL(feedUrl).origin + '/';
    } catch {
      urlPrefix = undefined;
    }
  }
  const allowedUrl = (u) => {
    let url;
    try {
      url = new URL(u);
    } catch {
      return false;
    }
    if (testMode) return url.protocol === 'http:' && url.hostname === '127.0.0.1';
    return url.protocol === 'https:' && ALLOWED_HOSTS.includes(url.hostname);
  };

  // Every redirect hop is checked against the allow-list before it is followed (S9); the final
  // request refuses any further redirect.
  async function guardedFetch(url, signal) {
    const headers = { 'User-Agent': 'ItzWorkableLauncher-updater' };
    const finalUrl = await resolveRedirects(net, url, { allowed: allowedUrl, headers });
    const res = await net.fetch(finalUrl, { signal, redirect: 'error', headers });
    if (res.url && !allowedUrl(res.url)) throw new Error('[INVALID] update redirected to a host that is not allowed');
    if (!res.ok) throw new Error('[FAILED] feed answered ' + res.status);
    return res;
  }

  async function fetchManifest(url) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await guardedFetch(url, ac.signal);
      // Refuse a large manifest before reading it, then check what was actually read (S9).
      const declared = Number(res.headers.get('content-length'));
      if (declared > MAX_MANIFEST_BYTES) throw new Error('[INVALID] manifest too large');
      const text = await res.text();
      if (text.length > MAX_MANIFEST_BYTES) throw new Error('[INVALID] manifest too large');
      return JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  }

  // Async iterable of chunks. Aborts if no data arrives for IDLE_TIMEOUT_MS.
  async function openStream(url) {
    const ac = new AbortController();
    let timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
    const res = await guardedFetch(url, ac.signal).catch((e) => {
      clearTimeout(timer);
      throw e;
    });
    if (!res.body) {
      clearTimeout(timer);
      throw new Error('[FAILED] empty download');
    }
    return (async function* () {
      const reader = res.body.getReader();
      try {
        for (;;) {
          clearTimeout(timer);
          timer = setTimeout(() => ac.abort(), IDLE_TIMEOUT_MS);
          const { done, value } = await reader.read();
          if (done) return;
          yield value;
        }
      } finally {
        clearTimeout(timer);
        reader.cancel().catch(() => {});
      }
    })();
  }

  const installer = createInstaller({
    fs,
    updatesDir,
    bundlePath: bundlePath || '',
    pid: process.pid,
    exec: execFileP,
    spawnDetached: (file, args) => {
      const child = spawn(file, args, { detached: true, stdio: 'ignore' });
      child.on('error', (e) => ctx.warn('install helper did not start:', e.message));
      child.unref();
    },
    platform,
    templatePath: path.join(__dirname, 'install-helper.sh'),
    log: ctx.log,
  });

  const engine = createEngine({
    enabled,
    // A lettered rebuild (0.0.5-b) compares as its x.y.z, so 0.0.6 is still offered to it.
    currentVersion: app.getVersion().replace(/-[a-z]$/i, ''),
    systemVersion: process.platform === 'darwin' ? process.getSystemVersion() : '99.0.0',
    feedUrl,
    urlPrefix,
    releasesUrl: logic.RELEASES_URL,
    disabledMessage: DISABLED_MESSAGE,
    fs,
    updatesDir,
    fetchManifest,
    openStream,
    loadState: () => ctx.store.read('update-state.json'),
    saveState: (s) => ctx.store.write('update-state.json', s),
    installable: () =>
      bundlePath
        ? logic.checkInstallable({ bundlePath, accessSync: fs.accessSync, writeOk: fs.constants.W_OK })
        : { ok: false, reason: 'no bundle path' },
    installer,
    emit: (s) => ctx.emit('updates:state', s),
    setBadge: (t) => {
      if (process.platform === 'darwin' && app.dock) app.dock.setBadge(t);
    },
    quit: () => app.quit(),
    now: () => Date.now(),
    log: ctx.log,
  });
  engineRef = engine;

  ctx.handle('updates:getState', () => engine.getState());
  ctx.handle('updates:check', () => engine.check({ user: true }));
  ctx.handle('updates:install', async () => {
    await engine.install({ relaunch: true });
  });

  if (enabled) {
    engine.restore().catch((e) => ctx.warn('restore failed:', e.message));
    const first = setTimeout(() => engine.check({ user: false }), FIRST_CHECK_MS);
    const every = setInterval(() => engine.check({ user: false }), CHECK_EVERY_MS);
    first.unref();
    every.unref();

    // Ready update and the app is quitting for another reason: install without relaunch.
    // Runs inside main/index.js's quit coordinator, which waits for it before exiting (S9).
    ctx.onQuit(async () => {
      if (!engine.isReady()) return;
      const timeout = new Promise((resolve) => setTimeout(resolve, QUIT_INSTALL_MAX_MS));
      await Promise.race([engine.install({ relaunch: false }), timeout]).catch((e) => ctx.warn('install on quit failed:', e.message));
    });
  }

  if (process.env.LAUNCHER_CHECK === 's7' && testMode) {
    require('./selfcheck').start(ctx, { engine, updatesDir });
  }
}

module.exports = { register, services };
