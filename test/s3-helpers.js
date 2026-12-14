'use strict';
// Shared fakes for the S3 tests.
const crypto = require('node:crypto');

function fakeCrypto(available = true) {
  const key = crypto.randomBytes(32);
  return {
    isEncryptionAvailable: () => available,
    encryptString(s) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(s, 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]);
    },
    decryptString(buf) {
      const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
      d.setAuthTag(buf.subarray(12, 28));
      return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
    },
  };
}

function memStore() {
  const files = {};
  const writes = [];
  return {
    files,
    writes,
    read: (f) => (files[f] ? JSON.parse(JSON.stringify(files[f])) : null),
    write: async (f, d) => {
      files[f] = JSON.parse(JSON.stringify(d));
      writes.push(f);
    },
  };
}

module.exports = { fakeCrypto, memStore };
