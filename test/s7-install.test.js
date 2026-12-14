'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync, spawn } = require('node:child_process');
const { createInstaller } = require('../main/updater/installer');

const TEMPLATE = path.join(__dirname, '..', 'main', 'updater', 'install-helper.sh');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 's7i-'));
const hasUnzip = spawnSync('unzip', ['-v']).status === 0 && spawnSync('zip', ['-v']).status === 0;
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function deadPid() {
  const r = spawnSync('true');
  assert.equal(r.status, 0);
  // A pid that just exited. Re-use within the test's lifetime is not a practical concern.
  const c = spawnSync('bash', ['-c', 'echo $$']);
  return String(c.stdout).trim();
}

function mkBundle(dir, name, marker) {
  const b = path.join(dir, name);
  fs.mkdirSync(path.join(b, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(b, 'Contents', 'marker'), marker);
  return b;
}

function runHelper(args) {
  return spawnSync('/bin/bash', [TEMPLATE, ...args], { encoding: 'utf8' });
}

test('helper: swaps the bundle, removes the old one, logs RELAUNCH', () => {
  const d = tmp();
  const cur = mkBundle(d, 'Launcher.app', 'OLD');
  const next = mkBundle(path.join(d, 'stage'), 'Launcher.app', 'NEW') ;
  const log = path.join(d, 'x.log');
  const r = runHelper([deadPid(), cur, next, '1', log]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(cur, 'Contents', 'marker'), 'utf8'), 'NEW');
  assert.deepEqual(fs.readdirSync(d).sort(), ['Launcher.app', 'stage', 'x.log']);
  const text = fs.readFileSync(log, 'utf8');
  assert.match(text, /RELAUNCH /);
  assert.ok(text.includes('RELAUNCH ' + cur));
  assert.match(text, /DONE/);
});

test('helper: relaunch 0 does not log RELAUNCH', () => {
  const d = tmp();
  const cur = mkBundle(d, 'Launcher.app', 'OLD');
  const next = mkBundle(path.join(d, 'stage'), 'Launcher.app', 'NEW');
  const log = path.join(d, 'x.log');
  assert.equal(runHelper([deadPid(), cur, next, '0', log]).status, 0);
  assert.doesNotMatch(fs.readFileSync(log, 'utf8'), /RELAUNCH/);
});

test('helper: new bundle missing leaves the old one in place', () => {
  const d = tmp();
  const cur = mkBundle(d, 'Launcher.app', 'OLD');
  const log = path.join(d, 'x.log');
  const r = runHelper([deadPid(), cur, path.join(d, 'stage', 'missing.app'), '1', log]);
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(path.join(cur, 'Contents', 'marker'), 'utf8'), 'OLD');
  assert.deepEqual(fs.readdirSync(d).sort(), ['Launcher.app', 'x.log']);
  assert.match(fs.readFileSync(log, 'utf8'), /FAIL/);
  assert.doesNotMatch(fs.readFileSync(log, 'utf8'), /RELAUNCH/);
});

test('helper: a failing final move restores the old bundle', () => {
  const d = tmp();
  const cur = mkBundle(d, 'Launcher.app', 'OLD');
  const next = mkBundle(path.join(d, 'stage'), 'Launcher.app', 'NEW');
  const log = path.join(d, 'x.log');
  // A fake `mv` that fails when the destination is the app path itself, to exercise the restore branch.
  const bin = path.join(d, 'bin');
  fs.mkdirSync(bin);
  const realMv = spawnSync('which', ['mv'], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(path.join(bin, 'mv'), `#!/bin/bash\nif [ "$1" = "--" ] && [ "$3" = "${cur}" ] && [[ "$2" == *.new-* ]]; then exit 1; fi\nexec ${realMv} "$@"\n`, { mode: 0o755 });
  const r = spawnSync('/bin/bash', [TEMPLATE, deadPid(), cur, next, '1', log], { encoding: 'utf8', env: { ...process.env, PATH: bin + ':' + process.env.PATH } });
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(path.join(cur, 'Contents', 'marker'), 'utf8'), 'OLD');
  assert.match(fs.readFileSync(log, 'utf8'), /restoring/);
});

