#!/usr/bin/env node
// Writes dist/latest.json for the updater (shape: shared/store-schema.md "Release manifest").
//   node scripts/release-manifest.js [--dist <dir>] [--package <package.json>]
// Env: RELEASE_NOTES (optional text).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const REPO = 'WorkableProjects/Launcher';
const MIN_SYSTEM = '12.0';

function sha256(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(1 << 20);
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

// "Itz Workable Launcher" + 0.2.0 -> Itz-Workable-Launcher-0.2.0-universal(.dmg | -mac.zip)
function artifactNames(productName, version) {
  const base = productName.trim().replace(/\s+/g, '-') + '-' + version + '-universal';
  return { dmg: base + '.dmg', zip: base + '-mac.zip' };
}

// The git tag for a package.json version: v + version, except a one-letter build suffix drops its
// dash (0.0.5-b -> v0.0.5b, owner decision for the ChemistryWorks-lock rebuild of 0.0.5).
function releaseTag(version) {
  return 'v' + String(version).replace(/^(\d+\.\d+\.\d+)-([a-z])$/i, '$1$2');
}

function describe(distDir, name, version) {
  const file = path.join(distDir, name);
  if (!fs.existsSync(file)) throw new Error('missing build output: ' + file);
  return {
    name,
    url: 'https://github.com/' + REPO + '/releases/download/' + releaseTag(version) + '/' + name,
    sha256: sha256(file),
    size: fs.statSync(file).size,
  };
}

function buildManifest({ packageJson, distDir, notes = '', now = new Date() }) {
  const pkg = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
  const version = pkg.version;
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version || '')) throw new Error('package.json version is not semver: ' + version);
  const names = artifactNames(pkg.productName || pkg.name, version);
  return {
    version,
    pubDate: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    notes: notes || '',
    minimumSystemVersion: MIN_SYSTEM,
    zip: describe(distDir, names.zip, version),
    dmg: describe(distDir, names.dmg, version),
  };
}

function main(argv) {
  let distDir = path.join(ROOT, 'dist');
  let packageJson = path.join(ROOT, 'package.json');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dist') distDir = path.resolve(argv[++i]);
    else if (argv[i] === '--package') packageJson = path.resolve(argv[++i]);
    else throw new Error('unknown argument ' + argv[i]);
  }
  const m = buildManifest({ packageJson, distDir, notes: process.env.RELEASE_NOTES });
  const out = path.join(distDir, 'latest.json');
  fs.writeFileSync(out, JSON.stringify(m, null, 2) + '\n');
  console.log('Wrote ' + out);
  console.log(JSON.stringify(m, null, 2));
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error('release-manifest: ' + e.message);
    process.exit(1);
  }
}

module.exports = { buildManifest, artifactNames, releaseTag, sha256, MIN_SYSTEM, REPO };
