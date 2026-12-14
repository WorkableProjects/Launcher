// App Status (S6): up or down for every app, response time, when it was last updated.
import { rows, isStale, mergeResults, chunk, resultsFrom, newestCheck, relTime } from './logic.js';

const POLL_MS = 5 * 60 * 1000;
const TICK_MS = 30 * 1000;

function loadCss() {
  if (document.querySelector('link[data-status-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/tools/status/status.css';
  link.dataset.statusCss = '';
  document.head.append(link);
}

let cleanup = null;

export const tool = {
  id: 'status',
  title: 'App Status',
  keywords: ['status', 'uptime', 'ping', 'up', 'down'],
  async mount(el, ctx) {
    loadCss();
    const { api, bus, shell } = ctx;
    let alive = true;
    let repos = [];
    let results = [];
    let checking = false;
    let failed = false;
    let viewActive = true;
    let tabHome = true;
    let poll = null;
    let tick = null;

    const root = document.createElement('div');
    root.className = 'st';
    el.replaceChildren(root);

    try {
      const cache = await api.store.read('repo-cache.json');
      repos = cache && Array.isArray(cache.repos) ? cache.repos : [];
    } catch {
      repos = [];
    }
    try {
      results = resultsFrom(await api.store.read('status-cache.json'));
    } catch {
      results = [];
    }

    function emptyState() {
      const wrap = document.createElement('div');
      wrap.className = 'st-empty';
      const h = document.createElement('h1');
      h.className = 'st-title';
      h.textContent = 'App Status';
      const p = document.createElement('p');
      p.textContent = 'Open Home first to load your apps.';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-btn';
      b.textContent = 'Go to Home';
      b.addEventListener('click', () => shell.show('home'));
      wrap.append(h, p, b);
      return wrap;
    }

    function render() {
      if (!alive) return;
      if (!repos.length) {
        root.replaceChildren(emptyState());
        return;
      }
      const head = document.createElement('div');
      head.className = 'st-head';
      const h = document.createElement('h1');
      h.className = 'st-title';
      h.textContent = 'App Status';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm st-btn';
      btn.textContent = checking ? 'Pinging…' : 'Ping all now';
      btn.disabled = checking;
      btn.addEventListener('click', () => check());
      head.append(h, btn);

      const sub = document.createElement('p');
      sub.className = 'st-sub';
      sub.setAttribute('role', 'status');
      const newest = newestCheck(results);
      if (navigator.onLine === false) sub.textContent = 'You are offline. Showing the last check.';
      else if (failed) sub.textContent = 'The check did not finish. Showing the last check.';
      else sub.textContent = newest ? 'Last check ' + relTime(newest) + '.' : 'Not checked yet.';

      const list = document.createElement('ul');
      list.className = 'st-list';
      for (const r of rows(repos, results)) {
        const li = document.createElement('li');
        li.className = 'st-row st-' + r.state;
        if (r.logo) {
          const img = document.createElement('img');
          img.className = 'st-logo';
          img.src = r.logo;
          img.alt = '';
          img.addEventListener('error', () => img.remove());
          li.append(img);
        } else {
          li.append(document.createElement('span'));
        }
        const name = document.createElement('div');
        name.className = 'st-name';
        const strong = document.createElement('strong');
        strong.textContent = r.title;
        const host = document.createElement('span');
        host.textContent = r.host + (r.updated ? ' · ' + r.updated : '');
        name.append(strong, host);
        const state = document.createElement('span');
        state.className = 'st-state';
        const dot = document.createElement('span');
        dot.className = 'st-dot';
        dot.setAttribute('aria-hidden', 'true');
        const word = document.createElement('span');
        word.textContent = r.state === 'up' ? 'Up' : r.state === 'down' ? 'Down' : 'Unknown';
        state.append(dot, word);
        const detail = document.createElement('span');
        detail.className = 'st-meta tnum';
        detail.textContent = r.detail;
        const checked = document.createElement('span');
        checked.className = 'st-meta tnum';
        checked.textContent = r.checked;
        li.append(name, state, detail, checked);
        list.append(li);
      }
      root.replaceChildren(head, sub, list);
    }

    async function check() {
      if (checking || !repos.length) return;
      if (navigator.onLine === false) {
        render();
        return;
      }
      checking = true;
      failed = false;
      render();
      try {
        const urls = repos.map((r) => r.url).filter((u) => typeof u === 'string');
        let fresh = [];
        for (const part of chunk(urls)) fresh = fresh.concat(await api.status.ping(part));
        results = mergeResults(results, fresh).filter((r) => urls.includes(r.url));
        await api.store.write('status-cache.json', { v: 1, results });
      } catch (e) {
        console.warn('[status] check failed', e.message);
        failed = true;
      }
      checking = false;
      render();
    }

    function isVisible() {
      return alive && viewActive && tabHome && !document.hidden;
    }
    function syncTimers() {
      if (isVisible()) {
        if (!poll) poll = setInterval(() => check(), POLL_MS);
        if (!tick) {
          tick = setInterval(() => {
            if (!root.contains(document.activeElement)) render();
          }, TICK_MS);
        }
      } else {
        clearInterval(poll);
        clearInterval(tick);
        poll = null;
        tick = null;
      }
    }

    const offView = bus.on('view:shown', (p) => {
      viewActive = Boolean(p && p.view === 'tool' && p.tool === 'status');
      syncTimers();
      if (isVisible() && repos.length && isStale(results)) check();
    });
    const offTabs = api.on('tabs:changed', (snap) => {
      tabHome = !snap || !snap.activeId || snap.activeId === 'home';
      syncTimers();
    });
    const onVis = () => {
      syncTimers();
      if (isVisible() && repos.length && isStale(results)) check();
    };
    document.addEventListener('visibilitychange', onVis);

    render();
    if (repos.length && isStale(results)) check();
    syncTimers();
    const online = () => {
      if (isVisible()) check();
    };
    const offline = () => render();
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);

    cleanup = () => {
      alive = false;
      clearInterval(poll);
      clearInterval(tick);
      poll = null;
      tick = null;
      offView();
      offTabs();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  },
  unmount() {
    if (cleanup) cleanup();
    cleanup = null;
  },
};