test('helper: paths with spaces, quotes and shell characters are inert positional args', () => {
  const d = tmp();
  const evil = path.join(d, `it's "q" $(touch PWNED) ;&|\`x\` app`);
  fs.mkdirSync(evil);
  const cur = mkBundle(evil, 'Itz Workable Launcher.app', 'OLD');
  const next = mkBundle(path.join(evil, 'stage dir'), 'New $(touch PWNED2).app', 'NEW');
  const log = path.join(evil, 'log file.txt');
  const r = runHelper([deadPid(), cur, next, '1', log]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(cur, 'Contents', 'marker'), 'utf8'), 'NEW');
  assert.ok(fs.readFileSync(log, 'utf8').includes('RELAUNCH ' + cur));
  assert.equal(fs.existsSync(path.join(evil, 'PWNED')), false);
  assert.equal(fs.existsSync(path.join(process.cwd(), 'PWNED')), false);
  assert.equal(fs.existsSync(path.join(process.cwd(), 'PWNED2')), false);
});

test('helper: waits for a running pid to exit', async () => {
  const d = tmp();
  const cur = mkBundle(d, 'Launcher.app', 'OLD');
  const next = mkBundle(path.join(d, 'stage'), 'Launcher.app', 'NEW');
  const log = path.join(d, 'x.log');
  const sleeper = spawn('sleep', ['1']);
  const t0 = Date.now();
  const helper = spawn('/bin/bash', [TEMPLATE, String(sleeper.pid), cur, next, '0', log], { stdio: 'ignore' });
  await new Promise((res) => helper.on('exit', res));
  assert.ok(Date.now() - t0 >= 800);
  assert.equal(fs.readFileSync(path.join(cur, 'Contents', 'marker'), 'utf8'), 'NEW');
});

test('helper: a bad pid argument is refused before anything moves', () => {
  const d = tmp();
  const cur = mkBundle(d, 'Launcher.app', 'OLD');
  const next = mkBundle(path.join(d, 'stage'), 'Launcher.app', 'NEW');
  const r = runHelper(['1; touch PWNED', cur, next, '1', path.join(d, 'x.log')]);
  assert.notEqual(r.status, 0);
  assert.equal(fs.readFileSync(path.join(cur, 'Contents', 'marker'), 'utf8'), 'OLD');
});

// ---- installer (Node side) ----
function installerRig({ zipBuilder, bundleId = 'com.workableprojects.launcher', appName = 'Itz Workable Launcher.app', extraTop }) {
  const d = tmp();
  const updatesDir = path.join(d, 'updates');
  fs.mkdirSync(updatesDir);
  const src = path.join(d, 'src');
  const app = mkBundle(src, appName, 'NEW');
  fs.writeFileSync(
    path.join(app, 'Contents', 'Info.plist'),
    `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${bundleId}</string></dict></plist>`,
  );
  if (extraTop) mkBundle(src, extraTop, 'X');
  const zip = path.join(updatesDir, '0.2.0.zip');
  const z = spawnSync('zip', ['-qr', zip, '.'], { cwd: src });
  assert.equal(z.status, 0);
  const spawned = [];
  const installer = createInstaller({
    fs, updatesDir, bundlePath: path.join(d, 'apps', 'Itz Workable Launcher.app'), pid: 4242,
    exec: (file, args) => new Promise((res, rej) => {
      const r = spawnSync(file, args, { encoding: 'utf8' });
      r.status === 0 ? res(r.stdout) : rej(new Error(r.stderr || 'exit ' + r.status));
    }),
    spawnDetached: (file, args) => spawned.push({ file, args }),
    platform: 'test', templatePath: TEMPLATE, log: () => {},
  });
  return { d, updatesDir, zip, installer, spawned };
}

