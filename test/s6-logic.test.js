'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const R = (...p) => import(pathToFileURL(path.join(__dirname, '..', 'renderer', ...p)).href);
const M = (...p) => require(path.join(__dirname, '..', 'main', ...p));

/* ---------- palette ---------- */
test('palette: prefix > word start > substring > subsequence', async () => {
  const { score, rank } = await R('palette', 'match.js');
  const pre = score('ch', 'Chemistry Works');
  const word = score('works', 'Chemistry Works');
  const sub = score('emis', 'Chemistry Works');
  const seq = score('cwk', 'Chemistry Works');
  assert.ok(pre > word && word > sub && sub > seq && seq > 0, [pre, word, sub, seq].join(' '));
  assert.equal(score('xyz', 'Chemistry Works'), -1);
  assert.equal(score('', 'anything'), 0);
  assert.ok(score('CHEM', 'chemistry') > 0, 'case-insensitive');

  const items = [
    { id: 'a', label: 'Zuno', group: 'Apps' },
    { id: 'b', label: 'Notes', group: 'Tools' },
    { id: 'c', label: 'Home', group: 'Go to' },
    { id: 'd', label: 'Toggle sidebar', group: 'Actions' },
    { id: 'e', label: 'App Status', group: 'Tools', words: ['uptime'] },
  ];
  assert.deepEqual(rank(items, '').map((i) => i.id), ['a', 'b', 'e', 'c', 'd'], 'groups in order');
  assert.deepEqual(rank(items, 'up').map((i) => i.id), ['e'], 'extra words match');
  assert.deepEqual(rank(items, 'zzzz'), []);
  const many = Array.from({ length: 20 }, (_, i) => ({ id: 'x' + i, label: 'App ' + i, group: 'Apps' }));
  assert.equal(rank(many, '').length, 8);
  assert.equal(rank(many, 'app').length, 20);
});

/* ---------- sidebar recent apps ---------- */
test('recent apps: move to front, dedupe, cap 10, no-op keeps the array', async () => {
  const { touchRecent, removeRecent, togglePinned, activeRepo, normalizeUiState, recentRows, currentKey } = await R('sidebar', 'logic.js');
  const list = ['a', 'b', 'c'];
  assert.deepEqual(touchRecent(list, 'c'), ['c', 'a', 'b']);
  assert.equal(touchRecent(list, 'a'), list);
  assert.deepEqual(removeRecent(list, 'b'), ['a', 'c']);
  assert.deepEqual(togglePinned(['a'], 'b'), ['b', 'a']);
  assert.deepEqual(togglePinned(['b', 'a'], 'b'), ['a']);
  const twelve = Array.from({ length: 10 }, (_, i) => 'r' + i);
  const out = touchRecent(twelve, 'new');
  assert.equal(out.length, 10);
  assert.equal(out[0], 'new');
  assert.ok(!out.includes('r9'));
  assert.deepEqual(touchRecent([], 'x'), ['x']);

  const snap = { activeId: 't2', tabs: [{ id: 't1', repo: 'A' }, { id: 't2', repo: 'B' }] };
  assert.equal(activeRepo(snap), 'B');
  assert.equal(activeRepo({ ...snap, activeId: 'home' }), null);
  assert.equal(activeRepo(null), null);

  assert.deepEqual(normalizeUiState(null), {
    v: 1,
    sidebarOpen: true,
    sidebarRail: false,
    lastTool: null,
    recentApps: [],
    pinnedApps: [],
    collapsedGroups: {},
  });
  assert.equal(normalizeUiState({ sidebarOpen: false, sidebarRail: true }).sidebarRail, true);

  const rows = recentRows(['B', 'gone', 'A'], [{ name: 'A', title: 'Alpha', url: 'u' }, { name: 'B', title: 'Beta', url: 'v' }]);
  assert.deepEqual(rows.map((r) => r.repo), ['B', 'A']);
  assert.equal(currentKey({ view: 'tool', tool: 'notes' }, null), 'tool:notes');
  assert.equal(currentKey({ view: 'data' }, null), 'data');
  assert.equal(currentKey({ view: 'home' }, 'Zuno'), 'app:Zuno');
});

/* ---------- status ---------- */
const repos = [{ url: 'https://a.example/' }, { url: 'https://b.example/' }];

