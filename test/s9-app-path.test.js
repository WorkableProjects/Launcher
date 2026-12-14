'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { resolveAppPath } = require('../main/app-path');

const ROOT = path.resolve('/srv/app');
const DIRS = ['renderer', 'shared', 'assets'];

test('serves files inside the served folders', () => {
  assert.equal(resolveAppPath(ROOT, '/renderer/index.html', DIRS), path.join(ROOT, 'renderer/index.html'));
  assert.equal(resolveAppPath(ROOT, '/shared/fonts/a%20b.woff2', DIRS), path.join(ROOT, 'shared/fonts/a b.woff2'));
});

test('refuses traversal, encoded or not', () => {
  for (const p of [
    '/package.json',
    '/renderer/../package.json',
    '/renderer%2F..%2Fpackage.json',
    '/renderer/%2e%2e/main/index.js',
    '/renderer%2F..%2F.git%2Fconfig',
    '/renderer%5C..%5Cpackage.json',
    '/renderer/..%2F..%2Fetc/passwd',
    '/%2e%2e/%2e%2e/etc/passwd',
    '/main/index.js',
    '/',
    '',
  ]) {
    assert.equal(resolveAppPath(ROOT, p, DIRS), null, p);
  }
});

test('refuses hidden segments, NUL and bad encoding', () => {
  assert.equal(resolveAppPath(ROOT, '/renderer/.secret', DIRS), null);
  assert.equal(resolveAppPath(ROOT, '/renderer/a%00.js', DIRS), null);
  assert.equal(resolveAppPath(ROOT, '/renderer/%E0%A4%A', DIRS), null);
});

test('status pings reach public https hosts only (S9)', () => {
  const { isPublicHttps, checkUrls } = require('../main/tools/status');
  for (const u of ['https://workableprojects.github.io/Zuno/', 'https://zuno.example.com/', 'https://github.com/WorkableProjects/.github']) assert.equal(isPublicHttps(u), true, u);
  for (const u of ['http://workableprojects.github.io/', 'https://127.0.0.1/', 'https://10.0.0.5/', 'https://[::1]/', 'https://localhost/', 'https://router.local/', 'https://nas/', 'https://a.example:8443/', 'https://u:p@a.example/', 'https://db.internal/'])
    assert.equal(isPublicHttps(u), false, u);
  // Even when the page puts a private URL in repo-cache.json, main refuses it.
  assert.throws(() => checkUrls(['https://192.168.1.1/'], [{ url: 'https://192.168.1.1/' }]), /FORBIDDEN/);
});
