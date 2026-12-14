'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Anthropic = require('@anthropic-ai/sdk').default;
const L = require('../main/tools/chat/logic');

const msgs = [{ role: 'user', content: 'hi' }];

test('model allow-list and default', () => {
  assert.strictEqual(L.validateRequest({ messages: msgs }).model, 'claude-opus-5-5');
  for (const id of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']) {
    assert.strictEqual(L.validateRequest({ messages: msgs, model: id }).model, id);
  }
  assert.throws(() => L.validateRequest({ messages: msgs, model: 'claude-opus-5-5-20260101' }), /\[INVALID\]/);
  assert.throws(() => L.validateRequest({ messages: msgs, model: 'gpt-4' }), /\[INVALID\]/);
});

test('message validation', () => {
  const bad = [
    [],
    [{ role: 'assistant', content: 'x' }],
    [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }],
    [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }],
    [{ role: 'user', content: '' }],
    [{ role: 'user', content: 5 }],
    [{ role: 'system', content: 'x' }],
  ];
  for (const m of bad) assert.throws(() => L.validateRequest({ messages: m }), /\[INVALID\]/);
  const ok = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }];
  assert.strictEqual(L.validateRequest({ messages: ok }).messages.length, 3);
});

test('size cap and system prompt', () => {
  const big = 'x'.repeat(L.MAX_BYTES + 1);
  assert.throws(() => L.validateRequest({ messages: [{ role: 'user', content: big }] }), /too long/);
  const edge = 'x'.repeat(L.MAX_BYTES);
  assert.ok(L.validateRequest({ messages: [{ role: 'user', content: edge }] }));
  assert.strictEqual(L.validateRequest({ messages: msgs, system: 'Be brief.' }).system, 'Be brief.');
  assert.throws(() => L.validateRequest({ messages: msgs, system: 5 }), /\[INVALID\]/);
});

test('params: no forbidden fields, effort medium, 64000 tokens', () => {
  for (const m of L.MODELS) {
    const { params } = L.buildParams({ model: m.id, messages: msgs });
    assert.strictEqual(params.max_tokens, 64000);
    assert.deepStrictEqual(params.output_config, { effort: 'medium' });
    for (const k of ['thinking', 'temperature', 'top_p', 'top_k']) assert.ok(!(k in params), k);
    assert.ok(!('system' in params));
  }
  assert.strictEqual(L.buildParams({ model: 'claude-opus-5-5', messages: msgs, system: 's' }).params.system, 's');
});

test('fallbacks only on the right models', () => {
  for (const id of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']) {
    const { params, beta } = L.buildParams({ model: id, messages: msgs });
    assert.ok(beta);
    assert.deepStrictEqual(params.betas, ['server-side-fallback-2026-07-01']);
    assert.strictEqual(params.fallbacks, 'default');
  }
  const { params, beta } = L.buildParams({ model: 'claude-haiku-5-5', messages: msgs });
  assert.ok(!beta);
  assert.ok(!('betas' in params) && !('fallbacks' in params));
});

test('error mapping with the real SDK classes', () => {
  const h = new Headers();
  const mk = (C, status) => new C(status, { error: { message: 'x' } }, 'x', h);
  assert.strictEqual(L.mapError(mk(Anthropic.AuthenticationError, 401), Anthropic), 'The API key was rejected.');
  assert.strictEqual(L.mapError(mk(Anthropic.RateLimitError, 429), Anthropic), 'Rate limited. Try again in a moment.');
  assert.strictEqual(L.mapError(new Anthropic.APIConnectionError({ message: 'x' }), Anthropic), 'Could not reach Anthropic. Check your connection.');
  assert.strictEqual(L.mapError(new Anthropic.APIConnectionTimeoutError(), Anthropic), 'Could not reach Anthropic. Check your connection.');
  assert.strictEqual(L.mapError(mk(Anthropic.InternalServerError, 500), Anthropic), 'Claude returned an error (500).');
  assert.strictEqual(L.mapError(mk(Anthropic.BadRequestError, 400), Anthropic), 'Claude returned an error (400).');
  assert.strictEqual(L.mapError(new Error('boom'), Anthropic), 'Claude returned an error (unknown).');
  assert.strictEqual(L.mapError(new Anthropic.APIUserAbortError(), Anthropic), null);
});