test('status: URL allow-list', () => {
  const { checkUrls } = M('tools', 'status.js');
  assert.deepEqual(checkUrls(['https://a.example/'], repos), ['https://a.example/']);
  assert.throws(() => checkUrls(['https://evil.example/'], repos), /\[FORBIDDEN\]/);
  assert.throws(() => checkUrls(['http://a.example/'], [{ url: 'http://a.example/' }]), /\[FORBIDDEN\]/);
  assert.throws(() => checkUrls(['file:///etc/passwd'], repos), /\[FORBIDDEN\]/);
  assert.throws(() => checkUrls(['nonsense'], repos), /\[FORBIDDEN\]/);
  assert.throws(() => checkUrls('https://a.example/', repos), /\[INVALID\]/);
  assert.throws(() => checkUrls([1], repos), /\[INVALID\]/);
  assert.throws(() => checkUrls(Array(51).fill('https://a.example/'), repos), /\[INVALID\]/);
  assert.throws(() => checkUrls(['https://a.example/'], null), /\[FORBIDDEN\]/);
});

test('status: result mapping with an injected fetch', async () => {
  const { pingAll } = M('tools', 'status.js');
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push({ url, opts });
    if (url.startsWith('https://a')) return { status: 200, body: { cancel: async () => calls.push('cancelled') } };
    return { status: 503, body: null };
  };
  let t = 1000;
  const res = await pingAll(['https://a.example/', 'https://b.example/'], repos, { fetchFn, now: () => (t += 25) });
  assert.equal(res[0].ok, true);
  assert.equal(res[0].status, 200);
  assert.ok(Number.isInteger(res[0].ms) && res[0].ms > 0);
  let t2 = 0;
  const [one] = await pingAll(['https://a.example/'], repos, { fetchFn, now: () => (t2 += 25) });
  assert.equal(one.ms, 25);
  assert.equal(res[1].ok, false);
  assert.equal(res[1].status, 503);
  assert.match(res[0].checkedAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(calls[0].opts.method, 'GET');
  // Redirects are not followed (S9): a 3xx already counts as up, and following could leave the allowed host.
  assert.equal(calls[0].opts.redirect, 'manual');
  assert.equal(calls[0].opts.cache, 'no-store');
  assert.ok(calls.includes('cancelled'), 'body cancelled');
});

test('status: 3xx counts as up, network error and timeout give status 0', async () => {
  const { pingOne } = M('tools', 'status.js');
  const a = await pingOne('https://a.example/', { fetchFn: async () => ({ status: 301 }) });
  assert.equal(a.ok, true);
  const b = await pingOne('https://a.example/', { fetchFn: async () => { throw new Error('net'); } });
  assert.deepEqual([b.ok, b.status], [false, 0]);
  const c = await pingOne('https://a.example/', {
    timeoutMs: 20,
    fetchFn: (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted')))),
  });
  assert.deepEqual([c.ok, c.status], [false, 0]);
});

test('status: concurrency limiter never exceeds the limit and keeps order', async () => {
  const { mapLimit } = M('tools', 'status.js');
  let active = 0;
  let peak = 0;
  const out = await mapLimit(Array.from({ length: 20 }, (_, i) => i), 6, async (i) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return i * 2;
  });
  assert.equal(peak, 6);
  assert.deepEqual(out, Array.from({ length: 20 }, (_, i) => i * 2));
  assert.deepEqual(await mapLimit([], 6, async (x) => x), []);
});

test('status renderer logic: staleness, merge, rows', async () => {
  const L = await R('tools', 'status', 'logic.js');
  const now = Date.parse('2026-12-14T12:00:00Z');
  assert.equal(L.isStale([], now), true);
  assert.equal(L.isStale([{ url: 'u', checkedAt: '2026-12-14T11:57:00Z' }], now), false);
  assert.equal(L.isStale([{ url: 'u', checkedAt: '2026-12-14T11:50:00Z' }], now), true);
  const merged = L.mergeResults([{ url: 'a', ok: true }, { url: 'b', ok: true }], [{ url: 'b', ok: false }]);
  assert.deepEqual(merged.map((r) => [r.url, r.ok]), [['a', true], ['b', false]]);
  assert.equal(L.chunk(Array(120).fill(1)).length, 3);
  assert.equal(L.relTime('2026-12-11T12:00:00Z', now), '3 days ago');
  const rs = L.rows(
    [{ name: 'A', title: 'Alpha', url: 'https://a.example/', pushedAt: '2026-12-11T12:00:00Z' }, { name: 'B', url: 'https://b.example/' }, { name: 'C', url: 'https://c.example/' }],
    [{ url: 'https://a.example/', ok: true, status: 200, ms: 120, checkedAt: '2026-12-14T11:59:00Z' }, { url: 'https://b.example/', ok: false, status: 0, ms: 8000, checkedAt: '2026-12-14T11:59:00Z' }],
    now,
  );
  assert.deepEqual(rs.map((r) => [r.state, r.detail]), [['up', '120 ms'], ['down', 'No response'], ['unknown', 'Not checked yet']]);
  assert.equal(rs[0].updated, 'Updated 3 days ago');
  assert.equal(rs[0].host, 'a.example');
  assert.deepEqual(rs.map((r) => r.ms), [120, null, null]);
  assert.deepEqual([299, 300, 999, 1000, null].map(L.latencyTone), ['success', 'warning', 'warning', 'danger', null]);
});

