'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = (f) => import(pathToFileURL(path.join(__dirname, '..', 'renderer', 'home', f)).href);

const cfg = (over = {}) => ({
  org: 'WorkableProjects', launcherLaunched: false, launcherRepo: 'Launcher', noLink: [],
  logos: { ChemistryWorks: '/public/logos/chemworks-mark.png' }, links: {}, hideForks: true, hideArchived: true, ...over,
});
const repo = (over = {}) => ({
  name: 'Thing', homepage: '', has_pages: false, html_url: 'https://github.com/WorkableProjects/Thing',
  owner: { login: 'WorkableProjects' }, private: false, fork: false, archived: false,
  description: 'A thing', pushed_at: '2026-01-01T00:00:00Z', language: 'JS', ...over,
});

test('link choice: homepage, pages, repo page', async () => {
  const { linkFor } = await load('logic.js');
  assert.equal(linkFor(repo({ homepage: 'https://x.test/' }), cfg()), 'https://x.test/');
  assert.equal(linkFor(repo({ homepage: 'ftp://x' }), cfg()), 'https://github.com/WorkableProjects/Thing');
  assert.equal(linkFor(repo({ has_pages: true }), cfg()), 'https://workableprojects.github.io/Thing/');
  assert.equal(linkFor(repo({ name: 'WorkableProjects.github.io', has_pages: true }), cfg()), 'https://workableprojects.github.io/');
  assert.equal(linkFor(repo(), cfg()), 'https://github.com/WorkableProjects/Thing');
});

test('link choice: override beats homepage; noLink and Launcher handling', async () => {
  const { linkFor } = await load('logic.js');
  assert.equal(linkFor(repo({ homepage: 'https://x.test/' }), cfg({ links: { Thing: 'https://o.test/' } })), 'https://o.test/');
  assert.equal(linkFor(repo({ name: 'The-Thing' }), cfg({ noLink: ['the thing'] })), null);
  assert.equal(linkFor(repo({ name: 'Launcher' }), cfg()), null);
  assert.notEqual(linkFor(repo({ name: 'launcher' }), cfg({ launcherLaunched: true })), null);
});

test('forks, archived and private repos are hidden', async () => {
  const { visibleRepos } = await load('logic.js');
  const list = [repo(), repo({ name: 'F', fork: true }), repo({ name: 'A', archived: true }), repo({ name: 'P', private: true })];
  assert.deepEqual(visibleRepos(list, cfg()).map((r) => r.name), ['Thing']);
  assert.equal(visibleRepos(list, cfg({ hideForks: false, hideArchived: false })).length, 3);
});

test('repo-cache shape: only linked repos in repos, rest in unlinked', async () => {
  const { buildCache, readCache } = await load('logic.js');
  const c = buildCache([repo({ name: 'ChemistryWorks', homepage: 'https://c.test/' }), repo({ name: 'Launcher' })], cfg(), new Date('2026-02-02T00:00:00Z'));
  assert.equal(c.v, 1);
  assert.equal(c.fetchedAt, '2026-02-02T00:00:00.000Z');
  assert.equal(c.repos.length, 1);
  const r = c.repos[0];
  for (const k of ['name', 'title', 'url', 'logo', 'homepage', 'pushedAt', 'description']) assert.ok(k in r, k);
  assert.equal(r.url, 'https://c.test/');
  assert.equal(r.logo, '/public/logos/chemworks-mark.png');
  assert.equal(c.unlinked[0].name, 'Launcher');
  assert.equal(buildCache([repo()], cfg()).repos[0].logo, null);
  assert.deepEqual(readCache(JSON.parse(JSON.stringify(c))).repos, c.repos);
  assert.equal(readCache({ v: 2, repos: [] }), null);
  assert.equal(readCache(null), null);
});

test('time slot boundaries', async () => {
  const { slotAt } = await load('logic.js');
  const t = (h) => slotAt(h).theme;
  assert.equal(t(5), 'dark');
  assert.equal(t(6), 'light');
  assert.equal(t(11), 'light');
  assert.equal(t(12), 'cyan');
  assert.equal(t(16), 'cyan');
  assert.equal(t(17), 'pink');
  assert.equal(t(19), 'pink');
  assert.equal(t(20), 'dark');
  assert.equal(t(0), 'dark');
});

