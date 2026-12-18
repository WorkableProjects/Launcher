// Tab manager (S1). Each tab is a WebContentsView laid over the shell's #view.
// Pure list logic lives in model.js, navigation rules in nav.js; this file wires Electron.
//
// Plugs in as: register(ctx) -> tabs:* handlers; services = { open, activate, list, byWebContentsId }.
// Views are created lazily: restoring tabs.json recreates the list only; a view is built the
// first time its tab is activated.
'use strict';

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const electron = require('electron');
const model = require('./model');
const nav = require('./nav');

const EMIT_MS = 16;
const SAVE_MS = 300;
const POPUP = { width: 520, height: 720 };

let ctx = null;
let state = model.createState();
let contentBounds = null; // { x, y, width, height } in CSS px of #view
let viewsWin = null; // the window the current views belong to
let emitTimer = null;
let saveTimer = null;
let dirty = false;

/* ---------- State to renderer ---------- */

function toState(tab) {
  const wc = liveContents(tab);
  const history = wc ? wc.navigationHistory : null;
  return {
    id: tab.id,
    repo: tab.repo,
    title: tab.title || tab.repo,
    url: tab.url,
    host: nav.hostOf(tab.url),
    // A page that failed to load is not shown as secure (S9).
    secure: tab.url.startsWith('https:') && !tab.certError && !tab.error && !tab.crashed,
    favicon: tab.favicon || null,
    loading: !!tab.loading,
    canGoBack: !!(history && history.canGoBack()),
    canGoForward: !!(history && history.canGoForward()),
    crashed: !!tab.crashed,
    error: tab.error || null,
  };
}

function snapshot() {
  return { tabs: state.tabs.map(toState), activeId: state.activeId };
}

function scheduleEmit() {
  if (emitTimer) return;
  emitTimer = setTimeout(() => {
    emitTimer = null;
    try {
      ctx.emit('tabs:changed', snapshot());
    } catch (e) {
      ctx.warn('tabs:changed failed', e.message);
    }
  }, EMIT_MS);
}

function scheduleSave() {
  dirty = true;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_MS);
}

function saveNow() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (!dirty || !ctx) return;
  dirty = false;
  Promise.resolve(ctx.store.write('tabs.json', model.serialize(state))).catch((e) => ctx.warn('tabs.json not saved:', e.message));
}

/* ---------- Views ---------- */

function liveContents(tab) {
  const wc = tab.view && tab.view.webContents;
  return wc && !wc.isDestroyed() ? wc : null;
}

function mainWindow() {
  const win = ctx.getMainWindow();
  if (win !== viewsWin) {
    // A new window (macOS re-open): views of the old one are gone, rebuild them lazily.
    for (const tab of state.tabs) dropView(tab, false);
    viewsWin = win;
    if (win) win.once('closed', () => {
      for (const tab of state.tabs) dropView(tab, false);
      if (viewsWin === win) viewsWin = null;
    });
  }
  return win;
}

function dropView(tab, detach = true) {
  const view = tab.view;
  if (!view) return;
  tab.view = null;
  tab.loading = false;
  try {
    if (detach && viewsWin && !viewsWin.isDestroyed()) viewsWin.contentView.removeChildView(view);
  } catch {
    // already detached
  }
  if (!view.webContents.isDestroyed()) view.webContents.close();
}

function sessionFor(repo) {
  const sessions = ctx.services.get('sessions');
  if (sessions && typeof sessions.forRepo === 'function') return sessions.forRepo(repo);
  return electron.session.fromPartition(ctx.contract.appPartition(repo));
}

function createView(tab) {
  const win = mainWindow();
  if (!win) return null;
  const sess = sessionFor(tab.repo);
  const webPreferences = { session: sess, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true };
  const preload = ctx.preloadPath('tab.js');
  if (fs.existsSync(preload)) webPreferences.preload = preload;
  const view = new electron.WebContentsView({ webPreferences });
  // v0.0.3: app tabs sit inside the rounded content well; match its corner (--radius-well, 22px).
  if (typeof view.setBorderRadius === 'function') view.setBorderRadius(22);
  tab.view = view;
  tab.session = sess;
  tab.crashed = false;
  tab.error = null;
  tab.certError = false;
  view.setVisible(false);
  win.contentView.addChildView(view);
  wire(tab, view, sess);
  view.webContents.loadURL(tab.url).catch(() => {
    // did-fail-load reports it
  });
  return view;
}

function ensureView(tab) {
  if (liveContents(tab) || tab.crashed) return;
  tab.view = null;
  createView(tab);
}

function applyVisibility() {
  for (const tab of state.tabs) {
    if (!liveContents(tab)) continue;
    // S4: tab-open reveal delay. A newly opened tab stays hidden until revealAt so the shell can play the grow animation.
    const waiting = tab.revealAt && Date.now() < tab.revealAt;
    const show = contentBounds && tab.id === state.activeId && !tab.error && !tab.crashed && !waiting;
    if (contentBounds) tab.view.setBounds(contentBounds);
    tab.view.setVisible(!!show);
  }
}

