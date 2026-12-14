'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../shared/contract');
const { createSecrets } = require('../main/vault/secrets');
const { fakeCrypto, memStore } = require('./s3-helpers');

function make(over = {}) {
  const store = memStore();
  const s = createSecrets({ store, crypto: fakeCrypto(), secretOwner: C.secretOwner, rendererSecrets: C.RENDERER_SECRETS, ...over });
  return { s, store };
}

test('set/get/has/delete round trip, stored encrypted', async () => {
  const { s, store } = make();
  await s.set('anthropic-key', 'sk-secret-value');
  assert.equal(s.has('anthropic-key'), true);
  assert.equal(s.get('anthropic-key'), 'sk-secret-value');
  assert.doesNotMatch(JSON.stringify(store.files['secrets.json']), /sk-secret-value/);
  assert.equal(store.files['secrets.json'].v, 1);
  await s.delete('anthropic-key');
  assert.equal(s.has('anthropic-key'), false);
  assert.equal(s.get('anthropic-key'), null);
});

test('state reloads from the store file', async () => {
  const { s, store } = make();
  await s.set('webhook:abc', 'https://example.test/x');
  const again = createSecrets({ store, crypto: { ...fakeCrypto(), decryptString: () => 'x' }, secretOwner: C.secretOwner });
  assert.equal(again.has('webhook:abc'), true);
});

test('unknown names are INVALID', async () => {
  const { s } = make();
  await assert.rejects(s.set('nope', 'x'), /\[INVALID\]/);
  assert.throws(() => s.get('nope'), /\[INVALID\]/);
  assert.throws(() => s.has(''), /\[INVALID\]/);
  assert.throws(() => s.has(42), /\[INVALID\]/);
});

test('values must be strings up to 64 KB', async () => {
  const { s } = make();
  await assert.rejects(s.set('anthropic-key', 5), /\[INVALID\]/);
  await assert.rejects(s.set('anthropic-key', 'x'.repeat(64 * 1024 + 1)), /\[INVALID\]/);
  await s.set('anthropic-key', 'x'.repeat(64 * 1024));
});

test('renderer reads only RENDERER_SECRETS', async () => {
  const { s } = make();
  await s.set('github-token', 'ghp_x');
  await s.set('anthropic-key', 'sk-x');
  assert.equal(s.getForRenderer('github-token'), 'ghp_x');
  assert.throws(() => s.getForRenderer('anthropic-key'), /\[FORBIDDEN\]/);
  assert.equal(s.get('anthropic-key'), 'sk-x'); // main services can
});

test('refuses to store without secure storage, never plaintext', async () => {
  const store = memStore();
  const s = createSecrets({ store, crypto: fakeCrypto(false), secretOwner: C.secretOwner });
  await assert.rejects(s.set('anthropic-key', 'x'), /\[FAILED\] secure storage unavailable/);
  assert.equal(store.writes.length, 0);
});

test('tampered ciphertext gives FAILED', async () => {
  const { s, store } = make();
  await s.set('anthropic-key', 'x');
  const fresh = createSecrets({
    store: { read: () => ({ v: 1, items: { 'anthropic-key': 'AAAA' } }), write: store.write },
    crypto: fakeCrypto(),
    secretOwner: C.secretOwner,
  });
  assert.throws(() => fresh.get('anthropic-key'), /\[FAILED\]/);
});
