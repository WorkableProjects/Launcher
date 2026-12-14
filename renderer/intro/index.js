// Intro (S4): the overlay in #intro. Plays Full, Welcome back or Quick (or nothing), skips on
// any key, click or Esc, and emits intro:start and intro:done (exactly once per launch).
// The app keeps loading underneath: nothing here waits for the animation except itself.
import { chooseIntro, nextLaunchState, normalizeSetting, greetingLine, wipePolygon, exitTransform, daypart as daypartFor } from './logic.js';
import { FULL, WELCOME, QUICK, REDUCED, STEP_FADE_MS, STEP_EVERY_MS, SKIP_FADE_MS, MARK_SIZE, TEXT_RISE_PX } from './timings.js';

const THEME_ORDER = ['light', 'cyan', 'pink', 'dark'];
const WIPE_FROM = wipePolygon(0);
const WIPE_TO = wipePolygon(200);

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/intro/intro.css';
  document.head.append(link);
}

// Main reports which optional branding files exist (app:info), so no 404 probe shows in the console.
async function pickMark(api) {
  const info = await api.app.info().catch(() => null);
  return info && info.branding && info.branding.wMark ? '/branding/w-mark.png' : '/branding/Default.png';
}

// The four theme surfaces, read from the tokens through a hidden probe element.
function themeSurfaces() {
  const probe = document.createElement('div');
  probe.hidden = true;
  document.body.append(probe);
  const out = THEME_ORDER.map((t) => {
    probe.dataset.theme = t;
    return getComputedStyle(probe).getPropertyValue('--surface').trim();
  });
  probe.remove();
  return out;
}

const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

async function readJson(api, file) {
  try {
    return await api.store.read(file);
  } catch {
    return null;
  }
}

// Native tab views sit above the DOM, so Home is made active at the very start of mount, before
// any await, while the active app tab id is read. Resolves to that id (null when Home was active).
function stepBackToHome(api) {
  if (!api.tabs || !api.tabs.list || !api.tabs.activate) return Promise.resolve(null);
  const remembered = Promise.resolve(api.tabs.list()).then(
    (snap) => (snap && snap.activeId && snap.activeId !== 'home' ? snap.activeId : null),
    () => null,
  );
  Promise.resolve(api.tabs.activate('home')).catch(() => {});
  return remembered;
}

async function restoreTab(api, id) {
  if (!id) return;
  try {
    const snap = await api.tabs.list();
    if (snap && snap.activeId === 'home' && snap.tabs.some((t) => t.id === id)) await api.tabs.activate(id);
  } catch {
    // nothing to restore
  }
}

export async function mount(ctx) {
  const { api, bus, slot } = ctx;
  let doneSent = false;
  let previewing = false;
  const sendDone = (skipped) => {
    if (doneSent) return;
    doneSent = true;
    performance.mark('launcher:intro-done');
    try {
      // Read by scripts/check-s4.js.
      const d = document.documentElement.dataset;
      d.introDone = skipped ? 'skipped' : 'played';
      d.introDoneCount = String((Number(d.introDoneCount) || 0) + 1);
      bus.emit('intro:done', { skipped: !!skipped });
    } catch (e) {
      console.error('[intro] intro:done', e);
    }
  };

  bus.on('intro:preview', () => {
    if (previewing) return;
    previewing = true;
    const rem = stepBackToHome(api);
    play(ctx, 'full', () => {}, rem)
      .catch((e) => console.error('[intro] preview failed', e))
      .finally(() => {
        previewing = false;
      });
  });

  const remembered = stepBackToHome(api);
  let kind;
  try {
    loadCss();
    const [state, settings] = await Promise.all([readJson(api, 'launch-state.json'), readJson(api, 'settings.json')]);
    const now = Date.now();
    kind = chooseIntro({ state, setting: normalizeSetting(settings && settings.intro), now });
    api.store.write('launch-state.json', nextLaunchState(state, kind, now)).catch((e) => console.warn('[intro] launch-state not saved', e));
    document.documentElement.dataset.introKind = kind;
    if (kind === 'none') {
      // Let sibling modules finish subscribing (they mount in parallel) before the event goes out.
      await restoreTab(api, await remembered);
      await new Promise((r) => setTimeout(r, 0));
      sendDone(false);
      return;
    }
  } catch (e) {
    console.error('[intro] could not start', e);
    await restoreTab(api, await remembered);
    sendDone(true);
    return;
  }

  // Play in the background: mount() returns now so readiness never waits for the intro.
  play(ctx, kind, sendDone, remembered).catch((e) => {
    console.error('[intro] failed', e);
    slot.replaceChildren();
    remembered.then((id) => restoreTab(api, id));
    sendDone(true);
  });
}

