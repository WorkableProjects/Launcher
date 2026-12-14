// Prepares and starts the bundle swap (S7): re-verify the zip, extract, check the bundle, write the helper
// script, spawn it detached. Dependencies are injected so tests run it without Electron.
'use strict';

const path = require('node:path');
const { BUNDLE_ID, readBundleIdFromPlistXml } = require('./logic');
const { hashFile } = require('./download');

function failed(msg) {
  return new Error('[FAILED] ' + msg);
}

function assertArg(name, value) {
  if (typeof value !== 'string' || !value || /[\0\n\r]/.test(value)) throw failed('bad ' + name);
}

// deps: { fs, updatesDir, bundlePath, pid, exec(file, args) -> Promise, spawnDetached(file, args),
//         platform, templatePath, log }
// platform 'darwin' uses ditto and plutil; anything else is test mode (unzip and an XML regex).
function createInstaller(deps) {
  const { fs, updatesDir, bundlePath, pid, exec, spawnDetached, platform, templatePath, log } = deps;

  async function readBundleId(plist) {
    if (platform === 'darwin') {
      const out = await exec('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist]);
      return String(out).trim();
    }
    return readBundleIdFromPlistXml(await fs.promises.readFile(plist, 'utf8'));
  }

  async function extract(zip, dir) {
    if (platform === 'darwin') await exec('/usr/bin/ditto', ['-x', '-k', zip, dir]);
    else await exec('unzip', ['-q', zip, '-d', dir]);
  }

  // Returns { script, args, newBundle, logFile }. Throws [FAILED] with the app left as it is.
  async function install({ zipPath, version, sha256, relaunch }) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw failed('bad version');
    if (path.dirname(zipPath) !== updatesDir) throw failed('the update file is not in the updates folder');
    const actual = await hashFile(zipPath, fs);
    if (actual !== sha256) throw failed('The update file changed after it was checked.');

    const staging = path.join(updatesDir, 'staging-' + version);
    await fs.promises.rm(staging, { recursive: true, force: true });
    await fs.promises.mkdir(staging, { recursive: true, mode: 0o700 });
    try {
      await extract(zipPath, staging);
    } catch (e) {
      throw failed('The update could not be unpacked: ' + (e.message || e));
    }

    const entries = await fs.promises.readdir(staging);
    const apps = entries.filter((n) => n.endsWith('.app'));
    if (apps.length !== 1) throw failed('The update does not contain exactly one app.');
    const newBundle = path.join(staging, apps[0]);
    const st = await fs.promises.lstat(newBundle);
    if (!st.isDirectory()) throw failed('The update app is not a folder.');
    const plist = path.join(newBundle, 'Contents', 'Info.plist');
    let id;
    try {
      id = await readBundleId(plist);
    } catch {
      throw failed('The update app has no readable Info.plist.');
    }
    if (id !== BUNDLE_ID) throw failed('The update app has a different identifier.');

    const script = path.join(updatesDir, 'install-' + version + '.sh');
    const logFile = path.join(updatesDir, 'install-' + version + '.log');
    const template = await fs.promises.readFile(templatePath, 'utf8');
    await fs.promises.rm(script, { force: true });
    await fs.promises.writeFile(script, template, { mode: 0o700 });
    await fs.promises.chmod(script, 0o700);

    const args = [script, String(pid), bundlePath, newBundle, relaunch ? '1' : '0', logFile];
    for (const [i, a] of args.entries()) assertArg('argument ' + i, a);
    for (const a of [script, bundlePath, newBundle, logFile]) {
      if (!path.isAbsolute(a)) throw failed('paths must be absolute');
    }
    log('starting the install helper for version', version, relaunch ? '(relaunch)' : '(on quit)');
    spawnDetached('/bin/bash', args);
    return { script, args, newBundle, logFile };
  }

  return { install };
}

module.exports = { createInstaller };
