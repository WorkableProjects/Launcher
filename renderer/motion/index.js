// Motion layer (S4): tile stagger on first Home render, the tab-open grow from the clicked tile.
// Hover, press and theme fades are CSS in each section's stylesheet. Only transform and opacity animate.
//
// Listens: home:ready, intro:done, tab:opening. Emits nothing.
import { parseMs, staggerDelay, validRect, growTransform } from './logic.js';

const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const ease = () => token('--ease') || 'cubic-bezier(.2, .8, .2, 1)';

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/motion/motion.css';
  document.head.append(link);
}

const realTiles = () => [...document.querySelectorAll('#home .tile:not(.skel)')];

function staggerIn(tiles) {
  const duration = parseMs(token('--dur-enter'), 500);
  const step = parseMs(token('--stagger'), 45);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = reduced ? { opacity: 0 } : { opacity: 0, transform: 'translateY(8px)' };
  const to = reduced ? { opacity: 1 } : { opacity: 1, transform: 'translateY(0)' };
  tiles.forEach((tile, i) => {
    try {
      // fill: backwards holds the hidden state through the delay; nothing is held afterwards.
      tile.animate([from, to], { duration, delay: staggerDelay(i, step), easing: ease(), fill: 'backwards' });
    } catch (e) {
      console.error('[motion] stagger', e);
      for (const a of tile.getAnimations()) a.cancel();
    }
  });
}

export function mount(ctx) {
  const { api, bus } = ctx;
  // Subscribe before anything else: sibling modules emit while they mount.
  let introDone = false;
  let homeReady = false;
  let staggered = false;
  let watcher = null;

  const tryStagger = () => {
    if (staggered || !introDone || !homeReady) return;
    const tiles = realTiles();
    if (tiles.length) {
      staggered = true;
      if (watcher) watcher.disconnect();
      staggerIn(tiles);
      return;
    }
    // First run: the tiles arrive after the name step. Stagger them when they first show up.
    if (!watcher) {
      watcher = new MutationObserver(tryStagger);
      watcher.observe(document.getElementById('home') || document.body, { childList: true, subtree: true });
    }
  };

  bus.on('intro:done', () => {
    introDone = true;
    tryStagger();
  });
  bus.on('home:ready', () => {
    homeReady = true;
    tryStagger();
  });
  bus.on('tab:opening', (p) => {
    grow(api, p).catch((e) => console.error('[motion] grow', e));
  });

  loadCss();
}

async function grow(api, { repo, fromRect } = {}) {
  const duration = parseMs(token('--dur-tab'), 300);
  if (!duration || !validRect(fromRect)) return; // reduced motion, or no starting point
  const view = document.getElementById('view');
  if (!view) return;
  // An already open tab is shown at once by main, so there is nothing to grow into.
  try {
    const snap = await api.tabs.list();
    if (snap && snap.tabs.some((t) => t.repo === repo)) return;
  } catch {
    return;
  }
  const to = view.getBoundingClientRect();
  const box = document.createElement('div');
  box.className = 'motion-grow';
  box.style.left = to.left + 'px';
  box.style.top = to.top + 'px';
  box.style.width = to.width + 'px';
  box.style.height = to.height + 'px';
  document.body.append(box);
  const t = growTransform(fromRect, { x: to.left, y: to.top, width: to.width, height: to.height });
  const a = box.animate([{ transform: t.start }, { transform: t.end }], { duration, easing: ease(), fill: 'both' });
  const remove = () => box.remove();
  a.finished.then(remove, remove);
  setTimeout(remove, duration + 200);
}
