// FLIP helpers (S4). Not wired yet: the tab strip's JS belongs to S1 (see the hook in the S4 report).
//
//   flip(container, mutate)   records each child's position, runs mutate() (which adds, removes or
//                             reorders children), then slides the survivors from where they were.
//   fadeOut(el)               fades a node out over --dur-press, resolves when it is done.
//
// Only transform and opacity animate. Under reduced motion both do nothing but resolve.

function reduced() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function tokenMs(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = /^(-?[\d.]+)(ms|s)$/.exec(v);
  return m ? parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1) : fallback;
}

function ease() {
  return getComputedStyle(document.documentElement).getPropertyValue('--ease').trim() || 'cubic-bezier(.2, .8, .2, 1)';
}

export function flip(container, mutate) {
  const before = new Map();
  for (const child of container.children) before.set(child, child.getBoundingClientRect());
  const result = mutate();
  if (reduced()) return result;
  const duration = tokenMs('--dur-tab', 300);
  for (const child of container.children) {
    const was = before.get(child);
    if (!was) continue;
    const now = child.getBoundingClientRect();
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    if (!dx && !dy) continue;
    child.animate([{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'translate(0, 0)' }], { duration, easing: ease() });
  }
  return result;
}

export function fadeOut(el) {
  if (reduced()) return Promise.resolve();
  const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: tokenMs('--dur-press', 120), easing: ease(), fill: 'forwards' });
  return a.finished.then(() => {}, () => {});
}