/* ---------- notes ---------- */
test('notes: size limit and file shape', async () => {
  const L = await R('tools', 'notes', 'logic.js');
  assert.equal(L.isFull('x'.repeat(1024 * 1024)), false);
  assert.equal(L.isFull('x'.repeat(1024 * 1024 + 1)), true);
  assert.equal(L.isFull('é'.repeat(600 * 1024)), true, 'counts bytes, not characters');
  assert.equal(L.countLabel('abc'), '3 characters');
  assert.equal(L.countLabel('a'), '1 character');
  const f = L.noteFile('hi', new Date('2026-01-01T00:00:00Z'));
  assert.deepEqual(f, { v: 1, text: 'hi', updatedAt: '2026-01-01T00:00:00.000Z' });
  assert.equal(L.readNote(f), 'hi');
  assert.equal(L.readNote(null), '');
});

/* ---------- JSON ---------- */
test('json: format, minify, validate and error position', async () => {
  const J = await R('tools', 'utils', 'json.js');
  assert.equal(J.formatJson('{"a":[1,2],"b":{}}').output, '{\n  "a": [\n    1,\n    2\n  ],\n  "b": {}\n}');
  assert.equal(J.minifyJson('{ "a": [1, 2] }').output, '{"a":[1,2]}');
  assert.equal(J.validateJson('[1]').ok, true);
  const bad = J.formatJson('{\n  "a": 1,\n  "b": }\n');
  assert.equal(bad.ok, false);
  assert.deepEqual([bad.line, bad.col], [3, 8]);
  assert.match(bad.message, /line 3, column 8/);
  assert.deepEqual([J.validateJson('{"a":1,}').line, J.validateJson('{"a":1,}').col], [1, 8]);
  assert.equal(J.validateJson('[1, 2').col, 6);
  assert.match(J.validateJson('[1, 2').message, /end of input/);
  assert.equal(J.validateJson("{'a':1}").col, 2);
  assert.equal(J.validateJson('{"a":1} x').col, 9);
  assert.equal(J.validateJson('   ').ok, false);
  assert.deepEqual(J.lineCol('ab\ncd', 4), { line: 2, col: 2 });
  for (const ok of ['1', '-0.5e+3', 'null', '"a\\u00e9"', '[[],{}]', ' {"k": [true, false, null]} ']) {
    assert.equal(J.findJsonError(ok), null, ok);
    JSON.parse(ok);
  }
  for (const no of ['01', '1.', '"a', '[1,]', '{"a" 1}', 'tru', '"\\x"', '[', '']) {
    assert.ok(J.findJsonError(no), 'should fail: ' + no);
  }
});

/* ---------- Base64 ---------- */
test('base64: unicode and URL-safe round trips', async () => {
  const B = await R('tools', 'utils', 'base64.js');
  for (const s of ['', 'hello', 'héllo wörld', '日本語', 'emoji 😀 ok', '??>>~~', 'a'.repeat(100000)]) {
    for (const urlSafe of [false, true]) {
      const enc = B.encodeBase64(s, urlSafe);
      if (urlSafe) assert.match(enc, /^[A-Za-z0-9_-]*$/);
      assert.deepEqual(B.decodeBase64(enc), { ok: true, output: s });
    }
  }
  assert.equal(B.encodeBase64('hello'), 'aGVsbG8=');
  assert.equal(B.encodeBase64('??>>', true), 'Pz8-Pg');
  assert.equal(B.decodeBase64('aGVs\nbG8=').output, 'hello');
  assert.equal(B.decodeBase64('aGVsbG8').output, 'hello', 'missing padding is fine');
  assert.equal(B.decodeBase64('***').ok, false);
  assert.equal(B.decodeBase64('A').ok, false);
  assert.equal(B.decodeBase64('/w==').ok, false, 'not UTF-8');
});

