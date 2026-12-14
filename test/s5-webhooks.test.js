'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const L = require('../main/tools/webhooks/logic');

const TOKEN = 'abcDEF123_-xyzSECRETtoken';
const URL_OK = 'https://discord.com/api/webhooks/123456789012345678/' + TOKEN;

test('url validation: accepted', () => {
  for (const h of ['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com']) {
    const u = 'https://' + h + '/api/webhooks/1/' + TOKEN;
    assert.strictEqual(L.validateWebhookUrl(u), u);
  }
});

test('url validation: rejected', () => {
  const bad = [
    'http://discord.com/api/webhooks/1/abc',
    'https://discord.com.evil.com/api/webhooks/1/abc',
    'https://evildiscord.com/api/webhooks/1/abc',
    'https://discord.com@evil.com/api/webhooks/1/abc',
    'https://evil.com/discord.com/api/webhooks/1/abc',
    'https://discord.com/api/webhooks/1/abc?wait=true',
    'https://discord.com/api/webhooks/1/abc#x',
    'https://discord.com/api/webhooks/1/abc/',
    'https://discord.com/api/webhooks/abc/def',
    'https://discord.com/api/webhooks/1/',
    'https://discord.com/api/webhooks/1/ab$c',
    'https://discord.com:8443/api/webhooks/1/abc',
    'https://discord.com/api/v10/webhooks/1/abc',
    'https://sub.discord.com/api/webhooks/1/abc',
    'https://DISCORD.com/api/webhooks/1/abc',
    '', null, 5,
  ];
  for (const u of bad) assert.throws(() => L.validateWebhookUrl(u), /\[INVALID\]/, String(u));
});

test('url is never in the validation error', () => {
  try {
    L.validateWebhookUrl('https://evil.com/api/webhooks/1/' + TOKEN);
  } catch (e) {
    assert.ok(!e.message.includes(TOKEN));
  }
});

test('name validation', () => {
  assert.strictEqual(L.validateName('  Team  '), 'Team');
  assert.throws(() => L.validateName(''), /\[INVALID\]/);
  assert.throws(() => L.validateName('   '), /\[INVALID\]/);
  assert.strictEqual(L.validateName('x'.repeat(40)).length, 40);
  assert.throws(() => L.validateName('x'.repeat(41)), /\[INVALID\]/);
  assert.throws(() => L.validateName(5), /\[INVALID\]/);
});

const inv = (p) => assert.throws(() => L.buildBody(p), /\[INVALID\]/);

test('content and username limits at the boundary', () => {
  assert.ok(L.buildBody({ content: 'x'.repeat(2000) }));
  inv({ content: 'x'.repeat(2001) });
  assert.ok(L.buildBody({ content: 'a', username: 'u'.repeat(80) }));
  inv({ content: 'a', username: 'u'.repeat(81) });
  inv({});
  inv({ content: '   ' });
  inv(null);
});

test('https-only links', () => {
  assert.ok(L.buildBody({ content: 'a', avatar_url: 'https://x.test/a.png' }));
  inv({ content: 'a', avatar_url: 'http://x.test/a.png' });
  inv({ content: 'a', avatar_url: 'javascript:alert(1)' });
  inv({ embeds: [{ title: 't', url: 'http://x.test' }] });
  inv({ embeds: [{ title: 't', image: { url: 'ftp://x.test/a.png' } }] });
  inv({ embeds: [{ title: 't', thumbnail: { url: 'data:image/png;base64,AA' } }] });
  assert.ok(L.buildBody({ embeds: [{ title: 't', url: 'https://x.test', image: { url: 'https://x.test/i.png' } }] }));
});

test('embed limits at the boundary', () => {
  assert.ok(L.buildBody({ embeds: [{ title: 't'.repeat(256) }] }));
  inv({ embeds: [{ title: 't'.repeat(257) }] });
  assert.ok(L.buildBody({ embeds: [{ description: 'd'.repeat(4096) }] }));
  inv({ embeds: [{ description: 'd'.repeat(4097) }] });
  assert.ok(L.buildBody({ embeds: [{ footer: { text: 'f'.repeat(2048) } }] }));
  inv({ embeds: [{ footer: { text: 'f'.repeat(2049) } }] });
  assert.ok(L.buildBody({ embeds: [{ author: { name: 'a'.repeat(256) } }] }));
  inv({ embeds: [{ author: { name: 'a'.repeat(257) } }] });
  const f = (n) => Array.from({ length: n }, () => ({ name: 'n', value: 'v' }));
  assert.ok(L.buildBody({ embeds: [{ fields: f(25) }] }));
  inv({ embeds: [{ fields: f(26) }] });
  assert.ok(L.buildBody({ embeds: [{ fields: [{ name: 'n'.repeat(256), value: 'v'.repeat(1024) }] }] }));
  inv({ embeds: [{ fields: [{ name: 'n'.repeat(257), value: 'v' }] }] });
  inv({ embeds: [{ fields: [{ name: 'n', value: 'v'.repeat(1025) }] }] });
  inv({ embeds: [{ fields: [{ name: 'n', value: '' }] }] });
  const e = (n) => Array.from({ length: n }, () => ({ title: 't' }));
  assert.ok(L.buildBody({ embeds: e(10) }));
  inv({ embeds: e(11) });
  inv({ embeds: [{}] });
});