async function play({ api, bus, slot }, kind, sendDone, remembered) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = cssVar('--ease', 'cubic-bezier(.2, .8, .2, 1)');
  const rememberedTab = await remembered;

  /* ---------- Build the overlay (opaque from the first frame) ---------- */
  const root = document.createElement('div');
  root.className = 'intro-root';
  const hour = new Date().getHours();
  const daypart = daypartFor(hour);
  root.dataset.daypart = daypart;
  document.documentElement.dataset.introDaypart = daypart;
  root.setAttribute('role', 'presentation');
  const ground = document.createElement('div');
  ground.className = 'intro-ground';
  const lockup = document.createElement('div');
  lockup.className = 'intro-lockup';
  const img = document.createElement('img');
  img.className = 'intro-mark';
  img.alt = '';
  const size = MARK_SIZE[kind];
  img.style.width = size + 'px';
  img.style.height = size + 'px';
  lockup.append(img);
  root.append(ground, lockup);
  slot.replaceChildren(root);
  bus.emit('intro:start', {});

  const anims = [];
  let ended = false;
  let skipped = false;
  let doneTimer = 0;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(doneTimer);
    for (const a of anims) a.cancel();
    lockup.style.willChange = 'auto';
    img.style.willChange = 'auto';
    slot.replaceChildren();
    restoreTab(api, rememberedTab);
  };
  const detach = () => {
    window.removeEventListener('keydown', onSkip, true);
    window.removeEventListener('pointerdown', onSkip, true);
  };
  // Intro is over for the rest of the app: Home may take focus, the overlay only fades.
  const finish = (wasSkipped) => {
    if (ended) return;
    ended = true;
    clearTimeout(doneTimer);
    detach();
    root.style.pointerEvents = 'none';
    sendDone(wasSkipped);
  };
  function onSkip() {
    if (ended) return;
    skipped = true;
    // Freeze whatever is playing and fade the whole overlay quickly.
    for (const a of anims) {
      try {
        a.pause();
      } catch {
        // already finished
      }
    }
    const current = Number(getComputedStyle(root).opacity);
    const fade = root.animate([{ opacity: Number.isFinite(current) ? current : 1 }, { opacity: 0 }], { duration: SKIP_FADE_MS, easing: ease, fill: 'both' });
    fade.finished.then(cleanup, cleanup);
    finish(true);
  }
  window.addEventListener('keydown', onSkip, true);
  window.addEventListener('pointerdown', onSkip, true);

  // The mark: Plan 6.2. w-mark.png when it exists, else the app icon. One image, never redrawn.
  img.src = await pickMark(api);
  await Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
  if (kind === 'full' || kind === 'welcome') {
    await Promise.race([document.fonts.load('700 48px "Space Grotesk"').catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
  }
  if (ended) return;
  // The mark stays hidden (intro.css) until its first animation is attached: no flash of the full mark.
  root.classList.add('is-playing');

  const anim = (el, frames, start, dur, easing = ease) => {
    const a = el.animate(frames, { duration: dur, delay: start, easing, fill: 'both' });
    anims.push(a);
    return a;
  };
  // The sky: one element between the ground and the lockup, one authored moment per daypart.
  const addSky = () => {
    const sky = document.createElement('div');
    sky.className = 'intro-sky';
    root.insertBefore(sky, lockup);
    return sky;
  };
  const SKY_FRAMES = {
    morning: [{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(62% 0 0 0)' }], // a horizon rises from the bottom edge
    afternoon: [
      { clipPath: 'inset(0 100% 0 0)', offset: 0 },
      { clipPath: 'inset(0 0 0 0)', offset: 0.5 },
      { clipPath: 'inset(0 0 0 100%)', offset: 1 },
    ], // a sweep crosses left to right and clears off the right
    evening: [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 62% 0)' }], // a band settles from the top edge
    night: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], // one hairline draws out from the centre
  };
  const playSky = ([from, to]) => {
    const sky = addSky();
    if (daypart === 'night') {
      // Under the lockup, whatever the lockup holds.
      const base = root.getBoundingClientRect();
      sky.style.top = Math.round(lockup.getBoundingClientRect().bottom - base.top + 24) + 'px';
    }
    return { sky, a: anim(sky, SKY_FRAMES[daypart], from, to - from) };
  };
  const MARK_FRAMES = {
    morning: [{ opacity: 0, transform: 'translateY(12px)', filter: 'blur(8px)' }, { opacity: 1, transform: 'translateY(0)', filter: 'blur(0)' }],
    afternoon: [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'scale(1)' }],
    evening: [{ opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'blur(0)' }],
    night: [{ opacity: 0, filter: 'blur(12px)' }, { opacity: 1, filter: 'blur(0)' }],
  };
  const rise = (el, [from, to]) =>
    anim(el, [{ opacity: 0, transform: 'translateY(' + TEXT_RISE_PX + 'px)' }, { opacity: 1, transform: 'translateY(0)' }], from, to - from);

  // Where the lockup travels: the tab strip, just past the traffic lights.
  const exitTo = () => {
    const strip = document.getElementById('tabstrip');
    const r = strip ? strip.getBoundingClientRect() : { left: 0, top: 0, height: 40 };
    const padLeft = strip ? parseFloat(getComputedStyle(strip).paddingLeft) || 78 : 78;
    return { x: r.left + padLeft + 16, y: r.top + r.height / 2 };
  };
  const exitFrames = (scale) => {
    const from = lockup.getBoundingClientRect();
    const { dx, dy } = exitTransform(from, exitTo(), scale);
    return [
      { opacity: 1, transform: 'translate(0, 0) scale(1)' },
      { opacity: 0, transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(' + scale + ')' },
    ];
  };
  const fadeRoot = (start, dur) => {
    const a = anim(root, [{ opacity: 1 }, { opacity: 0 }], start, dur);
    a.finished.then(() => {
      if (!skipped) cleanup();
    }, () => {});
    return a;
  };

  /* ---------- Reduced motion: fade in, hold, fade out ---------- */
  if (reduced) {
    const f = REDUCED.fadeMs;
    const hold = REDUCED.hold[kind];
    const tint = addSky();
    tint.classList.add('is-tint');
    anim(tint, [{ opacity: 0 }, { opacity: Number(getComputedStyle(tint).opacity) || 0.12 }], 0, f, 'linear');
    anim(lockup, [{ opacity: 0 }, { opacity: 1 }], 0, f, 'linear');
    anim(lockup, [{ opacity: 1 }, { opacity: 0 }], f + hold, f, 'linear');
    fadeRoot(f + hold, f);
    doneTimer = setTimeout(() => finish(false), f + hold);
    return;
  }

  /* ---------- Sequences ---------- */
  if (kind === 'quick') {
    const q = QUICK;
    lockup.classList.add('is-column');
    const greeting = await addGreeting();
    if (ended) return;
    playSky(q.sky);
    const markIn = daypart === 'night' ? q.nightFadeUp : q.fadeUp;
    anim(img, MARK_FRAMES[daypart], markIn[0], markIn[1] - markIn[0]);
    rise(greeting, q.greeting);
    anim(lockup, exitFrames(0.3), q.exitStart, q.exitMove);
    fadeRoot(q.fadeStart, q.fadeMs);
    doneTimer = setTimeout(() => finish(false), q.fadeStart);
    return;
  }

  if (kind === 'welcome') {
    const w = WELCOME;
    lockup.classList.add('is-column');
    const greeting = await addGreeting();
    if (ended) return;
    playSky(w.sky);
    anim(img, [{ clipPath: WIPE_FROM }, { clipPath: WIPE_TO }], w.wipe[0], w.wipe[1] - w.wipe[0], 'linear');
    rise(greeting, w.greeting);
    anim(lockup, exitFrames(0.2), w.exitStart, w.exitMove);
    fadeRoot(w.fadeStart, w.fadeMs);
    doneTimer = setTimeout(() => finish(false), w.fadeStart);
    return;
  }

  // Full
  const f = FULL;
  const { sky } = playSky(f.sky);
  anim(sky, [{ opacity: 1 }, { opacity: 0 }], f.skyOut[0], f.skyOut[1] - f.skyOut[0], 'linear');
  const surfaces = themeSurfaces();
  const landing = getComputedStyle(root).getPropertyValue('--surface').trim() || surfaces[0];
  [...surfaces, landing].forEach((color, i) => {
    const layer = document.createElement('div');
    layer.className = 'intro-layer';
    layer.style.background = color;
    ground.append(layer);
    anim(layer, [{ opacity: 0 }, { opacity: 1 }], f.steps[0] + i * STEP_EVERY_MS, STEP_FADE_MS, 'linear');
  });

  const text = document.createElement('div');
  text.className = 'intro-text';
  const name = document.createElement('p');
  name.className = 'intro-name';
  name.textContent = 'Itz Workable';
  const tagline = document.createElement('p');
  tagline.className = 'intro-tagline';
  tagline.textContent = 'It works.';
  text.append(name, tagline);
  lockup.append(text);

  // The mark starts alone at the centre; the text then sets in beside it.
  const shift = Math.round((text.offsetWidth + parseFloat(getComputedStyle(lockup).columnGap || '0')) / 2);
  anim(img, [{ clipPath: WIPE_FROM, transform: 'translateX(' + shift + 'px)' }, { clipPath: WIPE_TO, transform: 'translateX(' + shift + 'px)' }], f.wipe[0], f.wipe[1] - f.wipe[0], 'linear');
  anim(img, [{ transform: 'translateX(' + shift + 'px)' }, { transform: 'translateX(0)' }], f.name[0], f.name[1] - f.name[0]);
  rise(name, f.name);
  rise(tagline, f.tagline);
  anim(lockup, exitFrames(0.2), f.exitStart, f.exitMove);
  fadeRoot(f.fadeStart, f.fadeMs);
  doneTimer = setTimeout(() => finish(false), f.fadeStart);

  async function addGreeting() {
    const profile = await readJson(api, 'profile.json');
    const p = document.createElement('p');
    p.className = 'intro-greeting';
    p.textContent = greetingLine(profile && profile.name, hour);
    lockup.append(p);
    return p;
  }
}
