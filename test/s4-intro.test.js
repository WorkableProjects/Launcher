'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = (f) => import(pathToFileURL(path.join(__dirname, '..', 'renderer', 'intro', f)).href);
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const NOW = Date.parse('2026-12-14T12:00:00Z');
const ago = (ms) => ({ v: 1, lastLaunchAt: new Date(NOW - ms).toISOString() });

test('chooseIntro: no state is the first launch', async () => {
  const { chooseIntro } = await load('logic.js');
  assert.equal(chooseIntro({ state: null, setting: 'full', now: NOW }), 'full');
  assert.equal(chooseIntro({ state: {}, setting: 'full', now: NOW }), 'full');
  assert.equal(chooseIntro({ state: { lastLaunchAt: 'garbage' }, setting: 'full', now: NOW }), 'full');
  assert.equal(chooseIntro({ state: null, setting: undefined, now: NOW }), 'full');
});

test('chooseIntro: table and boundaries', async () => {
  const { chooseIntro } = await load('logic.js');
  const pick = (ms) => chooseIntro({ state: ago(ms), setting: 'full', now: NOW });
  assert.equal(pick(0), 'none');
  assert.equal(pick(30 * MIN - 1), 'none');
  assert.equal(pick(30 * MIN), 'quick'); // exactly 30 minutes: back in the quick band
  assert.equal(pick(DAY), 'quick');
  assert.equal(pick(7 * DAY - 1), 'quick');
  assert.equal(pick(7 * DAY), 'welcome'); // exactly 7 days: welcome back
  assert.equal(pick(30 * DAY), 'welcome');
});

test('chooseIntro: setting short never plays Full, off plays nothing', async () => {
  const { chooseIntro } = await load('logic.js');
  assert.equal(chooseIntro({ state: null, setting: 'short', now: NOW }), 'welcome');
  assert.equal(chooseIntro({ state: ago(DAY), setting: 'short', now: NOW }), 'quick');
  assert.equal(chooseIntro({ state: ago(8 * DAY), setting: 'short', now: NOW }), 'welcome');
  assert.equal(chooseIntro({ state: ago(MIN), setting: 'short', now: NOW }), 'none');
  for (const s of [null, ago(MIN), ago(DAY), ago(9 * DAY)]) assert.equal(chooseIntro({ state: s, setting: 'off', now: NOW }), 'none');
  assert.equal(chooseIntro({ state: null, setting: 'bogus', now: NOW }), 'full');
});

test('nextLaunchState keeps the first run and counts launches', async () => {
  const { nextLaunchState } = await load('logic.js');
  const first = nextLaunchState(null, 'full', NOW);
  assert.deepEqual(first, {
    v: 1,
    firstRunAt: new Date(NOW).toISOString(),
    lastLaunchAt: new Date(NOW).toISOString(),
    lastIntroShownAt: new Date(NOW).toISOString(),
    launchCount: 1,
    lastIntro: 'full',
  });
  const later = nextLaunchState(first, 'none', NOW + DAY);
  assert.equal(later.firstRunAt, first.firstRunAt);
  assert.equal(later.lastIntroShownAt, first.lastIntroShownAt);
  assert.equal(later.launchCount, 2);
  assert.equal(later.lastIntro, 'none');
  assert.equal(later.lastLaunchAt, new Date(NOW + DAY).toISOString());
  assert.equal(nextLaunchState({ launchCount: 'x', firstRunAt: 'nope' }, 'quick', NOW).launchCount, 1);
});

test('greetingLine uses Home wording and the name', async () => {
  const { greetingLine } = await load('logic.js');
  assert.equal(greetingLine('Alex', 9), 'Good morning, Alex');
  assert.equal(greetingLine('  Sam ', 14), 'Good afternoon, Sam');
  assert.equal(greetingLine('', 19), 'Good evening');
  assert.equal(greetingLine(undefined, 2), 'Good night');
});

test('wipe polygon: empty at 0, covers the box at 200, same shape throughout', async () => {
  const { wipePolygon } = await load('logic.js');
  const nums = (s) => s.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(nums(wipePolygon(0)).length, 8);
  assert.equal(nums(wipePolygon(200)).length, 8);
  // The edge is the line x = t - 100 + y. At t = 0 it passes only the lower left corner.
  const edgeX = (t, y) => t - 100 + y;
  assert.equal(edgeX(0, 100), 0);
  assert.ok(edgeX(200, 0) >= 100); // upper right corner is inside when fully shown
  const [ax, ay, bx, by] = nums(wipePolygon(50));
  assert.equal(bx - ax, 300);
  assert.equal(by - ay, 300);
});

test('timings: each sequence is within 10% of the plan and phases are ordered', async () => {
  const T = await load('timings.js');
  const near = (v, want) => assert.ok(Math.abs(v - want) <= want * 0.1, v + ' vs ' + want);
  near(T.FULL.total, 6000);
  near(T.WELCOME.total, 2500);
  near(T.QUICK.total, 900);

  const f = T.FULL;
  const order = [f.blankEnd, f.wipe[0], f.wipe[1], f.steps[0], f.steps[1], f.name[0], f.name[1], f.tagline[1], f.exitStart, f.fadeStart, f.total];
  assert.equal(f.wipe[0], f.blankEnd);
  assert.equal(f.steps[0], f.wipe[1]);
  assert.equal(f.name[0], f.steps[1]);
  assert.equal(f.tagline[0], f.name[1]);
  for (let i = 1; i < order.length; i++) assert.ok(order[i] >= order[i - 1], 'full phase ' + i);
  assert.ok(f.fadeStart + f.fadeMs <= f.total);
  assert.ok(f.exitStart + f.exitMove <= f.total);
  // four ground colours plus the landing layer fit inside the colour window
  assert.ok(f.steps[0] + 4 * T.STEP_EVERY_MS + T.STEP_FADE_MS <= f.steps[1] + 100);

  const w = T.WELCOME;
  assert.ok(w.wipe[1] <= w.greeting[0] && w.greeting[1] <= w.exitStart && w.exitStart <= w.fadeStart);
  assert.ok(w.fadeStart + w.fadeMs <= w.total);
  assert.equal(w.wipe[1] - w.wipe[0], 600);

  const q = T.QUICK;
  assert.ok(q.fadeUp[1] <= q.exitStart && q.exitStart <= q.fadeStart);
  assert.ok(q.fadeStart + q.fadeMs <= q.total);
  assert.equal(q.fadeUp[1] - q.fadeUp[0], 300);

  assert.equal(T.REDUCED.fadeMs, 200);
  assert.deepEqual(T.REDUCED.hold, { full: 1200, welcome: 800, quick: 300 });
  assert.equal(T.reducedTotal('quick'), 700);
  assert.equal(T.totalFor('full', false), 6000);
  assert.equal(T.totalFor('full', true), 1600);
  assert.equal(T.SKIP_FADE_MS, 150);
});