/* ---------- Hash ---------- */
test('hash: known digests', async () => {
  const H = await R('tools', 'utils', 'hash.js');
  assert.equal(await H.hashHex('SHA-1', 'abc'), 'a9993e364706816aba3e25717850c26c9cd0d89d');
  assert.equal(await H.hashHex('SHA-256', 'abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal((await H.hashHex('SHA-384', 'abc')).length, 96);
  assert.equal((await H.hashHex('SHA-512', '')).slice(0, 16), 'cf83e1357eefb8bd');
  await assert.rejects(() => H.hashHex('MD5', 'abc'), /INVALID/);
});

/* ---------- Colour ---------- */
test('colour: parsing and conversion round trips', async () => {
  const C = await R('tools', 'utils', 'colour.js');
  assert.deepEqual(C.parseColour('#5ce1e6'), { r: 92, g: 225, b: 230 });
  assert.deepEqual(C.parseColour('FF009D'), { r: 255, g: 0, b: 157 });
  assert.deepEqual(C.parseColour('#fa0'), { r: 255, g: 170, b: 0 });
  assert.deepEqual(C.parseColour('rgb(1, 2, 3)'), { r: 1, g: 2, b: 3 });
  assert.deepEqual(C.parseColour('rgb(1 2 3)'), { r: 1, g: 2, b: 3 });
  assert.equal(C.parseColour('rgb(1, 2, 300)'), null);
  assert.deepEqual(C.parseColour('hsl(0, 100%, 50%)'), { r: 255, g: 0, b: 0 });
  assert.deepEqual(C.parseColour('hsl(120deg 100% 25%)'), { r: 0, g: 128, b: 0 });
  assert.equal(C.parseColour('hsl(0, 101%, 50%)'), null);
  for (const bad of ['', 'red', '#12', '#12345', 'rgb(1,2)', null, undefined]) assert.equal(C.parseColour(bad), null, String(bad));
  assert.equal(C.toHex({ r: 92, g: 225, b: 230 }), '#5ce1e6');
  assert.equal(C.toRgbString({ r: 1, g: 2, b: 3 }), 'rgb(1, 2, 3)');
  assert.equal(C.toHslString({ r: 255, g: 0, b: 0 }), 'hsl(0, 100%, 50%)');
  assert.deepEqual(C.rgbToHsl({ r: 0, g: 0, b: 0 }), { h: 0, s: 0, l: 0 });
  assert.deepEqual(C.rgbToHsl({ r: 255, g: 255, b: 255 }), { h: 0, s: 0, l: 100 });
  // hex -> hsl -> rgb stays within rounding of one step per channel
  for (const hex of ['#5ce1e6', '#ff009d', '#123456', '#abcdef', '#808080', '#fedcba']) {
    const rgb = C.parseColour(hex);
    const back = C.parseColour(C.toHslString(rgb));
    for (const k of ['r', 'g', 'b']) assert.ok(Math.abs(rgb[k] - back[k]) <= 3, hex + ' ' + k);
    assert.equal(C.toHex(C.parseColour(C.toHex(rgb))), hex);
    assert.deepEqual(C.parseColour(C.toRgbString(rgb)), rgb);
  }
});

/* ---------- Clipboard history ---------- */
function fakeClip(initial = '') {
  const c = { text: initial, writes: [], readText: () => c.text, writeText: (t) => { c.text = t; c.writes.push(t); } };
  return c;
}

test('clipboard history: off by default, records only while on', () => {
  const { createHistory } = M('tools', 'clipboard.js');
  const clip = fakeClip('before');
  const events = [];
  const h = createHistory({ clipboard: clip, emit: (s) => events.push(s), setTimer: () => 1, clearTimer: () => {} });
  assert.equal(h.state().enabled, false);
  clip.text = 'ignored';
  h.poll();
  assert.equal(h.state().items.length, 0);
  h.setEnabled(true);
  h.poll();
  assert.equal(h.state().items.length, 0, 'what was already on the clipboard is not kept');
  clip.text = 'one';
  h.poll();
  assert.deepEqual(h.state().items.map((i) => i.text), ['one']);
  assert.ok(events.length >= 2);
  h.stop();
});

test('clipboard history: dedupe, cap 20, length cap, empty skipped', () => {
  const { createHistory, MAX_ITEMS, MAX_CHARS } = M('tools', 'clipboard.js');
  const clip = fakeClip();
  const h = createHistory({ clipboard: clip, setTimer: () => 1, clearTimer: () => {} });
  h.setEnabled(true);
  const copy = (t) => { clip.text = t; h.poll(); };
  copy('a');
  copy('a');
  assert.equal(h.state().items.length, 1, 'duplicate of last item skipped');
  copy('b');
  copy('a');
  assert.deepEqual(h.state().items.map((i) => i.text), ['a', 'b', 'a'], 'only the last item is deduped');
  copy('   ');
  copy('');
  assert.equal(h.state().items.length, 3, 'blank skipped');
  copy('x'.repeat(MAX_CHARS + 1));
  assert.equal(h.state().items.length, 3, 'too long skipped');
  copy('y'.repeat(MAX_CHARS));
  assert.equal(h.state().items.length, 4, 'exactly the cap is kept');
  for (let i = 0; i < 30; i++) copy('item ' + i);
  assert.equal(h.state().items.length, MAX_ITEMS);
  assert.equal(h.state().items[0].text, 'item 29');
  const ids = h.state().items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
});

test('clipboard history: off clears, copy puts an item back without re-adding, clear empties', () => {
  const { createHistory } = M('tools', 'clipboard.js');
  const clip = fakeClip();
  const timers = [];
  const h = createHistory({ clipboard: clip, setTimer: (fn) => (timers.push(fn), timers.length), clearTimer: (t) => timers.splice(t - 1, 1, null) });
  h.setEnabled(true);
  assert.equal(timers.length, 1, 'polls while on');
  clip.text = 'first';
  h.poll();
  clip.text = 'second';
  h.poll();
  const first = h.state().items.find((i) => i.text === 'first');
  h.copy(first.id);
  assert.equal(clip.text, 'first');
  h.poll();
  assert.deepEqual(h.state().items.map((i) => i.text), ['second', 'first'], 'copy-back is not recorded again');
  assert.throws(() => h.copy(9999), /INVALID/);
  h.clear();
  assert.equal(h.state().items.length, 0);
  clip.text = 'third';
  h.poll();
  h.setEnabled(false);
  assert.deepEqual(h.state(), { enabled: false, items: [] }, 'turning off clears');
  assert.equal(timers[0], null, 'timer stopped');
  clip.text = 'fourth';
  h.poll();
  assert.equal(h.state().items.length, 0, 'not recording while off');
});

/* ---------- Quick Launch ---------- */
test('hotkey decision and tray menu template', () => {
  const { decide } = M('hotkey.js');
  const base = { exists: true, visible: true, focused: true, minimized: false };
  assert.equal(decide({ ...base, platform: 'darwin' }), 'hide');
  assert.equal(decide({ ...base, platform: 'linux' }), 'minimize');
  assert.equal(decide({ ...base, focused: false, platform: 'darwin' }), 'show');
  assert.equal(decide({ ...base, visible: false, platform: 'darwin' }), 'show');
  assert.equal(decide({ ...base, minimized: true, platform: 'darwin' }), 'show');
  assert.equal(decide({ exists: false, platform: 'darwin' }), 'show');

  const { buildTemplate, MAX_APPS } = M('tray.js');
  const noop = () => {};
  const many = Array.from({ length: 30 }, (_, i) => ({ name: 'R' + i, title: 'App ' + i, url: 'https://x.example/' + i }));
  const t = buildTemplate(many, { openLauncher: noop, openApp: noop, quit: noop });
  assert.equal(t[0].label, 'Open Launcher');
  assert.equal(t.filter((i) => i.label && i.label.startsWith('App ')).length, MAX_APPS);
  assert.equal(t[t.length - 1].label, 'Quit');
  const empty = buildTemplate(null, { openLauncher: noop, openApp: noop, quit: noop });
  assert.deepEqual(empty.map((i) => i.label || i.type), ['Open Launcher', 'separator', 'Quit']);
  const opened = [];
  buildTemplate([many[2]], { openLauncher: noop, openApp: (r) => opened.push(r.name), quit: noop })[2].click();
  assert.deepEqual(opened, ['R2']);
});
