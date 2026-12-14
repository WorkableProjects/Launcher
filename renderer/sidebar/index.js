// Sidebar (S6): Home, the tools, Saved data, Settings and recent apps. Mounts into #sidebar.
import { touchRecent, activeRepo, normalizeUiState, recentRows, currentKey } from './logic.js';
import { icon } from './icons.js';
import { openToolSafe, openApp, readRepos } from './nav.js';

const WRITE_MS = 300;

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/sidebar/sidebar.css';
  document.head.append(link);
}

const TOOL_ICON = { chat: 'chat', webhooks: 'webhooks', notes: 'notes', status: 'status', utils: 'utils' };

export async function mount(ctx) {
  const { api, slot, bus, shell } = ctx;
  // Subscribe before the first await (modules mount in parallel).
  let viewState = { view: 'home' };
  let tabsState = null;
  let repos = [];
  let ui = normalizeUiState(null);
  let writeTimer = null;

  bus.on('view:shown', (p) => {
    viewState = p;
    if (p.view === 'tool' && p.tool && ui.lastTool !== p.tool) {
      ui.lastTool = p.tool;
      scheduleWrite();
    }
    markCurrent();
  });
  bus.on('home:ready', () => refreshRepos());
  const offTabs = api.on('tabs:changed', (snap) => {
    tabsState = snap;
    const repo = activeRepo(snap);
    if (repo) {
      const next = touchRecent(ui.recentApps, repo);
      if (next !== ui.recentApps) {
        ui.recentApps = next;
        scheduleWrite();
        renderRecent();
      }
    }
    markCurrent();
  });

  loadCss();
  const root = document.createElement('nav');
  root.className = 'sb';
  root.setAttribute('aria-label', 'Sidebar');
  slot.replaceChildren(root);

  function row(key, label, iconName, run) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sb-row';
    b.dataset.key = key;
    const span = document.createElement('span');
    span.className = 'sb-label';
    span.textContent = label;
    b.append(icon(iconName), span);
    b.addEventListener('click', run);
    li.append(b);
    return li;
  }

  const mainList = document.createElement('ul');
  mainList.className = 'sb-list';
  mainList.append(row('home', 'Home', 'home', () => shell.show('home')));
  for (const t of shell.tools) mainList.append(row('tool:' + t.id, t.title, TOOL_ICON[t.id] || 'app', () => openToolSafe(shell, t.id)));
  const sep = document.createElement('li');
  sep.className = 'sb-sep';
  sep.setAttribute('role', 'separator');
  mainList.append(sep);
  mainList.append(row('data', 'Saved data', 'data', () => shell.show('data')));
  mainList.append(row('settings', 'Settings', 'settings', () => shell.show('settings')));

  const recentWrap = document.createElement('div');
  recentWrap.hidden = true;
  const recentHead = document.createElement('p');
  recentHead.className = 'sb-group';
  recentHead.id = 'sb-recent-label';
  recentHead.textContent = 'Recent';
  const recentList = document.createElement('ul');
  recentList.className = 'sb-list';
  recentList.setAttribute('aria-labelledby', 'sb-recent-label');
  recentWrap.append(recentHead, recentList);
  root.append(mainList, recentWrap);

  function markCurrent() {
    const key = currentKey(viewState, activeRepo(tabsState));
    for (const b of root.querySelectorAll('.sb-row')) {
      if (b.dataset.key === key) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
  }

  function renderRecent() {
    const rows = recentRows(ui.recentApps, repos);
    recentList.replaceChildren(...rows.map((r) => row('app:' + r.repo, r.title, 'app', () => openApp(api, shell, r))));
    recentWrap.hidden = rows.length === 0;
    markCurrent();
  }

  async function refreshRepos() {
    repos = await readRepos(api);
    renderRecent();
  }

  function scheduleWrite() {
    clearTimeout(writeTimer);
    writeTimer = setTimeout(writeNow, WRITE_MS);
  }
  function writeNow() {
    clearTimeout(writeTimer);
    writeTimer = null;
    api.store.write('ui-state.json', { ...ui }).catch((e) => console.warn('[sidebar] ui-state not saved', e.message));
  }
  window.addEventListener('beforeunload', () => {
    if (writeTimer) writeNow();
  });

  // Open or closed: read once, then follow the class the shell toggles on #shell.
  try {
    ui = normalizeUiState(await api.store.read('ui-state.json'));
  } catch {
    ui = normalizeUiState(null);
  }
  shell.setSidebar(ui.sidebarOpen);
  const shellEl = document.getElementById('shell');
  let lastOpen = ui.sidebarOpen;
  new MutationObserver(() => {
    const open = !shellEl.classList.contains('sidebar-closed');
    if (open === lastOpen) return;
    lastOpen = open;
    ui.sidebarOpen = open;
    scheduleWrite();
  }).observe(shellEl, { attributes: true, attributeFilter: ['class'] });

  await refreshRepos();
  markCurrent();
  return () => offTabs();
}
