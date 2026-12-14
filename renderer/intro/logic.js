// Pure intro logic (S4). No DOM, no Electron: unit-tested with node --test.
import { greeting } from '../home/logic.js';

export const MIN = 60 * 1000;
export const DAY = 24 * 60 * MIN;
export const WELCOME_AFTER_MS = 7 * DAY; // this long or more since the last launch: Welcome back
export const INTRO_SETTINGS = ['full', 'short', 'off'];

export function normalizeSetting(value) {
  return INTRO_SETTINGS.includes(value) ? value : 'full';
}

function lastLaunchMs(state) {
  if (!state || typeof state !== 'object') return null;
  const t = new Date(state.lastLaunchAt).getTime();
  return Number.isFinite(t) ? t : null;
}

// -> 'full' | 'welcome' | 'quick' | 'none'
// state: the previous launch-state.json (or null). now: ms since epoch.
// An intro always plays unless the setting is 'off'; a quick relaunch gets the Quick one.
export function chooseIntro({ state, setting, now }) {
  const mode = normalizeSetting(setting);
  if (mode === 'off') return 'none';
  const last = lastLaunchMs(state);
  if (last === null) return mode === 'short' ? 'welcome' : 'full';
  const elapsed = now - last;
  if (elapsed >= WELCOME_AFTER_MS) return 'welcome';
  return 'quick';
}

// The next launch-state.json, written before the intro plays.
export function nextLaunchState(state, intro, now) {
  const iso = new Date(now).toISOString();
  const prev = state && typeof state === 'object' ? state : {};
  const first = typeof prev.firstRunAt === 'string' && Number.isFinite(new Date(prev.firstRunAt).getTime()) ? prev.firstRunAt : iso;
  const count = Number.isFinite(prev.launchCount) && prev.launchCount >= 0 ? Math.floor(prev.launchCount) : 0;
  const lastShown = intro === 'full' ? iso : (typeof prev.lastIntroShownAt === 'string' ? prev.lastIntroShownAt : null);
  return { v: 1, firstRunAt: first, lastLaunchAt: iso, lastIntroShownAt: lastShown, launchCount: count + 1, lastIntro: intro };
}

// Time of day for the sky behind the mark. Hours wrap mod 24; anything that is not a number is afternoon.
// morning 5-11, afternoon 12-16, evening 17-20, night 21-4 (Home's greeting words use their own cut-offs).
export function daypart(hour) {
  if (typeof hour !== 'number' || !Number.isFinite(hour)) return 'afternoon';
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h <= 11) return 'morning';
  if (h >= 12 && h <= 16) return 'afternoon';
  if (h >= 17 && h <= 20) return 'evening';
  return 'night';
}

// "Good morning, Alex" (Home's greeting words); no name -> just the greeting.
export function greetingLine(name, hour) {
  const g = greeting(hour);
  const n = typeof name === 'string' ? name.trim() : '';
  return n ? g + ', ' + n : g;
}

// Diagonal wipe along a 45 degree slope, lower left to upper right, as a clip-path on one image.
// t runs 0 (nothing shown) to 200 (everything shown). The polygon always has four points, so
// the browser can interpolate between any two of them. Coordinates are percentages of the image.
export function wipePolygon(t) {
  const pts = [
    [t - 200, -100],
    [t + 100, 200],
    [-200, 200],
    [-200, -100],
  ];
  return 'polygon(' + pts.map(([x, y]) => x + '% ' + y + '%').join(', ') + ')';
}

// Which part of the lockup to move and where, for the exit toward the tab strip.
// from: rect of the lockup { left, top, width, height }; to: target centre { x, y }.
export function exitTransform(from, to, scale) {
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  return { dx: Math.round(to.x - cx), dy: Math.round(to.y - cy), scale };
}
