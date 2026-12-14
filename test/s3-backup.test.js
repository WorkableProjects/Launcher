'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../shared/contract');
const { encryptBackup, decryptBackup } = require('../main/vault/backup');
const { createVault } = require('../main/vault/vault');
const { createSecrets } = require('../main/vault/secrets');
const { createData, slugFromFolder, repoForSlug, backupName } = require('../main/vault/data');
const { fakeCrypto, memStore } = require('./s3-helpers');

const payload = {
  vault: {
    settings: { autoRestore: { ChemistryWorks: true } },
    entries: [{ repo: 'ChemistryWorks', area: 'session', key: 'cw:adminKey', value: '"abc"', savedAt: '2026-12-14T10:00:00.000Z' }],
  },
  secrets: { 'anthropic-key': 'sk-1', 'webhook:a': 'https://x.test' },
};

test('backup round trip', async () => {
  const f = await encryptBackup(payload, 'correct horse');
  assert.equal(f.v, 1);
  assert.equal(f.kdf, 'scrypt');
  assert.doesNotMatch(JSON.stringify(f), /sk-1|abc/);
  assert.deepEqual(await decryptBackup(f, 'correct horse'), payload);
});

test('wrong passphrase and tampering give the same INVALID message', async () => {
  const f = await encryptBackup(payload, 'correct horse');
  const msg = /\[INVALID\] wrong passphrase or damaged file/;
  await assert.rejects(decryptBackup(f, 'wrong passphrase'), msg);
  const flipped = Buffer.from(f.data, 'base64');
  flipped[0] ^= 1;
  await assert.rejects(decryptBackup({ ...f, data: flipped.toString('base64') }, 'correct horse'), msg);
  await assert.rejects(decryptBackup({ ...f, tag: Buffer.alloc(16).toString('base64') }, 'correct horse'), msg);
  await assert.rejects(decryptBackup({ ...f, v: 2 }, 'correct horse'), msg);
  await assert.rejects(decryptBackup(null, 'correct horse'), msg);
});

test('wrong shape inside a valid envelope is rejected', async () => {
  const f = await encryptBackup({ vault: { entries: [{ repo: 1 }] }, secrets: {} }, 'correct horse');
  await assert.rejects(decryptBackup(f, 'correct horse'), /wrong passphrase or damaged file/);
});

test('passphrase must be at least 8 characters', async () => {
  await assert.rejects(encryptBackup(payload, 'short'), /\[INVALID\]/);
  await assert.rejects(decryptBackup({}, 'short'), /\[INVALID\]/);
  await assert.rejects(encryptBackup(payload, 12345678), /\[INVALID\]/);
});

test('slug and partition folder mapping', () => {
  assert.equal(slugFromFolder('app-chemistryworks'), 'chemistryworks');
  assert.equal(slugFromFolder('app-zuno-2'), 'zuno-2');
  assert.equal(slugFromFolder('shell'), null);
  assert.equal(slugFromFolder('app-'), null);
  assert.equal(slugFromFolder('app-../x'), null);
  assert.equal(repoForSlug('chemistryworks', C.VAULT_TARGETS, C.repoSlug), 'ChemistryWorks');
  assert.equal(repoForSlug('zuno', C.VAULT_TARGETS, C.repoSlug), 'zuno');
  assert.equal(C.appPartition('ChemistryWorks'), 'persist:app-chemistryworks');
  assert.equal(backupName(() => '2026-12-14T10:00:00.000Z'), 'Launcher backup 2026-12-14.iwbackup');
});

function dataSetup({ dialog, files = {} } = {}) {
  const crypto = fakeCrypto();
  const vstore = memStore();
  const vault = createVault({ store: vstore, crypto, targets: C.VAULT_TARGETS, emit() {} });
  const secrets = createSecrets({ store: memStore(), crypto, secretOwner: C.secretOwner, rendererSecrets: C.RENDERER_SECRETS });
  const cleared = [];
  const fs = {
    promises: {
      writeFile: async (p, text) => { files[p] = text; },
      readFile: async (p) => { if (!(p in files)) throw new Error('ENOENT'); return files[p]; },
      stat: async (p) => ({ size: Buffer.byteLength(files[p] || '') }),
      readdir: async () => { throw new Error('ENOENT'); },
    },
  };
  const data = createData({
    userDataDir: '/nope', fs, contract: C, vault, secrets,
    forRepo: (repo) => ({ clearStorageData: async () => cleared.push('storage:' + repo), clearCache: async () => cleared.push('cache:' + repo) }),
    dialog, getWindow: () => null, now: () => '2026-12-14T10:00:00.000Z',
  });
  return { data, vault, secrets, cleared, files };
}

