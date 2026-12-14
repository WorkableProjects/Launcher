// Error and crash panel (S1). The one element this module adds to #view.
import { el } from './dom.js';

export function createPanel(onReload) {
  const heading = el('h2', { class: 'tp-heading' });
  const line = el('p', { class: 'tp-line' });
  const button = el('button', { type: 'button', class: 'tp-button', text: 'Reload' });
  button.addEventListener('click', onReload);
  const panel = el('div', { id: 'tab-panel', class: 'tab-panel', role: 'alert', hidden: true }, [heading, line, button]);
  const view = document.getElementById('view');
  if (view) view.append(panel);

  return {
    // tab: TabState | null (the active app tab)
    update(tab) {
      if (!tab || (!tab.crashed && !tab.error)) {
        panel.hidden = true;
        return;
      }
      if (tab.crashed) {
        heading.textContent = 'This tab stopped.';
        line.textContent = '';
        line.hidden = true;
      } else {
        heading.textContent = 'This page did not load';
        line.textContent = tab.error.description || 'Error ' + tab.error.code;
        line.hidden = false;
      }
      panel.hidden = false;
    },
  };
}
