'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const R = (...p) => import(pathToFileURL(path.join(__dirname, '..', 'renderer', ...p)).href);

test('fuzzy: a prefix highlights the first characters', async () => {
  const { fuzzy } = await R('palette', 'match.js');
  assert.deepEqual(fuzzy('che', 'Chemistry Works').indices, [0, 1, 2]);
});

test('fuzzy: a word start highlights that word', async () => {
  const { fuzzy } = await R('palette', 'match.js');
  assert.deepEqual(fuzzy('wor', 'Chemistry Works').indices, [10, 11, 12]);
});

test('fuzzy: a substring highlights one contiguous run', async () => {
  const { fuzzy } = await R('palette', 'match.js');
  assert.deepEqual(fuzzy('emis', 'Chemistry Works').indices, [2, 3, 4, 5]);
});

test('fuzzy: a subsequence picks one index per letter, in order, preferring word starts', async () => {
  const { fuzzy } = await R('palette', 'match.js');
  const m = fuzzy('cw', 'Chemistry Works');
  assert.deepEqual(m.indices, [0, 10]);
  const spread = fuzzy('cwk', 'Chemistry Works');
  assert.equal(spread.indices.length, 3);
  assert.ok(spread.indices.every((v, i, a) => i === 0 || v > a[i - 1]));
});

test('fuzzy: no match is null, an empty query matches everything with no highlight', async () => {
  const { fuzzy } = await R('palette', 'match.js');
  assert.equal(fuzzy('xyz', 'Chemistry Works'), null);
  assert.deepEqual(fuzzy('', 'Chemistry Works'), { score: 0, indices: [] });
});

test('fuzzy: score agrees with score() and is case-insensitive', async () => {
  const { fuzzy, score } = await R('palette', 'match.js');
  assert.equal(fuzzy('CHEM', 'chemistry').score, score('CHEM', 'chemistry'));
  assert.deepEqual(fuzzy('CHEM', 'chemistry').indices, [0, 1, 2, 3]);
});

test('segments: runs alternate between plain and highlighted text', async () => {
  const { segments } = await R('palette', 'match.js');
  assert.deepEqual(segments('Notes', [0, 1]), [{ text: 'No', hit: true }, { text: 'tes', hit: false }]);
  assert.deepEqual(segments('abc', []), [{ text: 'abc', hit: false }]);
  assert.deepEqual(segments('', [0]), []);
});
