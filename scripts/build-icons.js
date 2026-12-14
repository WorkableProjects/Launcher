#!/usr/bin/env node
// Icon pipeline (plan 6.4). Scales each branding icon to 824 x 824, centres it on a transparent
// 1024 x 1024 canvas, and writes build/icon.icns, build/icon.png, build/dock/*.png and previews.
// Scale and centre only: no recolouring, no sharpening, no profile conversion. iCCP and cICP are
// copied to every output unchanged; eXIf is dropped. Node built-ins only.
//
//   node scripts/build-icons.js [--check] [--no-pad] [--branding <dir>] [--out <dir>]
//
// Small sizes are made by downscaling the padded 1024 image, so the margin is exactly
// 100/1024 of every size and the geometry has no rounding of its own.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const png = require('./lib/png');
const { resize, padIcon, to8 } = require('./lib/resize');
const { ICNS_TYPES, writeIcns } = require('./lib/icns');

const ROOT = path.join(__dirname, '..');
const REQUIRED = [
  { file: 'Default.png', key: 'default' },
  { file: 'Dark.png', key: 'dark' },
  { file: 'Mono.png', key: 'mono' },
];
const PROFILE_CHUNKS = ['iCCP', 'cICP'];
const PREVIEW_SIZES = [16, 32, 128, 512];

function check(cond, msg) {
  if (!cond) throw new Error(msg);
}

function rel(p) {
  return path.relative(ROOT, p) || p;
}

function readValidated(file, w, h, what) {
  const buf = fs.readFileSync(file);
  let head;
  try {
    head = png.readHeader(buf);
  } catch (e) {
    throw new Error(rel(file) + ': ' + e.message + ' (expected a PNG, ' + w + ' x ' + h + ')', { cause: e });
  }
  check(
    head.width === w && head.height === h,
    rel(file) + ' is ' + head.width + ' x ' + head.height + ', expected exactly ' + w + ' x ' + h + (what ? ' (' + what + ')' : '')
  );
  return buf;
}

// Validates every input. Returns { required: [{ key, file, buf }], optional: [names present] }.
function validate(brandingDir) {
  const required = [];
  for (const r of REQUIRED) {
    const file = path.join(brandingDir, r.file);
    check(fs.existsSync(file), rel(file) + ' is missing; expected a 1024 x 1024 PNG');
    required.push({ key: r.key, file, buf: readValidated(file, 1024, 1024) });
  }
  const optional = [];
  const wmark = path.join(brandingDir, 'w-mark.png');
  if (fs.existsSync(wmark)) {
    const buf = fs.readFileSync(wmark);
    let head;
    try {
      head = png.readHeader(buf);
    } catch (e) {
      throw new Error(rel(wmark) + ': ' + e.message + ' (expected a PNG at least 1024 px wide)', { cause: e });
    }
    check(head.width >= 1024, rel(wmark) + ' is ' + head.width + ' px wide, expected at least 1024');
    optional.push('w-mark.png');
  }
  for (const [name, size] of [['trayTemplate.png', 18], ['trayTemplate@2x.png', 36]]) {
    const file = path.join(brandingDir, 'tray', name);
    if (fs.existsSync(file)) {
      readValidated(file, size, size, 'menu bar icon');
      optional.push('tray/' + name);
    }
  }
  const bg = path.join(brandingDir, 'dmg-background.png');
  if (fs.existsSync(bg)) {
    readValidated(bg, 1320, 800, 'DMG background, 660 x 400 at 2x');
    optional.push('dmg-background.png');
  }
  return { required, optional };
}

function profileChunks(img) {
  return PROFILE_CHUNKS.map((t) => img.chunks.find((c) => c.type === t)).filter(Boolean);
}

function writeFile(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
}

