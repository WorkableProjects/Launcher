// App picker (S1): a small modal listing the launched apps. Cmd+T and the "+" button open it.
import { el, icon, readRepos } from './dom.js';

export function createPicker({ api, shell, onOpen, onCancel }) {
  let overlay = null;
  let restoreFocus = null;

  function close(cancelled) {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    const target = restoreFocus;
    restoreFocus = null;
    if (target && target.isConnected) target.focus();
    if (cancelled) onCancel();
  }

  async function open() {
    if (overlay) return;
    restoreFocus = document.activeElement;
    const repos = await readRepos(api);
    if (overlay) return; // opened again while loading

    const input = el('input', {
      type: 'text',
      class: 'pk-input',
      'aria-label': 'Filter apps',
      placeholder: 'Filter apps',
      autocomplete: 'off',
      spellcheck: 'false',
      role: 'combobox',
      'aria-expanded': 'true',
      'aria-controls': 'pk-list',
      'aria-autocomplete': 'list',
    });
    const list = el('ul', { class: 'pk-list', id: 'pk-list', role: 'listbox', 'aria-label': 'Apps' });
    const dialog = el('div', { class: 'pk-dialog glass', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Open app' }, [
      el('h2', { class: 'pk-heading', text: 'Open app' }),
    ]);
    overlay = el('div', { class: 'pk-overlay' }, [dialog]);
    let selected = 0;
    let shown = [];

    if (!repos.length) {
      const home = el('button', { type: 'button', class: 'btn btn-primary pk-home', text: 'Open Home' });
      home.addEventListener('click', () => {
        close(false);
        shell.show('home');
        api.tabs.activate('home').catch(() => {});
      });
      dialog.append(el('p', { class: 'pk-empty', text: 'Open Home first to load your apps.' }), home);
    } else {
      const searchBox = el('div', { class: 'search-box pk-search' }, [icon('search'), input]);
      dialog.append(searchBox, list);
    }

    function render() {
      const q = input.value.trim().toLowerCase();
      shown = repos.filter((r) => !q || r.name.toLowerCase().includes(q) || String(r.title || '').toLowerCase().includes(q));
      selected = Math.min(selected, Math.max(0, shown.length - 1));
      list.replaceChildren();
      if (!shown.length) list.append(el('li', { class: 'pk-none', role: 'presentation', text: 'No apps match.' }));
      shown.forEach((r, i) => {
        const li = el('li', { class: 'pk-item list-item', role: 'option', id: 'pk-opt-' + i, 'aria-selected': i === selected ? 'true' : 'false' });
        if (r.logo && /^(https:|\/|app:|data:)/.test(r.logo)) li.append(el('img', { class: 'pk-logo', src: r.logo, alt: '' }));
        else li.append(el('span', { class: 'pk-logo pk-logo-empty', 'aria-hidden': 'true', text: String(r.title || r.name).charAt(0).toUpperCase() }));
        li.append(el('span', { class: 'pk-name', text: r.title || r.name }), el('span', { class: 'pk-host', text: new URL(r.url).host }));
        li.addEventListener('click', () => choose(r));
        list.append(li);
      });
      input.setAttribute('aria-activedescendant', shown.length ? 'pk-opt-' + selected : '');
      const cur = list.querySelector('[aria-selected="true"]');
      if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
    }

    function choose(r) {
      close(false);
      onOpen({ repo: r.name, url: r.url });
    }

    input.addEventListener('input', () => {
      selected = 0;
      render();
    });
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!shown.length) return;
        e.preventDefault();
        selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
        render();
      } else if (e.key === 'Enter' && e.target === input) {
        e.preventDefault();
        if (shown[selected]) choose(shown[selected]);
      } else if (e.key === 'Tab') {
        // Focus stays inside the dialog.
        const f = [...dialog.querySelectorAll('input, button')];
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    });
    overlay.addEventListener('pointerdown', (e) => {
      if (e.target === overlay) close(true);
    });

    document.body.append(overlay);
    if (repos.length) {
      render();
      input.focus();
    } else {
      dialog.querySelector('button').focus();
    }
  }

  return { open, close: () => close(false), isOpen: () => !!overlay };
}
