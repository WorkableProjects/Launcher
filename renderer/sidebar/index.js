// Sidebar (S6): workspace tools, Integrations, Pinned & Recent apps, a pinned footer, and rail collapse.
import { touchRecent, removeRecent, togglePinned, activeRepo, normalizeUiState, recentRows, currentKey } from './logic.js';
import { icon, appMark } from './icons.js';
import { openToolSafe, openApp, readRepos } from './nav.js';

const WRITE_MS = 300;
const WORKSPACE_TOOLS = ['chat', 'notes', 'utils'];
const INTEGRATION_TOOLS = ['webhooks', 'status'];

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
    refreshRepos();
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
  brand.textContent = 'Itz Workable';
  const collapseBtn = document.createElement('button');
  collapseBtn.type = 'button';
  collapseBtn.className = 'icon-btn sb-collapse';
  collapseBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/></svg>';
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
    b.className = 'sb-row list-item';
    b.dataset.key = key;
    b.title = label;
    b.setAttribute('aria-label', label); // the label is hidden in rail mode
    const span = document.createElement('span');
    span.className = 'sb-label';
    span.textContent = label;
    b.append(opts.logo ? appMark(opts.logo, 'sb-logo') : icon(iconName), span);
    b.addEventListener('click', run);
    if (opts.onContext) b.addEventListener('contextmenu', (e) => opts.onContext(e, b));
    li.append(b);
    return li;
  }

  function makeList(label) {
    const list = document.createElement('ul');
    list.className = 'sb-list';
    if (label) list.setAttribute('aria-label', label);
    return list;
  }

  function makeGroup(id, title, actionOpts) {
    const wrap = document.createElement('div');
    wrap.className = 'sb-group';
    const bar = document.createElement('div');
    bar.className = 'sb-group-bar';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'sb-group-toggle';
    toggle.id = 'sb-group-' + id;
    const text = document.createElement('span');
    text.textContent = title;
    const chev = document.createElement('span');
    chev.className = 'sb-chevron';
    chev.append(icon('chevron'));
    toggle.append(text, chev);
    const list = makeList();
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
      if (actionOpts.aria) act.setAttribute('aria-label', actionOpts.aria);
      act.addEventListener('click', actionOpts.run);
      bar.append(act);
    }
    wrap.append(bar, list);
    return { id, wrap, toggle, list };
  }

  const toolsById = new Map(shell.tools.map((t) => [t.id, t]));
  const toolRow = (t) => row('tool:' + t.id, t.title, TOOL_ICON[t.id] || 'app', () => openToolSafe(shell, t.id));

  const mainWrap = document.createElement('div');
  mainWrap.className = 'sb-main';
  const mainList = makeList('Workspace');
  mainList.append(row('home', 'Home', 'home', () => shell.show('home')));
  for (const id of WORKSPACE_TOOLS) {
    const t = toolsById.get(id);
    if (t) mainList.append(toolRow(t));
  }
  mainWrap.append(mainList);

  const integrationsGroup = makeGroup('integrations', 'Integrations');
  for (const id of INTEGRATION_TOOLS) {
    const t = toolsById.get(id);
    if (t) integrationsGroup.list.append(toolRow(t));
  }

  const pinnedGroup = makeGroup('pinned', 'Pinned');
  pinnedGroup.wrap.hidden = true;

  const recentGroup = makeGroup('recent', 'Recent', {
    label: 'Clear',
    aria: 'Clear recent apps',
    run: () => {
      ui.recentApps = [];
      scheduleWrite();
      renderQuickAccess();
    },
  });
  recentGroup.wrap.hidden = true;

  const foot = document.createElement('div');
  foot.className = 'sb-foot';
  const footList = makeList('Library');
  footList.append(row('data', 'Saved data', 'data', () => shell.show('data')));
  footList.append(row('settings', 'Settings', 'settings', () => shell.show('settings')));
  foot.append(footList);

  root.append(mainWrap, integrationsGroup.wrap, pinnedGroup.wrap, recentGroup.wrap, foot);

  function applyGroupStates() {
    requestAnimationFrame(() => placePill());
    for (const g of [integrationsGroup, pinnedGroup, recentGroup]) {
      const collapsed = Boolean(ui.collapsedGroups[g.id]);
      g.wrap.classList.toggle('is-collapsed', collapsed);
      g.toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
  }

  let menuTrigger = null;
  function closeContextMenu(restoreFocus) {
    if (!activeMenu) return;
    activeMenu.remove();
    activeMenu = null;
    const t = menuTrigger;
    menuTrigger = null;
    if (restoreFocus && t && t.isConnected) t.focus();
  }
  document.addEventListener('click', () => closeContextMenu(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeMenu) {
      e.preventDefault();
      closeContextMenu(true);
    }
  });

  function showAppContextMenu(e, trigger, r, isRecent) {
    e.preventDefault();
    closeContextMenu(false);
    menuTrigger = trigger;
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', r.title);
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
        closeContextMenu(false);
        it.run();
      });
      menu.append(btn);
    }
    menu.addEventListener('keydown', (ev) => {
      const btns = [...menu.querySelectorAll('[role="menuitem"]')];
      const i = btns.indexOf(document.activeElement);
      if (ev.key === 'ArrowDown') btns[(i + 1) % btns.length].focus();
      else if (ev.key === 'ArrowUp') btns[(i - 1 + btns.length) % btns.length].focus();
      else if (ev.key === 'Home') btns[0].focus();
      else if (ev.key === 'End') btns[btns.length - 1].focus();
      else if (ev.key === 'Tab') closeContextMenu(true);
      else return;
      ev.preventDefault();
    });
    // From the keyboard (Shift+F10) the event has no pointer position: anchor to the row.
    const box = trigger.getBoundingClientRect();
    const x = e.clientX || box.left + 24;
    const y = e.clientY || box.bottom;
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - 200)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - 128)) + 'px';
    document.body.append(menu);
    activeMenu = menu;
    menu.querySelector('[role="menuitem"]').focus();
  }

  function markCurrent() {
    const key = currentKey(viewState, activeRepo(tabsState));
    for (const b of root.querySelectorAll('.sb-row')) {
      if (b.dataset.key === key) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    placePill();
  }

  // The selection pill (v0.0.3): one tinted shape that glides to the current row instead of rows
  // swapping backgrounds. Hidden when the current row is not visible (collapsed group, app tab
  // with no row). The first placement does not animate.
  const pill = document.createElement('div');
  pill.className = 'sb-pill';
  pill.setAttribute('aria-hidden', 'true');
  root.prepend(pill);
  root.classList.add('has-pill');
  let pillPlaced = false;
  function placePill() {
    const cur = root.querySelector('.sb-row[aria-current="page"]');
    const visible = cur && cur.offsetParent !== null && cur.getClientRects().length > 0;
    if (!visible) {
      pill.classList.remove('is-on');
      return;
    }
    const base = root.getBoundingClientRect();
    const r = cur.getBoundingClientRect();
    if (!pillPlaced) pill.classList.add('no-anim');
    pill.style.width = r.width + 'px';
    pill.style.height = r.height + 'px';
    pill.style.transform = 'translate(' + Math.round(r.left - base.left) + 'px, ' + Math.round(r.top - base.top) + 'px)';
    pill.classList.add('is-on');
    if (!pillPlaced) {
      pillPlaced = true;
      requestAnimationFrame(() => pill.classList.remove('no-anim'));
    }
  }
  new ResizeObserver(() => placePill()).observe(root);
  document.getElementById('sidebar').addEventListener('transitionend', (e) => {
    if (e.propertyName === 'width') placePill();
  });

  function renderQuickAccess() {
    const pinned = recentRows(ui.pinnedApps, repos, 10);
    pinnedGroup.list.replaceChildren(
      ...pinned.map((r) => row('app:' + r.repo, r.title, 'app', () => openApp(api, shell, r), { logo: r.logo, onContext: (e, b) => showAppContextMenu(e, b, r, false) })),
    );
    pinnedGroup.wrap.hidden = pinned.length === 0;

    const recent = recentRows(ui.recentApps, repos);
    recentGroup.list.replaceChildren(
      ...recent.map((r) => row('app:' + r.repo, r.title, 'app', () => openApp(api, shell, r), { logo: r.logo, onContext: (e, b) => showAppContextMenu(e, b, r, true) })),
    );
    recentGroup.wrap.hidden = recent.length === 0;
    markCurrent();
  }

  // Home rewrites repo-cache.json (new logos, new apps) after it loads. Re-render only when the
  // list really changed, so focus on a clicked row is not lost.
  let repoSig = null;
  async function refreshRepos() {
    const next = await readRepos(api);
    const sig = next.map((r) => r.name + '|' + (r.title || '') + '|' + (r.logo || '')).join('\n');
    if (sig === repoSig) return;
    repoSig = sig;
    repos = next;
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
