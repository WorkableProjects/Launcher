'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../shared/contract');
const { createVault, restoreScript } = require('../main/vault/vault');
const { fakeCrypto, memStore } = require('./s3-helpers');

const KEY = { area: 'session', key: 'cw:adminKey' };

function fakeSender(id = 1, repoExec) {
  const calls = [];
  return {
    id,
    calls,
    isDestroyed: () => false,
    executeJavaScript: async (js) => {
      calls.push(js);
      return repoExec ? repoExec(js) : true;
    },
  };
}

function setup() {
  const store = memStore();
  const events = [];
  const vault = createVault({
    store,
    crypto: fakeCrypto(),
    targets: C.VAULT_TARGETS,
    emit: (c, p) => events.push([c, p]),
    now: () => '2026-12-14T10:00:00.000Z',
  });
  return { vault, store, events };
}

const meta = (sender, repo = 'ChemistryWorks') => ({ sender, tab: { tabId: 't1', repo, partition: 'persist:app-x' } });

test('new key is saved encrypted; same value does not write again', async () => {
  const { vault, store } = setup();
  const s = fakeSender();
  const r = await vault.capture(meta(s), { ...KEY, value: '"abc"' });
  assert.equal(r.saved, true);
  assert.equal(store.files['vault.json'].entries.length, 1);
  assert.doesNotMatch(JSON.stringify(store.files['vault.json']), /abc/);
  assert.equal(store.files['vault.json'].entries[0].savedAt, '2026-12-14T10:00:00.000Z');
  const n = store.writes.length;
  const again = await vault.capture(meta(s), { ...KEY, value: '"abc"' });
  assert.equal(again.saved, false);
  assert.equal(store.writes.length, n);
});

test('changed value updates the saved copy', async () => {
  const { vault, store } = setup();
  const s = fakeSender();
  await vault.capture(meta(s), { ...KEY, value: '"one"' });
  const r = await vault.capture(meta(s), { ...KEY, value: '"two"' });
  assert.equal(r.saved, true);
  assert.equal(store.files['vault.json'].entries.length, 1);
  assert.deepEqual(vault.exportAll().entries.map((e) => e.value), ['"two"']);
});

test('key removed while open (Lock) is offered back, never restored on its own (S9)', async () => {
  const { vault, events } = setup();
  const s = fakeSender();
  await vault.capture(meta(s), { ...KEY, value: '"abc"' });
  await vault.capture(meta(s), { ...KEY, value: null });
  assert.deepEqual(events, [['vault:wiped', { repo: 'ChemistryWorks', key: 'cw:adminKey', restored: false, reason: 'removed' }]]);
  assert.equal(s.calls.length, 0);
  // A repeated null from the same tab does not notify again.
  await vault.capture(meta(s), { ...KEY, value: null });
  assert.equal(events.length, 1);
});

test('null with no saved copy emits nothing', async () => {
  const { vault, events } = setup();
  await vault.capture(meta(fakeSender()), { ...KEY, value: null });
  assert.equal(events.length, 0);
});

test('key missing when the app reopens is restored without asking, by default (S9)', async () => {
  const { vault, events } = setup();
  await vault.capture(meta(fakeSender(1)), { ...KEY, value: '"abc"' });
  // After a restart the tab is new and its first report has no key.
  const s2 = fakeSender(2);
  await vault.capture(meta(s2), { ...KEY, value: null });
  assert.equal(s2.calls.length, 1);
  assert.equal(s2.calls[0], restoreScript('session', 'cw:adminKey', '"abc"'));
  assert.deepEqual(events[0][1], { repo: 'ChemistryWorks', key: 'cw:adminKey', restored: true, reason: 'missing' });
});

test('restore on open can be turned off per app; then the key is offered (S9)', async () => {
  const { vault, events } = setup();
  await vault.capture(meta(fakeSender(1)), { ...KEY, value: '"abc"' });
  await vault.setAutoRestore({ repo: 'ChemistryWorks', on: false });
  const s2 = fakeSender(2);
  await vault.capture(meta(s2), { ...KEY, value: null });
  assert.equal(s2.calls.length, 0);
  assert.deepEqual(events[0][1], { repo: 'ChemistryWorks', key: 'cw:adminKey', restored: false, reason: 'missing' });
});

test('failed auto restore reports restored false', async () => {
  const { vault, events } = setup();
  await vault.capture(meta(fakeSender(1)), { ...KEY, value: '"abc"' });
  await vault.capture(meta(fakeSender(2, () => false)), { ...KEY, value: null });
  assert.equal(events[0][1].restored, false);
  assert.equal(events[0][1].reason, 'missing');
});

test('keys outside VAULT_TARGETS are ignored', async () => {
  const { vault, store } = setup();
  const s = fakeSender();
  for (const p of [
    { area: 'local', key: 'cw:adminKey', value: 'x' },
    { area: 'session', key: 'cw:other', value: 'x' },
    { area: 'session', key: 'cw:adminKey', value: 5 },
    null,
    'text',
  ]) {
    const r = await vault.capture(meta(s), p);
    assert.equal(r.handled, false);
  }
  assert.equal(store.writes.length, 0);
});

