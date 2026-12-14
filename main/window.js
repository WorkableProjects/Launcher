// Main window (S1): creation, saved bounds, and the `window` service.
'use strict';

const electron = require('electron');

const MIN = { width: 720, height: 480 };
const DEFAULT = { width: 1200, height: 800 };
const SAVE_MS = 500;

let win = null;

// true if at least a 100 x 60 px piece of `bounds` lies on one of the displays.
function isVisibleOnSomeDisplay(bounds, displays) {
  if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return false;
  return displays.some((d) => {
    const a = d.workArea || d.bounds;
    const w = Math.min(bounds.x + bounds.width, a.x + a.width) - Math.max(bounds.x, a.x);
    const h = Math.min(bounds.y + bounds.height, a.y + a.height) - Math.max(bounds.y, a.y);
    return w >= 100 && h >= 60;
  });
}

// Bounds to open with: the saved ones if they are still on a display, else centred on the primary.
function resolveBounds(saved, displays, primary) {
  const b = saved && saved.bounds;
  if (b && b.width >= MIN.width && b.height >= MIN.height && isVisibleOnSomeDisplay(b, displays)) {
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }
  const a = (primary && (primary.workArea || primary.bounds)) || { x: 0, y: 0, ...DEFAULT };
  const width = Math.min(b && b.width >= MIN.width ? b.width : DEFAULT.width, a.width);
  const height = Math.min(b && b.height >= MIN.height ? b.height : DEFAULT.height, a.height);
  return { width, height, x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + (a.height - height) / 2) };
}

let lastCtx = null;

function createMainWindow(ctx) {
  lastCtx = ctx;
  const saved = ctx.store.read('window.json');
  const { screen, nativeTheme, BrowserWindow } = electron;
  const bounds = resolveBounds(saved, screen.getAllDisplays(), screen.getPrimaryDisplay());

  win = new BrowserWindow({
    ...bounds,
    minWidth: MIN.width,
    minHeight: MIN.height,
    show: false,
    title: ctx.contract.APP.name,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 13 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#ffffff',
    webPreferences: {
      partition: ctx.contract.SHELL_PARTITION,
      preload: ctx.preloadPath('index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });
  const w = win;

  if (saved && saved.maximized) w.maximize();
  w.once('ready-to-show', () => {
    w.show();
    if (saved && saved.fullscreen) w.setFullScreen(true);
  });

  // Normal (not maximised, not fullscreen) bounds are what we remember.
  let normal = bounds;
  let timer = null;
  const save = () => {
    if (w.isDestroyed()) return;
    if (!w.isMaximized() && !w.isFullScreen() && !w.isMinimized()) normal = w.getBounds();
    Promise.resolve(
      ctx.store.write('window.json', { v: 1, bounds: normal, maximized: w.isMaximized(), fullscreen: w.isFullScreen() }),
    ).catch((e) => ctx.warn('window.json not saved:', e.message));
  };
  const later = () => {
    if (!w.isMaximized() && !w.isFullScreen() && !w.isMinimized()) normal = w.getBounds();
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_MS);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) w.on(ev, later);
  w.on('close', () => {
    clearTimeout(timer);
    save();
  });
  w.on('closed', () => {
    if (win === w) win = null;
  });

  w.loadURL(ctx.shellUrl);
  return w;
}

const services = {
  get: () => (win && !win.isDestroyed() ? win : null),
  // On macOS the app outlives its window; the tray, hotkey and Dock menu reopen it (S9).
  show() {
    const w = services.get();
    if (!w) {
      if (lastCtx) createMainWindow(lastCtx); // shows itself on ready-to-show
      return;
    }
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  },
};

function register() {}

module.exports = { register, createMainWindow, services, isVisibleOnSomeDisplay, resolveBounds };
