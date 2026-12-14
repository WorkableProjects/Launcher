// Home view (S2): greeting, search, tile grid, first-run panel. Port of the web frontend's app.js.
import { config } from './config.js';
import {
  buildCache, readCache, filterRepos, greeting, relTime, initials, hostOf,
  errorMessage, classifyError, cleanName, isNotImplemented,
} from './logic.js';
import { initTheme, trackMark } from './theme.js';
import { readProfile, saveProfile } from './storage.js';

const GITHUB_ORG_URL = 'https://github.com/' + config.org;
const STALE_MS = 10 * 60 * 1000;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/home/home.css';
  document.head.append(link);
  return new Promise((resolve) => {
    link.addEventListener('load', resolve);
    link.addEventListener('error', resolve);
  });
}

function svgArrow() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M7 17L17 7M9 7h8v8');
  svg.append(path);
  return svg;
}

function svgSearch() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(ns, 'circle');
  c.setAttribute('cx', '11'); c.setAttribute('cy', '11'); c.setAttribute('r', '7');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M20 20l-4-4');
  svg.append(c, p);
  return svg;
}

export async function mount(ctx) {
  const { api, bus, slot, shell } = ctx;
  const t0 = performance.now();

  // Subscribe before the first await.
  let introDone = false;
  let focusWanted = null;
  bus.on('intro:done', () => {
    introDone = true;
    if (focusWanted) focusWanted();
  });

  // Invisible (not display:none) until themed and rendered, then a --dur-enter fade.
  slot.classList.add('home-pending');

  /* ---------- DOM ---------- */
  const offlineBanner = el('p', 'offline', 'You are offline. Showing the saved list.');
  offlineBanner.setAttribute('role', 'status');
  offlineBanner.hidden = true;

  // First run
  const firstRun = el('section', 'firstrun');
  firstRun.hidden = true;
  const frMark = el('img', 'firstrun-mark');
  frMark.alt = 'Workable W mark';
  frMark.width = 96; frMark.height = 96;
  trackMark(frMark);
  const frTitle = el('h1', 'display', 'It works.');
  const frLede = el('p', 'lede', 'Every WorkableProjects app in one place. Tell us your name to open the launcher.');
  const form = el('form', 'card form');
  form.autocomplete = 'on';
  const nameLabel = el('label', null, 'Your name');
  nameLabel.htmlFor = 'home-name';
  const nameInput = el('input');
  nameInput.id = 'home-name'; nameInput.type = 'text'; nameInput.required = true;
  nameInput.maxLength = 40; nameInput.placeholder = 'Alex'; nameInput.autocomplete = 'given-name';
  const details = el('details');
  details.append(el('summary', null, 'GitHub token (optional)'));
  details.append(el('p', 'hint', 'Only needed if you hit the GitHub hourly limit. Stored in the macOS Keychain. Needs no scopes.'));
  const tokenInput = el('input');
  tokenInput.type = 'password'; tokenInput.placeholder = 'github_pat_...'; tokenInput.autocomplete = 'off';
  tokenInput.setAttribute('aria-label', 'GitHub token');
  details.append(tokenInput);
  const formError = el('p', 'hint form-error');
  formError.setAttribute('role', 'status');
  const submit = el('button', 'btn-primary', 'Open launcher');
  submit.type = 'submit';
  form.append(nameLabel, nameInput, details, formError, submit);
  firstRun.append(frMark, frTitle, frLede, form);

  // Launcher
  const launcher = el('section', 'launcher');
  launcher.hidden = true;
  const hero = el('div', 'hero');
  const eyebrow = el('p', 'eyebrow', 'Good morning');
  const title = el('h1', 'display', 'Your apps');
  const search = el('div', 'search');
  const q = el('input');
  q.type = 'search'; q.placeholder = 'Search apps'; q.setAttribute('aria-label', 'Search apps');
  const kbd = el('kbd', null, '/');
  kbd.setAttribute('aria-hidden', 'true');
  search.append(svgSearch(), q, kbd);
  hero.append(eyebrow, title, search);
  const status = el('div', 'status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const grid = el('div', 'grid');
  const unlinkedWrap = el('section', 'unlinked');
  unlinkedWrap.hidden = true;
  unlinkedWrap.append(el('h2', 'h2', 'Not launched yet'));
  const unlinkedList = el('ul');
  unlinkedWrap.append(unlinkedList);
  launcher.append(hero, status, grid, unlinkedWrap);

  const foot = el('footer', 'foot');
  const footText = el('span', null, 'Public repositories of ');
  const footLink = el('a', null, config.org);
  footLink.href = GITHUB_ORG_URL;
  footLink.addEventListener('click', (e) => {
    e.preventDefault();
    openExternal(GITHUB_ORG_URL);
  });
  footText.append(footLink);
  foot.append(footText);

  const inner = el('div', 'home-inner');
  inner.append(offlineBanner, firstRun, launcher, foot);
  slot.replaceChildren(inner);

  /* ---------- State ---------- */
  let name = '';
  let repos = [];
  let unlinked = [];
  let loading = false;
  let lastOkAt = 0;
  let lastFailed = false;
  let statusIsError = false;
  let readySent = false;
  const readyOnce = () => {
    if (readySent) return;
    readySent = true;
    bus.emit('home:ready', {});
  };

  /* ---------- Helpers ---------- */
  function toast(text) {
    bus.emit('toast', { text });
  }

  async function openExternal(url) {
    try {
      await api.app.openExternal(url);
    } catch (e) {
      toast('Could not open the link in your browser.');
    }
  }

  async function openTile(r, tile, external) {
    if (external) return openExternal(r.url);
    const b = tile.getBoundingClientRect();
    const fromRect = { x: b.x, y: b.y, width: b.width, height: b.height, top: b.top, left: b.left, right: b.right, bottom: b.bottom };
    try {
      bus.emit('tab:opening', { repo: r.name, fromRect });
      await api.tabs.open({ repo: r.name, url: r.url, fromRect });
    } catch (e) {
      if (isNotImplemented(e)) return openExternal(r.url);
      toast('Could not open ' + r.title + '.');
    }
  }

  function setStatus(msg, isErr) {
    status.textContent = msg;
    status.className = 'status' + (isErr ? ' err' : '');
    statusIsError = !!isErr;
  }

  function skeleton() {
    grid.replaceChildren();
    for (let i = 0; i < 6; i++) {
      const d = el('div', 'tile skel');
      d.setAttribute('aria-hidden', 'true');
      grid.append(d);
    }
  }

  function tileFor(r) {
    const a = el('a', 'tile');
    a.href = r.url;
    a.setAttribute('aria-label', r.title + (r.description ? ', ' + r.description : ''));
    a.addEventListener('click', (e) => {
      e.preventDefault();
      openTile(r, a, e.metaKey || e.ctrlKey);
    });

    const head = el('div', 'tile-head');
    const icon = el('span', 'icon');
    const showInitials = () => {
      icon.replaceChildren();
      icon.textContent = initials(r.title);
      icon.classList.add('icon-text');
    };
    if (r.logo) {
      const img = el('img');
      img.src = r.logo; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.addEventListener('error', showInitials);
      icon.append(img);
    } else {
      showInitials();
    }
    head.append(icon);
    const nm = el('div', 'tile-name');
    const hostEl = el('span', 'tile-host', hostOf(r.url));
    hostEl.title = r.url;
    nm.append(el('h3', 'tile-title', r.title), hostEl);
    head.append(nm);
    const extBtn = el('button', 'tile-ext');
    extBtn.type = 'button';
    extBtn.setAttribute('aria-label', 'Open ' + r.title + ' in external browser');
    extBtn.title = 'Open in external browser';
    extBtn.append(svgArrow());
    extBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openExternal(r.url);
    });
    head.append(extBtn);
    a.append(head);

    a.append(el('p', 'tile-desc', r.description || 'No description yet.'));

    const f = el('div', 'tile-foot');
    const meta = el('div', 'tile-meta');
    if (r.language) meta.append(el('span', 'chip', r.language));
    meta.append(el('span', 'tnum', 'Updated ' + relTime(r.pushedAt)));
    f.append(meta);
    const open = el('span', 'open', 'Open');
    open.append(svgArrow());
    f.append(open);
    a.append(f);
    return a;
  }

  let lastMatched = [];
  const noResults = el('div', 'empty-state');
  noResults.hidden = true;
  const noResTitle = el('p', 'empty-state-title', 'No matching apps');
  const noResDesc = el('p', 'empty-state-desc', 'Try another search term or clear the filter.');
  const noResActions = el('div', 'home-empty-actions');
  const clearBtn = el('button', 'btn btn-secondary btn-sm', 'Clear search');
  clearBtn.type = 'button';
  clearBtn.addEventListener('click', () => {
    q.value = '';
    render();
    q.focus();
  });
  const chatBtn = el('button', 'btn btn-ghost btn-sm', 'Open AI Chat');
  chatBtn.type = 'button';
  chatBtn.addEventListener('click', () => {
    if (shell && shell.openTool) shell.openTool('chat').catch(() => {});
  });
  noResActions.append(clearBtn, chatBtn);
  noResults.append(noResTitle, noResDesc, noResActions);
  grid.after(noResults);

  function render() {
    const linked = filterRepos(repos, q.value);
    const rest = filterRepos(unlinked, q.value);
    lastMatched = linked;
    grid.replaceChildren(...linked.map(tileFor));

    const hasQuery = Boolean(q.value.trim());
    noResults.hidden = !(hasQuery && !linked.length && !loading);
    if (!linked.length && !loading) {
      setStatus(hasQuery ? '' : 'No launchable apps yet.');
    } else if (!statusIsError && !loading) {
      setStatus('');
    }
    title.textContent = linked.length + (linked.length === 1 ? ' app' : ' apps');

    unlinkedList.replaceChildren();
    for (const r of rest) {
      const li = el('li');
      const a = el('a', null, r.title);
      a.href = r.htmlUrl || GITHUB_ORG_URL;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        openExternal(a.href);
      });
      li.append(a, el('span', 'muted', r.description || ''));
      unlinkedList.append(li);
    }
    unlinkedWrap.hidden = !rest.length;
  }

  function updateGreeting() {
    eyebrow.textContent = greeting(new Date().getHours()) + (name ? ', ' + name : '');
  }

  /* ---------- Loading repos ---------- */
  async function token() {
    try {
      return (await api.secrets.get('github-token')) || null;
    } catch {
      return null;
    }
  }

  async function fetchAll() {
    const headers = { Accept: 'application/vnd.github+json' };
    const tok = await token();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    let all = [];
    for (let p = 1; ; p++) {
      const res = await fetch(
        'https://api.github.com/orgs/' + config.org + '/repos?type=public&sort=updated&per_page=100&page=' + p,
        { headers },
      );
      if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? 'rate' : 'http ' + res.status);
      const list = await res.json();
      all = all.concat(list);
      if (list.length < 100) return all;
    }
  }

  function setOffline(off) {
    offlineBanner.hidden = !off;
  }

  async function load() {
    if (loading) return;
    loading = true;
    lastFailed = false;
    if (!repos.length) skeleton();
    setStatus('');
    if (navigator.onLine === false) {
      loading = false;
      lastFailed = true;
      setOffline(true);
      finishError('offline');
      return;
    }
    try {
      const list = await fetchAll();
      const cache = buildCache(list, config);
      repos = cache.repos;
      unlinked = cache.unlinked;
      lastOkAt = Date.now();
      setOffline(false);
      loading = false;
      setStatus('');
      render();
      readyOnce();
      api.store.write('repo-cache.json', cache).catch((e) => console.warn('[home] cache write failed', e));
    } catch (e) {
      loading = false;
      lastFailed = true;
      const kind = classifyError(e, navigator.onLine);
      if (kind === 'offline') setOffline(true);
      finishError(kind);
    }
  }

  function finishError(kind) {
    const msg = errorMessage(kind, repos.length > 0 || unlinked.length > 0);
    render();
    if (!repos.length && !unlinked.length) grid.replaceChildren();
    if (msg) setStatus(msg, true);
    readyOnce();
  }

  /* ---------- Showing the right panel ---------- */
  function showFirstRun() {
    firstRun.hidden = false;
    launcher.hidden = true;
    focusWanted = () => nameInput.focus();
    if (introDone) focusWanted();
  }

  function showLauncher() {
    firstRun.hidden = true;
    launcher.hidden = false;
    focusWanted = null;
    updateGreeting();
    load();
  }

  /* ---------- Events ---------- */
  let searchTimer = null;
  q.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 100);
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      clearTimeout(searchTimer);
      q.value = '';
      render();
      q.blur();
      e.stopPropagation();
    } else if (e.key === 'Enter') {
      clearTimeout(searchTimer);
      render();
      if (lastMatched.length) {
        e.preventDefault();
        const firstTile = grid.querySelector('.tile');
        openTile(lastMatched[0], firstTile || q, e.metaKey || e.ctrlKey);
      }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (slot.hidden || launcher.hidden) return;
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) return;
    e.preventDefault();
    q.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = cleanName(nameInput.value);
    if (!n) {
      formError.textContent = 'Enter your name to continue.';
      return;
    }
    submit.disabled = true;
    formError.textContent = '';
    try {
      await saveProfile(api, n);
    } catch (err) {
      submit.disabled = false;
      formError.textContent = 'Could not save your name. Try again.';
      return;
    }
    const tok = tokenInput.value.trim();
    if (tok) {
      try {
        await api.secrets.set('github-token', tok);
      } catch (err) {
        toast(isNotImplemented(err) ? 'The token was not saved: the vault is not built yet.' : 'The token was not saved.');
      }
    }
    tokenInput.value = '';
    name = n;
    submit.disabled = false;
    bus.emit('profile:changed', { name });
    showLauncher();
  });

  bus.on('profile:changed', (p) => {
    if (p && typeof p.name === 'string') {
      name = p.name;
      updateGreeting();
    }
  });
  bus.on('view:shown', (v) => {
    if (v.view !== 'home' || launcher.hidden) return;
    updateGreeting();
    if (lastFailed || Date.now() - lastOkAt > STALE_MS) load();
  });
  window.addEventListener('online', () => {
    setOffline(false);
    load();
  });
  window.addEventListener('offline', () => setOffline(true));

  /* ---------- Start ---------- */
  const [, profile, cacheFile] = await Promise.all([
    Promise.all([initTheme(ctx), loadCss()]),
    readProfile(api),
    api.store.read('repo-cache.json').catch(() => null),
  ]);
  name = profile.name;
  const cache = readCache(cacheFile);
  if (cache) {
    repos = cache.repos;
    unlinked = cache.unlinked;
  }
  if (navigator.onLine === false) setOffline(true);

  if (name) {
    firstRun.hidden = true;
    launcher.hidden = false;
    updateGreeting();
    if (repos.length || unlinked.length) render();
    else skeleton();
  } else {
    showFirstRun();
  }

  // Reveal.
  slot.classList.remove('home-pending');
  slot.dataset.revealMs = String(Math.round(performance.now() - t0));
  if (!name || repos.length || unlinked.length) readyOnce();
  if (name) load();
}
