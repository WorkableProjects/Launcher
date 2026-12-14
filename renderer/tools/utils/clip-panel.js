// Clipboard history panel (S6). The history lives in main; this only shows it.
import { h } from './dom.js';

function firstLine(text) {
  const line = String(text).split(/\r?\n/).find((l) => l.trim()) || '';
  return line.length > 120 ? line.slice(0, 120) + '…' : line;
}

function timeLabel(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function clipPanel(api, onCleanup) {
  const toggle = h('input', { type: 'checkbox', id: 'ut-clip-on' });
  const note = h('p', {
    class: 'ut-muted',
    text: 'Kept in memory until you quit. Turns off when you quit. Passwords you copy are included, so leave this off if you copy secrets.',
  });
  const list = h('ul', { class: 'ut-clip-list', 'aria-label': 'Clipboard history' });
  const clear = h('button', { type: 'button', class: 'ut-btn', text: 'Clear history' });
  const empty = h('p', { class: 'ut-muted' });

  function render(state) {
    toggle.checked = !!state.enabled;
    clear.hidden = !state.items.length;
    list.hidden = !state.items.length;
    empty.hidden = state.items.length > 0;
    empty.textContent = state.enabled ? 'Nothing copied yet. Copy some text and it appears here.' : 'Clipboard history is off.';
    list.replaceChildren(
      ...state.items.map((it) => {
        const b = h('button', { type: 'button', class: 'ut-btn', text: 'Copy', 'aria-label': 'Copy: ' + firstLine(it.text) });
        b.addEventListener('click', async () => {
          try {
            await api.clip.copy(it.id);
            b.textContent = 'Copied';
            setTimeout(() => (b.textContent = 'Copy'), 1500);
          } catch {
            b.textContent = 'Not copied';
          }
        });
        return h('li', { class: 'ut-clip-item' }, h('span', { class: 'ut-clip-text', text: firstLine(it.text) }), h('span', { class: 'ut-muted', text: timeLabel(it.at) }), b);
      }),
    );
  }

  toggle.addEventListener('change', async () => {
    try {
      await api.clip.setEnabled(toggle.checked);
    } catch (e) {
      toggle.checked = !toggle.checked;
      console.warn('[utils] clip:setEnabled failed', e.message);
    }
  });
  clear.addEventListener('click', () => api.clip.clear().catch(() => {}));

  const off = api.on('clip:changed', render);
  onCleanup(off);
  render({ enabled: false, items: [] });
  api.clip.getState().then(render).catch(() => {});

  return h(
    'div',
    { class: 'ut-panel' },
    h('label', { class: 'ut-check', for: 'ut-clip-on' }, toggle, 'Keep clipboard history'),
    note,
    empty,
    list,
    h('div', { class: 'ut-actions' }, clear),
  );
}