test('theme resolution', async () => {
  const { resolveTheme } = await load('logic.js');
  assert.equal(resolveTheme('auto', 13, false), 'cyan');
  assert.equal(resolveTheme('system', 13, true), 'dark');
  assert.equal(resolveTheme('system', 13, false), 'light');
  assert.equal(resolveTheme('pink', 3, false), 'pink');
  assert.equal(resolveTheme('bogus', 3, false), 'dark');
});

test('slot label', async () => {
  const { slotAt, slotLabel } = await load('logic.js');
  assert.equal(slotLabel(slotAt(14)), 'Afternoon, Cyan');
});

test('greeting boundaries', async () => {
  const { greeting } = await load('logic.js');
  assert.equal(greeting(4), 'Good night');
  assert.equal(greeting(5), 'Good morning');
  assert.equal(greeting(11), 'Good morning');
  assert.equal(greeting(12), 'Good afternoon');
  assert.equal(greeting(16), 'Good afternoon');
  assert.equal(greeting(17), 'Good evening');
  assert.equal(greeting(20), 'Good evening');
  assert.equal(greeting(21), 'Good night');
});

test('relative time, initials, host, search', async () => {
  const { relTime, initials, hostOf, matches, filterRepos } = await load('logic.js');
  const now = Date.parse('2026-06-01T12:00:00Z');
  assert.equal(relTime('2026-06-01T01:00:00Z', now), 'today');
  assert.equal(relTime('2026-05-31T01:00:00Z', now), 'yesterday');
  assert.equal(relTime('2026-05-20T12:00:00Z', now), '12 days ago');
  assert.equal(relTime('2026-03-01T12:00:00Z', now), '3 mo ago');
  assert.equal(relTime('2024-06-01T12:00:00Z', now), '2 yr ago');
  assert.equal(relTime('nope', now), '');
  assert.equal(initials('ChemistryWorks'), 'CW');
  assert.equal(initials('zuno'), 'ZU');
  assert.equal(hostOf('https://a.test/b/'), 'a.test/b');
  assert.equal(hostOf('not a url'), '');
  assert.ok(matches({ name: 'Chemistry-Works', description: '' }, 'chemistry works'));
  assert.ok(matches({ name: 'x', description: 'blood drive' }, 'blooddrive'));
  assert.ok(!matches({ name: 'x', description: '' }, 'zzz'));
  assert.equal(filterRepos([{ name: 'a' }, { name: 'b' }], '').length, 2);
});

test('settings merge keeps other fields and rejects bad values', async () => {
  const { mergeSettings, normalizeSettings } = await load('logic.js');
  const m = mergeSettings({ v: 1, themeMode: 'dark', future: 7 }, { intro: 'short' });
  assert.deepEqual(m, { v: 1, themeMode: 'dark', future: 7, intro: 'short' });
  assert.equal(mergeSettings({}, { themeMode: 'neon' }).themeMode, undefined);
  assert.deepEqual(normalizeSettings(null), { themeMode: 'auto', intro: 'full', iconVariant: 'auto' });
});

test('updateSettings serialises read-modify-write', async () => {
  const { updateSettings } = await load('storage.js');
  let file = null;
  const api = {
    store: {
      read: async () => { await new Promise((r) => setTimeout(r, 5)); return file && JSON.parse(file); },
      write: async (_n, d) => { file = JSON.stringify(d); },
    },
  };
  await Promise.all([updateSettings(api, { themeMode: 'pink' }), updateSettings(api, { intro: 'off' }), updateSettings(api, { iconVariant: 'mono' })]);
  assert.deepEqual(JSON.parse(file), { v: 1, themeMode: 'pink', intro: 'off', iconVariant: 'mono' });
});

test('error messages and profile', async () => {
  const { errorMessage, classifyError, buildProfile, cleanName, isNotImplemented } = await load('logic.js');
  assert.match(errorMessage('rate', false), /token/);
  assert.match(errorMessage('offline', false), /offline/);
  assert.equal(errorMessage('offline', true), '');
  assert.match(errorMessage('network', true), /saved list/);
  assert.equal(classifyError(new Error('rate'), true), 'rate');
  assert.equal(classifyError(new TypeError('fetch failed'), false), 'offline');
  assert.equal(classifyError(new Error('http 500'), true), 'http');
  assert.equal(cleanName('  ' + 'a'.repeat(50)).length, 40);
  const p = buildProfile({ createdAt: '2020-01-01T00:00:00.000Z' }, ' Al ');
  assert.deepEqual(p, { v: 1, name: 'Al', createdAt: '2020-01-01T00:00:00.000Z' });
  assert.ok(isNotImplemented(new Error('[NOT_IMPLEMENTED] x')));
});