test('repo comes from meta.tab, never the payload', async () => {
  const { vault, store } = setup();
  const s = fakeSender();
  // Payload claims ChemistryWorks, tab is another repo: nothing saved.
  const r = await vault.capture(meta(s, 'SomeOtherApp'), { ...KEY, repo: 'ChemistryWorks', value: '"x"' });
  assert.equal(r.handled, false);
  assert.equal(store.writes.length, 0);
  // No tab at all: ignored.
  assert.equal((await vault.capture({ sender: s, tab: null }, { ...KEY, value: '"x"' })).handled, false);
});

test('oversized values are ignored', async () => {
  const { vault } = setup();
  const r = await vault.capture(meta(fakeSender()), { ...KEY, value: 'x'.repeat(65 * 1024) });
  assert.equal(r.handled, false);
});

test('restore: INVALID when nothing saved, FAILED without an open tab, writes into live tabs', async () => {
  const { vault } = setup();
  await assert.rejects(vault.restore({ repo: 'ChemistryWorks', key: 'cw:adminKey' }), /\[INVALID\]/);
  const s = fakeSender();
  await vault.capture(meta(s), { ...KEY, value: '"abc"' });
  const dead = fakeSender(2);
  await vault.capture(meta(dead), { ...KEY, value: '"abc"' });
  dead.isDestroyed = () => true;
  await vault.capture(meta(s), { ...KEY, value: null });
  await vault.restore({ repo: 'ChemistryWorks', key: 'cw:adminKey' });
  assert.equal(s.calls.length, 1);
  assert.equal(dead.calls.length, 0);

  const lone = setup();
  await lone.vault.capture(meta(fakeSender(3)), { ...KEY, value: '"abc"' });
  const s2 = lone.vault; // no live tab after the only one is destroyed
  const gone = fakeSender(4);
  const v3 = setup().vault;
  await v3.capture(meta(gone), { ...KEY, value: '"q"' });
  gone.isDestroyed = () => true;
  await assert.rejects(v3.restore({ repo: 'ChemistryWorks', key: 'cw:adminKey' }), /Open Chemistry Works first\./);
  assert.ok(s2);
});

test('restoreScript JSON-encodes key and value', () => {
  const js = restoreScript('session', 'k"ey', 'va"l\'ue\n');
  assert.match(js, /sessionStorage\.setItem\("k\\"ey", "va\\"l'ue\\n"\)/);
  assert.match(restoreScript('local', 'a', 'b'), /localStorage/);
});

test('list reports saved keys, presence and autoRestore', async () => {
  const { vault } = setup();
  // Restore on open is on by default (S9).
  assert.deepEqual(vault.list(), [{ repo: 'ChemistryWorks', keys: [], autoRestore: true }]);
  const s = fakeSender();
  await vault.capture(meta(s), { ...KEY, value: '"abc"' });
  let l = vault.list();
  assert.equal(l[0].keys[0].present, true);
  assert.equal(l[0].keys[0].savedAt, '2026-12-14T10:00:00.000Z');
  await vault.capture(meta(s), { ...KEY, value: null });
  l = vault.list();
  assert.equal(l[0].keys[0].present, false);
});

test('forget drops the saved copy; setAutoRestore validates', async () => {
  const { vault } = setup();
  await vault.capture(meta(fakeSender()), { ...KEY, value: '"abc"' });
  await vault.forget({ repo: 'ChemistryWorks' });
  assert.equal(vault.list()[0].keys.length, 0);
  await assert.rejects(vault.setAutoRestore({ repo: 'Nope', on: true }), /\[INVALID\]/);
  await assert.rejects(vault.setAutoRestore({ repo: 'ChemistryWorks', on: 'yes' }), /\[INVALID\]/);
  await vault.setAutoRestore({ repo: 'ChemistryWorks', on: true });
  assert.deepEqual(vault.getSettings(), { autoRestore: { ChemistryWorks: true } });
});

test('without secure storage nothing is saved', async () => {
  const vault = createVault({ store: memStore(), crypto: fakeCrypto(false), targets: C.VAULT_TARGETS, emit() {} });
  await assert.rejects(vault.capture(meta(fakeSender()), { ...KEY, value: '"x"' }), /\[FAILED\]/);
});

test('vault ignores and never writes into a tab that left its start host (S9)', async () => {
  const { vault, store, events } = setup();
  const START = 'https://workableprojects.github.io/ChemistryWorks/';
  const tabAt = (id, url) => {
    const sender = { ...fakeSender(id), getURL: () => url };
    return { sender, m: { sender, tab: { tabId: 't' + id, repo: 'ChemistryWorks', partition: 'persist:app-x', startUrl: START } } };
  };
  const a = tabAt(1, START);
  await vault.capture(a.m, { ...KEY, value: '"abc"' });
  assert.equal(store.files['vault.json'].entries.length, 1);
  // Reopened on the same host, other path: the app's own storage, so the key is restored.
  const b = tabAt(2, 'https://workableprojects.github.io/ChemistryWorks/admin');
  await vault.capture(b.m, { ...KEY, value: null });
  assert.equal(events.filter(([c]) => c === 'vault:wiped').length, 1);
  assert.equal(b.sender.calls.length, 1);
  // Reopened on another host: nothing reported, nothing injected.
  const c = tabAt(3, 'https://accounts.google.com/signin');
  const r = await vault.capture(c.m, { ...KEY, value: null });
  assert.equal(r.handled, false);
  assert.equal(events.filter(([e]) => e === 'vault:wiped').length, 1);
  assert.equal(c.sender.calls.length, 0);
});
