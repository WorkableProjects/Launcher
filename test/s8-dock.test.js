'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const dock = require('../main/dock-icon');

test('variant and dark mode pick the file', () => {
  assert.equal(dock.pickFile('mono', false), 'mono.png');
  assert.equal(dock.pickFile('mono', true), 'mono.png');
  assert.equal(dock.pickFile('auto', true), 'dark.png');
  assert.equal(dock.pickFile('auto', false), 'default.png');
});

test('unknown saved variants fall back to auto', () => {
  assert.equal(dock.normalise(undefined), 'auto');
  assert.equal(dock.normalise('sparkle'), 'auto');
  assert.equal(dock.normalise('mono'), 'mono');
});

test('image folder: resources when packaged, build/dock in development', () => {
  assert.equal(dock.dockDir({ isPackaged: true, resourcesPath: '/App/Contents/Resources', root: '/repo' }), path.join('/App/Contents/Resources', 'dock'));
  assert.equal(dock.dockDir({ isPackaged: false, resourcesPath: '/x', root: '/repo' }), path.join('/repo', 'build', 'dock'));
});

function fakeElectron({ dark = false, hasDock = true } = {}) {
  const calls = { setIcon: [], listeners: [] };
  return {
    calls,
    app: { isPackaged: false, dock: hasDock ? { setIcon: (i) => calls.setIcon.push(i) } : undefined },
    nativeTheme: { shouldUseDarkColors: dark, on: (e, fn) => calls.listeners.push([e, fn]) },
    nativeImage: { createFromPath: (p) => ({ p, isEmpty: () => false }) },
  };
}
function fakeCtx(saved) {
  const handlers = {};
  const warns = [];
  return {
    handlers,
    warns,
    root: '/definitely/not/here',
    store: { read: () => saved },
    warn: (m) => warns.push(m),
    handle: (ch, fn) => { handlers[ch] = fn; },
  };
}

test('register: answers dock:setVariant, validates it, and is a no-op off macOS', async () => {
  const ctx = fakeCtx(null);
  const el = fakeElectron({ hasDock: false });
  dock.register(ctx, el);
  assert.equal(typeof ctx.handlers['dock:setVariant'], 'function');
  assert.equal(await ctx.handlers['dock:setVariant']({}, 'mono'), undefined);
  await assert.rejects(async () => ctx.handlers['dock:setVariant']({}, 'neon'), /\[INVALID\]/);
  assert.equal(el.calls.setIcon.length, 0);
  assert.equal(ctx.warns.length, 0);
});

test('register on macOS with missing images warns once and leaves the icon alone', { skip: process.platform !== 'darwin' }, async () => {
  const ctx = fakeCtx({ iconVariant: 'mono' });
  const el = fakeElectron();
  dock.register(ctx, el);
  await ctx.handlers['dock:setVariant']({}, 'auto');
  await ctx.handlers['dock:setVariant']({}, 'mono');
  assert.equal(el.calls.setIcon.length, 0);
  assert.equal(ctx.warns.length, 1);
});
