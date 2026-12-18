// Main process entry (S0): protocol, store, IPC router, module loader, fallback window.
// Sections never edit this file. They plug in through the modules in shared/contract.js MAIN_MODULES.
'use strict';

const T0 = Date.now();
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, protocol, session, shell, nativeTheme, net } = require('electron');
const C = require('../shared/contract');
const { createStore } = require('./store');
const { resolveAppPath } = require('./app-path');
const { wireQuit } = require('./quit');

const ROOT = path.join(__dirname, '..');
const SMOKE = process.env.LAUNCHER_SMOKE === '1';
// Folders served over app://launcher/. Nothing else in the repo is reachable from a page.
const SERVED_DIRS = ['renderer', 'shared', 'branding', 'assets', 'public', 'preload'];

/* ---------- Identity and data folder ---------- */
app.setName(C.APP.name);
const dataDir = process.env.LAUNCHER_DATA_DIR || path.join(app.getPath('appData'), C.APP.dataDir);
app.setPath('userData', dataDir);

const log = (...a) => console.log('[launcher]', ...a);
const warn = (...a) => console.warn('[launcher]', ...a);

protocol.registerSchemesAsPrivileged([
  { scheme: C.APP.scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
]);

if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
}

/* ---------- Store ---------- */
const store = createStore(dataDir);

/* ---------- Services ---------- */
const services = new Map();
const servicesApi = {
  get(name) {
    return services.get(name) || null;
  },
};

/* ---------- Main window access ---------- */
let mainWindow = null;
function getMainWindow() {
  const w = services.get('window');
  const win = w && typeof w.get === 'function' ? w.get() : mainWindow;
  return win && !win.isDestroyed() ? win : null;
}

/* ---------- IPC router ---------- */
const handlers = new Map(); // channel -> fn
const quitTasks = []; // { section, fn } run before the app exits

function err(code, msg) {
  return new Error('[' + code + '] ' + msg);
}

// Who sent an IPC message. The shell is the main window's top frame on app://launcher.
// The frame URL is used, not webContents.getURL(), which is still empty while the preload runs.
function senderRole(event) {
  const wc = event.sender;
  const frame = event.senderFrame;
  const win = getMainWindow();
  if (win && wc === win.webContents) {
    if (!frame || frame !== wc.mainFrame) return { role: null };
    return { role: C.isShellUrl(frame.url) ? 'shell' : null };
  }
  if (!frame || frame !== wc.mainFrame) return { role: null };
  const tabs = services.get('tabs');
  const tab = tabs && typeof tabs.byWebContentsId === 'function' ? tabs.byWebContentsId(wc.id) : null;
  return tab ? { role: 'tab', tab } : { role: null };
}

function checkSender(channel, event) {
  const spec = C.CHANNELS[channel];
  const who = senderRole(event);
  if (who.role !== spec.from) throw err('FORBIDDEN', channel + ' from ' + (who.role || 'unknown sender'));
  return { sender: event.sender, role: who.role, tab: who.tab || null };
}

for (const [channel, spec] of Object.entries(C.CHANNELS)) {
  if (spec.kind === 'invoke') {
    ipcMain.handle(channel, async (event, ...args) => {
      const meta = checkSender(channel, event);
      const fn = handlers.get(channel);
      if (!fn) throw err('NOT_IMPLEMENTED', channel);
      return fn(meta, ...args);
    });
  } else if (spec.kind === 'send') {
    ipcMain.on(channel, (event, ...args) => {
      let meta;
      try {
        meta = checkSender(channel, event);
      } catch (e) {
        warn(e.message);
        return;
      }
      const fn = handlers.get(channel);
      if (!fn) return;
      try {
        const r = fn(meta, ...args);
        if (r && typeof r.catch === 'function') r.catch((e) => warn(channel, e.message));
      } catch (e) {
        warn(channel, e.message);
      }
    });
  } else if (spec.kind === 'sync') {
    ipcMain.on(channel, (event, ...args) => {
      try {
        const meta = checkSender(channel, event);
        const fn = handlers.get(channel);
        if (!fn) throw err('NOT_IMPLEMENTED', channel);
        event.returnValue = fn(meta, ...args);
      } catch (e) {
        event.returnValue = null;
        warn(e.message);
      }
    });
  }
}

