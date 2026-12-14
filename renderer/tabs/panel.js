// Error and crash panel (S1). The one element this module adds to #view.
import { el } from './dom.js';

// Plain lines for the Chromium network error codes people meet most. Pure.
export function describeError(error) {
  const code = error && Number.isFinite(Number(error.code)) ? Number(error.code) : null;
  let text = 'The page could not be reached.';
  if (code === -105) text = 'The site\'s address could not be found.';
  else if (code === -106) text = 'You are not connected to the internet.';
  else if (code === -102) text = 'The site refused the connection.';
  else if (code === -7 || code === -118) text = 'The site took too long to respond.';
  else if (code !== null && code <= -200 && code > -300) text = 'The site\'s certificate is not valid.';
  return { text, detail: code !== null ? 'Error ' + code : '' };
}

export function createPanel(onReload) {
  const heading = el('h2', { class: 'tp-heading' });
  const line = el('p', { class: 'tp-line' });
  const detail = el('p', { class: 'tp-line tp-code' });
  detail.style.fontSize = '14px';
  const button = el('button', { type: 'button', class: 'tp-button', 'aria-label': 'Reload page', text: 'Reload page' });
  button.addEventListener('click', onReload);
  const panel = el('div', { id: 'tab-panel', class: 'tab-panel', role: 'alert', hidden: true }, [heading, line, detail, button]);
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
        detail.hidden = true;
      } else {
        const d = describeError(tab.error);
        heading.textContent = 'This page did not load';
        line.textContent = d.text;
        line.hidden = false;
        detail.textContent = d.detail;
        detail.hidden = !d.detail;
      }
      panel.hidden = false;
    },
  };
}