test('embed colour range and inline flag', () => {
  assert.strictEqual(L.buildBody({ embeds: [{ title: 't', color: 0 }] }).embeds[0].color, 0);
  assert.strictEqual(L.buildBody({ embeds: [{ title: 't', color: 0xffffff }] }).embeds[0].color, 0xffffff);
  inv({ embeds: [{ title: 't', color: 0x1000000 }] });
  inv({ embeds: [{ title: 't', color: -1 }] });
  inv({ embeds: [{ title: 't', color: 1.5 }] });
  inv({ embeds: [{ title: 't', color: '#fff' }] });
  const b = L.buildBody({ embeds: [{ fields: [{ name: 'a', value: 'b', inline: 'yes' }, { name: 'c', value: 'd', inline: true }] }] });
  assert.deepStrictEqual(b.embeds[0].fields.map((x) => x.inline), [false, true]);
});

test('total embed characters cap is 6000 across embeds', () => {
  const d = (n) => ({ description: 'd'.repeat(n) });
  assert.ok(L.buildBody({ embeds: [d(3000), d(3000)] }));
  inv({ embeds: [d(3000), d(3001)] });
  assert.ok(L.buildBody({ embeds: [{ title: 't'.repeat(256), description: 'd'.repeat(4096), footer: { text: 'f'.repeat(1648) } }] }));
  inv({ embeds: [{ title: 't'.repeat(256), description: 'd'.repeat(4096), footer: { text: 'f'.repeat(1649) } }] });
});

test('allowed_mentions defaults', () => {
  assert.deepStrictEqual(L.buildBody({ content: '@everyone' }).allowed_mentions, { parse: [] });
  assert.deepStrictEqual(L.buildBody({ content: 'a', allowMentions: true }).allowed_mentions, { parse: ['users', 'roles'] });
  assert.deepStrictEqual(L.buildBody({ content: 'a', allowMentions: true, mentionEveryone: true }).allowed_mentions, { parse: ['users', 'roles', 'everyone'] });
  assert.deepStrictEqual(L.buildBody({ content: 'a', mentionEveryone: true }).allowed_mentions, { parse: ['everyone'] });
  assert.deepStrictEqual(L.buildBody({ content: 'a', allowMentions: 'true', mentionEveryone: 1 }).allowed_mentions, { parse: [] });
});

test('unknown payload keys are dropped', () => {
  const b = L.buildBody({ content: 'a', tts: true, flags: 4, components: [{}] });
  assert.deepStrictEqual(Object.keys(b).sort(), ['allowed_mentions', 'content']);
});

test('preview and history cap', () => {
  assert.strictEqual(L.previewOf({ content: 'x'.repeat(100) }).length, 80);
  assert.strictEqual(L.previewOf({ embeds: [{ description: 'd' }, { title: 'Second' }] }), 'Second');
  assert.strictEqual(L.previewOf({ embeds: [{ description: 'd' }] }), '');
  let sends = [];
  for (let i = 0; i < 250; i++) sends = L.addHistory(sends, { id: String(i) });
  assert.strictEqual(sends.length, 200);
  assert.strictEqual(sends[0].id, '249');
  assert.strictEqual(sends[199].id, '50');
  assert.deepStrictEqual(L.addHistory(undefined, { id: 'a' }), [{ id: 'a' }]);
});

const fakeRes = (status, json) => ({ status, json: async () => json });

test('send: success, query and headers', async () => {
  let seen;
  const doFetch = async (u, o) => { seen = { u, o }; return fakeRes(200, {}); };
  const r = await L.sendBody({ url: URL_OK, body: { content: 'hi' }, doFetch });
  assert.deepStrictEqual(r, { ok: true, status: 200 });
  assert.strictEqual(seen.u, URL_OK + '?wait=true');
  assert.strictEqual(seen.o.method, 'POST');
  assert.strictEqual(seen.o.headers['Content-Type'], 'application/json');
  assert.strictEqual(seen.o.body, '{"content":"hi"}');
});

