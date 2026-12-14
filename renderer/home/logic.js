// Pure logic for Home and Settings (S2). No DOM, no Electron: unit-tested with node --test.
import { config as defaultConfig } from './config.js';

export const THEME_MODES = ['auto', 'system', 'light', 'dark', 'cyan', 'pink'];
export const INTRO_MODES = ['full', 'short', 'off'];
export const ICON_VARIANTS = ['auto', 'mono'];
export const NAME_MAX = 40;

// Same slots as the frontend's app.js. Hours past midnight count as 24..29.
export const SLOTS = [
  { from: 6, to: 12, theme: 'light', name: 'Morning' },
  { from: 12, to: 17, theme: 'cyan', name: 'Afternoon' },
  { from: 17, to: 20, theme: 'pink', name: 'Evening' },
  { from: 20, to: 30, theme: 'dark', name: 'Night' },
];

export function slotAt(hour) {
  let h = hour;
  if (h < 6) h += 24;
  for (const s of SLOTS) if (h >= s.from && h < s.to) return s;
  return SLOTS[3];
}

export function slotLabel(slot) {
  return slot.name + ', ' + slot.theme.charAt(0).toUpperCase() + slot.theme.slice(1);
}

// mode + hour + OS appearance -> concrete theme name
export function resolveTheme(mode, hour, systemDark) {
  if (mode === 'auto') return slotAt(hour).theme;
  if (mode === 'system') return systemDark ? 'dark' : 'light';
  return THEME_MODES.includes(mode) ? mode : slotAt(hour).theme;
}

export function greeting(hour) {
  return hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : hour < 21 ? 'Good evening' : 'Good night';
}

export const norm = (s) => String(s).toLowerCase().replace(/[\s_\-.]/g, '');

export function relTime(iso, now = Date.now()) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const d = (now - t) / 864e5;
  if (d < 1) return 'today';
  if (d < 2) return 'yesterday';
  if (d < 30) return Math.floor(d) + ' days ago';
  if (d < 365) return Math.floor(d / 30) + ' mo ago';
  return Math.floor(d / 365) + ' yr ago';
}

export function initials(t) {
  const caps = String(t).replace(/[^A-Z]/g, '');
  return (caps.length >= 2 ? caps.slice(0, 2) : String(t).slice(0, 2)).toUpperCase();
}

export function hostOf(u) {
  try {
    const x = new URL(u);
    return x.host + x.pathname.replace(/\/$/, '');
  } catch {
    return '';
  }
}

