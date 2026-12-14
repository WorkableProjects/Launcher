// Pure sidebar logic (S6): no DOM, no Electron.

export const MAX_RECENT = 10;
export const SHOWN_RECENT = 5;

// Move `repo` to the front of the recent list. Returns the same array when nothing changes,
// so callers can skip a write.
export function touchRecent(list, repo, max = MAX_RECENT) {
  const cur = Array.isArray(list) ? list.filter((r) => typeof r === 'string') : [];
  if (typeof repo !== 'string' || !repo) return cur;
  if (cur[0] === repo && cur.length <= max) return Array.isArray(list) && list.length === cur.length ? list : cur;
  return [repo, ...cur.filter((r) => r !== repo)].slice(0, max);
}

// The repo of the active app tab, or null when Home (or a shell view) is active.
export function activeRepo(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.tabs) || !snapshot.activeId || snapshot.activeId === 'home') return null;
  const tab = snapshot.tabs.find((t) => t.id === snapshot.activeId);
  return tab ? tab.repo : null;
}

// ui-state.json -> a well-formed object.
export function normalizeUiState(file) {
  const f = file && typeof file === 'object' ? file : {};
  return {
    v: 1,
    sidebarOpen: typeof f.sidebarOpen === 'boolean' ? f.sidebarOpen : true,
    lastTool: typeof f.lastTool === 'string' ? f.lastTool : null,
    recentApps: Array.isArray(f.recentApps) ? f.recentApps.filter((r) => typeof r === 'string').slice(0, MAX_RECENT) : [],
  };
}

// Rows for the Recent group: only repos that still exist in repo-cache.json.
export function recentRows(recentApps, repos, limit = SHOWN_RECENT) {
  const byName = new Map((Array.isArray(repos) ? repos : []).map((r) => [r.name, r]));
  const rows = [];
  for (const name of recentApps || []) {
    const r = byName.get(name);
    if (r) rows.push({ repo: r.name, title: r.title || r.name, url: r.url });
    if (rows.length >= limit) break;
  }
  return rows;
}

// Which sidebar row is current. Keys: home, settings, data, tool:<id>, app:<repo>.
export function currentKey(viewState, repo) {
  if (repo) return 'app:' + repo;
  if (!viewState) return 'home';
  if (viewState.view === 'tool') return 'tool:' + viewState.tool;
  return viewState.view;
}