function afterActivate() {
  const tab = model.find(state, state.activeId);
  if (tab) {
    ensureView(tab);
    applyVisibility();
    const wc = liveContents(tab);
    if (wc && contentBounds && !tab.error) wc.focus();
  } else {
    applyVisibility();
  }
}

/* ---------- Tab view events ---------- */

function wire(tab, view, sess) {
  const wc = view.webContents;
  const current = () => tab.view === view;
  const touch = () => {
    if (current()) scheduleEmit();
  };

  wc.setWindowOpenHandler(({ url }) => {
    const choice = nav.decideWindowOpen(ctx.contract, url, tab.startUrl);
    if (choice === 'popup') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: viewsWin || undefined,
          modal: false,
          width: POPUP.width,
          height: POPUP.height,
          // Electron 45 requires sandbox:false for native popups to share the opener
          // process. Google Identity Services depends on that opener for its callback.
          webPreferences: { session: sess, contextIsolation: true, nodeIntegration: false, sandbox: false },
        },
      };
    }
    if (choice === 'same-tab') setImmediate(() => current() && !wc.isDestroyed() && wc.loadURL(url).catch(() => {}));
    else if (choice === 'external') electron.shell.openExternal(url);
    return { action: 'deny' };
  });

  wc.on('dom-ready', () => {
    if (!current() || wc.isDestroyed()) return;
    wc.executeJavaScript('window.prompt = (message, defaultValue) => window.__launcherPrompt(String(message || ""), String(defaultValue || ""));').catch(() => {});
  });

  wc.on('did-create-window', (child) => confinePopup(child.webContents, tab));

  const guard = (details) => {
    if (details.isMainFrame === false) return;
    const choice = nav.decideNavigation(ctx.contract, details.url, tab.startUrl);
    if (choice === 'allow') return;
    details.preventDefault();
    if (choice === 'external') electron.shell.openExternal(details.url);
  };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);

  wc.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      tab.certError = false;
      tab.navSeq = (tab.navSeq || 0) + 1;
    }
  });
  wc.on('page-title-updated', (e, title) => {
    tab.title = title;
    touch();
  });
  wc.on('page-favicon-updated', (e, icons) => {
    tab.favicon = icons && icons[0] ? icons[0] : null;
    touch();
  });
  wc.on('did-start-loading', () => {
    tab.loading = true;
    touch();
  });
  wc.on('did-stop-loading', () => {
    tab.loading = false;
    touch();
  });
  const navigated = (e, url) => {
    if (!current()) return;
    if (nav.hostOf(url) && url.startsWith('http')) tab.url = url;
    scheduleEmit();
    scheduleSave();
  };
  wc.on('did-navigate', (e, url, code) => {
    tab.favicon = null;
    navigated(e, url);
  });
  wc.on('did-navigate-in-page', (e, url, isMainFrame) => {
    if (isMainFrame) navigated(e, url);
  });
  wc.on('did-fail-load', (e, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || !current()) return;
    if (code <= -200 && code > -300) tab.certError = true;
    tab.error = { code, description };
    tab.failedSeq = tab.navSeq;
    tab.loading = false;
    applyVisibility();
    scheduleEmit();
  });
  wc.on('did-finish-load', () => {
    // Chromium also reports "finished" for the navigation that just failed: that is not a success.
    if (!current() || tab.failedSeq === tab.navSeq) return;
    tab.error = null;
    applyVisibility();
    scheduleEmit();
  });
  wc.on('certificate-error', (e, url, error, cert, callback) => {
    tab.certError = true;
    touch();
    if (typeof callback === 'function') callback(false); // never bypassed
  });
  wc.on('render-process-gone', () => {
    if (!current()) return;
    tab.crashed = true;
    dropView(tab);
    scheduleEmit();
  });
}

// An auth popup may visit the sign-in host and come back to the app; anything else leaves for the browser.
function confinePopup(wc, tab) {
  const guard = (details) => {
    // Only the popup's own page is confined; sign-in pages embed helper frames (S9).
    if (details.isMainFrame === false) return;
    const choice = nav.decidePopupNavigation(ctx.contract, details.url, tab.startUrl);
    if (choice === 'allow') return;
    details.preventDefault();
    if (choice === 'external') electron.shell.openExternal(details.url);
  };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
}

/* ---------- Operations ---------- */

// S4: tab-open reveal delay. Keep a new tab's view hidden for REVEAL_DELAY_MS when the shell
// sent the clicked tile's rect (it draws the grow animation meanwhile). Never for reused tabs,
// never when the system asks for reduced motion.
const REVEAL_DELAY_MS = 280;

