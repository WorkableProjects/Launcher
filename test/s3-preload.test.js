'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../shared/contract');

test('preload/tab.js watches exactly the contract VAULT_TARGETS', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'preload', 'tab.js'), 'utf8');
  const m = src.match(/const WATCHED = (\[[\s\S]*?\]);/);
  assert.ok(m, 'WATCHED list not found');
  const watched = new Function('return ' + m[1])();
  const expected = Object.values(C.VAULT_TARGETS).flat().map((t) => ({ area: t.area, key: t.key }));
  const norm = (l) => l.map((t) => t.area + '|' + t.key).sort();
  assert.deepEqual(norm(watched), norm(expected));
});

test('preload/tab.js exposes only the native prompt bridge to the page', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'preload', 'tab.js'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.match(src, /exposeInMainWorld\('__launcherPrompt'/);
  assert.match(src, /sendSync\('tab:prompt'/);
  assert.doesNotMatch(src, /exposeInMainWorld\('(?!__launcherPrompt)/);
});
