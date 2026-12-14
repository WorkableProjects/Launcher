// Update toasts (S7). Mounts into #toasts next to the shell's own toasts; never clears the slot.
// ready: "Update ready" with Restart to update and Later. manual: link to the releases page.
// Errors are toasted only after a check the user started (the state carries userInitiated).

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/updates/updates.css';
  document.head.append(link);
}

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids) if (kid != null) el.append(kid);
  return el;
}

function errorText(e) {
  return String((e && e.message) || e).replace(/^\[[A-Z_]+\]\s*/, '');
}

export function mount(ctx) {
  const { api, slot, bus } = ctx;
  loadCss();

  let el = null;
  let shownKey = null;
  const dismissed = new Set();

  function remove() {
    if (el) el.remove();
    el = null;
    shownKey = null;
  }

  function show(key, node) {
    if (dismissed.has(key) || shownKey === key) return;
    remove();
    el = node;
    shownKey = key;
    slot.append(el);
  }

  function dismiss(key) {
    dismissed.add(key);
    remove();
  }

  function readyToast(state) {
    const key = 'ready:' + state.version;
    const restart = h('button', { type: 'button', class: 'update-primary', text: 'Restart to update' });
    restart.addEventListener('click', async () => {
      restart.disabled = true;
      try {
        await api.updates.install();
      } catch (e) {
        restart.disabled = false;
        bus.emit('toast', { text: errorText(e) });
      }
    });
    const later = h('button', { type: 'button', class: 'update-quiet', text: 'Later' });
    later.addEventListener('click', () => dismiss(key));
    show(
      key,
      h(
        'div',
        { class: 'toast update-toast', role: 'group', 'aria-label': 'Update ready' },
        h('div', { class: 'update-text' }, h('strong', { text: 'Update ready: version ' + state.version + '.' }), h('span', { text: 'Installs when you quit.' })),
        h('div', { class: 'update-actions' }, restart, later),
      ),
    );
  }

  function manualToast(state) {
    const key = 'manual:' + state.version;
    const open = h('button', { type: 'button', class: 'update-primary', text: 'Open download page' });
    open.addEventListener('click', () => {
      api.app.openExternal(state.releaseUrl).catch((e) => bus.emit('toast', { text: errorText(e) }));
    });
    const close = h('button', { type: 'button', class: 'update-quiet', text: 'Dismiss' });
    close.addEventListener('click', () => dismiss(key));
    show(
      key,
      h(
        'div',
        { class: 'toast update-toast', role: 'group', 'aria-label': 'Update available' },
        h(
          'div',
          { class: 'update-text' },
          h('strong', { text: 'Version ' + state.version + ' is available.' }),
          h('span', { text: 'Download it, then use Open Anyway once (System Settings > Privacy & Security).' }),
        ),
        h('div', { class: 'update-actions' }, open, close),
      ),
    );
  }

  function apply(state, fromEvent) {
    if (!state) return;
    if (state.status === 'ready' && state.version) readyToast(state);
    else if (state.status === 'manual' && state.version && state.releaseUrl) manualToast(state);
    else if (state.status === 'error' && fromEvent && state.userInitiated && state.error) bus.emit('toast', { text: state.error, timeout: 6000 });
    else if (state.status !== 'ready' && state.status !== 'manual' && state.status !== 'checking' && state.status !== 'downloading') remove();
  }

  // Subscribe before the first await (modules mount in parallel).
  api.on('updates:state', (s) => apply(s, true));
  api.updates.getState().then((s) => apply(s, false), () => {});
}
