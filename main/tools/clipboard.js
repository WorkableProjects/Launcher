// Clipboard history (S6). Off by default, in memory only, never written to disk.
// The history is cleared when turned off and when the app quits; it is off at every launch.
'use strict';

const MAX_ITEMS = 20;
const MAX_CHARS = 10000;
const POLL_MS = 1000;

// clipboard: { readText(), writeText(text) }. emit(state) is called on every change.
function createHistory({ clipboard, emit = () => {}, now = Date.now, setTimer = setInterval, clearTimer = clearInterval, pollMs = POLL_MS }) {
  let enabled = false;
  let items = []; // newest first: { id, text, at }
  let nextId = 1;
  let lastSeen = null;
  let timer = null;

  const state = () => ({ enabled, items: items.map((i) => ({ ...i })) });
  const changed = () => emit(state());

  function read() {
    try {
      return clipboard.readText();
    } catch {
      return '';
    }
  }

  function poll() {
    if (!enabled) return;
    const text = read();
    if (text === lastSeen) return;
    lastSeen = text;
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_CHARS) return;
    if (items[0] && items[0].text === text) return;
    items.unshift({ id: nextId++, text, at: new Date(now()).toISOString() });
    if (items.length > MAX_ITEMS) items.length = MAX_ITEMS;
    changed();
  }

  function setEnabled(on) {
    on = !!on;
    if (on === enabled) return;
    enabled = on;
    if (on) {
      // Start from what is on the clipboard now, without keeping it.
      lastSeen = read();
      timer = setTimer(poll, pollMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
    } else {
      if (timer) clearTimer(timer);
      timer = null;
      items = [];
      lastSeen = null;
    }
    changed();
  }

  function copy(id) {
    const item = items.find((i) => i.id === id);
    if (!item) throw new Error('[INVALID] no such clipboard item');
    lastSeen = item.text; // putting it back must not add it again
    clipboard.writeText(item.text);
  }

  function clear() {
    items = [];
    changed();
  }

  function stop() {
    if (timer) clearTimer(timer);
    timer = null;
    enabled = false;
    items = [];
    lastSeen = null;
  }

  return { state, setEnabled, copy, clear, poll, stop };
}

function register(ctx) {
  const electron = require('electron');
  const history = createHistory({
    clipboard: electron.clipboard,
    emit: (s) => ctx.emit('clip:changed', s),
  });
  ctx.handle('clip:getState', () => history.state());
  ctx.handle('clip:setEnabled', (meta, on) => history.setEnabled(on));
  ctx.handle('clip:copy', (meta, id) => history.copy(id));
  ctx.handle('clip:clear', () => history.clear());
  electron.app.on('will-quit', () => history.stop());
}

module.exports = { register, createHistory, MAX_ITEMS, MAX_CHARS };
