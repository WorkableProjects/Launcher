'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../main/store');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-store-'));
}

test('read missing returns null, write then read round-trips', async () => {
  const s = createStore(tmp());
  assert.equal(s.read('settings.json'), null);
  await s.write('settings.json', { themeMode: 'auto' });
  assert.deepEqual(s.read('settings.json'), { themeMode: 'auto' });
});

test('unknown files are refused', () => {
  const s = createStore(tmp());
  assert.throws(() => s.read('../etc/passwd'), /INVALID/);
  assert.throws(() => s.write('other.json', {}), /INVALID/);
});

test('writes to one file are serialised; last write wins', async () => {
  const s = createStore(tmp());
  await Promise.all([1, 2, 3, 4, 5].map((n) => s.write('notes.json', { n })));
  assert.deepEqual(s.read('notes.json'), { n: 5 });
});

test('corrupt file is moved aside, not lost', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'notes.json'), '{oops');
  const s = createStore(dir);
  assert.equal(s.read('notes.json'), null);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('notes.json.corrupt-')));
});

test('renderer view: only renderer files written, main-only files unreadable', async () => {
  const s = createStore(tmp());
  await s.renderer.write('notes.json', { a: 1 });
  assert.throws(() => s.renderer.write('tabs.json', {}), /FORBIDDEN/);
  assert.throws(() => s.renderer.read('secrets.json'), /FORBIDDEN/);
});

test('section view: a section writes only its own main files', async () => {
  const s = createStore(tmp());
  await s.scoped('S1').write('tabs.json', { tabs: [] });
  assert.throws(() => s.scoped('S2').write('tabs.json', {}), /FORBIDDEN/);
  assert.throws(() => s.scoped('S1').write('notes.json', {}), /FORBIDDEN/);
});

test('files are written owner-only', async () => {
  const dir = tmp();
  const s = createStore(dir);
  await s.write('vault.json', {});
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'vault.json')).mode & 0o777, 0o600);
});
