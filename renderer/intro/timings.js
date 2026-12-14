// Intro timings (S4). Every number the sequences use lives here, in milliseconds from the start
// of the overlay. Tune the feel by editing this file only.
export const FULL = {
  sky: [0, 1200], // the time-of-day sky is the first beat, behind the wipe
  skyOut: [1500, 1800], // and clears before the ground steps through the themes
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
  sky: [0, 800], // the sky plays behind the wipe and stays until the overlay fades
  wipe: [0, 600],
  greeting: [600, 1100],
  exitStart: 1700,
  exitMove: 600,
  fadeStart: 2000,
  fadeMs: 500,
  total: 2500,
};

// Quick plays often (any relaunch), so it stays short: sky, mark, greeting, then the exit.
export const QUICK = {
  sky: [0, 640],
  fadeUp: [80, 560], // the mark comes in
  nightFadeUp: [80, 760], // at night it comes in slower
  greeting: [360, 760],
  exitStart: 880,
  exitMove: 420,
  fadeStart: 950,
  fadeMs: 450,
  total: 1400,
};

// Reduced motion: mark fades in, holds, fades out. Nothing moves; the ground is tinted with the daypart colour.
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
