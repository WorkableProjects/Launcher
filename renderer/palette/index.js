// Command palette (S6): Cmd+K opens it, over a scrim, in #palette.
import { rank, GROUPS } from './match.js';
import { openToolSafe, openApp, readRepos } from '../sidebar/nav.js';
import { icon, appMark } from '../sidebar/icons.js';

const TOOL_ICON = { chat: 'chat', webhooks: 'webhooks', notes: 'notes', status: 'status', utils: 'utils' };

// The real shortcuts from main/menu.js (accelerators), grouped for the sheet.
const SHORTCUT_COLUMNS = [
  [
    { title: 'General', rows: [
      ['Command palette', ['⌘', 'K']],
      ['Home', ['⇧', '⌘', 'H']],
      ['Settings', ['⌘', ',']],
      ['Toggle sidebar', ['⇧', '⌘', 'S']],
      ['Search apps on Home', ['/']],
      ['Keyboard shortcuts', ['?']],
    ] },
    { title: 'View', rows: [
      ['Reload tab', ['⌘', 'R']],
      ['Actual size', ['⌘', '0']],
      ['Zoom in', ['⌘', '+']],
      ['Zoom out', ['⌘', '−']],
      ['Full screen', ['⌃', '⌘', 'F']],
    ] },
  ],
  [
    { title: 'Tabs', rows: [
      ['New tab', ['⌘', 'T']],
      ['Close tab', ['⌘', 'W']],
      ['Next tab', ['⇧', '⌘', ']']],
      ['Previous tab', ['⇧', '⌘', '[']],
      ['Select tab 1 to 9', ['⌘', '1–9']],
      ['Back', ['⌘', '[']],
      ['Forward', ['⌘', ']']],
    ] },
  ],
];

function kbd(text) {
  const k = document.createElement('kbd');
  k.className = 'kbd';
  k.textContent = text;
  return k;
}

function isTyping(t) {
  return !!(t && t.nodeType === 1 && (t.matches('input, textarea, select') || t.isContentEditable));
}

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/palette/palette.css';
  document.head.append(link);
}