// The preload asks once, synchronously, which channels it may expose.
ipcMain.on(C.BOOTSTRAP_CHANNEL, (event) => {
  const { role } = senderRole(event);
  const channels = role
    ? Object.entries(C.CHANNELS)
        .filter(([, s]) => s.from === role)
        .map(([name, s]) => ({ name, kind: s.kind }))
    : [];
  event.returnValue = { role, channels };
});

function emit(channel, payload) {
  const spec = C.CHANNELS[channel];
  if (!spec || spec.kind !== 'event') throw err('INVALID', 'not an event channel: ' + channel);
  const win = getMainWindow();
  if (win) win.webContents.send(channel, payload);
}

/* ---------- Section context ---------- */
function contextFor(section) {
  function own(channel, kinds) {
    const spec = C.CHANNELS[channel];
    if (!spec) throw err('INVALID', 'unknown channel ' + channel);
    if (spec.owner !== section) throw err('FORBIDDEN', section + ' does not own ' + channel);
    if (!kinds.includes(spec.kind)) throw err('INVALID', channel + ' is ' + spec.kind);
    if (handlers.has(channel)) throw err('INVALID', channel + ' already has a handler');
  }
  return Object.freeze({
    section,
    contract: C,
    root: ROOT,
    dataDir,
    smoke: SMOKE,
    store: store.scoped(section),
    services: servicesApi,
    getMainWindow,
    log: (...a) => log('[' + section + ']', ...a),
    warn: (...a) => warn('[' + section + ']', ...a),
    // fn(meta, ...args). meta = { sender, role, tab }. Throw err-style messages: "[CODE] text".
    handle(channel, fn) {
      own(channel, ['invoke', 'sync']);
      handlers.set(channel, fn);
    },
    on(channel, fn) {
      own(channel, ['send']);
      handlers.set(channel, fn);
    },
    emit(channel, payload) {
      const spec = C.CHANNELS[channel];
      if (!spec || spec.owner !== section) throw err('FORBIDDEN', section + ' may not emit ' + channel);
      emit(channel, payload);
    },
    // Async work that must finish before the app exits (capped at 25 s for all tasks together).
    onQuit(fn) {
      if (typeof fn !== 'function') throw err('INVALID', 'onQuit needs a function');
      quitTasks.push({ section, fn });
    },
    // URL and preload paths for windows and views a section creates.
    shellUrl: C.APP.shellPage,
    preloadPath: (name) => path.join(ROOT, 'preload', name),
  });
}

/* ---------- S0's own handlers ---------- */
const s0 = contextFor('S0');
s0.handle('app:info', () => ({
  name: C.APP.name,
  version: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  dataDir,
  smoke: SMOKE,
  // Which optional branding files were supplied (plan 6.2), so pages need not probe for them.
  branding: {
    wMark: fs.existsSync(path.join(ROOT, 'branding', 'w-mark.png')),
    tray: fs.existsSync(path.join(ROOT, 'branding', 'tray', 'trayTemplate.png')),
    dmgBackground: fs.existsSync(path.join(ROOT, 'branding', 'dmg-background.png')),
  },
}));
s0.handle('app:openExternal', (meta, url) => {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw err('INVALID', 'not a URL');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'mailto:') throw err('FORBIDDEN', 'only https and mailto links open');
  return shell.openExternal(u.toString());
});
function appearance() {
  return {
    dark: nativeTheme.shouldUseDarkColors,
    reducedMotion: typeof app.isReducedMotion === 'function' ? app.isReducedMotion() : false,
  };
}
s0.handle('app:getAppearance', () => appearance());
s0.handle('store:read', (meta, file) => store.renderer.read(file));
s0.handle('store:write', (meta, file, data) => store.renderer.write(file, data));
s0.on('app:rendererReady', (meta, report) => {
  const ms = Date.now() - T0;
  log('renderer ready in', ms, 'ms', JSON.stringify(report));
  if (SMOKE) {
    smokeProbe(meta.sender)
      .then((probe) => ({ ok: true, startupMs: ms, report, probe }))
      .catch((e) => ({ ok: false, error: 'probe failed: ' + e.message }))
      .then((r) => {
        process.stdout.write('SMOKE ' + JSON.stringify(r) + '\n');
        setTimeout(() => app.quit(), 50);
      });
  }
});

