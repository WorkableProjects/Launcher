'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../main/updater/logic');

const SHA = 'a'.repeat(64);
function manifest(over = {}) {
  const version = over.version || '0.2.0';
  const name = 'Itz-Workable-Launcher-' + version + '-universal-mac.zip';
  return {
    version,
    pubDate: '2026-12-20T18:00:00Z',
    notes: '',
    minimumSystemVersion: '12.0',
    zip: { name, url: 'https://github.com/WorkableProjects/Launcher/releases/download/v' + version + '/' + name, sha256: SHA, size: 1000 },
    ...over,
  };
}

test('semver compare', () => {
  assert.equal(L.compareSemver('0.10.0', '0.9.9'), 1);
  assert.equal(L.compareSemver('0.9.9', '0.10.0'), -1);
  assert.equal(L.compareSemver('1.2.3', '1.2.3'), 0);
  assert.equal(L.compareSemver('2.0.0', '1.99.99'), 1);
  assert.equal(L.compareSemver('1.0.1', '1.0.0'), 1);
  assert.throws(() => L.compareSemver('v1.0.0', '1.0.0'), /INVALID/);
  assert.throws(() => L.compareSemver('1.0', '1.0.0'), /INVALID/);
  assert.throws(() => L.compareSemver('1.0.0-beta', '1.0.0'), /INVALID/);
  assert.throws(() => L.compareSemver('01.0.0', '1.0.0'), /INVALID/);
});

test('isNewer', () => {
  assert.equal(L.isNewer('0.2.0', '0.1.0'), true);
  assert.equal(L.isNewer('0.1.0', '0.1.0'), false);
  assert.equal(L.isNewer('0.0.9', '0.1.0'), false);
  assert.equal(L.isNewer('junk', '0.1.0'), false);
});

test('system version check', () => {
  assert.equal(L.systemSatisfies('12.0', '14.5.1'), true);
  assert.equal(L.systemSatisfies('12.0', '12.0.0'), true);
  assert.equal(L.systemSatisfies('13.0', '12.7.6'), false);
  assert.equal(L.systemSatisfies('12.10', '12.9'), false);
  assert.equal(L.systemSatisfies('12.9', '12.10'), true);
  assert.throws(() => L.systemSatisfies('x', '12.0'), /INVALID/);
});

test('manifest: good', () => {
  const m = L.validateManifest(manifest());
  assert.equal(m.version, '0.2.0');
  assert.equal(m.zip.size, 1000);
  assert.equal(m.minimumSystemVersion, '12.0');
});

test('manifest: rejects bad shapes', () => {
  const bad = (m, re, opts) => assert.throws(() => L.validateManifest(m, opts), re);
  bad(null, /INVALID/);
  bad([], /INVALID/);
  bad(manifest({ version: 'v0.2.0' }), /version/);
  bad(manifest({ version: '0.2' }), /version/);
  const z = (patch) => ({ ...manifest(), zip: { ...manifest().zip, ...patch } });
  bad(z({ url: 'https://evil.example/Itz-Workable-Launcher-0.2.0-universal-mac.zip' }), /url/);
  bad(z({ url: 'http://github.com/WorkableProjects/Launcher/releases/download/v0.2.0/Itz-Workable-Launcher-0.2.0-universal-mac.zip' }), /url/);
  bad(z({ url: 'https://github.com/Other/Launcher/releases/download/v0.2.0/Itz-Workable-Launcher-0.2.0-universal-mac.zip' }), /url/);
  bad(z({ url: 'https://github.com/WorkableProjects/Launcher/releases/download/v0.3.0/Itz-Workable-Launcher-0.2.0-universal-mac.zip' }), /url/);
  bad(z({ url: 'https://github.com/WorkableProjects/Launcher/releases/download/v0.2.0/Itz-Workable-Launcher-0.2.0-universal-mac.zip?x=1' }), /url/);
  bad(z({ url: 'https://objects.githubusercontent.com/x/Itz-Workable-Launcher-0.2.0-universal-mac.zip' }), /url/);
  bad(z({ sha256: 'abc' }), /sha256/);
  bad(z({ sha256: 'A'.repeat(64) }), /sha256/);
  bad(z({ sha256: 'g'.repeat(64) }), /sha256/);
  bad(z({ size: 600 * 1024 * 1024 + 1 }), /size/);
  bad(z({ size: 0 }), /size/);
  bad(z({ size: '1000' }), /size/);
  bad(z({ name: '../evil.zip', url: 'https://github.com/WorkableProjects/Launcher/releases/download/v0.2.0/../evil.zip' }), /name/);
  bad(z({ name: 'a b.zip' }), /name/);
  bad({ ...manifest(), zip: undefined }, /zip/);
  bad({ ...manifest(), minimumSystemVersion: 'twelve' }, /minimumSystemVersion/);
});

test('manifest: size at the limit is fine; test-mode prefix works only when given', () => {
  const z = { ...manifest(), zip: { ...manifest().zip, size: 600 * 1024 * 1024 } };
  assert.equal(L.validateManifest(z).zip.size, 600 * 1024 * 1024);
  const local = { ...manifest(), zip: { ...manifest().zip, url: 'http://127.0.0.1:9/' + manifest().zip.name } };
  assert.throws(() => L.validateManifest(local), /url/);
  assert.equal(L.validateManifest(local, { urlPrefix: 'http://127.0.0.1:9/' }).version, '0.2.0');
});

test('manifest: minimumSystemVersion is returned for the caller to compare', () => {
  const m = L.validateManifest(manifest({ minimumSystemVersion: '99.0' }));
  assert.equal(L.systemSatisfies(m.minimumSystemVersion, '14.0'), false);
});

test('installability', () => {
  const ok = () => {};
  const deny = () => {
    throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
  };
  const base = { bundlePath: '/Applications/Itz Workable Launcher.app', accessSync: ok, writeOk: 2 };
  assert.deepEqual(L.checkInstallable(base), { ok: true });
  assert.equal(L.checkInstallable({ ...base, accessSync: deny }).ok, false);
  assert.match(L.checkInstallable({ ...base, bundlePath: '/Volumes/Itz Workable Launcher/Itz Workable Launcher.app' }).reason, /volume|disk/);
  assert.equal(L.checkInstallable({ ...base, bundlePath: '/private/var/folders/ab/xyz/T/AppTranslocation/1234/d/Launcher.app' }).ok, false);
  assert.equal(L.checkInstallable({ ...base, bundlePath: '/Applications/Launcher' }).ok, false);
  assert.equal(L.checkInstallable({ ...base, bundlePath: 'relative/Launcher.app' }).ok, false);
  let asked = null;
  L.checkInstallable({ ...base, accessSync: (p) => (asked = p) });
  assert.equal(asked, '/Applications');
});

test('bundle path from execPath', () => {
  assert.equal(L.bundlePathFromExec('/Applications/Itz Workable Launcher.app/Contents/MacOS/Itz Workable Launcher'), '/Applications/Itz Workable Launcher.app');
});

test('plist id regex', () => {
  const xml = '<?xml version="1.0"?><plist><dict><key>CFBundleName</key><string>x</string>\n<key>CFBundleIdentifier</key>\n  <string>com.workableprojects.launcher</string></dict></plist>';
  assert.equal(L.readBundleIdFromPlistXml(xml), 'com.workableprojects.launcher');
  assert.equal(L.readBundleIdFromPlistXml('<plist/>'), null);
});
