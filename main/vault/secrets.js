// Secrets (S3): strings encrypted with a safeStorage-like adapter, kept in secrets.json.
// Pure logic: the adapter and the store are passed in, so tests run without Electron.
'use strict';

const MAX_VALUE = 64 * 1024;
const FILE = 'secrets.json';

function fail(code, text) {
  return new Error('[' + code + '] ' + text);
}

// crypto: { isEncryptionAvailable(), encryptString(s) -> Buffer, decryptString(Buffer) -> string }
// store: { read(file), write(file, data) }
function createSecrets({ store, crypto, secretOwner, rendererSecrets = [] }) {
  let state = null;

  function load() {
    if (state) return state;
    const raw = store.read(FILE);
    const items = raw && raw.v === 1 && raw.items && typeof raw.items === 'object' ? raw.items : {};
    state = { v: 1, items: { ...items } };
    return state;
  }

  function checkName(name) {
    if (typeof name !== 'string' || !name || secretOwner(name) === null) {
      throw fail('INVALID', 'unknown secret name');
    }
  }

  function requireCrypto() {
    if (!crypto.isEncryptionAvailable()) throw fail('FAILED', 'secure storage unavailable');
  }

  function has(name) {
    checkName(name);
    return Object.prototype.hasOwnProperty.call(load().items, name);
  }

  function get(name) {
    checkName(name);
    const b64 = load().items[name];
    if (typeof b64 !== 'string') return null;
    requireCrypto();
    try {
      return crypto.decryptString(Buffer.from(b64, 'base64'));
    } catch {
      throw fail('FAILED', 'could not decrypt ' + name);
    }
  }

  async function set(name, value) {
    checkName(name);
    if (typeof value !== 'string') throw fail('INVALID', 'secret value must be a string');
    if (Buffer.byteLength(value) > MAX_VALUE) throw fail('INVALID', 'secret value too large (64 KB max)');
    requireCrypto();
    const s = load();
    s.items[name] = crypto.encryptString(value).toString('base64');
    await store.write(FILE, s);
  }

  async function del(name) {
    checkName(name);
    const s = load();
    if (!Object.prototype.hasOwnProperty.call(s.items, name)) return;
    delete s.items[name];
    await store.write(FILE, s);
  }

  // The shell may only read back names in rendererSecrets.
  function getForRenderer(name) {
    checkName(name);
    if (!rendererSecrets.includes(name)) throw fail('FORBIDDEN', 'the page may not read ' + name);
    return get(name);
  }

  function names() {
    return Object.keys(load().items);
  }

  return { has, get, set, delete: del, getForRenderer, names };
}

module.exports = { createSecrets, MAX_VALUE };
