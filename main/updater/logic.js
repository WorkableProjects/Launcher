// Pure rules for the updater (S7): semver, manifest validation, installability. No Electron, no I/O except
// the injected accessSync.
'use strict';

const path = require('node:path');

const REPO = 'WorkableProjects/Launcher';
const FEED_URL = 'https://github.com/' + REPO + '/releases/latest/download/latest.json';
const RELEASES_URL = 'https://github.com/' + REPO + '/releases/latest';
const DOWNLOAD_PREFIX = 'https://github.com/' + REPO + '/releases/download/';
const MAX_ZIP_BYTES = 600 * 1024 * 1024;
const BUNDLE_ID = 'com.workableprojects.launcher';

function invalid(msg) {
  return new Error('[INVALID] ' + msg);
}

/* ---------- Versions ---------- */

// Strict x.y.z, no "v", no pre-release, no leading zeros. Returns [x, y, z] or null.
function parseSemver(v) {
  if (typeof v !== 'string') return null;
  const m = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareParts(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

// -1, 0 or 1. Throws [INVALID] for anything that is not x.y.z.
function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) throw invalid('not a version: ' + (pa ? b : a));
  return compareParts(pa, pb);
}

function isNewer(candidate, current) {
  const pa = parseSemver(candidate);
  const pb = parseSemver(current);
  if (!pa || !pb) return false;
  return compareParts(pa, pb) > 0;
}

// "12.0" or "14.5.1" style OS versions: 1 to 3 numeric parts.
function parseSystemVersion(v) {
  if (typeof v !== 'string' || !/^\d{1,4}(\.\d{1,4}){0,2}$/.test(v)) return null;
  return v.split('.').map(Number);
}

function systemSatisfies(minimum, running) {
  const min = parseSystemVersion(minimum);
  const run = parseSystemVersion(running);
  if (!min) throw invalid('bad minimumSystemVersion');
  if (!run) return false;
  return compareParts(run, min) >= 0;
}

/* ---------- Manifest ---------- */

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.zip$/;
const SHA_RE = /^[0-9a-f]{64}$/;

// Returns { version, notes, minimumSystemVersion, zip: { name, url, sha256, size } } or throws [INVALID].
// opts.urlPrefix (tests and test mode only) replaces https://github.com/<repo>/releases/download/v<version>/.
function validateManifest(m, opts = {}) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw invalid('manifest is not an object');
  if (!parseSemver(m.version)) throw invalid('manifest version must be x.y.z');
  const zip = m.zip;
  if (!zip || typeof zip !== 'object' || Array.isArray(zip)) throw invalid('manifest has no zip');
  if (typeof zip.name !== 'string' || !NAME_RE.test(zip.name)) throw invalid('bad zip name');
  const prefix = opts.urlPrefix || DOWNLOAD_PREFIX + 'v' + m.version + '/';
  if (typeof zip.url !== 'string' || zip.url !== prefix + zip.name) throw invalid('zip url is not on the release download path');
  if (typeof zip.sha256 !== 'string' || !SHA_RE.test(zip.sha256)) throw invalid('bad sha256');
  if (!Number.isSafeInteger(zip.size) || zip.size <= 0 || zip.size > MAX_ZIP_BYTES) throw invalid('bad zip size');
  let minimumSystemVersion = '0';
  if (m.minimumSystemVersion !== undefined) {
    if (!parseSystemVersion(m.minimumSystemVersion)) throw invalid('bad minimumSystemVersion');
    minimumSystemVersion = m.minimumSystemVersion;
  }
  const notes = typeof m.notes === 'string' ? m.notes.slice(0, 5000) : '';
  return {
    version: m.version,
    notes,
    minimumSystemVersion,
    zip: { name: zip.name, url: zip.url, sha256: zip.sha256, size: zip.size },
  };
}

/* ---------- Where the app may be replaced ---------- */

// bundlePath: the running .app. Returns { ok: true } or { ok: false, reason }.
function checkInstallable({ bundlePath, accessSync, writeOk }) {
  if (typeof bundlePath !== 'string' || !path.posix.isAbsolute(bundlePath) || !bundlePath.endsWith('.app')) {
    return { ok: false, reason: 'not an app bundle' };
  }
  const p = path.posix.normalize(bundlePath);
  if (p === '/Volumes' || p.startsWith('/Volumes/')) return { ok: false, reason: 'running from a disk image or volume' };
  if (p.includes('/AppTranslocation/')) return { ok: false, reason: 'running from a translocated location' };
  try {
    accessSync(path.posix.dirname(p), writeOk);
  } catch {
    return { ok: false, reason: 'the app folder is not writable' };
  }
  return { ok: true };
}

// The bundle that runs this process: <name>.app/Contents/MacOS/<binary> -> <name>.app
function bundlePathFromExec(execPath) {
  return path.resolve(execPath, '../../..');
}

function readBundleIdFromPlistXml(text) {
  const m = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]*)<\/string>/.exec(String(text));
  return m ? m[1].trim() : null;
}

module.exports = {
  FEED_URL,
  RELEASES_URL,
  DOWNLOAD_PREFIX,
  MAX_ZIP_BYTES,
  BUNDLE_ID,
  parseSemver,
  compareSemver,
  isNewer,
  systemSatisfies,
  validateManifest,
  checkInstallable,
  bundlePathFromExec,
  readBundleIdFromPlistXml,
};