export function mount(ctx) {
  const { api, slot, bus, shell } = ctx;
  let open = false;
  let state = null; // { scrim, input, list, items, shown, index, returnFocus, prevTab, chosen }
  let sheet = null; // { backdrop, returnFocus, onKey }
  let activeTab = 'home';

  bus.on('palette:open', () => {
    closeSheet();
    if (!open) openPalette();
  });
  loadCss();

  // "?" opens the shortcuts sheet when no tab is showing and focus is not in a field.
  api.on('tabs:changed', (snap) => {
    activeTab = (snap && snap.activeId) || 'home';
  });
  if (api.tabs && api.tabs.list) api.tabs.list().then((snap) => { activeTab = (snap && snap.activeId) || 'home'; }, () => {});
  document.addEventListener('keydown', (e) => {
    if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (open || sheet || activeTab !== 'home' || isTyping(e.target) || document.querySelector('.modal-backdrop')) return;
    e.preventDefault();
    openSheet();
  });

  function closeSheet() {
    if (!sheet) return;
    const s = sheet;
    sheet = null;
    document.removeEventListener('keydown', s.onKey, true);
    s.backdrop.remove();
    if (s.returnFocus && s.returnFocus.isConnected && s.returnFocus.focus) s.returnFocus.focus();
  }

  function openSheet() {
    if (sheet) return;
    const returnFocus = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const modal = document.createElement('div');
    modal.className = 'modal ks-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'ks-title');

    const head = document.createElement('div');
    head.className = 'ks-head';
    const title = document.createElement('h2');
    title.className = 'modal-title';
    title.id = 'ks-title';
    title.textContent = 'Keyboard shortcuts';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.setAttribute('aria-label', 'Close shortcuts');
    closeBtn.title = 'Close';
    closeBtn.append(icon('close'));
    closeBtn.addEventListener('click', closeSheet);
    head.append(title, closeBtn);

    const cols = document.createElement('div');
    cols.className = 'ks-cols';
    for (const col of SHORTCUT_COLUMNS) {
      const c = document.createElement('div');
      c.className = 'ks-col';
      for (const sec of col) {
        const h = document.createElement('h3');
        h.className = 'ks-section';
        h.textContent = sec.title;
        const ul = document.createElement('ul');
        ul.className = 'ks-list';
        for (const [label, keys] of sec.rows) {
          const li = document.createElement('li');
          li.className = 'ks-row';
          const name = document.createElement('span');
          name.textContent = label;
          const group = document.createElement('span');
          group.className = 'ks-keys';
          group.append(...keys.map(kbd));
          li.append(name, group);
          ul.append(li);
        }
        c.append(h, ul);
      }
      cols.append(c);
    }
    modal.append(head, cols);
    backdrop.append(modal);

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeSheet();
      } else if (e.key === 'Tab') {
        e.preventDefault(); // the close button is the only stop
        closeBtn.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) closeSheet();
    });
    document.body.append(backdrop);
    sheet = { backdrop, returnFocus, onKey };
    closeBtn.focus();
  }

  async function buildItems() {
    const repos = await readRepos(api);
    const items = [];
    for (const r of repos) {
      items.push({ id: 'app:' + r.name, label: r.title || r.name, words: [r.name, r.url || ''], group: 'Apps', hint: 'Open app', logo: r.logo, icon: 'app', run: () => openApp(api, shell, r) });
    }
    for (const t of shell.tools) {
      items.push({ id: 'tool:' + t.id, label: t.title, group: 'Tools', hint: 'Open tool', icon: TOOL_ICON[t.id] || 'app', run: () => openToolSafe(shell, t.id) });
    }
    items.push({ id: 'go:home', label: 'Home', group: 'Go to', keys: ['⇧', '⌘', 'H'], icon: 'home', run: () => shell.show('home') });
    items.push({ id: 'go:settings', label: 'Settings', group: 'Go to', keys: ['⌘', ','], icon: 'settings', run: () => shell.show('settings') });
    items.push({ id: 'go:data', label: 'Saved data', group: 'Go to', icon: 'data', run: () => shell.show('data') });
    items.push({
      id: 'act:sidebar',
      label: 'Toggle sidebar',
      group: 'Actions',
      keys: ['⇧', '⌘', 'S'],
      icon: 'sidebar',
      keepTab: true,
      run: () => shell.setSidebar(document.getElementById('shell').classList.contains('sidebar-closed')),
    });
    items.push({
      id: 'act:shortcuts',
      label: 'Keyboard shortcuts',
      words: ['shortcuts', 'keys', 'help', 'keyboard'],
      group: 'Actions',
      keys: ['?'],
      icon: 'keys',
      run: () => openSheet(),
    });
    items.push({
      id: 'act:intro',
      label: 'Preview intro',
      words: ['welcome', 'animation'],
      group: 'Actions',
      icon: 'play',
      run: () => bus.emit('intro:preview', {}),
    });
    items.push({
      id: 'act:status',
      label: 'Check App Status',
      words: ['ping', 'health'],
      group: 'Actions',
      icon: 'status',
      run: () => openToolSafe(shell, 'status'),
    });
    return items;
  }

  async function openPalette() {
    open = true;
    const s = { items: [], shown: [], index: 0, returnFocus: document.activeElement, prevTab: null, tabReady: Promise.resolve(), chosen: false };
    state = s;

    const scrim = document.createElement('div');
    scrim.className = 'pal-scrim';
    const dialog = document.createElement('div');
    dialog.className = 'pal-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Command palette');
    const head = document.createElement('div');
    head.className = 'pal-head';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'pal-input';
    input.placeholder = 'Search apps, tools and settings';
    input.setAttribute('aria-label', 'Search apps, tools and settings');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', 'pal-list');
    input.setAttribute('aria-autocomplete', 'list');
    input.autocomplete = 'off';
    input.spellcheck = false;
    head.append(icon('search'), input);
    const list = document.createElement('ul');
    list.className = 'pal-list';
    list.id = 'pal-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Results');
    const foot = document.createElement('div');
    foot.className = 'pal-foot';
    foot.setAttribute('aria-hidden', 'true');
    for (const [keys, text] of [[['↑', '↓'], 'to move'], [['↵'], 'to open'], [['esc'], 'to close']]) {
      const span = document.createElement('span');
      span.className = 'pal-foot-item';
      span.append(...keys.map(kbd), ' ' + text);
      foot.append(span);
    }
    dialog.append(head, list, foot);
    scrim.append(dialog);
    slot.replaceChildren(scrim);
    Object.assign(s, { scrim, input, list });

    // Native tab views cover the page: step back to Home and remember the tab.
    s.tabReady = (async () => {
      try {
        const snap = await api.tabs.list();
        if (snap && snap.activeId && snap.activeId !== 'home') {
          s.prevTab = snap.activeId;
          await api.tabs.activate('home');
        }
      } catch {
        /* tabs not available: nothing to step back from */
      }
    })();

    input.addEventListener('input', () => render(true));
    input.addEventListener('keydown', onKey);
    scrim.addEventListener('mousedown', (e) => {
      if (e.target === scrim) close(false);
    });
    list.addEventListener('mousemove', (e) => {
      const li = e.target.closest('[role="option"]');
      if (li && Number(li.dataset.i) !== s.index) select(Number(li.dataset.i));
    });
    list.addEventListener('click', (e) => {
      const li = e.target.closest('[role="option"]');
      if (li) run(s.shown[Number(li.dataset.i)]);
    });

    input.focus();
    s.items = await buildItems();
    if (state === s) render(false);
  }

  function render(resetIndex) {
    const s = state;
    if (!s) return;
    if (resetIndex) s.index = 0;
    s.shown = rank(s.items, s.input.value);
    s.index = Math.min(s.index, Math.max(0, s.shown.length - 1));
    const nodes = [];
    if (!s.shown.length) {
      const p = document.createElement('li');
      p.className = 'pal-empty';
      p.setAttribute('role', 'presentation');
      p.textContent = 'No matches.';
      nodes.push(p);
    }
    let lastGroup = null;
    s.shown.forEach((item, i) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        const g = document.createElement('li');
        g.className = 'pal-group';
        g.setAttribute('role', 'presentation');
        g.textContent = GROUPS.includes(item.group) ? item.group : String(item.group);
        nodes.push(g);
      }
      const li = document.createElement('li');
      li.className = 'pal-option';
      li.id = 'pal-opt-' + i;
      li.dataset.i = String(i);
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', i === s.index ? 'true' : 'false');
      const lead = document.createElement('span');
      lead.className = 'pal-icon';
      lead.append(item.logo ? appMark(item.logo, 'pal-logo') : icon(item.icon || 'app'));
      const label = document.createElement('span');
      label.className = 'pal-label';
      label.textContent = item.label;
      li.append(lead, label);
      if (item.keys) {
        const hint = document.createElement('span');
        hint.className = 'pal-hint';
        hint.append(...item.keys.map(kbd));
        li.append(hint);
      } else if (item.hint) {
        const hint = document.createElement('span');
        hint.className = 'pal-hint pal-hint-text';
        hint.textContent = item.hint;
        li.append(hint);
      }
      nodes.push(li);
    });
    s.list.replaceChildren(...nodes);
    syncActive();
  }

  function syncActive() {
    const s = state;
    for (const li of s.list.querySelectorAll('[role="option"]')) {
      li.setAttribute('aria-selected', Number(li.dataset.i) === s.index ? 'true' : 'false');
    }
    if (s.shown.length) {
      s.input.setAttribute('aria-activedescendant', 'pal-opt-' + s.index);
      const el = s.list.querySelector('#pal-opt-' + s.index);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    } else {
      s.input.removeAttribute('aria-activedescendant');
    }
  }

  function select(i) {
    state.index = i;
    syncActive();
  }

  function onKey(e) {
    const s = state;
    if (e.key === 'Escape') {
      e.preventDefault();
      close(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!s.shown.length) return;
      const n = s.shown.length;
      select((s.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (s.shown[s.index]) run(s.shown[s.index]);
    } else if (e.key === 'Tab') {
      e.preventDefault(); // focus stays on the input while the palette is open
    }
  }

  async function run(item) {
    const s = state;
    if (!s || !item) return;
    s.chosen = true;
    // An action that stays on the same screen goes back to the tab the user was on.
    const restore = item.keepTab;
    await close(restore ? false : true);
    try {
      await item.run();
    } catch (e) {
      shell.toast({ text: String((e && e.message) || e).replace(/^\[[A-Z_]+\]\s*/, '') });
    }
  }

  // chose: true when an item runs (it decides what to show); false re-activates the old tab.
  async function close(chose) {
    const s = state;
    if (!s) return;
    state = null;
    open = false;
    slot.replaceChildren();
    await s.tabReady;
    if (!chose && s.prevTab) await api.tabs.activate(s.prevTab).catch(() => {});
    const back = s.returnFocus;
    if (!s.prevTab || chose) {
      if (back && back.isConnected && back.focus) back.focus();
    }
  }
}
