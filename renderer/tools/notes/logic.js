// Notes logic (S6): size limit and file shape. Pure.
export const LIMIT_BYTES = 1024 * 1024;

export function byteLength(text) {
  return new TextEncoder().encode(String(text)).length;
}

export function isFull(text) {
  return byteLength(text) > LIMIT_BYTES;
}

export function countLabel(text) {
  const n = String(text).length;
  return n.toLocaleString('en-US') + (n === 1 ? ' character' : ' characters');
}

export function noteFile(text, now = new Date()) {
  return { v: 1, text: String(text), updatedAt: now.toISOString() };
}

export function readNote(file) {
  return file && typeof file.text === 'string' ? file.text : '';
}