// The frontend's link choice: noLink -> unlaunched Launcher -> override -> homepage -> Pages -> repo page.
export function linkFor(r, config = defaultConfig) {
  const key = norm(r.name);
  if ((config.noLink || []).map(norm).includes(key)) return null;
  if (key === norm(config.launcherRepo) && !config.launcherLaunched) return null;
  if (config.links && config.links[r.name]) return config.links[r.name];
  if (r.homepage && /^https?:\/\//.test(r.homepage)) return r.homepage;
  if (r.has_pages) {
    const owner = String((r.owner && r.owner.login) || config.org).toLowerCase();
    return r.name.toLowerCase() === owner + '.github.io'
      ? 'https://' + owner + '.github.io/'
      : 'https://' + owner + '.github.io/' + r.name + '/';
  }
  return r.html_url;
}

export function logoFor(name, config = defaultConfig) {
  const want = norm(name);
  for (const k of Object.keys(config.logos || {})) if (norm(k) === want) return config.logos[k];
  return null;
}

// Hides private repos, forks and archived repos when the config says so, and GitHub's special
// repos whose names start with a dot (.github is the org profile, not an app; owner decision).
export function visibleRepos(list, config = defaultConfig) {
  return list.filter(
    (r) =>
      !r.private &&
      !(config.hideForks && r.fork) &&
      !(config.hideArchived && r.archived) &&
      !(config.hideDotRepos !== false && String(r.name || '').startsWith('.')),
  );
}

// GitHub API list -> repo-cache.json. `repos` holds only launched repos that have a link (S1's
// picker reads it); the rest go under `unlinked`.
export function buildCache(list, config = defaultConfig, now = new Date()) {
  const repos = [];
  const unlinked = [];
  for (const r of visibleRepos(list, config)) {
    const url = linkFor(r, config);
    if (url) {
      repos.push({
        name: r.name,
        title: r.name,
        url,
        logo: logoFor(r.name, config),
        homepage: r.homepage || null,
        pushedAt: r.pushed_at || null,
        description: r.description || '',
        language: r.language || '',
      });
    } else {
      unlinked.push({ name: r.name, title: r.name, htmlUrl: r.html_url, pushedAt: r.pushed_at || null, description: r.description || '' });
    }
  }
  return { v: 1, fetchedAt: now.toISOString(), repos, unlinked };
}

// Returns { fetchedAt, repos, unlinked } from a stored file, or null when it is not usable.
export function readCache(file) {
  if (!file || file.v !== 1 || !Array.isArray(file.repos)) return null;
  const repos = file.repos.filter((r) => r && typeof r.name === 'string' && typeof r.url === 'string');
  const unlinked = Array.isArray(file.unlinked) ? file.unlinked.filter((r) => r && typeof r.name === 'string') : [];
  return { fetchedAt: file.fetchedAt || null, repos, unlinked };
}

export function searchText(r) {
  if (!r) return '';
  if (typeof r._search === 'string') return r._search;
  const s = norm([r.title, r.name, r.description, r.language, r.url].filter(Boolean).join(' '));
  r._search = s;
  return s;
}

export function matches(r, query) {
  const q = norm(query);
  return !q || searchText(r).includes(q);
}

export function filterRepos(items, query) {
  return items.filter((r) => matches(r, query));
}

// What to say when a load fails. kind: 'rate' | 'offline' | 'http' | 'network'.
export function errorMessage(kind, hasCache) {
  if (kind === 'offline') return hasCache ? '' : 'You are offline. Connect to the internet to load the list.';
  if (hasCache) return 'Showing the saved list. Could not refresh from GitHub.';
  if (kind === 'rate') return 'The GitHub hourly limit was reached. Try again later, or add a token in Settings.';
  return 'Could not reach GitHub. Check your connection and try again.';
}

export function classifyError(err, online) {
  const m = String((err && err.message) || err);
  if (m === 'rate') return 'rate';
  if (online === false) return 'offline';
  if (/^http /.test(m)) return 'http';
  return 'network';
}

/* ---------- Settings and profile files ---------- */

export function cleanName(s) {
  return String(s == null ? '' : s).trim().slice(0, NAME_MAX);
}

// Read-modify-write in one place: keeps fields this code does not know (other sections' fields stay).
export function mergeSettings(current, patch) {
  const base = current && typeof current === 'object' ? current : {};
  const out = { ...base, v: 1 };
  const p = patch || {};
  if (THEME_MODES.includes(p.themeMode)) out.themeMode = p.themeMode;
  if (INTRO_MODES.includes(p.intro)) out.intro = p.intro;
  if (ICON_VARIANTS.includes(p.iconVariant)) out.iconVariant = p.iconVariant;
  return out;
}

export function normalizeSettings(file) {
  const s = file && typeof file === 'object' ? file : {};
  return {
    themeMode: THEME_MODES.includes(s.themeMode) ? s.themeMode : 'auto',
    intro: INTRO_MODES.includes(s.intro) ? s.intro : 'full',
    iconVariant: ICON_VARIANTS.includes(s.iconVariant) ? s.iconVariant : 'auto',
  };
}

export function buildProfile(current, name, now = new Date()) {
  return { v: 1, name: cleanName(name), createdAt: (current && current.createdAt) || now.toISOString() };
}

export function isNotImplemented(e) {
  return /^\[NOT_IMPLEMENTED\]/.test(String((e && e.message) || e));
}