function run(opts = {}) {
  const brandingDir = path.resolve(opts.branding || path.join(ROOT, 'branding'));
  const outDir = path.resolve(opts.out || path.join(ROOT, 'build'));
  const log = opts.log || (() => {});
  const { required, optional } = validate(brandingDir);
  if (opts.check) return { rows: [], optional, outDir, checkOnly: true };

  const rows = [];
  const padded = {};
  for (const r of required) {
    const src = png.decode(r.buf);
    const kept = profileChunks(src);
    const base = { width: src.width, height: src.height, bitDepth: src.bitDepth, data: src.data, chunks: kept };
    padded[r.key] = opts.noPad ? base : padIcon(base);
    padded[r.key].chunks = kept;
    const hasProfile = kept.some((c) => c.type === 'iCCP');
    rows.push({ input: path.basename(r.file), outputs: [], profile: hasProfile });
  }
  const row = (key) => rows[REQUIRED.findIndex((r) => r.key === key)];

  // Runtime Dock images and the electron-builder fallback: 1024, original bit depth.
  for (const r of required) {
    const file = path.join(outDir, 'dock', r.key + '.png');
    writeFile(file, png.encode(padded[r.key]));
    row(r.key).outputs.push('dock/' + r.key + '.png (1024)');
  }
  writeFile(path.join(outDir, 'icon.png'), png.encode(padded.default));
  row('default').outputs.push('icon.png (1024)');

  // Resized copies are made once per size from the padded 1024 image. 8-bit for ICNS and previews.
  const cache = new Map();
  const sized = (key, size) => {
    const k = key + size;
    if (!cache.has(k)) {
      const img = size === 1024 ? padded[key] : resize(padded[key], size, size);
      cache.set(k, { ...to8(img), chunks: padded[key].chunks });
    }
    return cache.get(k);
  };

  const entries = ICNS_TYPES.map(([type, size]) => ({ type, png: png.encode(sized('default', size)) }));
  writeFile(path.join(outDir, 'icon.icns'), writeIcns(entries));
  row('default').outputs.push('icon.icns (' + [...new Set(ICNS_TYPES.map((t) => t[1]))].sort((a, b) => a - b).join(', ') + ')');

  for (const r of required) {
    for (const size of PREVIEW_SIZES) {
      writeFile(path.join(outDir, 'icon-preview', r.key + '-' + size + '.png'), png.encode(sized(r.key, size)));
    }
    row(r.key).outputs.push('icon-preview/' + r.key + '-{' + PREVIEW_SIZES.join(',') + '}.png');
  }

  // DMG background: electron-builder reads build/background.png and build/background@2x.png.
  if (optional.includes('dmg-background.png')) {
    const buf = fs.readFileSync(path.join(brandingDir, 'dmg-background.png'));
    const bg = png.decode(buf);
    const keep = bg.chunks.filter((c) => PROFILE_CHUNKS.includes(c.type));
    writeFile(path.join(outDir, 'background@2x.png'), buf);
    writeFile(
      path.join(outDir, 'background.png'),
      png.encode({ ...resize(bg, 660, 400), chunks: keep })
    );
    rows.push({ input: 'dmg-background.png', outputs: ['background.png (660x400)', 'background@2x.png (1320x800)'], profile: keep.some((c) => c.type === 'iCCP') });
  }

  const summary = [['input', 'outputs', 'profile kept']]
    .concat(rows.map((r) => [r.input, r.outputs.join('; '), r.profile ? 'yes' : 'no']));
  log(opts.noPad ? 'Padding skipped (--no-pad).' : 'Scaled to 824 x 824, centred on 1024 x 1024.');
  log(formatTable(summary));
  return { rows, optional, outDir };
}

function formatTable(rows) {
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  return rows.map((r) => r.map((c, i) => String(c).padEnd(w[i])).join('  ')).join('\n');
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') o.check = true;
    else if (a === '--no-pad') o.noPad = true;
    else if (a === '--branding') o.branding = argv[++i];
    else if (a === '--out') o.out = argv[++i];
    else throw new Error('unknown argument ' + a);
  }
  return o;
}

if (require.main === module) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const r = run({ ...opts, log: console.log });
    if (r.checkOnly) console.log('Inputs OK' + (r.optional.length ? ' (optional present: ' + r.optional.join(', ') + ')' : '') + '.');
    else console.log('Wrote ' + rel(r.outDir) + '/');
  } catch (e) {
    console.error('build-icons: ' + e.message);
    process.exit(1);
  }
}

module.exports = { run, validate, parseArgs };
