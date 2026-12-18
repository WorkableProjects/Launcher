'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { buildManifest, artifactNames, MIN_SYSTEM } = require('../scripts/release-manifest');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'release-manifest.js');

function fixture(version = '0.2.0') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's8-manifest-'));
  const dist = path.join(dir, 'dist');
  fs.mkdirSync(dist);
  const pkg = path.join(dir, 'package.json');
  fs.writeFileSync(pkg, JSON.stringify({ name: 'itz-workable-launcher', productName: 'Itz Workable Launcher', version }));
  const n = artifactNames('Itz Workable Launcher', version);
  fs.writeFileSync(path.join(dist, n.dmg), 'dmg-bytes-' + 'x'.repeat(5000));
  fs.writeFileSync(path.join(dist, n.zip), 'zip-bytes');
  return { dir, dist, pkg, n };
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

test('artifact names match the documented example', () => {
  assert.deepEqual(artifactNames('Itz Workable Launcher', '0.2.0'), {
    dmg: 'Itz-Workable-Launcher-0.2.0-universal.dmg',
    zip: 'Itz-Workable-Launcher-0.2.0-universal-mac.zip',
  });
});

test('manifest has exactly the documented shape, hashes and sizes', () => {
  const f = fixture();
  const m = buildManifest({ packageJson: f.pkg, distDir: f.dist, notes: 'Fixes.', now: new Date('2026-12-20T18:00:00.123Z') });
  assert.deepEqual(Object.keys(m), ['version', 'pubDate', 'notes', 'minimumSystemVersion', 'zip', 'dmg']);
  assert.equal(m.version, '0.2.0');
  assert.equal(m.pubDate, '2026-12-20T18:00:00Z');
  assert.equal(m.notes, 'Fixes.');
  assert.equal(m.minimumSystemVersion, '12.0');
  for (const k of ['zip', 'dmg']) assert.deepEqual(Object.keys(m[k]), ['name', 'url', 'sha256', 'size']);
  assert.equal(m.zip.name, 'Itz-Workable-Launcher-0.2.0-universal-mac.zip');
  assert.equal(m.zip.url, 'https://github.com/WorkableProjects/Launcher/releases/download/v0.2.0/Itz-Workable-Launcher-0.2.0-universal-mac.zip');
  assert.equal(m.zip.sha256, sha('zip-bytes'));
  assert.equal(m.zip.size, 9);
  assert.equal(m.dmg.sha256, sha('dmg-bytes-' + 'x'.repeat(5000)));
  assert.equal(m.dmg.size, 5010);
  assert.match(m.dmg.sha256, /^[0-9a-f]{64}$/);
});

test('CLI writes dist/latest.json and reads RELEASE_NOTES', () => {
  const f = fixture('1.4.2');
  execFileSync('node', [SCRIPT, '--dist', f.dist, '--package', f.pkg], { env: { ...process.env, RELEASE_NOTES: 'Hello' }, stdio: 'pipe' });
  const m = JSON.parse(fs.readFileSync(path.join(f.dist, 'latest.json'), 'utf8'));
  assert.equal(m.version, '1.4.2');
  assert.equal(m.notes, 'Hello');
  assert.ok(m.dmg.url.includes('/v1.4.2/'));
  execFileSync('node', [SCRIPT, '--dist', f.dist, '--package', f.pkg], { env: { ...process.env, RELEASE_NOTES: '' }, stdio: 'pipe' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.dist, 'latest.json'), 'utf8')).notes, '');
});

test('missing build output or a bad version is an error', () => {
  const f = fixture();
  fs.rmSync(path.join(f.dist, f.n.zip));
  assert.throws(() => buildManifest({ packageJson: f.pkg, distDir: f.dist }), /missing build output/);
  const g = fixture('v1');
  assert.throws(() => buildManifest({ packageJson: g.pkg, distDir: g.dist }), /semver/);
});

test('minimumSystemVersion agrees with electron-builder.yml', () => {
  const yml = require('js-yaml').load(fs.readFileSync(path.join(__dirname, '..', 'electron-builder.yml'), 'utf8'));
  assert.equal(yml.mac.minimumSystemVersion, MIN_SYSTEM);
});

test('a lettered rebuild maps to its tag: 0.0.5-b -> v0.0.5b', () => {
  const { releaseTag } = require('../scripts/release-manifest');
  assert.equal(releaseTag('0.0.5'), 'v0.0.5');
  assert.equal(releaseTag('0.0.5-b'), 'v0.0.5b');
  assert.equal(releaseTag('1.0.0-beta.1'), 'v1.0.0-beta.1');
  const f = fixture('0.0.5-b');
  const m = buildManifest({ packageJson: f.pkg, distDir: f.dist });
  assert.equal(m.version, '0.0.5-b');
  assert.equal(m.zip.url, 'https://github.com/WorkableProjects/Launcher/releases/download/v0.0.5b/Itz-Workable-Launcher-0.0.5-b-universal-mac.zip');
});
