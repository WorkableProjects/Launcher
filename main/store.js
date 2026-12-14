// JSON file store (S0). One file per concern, one writer per file (shared/contract.js STORE_FILES).
// Writes are atomic (temp file + rename) and serialised per file.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { STORE_FILES } = require('../shared/contract');

const MAX_BYTES = 5 * 1024 * 1024;

function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const queues = new Map();

  function assertFile(file) {
    if (!Object.prototype.hasOwnProperty.call(STORE_FILES, file)) {
      throw new Error('[INVALID] unknown store file: ' + file);
    }
  }

  function read(file) {
    assertFile(file);
    const p = path.join(dir, file);
    let text;
    try {
      text = fs.readFileSync(p, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
    try {
      return JSON.parse(text);
    } catch {
      // Keep the unreadable file for inspection instead of silently losing it.
      fs.renameSync(p, p + '.corrupt-' + Date.now());
      return null;
    }
  }

  function write(file, data) {
    assertFile(file);
    const text = JSON.stringify(data, null, 2);
    if (text === undefined) throw new Error('[INVALID] store data must be JSON');
    if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('[INVALID] store file too large: ' + file);
    const p = path.join(dir, file);
    const prev = queues.get(file) || Promise.resolve();
    const next = prev.then(async () => {
      const tmp = p + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tmp, text, { mode: 0o600 });
      await fs.promises.rename(tmp, p);
    });
    queues.set(file, next.catch(() => {}));
    return next;
  }

  // A view of the store limited to what one section may write.
  function scoped(section) {
    return {
      dir,
      read,
      write(file, data) {
        assertFile(file);
        const meta = STORE_FILES[file];
        if (meta.writer !== 'main' || meta.owner !== section) {
          throw new Error('[FORBIDDEN] ' + section + ' may not write ' + file);
        }
        return write(file, data);
      },
    };
  }

  // What the shell renderer may do through store:read / store:write.
  const renderer = {
    read(file) {
      assertFile(file);
      if (!STORE_FILES[file].rendererRead) throw new Error('[FORBIDDEN] renderer may not read ' + file);
      return read(file);
    },
    write(file, data) {
      assertFile(file);
      if (STORE_FILES[file].writer !== 'renderer') throw new Error('[FORBIDDEN] renderer may not write ' + file);
      return write(file, data);
    },
  };

  return { dir, read, write, scoped, renderer, flush: () => Promise.all(queues.values()) };
}

module.exports = { createStore };