test('installer: verifies, extracts, writes a 0700 script and spawns it with positional args', { skip: !hasUnzip && 'zip/unzip not installed' }, async () => {
  const r = installerRig({});
  const out = await r.installer.install({ zipPath: r.zip, version: '0.2.0', sha256: sha(r.zip), relaunch: true });
  assert.equal(r.spawned.length, 1);
  const { file, args } = r.spawned[0];
  assert.equal(file, '/bin/bash');
  assert.equal(args[0], path.join(r.updatesDir, 'install-0.2.0.sh'));
  assert.deepEqual(args.slice(1), ['4242', path.join(r.d, 'apps', 'Itz Workable Launcher.app'), path.join(r.updatesDir, 'staging-0.2.0', 'Itz Workable Launcher.app'), '1', path.join(r.updatesDir, 'install-0.2.0.log')]);
  assert.equal(fs.statSync(args[0]).mode & 0o777, 0o700);
  assert.equal(fs.readFileSync(args[0], 'utf8'), fs.readFileSync(TEMPLATE, 'utf8'));
  assert.ok(fs.existsSync(path.join(out.newBundle, 'Contents', 'Info.plist')));
});

test('installer: end to end with the real helper script', { skip: !hasUnzip && 'zip/unzip not installed' }, async () => {
  const r = installerRig({});
  const cur = mkBundle(path.join(r.d, 'apps'), 'Itz Workable Launcher.app', 'OLD');
  const res = await r.installer.install({ zipPath: r.zip, version: '0.2.0', sha256: sha(r.zip), relaunch: true });
  const a = res.args;
  a[1] = deadPid();
  const run = spawnSync('/bin/bash', a, { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(fs.readFileSync(path.join(cur, 'Contents', 'marker'), 'utf8'), 'NEW');
  assert.match(fs.readFileSync(res.logFile, 'utf8'), /RELAUNCH/);
});

test('installer: refuses a changed zip, wrong bundle id, two apps, no app', { skip: !hasUnzip && 'zip/unzip not installed' }, async () => {
  const a = installerRig({});
  await assert.rejects(a.installer.install({ zipPath: a.zip, version: '0.2.0', sha256: 'f'.repeat(64), relaunch: false }), /changed after/);
  assert.equal(a.spawned.length, 0);
  assert.equal(fs.existsSync(path.join(a.updatesDir, 'staging-0.2.0')), false);

  const b = installerRig({ bundleId: 'com.evil.app' });
  await assert.rejects(b.installer.install({ zipPath: b.zip, version: '0.2.0', sha256: sha(b.zip), relaunch: false }), /different identifier/);
  assert.equal(b.spawned.length, 0);

  const c = installerRig({ extraTop: 'Other.app' });
  await assert.rejects(c.installer.install({ zipPath: c.zip, version: '0.2.0', sha256: sha(c.zip), relaunch: false }), /exactly one app/);

  const d = installerRig({ appName: 'NotAnApp' });
  await assert.rejects(d.installer.install({ zipPath: d.zip, version: '0.2.0', sha256: sha(d.zip), relaunch: false }), /exactly one app/);
});

test('installer: refuses a zip outside the updates folder and a bad version', async () => {
  const d = tmp();
  const updatesDir = path.join(d, 'updates');
  fs.mkdirSync(updatesDir);
  const inst = createInstaller({ fs, updatesDir, bundlePath: '/x/L.app', pid: 1, exec: async () => '', spawnDetached() {}, platform: 'test', templatePath: TEMPLATE, log: () => {} });
  await assert.rejects(inst.install({ zipPath: path.join(d, '0.2.0.zip'), version: '0.2.0', sha256: 'a', relaunch: false }), /updates folder/);
  await assert.rejects(inst.install({ zipPath: path.join(updatesDir, 'x.zip'), version: '0.2.0/../x', sha256: 'a', relaunch: false }), /bad version/);
});
