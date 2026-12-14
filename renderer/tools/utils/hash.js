// Hashes (S6) through Web Crypto. Pure apart from the injected `subtle`.
export const ALGORITHMS = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];

export async function hashHex(algorithm, text, subtle = globalThis.crypto.subtle) {
  if (!ALGORITHMS.includes(algorithm)) throw new Error('[INVALID] unknown algorithm');
  const digest = await subtle.digest(algorithm, new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
