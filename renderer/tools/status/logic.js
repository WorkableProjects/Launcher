// App Status logic (S6). Pure.
export const STALE_MS = 5 * 60 * 1000;
export const CHUNK = 50;

export function relTime(iso, now = Date.now()) {
  const t = new Date(iso).getTime();
  if (!iso || Number.isNaN(t)) return 'never';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
  const h = Math.round(m / 60);
  if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
  const d = Math.round(h / 24);
  if (d < 30) return d + (d === 1 ? ' day ago' : ' days ago');
  const mo = Math.round(d / 30);
  if (mo < 12) return mo + (mo === 1 ? ' month ago' : ' months ago');
  const y = Math.round(d / 365);
  return y + (y === 1 ? ' year ago' : ' years ago');
}

export function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

export function resultsFrom(file) {
  return file && Array.isArray(file.results) ? file.results.filter((r) => r && typeof r.url === 'string') : [];
}

export function newestCheck(results) {
  let max = 0;
  for (const r of results) {
    const t = new Date(r.checkedAt).getTime();
    if (t > max) max = t;
  }
  return max ? new Date(max).toISOString() : null;
}

// True when the cache is missing or older than 5 minutes.
export function isStale(results, now = Date.now()) {
  const newest = newestCheck(results);
  return !newest || now - new Date(newest).getTime() > STALE_MS;
}

// Replace results by URL, keep the others (apps that were not part of this check).
export function mergeResults(old, fresh) {
  const map = new Map(old.map((r) => [r.url, r]));
  for (const r of fresh) map.set(r.url, r);
  return [...map.values()];
}

export function chunk(list, size = CHUNK) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// Response time colour: under 300 ms success, under 1000 ms warning, else danger.
export function latencyTone(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return null;
  if (ms < 300) return 'success';
  if (ms < 1000) return 'warning';
  return 'danger';
}

// One row per app: repo-cache entry + its last result.
export function rows(repos, results, now = Date.now()) {
  const byUrl = new Map(results.map((r) => [r.url, r]));
  return (repos || []).map((repo) => {
    const r = byUrl.get(repo.url) || null;
    let state = 'unknown';
    let detail = 'Not checked yet';
    if (r) {
      state = r.ok ? 'up' : 'down';
      detail = r.ok ? r.ms + ' ms' : r.status ? 'Status ' + r.status : 'No response';
    }
    return {
      name: repo.name,
      title: repo.title || repo.name,
      host: hostOf(repo.url),
      logo: repo.logo || null,
      state,
      detail,
      ms: r && r.ok && typeof r.ms === 'number' ? r.ms : null,
      checked: r ? 'Checked ' + relTime(r.checkedAt, now) : '',
      updated: repo.pushedAt ? 'Updated ' + relTime(repo.pushedAt, now) : '',
    };
  });
}
