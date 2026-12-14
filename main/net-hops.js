// Redirect-aware requests on Electron's net module (S9). net.fetch with redirect: 'manual' throws
// ("Redirect was cancelled") instead of returning the 3xx, so these use net.request, whose
// 'redirect' event exposes each hop before it is followed.
'use strict';

// Status of the first answer, without following redirects (a 3xx is an answer).
function requestStatus(net, url, { signal, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    const req = net.request({ url, method: 'GET', redirect: 'manual', cache: 'no-store' });
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        req.abort();
      } catch {
        /* already finished */
      }
      fn(v);
    };
    const timer = setTimeout(() => finish(reject, new Error('timeout')), timeoutMs);
    if (signal) signal.addEventListener('abort', () => finish(reject, new Error('aborted')), { once: true });
    req.on('redirect', (status) => finish(resolve, { status }));
    req.on('response', (res) => finish(resolve, { status: res.statusCode }));
    req.on('error', (e) => finish(reject, e));
    req.end();
  });
}

// Follows redirects one hop at a time, checking every target with allowed(url) before going on.
// Resolves with the final URL (the first one that answers without redirecting).
async function resolveRedirects(net, url, { allowed, maxHops = 5, timeoutMs = 15000, headers = {} } = {}) {
  let current = url;
  for (let hop = 0; hop <= maxHops; hop++) {
    if (!allowed(current)) throw new Error('[INVALID] update host not allowed');
    const next = await new Promise((resolve, reject) => {
      let done = false;
      const req = net.request({ url: current, method: 'GET', redirect: 'manual', headers });
      const finish = (fn, v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          req.abort();
        } catch {
          /* already finished */
        }
        fn(v);
      };
      const timer = setTimeout(() => finish(reject, new Error('[FAILED] update server did not answer')), timeoutMs);
      req.on('redirect', (status, method, redirectUrl) => finish(resolve, new URL(redirectUrl, current).toString()));
      req.on('response', () => finish(resolve, null));
      req.on('error', (e) => finish(reject, e));
      req.end();
    });
    if (next === null) return current;
    current = next;
  }
  throw new Error('[FAILED] too many redirects');
}

module.exports = { requestStatus, resolveRedirects };
