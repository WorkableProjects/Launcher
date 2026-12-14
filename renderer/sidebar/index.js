// Sidebar (S6): Workspace, System & Integrations, Pinned & Recent apps, and rail collapse.
import { touchRecent, removeRecent, togglePinned, activeRepo, normalizeUiState, recentRows, currentKey } from './logic.js';
import { icon } from './icons.js';
import { openToolSafe, openApp, readRepos } from './nav.js';

const WRITE_MS = 300;
const WORKSPACE_TOOLS = ['chat', 'notes', 'utils'];
const SYSTEM_TOOLS = ['webhooks', 'status'];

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
  let activeMenu = null;

  bus.on('view:shown', (p) => {
    viewState = p;
    if (p.view === 'tool' && p.tool && ui.lastTool !== p.tool) {
      ui.lastTool = p.tool;
      scheduleWrite();
    }
    markCurrent();
  });
  bus.on('home:ready', () => refreshRepos());
  bus.on('sidebar:reset', () => {
    ui.sidebarOpen = true;
    ui.sidebarRail = false;
    ui.collapsedGroups = {};
    shell.setSidebar(true, { rail: false });
    applyGroupStates();
    scheduleWrite();
    shell.toast({ text: 'Sidebar layout reset.' });
  });
  bus.on('ui:changed', (p) => {
    if (Array.isArray(p && p.pinnedApps)) {
      ui.pinnedApps = p.pinnedApps;
      scheduleWrite();
      renderQuickAccess();
    }
  });
  const offTabs = api.on('tabs:changed', (snap) => {
    tabsState = snap;
    const repo = activeRepo(snap);
    if (repo) {
      const next = touchRecent(ui.recentApps, repo);
      if (next !== ui.recentApps) {
        ui.recentApps = next;
        scheduleWrite();
        renderQuickAccess();
      }
    }
    markCurrent();
  });

  loadCss();
  const root = document.createElement('nav');
  root.className = 'sb';
  root.setAttribute('aria-label', 'Sidebar');
  slot.replaceChildren(root);

  // Header with workspace identity & rail collapse button
  const head = document.createElement('div');
  head.className = 'sb-head';
  const brand = document.createElement('span');
  brand.className = 'sb-brand';
  brand.textContent = 'Launcher';
  const collapseBtn = document.createElement('button');
  collapseBtn.type = 'button';
  collapseBtn.className = 'sb-collapse';
  collapseBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M6 2.5v11"/></svg>';
  collapseBtn.addEventListener('click', () => {
    ui.sidebarRail = !ui.sidebarRail;
    ui.sidebarOpen = true;
    shell.setSidebar(true, { rail: ui.sidebarRail });
    syncCollapseBtn();
    scheduleWrite();
  });
  head.append(brand, collapseBtn);
  root.append(head);

  function syncCollapseBtn() {
    collapseBtn.setAttribute('aria-expanded', ui.sidebarRail ? 'false' : 'true');
    const label = ui.sidebarRail ? 'Expand sidebar' : 'Collapse sidebar';
    collapseBtn.setAttribute('aria-label', label);
    collapseBtn.title = label;
  }

  function row(key, label, iconName, run, opts = {}) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sb-row';
    b.dataset.key = key;
    b.title = label;
    const span = document.createElement('span');
    span.className = 'sb-label';
    span.textContent = label;
    b.append(icon(iconName), span);
    if (opts.badge) {
      const badge = document.createElement('span');
      badge.className = 'sb-badge';
      badge.textContent = opts.badge;
      b.append(badge);
    }
    b.addEventListener('click', run);
    if (opts.onContext) b.addEventListener('contextmenu', opts.onContext);
    li.append(b);
    return li;
  }

  function makeGroup(id, title, actionOpts) {
    const wrap = document.createElement('div');
    const bar = document.createElement('div');
    bar.className = 'sb-group-bar';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'sb-group-toggle';
    toggle.id = 'sb-group-' + id;
    toggle.textContent = title;
    const list = document.createElement('ul');
    list.className = 'sb-list';
    list.setAttribute('aria-labelledby', toggle.id);
    toggle.addEventListener('click', () => {
      ui.collapsedGroups[id] = !ui.collapsedGroups[id];
      applyGroupStates();
      scheduleWrite();
    });
    bar.append(toggle);
    if (actionOpts) {
      const act = document.createElement('button');
      act.type = 'button';
      act.className = 'sb-group-action';
      act.textContent = actionOpts.label;
      act.addEventListener('click', actionOpts.run);
      bar.append(act);
    }
    wrap.append(bar, list);
    return { id, wrap, toggle, list };
  }

  const toolsById = new Map(shell.tools.map((t) => [t.id, t]));
  const workspaceGroup = makeGroup('workspace', 'Workspace');
  workspaceGroup.list.append(row('home', 'Home', 'home', () => shell.show('home')));
  for (const id of WORKSPACE_TOOLS) {
    const t = toolsById.get(id);
    if (t) workspaceGroup.list.append(row('tool:' + t.id, t.title, TOOL_ICON[t.id] || 'app', () => openToolSafe(shell, t.id)));
  }

  const sep1 = document.createElement('div');
  sep1.className = 'sb-sep';
  sep1.setAttribute('role', 'separator');

  const systemGroup = makeGroup('system', 'System & Integrations');
  for (const id of SYSTEM_TOOLS) {
    const t = toolsById.get(id);
    if (t) systemGroup.list.append(row('tool:' + t.id, t.title, TOOL_ICON[t.id] || 'app', () => openToolSafe(shell, t.id)));
  }
  systemGroup.list.append(row('data', 'Saved data', 'data', () => shell.show('data')));
  systemGroup.list.append(row('settings', 'Settings', 'settings', () => shell.show('settings')));

  const pinnedGroup = makeGroup('pinned', 'Pinned');
  pinnedGroup.wrap.hidden = true;

  const recentGroup = makeGroup('recent', 'Recent', {
    label: 'Clear',
    run: () => {
      ui.recentApps = [];
      scheduleWrite();
      renderQuickAccess();
    },
  });
  recentGroup.wrap.hidden = true;

  root.append(workspaceGroup.wrap, sep1, systemGroup.wrap, pinnedGroup.wrap, recentGroup.wrap);

  function applyGroupStates() {
    for (const g of [workspaceGroup, systemGroup, pinnedGroup, recentGroup]) {
      const collapsed = Boolean(ui.collapsedGroups[g.id]);
      g.list.hidden = collapsed;
      g.toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
  }

  function closeContextMenu() {
    if (activeMenu) {
      activeMenu.remove();
      activeMenu = null;
    }
  }
  document.addEventListener('click', closeContextMenu);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeContextMenu();
  });

  function showAppContextMenu(e, r, isRecent) {
    e.preventDefault();
    closeContextMenu();
    const menu = document.createElement('div');
    menu.className = 'sb-menu';
    menu.setAttribute('role', 'menu');
    const isPinned = ui.pinnedApps.includes(r.repo);
    const items = [
      {
        label: isPinned ? 'Unpin app' : 'Pin app',
        run: () => {
          ui.pinnedApps = togglePinned(ui.pinnedApps, r.repo);
          scheduleWrite();
          renderQuickAccess();
          bus.emit('ui:changed', { pinnedApps: [...ui.pinnedApps] });
        },
      },
      { label: 'Open in tab', run: () => openApp(api, shell, r) },
    ];
    if (isRecent) {
      items.push({
        label: 'Remove from Recent',
        run: () => {
          ui.recentApps = removeRecent(ui.recentApps, r.repo);
          scheduleWrite();
          renderQuickAccess();
        },
      });
    }
    for (const it of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.textContent = it.label;
      btn.addEventListener('click', () => {
        closeContextMenu();
        it.run();
      });
      menu.append(btn);
    }
    menu.style.left = Math.min(e.clientX, window.innerWidth - 180) + 'px';
    menu.style.top = Math.min(e.clientY, window.innerHeight - 120) + 'px';
    document.body.append(menu);
    activeMenu = menu;
  }

  function markCurrent() {
    const key = currentKey(viewState, activeRepo(tabsState));
    for (const b of root.querySelectorAll('.sb-row')) {
      if (b.dataset.key === key) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
  }

  function renderQuickAccess() {
    const pinned = recentRows(ui.pinnedApps, repos, 10);
    pinnedGroup.list.replaceChildren(
      ...pinned.map((r) => row('app:' + r.repo, r.title, 'app', () => openApp(api, shell, r), { onContext: (e) => showAppContextMenu(e, r, false) })),
    );
    pinnedGroup.wrap.hidden = pinned.length === 0;

    const recent = recentRows(ui.recentApps, repos);
    recentGroup.list.replaceChildren(
      ...recent.map((r) => row('app:' + r.repo, r.title, 'app', () => openApp(api, shell, r), { onContext: (e) => showAppContextMenu(e, r, true) })),
    );
    recentGroup.wrap.hidden = recent.length === 0;
    markCurrent();
  }

  async function refreshRepos() {
    repos = await readRepos(api);
    renderQuickAccess();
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
  shell.setSidebar(ui.sidebarOpen, { rail: ui.sidebarRail });
  syncCollapseBtn();
  applyGroupStates();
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
