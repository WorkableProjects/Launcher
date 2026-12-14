'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const png = require('../scripts/lib/png');
const { resize, padIcon, to8 } = require('../scripts/lib/resize');
const { ICNS_TYPES, writeIcns, readIcns } = require('../scripts/lib/icns');
const { run } = require('../scripts/build-icons');

const ROOT = path.join(__dirname, '..');
const BRANDING = path.join(ROOT, 'branding');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 's8-icons-'));

// Smooth synthetic image: a rounded-ish opaque square filling the canvas, transparent corners.
function synth(size, bitDepth, chunks = []) {
  const max = bitDepth === 16 ? 65535 : 255;
  const data = new Uint16Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      const corner = x + y < size / 16 || x + (size - 1 - y) < size / 16 || size - 1 - x + y < size / 16 || 2 * size - 2 - x - y < size / 16;
      data[o] = Math.round((x / (size - 1)) * max);
      data[o + 1] = Math.round((y / (size - 1)) * max);
      data[o + 2] = Math.round(0.25 * max);
      data[o + 3] = corner ? 0 : max;
    }
  }
  return { width: size, height: size, bitDepth, data, chunks };
}

const ICC = { type: 'iCCP', data: Buffer.concat([Buffer.from('test\0\0', 'latin1'), zlib.deflateSync(Buffer.from('profile-bytes'))]) };
const CICP = { type: 'cICP', data: Buffer.from([12, 13, 0, 1]) };
const EXIF = { type: 'eXIf', data: Buffer.from('MM\0*\0\0\0\b') };

test('PNG encode then decode is lossless at 8 and 16 bit', () => {
  for (const depth of [8, 16]) {
    const img = synth(33, depth);
    const back = png.decode(png.encode(img));
    assert.equal(back.bitDepth, depth);
    assert.equal(back.width, 33);
    assert.deepEqual(Array.from(back.data), Array.from(img.data));
  }
});

test('PNG colour type 2 decodes with opaque alpha and re-encodes', () => {
  const img = synth(8, 8);
  const rgb = png.decode(png.encode(img, { colorType: 2 }));
  assert.equal(rgb.colorType, 2);
  for (let i = 0; i < 64; i++) {
    assert.equal(rgb.data[i * 4 + 3], 255);
    assert.equal(rgb.data[i * 4], img.data[i * 4]);
  }
});

