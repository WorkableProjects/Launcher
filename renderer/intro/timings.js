// Intro timings (S4). Every number the sequences use lives here, in milliseconds from the start
// of the overlay. Tune the feel by editing this file only.
export const FULL = {
  blankEnd: 400,
  wipe: [400, 1800], // the mark wipes in along the diagonal
  steps: [1800, 3200], // ground steps through the four theme surfaces, then lands on the current one
  name: [3200, 3700], // "Itz Workable"
  tagline: [3700, 4200], // "It works."
  exitStart: 5000, // lockup travels up toward the tab strip
  exitMove: 600,
  fadeStart: 5400, // overlay fades, intro:done fires here
  fadeMs: 600,
  total: 6000,
};

export const WELCOME = {
  wipe: [0, 600],
  greeting: [600, 1100],
  exitStart: 1700,
  exitMove: 600,
  fadeStart: 2000,
  fadeMs: 500,
  total: 2500,
};

export const QUICK = {
  fadeUp: [0, 300],
  exitStart: 300,
  exitMove: 600,
  fadeStart: 450,
  fadeMs: 450,
  total: 900,
};

// Reduced motion: mark fades in, holds, fades out. Nothing moves.
export const REDUCED = {
  fadeMs: 200,
  hold: { full: 1200, welcome: 800, quick: 300 },
};

export const STEP_FADE_MS = 200; // each ground colour cross-fades in this long
export const STEP_EVERY_MS = 280; // and a new one starts this often
export const SKIP_FADE_MS = 150;

export const MARK_SIZE = { full: 112, welcome: 112, quick: 64 }; // px
export const TEXT_RISE_PX = 8;

export function reducedTotal(kind) {
  return REDUCED.fadeMs * 2 + REDUCED.hold[kind];
}

export function totalFor(kind, reduced) {
  if (reduced) return reducedTotal(kind);
  return { full: FULL, welcome: WELCOME, quick: QUICK }[kind].total;
}
