// Update state machine (S7). All I/O comes in through `deps`, so tests drive it with fakes.
// Statuses: idle, checking, downloading, ready, error, manual, current (see UpdateState in shared/store-schema.md).
'use strict';

const path = require('node:path');
const logic = require('./logic');
const { downloadVerified, hashFile } = require('./download');

const PROGRESS_INTERVAL_MS = 250;
const GENERIC_CHECK_ERROR = 'The update check did not work. It will try again later.';

// deps: { enabled, currentVersion, systemVersion, feedUrl, urlPrefix? (test mode only), releasesUrl, fs, updatesDir,
//   fetchManifest(feedUrl), openStream(url), loadState(), saveState(obj), installable() -> {ok, reason},
//   installer: { install(args) }, emit(state), setBadge(text), quit(), now(), log(), disabledMessage }
function createEngine(deps) {
  const { fs, updatesDir } = deps;
  let state = baseState();
  let busy = false; // a check or download is running
  let installing = false;
  let persisted = null;
  let lastProgressAt = 0;

  function baseState() {
    return { status: 'idle', current: deps.currentVersion, version: null, progress: null, error: null, releaseUrl: null };
  }

  function set(patch, userInitiated) {
    state = { ...baseState(), ...patch };
    if (userInitiated) state.userInitiated = true;
    deps.emit({ ...state });
  }

  function getState() {
    return { ...state };
  }

  async function loadPersisted() {
    if (persisted) return persisted;
    const s = await Promise.resolve()
      .then(() => deps.loadState())
      .catch(() => null);
    persisted = {
      v: 1,
      lastCheckAt: s && typeof s.lastCheckAt === 'string' ? s.lastCheckAt : null,
      downloaded:
        s && s.downloaded && typeof s.downloaded === 'object' && typeof s.downloaded.version === 'string' && typeof s.downloaded.path === 'string' && typeof s.downloaded.sha256 === 'string'
          ? { version: s.downloaded.version, path: s.downloaded.path, sha256: s.downloaded.sha256 }
          : null,
      skippedVersion: s && typeof s.skippedVersion === 'string' ? s.skippedVersion : null,
    };
    return persisted;
  }

  async function save(patch) {
    const p = await loadPersisted();
    Object.assign(p, patch);
    try {
      await deps.saveState({ ...p });
    } catch (e) {
      deps.log('could not save update state:', e.message);
    }
  }

  function zipPathFor(version) {
    return path.join(updatesDir, version + '.zip');
  }

  // Remove every zip and partial file except `keep`, and any old staging folder or helper script.
  async function cleanup(keepVersion) {
    const names = await fs.promises.readdir(updatesDir).catch(() => []);
    for (const n of names) {
      const keep = keepVersion && n === keepVersion + '.zip';
      const junk = /^\d+\.\d+\.\d+\.zip(\.part)?$/.test(n) || /^staging-/.test(n) || /^install-.*\.sh$/.test(n);
      if (junk && !keep) await fs.promises.rm(path.join(updatesDir, n), { recursive: true, force: true }).catch(() => {});
    }
  }

  // A downloaded zip counts only if it is where we put it and still has the recorded hash.
  async function downloadedIsValid(d, expectSha) {
    if (!d || !logic.parseSemver(d.version)) return false;
    if (d.path !== zipPathFor(d.version)) return false;
    if (expectSha && d.sha256 !== expectSha) return false;
    try {
      return (await hashFile(d.path, fs)) === d.sha256;
    } catch {
      return false;
    }
  }

  function markReady(version, userInitiated) {
    deps.setBadge('1');
    set({ status: 'ready', version }, userInitiated);
  }

  // At start: a verified zip from an earlier run makes the app ready (and installable on quit) right away.
  async function restore() {
    if (!deps.enabled || busy || state.status !== 'idle') return;
    const p = await loadPersisted();
    if (!p.downloaded || !logic.isNewer(p.downloaded.version, deps.currentVersion)) return;
    if (await downloadedIsValid(p.downloaded)) markReady(p.downloaded.version, false);
  }

  async function check({ user = false } = {}) {
    if (!deps.enabled) {
      return { ...getState(), error: deps.disabledMessage };
    }
    if (busy || installing || state.status === 'ready') return getState();
    busy = true;
    try {
      set({ status: 'checking' }, user);
      const p = await loadPersisted();
      let manifest;
      try {
        manifest = logic.validateManifest(await deps.fetchManifest(deps.feedUrl), { urlPrefix: deps.urlPrefix });
      } catch (e) {
        deps.log('manifest problem:', e.message);
        set({ status: 'error', error: GENERIC_CHECK_ERROR }, user);
        return getState();
      }
      await save({ lastCheckAt: new Date(deps.now()).toISOString() });

      if (!logic.isNewer(manifest.version, deps.currentVersion)) {
        if (p.downloaded && !logic.isNewer(p.downloaded.version, deps.currentVersion)) {
          await save({ downloaded: null });
          await cleanup(null);
        }
        deps.setBadge('');
        set({ status: 'current' }, user);
        return getState();
      }
      if (!logic.systemSatisfies(manifest.minimumSystemVersion, deps.systemVersion)) {
        deps.log('version', manifest.version, 'needs macOS', manifest.minimumSystemVersion);
        set({ status: 'current', error: 'Version ' + manifest.version + ' needs macOS ' + manifest.minimumSystemVersion + ' or later.' }, user);
        return getState();
      }
      const inst = deps.installable();
      if (!inst.ok) {
        deps.log('manual update only:', inst.reason);
        set({ status: 'manual', version: manifest.version, releaseUrl: deps.releasesUrl }, user);
        return getState();
      }

      const d = p.downloaded;
      if (d && d.version === manifest.version && (await downloadedIsValid(d, manifest.zip.sha256))) {
        markReady(manifest.version, user);
        return getState();
      }

      await fs.promises.mkdir(updatesDir, { recursive: true, mode: 0o700 });
      await cleanup(null);
      await save({ downloaded: null });
      set({ status: 'downloading', version: manifest.version, progress: 0 }, user);
      lastProgressAt = 0;
      const final = zipPathFor(manifest.version);
      try {
        const res = await downloadVerified({
          chunks: await deps.openStream(manifest.zip.url),
          part: final + '.part',
          final,
          expectedSize: manifest.zip.size,
          expectedSha256: manifest.zip.sha256,
          fs,
          onProgress: (f) => {
            const t = deps.now();
            if (t - lastProgressAt < PROGRESS_INTERVAL_MS && f < 1) return;
            lastProgressAt = t;
            set({ status: 'downloading', version: manifest.version, progress: f }, user);
          },
        });
        await save({ downloaded: { version: manifest.version, path: final, sha256: res.sha256 } });
        await cleanup(manifest.version);
        markReady(manifest.version, user);
      } catch (e) {
        deps.log('download failed:', e.message);
        const msg = /damaged/.test(e.message) ? e.message.replace(/^\[[A-Z]+\]\s*/, '') : 'The download did not finish. It will retry later.';
        set({ status: 'error', version: manifest.version, error: msg }, user);
      }
      return getState();
    } catch (e) {
      deps.log('update check failed:', e.message);
      set({ status: 'error', error: GENERIC_CHECK_ERROR }, user);
      return getState();
    } finally {
      busy = false;
    }
  }

  // relaunch true: the user chose "Restart to update". false: the app is already quitting.
  async function install({ relaunch }) {
    if (!deps.enabled) throw new Error('[FAILED] ' + deps.disabledMessage);
    if (state.status !== 'ready' || installing) throw new Error('[FAILED] There is no update ready to install.');
    const p = await loadPersisted();
    const d = p.downloaded;
    if (!d || d.version !== state.version) throw new Error('[FAILED] There is no update ready to install.');
    installing = true;
    try {
      await deps.installer.install({ zipPath: d.path, version: d.version, sha256: d.sha256, relaunch });
    } catch (e) {
      installing = false;
      deps.log('install failed:', e.message);
      // Drop the file so the next check fetches a fresh one instead of failing the same way.
      await save({ downloaded: null });
      await cleanup(null);
      deps.setBadge('');
      const msg = e.message.replace(/^\[[A-Z]+\]\s*/, '');
      set({ status: 'error', version: d.version, error: msg }, relaunch);
      throw new Error('[FAILED] ' + msg, { cause: e });
    }
    if (relaunch) deps.quit();
  }

  return { getState, check, install, restore, isReady: () => state.status === 'ready' && !installing, hasStarted: () => installing };
}

module.exports = { createEngine, GENERIC_CHECK_ERROR };