test('PNG decode handles all five filter types', () => {
  const w = 5;
  const h = 5;
  const bpp = 4;
  const stride = w * bpp;
  const pix = Buffer.alloc(stride * h);
  for (let i = 0; i < pix.length; i++) pix[i] = (i * 37 + (i >> 3) * 11) & 0xff;
  const raw = Buffer.alloc((stride + 1) * h);
  const pa = (a, b, c) => {
    const p = a + b - c;
    const da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
  };
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = y; // filter type = row index 0..4
    for (let x = 0; x < stride; x++) {
      const v = pix[y * stride + x];
      const a = x >= bpp ? pix[y * stride + x - bpp] : 0;
      const b = y ? pix[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y ? pix[(y - 1) * stride + x - bpp] : 0;
      const pred = [0, a, b, (a + b) >> 1, pa(a, b, c)][y];
      raw[y * (stride + 1) + 1 + x] = (v - pred) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const file = Buffer.concat([png.SIGNATURE, mk('IHDR', ihdr), mk('IDAT', zlib.deflateSync(raw)), mk('IEND', Buffer.alloc(0))]);
  const d = png.decode(file);
  assert.deepEqual(Array.from(d.data), Array.from(pix));

  function mk(type, data) {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(png.crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  }
});

test('PNG decode rejects interlaced input and bad files clearly', () => {
  const buf = png.encode(synth(4, 8));
  const inter = Buffer.from(buf);
  inter[8 + 8 + 12] = 1; // interlace byte in IHDR
  // fix CRC of IHDR
  inter.writeUInt32BE(png.crc32(inter.subarray(12, 12 + 4 + 13)), 12 + 4 + 13);
  assert.throws(() => png.decode(inter), /interlaced/);
  assert.throws(() => png.decode(Buffer.from('nope nope nope')), /not a PNG/);
});

test('padding places the square at 100..923 with transparent margins and an opaque centre', () => {
  const src = synth(256, 16, [ICC]);
  // Fully opaque source so the padded square has a hard footprint.
  for (let i = 0; i < src.data.length; i += 4) src.data[i + 3] = 65535;
  const out = padIcon(src);
  assert.equal(out.width, 1024);
  const a = (x, y) => out.data[(y * 1024 + x) * 4 + 3];
  assert.equal(a(0, 0), 0);
  assert.equal(a(99, 512), 0);
  assert.equal(a(924, 512), 0);
  assert.equal(a(512, 99), 0);
  assert.equal(a(512, 924), 0);
  assert.equal(a(100, 512), 65535);
  assert.equal(a(923, 512), 65535);
  assert.equal(a(512, 100), 65535);
  assert.equal(a(512, 923), 65535);
  assert.equal(a(512, 512), 65535);
});

test('resizing keeps colour: a flat colour stays exactly that colour, edges do not darken', () => {
  const flat = { width: 64, height: 64, bitDepth: 16, data: new Uint16Array(64 * 64 * 4), chunks: [] };
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const o = (y * 64 + x) * 4;
      const inside = x >= 8 && x < 56 && y >= 8 && y < 56;
      flat.data.set(inside ? [40000, 20000, 60000, 65535] : [0, 0, 0, 0], o);
    }
  }
  const small = resize(flat, 20, 20);
  for (let i = 0; i < 400; i++) {
    const a = small.data[i * 4 + 3];
    if (a > 0) {
      assert.ok(Math.abs(small.data[i * 4] - 40000) <= 2, 'red ' + small.data[i * 4]);
      assert.ok(Math.abs(small.data[i * 4 + 1] - 20000) <= 2);
      assert.ok(Math.abs(small.data[i * 4 + 2] - 60000) <= 2);
    }
  }
});

test('real branding files: pad keeps colour, profile and geometry', () => {
  for (const name of ['Default', 'Dark', 'Mono']) {
    const src = png.decode(fs.readFileSync(path.join(BRANDING, name + '.png')));
    assert.equal(src.bitDepth, 16);
    const out = padIcon(src);
    const at = (img, x, y) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
    assert.equal(at(out, 5, 5)[3], 0);
    assert.equal(at(out, 512, 90)[3], 0);
    assert.equal(at(out, 512, 512)[3], 65535);
    // Mean RGB of a central 64 px patch: source centre vs output centre.
    const mean = (img, cx, cy) => {
      const m = [0, 0, 0];
      for (let y = cy - 32; y < cy + 32; y++) {
        for (let x = cx - 32; x < cx + 32; x++) for (let c = 0; c < 3; c++) m[c] += img.data[(y * img.width + x) * 4 + c];
      }
      return m.map((v) => v / 4096);
    };
    const ms = mean(src, 512, 512);
    const mo = mean(out, 512, 512);
    for (let c = 0; c < 3; c++) {
      // 0.8x box scale of a 64 px patch maps onto a 51 px patch; allow 2.5 percent of full scale.
      assert.ok(Math.abs(ms[c] - mo[c]) < 65535 * 0.025, name + ' channel ' + c + ' ' + ms[c] + ' vs ' + mo[c]);
    }
  }
});

test('run(): outputs exist, iCCP and cICP are byte-identical, eXIf is dropped, 1024 outputs stay 16-bit', () => {
  const out = tmp();
  const r = run({ out });
  assert.equal(r.rows.length, 3);
  for (const [file, depth] of [['icon.png', 16], ['dock/default.png', 16], ['dock/dark.png', 16], ['dock/mono.png', 16], ['icon-preview/default-16.png', 8]]) {
    const p = path.join(out, file);
    assert.ok(fs.existsSync(p), file);
    const chunks = png.readChunks(fs.readFileSync(p));
    const head = png.readHeader(fs.readFileSync(p));
    assert.equal(head.bitDepth, depth, file);
    assert.ok(!chunks.some((c) => c.type === 'eXIf'), file + ' has eXIf');
    const srcName = file.startsWith('dock/') ? { default: 'Default', dark: 'Dark', mono: 'Mono' }[path.basename(file, '.png')] : 'Default';
    const srcChunks = png.readChunks(fs.readFileSync(path.join(BRANDING, srcName + '.png')));
    for (const t of ['iCCP', 'cICP']) {
      assert.ok(Buffer.from(chunks.find((c) => c.type === t).data).equals(srcChunks.find((c) => c.type === t).data), file + ' ' + t);
    }
  }
  for (const t of ['default', 'dark', 'mono']) {
    for (const s of [16, 32, 128, 512]) assert.ok(fs.existsSync(path.join(out, 'icon-preview', t + '-' + s + '.png')));
  }
  assert.deepEqual(png.readHeader(fs.readFileSync(path.join(out, 'dock/mono.png'))).width, 1024);
});

test('ICNS container: header length and entries parse back with the right sizes', () => {
  const out = tmp();
  run({ out });
  const buf = fs.readFileSync(path.join(out, 'icon.icns'));
  assert.equal(buf.toString('latin1', 0, 4), 'icns');
  assert.equal(buf.readUInt32BE(4), buf.length);
  const entries = readIcns(buf);
  assert.deepEqual(entries.map((e) => e.type), ICNS_TYPES.map((t) => t[0]));
  for (const e of entries) {
    const size = ICNS_TYPES.find((t) => t[0] === e.type)[1];
    const h = png.readHeader(e.png);
    assert.equal(h.width, size, e.type);
    assert.equal(h.height, size, e.type);
    assert.ok(png.readChunks(e.png).some((c) => c.type === 'iCCP'), e.type + ' keeps iCCP');
  }
  const synthEntries = writeIcns([{ type: 'icp4', png: png.encode(synth(16, 8)) }]);
  assert.equal(readIcns(synthEntries).length, 1);
});

test('run(): wrong size, missing file and non-PNG fail with the file name; nothing is resized', () => {
  const dir = tmp();
  for (const n of ['Default', 'Dark', 'Mono']) fs.copyFileSync(path.join(BRANDING, n + '.png'), path.join(dir, n + '.png'));
  // wrong size
  fs.writeFileSync(path.join(dir, 'Dark.png'), png.encode(synth(512, 8)));
  assert.throws(() => run({ branding: dir, out: tmp(), check: true }), (e) => /Dark\.png/.test(e.message) && /1024 x 1024/.test(e.message) && /512 x 512/.test(e.message));
  // missing
  fs.rmSync(path.join(dir, 'Mono.png'));
  fs.writeFileSync(path.join(dir, 'Dark.png'), fs.readFileSync(path.join(BRANDING, 'Dark.png')));
  assert.throws(() => run({ branding: dir, out: tmp() }), /Mono\.png is missing/);
  // not a PNG
  fs.writeFileSync(path.join(dir, 'Mono.png'), 'not a png at all, just text');
  assert.throws(() => run({ branding: dir, out: tmp() }), /Mono\.png/);
});

test('run(): optional files are validated only when present; --check writes nothing', () => {
  const dir = tmp();
  for (const n of ['Default', 'Dark', 'Mono']) fs.copyFileSync(path.join(BRANDING, n + '.png'), path.join(dir, n + '.png'));
  fs.writeFileSync(path.join(dir, 'dmg-background.png'), png.encode(synth(100, 8)));
  assert.throws(() => run({ branding: dir, out: tmp(), check: true }), /dmg-background\.png.*1320 x 800/);
  fs.rmSync(path.join(dir, 'dmg-background.png'));
  fs.mkdirSync(path.join(dir, 'tray'));
  fs.writeFileSync(path.join(dir, 'tray', 'trayTemplate.png'), png.encode(synth(20, 8)));
  assert.throws(() => run({ branding: dir, out: tmp(), check: true }), /trayTemplate\.png.*18 x 18/);
  fs.rmSync(path.join(dir, 'tray'), { recursive: true });
  const out = path.join(tmp(), 'never');
  run({ branding: dir, out, check: true });
  assert.ok(!fs.existsSync(out));
});

test('run(): --no-pad keeps the source geometry; synthetic 8-bit input works end to end', () => {
  const dir = tmp();
  for (const n of ['Default', 'Dark', 'Mono']) fs.writeFileSync(path.join(dir, n + '.png'), png.encode(synth(1024, 8, [ICC, CICP, EXIF])));
  const out = tmp();
  run({ branding: dir, out, noPad: true });
  const d = png.decode(fs.readFileSync(path.join(out, 'dock/default.png')));
  assert.equal(d.bitDepth, 8);
  assert.equal(d.data[3 + (5 * 1024 + 500) * 4], 255); // no margin when not padded
  assert.ok(d.chunks.some((c) => c.type === 'iCCP') && d.chunks.some((c) => c.type === 'cICP'));
  assert.ok(!d.chunks.some((c) => c.type === 'eXIf'));
  const padOut = tmp();
  run({ branding: dir, out: padOut });
  const p = png.decode(fs.readFileSync(path.join(padOut, 'dock/default.png')));
  assert.equal(p.data[3 + (5 * 1024 + 500) * 4], 0);
});

test('to8 maps 16-bit values by v/257', () => {
  const img = { width: 1, height: 1, bitDepth: 16, data: Uint16Array.from([0, 257, 32896, 65535]), chunks: [] };
  assert.deepEqual(Array.from(to8(img).data), [0, 1, 128, 255]);
});

test('run(): a 1320 x 800 dmg-background becomes build/background.png (660 x 400) and background@2x.png', () => {
  const dir = tmp();
  for (const n of ['Default', 'Dark', 'Mono']) fs.copyFileSync(path.join(BRANDING, n + '.png'), path.join(dir, n + '.png'));
  const bg = { width: 1320, height: 800, bitDepth: 8, data: new Uint16Array(1320 * 800 * 4).fill(200), chunks: [] };
  const bgBuf = png.encode(bg, { level: 1 });
  fs.writeFileSync(path.join(dir, 'dmg-background.png'), bgBuf);
  const out = tmp();
  run({ branding: dir, out });
  assert.ok(fs.readFileSync(path.join(out, 'background@2x.png')).equals(bgBuf));
  const h = png.readHeader(fs.readFileSync(path.join(out, 'background.png')));
  assert.equal(h.width, 660);
  assert.equal(h.height, 400);
});
