// Saved data screen and vault notices (S3). Mounts into #data.
// The wiped-key listener is active from start, even while the view is hidden.

import { initials } from '/renderer/home/logic.js';

const C = window.LAUNCHER_CONTRACT;
const MIN_PASSPHRASE = 8;

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

function errorText(e) {
  return String((e && e.message) || e).replace(/^\[[A-Z_]+\]\s*/, '');
}

function formatBytes(n) {
  if (!n) return '0 KB';
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

function formatDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'unknown date' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function emptyIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const ellipse = document.createElementNS(ns, 'ellipse');
  ellipse.setAttribute('cx', '12'); ellipse.setAttribute('cy', '6'); ellipse.setAttribute('rx', '8'); ellipse.setAttribute('ry', '3');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6');
  svg.append(ellipse, p);
  return svg;
}

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/data/data.css';
  document.head.append(link);
}

export async function mount(ctx) {
  const { api, slot, bus, shell } = ctx;
  const slugOf = C.repoSlug;
  let titles = []; // repo-cache.json repos: { name, title }

  async function refreshTitles() {
    try {
      const cache = await api.store.read('repo-cache.json');
      titles = cache && Array.isArray(cache.repos) ? cache.repos : [];
    } catch {
      titles = [];
    }
  }

  function titleFor(repo) {
    const s = slugOf(repo);
    const hit = titles.find((r) => r && (r.name === repo || slugOf(r.name || '') === s));
    if (hit && hit.title) return hit.title;
    // Watched apps know their repo name; make CamelCase readable.
    return Object.keys(C.VAULT_TARGETS).includes(repo) ? repo.replace(/([a-z0-9])([A-Z])/g, '$1 $2') : repo;
  }

  function targetFor(repo, key) {
    return (C.VAULT_TARGETS[repo] || []).find((t) => t.key === key) || null;
  }

  /* ---------- Vault notices (always on) ---------- */
  // reason 'missing': the app was reopened and the key was restored quietly (or, if restore on open
  // is off or failed, offered). reason 'removed': the user pressed Lock; offer it back (S9).
  api.on('vault:wiped', async ({ repo, key, restored, reason }) => {
    if (restored && reason === 'missing') return;
    await refreshTitles();
    const title = titleFor(repo);
    const label = ((targetFor(repo, key) || {}).label || 'saved key').toLowerCase();
    if (restored) {
      bus.emit('toast', { text: 'Restored the saved ' + label + ' for ' + title + '.' });
    } else {
      bus.emit('toast', {
        text: reason === 'missing' ? title + ' has no ' + label + ' yet.' : title + ' removed its ' + label + '.',
        action: {
          label: 'Restore key',
          run: () => api.vault.restore({ repo, key }).catch((e) => bus.emit('toast', { text: errorText(e) })),
        },
      });
    }
  });

  /* ---------- View ---------- */
  loadCss();
  const root = h('div', { class: 'data page' });
  slot.replaceChildren(root);

  let rows = [];
  let vaultByRepo = new Map();
  let ui = { confirmClear: null, confirmForget: null, backup: null, notice: null, focus: null, refocus: null };
  let busy = false;

  async function load() {
    await refreshTitles();
    const [list, vaults] = await Promise.all([api.data.list(), api.vault.list()]);
    vaultByRepo = new Map(vaults.map((v) => [v.repo, v]));
    const seen = new Set(list.map((r) => slugOf(r.repo)));
    rows = list.slice();
    // A saved key can outlive its partition folder (for example after a restore from backup).
    for (const v of vaults) {
      if (v.keys.length && !seen.has(slugOf(v.repo))) {
        rows.push({ repo: v.repo, partition: C.appPartition(v.repo), bytes: 0, vaultKeys: v.keys.length });
      }
    }
    rows.sort((a, b) => titleFor(a.repo).localeCompare(titleFor(b.repo)));
  }

  async function reload() {
    try {
      await load();
    } catch (e) {
      ui.notice = { error: true, text: errorText(e) };
    }
    render();
  }

  async function run(fn, okText) {
    if (busy) return;
    busy = true;
    try {
      const res = await fn();
      ui.notice = okText ? { text: typeof okText === 'function' ? okText(res) : okText } : null;
    } catch (e) {
      ui.notice = { error: true, text: errorText(e) };
    }
    busy = false;
    await reload();
  }

  function vaultFor(row) {
    const key = Object.keys(C.VAULT_TARGETS).find((r) => slugOf(r) === slugOf(row.repo));
    return key ? vaultByRepo.get(key) : null;
  }

  function logoFor(repo) {
    const s = slugOf(repo);
    const hit = titles.find((r) => r && (r.name === repo || slugOf(r.name || '') === s));
    const mark = h('span', { class: 'data-mark', 'aria-hidden': 'true' });
    if (hit && hit.logo) {
      const img = h('img', { src: hit.logo, alt: '' });
      img.addEventListener('error', () => { mark.replaceChildren(initials(titleFor(repo))); });
      mark.append(img);
    } else {
      mark.textContent = initials(titleFor(repo));
    }
    return mark;
  }

  function appRow(row) {
    const title = titleFor(row.repo);
    const v = vaultFor(row);
    const slug = slugOf(row.repo);
    const li = h('li', { class: 'group-row data-row' });

    const keyCount = v ? v.keys.length : 0;
    const text = h('div', { class: 'group-row-text' },
      h('p', { class: 'group-row-label', text: title }),
      h('p', { class: 'group-row-desc' },
        v ? [h('span', { class: 'tnum', text: String(keyCount) }), ' saved ' + (keyCount === 1 ? 'key' : 'keys') + ' · '] : null,
        h('span', { class: 'tnum', text: formatBytes(row.bytes) })));
    const extra = h('div', { class: 'data-row-extra' });
    const actions = h('div', { class: 'group-row-control data-actions' });
    li.append(h('div', { class: 'data-row-main' }, logoFor(row.repo), text), actions, extra);

    if (v && v.keys.length) {
      const ul = h('ul', { class: 'data-keys' });
      for (const k of v.keys) {
        const t = targetFor(v.repo, k.key);
        ul.append(h('li', { text: ((t && t.label) || k.key) + ' saved ' + formatDate(k.savedAt) + (k.present ? ', in use' : '') }));
      }
      extra.append(ul);
    } else if (v) {
      extra.append(h('p', { class: 'data-muted', text: 'No saved keys yet.' }));
    }

    if (v) {
      const id = 'auto-' + slug;
      extra.append(
        h('div', { class: 'data-switch' },
          h('input', {
            type: 'checkbox', id, checked: v.autoRestore,
            onchange: (e) => run(() => api.vault.setAutoRestore({ repo: v.repo, on: e.target.checked })),
          }),
          h('label', { for: id, text: 'Restore the admin key when the app opens' })),
      );
    }

    if (ui.confirmClear === slug) {
      extra.append(h('p', { class: 'data-confirm', role: 'alert', text: 'Clear ' + title + '? This signs you out and removes its saved data and saved keys.' }));
      actions.append(
        h('button', { type: 'button', class: 'btn btn-danger btn-sm', 'data-autofocus': true, 'aria-label': 'Clear data for ' + title, text: 'Clear data', onclick: () => {
          ui.confirmClear = null;
          ui.refocus = ['clear-' + slug, 'first-action'];
          run(() => api.data.clear({ repo: row.repo }), title + ' cleared.');
        } }),
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Cancel', onclick: () => { ui.confirmClear = null; ui.refocus = ['clear-' + slug]; render(); } }),
      );
    } else if (ui.confirmForget === slug && v) {
      extra.append(h('p', { class: 'data-confirm', role: 'alert', text: 'Forget the saved keys for ' + title + '? You stay signed in.' }));
      actions.append(
        h('button', { type: 'button', class: 'btn btn-danger btn-sm', 'data-autofocus': true, 'aria-label': 'Forget key for ' + title, text: 'Forget key', onclick: () => {
          ui.confirmForget = null;
          ui.refocus = ['forget-' + slug, 'clear-' + slug, 'first-action'];
          run(() => api.vault.forget({ repo: v.repo }), 'Saved keys for ' + title + ' forgotten.');
        } }),
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Cancel', onclick: () => { ui.confirmForget = null; ui.refocus = ['forget-' + slug]; render(); } }),
      );
    } else {
      actions.append(
        h('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': 'Clear data for ' + title, 'data-focus': 'clear-' + slug, text: 'Clear data', onclick: () => {
          ui.confirmClear = slug; ui.confirmForget = null; ui.focus = 'confirm'; render();
        } }),
      );
      if (v && v.keys.length) {
        actions.append(
          h('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': 'Forget saved key for ' + title, 'data-focus': 'forget-' + slug, text: 'Forget saved key', onclick: () => {
            ui.confirmForget = slug; ui.confirmClear = null; ui.focus = 'confirm'; render();
          } }),
        );
      }
    }
    if (!extra.children.length) extra.remove();
    return li;
  }

  function backupSection() {
    const head = h('div', { class: 'section-head' },
      h('div', {},
        h('h2', { id: 'data-backup-h', class: 'section-title', text: 'Backup' }),
        h('p', { class: 'section-desc', text: 'The backup holds saved keys and your Anthropic API key. Sign-ins, site data and Discord webhooks are not included.' })),
    );
    const sec = h('section', { class: 'section data-backup', 'aria-labelledby': 'data-backup-h' }, head);
    const grp = h('div', { class: 'group' });
    sec.append(grp);
    const mode = ui.backup;
    if (!mode) {
      grp.append(h('div', { class: 'group-row' },
        h('div', { class: 'group-row-text' },
          h('p', { class: 'group-row-label', text: 'Encrypted backup' }),
          h('p', { class: 'group-row-desc', text: 'Protected with a passphrase you choose.' })),
        h('div', { class: 'group-row-control data-actions' },
          h('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'data-focus': 'export', text: 'Export backup', onclick: () => { ui.backup = 'export'; ui.focus = 'form'; render(); } }),
          h('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'data-focus': 'import', text: 'Import backup', onclick: () => { ui.backup = 'import'; ui.focus = 'form'; render(); } }),
        )));
      return sec;
    }
    const exporting = mode === 'export';
    const pass = h('input', { type: 'password', class: 'input', id: 'data-pass', autocomplete: exporting ? 'new-password' : 'current-password', minLength: MIN_PASSPHRASE, required: true, 'data-autofocus': true });
    const confirm = exporting ? h('input', { type: 'password', class: 'input', id: 'data-pass2', autocomplete: 'new-password', minLength: MIN_PASSPHRASE, required: true }) : null;
    const err = h('p', { class: 'field-error data-error', role: 'alert' });
    const form = h('form', { class: 'data-form', novalidate: true },
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'data-pass', text: exporting ? 'Passphrase (at least 8 characters)' : 'Passphrase of the backup' }),
        pass),
      confirm && h('div', { class: 'field' },
        h('label', { class: 'field-label', for: 'data-pass2', text: 'Repeat passphrase' }),
        confirm),
      err,
      h('div', { class: 'data-actions' },
        h('button', { type: 'submit', class: 'btn btn-primary', text: exporting ? 'Export backup' : 'Import backup' }),
        h('button', { type: 'button', class: 'btn btn-ghost', text: 'Cancel', onclick: () => { ui.backup = null; ui.refocus = [exporting ? 'export' : 'import']; render(); } }),
      ),
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (pass.value.length < MIN_PASSPHRASE) { err.textContent = 'Use at least 8 characters.'; pass.focus(); return; }
      if (confirm && confirm.value !== pass.value) { err.textContent = 'The two passphrases differ.'; confirm.focus(); return; }
      const passphrase = pass.value;
      ui.backup = null;
      ui.refocus = [exporting ? 'export' : 'import'];
      if (exporting) {
        run(() => api.data.export({ passphrase }), (r) => (r && r.saved ? 'Backup saved.' : null));
      } else {
        run(() => api.data.import({ passphrase }), (r) => (r && r.imported ? 'Backup imported.' : null));
      }
    });
    grp.append(h('div', { class: 'group-row data-form-row' }, form));
    return sec;
  }

  // What is saved, as metadata only: repo names, key names and when each was saved. Never a value.
  function exportList() {
    const apps = rows.map((row) => {
      const v = vaultFor(row);
      return {
        repo: row.repo,
        bytes: row.bytes || 0,
        keys: v ? v.keys.map((k) => ({ key: k.key, savedAt: k.savedAt })) : [],
      };
    });
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), apps }, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: 'saved-data.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    bus.emit('toast', { text: 'Saved the list as saved-data.json.' });
  }

  function render() {
    const kids = [h('header', { class: 'page-head' },
      h('div', {},
        h('h1', { class: 'page-title data-title', text: 'Saved data' }),
        h('p', { class: 'page-desc', text: 'What each app keeps in the launcher: saved keys and site data.' })),
      rows.length > 0 && h('div', { class: 'page-actions' },
        h('button', { type: 'button', class: 'btn btn-glass btn-sm', title: 'Download the list of what is saved. It holds names and dates, never values.', text: 'Export JSON', onclick: exportList })))];
    if (ui.notice) kids.push(h('p', { class: ui.notice.error ? 'data-error data-banner' : 'data-notice data-banner', role: ui.notice.error ? 'alert' : 'status', text: ui.notice.text }));
    if (rows.length) {
      kids.push(h('section', { class: 'section', 'aria-label': 'Apps with saved data' },
        h('ul', { class: 'group data-list' }, rows.map(appRow))));
    } else {
      kids.push(h('section', { class: 'section' },
        h('div', { class: 'empty-state' },
          emptyIcon(),
          h('p', { class: 'empty-state-title', text: 'No saved data yet' }),
          h('p', { class: 'empty-state-desc', text: 'Open an app to start. Its saved keys and site data show up here.' }),
          h('button', { type: 'button', class: 'btn btn-secondary', text: 'Go home', onclick: () => shell.show('home') }))));
    }
    kids.push(backupSection());
    root.replaceChildren(...kids);
    if (ui.focus) {
      const el = root.querySelector('[data-autofocus]');
      if (el) el.focus();
      ui.focus = null;
    } else if (ui.refocus) {
      const names = ui.refocus;
      ui.refocus = null;
      let target = null;
      for (const n of names) {
        target = n === 'first-action' ? root.querySelector('.data-actions button') : root.querySelector('[data-focus="' + n + '"]');
        if (target) break;
      }
      // Never leave focus on <body>: fall back to the screen title.
      if (!target) {
        target = root.querySelector('.data-title');
        if (target) target.tabIndex = -1;
      }
      if (target) target.focus();
    }
  }

  bus.on('view:shown', ({ view }) => {
    if (view === 'data') {
      ui.notice = null;
      reload();
    }
  });
  render();
}
