'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = (p) => import(pathToFileURL(path.join(__dirname, '..', p)).href);
const contract = require('../shared/contract.js');

test('chat models come from the contract', async () => {
  const F = await load('renderer/tools/chat/format.js');
  assert.deepStrictEqual(F.modelOptions(contract), contract.CHAT_MODELS.map((m) => [m.id, m.label]));
  assert.deepStrictEqual(F.modelOptions({}), []);
  globalThis.LAUNCHER_CONTRACT = { CHAT_MODELS: [{ id: 'a', label: 'A', fallback: true }] };
  try {
    assert.deepStrictEqual(F.modelOptions(), [['a', 'A']], 'read lazily from the global');
  } finally {
    delete globalThis.LAUNCHER_CONTRACT;
  }
});

test('capHistory caps by size, oldest first, and reports drops', async () => {
  const F = await load('renderer/tools/chat/format.js');
  const mk = (i, size) => ({ id: i, createdAt: new Date(2026, 0, 1, 0, 0, i).toISOString(), messages: [{ role: 'user', content: 'x'.repeat(size) }] });
  const small = [mk(1, 10), mk(2, 10)];
  assert.deepStrictEqual(F.capHistory(small), { list: F.capConversations(small), dropped: 0 });
  const big = [mk(1, 600), mk(2, 600), mk(3, 600)];
  const r = F.capHistory(big, 1500);
  assert.deepStrictEqual(r.list.map((c) => c.id), [3, 2]);
  assert.strictEqual(r.dropped, 1);
  const only = F.capHistory([mk(1, 5000)], 100);
  assert.strictEqual(only.list.length, 1, 'the newest chat always stays');
  const many = Array.from({ length: 205 }, (_, i) => mk(i, 1));
  assert.strictEqual(F.capHistory(many).dropped, 5);
});

test('settleSend: stop or error leaves no unanswered user turn', async () => {
  const F = await load('renderer/tools/chat/format.js');
  const msgs = [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'r' }, { role: 'user', content: 'two' }];
  const stopped = F.settleSend(msgs, '', false);
  assert.deepStrictEqual(stopped.messages.map((m) => m.content), ['one', 'r']);
  assert.strictEqual(stopped.restore, 'two');
  assert.strictEqual(stopped.retry, null);
  const failed = F.settleSend(msgs, '', true);
  assert.strictEqual(failed.retry, 'two');
  assert.strictEqual(failed.restore, 'two');
  assert.strictEqual(msgs.length, 3, 'input is not mutated');
  const partial = F.settleSend(msgs, 'half', false);
  assert.deepStrictEqual(partial.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.strictEqual(partial.restore, null);
  // after a resend the roles still alternate
  const again = [...failed.messages, { role: 'user', content: failed.retry }];
  assert.deepStrictEqual(again.map((m) => m.role), ['user', 'assistant', 'user']);
});

test('panel error text is plain, with the code kept for support', async () => {
  const { describeError } = await load('renderer/tabs/panel.js');
  assert.strictEqual(describeError({ code: -105, description: 'ERR_NAME_NOT_RESOLVED' }).detail, 'Error -105');
  assert.doesNotMatch(describeError({ code: -105 }).text, /ERR_/);
  assert.match(describeError({ code: -106 }).text, /internet/);
  assert.match(describeError({ code: -102 }).text, /refused/);
  assert.match(describeError({ code: -7 }).text, /too long/);
  assert.strictEqual(describeError({ code: -202 }).text, "The site's certificate is not valid.");
  assert.strictEqual(describeError({ code: -999 }).text, 'The page could not be reached.');
  assert.deepStrictEqual(describeError({}), { text: 'The page could not be reached.', detail: '' });
});

test('settings update line', async () => {
  const { updateLine } = await load('renderer/settings/updates-line.js');
  assert.strictEqual(updateLine({ status: 'current' }), 'You have the latest version.');
  assert.strictEqual(updateLine({ status: 'ready', version: '1.2.0' }), 'Version 1.2.0 is ready. It installs when you quit.');
  assert.strictEqual(updateLine({ status: 'downloading', version: '1.2.0' }), 'Downloading version 1.2.0.');
  assert.strictEqual(updateLine({ status: 'manual', version: '1.2.0' }), 'Version 1.2.0 is available.');
  assert.strictEqual(updateLine({ status: 'error', error: 'No network.' }), 'No network.');
  assert.strictEqual(updateLine({ status: 'idle' }), 'Updates run only in the installed app.');
  assert.strictEqual(updateLine(null), 'Updates run only in the installed app.');
});

test('dock menu template: recent apps mapped to the cache, max 5', () => {
  const { buildDockTemplate } = require('../main/tray.js');
  const repos = Array.from({ length: 8 }, (_, i) => ({ name: 'R' + i, title: 'App ' + i, url: 'https://x.example/' + i }));
  repos.push({ name: 'Bad', title: 'Bad', url: 'http://x.example' });
  const opened = [];
  const t = buildDockTemplate(['R3', 'Gone', 'R1', 'Bad', 'R3', 'R0', 'R2', 'R4', 'R5'], repos, { openApp: (r) => opened.push(r.name) });
  assert.deepStrictEqual(t.map((i) => i.label), ['App 3', 'App 1', 'App 0', 'App 2', 'App 4']);
  t[1].click();
  assert.deepStrictEqual(opened, ['R1']);
  assert.deepStrictEqual(buildDockTemplate(null, null, { openApp() {} }), []);
});

test('Home hides dot-repos such as .github (owner decision)', async () => {
  const { visibleRepos } = await import('../renderer/home/logic.js');
  const list = [{ name: '.github' }, { name: 'Zuno' }, { name: 'ChemistryWorks' }];
  assert.deepEqual(visibleRepos(list).map((r) => r.name), ['Zuno', 'ChemistryWorks']);
  assert.deepEqual(visibleRepos(list, { hideDotRepos: false }).map((r) => r.name), ['.github', 'Zuno', 'ChemistryWorks']);
});