test('coalescer emits at most once per interval and flushes the rest', () => {
  const emitted = [];
  let fire = null;
  let sets = 0;
  const timers = { set: (fn) => { sets++; fire = fn; return sets; }, clear: () => { fire = null; } };
  const co = L.createCoalescer((t) => emitted.push(t), 30, timers);
  co.push('a'); co.push('b'); co.push('c');
  assert.strictEqual(sets, 1);
  assert.deepStrictEqual(emitted, []);
  fire();
  assert.deepStrictEqual(emitted, ['abc']);
  co.push('d');
  assert.strictEqual(sets, 2);
  co.flush();
  assert.deepStrictEqual(emitted, ['abc', 'd']);
  co.flush();
  assert.strictEqual(emitted.length, 2);
});

function fakeStream({ texts = [], final, error }) {
  const handlers = [];
  return {
    on(ev, fn) { if (ev === 'text') handlers.push(fn); },
    async finalMessage() {
      if (error) throw error;
      for (const t of texts) handlers.forEach((h) => h(t));
      return final;
    },
  };
}
function collect() {
  const ev = [];
  return { ev, out: { chunk: (text) => ev.push(['chunk', text]), done: (d) => ev.push(['done', d]), error: (m) => ev.push(['error', m]) } };
}
const instantTimers = { set: (fn) => { fn(); return 1; }, clear() {} };

test('runStream: text then done, picks beta stream for fallback models', async () => {
  let used = null;
  const mkClient = (stream) => ({
    messages: { stream: (p) => { used = 'plain'; return stream; } },
    beta: { messages: { stream: (p) => { used = 'beta'; return stream; } } },
  });
  const final = { stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 5, cache_read_input_tokens: 9 } };
  const c = collect();
  await L.runStream({ client: mkClient(fakeStream({ texts: ['he', 'llo'], final })), E: Anthropic, req: { model: 'claude-opus-5-5', messages: msgs }, out: c.out, timers: instantTimers });
  assert.strictEqual(used, 'beta');
  assert.deepStrictEqual(c.ev.at(-1), ['done', { stopReason: 'end_turn', usage: { input_tokens: 3, output_tokens: 5 } }]);
  assert.deepStrictEqual(c.ev.filter((e) => e[0] === 'chunk').map((e) => e[1]).join(''), 'hello');
  const c2 = collect();
  await L.runStream({ client: mkClient(fakeStream({ final })), E: Anthropic, req: { model: 'claude-haiku-5-5', messages: msgs }, out: c2.out, timers: instantTimers });
  assert.strictEqual(used, 'plain');
});

test('runStream: refusal emits an error after the text', async () => {
  const final = { stop_reason: 'refusal', usage: {} };
  const client = { beta: { messages: { stream: () => fakeStream({ texts: ['par'], final }) } } };
  const c = collect();
  await L.runStream({ client, E: Anthropic, req: { model: 'claude-fable-5-2', messages: msgs }, out: c.out, timers: instantTimers });
  assert.deepStrictEqual(c.ev, [['chunk', 'par'], ['error', 'Claude declined this request.']]);
});

test('runStream: SDK errors map to plain text, abort ends quietly', async () => {
  const err = new Anthropic.AuthenticationError(401, { error: {} }, 'x', new Headers());
  const client = { beta: { messages: { stream: () => fakeStream({ error: err }) } } };
  const c = collect();
  await L.runStream({ client, E: Anthropic, req: { model: 'claude-opus-5-5', messages: msgs }, out: c.out, timers: instantTimers });
  assert.deepStrictEqual(c.ev, [['error', 'The API key was rejected.']]);

  const ctl = new AbortController();
  ctl.abort();
  const c2 = collect();
  await L.runStream({ client: { beta: { messages: { stream: () => fakeStream({ error: new Anthropic.APIUserAbortError() }) } } }, E: Anthropic, req: { model: 'claude-opus-5-5', messages: msgs }, signal: ctl.signal, out: c2.out, timers: instantTimers });
  assert.strictEqual(c2.ev[0][0], 'done');
  assert.strictEqual(c2.ev[0][1].stopReason, 'aborted');
});
