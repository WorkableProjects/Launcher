// Pure helpers for the motion layer (S4). No DOM: unit-tested with node --test.

// "500ms" or "0.5s" -> 500. Anything else -> fallback.
export function parseMs(value, fallback = 0) {
  const m = /^\s*(-?[\d.]+)\s*(ms|s)\s*$/.exec(String(value));
  if (!m) return fallback;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? (m[2] === 's' ? n * 1000 : n) : fallback;
}

// Delay for the nth tile. The index is capped so a long list never takes seconds to appear.
export function staggerDelay(index, stagger, cap = 12) {
  return Math.min(index, cap) * stagger;
}

export function validRect(r) {
  return !!r && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(r[k])) && r.width > 0 && r.height > 0;
}

// Transform that maps the final box `to` back onto the starting box `from`
// (origin top left), so animating it to identity grows `from` into `to`.
export function growTransform(from, to) {
  const sx = from.width / to.width;
  const sy = from.height / to.height;
  return {
    start: 'translate(' + (from.x - to.x) + 'px, ' + (from.y - to.y) + 'px) scale(' + sx + ', ' + sy + ')',
    end: 'translate(0, 0) scale(1, 1)',
  };
}
