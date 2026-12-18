// Tab list logic (S1). Pure: no Electron, so node --test can run it.
// State: { tabs: Tab[], activeId: string ('home' or a tab id), seq: number }
// Tab (model side): { id, repo, url, startUrl, ...runtime fields added by index.js }
'use strict';

const { isLockedApp, isLockedUrl } = require('../../shared/contract');

const HOME = 'home';

function err(code, msg) {
  return new Error('[' + code + '] ' + msg);
}

function isHttps(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function createState() {
  return { tabs: [], activeId: HOME, seq: 1 };
}

function find(state, id) {
  return state.tabs.find((t) => t.id === id) || null;
}

function mustFind(state, id) {
  const t = find(state, id);
  if (!t) throw err('INVALID', 'unknown tab: ' + id);
  return t;
}

function nextId(state) {
  return 't' + state.seq++;
}

// Rebuild a state from tabs.json content. Bad entries are dropped, ids stay unique.
function restore(saved) {
  const state = createState();
  const list = saved && Array.isArray(saved.tabs) ? saved.tabs : [];
  const seen = new Set();
  let maxSeq = 0;
  for (const t of list) {
    if (!t || typeof t.id !== 'string' || typeof t.repo !== 'string' || !/[a-z0-9]/i.test(t.repo)) continue;
    if (!isHttps(t.url) || seen.has(t.id)) continue;
    // A locked app's saved tab is dropped, not reopened (contract LOCKED_APPS).
    if (isLockedApp(t.repo) || isLockedUrl(t.url) || isLockedUrl(t.startUrl)) continue;
    seen.add(t.id);
    const m = /^t(\d+)$/.exec(t.id);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
    // startUrl keeps the tab's own allow-listed host after a restart (S9); older files lack it.
    state.tabs.push({ id: t.id, repo: t.repo, url: t.url, startUrl: isHttps(t.startUrl) ? t.startUrl : t.url });
  }
  state.seq = maxSeq + 1;
  // Ids that did not match t<number> still must not collide with new ones.
  while (seen.has('t' + state.seq)) state.seq++;
  state.activeId = saved && (saved.activeId === HOME || find(state, saved.activeId)) ? saved.activeId : HOME;
  return state;
}

function serialize(state) {
  return {
    v: 1,
    tabs: state.tabs.map((t) => ({ id: t.id, repo: t.repo, url: t.url, startUrl: t.startUrl })),
    activeId: state.activeId,
  };
}

// Returns { tab, created }. Reuses an open tab for the repo (duplicates count as the same repo,
// the first one in strip order wins).
function openOrReuse(state, { repo, url }) {
  // A repo name needs at least one letter or digit, or its partition name would be empty (S9).
  if (typeof repo !== 'string' || !/[a-z0-9]/i.test(repo)) throw err('INVALID', 'repo required');
  if (!isHttps(url)) throw err('INVALID', 'url must be https');
  // Locked apps cannot be opened from anywhere in the app (contract LOCKED_APPS).
  if (isLockedApp(repo) || isLockedUrl(url)) throw err('LOCKED', repo + ' is closed in the Launcher');
  const existing = state.tabs.find((t) => t.repo === repo);
  if (existing) {
    state.activeId = existing.id;
    return { tab: existing, created: false };
  }
  const tab = { id: nextId(state), repo, url, startUrl: url };
  state.tabs.push(tab);
  state.activeId = tab.id;
  return { tab, created: true };
}

function activate(state, id) {
  if (id !== HOME) mustFind(state, id);
  state.activeId = id;
}

// Close a tab. If it was active, the right neighbour wins, then the left, then Home.
// Returns the removed tab.
function close(state, id) {
  const i = state.tabs.findIndex((t) => t.id === id);
  if (i < 0) throw err('INVALID', 'unknown tab: ' + id);
  const [removed] = state.tabs.splice(i, 1);
  if (state.activeId === id) {
    const next = state.tabs[i] || state.tabs[i - 1];
    state.activeId = next ? next.id : HOME;
  }
  return removed;
}

function move(state, id, toIndex) {
  const i = state.tabs.findIndex((t) => t.id === id);
  if (i < 0) throw err('INVALID', 'unknown tab: ' + id);
  if (!Number.isInteger(toIndex)) throw err('INVALID', 'toIndex must be an integer');
  const to = Math.max(0, Math.min(state.tabs.length - 1, toIndex));
  const [t] = state.tabs.splice(i, 1);
  state.tabs.splice(to, 0, t);
}

// A second tab for the same repo, placed right after the original and activated.
function duplicate(state, id) {
  const i = state.tabs.findIndex((t) => t.id === id);
  if (i < 0) throw err('INVALID', 'unknown tab: ' + id);
  const src = state.tabs[i];
  const tab = { id: nextId(state), repo: src.repo, url: src.url, startUrl: src.startUrl };
  state.tabs.splice(i + 1, 0, tab);
  state.activeId = tab.id;
  return tab;
}

module.exports = { HOME, isHttps, createState, restore, serialize, openOrReuse, activate, close, move, duplicate, find, mustFind };
