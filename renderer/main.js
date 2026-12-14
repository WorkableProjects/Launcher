// Shell bootstrap (S0): bus, view switching, toasts, tab-area bounds, module mounting.
// Sections plug in through the entries in shared/contract.js (RENDERER_MODULES and TOOLS).
//
// A module entry exports mount(ctx), sync or async. A tool entry exports `tool`:
//   { id, title, keywords?, mount(el, ctx), unmount?() }
// Modules mount in parallel: subscribe to bus events before the first await in mount().
// ctx = { api, slot, bus, shell }
//   api    window.launcher (the preload API)
//   slot   the module's element, or null for modules without a slot
//   bus    { on(event, cb) -> off, emit(event, payload) }   events: contract BUS_EVENTS
//   shell  { show(view, opts), current(), openTool(id), tools: { id, title }[], toast(opts), setSidebar(open) }

const C = window.LAUNCHER_CONTRACT;
const api = window.launcher;
const started = performance.now();
performance.mark('launcher:shell-start');
const $ = (id) => document.getElementById(id);

/* ---------- Bus ---------- */
const listeners = new Map();
// Once-per-launch facts: a subscriber that arrives after the event still hears it (asynchronously).
const STICKY = new Set(['intro:done', 'home:ready']);
const last = new Map();
const bus = {
  on(event, cb) {
    if (!C.BUS_EVENTS.includes(event)) throw new Error('[INVALID] unknown bus event: ' + event);
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(cb);
    if (last.has(event)) {
      const payload = last.get(event);
      queueMicrotask(() => {
        if (!listeners.get(event).has(cb)) return;
        try {
          cb(payload);
        } catch (e) {
          console.error('[bus]', event, e);
        }
      });
    }
    return () => listeners.get(event).delete(cb);
  },
  emit(event, payload) {
    if (!C.BUS_EVENTS.includes(event)) throw new Error('[INVALID] unknown bus event: ' + event);
    if (STICKY.has(event)) last.set(event, payload || {});
    for (const cb of listeners.get(event) || []) {
      try {
        cb(payload || {});
      } catch (e) {
        console.error('[bus]', event, e);
      }
    }
  },
};

/* ---------- Views ---------- */
const VIEWS = ['home', 'settings', 'data', 'tool'];
let currentView = { view: 'home' };
let activeTool = null; // { id, tool }

async function show(view, opts = {}) {
  if (!VIEWS.includes(view)) throw new Error('[INVALID] unknown view: ' + view);
  if (view === 'tool') {
    await openTool(opts.tool);
    return;
  }
  setView(view);
}

function setView(view, tool) {
  for (const pane of document.querySelectorAll('[data-view]')) {
    const show = pane.dataset.view === view;
    // Entrance motion plays when a view appears; once settled, re-renders inside it (a status
    // poll, a new conversation) do not replay it. shell.css keys off data-settled.
    if (show && pane.hidden) {
      delete pane.dataset.settled;
      clearTimeout(pane._settle);
      pane._settle = setTimeout(() => { pane.dataset.settled = ''; }, 900);
    }
    pane.hidden = !show;
  }
  currentView = tool ? { view, tool } : { view };
  // Shell views sit under the Home tab, so app tabs step aside.
  if (api.tabs && api.tabs.activate) api.tabs.activate('home').catch(() => {});
  bus.emit('view:shown', currentView);
}

/* ---------- Tools ---------- */
const toolMeta = C.TOOLS.map((t) => ({ id: t.id, entry: t.entry, title: t.title }));
const toolCache = new Map();

async function loadTool(id) {
  if (toolCache.has(id)) return toolCache.get(id);
  const meta = toolMeta.find((t) => t.id === id);
  if (!meta) throw new Error('[INVALID] unknown tool: ' + id);
  const mod = await importIfPresent(meta.entry);
  if (!mod || !mod.tool) throw new Error('[NOT_IMPLEMENTED] tool ' + id);
  toolCache.set(id, mod.tool);
  return mod.tool;
}

