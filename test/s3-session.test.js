'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../shared/contract');
const { createSessions, permissionAllowed } = require('../main/session');

test('permissionAllowed: only the three permissions, only for org hosts', () => {
  const org = 'https://workableprojects.github.io/ChemistryWorks/';
  for (const p of ['clipboard-sanitized-write', 'fullscreen', 'notifications']) {
    assert.equal(permissionAllowed(p, org, C.ORG_HOSTS), true);
    assert.equal(permissionAllowed(p, 'https://evil.example/', C.ORG_HOSTS), false);
  }
  for (const p of ['media', 'geolocation', 'clipboard-read', 'openExternal']) {
    assert.equal(permissionAllowed(p, org, C.ORG_HOSTS), false);
  }
  assert.equal(permissionAllowed('fullscreen', 'not a url', C.ORG_HOSTS), false);
});

test('forRepo configures each partition once and flushes on before-quit', async () => {
  const made = [];
  const handlers = {};
  const fakeSession = (partition) => {
    const s = { partition, flushed: 0, flushStorageData() { this.flushed++; }, setPermissionRequestHandler(f) { this.req = f; }, setPermissionCheckHandler(f) { this.chk = f; } };
    made.push(s);
    return s;
  };
  const app = { on: (e, f) => { handlers[e] = f; } };
  const sessions = createSessions({ electronSession: { fromPartition: fakeSession }, contract: C, app });
  const a = sessions.forRepo('ChemistryWorks');
  assert.equal(sessions.forRepo('chemistryworks'), a);
  assert.equal(made.length, 1);
  assert.equal(a.partition, 'persist:app-chemistryworks');
  sessions.forRepo('Zuno');
  assert.equal(made.length, 2);
  let granted;
  a.req({ getURL: () => '' }, 'fullscreen', (g) => { granted = g; }, { requestingUrl: 'https://workableprojects.github.io/x' });
  assert.equal(granted, true);
  a.req({ getURL: () => '' }, 'media', (g) => { granted = g; }, { requestingUrl: 'https://workableprojects.github.io/x' });
  assert.equal(granted, false);
  assert.equal(a.chk(null, 'notifications', 'https://workableprojects.github.io'), true);
  assert.equal(a.chk(null, 'notifications', 'https://other.example'), false);
  await handlers['before-quit']();
  assert.deepEqual(made.map((s) => s.flushed), [1, 1]);
  assert.throws(() => sessions.forRepo(''), /empty repo name/);
});