function prefersReducedMotion() {
  try {
    if (typeof electron.app.isReducedMotion === 'function') return !!electron.app.isReducedMotion();
    const sp = electron.systemPreferences;
    if (sp && typeof sp.getAnimationSettings === 'function') return !!sp.getAnimationSettings().prefersReducedMotion;
  } catch {
    // unknown: play the animation
  }
  return false;
}

function open({ repo, url, fromRect } = {}) {
  const { tab, created } = model.openOrReuse(state, { repo, url });
  if (created && fromRect && typeof fromRect === 'object' && !prefersReducedMotion()) {
    tab.revealAt = Date.now() + REVEAL_DELAY_MS;
    setTimeout(applyVisibility, REVEAL_DELAY_MS + 10);
  }
  afterActivate();
  scheduleSave();
  scheduleEmit();
  return tab.id;
}

function activate(id) {
  const before = state.activeId;
  model.activate(state, id);
  afterActivate();
  if (before !== state.activeId) {
    scheduleSave();
    scheduleEmit();
  }
}

function close(id) {
  const tab = model.close(state, id);
  dropView(tab);
  afterActivate();
  scheduleSave();
  scheduleEmit();
}

function move(id, toIndex) {
  model.move(state, id, toIndex);
  scheduleSave();
  scheduleEmit();
}

function duplicate(id) {
  const tab = model.duplicate(state, id);
  afterActivate();
  scheduleSave();
  scheduleEmit();
  return tab.id;
}

function viewOf(id) {
  const tab = model.mustFind(state, id);
  return { tab, wc: liveContents(tab) };
}

function back(id) {
  const { wc } = viewOf(id);
  if (wc && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
}

function forward(id) {
  const { wc } = viewOf(id);
  if (wc && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
}

function reload(id) {
  const { tab, wc } = viewOf(id);
  if (!wc) {
    // Crashed, or never built: build it fresh.
    tab.crashed = false;
    tab.error = null;
    ensureView(tab);
  } else if (tab.error) {
    tab.error = null;
    wc.loadURL(tab.url).catch(() => {});
  } else {
    wc.reload();
  }
  applyVisibility();
  scheduleEmit();
}

function setContentBounds(rect) {
  const ok = rect && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(rect[k]));
  if (!ok || rect.width < 0 || rect.height < 0) return;
  contentBounds = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
  // The first rect means the shell is up: build the restored active tab's view now.
  if (model.find(state, state.activeId)) afterActivate();
  else applyVisibility();
}

function byWebContentsId(id) {
  for (const tab of state.tabs) {
    const wc = liveContents(tab);
    if (wc && wc.id === id) return { tabId: tab.id, repo: tab.repo, partition: ctx.contract.appPartition(tab.repo), startUrl: tab.startUrl };
  }
  return null;
}

// Only used by the LAUNCHER_CHECK=s1 self-check.
function hasView(id) {
  const tab = model.find(state, id);
  return !!(tab && liveContents(tab));
}

function crash(id) {
  const wc = liveContents(model.mustFind(state, id));
  if (wc) wc.forcefullyCrashRenderer();
}

function prompt(meta, args = {}) {
  if (process.platform !== 'darwin') return null;
  const text = (value) => String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ');
  try {
    const result = execFileSync('/usr/bin/osascript', ['-e', `display dialog "${text(args.message)}" default answer "${text(args.defaultValue)}" buttons {"Cancel", "OK"} default button "OK" cancel button "Cancel"`], { encoding: 'utf8', timeout: 120000 });
    const match = result.match(/text returned:(.*)$/m);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

/* ---------- Module entry points ---------- */

function register(context) {
  ctx = context;
  state = model.restore(ctx.store.read('tabs.json'));

  ctx.handle('tabs:list', () => snapshot());
  ctx.handle('tabs:open', (meta, args) => open(args || {}));
  ctx.handle('tabs:close', (meta, id) => close(id));
  ctx.handle('tabs:activate', (meta, id) => activate(id));
  ctx.handle('tabs:move', (meta, id, toIndex) => move(id, toIndex));
  ctx.handle('tabs:duplicate', (meta, id) => duplicate(id));
  ctx.handle('tabs:back', (meta, id) => back(id));
  ctx.handle('tabs:forward', (meta, id) => forward(id));
  ctx.handle('tabs:reload', (meta, id) => reload(id));
  ctx.handle('tab:prompt', prompt);
  ctx.on('tabs:setContentBounds', (meta, rect) => setContentBounds(rect));

  // Inside the quit coordinator (S9) so the last write lands before the final store flush.
  ctx.onQuit(saveNow);

  if (process.env.LAUNCHER_CHECK === 's1') require('./selfcheck').start(ctx, { open, close, move, duplicate, activate, reload, snapshot, byWebContentsId, hasView, crash });
}

const services = {
  open: (args) => open(args),
  activate: (id) => activate(id),
  list: () => snapshot().tabs,
  byWebContentsId,
};

module.exports = { register, services };
