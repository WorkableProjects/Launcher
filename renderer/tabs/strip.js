// The tab strip (S1): Home, one tab per app, a "+" button, and the toolbar for the active app tab.
// Keyed updates: elements are reused so focus and drag survive `tabs:changed` bursts.
import { el, icon, iconButton } from './dom.js';
import { flip } from '/renderer/motion/flip.js';

const DRAG_THRESHOLD = 4;

export function createStrip({ slot, api, onHome, onNew }) {
  const list = el('div', { class: 'ts-list', role: 'tablist', 'aria-label': 'Open apps' });
  const homeIcon = el('span', { class: 'ts-mark ts-home-icon', 'aria-hidden': 'true' });
  homeIcon.append(icon('home'));
  const homeTab = el('div', { class: 'ts-tab ts-home', role: 'tab', 'data-id': 'home', 'aria-label': 'Home' }, [
    homeIcon,
    el('span', { class: 'ts-title', text: 'Home' }),
  ]);
  list.append(homeTab);
  const plus = iconButton('plus', 'New tab', onNew);
  plus.classList.add('ts-plus');
  const wrap = el('div', { class: 'ts-tabs' }, [list, plus]);

  const btnBack = iconButton('back', 'Back', () => act('back'));
  const btnForward = iconButton('forward', 'Forward', () => act('forward'));
  const btnReload = iconButton('reload', 'Reload', () => act('reload'));
  const btnExternal = iconButton('external', 'Open in external browser', () => {
    const t = activeTab();
    if (t && api.app && api.app.openExternal) api.app.openExternal(t.url).catch(() => {});
  });
  const lock = el('span', { class: 'ts-lock' });
  const host = el('span', { class: 'ts-host' });
  const toolbar = el('div', { class: 'ts-toolbar', role: 'toolbar', 'aria-label': 'Page controls', hidden: true }, [
    btnBack,
    btnForward,
    btnReload,
    el('span', { class: 'ts-site' }, [lock, host]),
    btnExternal,
  ]);
  slot.replaceChildren(wrap, toolbar);

  let snap = { tabs: [], activeId: 'home' };
  let logos = new Map();
  const nodes = new Map(); // id -> element
  let dragging = false;
  let suppressClick = false;
  let shownActive = 'home'; // the tab last scrolled into view

  const activeTab = () => snap.tabs.find((t) => t.id === snap.activeId) || null;
  function act(name) {
    const t = activeTab();
    if (t) api.tabs[name](t.id).catch(() => {});
  }

  function activate(id) {
    if (id === 'home') return onHome();
    return api.tabs.activate(id).catch(() => {});
  }

  /* ---------- Rendering ---------- */

  function makeTab(id) {
    const node = el('div', { class: 'ts-tab', role: 'tab', 'data-id': id });
    const mark = el('span', { class: 'ts-mark', 'aria-hidden': 'true' });
    const title = el('span', { class: 'ts-title' });
    const close = el('button', { type: 'button', class: 'ts-close', tabindex: '-1' });
    close.append(icon('close'));
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      api.tabs.close(id).catch(() => {});
    });
    const line = el('span', { class: 'ts-line', 'aria-hidden': 'true' });
    node.append(mark, title, close, line);
    return node;
  }

  function fillMark(node, tab) {
    const mark = node.querySelector('.ts-mark');
    const src = tab.favicon || logos.get(tab.repo) || '';
    let img = mark.firstElementChild;
    if (tab.crashed || tab.error) {
      mark.className = 'ts-mark ts-flag';
      mark.replaceChildren(icon('alert'));
    } else if (src) {
      mark.className = 'ts-mark';
      if (!img || img.tagName !== 'IMG') {
        img = el('img', { alt: '' });
        mark.replaceChildren(img);
      }
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
      img.onerror = () => {
        img.remove();
        mark.textContent = (tab.title || tab.repo).charAt(0).toUpperCase();
      };
    } else {
      mark.className = 'ts-mark';
      mark.textContent = (tab.title || tab.repo).charAt(0).toUpperCase();
    }
  }

  function statusText(tab) {
    if (tab.crashed) return ', stopped';
    if (tab.error) return ', did not load';
    if (tab.loading) return ', loading';
    return '';
  }

  // Neighbours slide into place when tabs open, close or move (S4's FLIP helper). Not while dragging:
  // the dragged tab follows the pointer itself.
  function render() {
    if (dragging) renderNow();
    else flip(list, renderNow);
  }

  function renderNow() {
    const active = snap.activeId;
    const seen = new Set();
    homeTab.setAttribute('aria-selected', String(active === 'home'));
    homeTab.tabIndex = active === 'home' ? 0 : -1;
    homeTab.classList.toggle('is-active', active === 'home');

    snap.tabs.forEach((tab, i) => {
      seen.add(tab.id);
      let node = nodes.get(tab.id);
      if (!node) {
        node = makeTab(tab.id);
        nodes.set(tab.id, node);
      }
      const isActive = tab.id === active;
      node.setAttribute('aria-selected', String(isActive));
      node.tabIndex = isActive ? 0 : -1;
      node.classList.toggle('is-active', isActive);
      node.classList.toggle('is-loading', tab.loading);
      node.setAttribute('aria-label', tab.title + statusText(tab));
      node.title = tab.title + ' (' + tab.host + ')';
      node.querySelector('.ts-title').textContent = tab.title;
      const close = node.querySelector('.ts-close');
      close.setAttribute('aria-label', 'Close ' + tab.title);
      close.title = 'Close ' + tab.title;
      fillMark(node, tab);
      if (!dragging) {
        const at = list.children[i + 1] || null;
        if (at !== node) list.insertBefore(node, at);
      }
    });
    for (const [id, node] of nodes) {
      if (!seen.has(id)) {
        node.remove();
        nodes.delete(id);
      }
    }
    renderToolbar();
    // Tabs shrink first, then the list scrolls: keep the active one in view when it changes.
    if (active !== shownActive) {
      shownActive = active;
      const cur = active === 'home' ? homeTab : nodes.get(active);
      if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  function renderToolbar() {
    const t = activeTab();
    toolbar.hidden = !t;
    if (!t) return;
    btnBack.disabled = !t.canGoBack;
    btnForward.disabled = !t.canGoForward;
    lock.replaceChildren(icon(t.secure ? 'lockClosed' : 'lockOpen'));
    lock.classList.toggle('is-insecure', !t.secure);
    lock.setAttribute('role', 'img');
    lock.setAttribute('aria-label', t.secure ? 'Secure connection' : 'Connection is not secure');
    host.textContent = t.host;
  }

  /* ---------- Keyboard ---------- */

  list.addEventListener('keydown', (e) => {
    const tabsEls = [...list.querySelectorAll('[role="tab"]')];
    const i = tabsEls.indexOf(document.activeElement);
    if (i < 0) return;
    const focus = (n) => {
      e.preventDefault();
      tabsEls[(n + tabsEls.length) % tabsEls.length].focus();
    };
    const id = tabsEls[i].dataset.id;
    if (e.key === 'ArrowRight') focus(i + 1);
    else if (e.key === 'ArrowLeft') focus(i - 1);
    else if (e.key === 'Home') focus(0);
    else if (e.key === 'End') focus(tabsEls.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate(id);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && id !== 'home') {
      e.preventDefault();
      // Keep focus in the strip: the neighbour to the right, else left, else Home.
      const next = tabsEls[i + 1] || tabsEls[i - 1];
      api.tabs.close(id).catch(() => {});
      if (next) next.focus();
    }
  });

  /* ---------- Pointer: click, middle-click, drag to reorder ---------- */

  list.addEventListener('click', (e) => {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const node = e.target.closest('[role="tab"]');
    if (node && !e.target.closest('.ts-close')) activate(node.dataset.id);
  });
  list.addEventListener('auxclick', (e) => {
    const node = e.target.closest('[role="tab"]');
    if (e.button === 1 && node && node.dataset.id !== 'home') {
      e.preventDefault();
      api.tabs.close(node.dataset.id).catch(() => {});
    }
  });
  list.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault(); // no autoscroll
  });

  list.addEventListener('pointerdown', (e) => {
    const node = e.target.closest('[role="tab"]');
    if (e.button !== 0 || !node || node.dataset.id === 'home' || e.target.closest('.ts-close')) return;
    const order = [...list.querySelectorAll('[role="tab"]')].filter((n) => n.dataset.id !== 'home');
    const from = order.indexOf(node);
    if (from < 0) return;
    const rects = order.map((n) => n.getBoundingClientRect());
    const startX = e.clientX;
    const pointerId = e.pointerId;
    let target = from;
    let started = false;

    const move = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const raw = ev.clientX - startX;
      if (!started) {
        if (Math.abs(raw) < DRAG_THRESHOLD) return;
        started = true;
        dragging = true;
        node.classList.add('is-dragging');
        try {
          node.setPointerCapture(pointerId);
        } catch {
          // capture is best effort
        }
      }
      const min = rects[0].left - rects[from].left;
      const max = rects[rects.length - 1].right - rects[from].right;
      const dx = Math.max(min, Math.min(max, raw));
      node.style.transform = 'translateX(' + dx + 'px)';
      const center = rects[from].left + rects[from].width / 2 + dx;
      target = 0;
      rects.forEach((r, j) => {
        if (j !== from && r.left + r.width / 2 < center) target++;
      });
      const w = rects[from].width;
      order.forEach((n, j) => {
        if (j === from) return;
        let shift = 0;
        if (from < j && j <= target) shift = -w;
        else if (target <= j && j < from) shift = w;
        n.style.transform = shift ? 'translateX(' + shift + 'px)' : '';
      });
    };
    const finish = (ev, commit) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      if (!started) return;
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 0);
      order.forEach((n) => {
        n.style.transition = 'none';
        n.style.transform = '';
      });
      node.classList.remove('is-dragging');
      if (commit && target !== from) {
        // Optimistic reorder so nothing jumps while main confirms.
        const others = order.filter((n) => n !== node);
        const ref = others[target] || null;
        list.insertBefore(node, ref);
        api.tabs.move(node.dataset.id, target).catch(() => {});
      }
      dragging = false;
      requestAnimationFrame(() => order.forEach((n) => (n.style.transition = '')));
      render();
    };
    const up = (ev) => finish(ev, true);
    const cancel = (ev) => finish(ev, false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  });

  return {
    update(next, repos) {
      snap = next;
      logos = new Map((repos || []).filter((r) => r.logo).map((r) => [r.name, r.logo]));
      render();
    },
    setLogos(repos) {
      logos = new Map((repos || []).filter((r) => r.logo).map((r) => [r.name, r.logo]));
      render();
    },
    focusActive() {
      const n = list.querySelector('[role="tab"][tabindex="0"]');
      if (n) n.focus();
    },
  };
}