test('send: 429 reads retry_after', async () => {
  const r = await L.sendBody({ url: URL_OK, body: {}, doFetch: async () => fakeRes(429, { retry_after: 2.3 }) });
  assert.deepStrictEqual(r, { ok: false, status: 429, error: 'Rate limited. Try again in 3 s.' });
  const r2 = await L.sendBody({ url: URL_OK, body: {}, doFetch: async () => ({ status: 429, json: async () => { throw new Error('x'); } }) });
  assert.strictEqual(r2.error, 'Rate limited. Try again in 1 s.');
});

test('send: errors never contain the URL or token', async () => {
  const cases = [
    async () => fakeRes(400, {}),
    async () => fakeRes(404, {}),
    async () => fakeRes(500, {}),
    async () => { throw new Error('connect failed to ' + URL_OK); },
  ];
  for (const doFetch of cases) {
    const r = await L.sendBody({ url: URL_OK, body: {}, doFetch });
    assert.strictEqual(r.ok, false);
    assert.ok(!r.error.includes(TOKEN) && !r.error.includes('discord.com'), r.error);
  }
});

test('send: timeout aborts', async () => {
  const doFetch = (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  const r = await L.sendBody({ url: URL_OK, body: {}, doFetch, timeoutMs: 20 });
  assert.deepStrictEqual(r, { ok: false, status: 0, error: 'Discord did not answer in time.' });
});

test('send: against a local HTTP server through the injected fetch', async () => {
  let got;
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => { got = { url: req.url, body: JSON.parse(b), type: req.headers['content-type'] }; res.writeHead(204).end(); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const doFetch = (u, o) => fetch(u.replace(URL_OK, 'http://127.0.0.1:' + port + '/api/webhooks/1/x'), o);
  const body = L.buildBody({ content: 'hello', embeds: [{ title: 'T', color: 0x5ce1e6 }] });
  const r = await L.sendBody({ url: URL_OK, body, doFetch });
  srv.close();
  assert.deepStrictEqual(r, { ok: true, status: 204 });
  assert.strictEqual(got.url, '/api/webhooks/1/x?wait=true');
  assert.strictEqual(got.type, 'application/json');
  assert.deepStrictEqual(got.body.allowed_mentions, { parse: [] });
});

test('register: save, send, history, delete keep secrets in main', async () => {
  const { register } = require('../main/tools/webhooks');
  const handlers = {};
  const files = {};
  const secrets = new Map();
  const ctx = {
    handle: (c, fn) => { handlers[c] = fn; },
    store: { read: (f) => files[f] || null, write: async (f, d) => { files[f] = JSON.parse(JSON.stringify(d)); } },
    services: { get: () => ({ get: async (n) => secrets.get(n) ?? null, set: async (n, v) => secrets.set(n, v), delete: async (n) => secrets.delete(n), has: async (n) => secrets.has(n) }) },
  };
  const calls = [];
  register(ctx, { fetch: async (u, o) => { calls.push(u); return fakeRes(204, {}); } });
  const call = (c, a) => handlers[c]({}, a);
  await assert.rejects(call('webhooks:save', { name: 'A' }), /\[INVALID\]/);
  await assert.rejects(call('webhooks:save', { name: 'A', url: 'https://evil.com/api/webhooks/1/a' }), /\[INVALID\]/);
  const id = await call('webhooks:save', { name: 'Team', url: URL_OK });
  assert.strictEqual(secrets.get('webhook:' + id), URL_OK);
  assert.ok(!JSON.stringify(files).includes(TOKEN));
  assert.deepStrictEqual(Object.keys((await call('webhooks:list'))[0]).sort(), ['createdAt', 'id', 'name']);
  await call('webhooks:save', { id, name: 'Renamed' });
  assert.strictEqual((await call('webhooks:list'))[0].name, 'Renamed');
  assert.strictEqual(secrets.get('webhook:' + id), URL_OK);
  await assert.rejects(call('webhooks:send', { id, payload: {} }), /\[INVALID\]/);
  const r = await call('webhooks:send', { id, payload: { content: 'hello' } });
  assert.deepStrictEqual(r, { ok: true, status: 204 });
  assert.strictEqual(calls[0], URL_OK + '?wait=true');
  const hist = await call('webhooks:history');
  assert.strictEqual(hist.length, 1);
  assert.strictEqual(hist[0].preview, 'hello');
  assert.ok(!JSON.stringify(hist).includes(TOKEN));
  await call('webhooks:delete', id);
  assert.strictEqual(secrets.has('webhook:' + id), false);
  assert.strictEqual((await call('webhooks:list')).length, 0);
  assert.strictEqual((await call('webhooks:history')).length, 1);
  await assert.rejects(call('webhooks:send', { id, payload: { content: 'x' } }), /\[INVALID\]/);
});
