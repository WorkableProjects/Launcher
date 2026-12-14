// S4 end-to-end check: launches the real app with Playwright's _electron and a throwaway data
// folder per scenario, and verifies which intro plays, skipping, reduced motion and tile motion.
// Needs Playwright installed globally: NODE_PATH=$(npm root -g) node scripts/check-s4.js
// Frames are saved under /tmp/s4-frames (not in the repo).
'use strict';
/* global document, matchMedia, getComputedStyle */ // used inside page.evaluate callbacks
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

if (process.platform === 'linux' && !process.env.DISPLAY) {
  const r = spawnSync('xvfb-run', ['-a', process.execPath, __filename], { stdio: 'inherit', env: process.env });
  process.exit(r.status === null ? 1 : r.status);
}

let playwright;
try {
  playwright = require('playwright');
} catch {
  console.error('playwright not found. Run with NODE_PATH=$(npm root -g)');
  process.exit(2);
}
const root = path.join(__dirname, '..');
const frames = '/tmp/s4-frames';
fs.mkdirSync(frames, { recursive: true });
const results = [];
const check = (name, ok, extra) => {
  results.push(ok);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 864e5;

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-s4-'));
}
function seed(dir, file, data) {
  fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
}
function readState(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'launch-state.json'), 'utf8'));
  } catch {
    return null;
  }
}

