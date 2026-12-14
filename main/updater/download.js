// Streaming download with SHA-256 and size verification (S7). The stream is any async iterable of byte chunks,
// so tests can feed a fake one.
'use strict';

const crypto = require('node:crypto');

const DAMAGED = '[FAILED] The download was damaged. It will retry later.';

async function hashFile(file, fs) {
  const h = crypto.createHash('sha256');
  const fh = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.alloc(1 << 20);
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, null);
      if (bytesRead === 0) break;
      h.update(buf.subarray(0, bytesRead));
    }
  } finally {
    await fh.close();
  }
  return h.digest('hex');
}

// Writes chunks to `part`, hashing as it goes, then verifies size and hash and renames to `final`.
// onProgress(fraction 0..1) is called per chunk; the caller throttles. On any failure `part` is removed.
async function downloadVerified({ chunks, part, final, expectedSize, expectedSha256, onProgress, fs }) {
  const hash = crypto.createHash('sha256');
  let received = 0;
  const fh = await fs.promises.open(part, 'w', 0o600);
  let ok = false;
  try {
    for await (const chunk of chunks) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      received += buf.length;
      if (received > expectedSize) throw new Error(DAMAGED);
      hash.update(buf);
      await fh.write(buf);
      if (onProgress) onProgress(Math.min(1, received / expectedSize));
    }
    await fh.close();
    fh.closed = true;
    const sha = hash.digest('hex');
    if (received !== expectedSize || sha !== expectedSha256) throw new Error(DAMAGED);
    await fs.promises.rename(part, final);
    ok = true;
    return { sha256: sha, size: received };
  } finally {
    if (!fh.closed) await fh.close().catch(() => {});
    if (!ok) await fs.promises.rm(part, { force: true }).catch(() => {});
  }
}

module.exports = { downloadVerified, hashFile, DAMAGED };
