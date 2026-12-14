// Palette matching (S6): case-insensitive, prefix > word start > substring > subsequence.
// Pure: no DOM.

const PREFIX = 4000;
const WORD = 3000;
const SUBSTRING = 2000;
const SUBSEQ = 1000;

function isBoundary(text, i) {
  if (i === 0) return true;
  const prev = text[i - 1];
  return !/[a-z0-9]/i.test(prev);
}

// Score of `query` against `text`; -1 when it does not match. Higher is better.
export function score(query, text) {
  const q = String(query || '').trim().toLowerCase();
  const t = String(text || '').toLowerCase();
  if (!q) return 0;
  if (!t) return -1;
  if (t.startsWith(q)) return PREFIX - t.length;
  // A word start: the query begins a later word.
  let from = 0;
  for (;;) {
    const i = t.indexOf(q, from);
    if (i < 0) break;
    if (isBoundary(t, i)) return WORD - i * 10 - t.length;
    from = i + 1;
  }
  const sub = t.indexOf(q);
  if (sub >= 0) return SUBSTRING - sub * 10 - t.length;
  // Subsequence: every query character in order. Fewer gaps and earlier starts rank higher.
  let ti = 0;
  let first = -1;
  let gaps = 0;
  let last = -1;
  for (const ch of q) {
    if (ch === ' ') continue;
    const at = t.indexOf(ch, ti);
    if (at < 0) return -1;
    if (first < 0) first = at;
    if (last >= 0) gaps += at - last - 1;
    last = at;
    ti = at + 1;
  }
  return Math.max(1, SUBSEQ - gaps * 10 - first * 5 - t.length);
}

// Best score over several fields of one item (label first, then extra search words).
export function scoreItem(query, item) {
  let best = -1;
  const fields = [item.label, ...(item.words || [])];
  fields.forEach((f, i) => {
    const s = score(query, f);
    // Matches on extra words rank a little lower than the same match on the label.
    if (s >= 0) best = Math.max(best, i === 0 ? s : s - 50);
  });
  return best;
}

// Which characters of `text` the query matched, for highlighting. Same order of preference as
// score(): a prefix or word-start run, then any contiguous run, then the best subsequence (each
// query character takes the next boundary hit if there is one, else the next occurrence).
// Returns { score, indices } or null when the text does not match.
export function fuzzy(query, text) {
  const q = String(query || '').trim().toLowerCase();
  const raw = String(text || '');
  const t = raw.toLowerCase();
  if (!q) return { score: 0, indices: [] };
  const s = score(q, raw);
  if (s < 0) return null;
  const run = (at) => Array.from({ length: q.length }, (_, k) => at + k);
  if (t.startsWith(q)) return { score: s, indices: run(0) };
  let from = 0;
  for (;;) {
    const i = t.indexOf(q, from);
    if (i < 0) break;
    if (isBoundary(t, i)) return { score: s, indices: run(i) };
    from = i + 1;
  }
  const sub = t.indexOf(q);
  if (sub >= 0) return { score: s, indices: run(sub) };
  const indices = [];
  let ti = 0;
  for (const ch of q) {
    if (ch === ' ') continue;
    let at = t.indexOf(ch, ti);
    // Prefer a word start when one is close ahead; it reads better than a mid-word letter.
    for (let k = at; k >= 0 && k < t.length && k - at < 6; k++) {
      if (t[k] === ch && isBoundary(t, k)) {
        at = k;
        break;
      }
    }
    if (at < 0) return null;
    indices.push(at);
    ti = at + 1;
  }
  return { score: s, indices };
}

// Splits text into [{ text, hit }] runs for the given matched indices. Pure, for rendering.
export function segments(text, indices) {
  const str = String(text || '');
  const hits = new Set(indices || []);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    const hit = hits.has(i);
    const last = out[out.length - 1];
    if (last && last.hit === hit) last.text += str[i];
    else out.push({ text: str[i], hit });
  }
  return out;
}

export const GROUPS = ['Apps', 'Tools', 'Go to', 'Actions'];

// items: { id, label, group, words? }[]. Returns the matching items, grouped in GROUPS order,
// each group sorted by score (ties keep input order). With an empty query every item is
// kept, in input order, but Apps are capped at `emptyAppCap`.
export function rank(items, query, emptyAppCap = 8) {
  const q = String(query || '').trim();
  const out = [];
  for (const group of GROUPS) {
    let list = items.filter((i) => i.group === group);
    if (!q) {
      if (group === 'Apps') list = list.slice(0, emptyAppCap);
      out.push(...list);
      continue;
    }
    const scored = list
      .map((item, idx) => ({ item, idx, s: scoreItem(q, item) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s || a.idx - b.idx);
    out.push(...scored.map((x) => x.item));
  }
  return out;
}
