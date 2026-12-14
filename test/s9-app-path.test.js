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
