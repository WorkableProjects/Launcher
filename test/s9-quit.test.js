'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { wireQuit } = require('../main/quit');

// A fake app: quit() emits before-quit; the process "exits" only if nobody prevented it.
function fakeApp() {
  const app = new EventEmitter();
  app.exited = false;
  app.quit = () => {
    let prevented = false;
    app.emit('before-quit', { preventDefault: () => (prevented = true) });
    if (!prevented) app.exited = true;
  };
  return app;
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test('quit waits for a slow task and the flush, then exits once', async () => {
  const app = fakeApp();
  const order = [];
  const tasks = [{ section: 'S7', fn: async () => { await tick(30); order.push('install'); } }];
  wireQuit(app, { tasks, flush: async () => order.push('flush'), warn: () => {} });
  app.quit();
  assert.equal(app.exited, false);
  app.quit(); // a second Cmd+Q while finishing must not cut it short
  assert.equal(app.exited, false);
  await tick(60);
  assert.deepEqual(order, ['install', 'flush']);
  assert.equal(app.exited, true);
});

test('a failing task does not block quitting', async () => {
  const app = fakeApp();
  const warned = [];
  wireQuit(app, { tasks: [{ section: 'S7', fn: async () => { throw new Error('boom'); } }], flush: async () => {}, warn: (...a) => warned.push(a.join(' ')) });
  app.quit();
  await tick(10);
  assert.equal(app.exited, true);
  assert.match(warned[0], /S7.*boom/);
});

test('a hung task is capped', async () => {
  const app = fakeApp();
  wireQuit(app, { tasks: [{ section: 'S7', fn: () => new Promise(() => {}) }], flush: async () => {}, warn: () => {}, capMs: 20 });
  app.quit();
  await tick(50);
  assert.equal(app.exited, true);
});
