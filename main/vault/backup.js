// Backup file (S3): passphrase-encrypted JSON of vault entries and secrets. Pure functions.
'use strict';

const nodeCrypto = require('node:crypto');
const { promisify } = require('node:util');

const scryptAsync = promisify(nodeCrypto.scrypt);
const MIN_PASSPHRASE = 8;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function fail(code, text) {
  return new Error('[' + code + '] ' + text);
}

function checkPassphrase(p) {
  if (typeof p !== 'string' || p.length < MIN_PASSPHRASE) {
    throw fail('INVALID', 'passphrase must be at least ' + MIN_PASSPHRASE + ' characters');
  }
}

function deriveKey(passphrase, salt) {
  return scryptAsync(passphrase, salt, 32, SCRYPT);
}

// payload: { vault: { settings, entries: [{ repo, area, key, value, savedAt }] }, secrets: { name: value } }
async function encryptBackup(payload, passphrase) {
  checkPassphrase(passphrase);
  const salt = nodeCrypto.randomBytes(16);
  const iv = nodeCrypto.randomBytes(12);
  const key = await deriveKey(passphrase, salt);
  const cipher = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return {
    v: 1,
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

const WRONG = '[INVALID] wrong passphrase or damaged file';

function validPayload(p) {
  if (!p || typeof p !== 'object') return false;
  if (!p.vault || typeof p.vault !== 'object' || !Array.isArray(p.vault.entries)) return false;
  if (!p.secrets || typeof p.secrets !== 'object' || Array.isArray(p.secrets)) return false;
  for (const e of p.vault.entries) {
    if (!e || typeof e.repo !== 'string' || typeof e.key !== 'string' || typeof e.value !== 'string') return false;
    if (e.area !== 'local' && e.area !== 'session') return false;
  }
  return Object.values(p.secrets).every((v) => typeof v === 'string');
}

async function decryptBackup(file, passphrase) {
  checkPassphrase(passphrase);
  if (!file || file.v !== 1 || file.kdf !== 'scrypt') throw new Error(WRONG);
  let payload;
  try {
    const salt = Buffer.from(file.salt, 'base64');
    const iv = Buffer.from(file.iv, 'base64');
    const tag = Buffer.from(file.tag, 'base64');
    if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) throw new Error('shape');
    const key = await deriveKey(passphrase, salt);
    const d = nodeCrypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    const text = Buffer.concat([d.update(Buffer.from(file.data, 'base64')), d.final()]).toString('utf8');
    payload = JSON.parse(text);
  } catch {
    throw new Error(WRONG);
  }
  if (!validPayload(payload)) throw new Error(WRONG);
  return payload;
}

module.exports = { encryptBackup, decryptBackup, validPayload, MIN_PASSPHRASE };
