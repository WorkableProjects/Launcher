// Notes (S6): one scratchpad, saved to notes.json 500 ms after typing stops.
import { isFull, countLabel, noteFile, readNote } from './logic.js';
import { flashCopied } from '../utils/dom.js';

const SAVE_MS = 500;

function loadCss() {
  if (document.querySelector('link[data-notes-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/tools/notes/notes.css';
  link.dataset.notesCss = '';
  document.head.append(link);
}

let cleanup = null;

export const tool = {
  id: 'notes',
  title: 'Notes',
  keywords: ['notes', 'scratchpad', 'write', 'memo'],
  async mount(el, ctx) {
    loadCss();
    const { api, shell } = ctx;
    const wrap = document.createElement('div');
    wrap.className = 'notes';
    const head = document.createElement('div');
    head.className = 'notes-head';
    const h = document.createElement('h1');
    h.className = 'notes-title';
    h.textContent = 'Notes';
    const actions = document.createElement('div');
    actions.className = 'notes-actions';
    const widthBtn = document.createElement('button');
    widthBtn.type = 'button';
    widthBtn.className = 'btn btn-ghost btn-sm';
    widthBtn.textContent = 'Full width';
    widthBtn.setAttribute('aria-pressed', 'false');
    widthBtn.addEventListener('click', () => {
      const wide = wrap.classList.toggle('notes-wide');
      widthBtn.setAttribute('aria-pressed', wide ? 'true' : 'false');
      widthBtn.textContent = wide ? 'Reading width' : 'Full width';
    });
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-secondary btn-sm';
    copyBtn.textContent = 'Copy all';
    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'btn btn-secondary btn-sm';
    exportBtn.textContent = 'Export .md';
    actions.append(widthBtn, copyBtn, exportBtn);
    head.append(h, actions);

    const ta = document.createElement('textarea');
    ta.className = 'notes-text';
    ta.placeholder = 'Write anything. It saves as you type.';
    ta.setAttribute('aria-label', 'Notes');
    ta.spellcheck = true;
    const foot = document.createElement('div');
    foot.className = 'notes-foot';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    const count = document.createElement('span');
    count.className = 'tnum';
    foot.append(status, count);
    wrap.append(head, ta, foot);
    ta.readOnly = true; // until the saved text is loaded, so early typing is not lost
    el.replaceChildren(wrap);

    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(ta.value);
        flashCopied(copyBtn);
        shell.toast({ text: 'Notes copied to clipboard.', tone: 'success' });
      } catch {
        shell.toast({ text: 'Could not copy notes.', tone: 'danger' });
      }
    });
    exportBtn.addEventListener('click', () => {
      const blob = new Blob([ta.value], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'notes-' + new Date().toISOString().slice(0, 10) + '.md';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      shell.toast({ text: 'Notes exported.', tone: 'success' });
    });

    let timer = null;
    let dirty = false;
    let alive = true;
    let full = false;
    cleanup = () => {
      alive = false;
    };

    function showCount() {
      count.textContent = countLabel(ta.value);
    }
    async function save() {
      clearTimeout(timer);
      timer = null;
      if (!dirty) return;
      if (isFull(ta.value)) {
        full = true;
        status.textContent = 'Notes are full.';
        status.className = 'notes-full';
        return;
      }
      full = false;
      dirty = false;
      status.className = '';
      try {
        await api.store.write('notes.json', noteFile(ta.value));
        if (alive && !dirty) status.textContent = 'Saved';
      } catch (e) {
        dirty = true;
        if (alive) status.textContent = 'Could not save. ' + String((e && e.message) || e).replace(/^\[[A-Z_]+\]\s*/, '');
      }
    }
    try {
      ta.value = readNote(await api.store.read('notes.json'));
    } catch {
      ta.value = '';
    }
    if (!alive) return;
    showCount();
    status.textContent = ta.value ? 'Saved' : '';
    ta.readOnly = false;
    ta.addEventListener('input', () => {
      dirty = true;
      showCount();
      if (isFull(ta.value)) {
        clearTimeout(timer);
        full = true;
        status.textContent = 'Notes are full.';
        status.className = 'notes-full';
        return;
      }
      if (full) full = false;
      status.className = '';
      status.textContent = 'Saving…';
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_MS);
    });
    ta.addEventListener('blur', save);
    ta.focus();

    const flush = () => {
      if (dirty && timer) save();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);

    cleanup = () => {
      alive = false;
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      save();
    };
  },
  unmount() {
    if (cleanup) cleanup();
    cleanup = null;
  },
};
