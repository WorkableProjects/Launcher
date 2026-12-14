// Saved data (S3): per-app storage listing, clearing, and encrypted backups.
// Dependencies are passed in so tests can fake the disk, the dialogs and the sessions.
'use strict';

const nodePath = require('node:path');
const { encryptBackup, decryptBackup, MIN_PASSPHRASE } = require('./backup');

const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
const PARTITION_PREFIX = 'app-';

function fail(code, text) {
  return new Error('[' + code + '] ' + text);
}

// Folder name under <userData>/Partitions -> app slug, or null.
function slugFromFolder(name) {
  if (typeof name !== 'string' || !name.startsWith(PARTITION_PREFIX)) return null;
  const slug = name.slice(PARTITION_PREFIX.length);
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ? slug : null;
}

// Display name for a slug when it matches a watched app, else the slug.
function repoForSlug(slug, targets, repoSlug) {
  return Object.keys(targets).find((r) => repoSlug(r) === slug) || slug;
}

async function folderSize(fs, dir) {
  let total = 0;
  let entries;
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = nodePath.join(dir, e.name);
    if (e.isDirectory()) total += await folderSize(fs, p);
    else if (e.isFile()) {
      try {
        total += (await fs.promises.stat(p)).size;
      } catch {
        // file vanished while counting
      }
    }
  }
  return total;
}

function backupName(now) {
  return 'Launcher backup ' + now().slice(0, 10) + '.iwbackup';
}

// deps: { userDataDir, fs, contract, vault, secrets, forRepo(repo) -> Session, dialog,
//         getWindow(), now() }
function createData(deps) {
  const { userDataDir, fs, contract, vault, secrets, forRepo, dialog, getWindow, now } = deps;
  const { repoSlug, VAULT_TARGETS, secretOwner } = contract;

  async function list() {
    let names;
    try {
      names = await fs.promises.readdir(nodePath.join(userDataDir, 'Partitions'));
    } catch {
      return [];
    }
    const out = [];
    for (const name of names.sort()) {
      const slug = slugFromFolder(name);
      if (!slug) continue;
      const repo = repoForSlug(slug, VAULT_TARGETS, repoSlug);
      out.push({
        repo,
        partition: contract.appPartition(slug),
        bytes: await folderSize(fs, nodePath.join(userDataDir, 'Partitions', name)),
        vaultKeys: vault.count((r) => repoSlug(r) === slug),
      });
    }
    return out;
  }

  async function clear({ repo } = {}) {
    if (typeof repo !== 'string' || !repoSlug(repo)) throw fail('INVALID', 'repo required');
    const slug = repoSlug(repo);
    const ses = forRepo(slug);
    await ses.clearStorageData();
    await ses.clearCache();
    await vault.forget({ repo: slug }, (r) => repoSlug(r) === slug);
  }

  async function exportBackup({ passphrase } = {}) {
    if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) {
      throw fail('INVALID', 'passphrase must be at least ' + MIN_PASSPHRASE + ' characters');
    }
    const win = getWindow();
    const res = await dialog.showSaveDialog(win || undefined, {
      title: 'Export backup',
      defaultPath: backupName(now),
      filters: [{ name: 'Launcher backup', extensions: ['iwbackup'] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    // Webhook URLs are left out (S9): the webhook list (webhooks.json, S5) is not in the backup, so
    // restored URLs would have nothing to belong to. A secret that cannot be decrypted is skipped
    // rather than failing the whole export.
    const sec = {};
    for (const name of secrets.names()) {
      if (name.startsWith('webhook:')) continue;
      try {
        const value = secrets.get(name);
        if (typeof value === 'string') sec[name] = value;
      } catch {
        /* unreadable on this Mac: skipped */
      }
    }
    const file = await encryptBackup({ vault: vault.exportAll(), secrets: sec }, passphrase);
    try {
      await fs.promises.writeFile(res.filePath, JSON.stringify(file), { mode: 0o600 });
    } catch (e) {
      throw fail('FAILED', 'could not write the backup: ' + e.message);
    }
    return { saved: true, path: res.filePath };
  }

  async function importBackup({ passphrase } = {}) {
    if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) {
      throw fail('INVALID', 'passphrase must be at least ' + MIN_PASSPHRASE + ' characters');
    }
    const win = getWindow();
    const res = await dialog.showOpenDialog(win || undefined, {
      title: 'Import backup',
      properties: ['openFile'],
      filters: [{ name: 'Launcher backup', extensions: ['iwbackup'] }],
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { imported: false };
    const p = res.filePaths[0];
    let text;
    try {
      const st = await fs.promises.stat(p);
      if (st.size > MAX_BACKUP_BYTES) throw new Error('too large');
      text = await fs.promises.readFile(p, 'utf8');
    } catch {
      throw fail('FAILED', 'could not read that file');
    }
    let file;
    try {
      file = JSON.parse(text);
    } catch {
      throw fail('INVALID', 'wrong passphrase or damaged file');
    }
    const payload = await decryptBackup(file, passphrase);
    for (const [name, value] of Object.entries(payload.secrets)) {
      // Older backups may hold webhook URLs; without the webhook list they are skipped (S9).
      if (secretOwner(name) !== null && !name.startsWith('webhook:')) await secrets.set(name, value);
    }
    const repos = await vault.importAll(payload.vault);
    return { imported: true, repos };
  }

  return { list, clear, exportBackup, importBackup };
}

module.exports = { createData, slugFromFolder, repoForSlug, backupName };
