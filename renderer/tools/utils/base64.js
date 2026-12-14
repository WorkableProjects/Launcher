// Base64 tools (S6): UTF-8 safe, optional URL-safe alphabet. Pure.

function toBinary(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

export function encodeBase64(text, urlSafe = false) {
  let out = btoa(toBinary(new TextEncoder().encode(text)));
  if (urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return out;
}

// Returns { ok: true, output } or { ok: false, message }.
export function decodeBase64(input) {
  const clean = String(input).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!clean) return { ok: true, output: '' };
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.replace(/=+$/, '').length % 4 === 1) {
    return { ok: false, message: 'That is not valid Base64.' };
  }
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  let bin;
  try {
    bin = atob(padded);
  } catch {
    return { ok: false, message: 'That is not valid Base64.' };
  }
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  try {
    return { ok: true, output: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, message: 'The decoded bytes are not text.' };
  }
}
