'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = (p) => import(pathToFileURL(path.join(__dirname, '..', p)).href);

test('chat format: fences, inline code, unclosed fence, titles, cap', async () => {
  const F = await load('renderer/tools/chat/format.js');
  const b = F.parseBlocks('Intro\n\n```js\nconst a = 1;\n\nb()\n```\nAfter `x` here');
  assert.deepStrictEqual(b.map((x) => x.type), ['p', 'code', 'p']);
  assert.strictEqual(b[1].lang, 'js');
  assert.strictEqual(b[1].text, 'const a = 1;\n\nb()');
  const open = F.parseBlocks('```\npartial');
  assert.strictEqual(open[0].type, 'code');
  assert.ok(open[0].open);
  assert.deepStrictEqual(F.parseInline('a `b` c'), [{ code: false, text: 'a ' }, { code: true, text: 'b' }, { code: false, text: ' c' }]);
  // html stays text: the parser never interprets markup
  assert.deepStrictEqual(F.parseInline('<img src=x onerror=1>'), [{ code: false, text: '<img src=x onerror=1>' }]);
  assert.strictEqual(F.titleFrom('  ' + 'x'.repeat(60)).length, 40);
  const many = Array.from({ length: 205 }, (_, i) => ({ id: i, createdAt: new Date(2026, 0, 1, 0, 0, i).toISOString() }));
  const capped = F.capConversations(many);
  assert.strictEqual(capped.length, 200);
  assert.strictEqual(capped[0].id, 204);
});

test('webhooks buildPayload maps the draft', async () => {
  const W = await load('renderer/tools/webhooks/index.js');
  const d = { content: 'hi', username: ' Bot ', embed: { title: 'T', description: '', color: '#5ce1e6', url: '', image: '', footer: '', fields: [{ name: 'a', value: 'b', inline: true }, { name: '', value: '', inline: false }] } };
  const p = W.buildPayload(d);
  assert.strictEqual(p.username, 'Bot');
  assert.strictEqual(p.embeds[0].color, 0x5ce1e6);
  assert.strictEqual(p.embeds[0].fields.length, 1);
  assert.deepStrictEqual(W.buildPayload({ content: '', username: '', embed: { title: '', description: '', color: null, url: '', image: '', footer: '', fields: [] } }), {});
});