test('home greeting: small hours read "Working late", the rest follow greeting()', async () => {
  const { homeGreeting, greeting } = await load('logic.js');
  for (const h of [0, 2, 4]) assert.equal(homeGreeting(h), 'Working late');
  for (const h of [5, 11, 12, 16, 17, 20, 21, 23]) assert.equal(homeGreeting(h), greeting(h));
  assert.equal(greeting(2), 'Good night'); // the intro still says this
});

test('language colours, filter and monogram', async () => {
  const { langColor, filterByLanguage, monogram, hashHue } = await load('logic.js');
  assert.equal(langColor('TypeScript'), '#3178c6');
  assert.equal(langColor('Python'), '#3572A5');
  assert.equal(langColor('Rust'), null);
  assert.equal(langColor('toString'), null);
  const items = [{ language: 'CSS' }, { language: 'HTML' }, { language: '' }];
  assert.equal(filterByLanguage(items, 'CSS').length, 1);
  assert.equal(filterByLanguage(items, '').length, 3);
  const m = monogram('ChemistryWorks');
  assert.equal(m.text, 'CW');
  assert.equal(m.hue, hashHue('ChemistryWorks'));
  assert.ok(m.hue >= 0 && m.hue < 360);
  assert.equal(hashHue('abc'), hashHue('abc'));
  assert.notEqual(hashHue('abc'), hashHue('abd'));
});

test('status cache lookup and tooltip text', async () => {
  const { statusMap, statusFor, statusTitle, agoShort } = await load('logic.js');
  const now = Date.parse('2026-03-01T12:00:00Z');
  const file = { v: 1, results: [
    { url: 'https://a.test/x/', ok: true, status: 200, ms: 141.6, checkedAt: '2026-03-01T11:57:00Z' },
    { url: 'https://b.test/', ok: false, status: 503, ms: 90, checkedAt: '2026-03-01T09:00:00Z' },
    { url: 'https://c.test/', ok: false, status: 0, ms: 0, checkedAt: '2026-02-26T12:00:00Z' },
    { nope: 1 },
  ] };
  const map = statusMap(file);
  assert.equal(map.size, 3);
  assert.equal(statusMap(null).size, 0);
  assert.equal(statusMap({ results: 'x' }).size, 0);
  assert.equal(statusFor(map, 'https://a.test/x').ok, true);
  assert.equal(statusFor(map, 'https://zzz.test/'), null);
  assert.equal(statusTitle(statusFor(map, 'https://a.test/x/'), now), 'Up · 142 ms · checked 3m ago');
  assert.equal(statusTitle(statusFor(map, 'https://b.test/'), now), 'Down · HTTP 503 · checked 3h ago');
  assert.equal(statusTitle(statusFor(map, 'https://c.test/'), now), 'Down · no response · checked 3d ago');
  assert.equal(statusTitle(null, now), '');
  assert.equal(agoShort('2026-03-01T11:59:50Z', now), 'just now');
  assert.equal(agoShort('garbage', now), '');
});

test('locked apps are hidden from Home and dropped from an old cache', async () => {
  const { visibleRepos, readCache } = await load('logic.js');
  const locked = cfg({ lockedApps: ['ChemistryWorks'] });
  assert.deepEqual(visibleRepos([repo({ name: 'ChemistryWorks' }), repo({ name: 'Zuno' })], locked).map((r) => r.name), ['Zuno']);
  const file = { v: 1, fetchedAt: null, repos: [{ name: 'ChemistryWorks', url: 'https://c.test/' }, { name: 'Zuno', url: 'https://z.test/' }], unlinked: [{ name: 'Chemistry-Works' }] };
  const c = readCache(file, locked);
  assert.deepEqual(c.repos.map((r) => r.name), ['Zuno']);
  assert.deepEqual(c.unlinked, []);
});

test('ChemistryWorks appears in Home and survives cache restore when unlocked', async () => {
  const { visibleRepos, buildCache, readCache } = await load('logic.js');
  const apps = [repo({ name: 'ChemistryWorks' }), repo({ name: 'Zuno' })];
  assert.deepEqual(visibleRepos(apps).map((r) => r.name), ['ChemistryWorks', 'Zuno']);
  const cache = buildCache(apps, cfg(), new Date('2026-12-18T00:00:00Z'));
  assert.deepEqual(readCache(cache).repos.map((r) => r.name), ['ChemistryWorks', 'Zuno']);
});
