// Utilities (S6): JSON, Base64, Hash, Colour and Clipboard history in one tool.
import { h } from './dom.js';
import { jsonPanel, base64Panel, hashPanel, colourPanel } from './panels.js';
import { clipPanel } from './clip-panel.js';

function loadCss() {
  if (document.querySelector('link[data-utils-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/tools/utils/utils.css';
  link.dataset.utilsCss = '';
  document.head.append(link);
}

let cleanups = [];

export const tool = {
  id: 'utils',
  title: 'Utilities',
  keywords: ['utilities', 'json', 'base64', 'hash', 'colour', 'color', 'clipboard', 'sha'],
  mount(el, ctx) {
    loadCss();
    const { api } = ctx;
    cleanups = [];
    const TABS = [
      ['json', 'JSON', () => jsonPanel()],
      ['base64', 'Base64', () => base64Panel()],
      ['hash', 'Hash', () => hashPanel()],
      ['colour', 'Colour', () => colourPanel()],
      ['clipboard', 'Clipboard', () => clipPanel(api, (fn) => cleanups.push(fn))],
    ];
    const built = new Map();
    const tablist = h('div', { class: 'seg ut-tabs', role: 'tablist', 'aria-label': 'Utilities' });
    const body = h('div', { class: 'ut-body' });
    const buttons = [];

    function select(i, focus) {
      buttons.forEach((b, k) => {
        b.setAttribute('aria-selected', k === i ? 'true' : 'false');
        b.tabIndex = k === i ? 0 : -1;
      });
      const [id, label, build] = TABS[i];
      if (!built.has(id)) built.set(id, build());
      const panel = built.get(id);
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-label', label);
      body.replaceChildren(panel);
      if (focus) buttons[i].focus();
    }

    TABS.forEach(([id, label], i) => {
      const b = h('button', { type: 'button', class: 'ut-tab', role: 'tab', text: label, 'aria-selected': 'false' });
      b.addEventListener('click', () => select(i));
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') select((i + 1) % TABS.length, true);
        else if (e.key === 'ArrowLeft') select((i + TABS.length - 1) % TABS.length, true);
      });
      buttons.push(b);
      tablist.append(b);
    });

    el.replaceChildren(h('div', { class: 'ut' }, h('h1', { class: 'ut-title', text: 'Utilities' }), tablist, body));
    select(0);
  },
  unmount() {
    for (const fn of cleanups) fn();
    cleanups = [];
  },
};