async function openTool(id) {
  const el = $('tool');
  const tool = await loadTool(id);
  if (!activeTool || activeTool.id !== id) {
    if (activeTool && typeof activeTool.tool.unmount === 'function') activeTool.tool.unmount();
    el.replaceChildren();
    el.setAttribute('aria-label', tool.title);
    await tool.mount(el, makeCtx(el));
    activeTool = { id, tool };
  }
  setView('tool', id);
}

/* ---------- Toasts ---------- */
function toast({ text, tone, action, timeout = 6000 } = {}) {
  const el = document.createElement('div');
  el.className = 'toast' + (tone ? ' toast-' + tone : '');
  const span = document.createElement('span');
  span.textContent = text;
  el.append(span);
  const close = () => el.remove();
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.addEventListener('click', () => {
      close();
      action.run();
    });
    el.append(b);
  }
  $('toasts').append(el);
  if (timeout) setTimeout(close, timeout);
  return close;
}
bus.on('toast', (p) => toast(p));

/* ---------- Confirmation dialog ---------- */
function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', destructive = false } = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const dialog = document.createElement('div');
    dialog.className = 'modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const heading = document.createElement('h2');
    heading.className = 'modal-title';
    heading.textContent = title || 'Confirm action';
    const body = document.createElement('p');
    body.className = 'modal-body';
    body.textContent = message || '';
    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-secondary';
    cancelBtn.textContent = cancelLabel;
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'btn ' + (destructive ? 'btn-danger' : 'btn-primary');
    okBtn.textContent = confirmLabel;
    actions.append(cancelBtn, okBtn);
    dialog.append(heading, body, actions);
    backdrop.append(dialog);

    const finish = (result) => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });
    cancelBtn.addEventListener('click', () => finish(false));
    okBtn.addEventListener('click', () => finish(true));
    document.body.append(backdrop);
    (destructive ? cancelBtn : okBtn).focus();
  });
}

/* ---------- Sidebar ---------- */
function setSidebar(open, { rail = false } = {}) {
  $('shell').classList.toggle('sidebar-closed', !open && !rail);
  $('shell').classList.toggle('sidebar-rail', Boolean(rail));
  reportBounds();
}

/* ---------- Tab content bounds ---------- */
function reportBounds() {
  if (!api.tabs || !api.tabs.setContentBounds) return;
  const r = $('view').getBoundingClientRect();
  api.tabs.setContentBounds({
    x: Math.round(r.left),
    y: Math.round(r.top),
    width: Math.round(r.width),
    height: Math.round(r.height),
  });
}
new ResizeObserver(reportBounds).observe($('view'));
window.addEventListener('resize', reportBounds);

/* ---------- Menu commands handled by the shell ---------- */
if (api.on) {
  api.on('menu:command', ({ command, tool }) => {
    if (command === 'view:home') show('home');
    else if (command === 'view:settings') show('settings');
    else if (command === 'view:data') show('data');
    else if (command === 'tool:open' && tool) openTool(tool).catch((e) => toast({ text: errorText(e) }));
    else if (command === 'sidebar:toggle') setSidebar($('shell').classList.contains('sidebar-closed'));
    else if (command === 'palette:open') bus.emit('palette:open');
  });
}

function errorText(e) {
  return String((e && e.message) || e).replace(/^\[[A-Z_]+\]\s*/, '');
}

/* ---------- Mounting ---------- */
const shell = {
  show,
  current: () => ({ ...currentView }),
  openTool,
  tools: toolMeta.map((t) => ({ id: t.id, title: t.title })),
  toast,
  confirm: confirmDialog,
  setSidebar,
};

function makeCtx(slot) {
  return { api, slot, bus, shell };
}

async function importIfPresent(entry) {
  const url = '/' + entry;
  const head = await fetch(url, { method: 'HEAD' }).catch(() => null);
  if (!head || !head.ok) return null;
  return import(url);
}

async function mountAll() {
  const mounted = [];
  const failed = [];
  await Promise.all(
    C.RENDERER_MODULES.map(async (m) => {
      const slot = m.slot ? $(m.slot) : null;
      try {
        const mod = await importIfPresent(m.entry);
        if (!mod) {
          if (slot && m.slot !== 'toasts') emptySlot(slot, m.id);
          return;
        }
        if (typeof mod.mount !== 'function') throw new Error('no mount() export');
        await mod.mount(makeCtx(slot));
        mounted.push(m.id);
      } catch (e) {
        console.error('[shell] mount failed:', m.id, e);
        failed.push({ id: m.id, error: errorText(e) });
      }
    }),
  );
  return { mounted, failed };
}

