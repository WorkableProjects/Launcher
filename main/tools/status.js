// App Status (S6): status:ping runs in main so pages are not limited by CORS.
// Only https URLs that are in repo-cache.json can be pinged, so the renderer cannot make
// main fetch arbitrary addresses.
'use strict';

const MAX_URLS = 50;
const TIMEOUT_MS = 8000;
const CONCURRENCY = 6;

function fail(code, text) {
  return new Error('[' + code + '] ' + text);
}

// Runs fn over items with at most `limit` in flight. Results keep the input order.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

// Throws [INVALID] or [FORBIDDEN]; returns the de-duplicated list when every URL is allowed.
function checkUrls(urls, repos, max = MAX_URLS) {
  if (!Array.isArray(urls) || urls.some((u) => typeof u !== 'string')) throw fail('INVALID', 'urls must be a list of strings');
  if (urls.length > max) throw fail('INVALID', 'at most ' + max + ' urls');
  const allowed = new Set((Array.isArray(repos) ? repos : []).map((r) => r && r.url).filter((u) => typeof u === 'string'));
  for (const u of urls) {
    let ok;
    try {
      ok = new URL(u).protocol === 'https:' && allowed.has(u);
    } catch {
      ok = false;
    }
    if (!ok) throw fail('FORBIDDEN', 'url is not one of your apps');
  }
  return [...new Set(urls)];
}

// One GET; only the status is read. Status 0 means no answer (network error or timeout).
async function pingOne(url, { fetchFn, timeoutMs = TIMEOUT_MS, now = Date.now } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const start = now();
  let status;
  try {
    const res = await fetchFn(url, { method: 'GET', redirect: 'follow', cache: 'no-store', signal: ctl.signal });
    status = Number(res.status) || 0;
    try {
      if (res.body && typeof res.body.cancel === 'function') await res.body.cancel();
    } catch {
      /* body already closed */
    }
  } catch {
    status = 0;
  } finally {
    clearTimeout(timer);
  }
  const ms = Math.max(0, now() - start);
  return { url, ok: status >= 200 && status <= 399, status, ms, checkedAt: new Date().toISOString() };
}

async function pingAll(urls, repos, opts = {}) {
  const list = checkUrls(urls, repos);
  return mapLimit(list, opts.concurrency || CONCURRENCY, (u) => pingOne(u, opts));
}

function register(ctx) {
  const { net } = require('electron');
  ctx.handle('status:ping', (meta, urls) => {
    const cache = ctx.store.read('repo-cache.json');
    return pingAll(urls, cache && cache.repos, { fetchFn: (u, o) => net.fetch(u, o) });
  });
}

module.exports = { register, mapLimit, checkUrls, pingOne, pingAll, MAX_URLS, TIMEOUT_MS, CONCURRENCY };
