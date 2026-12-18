'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../shared/contract');

const ROOT = path.join(__dirname, '..');
const sections = Object.keys(C.SECTIONS);

test('every channel is well formed', () => {
  for (const [name, s] of Object.entries(C.CHANNELS)) {
    assert.match(name, /^[a-z]+:[a-zA-Z]+$/, name);
    assert.ok(['invoke', 'send', 'sync', 'event'].includes(s.kind), name + ' kind');
    assert.ok(['shell', 'tab'].includes(s.from), name + ' from');
    assert.ok(sections.includes(s.owner), name + ' owner');
    assert.ok(s.sig, name + ' sig');
  }
});

test('preload namespaces do not clash with launcher.on / launcher.role', () => {
  for (const name of Object.keys(C.CHANNELS)) {
    const [ns, method] = name.split(':');
    assert.notEqual(ns, 'on');
    assert.notEqual(ns, 'role');
    assert.ok(method);
  }
});

test('preload uses the contract bootstrap channel', () => {
  const src = fs.readFileSync(path.join(ROOT, 'preload/index.js'), 'utf8');
  assert.ok(src.includes(`'${C.BOOTSTRAP_CHANNEL}'`));
  assert.ok(!/require\(['"]\.\.?\//.test(src), 'sandboxed preload must not require local files');
});

test('store files have a known owner and writer', () => {
  for (const [file, m] of Object.entries(C.STORE_FILES)) {
    assert.match(file, /^[a-z-]+\.json$/);
    assert.ok(sections.includes(m.owner), file);
    assert.ok(['main', 'renderer'].includes(m.writer), file);
    if (m.writer === 'renderer') assert.equal(m.rendererRead, true, file + ' renderer writes but cannot read');
  }
  for (const s of ['secrets.json', 'vault.json', 'webhooks.json']) assert.equal(C.STORE_FILES[s].rendererRead, false, s);
});

test('store-schema.md documents every store file', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'shared/store-schema.md'), 'utf8');
  for (const file of Object.keys(C.STORE_FILES)) assert.ok(doc.includes('`' + file + '`'), file);
});

test('secrets', () => {
  assert.equal(C.secretOwner('github-token'), 'S2');
  assert.equal(C.secretOwner('webhook:abc'), 'S5');
  assert.equal(C.secretOwner('nope'), null);
  assert.deepEqual([...C.RENDERER_SECRETS], ['github-token']);
});

test('partitions', () => {
  assert.equal(C.appPartition('ChemistryWorks'), 'persist:app-chemistryworks');
  assert.equal(C.appPartition('BHS blood_DRIVE'), 'persist:app-bhs-blood-drive');
  assert.throws(() => C.appPartition('--'));
  assert.notEqual(C.SHELL_PARTITION, C.appPartition('shell'));
});

test('tab navigation allow-list', () => {
  const start = 'https://workableprojects.github.io/Zuno/';
  assert.equal(C.isAllowedTabNavigation('https://workableprojects.github.io/Other/', start), true);
  assert.equal(C.isAllowedTabNavigation('https://evil.example/', start), false);
  assert.equal(C.isAllowedTabNavigation('http://workableprojects.github.io/', start), false);
  assert.equal(C.isAllowedTabNavigation('https://user:pw@workableprojects.github.io/', start), false);
  assert.equal(C.isAllowedTabNavigation('https://zuno.example.com/a', 'https://zuno.example.com/'), true);
  assert.equal(C.isAllowedTabNavigation('not a url', start), false);
  assert.equal(C.isAuthPopup('https://discord.com/oauth2/authorize?x=1'), true);
  assert.equal(C.isAuthPopup('https://discord.com.evil.example/'), false);
  assert.equal(C.isAuthPopup('https://accounts.google.com/o/oauth2/v2/auth?x=1'), true);
});

test('main modules and services line up', () => {
  for (const m of C.MAIN_MODULES) {
    assert.ok(sections.includes(m.section), m.path);
    assert.match(m.path, /^main\/.+\.js$/);
    if (m.service) assert.equal(C.SERVICES[m.service].owner, m.section, m.path);
  }
});

test('shell page has a slot for every renderer module', () => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
  for (const m of C.RENDERER_MODULES) {
    if (m.slot) assert.ok(html.includes(`id="${m.slot}"`), m.slot);
    assert.match(m.entry, /^renderer\/.+\/index\.js$/);
  }
  assert.ok(html.includes('id="view"'));
  assert.ok(html.includes('id="tool"'));
  assert.ok(html.includes('Content-Security-Policy'));
});

test('menu commands are unique', () => {
  assert.equal(new Set(C.MENU_COMMANDS).size, C.MENU_COMMANDS.length);
});

test('contract also loads as a browser script', () => {
  const vm = require('node:vm');
  const sandbox = { globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'shared/contract.js'), 'utf8'), sandbox);
  assert.ok(sandbox.LAUNCHER_CONTRACT.CHANNELS['tabs:open']);
});

test('shell URL check', () => {
  assert.equal(C.isShellUrl('app://launcher/renderer/index.html'), true);
  assert.equal(C.isShellUrl('app://other/x'), false);
  assert.equal(C.isShellUrl('https://launcher/'), false);
  assert.equal(C.isShellUrl(''), false);
});
