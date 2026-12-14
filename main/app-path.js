// Maps an app://launcher/... URL path to a file under the repo root, or null (S0, hardened in S9).
// Decode first, resolve, then check the resolved path: checking before normalising let
// "renderer%2F..%2Fpackage.json" through.
'use strict';

const path = require('node:path');

function resolveAppPath(root, pathname, servedDirs) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (rel.includes('\0') || rel.includes('\\')) return null;
  const file = path.resolve(root, '.' + path.posix.sep + rel.replace(/^\/+/, ''));
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const parts = relative.split(path.sep);
  if (!servedDirs.includes(parts[0])) return null;
  // No hidden files or folders anywhere in the path.
  if (parts.some((p) => p.startsWith('.'))) return null;
  return file;
}

module.exports = { resolveAppPath };