// Placeholder for a slot whose section is not built yet. Only ever seen during the build.
function emptySlot(slot, id) {
  if (['home', 'settings', 'data'].includes(id)) {
    const p = document.createElement('p');
    p.className = 'slot-empty';
    p.textContent = 'Not built yet: ' + id + '.';
    slot.replaceChildren(p);
  }
}

/* ---------- Spotlight (v0.0.3) ----------
   Surfaces that catch light under the pointer (.spot, .card, .group, .empty-state, Home tiles)
   read --mx/--my; one delegated listener writes them, once per frame. */
const SPOT = '.spot, .card, .group, .empty-state, #home .tile';
let spotFrame = 0;
let spotEvent = null;
document.addEventListener('pointermove', (e) => {
  spotEvent = e;
  if (spotFrame) return;
  spotFrame = requestAnimationFrame(() => {
    spotFrame = 0;
    const t = spotEvent && spotEvent.target instanceof Element ? spotEvent.target.closest(SPOT) : null;
    if (!t) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', Math.round(spotEvent.clientX - r.left) + 'px');
    t.style.setProperty('--my', Math.round(spotEvent.clientY - r.top) + 'px');
  });
}, { passive: true });

/* ---------- Sliding segmented thumb (v0.0.3) ----------
   Every .seg gets one glass .seg-thumb that glides to the selected option. Modules build their
   segmented controls however they like; this watches the DOM and keeps thumbs in place. */
const SEG_ON = 'button[aria-checked="true"], button[aria-selected="true"], button.is-on';
function placeThumbs() {
  for (const seg of document.querySelectorAll('.seg')) {
    let thumb = seg.querySelector(':scope > .seg-thumb');
    const on = seg.querySelector(':scope > ' + SEG_ON.split(', ').join(', :scope > '));
    if (!on || !seg.offsetParent) {
      if (thumb) thumb.style.opacity = '0';
      continue;
    }
    const fresh = !thumb;
    if (fresh) {
      thumb = document.createElement('span');
      thumb.className = 'seg-thumb no-anim';
      thumb.setAttribute('aria-hidden', 'true');
      seg.prepend(thumb);
      seg.classList.add('has-thumb');
    }
    thumb.style.opacity = '1';
    thumb.style.width = on.offsetWidth + 'px';
    thumb.style.height = on.offsetHeight + 'px';
    thumb.style.transform = 'translateX(' + (on.offsetLeft - 1) + 'px)';
    if (fresh) requestAnimationFrame(() => thumb.classList.remove('no-anim'));
  }
}
let thumbFrame = 0;
const queueThumbs = () => {
  if (!thumbFrame) thumbFrame = requestAnimationFrame(() => { thumbFrame = 0; placeThumbs(); });
};
new MutationObserver((records) => {
  for (const r of records) {
    const t = r.target;
    if (t.nodeType === 1 && (t.classList.contains('seg') || (t.parentElement && t.parentElement.classList.contains('seg')) || ((r.type === 'childList' || r.attributeName === 'hidden') && t.querySelector && t.querySelector('.seg')))) {
      queueThumbs();
      return;
    }
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'aria-selected', 'class', 'hidden'] });
window.addEventListener('resize', queueThumbs);

if (!api || !C) {
  document.body.textContent = 'The launcher could not start: preload or contract missing.';
} else {
  mountAll().then(({ mounted, failed }) => {
    // Without an intro module nobody else would say the intro is over.
    if (!mounted.includes('intro')) bus.emit('intro:done', { skipped: true });
    reportBounds();
    // The first view never went through show(): settle it too once its entrance has played.
    setTimeout(() => {
      for (const pane of document.querySelectorAll('[data-view]:not([hidden])')) pane.dataset.settled = '';
    }, 900);
    performance.mark('launcher:shell-ready');
    performance.measure('launcher:startup', 'launcher:shell-start', 'launcher:shell-ready');
    api.app.rendererReady({ mounted, failed, ms: Math.round(performance.now() - started) });
  });
}