test('export then import into a fresh install restores secrets and keys', async () => {
  const files = {};
  const a = dataSetup({ files, dialog: { showSaveDialog: async () => ({ canceled: false, filePath: '/tmp/b.iwbackup' }) } });
  await a.secrets.set('anthropic-key', 'sk-1');
  await a.vault.capture({ sender: { id: 1 }, tab: { repo: 'ChemistryWorks' } }, { area: 'session', key: 'cw:adminKey', value: '"abc"' });
  assert.deepEqual(await a.data.exportBackup({ passphrase: 'correct horse' }), { saved: true, path: '/tmp/b.iwbackup' });
  assert.doesNotMatch(files['/tmp/b.iwbackup'], /sk-1|abc/);

  const b = dataSetup({ files, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['/tmp/b.iwbackup'] }) } });
  await assert.rejects(b.data.importBackup({ passphrase: 'wrong passphrase' }), /wrong passphrase or damaged file/);
  const r = await b.data.importBackup({ passphrase: 'correct horse' });
  assert.deepEqual(r, { imported: true, repos: ['ChemistryWorks'] });
  assert.equal(b.secrets.get('anthropic-key'), 'sk-1');
  assert.deepEqual(b.vault.exportAll().entries.map((e) => e.value), ['"abc"']);
});

test('cancelled dialogs do nothing; short passphrase is INVALID before any dialog', async () => {
  const x = dataSetup({ dialog: { showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true, filePaths: [] }) } });
  assert.deepEqual(await x.data.exportBackup({ passphrase: 'correct horse' }), { saved: false });
  assert.deepEqual(await x.data.importBackup({ passphrase: 'correct horse' }), { imported: false });
  await assert.rejects(x.data.exportBackup({ passphrase: 'short' }), /\[INVALID\]/);
  await assert.rejects(x.data.importBackup({}), /\[INVALID\]/);
});

test('import ignores secret names and vault targets the contract does not know', async () => {
  const files = {};
  const bad = await encryptBackup({
    vault: { settings: {}, entries: [{ repo: 'Other', area: 'session', key: 'x', value: 'v' }] },
    secrets: { 'bogus-name': 'v', 'github-token': 'ghp' },
  }, 'correct horse');
  files['/f'] = JSON.stringify(bad);
  const x = dataSetup({ files, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['/f'] }) } });
  const r = await x.data.importBackup({ passphrase: 'correct horse' });
  assert.deepEqual(r.repos, []);
  assert.equal(x.secrets.get('github-token'), 'ghp');
  assert.equal(x.secrets.names().length, 1);
});

test('clear accepts a slug or a repo name and drops that repo vault entries', async () => {
  const x = dataSetup({ dialog: {} });
  await x.vault.capture({ sender: { id: 1 }, tab: { repo: 'ChemistryWorks' } }, { area: 'session', key: 'cw:adminKey', value: '"abc"' });
  await x.data.clear({ repo: 'chemistryworks' });
  assert.deepEqual(x.cleared, ['storage:chemistryworks', 'cache:chemistryworks']);
  assert.equal(x.vault.list()[0].keys.length, 0);
  await assert.rejects(x.data.clear({ repo: '' }), /\[INVALID\]/);
  await assert.rejects(x.data.clear({}), /\[INVALID\]/);
});

test('backups leave out webhook URLs, on export and on import of older files (S9)', async () => {
  const files = {};
  const a = dataSetup({ files, dialog: { showSaveDialog: async () => ({ canceled: false, filePath: '/tmp/w.iwbackup' }) } });
  await a.secrets.set('anthropic-key', 'sk-1');
  await a.secrets.set('webhook:abc', 'https://discord.com/api/webhooks/1/t');
  await a.data.exportBackup({ passphrase: 'correct horse' });
  const inside = await decryptBackup(JSON.parse(files['/tmp/w.iwbackup']), 'correct horse');
  assert.deepEqual(Object.keys(inside.secrets), ['anthropic-key']);

  // An older backup that still holds a webhook URL imports without it.
  files['/tmp/old.iwbackup'] = JSON.stringify(await encryptBackup({ ...payload }, 'correct horse'));
  const b = dataSetup({ files, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['/tmp/old.iwbackup'] }) } });
  await b.data.importBackup({ passphrase: 'correct horse' });
  assert.equal(b.secrets.get('anthropic-key'), 'sk-1');
  assert.equal(b.secrets.has('webhook:a'), false);
});