async function launch(dir, { reduced = false } = {}) {
  const args = [root];
  if (process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  if (reduced) args.unshift('--force-prefers-reduced-motion');
  const app = await playwright._electron.launch({ executablePath: require('electron'), args, env: { ...process.env, LAUNCHER_DATA_DIR: dir } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

const info = (page) =>
  page.evaluate(() => ({
    kind: document.documentElement.dataset.introKind || null,
    done: document.documentElement.dataset.introDone || null,
    count: Number(document.documentElement.dataset.introDoneCount || 0),
    overlay: !!document.querySelector('#intro .intro-root'),
  }));

async function waitFor(page, pred, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate(pred).catch(() => false)) return true;
    await sleep(50);
  }
  return false;
}

async function scenario(name, fn) {
  const dir = tmpDir();
  try {
    await fn(dir);
  } catch (e) {
    check(name + ': ran without error', false, e.message);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  await scenario('first launch', async (dir) => {
    let { app, page } = await launch(dir);
    await sleep(1000);
    let i = await info(page);
    check('first launch plays Full (overlay at 1 s)', i.kind === 'full' && i.overlay && !i.done, JSON.stringify(i));
    let at = 1000;
    for (const [ms, label] of [[1200, '1.2s-wipe'], [2400, '2.4s-steps'], [3600, '3.6s-name'], [4600, '4.6s-hold']]) {
      await sleep(Math.max(0, ms - at));
      at = ms;
      await page.screenshot({ path: path.join(frames, 'full-' + label + '.png') });
    }
    const st = readState(dir);
    check('launch-state written at start', !!st && st.launchCount === 1 && st.lastIntro === 'full' && !!st.firstRunAt, JSON.stringify(st));
    await page.keyboard.press('Escape');
    check('Escape skips: done once, skipped', await waitFor(page, () => document.documentElement.dataset.introDone === 'skipped', 1000));
    await sleep(400);
    i = await info(page);
    check('overlay removed after skip', !i.overlay && i.count === 1, JSON.stringify(i));
    check('first-run name field takes focus after the intro', await page.evaluate(() => document.activeElement && document.activeElement.id === 'home-name'));
    await app.close();

    ({ app, page } = await launch(dir));
    await sleep(600);
    i = await info(page);
    check('relaunch within 30 minutes plays Quick', i.kind === 'quick' && i.count <= 1, JSON.stringify(i));
    check('relaunch sets the daypart', /^(morning|afternoon|evening|night)$/.test(await page.evaluate(() => document.documentElement.dataset.introDaypart || '')));
    check('relaunch Quick ends by itself', await waitFor(page, () => document.documentElement.dataset.introDone === 'played', 3000));
    await app.close();
  });

  await scenario('quick', async (dir) => {
    seed(dir, 'launch-state.json', { v: 1, firstRunAt: new Date(Date.now() - 9 * DAY).toISOString(), lastLaunchAt: new Date(Date.now() - 2 * DAY).toISOString(), launchCount: 3, lastIntro: 'quick' });
    const { app, page } = await launch(dir);
    await sleep(250);
    let i = await info(page);
    check('2 days ago plays Quick', i.kind === 'quick' && i.overlay, JSON.stringify(i));
    await page.screenshot({ path: path.join(frames, 'quick-0.25s.png') });
    check('Quick ends by itself, done once, not skipped', await waitFor(page, () => document.documentElement.dataset.introDone === 'played', 3000));
    await sleep(700);
    i = await info(page);
    check('Quick overlay gone', !i.overlay && i.count === 1, JSON.stringify(i));
    const st = readState(dir);
    check('launch count incremented', st.launchCount === 4 && st.lastIntro === 'quick', JSON.stringify(st));
    await app.close();
  });

  await scenario('welcome', async (dir) => {
    seed(dir, 'launch-state.json', { v: 1, firstRunAt: new Date(Date.now() - 30 * DAY).toISOString(), lastLaunchAt: new Date(Date.now() - 8 * DAY).toISOString(), launchCount: 5, lastIntro: 'quick' });
    seed(dir, 'profile.json', { v: 1, name: 'Alex', createdAt: new Date().toISOString() });
    const { app, page } = await launch(dir);
    await sleep(1300);
    const i = await info(page);
    check('8 days ago plays Welcome back', i.kind === 'welcome' && i.overlay, JSON.stringify(i));
    const text = await page.evaluate(() => (document.querySelector('.intro-greeting') || {}).textContent || '');
    check('greeting names the user', /^Good (morning|afternoon|evening|night), Alex$/.test(text), text);
    await page.screenshot({ path: path.join(frames, 'welcome-1.3s.png') });
    await page.mouse.click(200, 200);
    check('click skips', await waitFor(page, () => document.documentElement.dataset.introDone === 'skipped', 1000));
    await app.close();
  });

  await scenario('off', async (dir) => {
    seed(dir, 'settings.json', { v: 1, intro: 'off' });
    const { app, page } = await launch(dir);
    await sleep(600);
    const i = await info(page);
    check('intro off plays None on a first launch', i.kind === 'none' && !i.overlay && i.count === 1, JSON.stringify(i));
    await app.close();
  });

  await scenario('short', async (dir) => {
    seed(dir, 'settings.json', { v: 1, intro: 'short' });
    const { app, page } = await launch(dir);
    await sleep(300);
    const i = await info(page);
    check('intro short never plays Full on a first launch', i.kind === 'welcome', JSON.stringify(i));
    await app.close();
  });

  await scenario('reduced motion', async (dir) => {
    const { app, page } = await launch(dir, { reduced: true });
    if (!(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches))) {
      // The Chromium switch is not honoured by this Electron: emulate the media feature and start over.
      await sleep(800); // let the first launch finish writing launch-state.json
      await page.emulateMedia({ reducedMotion: 'reduce' });
      fs.rmSync(path.join(dir, 'launch-state.json'), { force: true });
      await page.reload();
      await page.waitForLoadState('domcontentloaded');
    }
    await sleep(300);
    const r = await page.evaluate(() => {
      const props = new Set();
      for (const a of document.getAnimations()) {
        if (!a.effect || !document.querySelector('#intro').contains(a.effect.target)) continue;
        for (const kf of a.effect.getKeyframes()) for (const k of Object.keys(kf)) if (!['offset', 'easing', 'composite', 'computedOffset'].includes(k)) props.add(k);
      }
      return { media: matchMedia('(prefers-reduced-motion: reduce)').matches, props: [...props], kind: document.documentElement.dataset.introKind, ground: !!document.querySelector('.intro-layer') };
    });
    check('reduced motion is on', r.media === true);
    check('reduced intro animates only opacity, no colour steps', r.props.length === 1 && r.props[0] === 'opacity' && !r.ground, JSON.stringify(r));
    await page.screenshot({ path: path.join(frames, 'reduced-0.3s.png') });
    check('reduced Full ends by itself within about 1.6 s', await waitFor(page, () => document.documentElement.dataset.introDone === 'played', 2500));
    await app.close();
  });

  await scenario('tiles', async (dir) => {
    seed(dir, 'launch-state.json', { v: 1, firstRunAt: new Date().toISOString(), lastLaunchAt: new Date(Date.now() - 2 * DAY).toISOString(), launchCount: 2, lastIntro: 'quick' });
    seed(dir, 'profile.json', { v: 1, name: 'Alex', createdAt: new Date().toISOString() });
    const { app, page } = await launch(dir);
    await sleep(4000);
    const hidden = await page.evaluate(() => [...document.querySelectorAll('#home .tile:not(.skel)')].filter((t) => Number(getComputedStyle(t).opacity) < 1).length);
    check('no tile is left hidden after the intro', hidden === 0, hidden + ' hidden');
    await page.screenshot({ path: path.join(frames, 'home-after-intro.png') });
    await app.close();
  });

  const bad = results.filter((r) => !r).length;
  console.log(bad ? 'S4 CHECK FAILED: ' + bad + ' of ' + results.length : 'S4 CHECK OK: ' + results.length + ' checks. Frames in ' + frames);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
