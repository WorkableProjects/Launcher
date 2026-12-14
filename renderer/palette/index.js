// Command palette (S6): Cmd+K opens it, over a scrim, in #palette.
import { rank, GROUPS } from './match.js';
import { openToolSafe, openApp, readRepos } from '../sidebar/nav.js';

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

  bus.on('palette:open', () => {
    if (!open) openPalette();
  });
  loadCss();

  async function buildItems() {
    const repos = await readRepos(api);
    const items = [];
    for (const r of repos) {
      items.push({ id: 'app:' + r.name, label: r.title || r.name, words: [r.name, r.url || ''], group: 'Apps', hint: 'Open app', run: () => openApp(api, shell, r) });
    }
    for (const t of shell.tools) {
      items.push({ id: 'tool:' + t.id, label: t.title, group: 'Tools', hint: 'Open tool', run: () => openToolSafe(shell, t.id) });
    }
    items.push({ id: 'go:home', label: 'Home', group: 'Go to', hint: '⇧⌘H', run: () => shell.show('home') });
    items.push({ id: 'go:settings', label: 'Settings', group: 'Go to', hint: '⌘,', run: () => shell.show('settings') });
    items.push({ id: 'go:data', label: 'Saved data', group: 'Go to', run: () => shell.show('data') });
    items.push({
      id: 'act:sidebar',
      label: 'Toggle sidebar',
      group: 'Actions',
      hint: '⇧⌘S',
      keepTab: true,
      run: () => shell.setSidebar(document.getElementById('shell').classList.contains('sidebar-closed')),
    });
    items.push({
      id: 'act:intro',
      label: 'Preview intro',
      words: ['welcome', 'animation'],
      group: 'Actions',
      run: () => bus.emit('intro:preview', {}),
    });
    items.push({
      id: 'act:status',
      label: 'Check App Status',
      words: ['ping', 'health'],
      group: 'Actions',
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
    const list = document.createElement('ul');
    list.className = 'pal-list';
    list.id = 'pal-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Results');
    dialog.append(input, list);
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
      const label = document.createElement('span');
      label.textContent = item.label;
      li.append(label);
      if (item.hint) {
        const hint = document.createElement('span');
        hint.className = 'pal-hint';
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
