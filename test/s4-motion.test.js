'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
const loadMotion = (f) => import(pathToFileURL(path.join(root, 'renderer', 'motion', f)).href);

test('parseMs reads token values', async () => {
  const { parseMs } = await loadMotion('logic.js');
  assert.equal(parseMs('500ms'), 500);
  assert.equal(parseMs(' 0.3s '), 300);
  assert.equal(parseMs('0ms'), 0);
  assert.equal(parseMs('', 45), 45);
  assert.equal(parseMs('calc(1)', 7), 7);
});

test('stagger delay is 45 ms apart and capped', async () => {
  const { staggerDelay } = await loadMotion('logic.js');
  assert.equal(staggerDelay(0, 45), 0);
  assert.equal(staggerDelay(3, 45), 135);
  assert.equal(staggerDelay(40, 45), 12 * 45);
  assert.equal(staggerDelay(5, 0), 0); // reduced motion: no stagger
});

test('grow transform maps the target box back onto the tile', async () => {
  const { growTransform, validRect } = await loadMotion('logic.js');
  const t = growTransform({ x: 100, y: 200, width: 300, height: 184 }, { x: 0, y: 40, width: 1000, height: 800 });
  assert.equal(t.start, 'translate(100px, 160px) scale(0.3, 0.23)');
  assert.equal(t.end, 'translate(0, 0) scale(1, 1)');
  assert.equal(validRect({ x: 1, y: 2, width: 3, height: 4 }), true);
  assert.equal(validRect({ x: 1, y: 2, width: 0, height: 4 }), false);
  assert.equal(validRect(null), false);
  assert.equal(validRect({ x: 'a', y: 2, width: 3, height: 4 }), false);
});

// Every duration in the CSS this section touches comes from a --dur-* token (or is zero).
const CSS = [
  'renderer/home/home.css',
  'renderer/settings/settings.css',
  'renderer/data/data.css',
  'renderer/tabs/tabs.css',
  'renderer/shell/shell.css',
  'renderer/intro/intro.css',
  'renderer/motion/motion.css',
];

test('no raw durations in the CSS files (tokens only)', () => {
  for (const file of CSS) {
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const raw = [...css.matchAll(/(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g)].filter((m) => parseFloat(m[1]) !== 0);
    assert.deepEqual(raw.map((m) => m[0]), [], file + ' has raw durations');
  }
});

test('one easing: no ease keywords or ad-hoc curves in transitions and animations', () => {
  for (const file of CSS) {
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const decls = css.match(/\b(?:transition|animation)\s*:[^;{}]*/g) || [];
    for (const d of decls) {
      if (/\bnone\b/.test(d)) continue;
      assert.ok(!/ease-in|ease-out|ease-in-out|cubic-bezier|\blinear\b|\bease\b(?!\))/.test(d.replace(/var\(--ease\)/g, '')), file + ': ' + d);
    }
  }
});

test('the skeleton pulse stops under reduced motion', () => {
  const css = fs.readFileSync(path.join(root, 'renderer/home/home.css'), 'utf8');
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{[^}]*\.tile\.skel \{ animation: none;/);
});

test('motion CSS animates only transform, opacity and clip-path in keyframes', () => {
  for (const file of CSS) {
    const css = fs.readFileSync(path.join(root, file), 'utf8');
    for (const block of css.match(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})+[^{}]*\}/g) || []) {
      const props = [...block.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) assert.ok(['transform', 'opacity', 'clip-path'].includes(p), file + ' keyframes animate ' + p);
    }
  }
});
