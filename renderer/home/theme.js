// Shared theme implementation (S2). Home and Settings import this one module, so there is one
// state. Applies data-theme on <html>, swaps every [data-theme-mark] image, re-checks every
// minute in Auto and follows macOS appearance in System mode.
import { resolveTheme, slotAt, slotLabel } from './logic.js';
import { readSettings, updateSettings } from './storage.js';

const state = { mode: 'auto', theme: 'light', systemDark: false, ctx: null, ready: null };
const listeners = new Set();

export function markSrc(theme) {
  return '/assets/logo-' + theme + '.png';
}

export function getTheme() {
  return { mode: state.mode, theme: state.theme, slot: slotAt(new Date().getHours()) };
}

export function autoNote() {
  return 'Auto: ' + slotLabel(slotAt(new Date().getHours()));
}

export function onThemeChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function apply(force) {
  const theme = resolveTheme(state.mode, new Date().getHours(), state.systemDark);
  const changed = theme !== state.theme || force;
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  for (const img of document.querySelectorAll('img[data-theme-mark]')) img.src = markSrc(theme);
  if (changed) {
    const payload = { mode: state.mode, theme };
    for (const cb of listeners) cb(payload);
    state.ctx.bus.emit('theme:changed', payload);
  }
}

// Registers a mark image so it follows the theme.
export function trackMark(img) {
  img.dataset.themeMark = '';
  img.src = markSrc(state.theme);
}

export function initTheme(ctx) {
  if (state.ready) return state.ready;
  state.ctx = ctx;
  state.ready = (async () => {
    // Subscribe before the first await that matters: appearance events can arrive early.
    ctx.api.on('app:appearance', (a) => {
      state.systemDark = !!(a && a.dark);
      if (state.mode === 'system') apply(false);
    });
    const [settings, appearance] = await Promise.all([
      readSettings(ctx.api),
      ctx.api.app.getAppearance().catch(() => null),
    ]);
    state.systemDark = !!(appearance && appearance.dark);
    state.mode = settings.themeMode;
    apply(true);
    setInterval(() => {
      if (state.mode === 'auto') apply(false);
    }, 60000);
  })();
  return state.ready;
}

export async function setMode(mode) {
  state.mode = mode;
  apply(true);
  await updateSettings(state.ctx.api, { themeMode: mode });
}
