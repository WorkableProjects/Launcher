'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { downloadVerified, hashFile } = require('../main/updater/download');
const { createEngine } = require('../main/updater/engine');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 's7-'));

async function* chunksOf(buf, n = 7) {
  for (let i = 0; i < buf.length; i += n) yield buf.subarray(i, i + n);
}

test('download: streaming hash and size verified, part renamed', async () => {
  const dir = tmp();
  const data = crypto.randomBytes(1000);
  const progress = [];
  const r = await downloadVerified({
    chunks: chunksOf(data), part: path.join(dir, 'a.part'), final: path.join(dir, 'a.zip'),
    expectedSize: 1000, expectedSha256: sha(data), onProgress: (f) => progress.push(f), fs,
  });
  assert.equal(r.sha256, sha(data));
  assert.deepEqual(fs.readdirSync(dir), ['a.zip']);
  assert.equal(progress.at(-1), 1);
  assert.equal(await hashFile(path.join(dir, 'a.zip'), fs), sha(data));
});

test('download: wrong hash, short and long streams are rejected and cleaned up', async () => {
  const dir = tmp();
  const data = crypto.randomBytes(500);
  const run = (buf, size, hash) =>
    downloadVerified({ chunks: chunksOf(buf), part: path.join(dir, 'b.part'), final: path.join(dir, 'b.zip'), expectedSize: size, expectedSha256: hash, fs });
  await assert.rejects(run(data, 500, 'f'.repeat(64)), /damaged/);
  await assert.rejects(run(data.subarray(0, 100), 500, sha(data)), /damaged/);
  await assert.rejects(run(data, 400, sha(data)), /damaged/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('download: a failing stream leaves nothing behind', async () => {
  const dir = tmp();
  async function* boom() {
    yield Buffer.from('abc');
    throw new Error('network');
  }
  await assert.rejects(downloadVerified({ chunks: boom(), part: path.join(dir, 'c.part'), final: path.join(dir, 'c.zip'), expectedSize: 10, expectedSha256: 'x', fs }), /network/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

// ---- engine ----
function rig(over = {}) {
  const dir = tmp();
  const updatesDir = path.join(dir, 'updates');
  const events = [];
  const badges = [];
  const saved = { value: over.persisted || null };
  const data = over.data || crypto.randomBytes(300);
  const version = over.version || '0.2.0';
  const manifestRaw = {
    version, pubDate: 'x', notes: '', minimumSystemVersion: '12.0',
    zip: { name: 'L-' + version + '.zip', url: 'https://github.com/WorkableProjects/Launcher/releases/download/v' + version + '/L-' + version + '.zip', sha256: over.sha || sha(data), size: data.length },
  };
  let clock = 1000;
  const calls = { manifest: 0, stream: 0, install: [] };
  const deps = {
    enabled: over.enabled !== false, currentVersion: over.current || '0.1.0', systemVersion: over.system || '14.0', feedUrl: 'feed', releasesUrl: 'https://github.com/WorkableProjects/Launcher/releases/latest',
    disabledMessage: 'Updates run only in the installed macOS app.', fs, updatesDir,
    fetchManifest: async () => { calls.manifest++; if (over.manifestError) throw new Error(over.manifestError); return over.manifest || manifestRaw; },
    openStream: async () => { calls.stream++; return chunksOf(data, 50); },
    loadState: async () => saved.value, saveState: async (s) => { saved.value = s; },
    installable: () => over.installable || { ok: true },
    installer: { install: async (a) => { calls.install.push(a); if (over.installError) throw new Error(over.installError); } },
    emit: (s) => events.push(s), setBadge: (b) => badges.push(b), quit: () => { calls.quit = true; },
    now: () => (clock += 300), log: () => {},
  };
  return { engine: createEngine(deps), events, badges, saved, calls, updatesDir, data, version, dir };
}

test('engine: idle -> checking -> downloading -> ready, badge, state saved', async () => {
  const r = rig();
  const s = await r.engine.check({ user: true });
  assert.equal(s.status, 'ready');
  assert.equal(s.version, '0.2.0');
  const seq = r.events.map((e) => e.status);
  assert.equal(seq[0], 'checking');
  assert.ok(seq.includes('downloading'));
  assert.equal(seq.at(-1), 'ready');
  assert.ok(r.events.some((e) => e.status === 'downloading' && e.progress > 0 && e.progress < 1));
  assert.deepEqual(r.badges, ['1']);
  const zip = path.join(r.updatesDir, '0.2.0.zip');
  assert.deepEqual(r.saved.value.downloaded, { version: '0.2.0', path: zip, sha256: sha(r.data) });
  assert.equal(r.saved.value.v, 1);
  assert.ok(r.saved.value.lastCheckAt);
  assert.equal(fs.existsSync(zip), true);
});

test('engine: not newer -> current; same version too', async () => {
  for (const current of ['0.2.0', '0.3.0']) {
    const r = rig({ current });
    assert.equal((await r.engine.check({})).status, 'current');
    assert.equal(r.calls.stream, 0);
  }
});

test('engine: 0.10.0 beats 0.9.9', async () => {
  const r = rig({ current: '0.9.9', version: '0.10.0' });
  assert.equal((await r.engine.check({})).status, 'ready');
});

test('engine: bad manifest -> error, no download', async () => {
  const r = rig({ manifest: { version: 'v1.0.0' } });
  const s = await r.engine.check({ user: true });
  assert.equal(s.status, 'error');
  assert.equal(s.userInitiated, true);
  assert.equal(r.calls.stream, 0);
  const r2 = rig({ manifestError: 'offline' });
  assert.equal((await r2.engine.check({})).status, 'error');
});

test('engine: higher minimumSystemVersion -> current with a note', async () => {
  const r = rig({ system: '11.7' });
  const s = await r.engine.check({});
  assert.equal(s.status, 'current');
  assert.match(s.error, /macOS 12\.0/);
  assert.equal(r.calls.stream, 0);
});

test('engine: damaged download -> error, file removed, retry works next time', async () => {
  const r = rig({ sha: 'e'.repeat(64) });
  const s = await r.engine.check({});
  assert.equal(s.status, 'error');
  assert.match(s.error, /damaged/);
  assert.equal(r.saved.value.downloaded, null);
  assert.deepEqual(fs.readdirSync(r.updatesDir), []);
  assert.deepEqual(r.badges, []);
  await r.engine.check({});
  assert.equal(r.calls.stream, 2);
});

test('engine: not installable -> manual, no download', async () => {
  const r = rig({ installable: { ok: false, reason: 'running from a disk image or volume' } });
  const s = await r.engine.check({});
  assert.equal(s.status, 'manual');
  assert.equal(s.releaseUrl, 'https://github.com/WorkableProjects/Launcher/releases/latest');
  assert.equal(s.version, '0.2.0');
  assert.equal(r.calls.stream, 0);
});

test('engine: disabled returns idle with the message and never fetches', async () => {
  const r = rig({ enabled: false });
  assert.equal(r.engine.getState().status, 'idle');
  const s = await r.engine.check({ user: true });
  assert.equal(s.status, 'idle');
  assert.equal(s.error, 'Updates run only in the installed macOS app.');
  assert.equal(r.calls.manifest, 0);
  await assert.rejects(r.engine.install({ relaunch: true }), /FAILED/);
});

test('engine: never two checks at once', async () => {
  const r = rig();
  const [a, b] = await Promise.all([r.engine.check({}), r.engine.check({})]);
  assert.equal(r.calls.manifest, 1);
  assert.equal(r.calls.stream, 1);
  assert.ok(a && b);
});

test('engine: an already verified zip goes straight to ready; a changed one is fetched again', async () => {
  const data = crypto.randomBytes(300);
  const first = rig({ data });
  await first.engine.check({});
  const persisted = first.saved.value;
  // second run, same data folder state
  const second = rig({ data, persisted });
  fs.mkdirSync(second.updatesDir, { recursive: true });
  const zip = path.join(second.updatesDir, '0.2.0.zip');
  persisted.downloaded.path = zip;
  fs.writeFileSync(zip, data);
  const s = await second.engine.check({});
  assert.equal(s.status, 'ready');
  assert.equal(second.calls.stream, 0);
  // tampered file: hash no longer matches, so it downloads again
  const third = rig({ data, persisted });
  fs.mkdirSync(third.updatesDir, { recursive: true });
  const zip3 = path.join(third.updatesDir, '0.2.0.zip');
  persisted.downloaded.path = zip3;
  fs.writeFileSync(zip3, Buffer.concat([data, Buffer.from('x')]));
  assert.equal((await third.engine.check({})).status, 'ready');
  assert.equal(third.calls.stream, 1);
});

test('engine: a recorded path outside the updates folder is not trusted', async () => {
  const data = crypto.randomBytes(300);
  const elsewhere = path.join(tmp(), '0.2.0.zip');
  fs.writeFileSync(elsewhere, data);
  const r = rig({ data, persisted: { v: 1, downloaded: { version: '0.2.0', path: elsewhere, sha256: sha(data) } } });
  await r.engine.check({});
  assert.equal(r.calls.stream, 1);
});

test('engine: restore() makes a verified earlier download ready without a network call', async () => {
  const data = crypto.randomBytes(300);
  const r = rig({ data });
  fs.mkdirSync(r.updatesDir, { recursive: true });
  const zip = path.join(r.updatesDir, '0.2.0.zip');
  fs.writeFileSync(zip, data);
  r.saved.value = { v: 1, downloaded: { version: '0.2.0', path: zip, sha256: sha(data) } };
  await r.engine.restore();
  assert.equal(r.engine.getState().status, 'ready');
  assert.equal(r.calls.manifest, 0);
});

test('engine: only the latest zip is kept', async () => {
  const r = rig();
  fs.mkdirSync(r.updatesDir, { recursive: true });
  fs.writeFileSync(path.join(r.updatesDir, '0.1.5.zip'), 'old');
  fs.writeFileSync(path.join(r.updatesDir, '0.1.6.zip.part'), 'old');
  fs.mkdirSync(path.join(r.updatesDir, 'staging-0.1.5'));
  await r.engine.check({});
  assert.deepEqual(fs.readdirSync(r.updatesDir), ['0.2.0.zip']);
});

test('engine: install passes the verified file, relaunch quits; on-quit does not', async () => {
  const r = rig();
  await r.engine.check({});
  await r.engine.install({ relaunch: true });
  assert.equal(r.calls.install.length, 1);
  assert.equal(r.calls.install[0].version, '0.2.0');
  assert.equal(r.calls.install[0].sha256, sha(r.data));
  assert.equal(r.calls.install[0].relaunch, true);
  assert.equal(r.calls.quit, true);
  await assert.rejects(r.engine.install({ relaunch: true }), /FAILED/); // not twice
  const q = rig();
  await q.engine.check({});
  await q.engine.install({ relaunch: false });
  assert.equal(q.calls.quit, undefined);
  assert.equal(q.calls.install[0].relaunch, false);
});

test('engine: install without a ready update is refused; a failed install reports and drops the file', async () => {
  const none = rig();
  await assert.rejects(none.engine.install({ relaunch: true }), /FAILED/);
  const r = rig({ installError: '[FAILED] The update app has a different identifier.' });
  await r.engine.check({});
  await assert.rejects(r.engine.install({ relaunch: true }), /different identifier/);
  assert.equal(r.engine.getState().status, 'error');
  assert.equal(r.calls.quit, undefined);
  assert.equal(r.saved.value.downloaded, null);
  assert.deepEqual(fs.readdirSync(r.updatesDir), []);
});
