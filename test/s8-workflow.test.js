'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..');
const load = (p) => yaml.load(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const wf = load('.github/workflows/mac-build.yml');
const eb = load('electron-builder.yml');

test('workflow triggers: manual run, v* tags, and pushes to app-macOS only (S9)', () => {
  assert.ok('workflow_dispatch' in wf.on);
  assert.deepEqual(wf.on.push.tags, ['v*']);
  // Branch pushes build and inspect only; the release job and the version check stay tag-only.
  assert.deepEqual(wf.on.push.branches, ['app-macOS']);
  assert.match(wf.jobs.release.if, /refs\/tags\/v/);
});

test('workflow runs on macos-latest with read-only permissions; write only in the release job on tags', () => {
  assert.equal(wf.jobs.build['runs-on'], 'macos-latest');
  assert.deepEqual(wf.permissions, { contents: 'read' });
  assert.equal(wf.jobs.build.permissions, undefined);
  assert.equal(wf.jobs.release.permissions.contents, 'write');
  assert.match(wf.jobs.release.if, /refs\/tags\/v/);
  assert.equal(wf.jobs.release.needs, 'build');
});

test('workflow steps appear in the required order and every action is pinned to a major', () => {
  const steps = wf.jobs.build.steps;
  const text = steps.map((s) => (s.run || '') + ' ' + (s.uses || ''));
  const idx = (re) => {
    const i = text.findIndex((t) => re.test(t));
    assert.ok(i >= 0, 'missing step ' + re);
    return i;
  };
  const order = [/actions\/checkout/, /actions\/setup-node/, /npm ci/, /npm test/, /npm run lint/, /build-icons\.js/, /electron-builder --mac --universal --publish never/, /check-mac-build\.sh/, /release-manifest\.js/, /upload-artifact/];
  const at = order.map(idx);
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  for (const job of Object.values(wf.jobs)) {
    for (const s of job.steps) if (s.uses) assert.match(s.uses, /@v\d+$/, s.uses);
  }
  const node = steps.find((s) => /setup-node/.test(s.uses));
  assert.equal(String(node.with['node-version']), '22');
  assert.equal(node.with.cache, 'npm');
  assert.ok(steps.some((s) => /package\.json/.test(s.run || '') && /TAG|tag/.test(s.run || '')), 'tag/version check');
  const rel = wf.jobs.release.steps.map((s) => s.run || '').join('\n');
  assert.match(rel, /gh release create/);
  // A release made on GitHub first must not fail the run: upload into it instead (S9).
  assert.match(rel, /gh release view "\$TAG"/);
  assert.match(rel, /gh release upload "\$TAG" .*--clobber/);
  assert.match(rel, /auto-update assets/);
  assert.match(rel, /--prerelease --target "\$SHA"/);
  assert.match(rel, /require\('\.\/dist\/latest\.json'\)\.version/);
  assert.match(rel, /gh release edit "\$TAG" --draft=false/);
  const pkg = require('../package.json');
  assert.equal(pkg.version, '0.0.7');
  assert.equal(pkg.releaseTag, 'v0.0.6.1');
});

test('upload and release carry the DMG, the zip and latest.json', () => {
  const up = wf.jobs.build.steps.find((s) => /upload-artifact/.test(s.uses)).with.path;
  for (const f of ['-universal.dmg', '-universal-mac.zip', 'latest.json']) assert.ok(up.includes(f), f);
});

test('electron-builder: icons, dock resources, universal targets, ad-hoc identity, names', () => {
  assert.equal(eb.appId, 'com.workableprojects.launcher');
  assert.equal(eb.productName, 'Itz Workable Launcher');
  assert.equal(eb.mac.icon, 'build/icon.icns');
  assert.equal(eb.dmg.icon, 'build/icon.icns');
  assert.deepEqual(eb.extraResources, [{ from: 'build/dock', to: 'dock' }]);
  assert.equal(eb.mac.identity, '-');
  assert.equal(eb.mac.hardenedRuntime, false);
  assert.equal(eb.mac.gatekeeperAssess, false);
  assert.equal(eb.mac.minimumSystemVersion, '12.0');
  assert.deepEqual(eb.mac.target.map((t) => t.target + ':' + t.arch), ['dmg:universal', 'zip:universal']);
  const { artifactNames } = require('../scripts/release-manifest');
  const n = artifactNames(eb.productName, '9.9.9');
  assert.equal(eb.dmg.artifactName.replace('${version}', '9.9.9').replace('${ext}', 'dmg'), n.dmg);
  assert.equal(eb.mac.artifactName.replace('${version}', '9.9.9').replace('${ext}', 'zip'), n.zip);
  assert.ok(!eb.notarize);
});

test('DMG: app and Applications side by side, blocked-app note file exists', () => {
  const [app, link, note] = eb.dmg.contents;
  assert.equal(app.y, link.y);
  assert.equal(link.path, '/Applications');
  assert.equal(link.type, 'link');
  assert.ok(app.x < link.x);
  assert.ok(fs.existsSync(path.join(ROOT, note.path)));
  const lines = fs.readFileSync(path.join(ROOT, note.path), 'utf8').split('\n').filter((l) => /^\d\./.test(l));
  assert.equal(lines.length, 5);
});

test('README has the macOS app section with the Open Anyway sentence', () => {
  const r = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(r, /\n## macOS app\n/);
  assert.ok(r.includes('Open the app. If macOS blocks it, go to System Settings > Privacy & Security, scroll down, and click **Open Anyway**.'));
});

test('shipped app has Electron fuses locked down (S9)', () => {
  const f = eb.electronFuses;
  assert.equal(f.runAsNode, false);
  assert.equal(f.enableNodeOptionsEnvironmentVariable, false);
  assert.equal(f.enableNodeCliInspectArguments, false);
  assert.equal(f.onlyLoadAppFromAsar, true);
  assert.equal(f.enableEmbeddedAsarIntegrityValidation, true);
  assert.equal(f.grantFileProtocolExtraPrivileges, false);
});
