// Sidebar (S6): workspace tools, Integrations, Pinned & Recent apps, a pinned footer, and rail collapse.
import { touchRecent, removeRecent, togglePinned, activeRepo, normalizeUiState, recentRows, currentKey } from './logic.js';
import { icon, appMark } from './icons.js';
import { openToolSafe, openApp, readRepos } from './nav.js';
import { updateLine } from '../settings/updates-line.js';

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

// Real accelerators from main/menu.js, shown as keycaps in tooltips.
const ROW_KEYS = { home: ['⇧', '⌘', 'H'], settings: ['⌘', ','] };
const TOGGLE_KEYS = ['⇧', '⌘', 'S'];
const TIP_DELAY_MS = 400;

// "AI Chat" -> "AI chat", "Discord Webhooks" -> "Discord webhooks": sentence case for the window title.
function sentence(text) {
  return String(text || '').split(' ').map((w, i) => (i && !/^[A-Z]{2,}$/.test(w) ? w.toLowerCase() : w)).join(' ');
}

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
    syncTitle();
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
    syncTitle();
  });

  // The window title follows the place: "<View> — Itz Workable", or the app's own title in an app tab.
  function syncTitle() {
    const repo = activeRepo(tabsState);
    const tab = repo && tabsState.tabs.find((t) => t.id === tabsState.activeId);
    if (tab) {
      document.title = tab.title || repo;
      return;
    }
    let name = 'Home';
    if (viewState.view === 'settings') name = 'Settings';
    else if (viewState.view === 'data') name = 'Saved data';
    else if (viewState.view === 'tool') {
      const t = shell.tools.find((x) => x.id === viewState.tool);
      name = t ? sentence(t.title) : 'Tools';
    }
    document.title = name + ' — Itz Workable';
  }

  loadCss();
  const root = document.createElement('nav');
  root.className = 'sb';
  root.setAttribute('aria-label', 'Sidebar');
  slot.replaceChildren(root);

  // Header: the W mark and name open an About menu; the collapse button sits on the same baseline.
  const head = document.createElement('div');
  head.className = 'sb-head';
  const brandBtn = document.createElement('button');
  brandBtn.type = 'button';
  brandBtn.className = 'sb-brand';
  brandBtn.setAttribute('aria-haspopup', 'menu');
  brandBtn.setAttribute('aria-expanded', 'false');
  brandBtn.setAttribute('aria-label', 'Itz Workable, about');
  const mark = document.createElement('img');
  mark.className = 'sb-mark';
  mark.alt = '';
  mark.width = 18;
  mark.height = 18;
  mark.draggable = false;
  mark.src = '/branding/Default.png'; // the same pick the intro makes (w-mark.png when supplied)
  mark.addEventListener('error', () => mark.remove(), { once: true });
  const brandText = document.createElement('span');
  brandText.className = 'sb-brand-text';
  brandText.textContent = 'Itz Workable';
  brandBtn.append(mark, brandText);
  let appInfo = null;
  api.app.info().then((i) => {
    appInfo = i;
    if (i && i.branding && i.branding.wMark) mark.src = '/branding/w-mark.png';
  }, () => {});
  const collapseBtn = document.createElement('button');
  collapseBtn.type = 'button';
  collapseBtn.className = 'icon-btn sb-collapse';
  collapseBtn.append(icon('sidebar'));
  collapseBtn.addEventListener('click', () => {
    hideTip();
    ui.sidebarRail = !ui.sidebarRail;
    ui.sidebarOpen = true;
    shell.setSidebar(true, { rail: ui.sidebarRail });
    syncCollapseBtn();
    scheduleWrite();
  });
  head.append(brandBtn, collapseBtn);
  root.append(head);

  function syncCollapseBtn() {
    collapseBtn.setAttribute('aria-expanded', ui.sidebarRail ? 'false' : 'true');
    collapseBtn.setAttribute('aria-label', ui.sidebarRail ? 'Expand sidebar' : 'Collapse sidebar');
  }

  brandBtn.addEventListener('click', (e) => {
    e.stopPropagation(); // the document click handler would close the menu we are opening
    hideTip();
    if (activeMenu && menuTrigger === brandBtn) {
      closeContextMenu(true);
      return;
    }
    const about = document.createElement('div');
    about.className = 'sb-about';
    const aboutName = document.createElement('div');
    aboutName.className = 'sb-about-name';
    aboutName.textContent = (appInfo && appInfo.name) || 'Itz Workable Launcher';
    const aboutVersion = document.createElement('div');
    aboutVersion.className = 'sb-about-version';
    aboutVersion.textContent = appInfo && appInfo.version ? 'Version ' + appInfo.version : '';
    about.append(aboutName, aboutVersion);
    const items = [];
    if (api.updates && api.updates.check) {
      items.push({
        label: 'Check for updates',
        run: async () => {
          try {
            shell.toast({ text: updateLine(await api.updates.check()) });
          } catch {
            shell.toast({ text: 'Could not check for updates.' });
          }
        },
      });
    }
    items.push({ label: 'Keyboard shortcuts', run: () => document.dispatchEvent(new CustomEvent('launcher:shortcuts')) });
    openMenu({ trigger: brandBtn, label: 'About', header: about, items });
  });

  function row(key, label, iconName, run, opts = {}) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sb-row list-item';
    b.dataset.key = key;
    b.setAttribute('aria-label', label); // the label fades out in rail mode; the tooltip shows it
    const span = document.createElement('span');
    span.className = 'sb-label';
    span.textContent = label;
    b.append(opts.logo ? appMark(opts.logo, 'sb-logo') : icon(iconName), span);
    b.addEventListener('click', run);
    if (opts.onContext) b.addEventListener('contextmenu', (e) => opts.onContext(e, b));
    armTip(b, () => (railMode() ? { label, keys: ROW_KEYS[key], side: 'right' } : null));
    li.append(b);
    if (opts.onMore) {
      li.classList.add('has-more');
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'icon-btn sb-more';
      more.setAttribute('aria-label', 'More actions for ' + label);
      more.setAttribute('aria-haspopup', 'menu');
      more.append(icon('more'));
      more.addEventListener('click', (e) => {
        e.stopPropagation();
        hideTip();
        if (activeMenu && menuTrigger === more) closeContextMenu(true);
        else opts.onMore(e, more);
      });
      li.append(more);
    }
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
    // The whole header row is the toggle; the optional action sits beside it.
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'sb-group-toggle';
    toggle.id = 'sb-group-' + id;
    const text = document.createElement('span');
    text.className = 'sb-group-label';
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
    if (t && t.getAttribute('aria-haspopup')) t.setAttribute('aria-expanded', 'false');
    if (restoreFocus && t && t.isConnected) t.focus();
  }
  document.addEventListener('click', () => closeContextMenu(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeMenu) {
      e.preventDefault();
      closeContextMenu(true);
    }
  });

  // One glass menu for the About popover, the row "…" button and the right-click menu.
  // opts: { trigger, label, items: { label, run }[], header?: Node, x?, y?, align?: 'start' | 'end' }
  function openMenu({ trigger, label, items, header, x, y, align = 'start' }) {
    closeContextMenu(false);
    menuTrigger = trigger;
    const menu = document.createElement('div');
    menu.className = 'menu sb-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', label);
    if (header) menu.append(header, document.createElement('hr'));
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
    document.body.append(menu);
    // From the keyboard (Shift+F10) the event has no pointer position: anchor to the trigger.
    const box = trigger.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    let left = x || (align === 'end' ? box.right - w : box.left);
    let top = y || box.bottom + 4;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    activeMenu = menu;
    if (trigger.getAttribute('aria-haspopup')) trigger.setAttribute('aria-expanded', 'true');
    menu.querySelector('[role="menuitem"]').focus();
  }

  function showAppContextMenu(e, trigger, r, isRecent) {
    e.preventDefault();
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
    const fromPointer = e.type === 'contextmenu' && (e.clientX || e.clientY);
    openMenu({ trigger, label: r.title, items, x: fromPointer ? e.clientX : 0, y: fromPointer ? e.clientY : 0, align: 'end' });
  }

  /* ---------- Tooltip: one glass element, fixed coordinates, after a 400 ms hover ---------- */
  const tip = document.createElement('div');
  tip.className = 'glass sb-tip';
  tip.setAttribute('role', 'tooltip');
  tip.setAttribute('aria-hidden', 'true');
  document.body.append(tip);
  let tipTimer = null;
  function hideTip() {
    clearTimeout(tipTimer);
    tipTimer = null;
    tip.classList.remove('is-on');
  }
  function showTip(target, { label, keys, side }) {
    const text = document.createElement('span');
    text.textContent = label;
    tip.replaceChildren(text);
    if (keys) {
      const caps = document.createElement('span');
      caps.className = 'sb-tip-keys';
      for (const k of keys) {
        const c = document.createElement('kbd');
        c.className = 'kbd';
        c.textContent = k;
        caps.append(c);
      }
      tip.append(caps);
    }
    const r = target.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    let left;
    let top;
    if (side === 'right') {
      left = r.right + 8;
      top = r.top + (r.height - h) / 2;
    } else {
      left = r.left + (r.width - w) / 2;
      top = r.bottom + 6;
    }
    tip.style.left = Math.max(8, Math.min(left, window.innerWidth - w - 8)) + 'px';
    tip.style.top = Math.max(8, Math.min(top, window.innerHeight - h - 8)) + 'px';
    tip.classList.add('is-on');
  }
  // spec() returns { label, keys?, side } or null when this target needs no tooltip right now.
  function armTip(target, spec) {
    const arm = () => {
      hideTip();
      tipTimer = setTimeout(() => {
        tipTimer = null;
        const sp = spec();
        if (sp && target.isConnected) showTip(target, sp);
      }, TIP_DELAY_MS);
    };
    target.addEventListener('pointerenter', arm);
    target.addEventListener('pointerleave', hideTip);
    target.addEventListener('pointerdown', hideTip);
    target.addEventListener('focus', () => {
      if (target.matches(':focus-visible')) arm();
    });
    target.addEventListener('blur', hideTip);
  }
  const railMode = () => document.getElementById('shell').classList.contains('sidebar-rail');
  armTip(collapseBtn, () => ({ label: 'Toggle sidebar', keys: TOGGLE_KEYS, side: 'below' }));
  document.getElementById('sidebar').addEventListener('scroll', hideTip, { passive: true });
  document.addEventListener('keydown', hideTip, true);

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
      ...pinned.map((r) => row('app:' + r.repo, r.title, 'app', () => openApp(api, shell, r), { logo: r.logo, onContext: (e, b) => showAppContextMenu(e, b, r, false), onMore: (e, b) => showAppContextMenu(e, b, r, false) })),
    );
    pinnedGroup.wrap.hidden = pinned.length === 0;

    const recent = recentRows(ui.recentApps, repos);
    recentGroup.list.replaceChildren(
      ...recent.map((r) => row('app:' + r.repo, r.title, 'app', () => openApp(api, shell, r), { logo: r.logo, onContext: (e, b) => showAppContextMenu(e, b, r, true), onMore: (e, b) => showAppContextMenu(e, b, r, true) })),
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
  // The brand folds away in rail mode: keep it out of the tab order and the accessibility tree.
  function syncRail() {
    const rail = shellEl.classList.contains('sidebar-rail');
    brandBtn.tabIndex = rail ? -1 : 0;
    brandBtn.setAttribute('aria-hidden', rail ? 'true' : 'false');
    ui.sidebarRail = rail;
    syncCollapseBtn();
  }
  syncRail();
  new MutationObserver(() => {
    syncRail();
    const open = !shellEl.classList.contains('sidebar-closed');
    if (open === lastOpen) return;
    lastOpen = open;
    ui.sidebarOpen = open;
    scheduleWrite();
  }).observe(shellEl, { attributes: true, attributeFilter: ['class'] });

  await refreshRepos();
  markCurrent();
  syncTitle();
  return () => offTabs();
}