// Smoke run only: checks the bridge, the store rules and the protocol from inside the shell.
function smokeProbe(wc) {
  return wc.executeJavaScript(`(async () => {
    const l = window.launcher;
    const r = { role: l.role, namespaces: Object.keys(l).sort(), node: typeof require + '/' + typeof process };
    await l.store.write('notes.json', { v: 1, text: 'smoke' });
    r.storeRoundTrip = (await l.store.read('notes.json')).text === 'smoke';
    try { await l.store.read('secrets.json'); r.secretsBlocked = false; } catch (e) { r.secretsBlocked = /FORBIDDEN/.test(e.message); }
    try { await l.store.write('tabs.json', {}); r.errorsCarryCodes = false; } catch (e) { r.errorsCarryCodes = /\\[FORBIDDEN\\]/.test(e.message); }
    const hidden = async (u) => (await fetch(u).then((x) => x.status, () => 0)) !== 200;
    r.repoRootHidden = (await hidden('/package.json')) && (await hidden('/renderer%2F..%2Fpackage.json')) && (await hidden('/renderer/%2e%2e/main/index.js')) && (await hidden('/renderer%5C..%5Cpackage.json'));
    const faces = await Promise.all(['16px Inter', '600 16px Inter', '500 16px "Space Grotesk"', '700 16px "Space Grotesk"'].map((f) => document.fonts.load(f)));
    r.fontsLoaded = faces.every((list) => list.length > 0 && list.every((face) => face.status === 'loaded'));
    return r;
  })()`);
}

/* ---------- Module loader ---------- */
const loaded = [];
function loadModules() {
  for (const m of C.MAIN_MODULES) {
    const file = path.join(ROOT, m.path);
    if (!fs.existsSync(file)) continue;
    try {
      const mod = require(file);
      const ctx = contextFor(m.section);
      if (typeof mod.register === 'function') mod.register(ctx);
      if (m.service && mod.services) services.set(m.service, mod.services);
      if (m.path === 'main/window.js' && typeof mod.createMainWindow === 'function') {
        services.set('window:create', () => mod.createMainWindow(ctx));
      }
      loaded.push(m.path);
    } catch (e) {
      warn('module failed to load:', m.path, e.stack || e.message);
    }
  }
  log('modules:', loaded.length ? loaded.join(', ') : 'none');
}

/* ---------- app:// protocol ---------- */
function serveApp(request) {
  const url = new URL(request.url);
  if (url.host !== C.APP.host) return new Response('Not found', { status: 404 });
  const file = resolveAppPath(ROOT, url.pathname, SERVED_DIRS);
  // A missing file is a plain 404 (optional assets such as branding/w-mark.png are probed with HEAD);
  // net.fetch on a missing file:// URL fails with ERR_UNEXPECTED instead.
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

/* ---------- Fallback window (until S1 provides main/window.js) ---------- */
function createFallbackWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: C.APP.name,
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#ffffff',
    webPreferences: {
      partition: C.SHELL_PARTITION,
      preload: path.join(ROOT, 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL(C.APP.shellPage);
  return win;
}

function createWindow() {
  const create = services.get('window:create');
  mainWindow = create ? create() : createFallbackWindow();
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/* ---------- Hardening for every web contents ---------- */
app.on('web-contents-created', (event, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
  // Shell pages never navigate away from app://launcher and never open windows.
  // App tabs (S1) set their own handlers after creation, which replace these defaults.
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (e, url) => {
    if (C.isShellUrl(contents.getURL()) && !C.isShellUrl(url)) e.preventDefault();
  });
});

/* ---------- Lifecycle ---------- */
app.whenReady().then(() => {
  const shellSession = session.fromPartition(C.SHELL_PARTITION);
  shellSession.protocol.handle(C.APP.scheme, serveApp);
  shellSession.setPermissionRequestHandler((wc, permission, cb) => cb(permission === 'clipboard-sanitized-write'));
  shellSession.setPermissionCheckHandler((wc, permission) => permission === 'clipboard-sanitized-write');

  loadModules();
  createWindow();

  nativeTheme.on('updated', () => emit('app:appearance', appearance()));

  app.on('activate', () => {
    if (!getMainWindow()) createWindow();
  });
  app.on('second-instance', () => {
    const win = getMainWindow();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  if (SMOKE) {
    setTimeout(() => {
      process.stdout.write('SMOKE ' + JSON.stringify({ ok: false, error: 'renderer did not report ready in 20 s' }) + '\n');
      app.exit(1);
    }, 20000);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || SMOKE) app.quit();
});

// One quit coordinator (S9): sections register async work with ctx.onQuit (the updater installs a
// ready update there). Quit waits for all of it (capped), then for queued store writes, then exits.
wireQuit(app, { tasks: quitTasks, flush: () => store.flush(), warn });
