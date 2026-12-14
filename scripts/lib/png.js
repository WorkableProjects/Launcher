// Minimal PNG decode and encode on Node's zlib only (no dependencies).
// Decode: colour type 2 (RGB) and 6 (RGBA), bit depth 8 and 16, non-interlaced, all five filters.
// Pixels are returned as RGBA samples in a Uint16Array at the file's own depth (0..255 or 0..65535).
'use strict';

const zlib = require('node:zlib');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function isPng(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 8 && buf.subarray(0, 8).equals(SIGNATURE);
}

// Split a PNG into its chunks: [{ type, data }]. Checks the signature and every CRC.
function readChunks(buf) {
  if (!isPng(buf)) throw new Error('not a PNG file (bad signature)');
  const chunks = [];
  let o = 8;
  while (o + 12 <= buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString('latin1', o + 4, o + 8);
    if (o + 12 + len > buf.length) throw new Error('PNG is truncated in chunk ' + type);
    const data = buf.subarray(o + 8, o + 8 + len);
    const crc = buf.readUInt32BE(o + 8 + len);
    if (crc32(buf.subarray(o + 4, o + 8 + len)) !== crc) throw new Error('PNG chunk ' + type + ' has a bad CRC');
    chunks.push({ type, data });
    o += 12 + len;
    if (type === 'IEND') break;
  }
  if (!chunks.length || chunks[0].type !== 'IHDR') throw new Error('PNG has no IHDR chunk first');
  return chunks;
}

// Header only: cheap size check that does not inflate the pixels.
function readHeader(buf) {
  const first = readChunks(buf.subarray(0, Math.min(buf.length, 8 + 25)))[0];
  const d = first.data;
  return {
    width: d.readUInt32BE(0),
    height: d.readUInt32BE(4),
    bitDepth: d[8],
    colorType: d[9],
    interlace: d[12],
  };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function unfilter(raw, width, height, bpp, stride) {
  const out = Buffer.alloc(stride * height);
  let r = 0;
  for (let y = 0; y < height; y++) {
    const ft = raw[r++];
    const row = y * stride;
    const prev = row - stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[r++];
      const a = x >= bpp ? out[row + x - bpp] : 0;
      const b = y > 0 ? out[prev + x] : 0;
      const c = x >= bpp && y > 0 ? out[prev + x - bpp] : 0;
      let add;
      switch (ft) {
        case 0: add = 0; break;
        case 1: add = a; break;
        case 2: add = b; break;
        case 3: add = (a + b) >> 1; break;
        case 4: add = paeth(a, b, c); break;
        default: throw new Error('PNG has an invalid filter type ' + ft + ' on row ' + y);
      }
      out[row + x] = (v + add) & 0xff;
    }
  }
  return out;
}

function decode(buf) {
  const chunks = readChunks(buf);
  const h = chunks[0].data;
  const width = h.readUInt32BE(0);
  const height = h.readUInt32BE(4);
  const bitDepth = h[8];
  const colorType = h[9];
  const interlace = h[12];
  if (interlace !== 0) throw new Error('interlaced PNG is not supported (re-export without interlacing)');
  if (colorType !== 6 && colorType !== 2) throw new Error('unsupported PNG colour type ' + colorType + ' (need 2 or 6)');
  if (bitDepth !== 8 && bitDepth !== 16) throw new Error('unsupported PNG bit depth ' + bitDepth + ' (need 8 or 16)');
  if (!width || !height) throw new Error('PNG has a zero dimension');

  const channels = colorType === 6 ? 4 : 3;
  const bytesPer = bitDepth / 8;
  const bpp = channels * bytesPer;
  const stride = width * bpp;
  const idat = Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data));
  const raw = zlib.inflateSync(idat);
  if (raw.length !== (stride + 1) * height) throw new Error('PNG pixel data has the wrong length');
  const px = unfilter(raw, width, height, bpp, stride);

  const max = bitDepth === 16 ? 65535 : 255;
  const data = new Uint16Array(width * height * 4);
  const n = width * height;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 4; c++) {
      if (c < channels) {
        const o = (i * channels + c) * bytesPer;
        data[i * 4 + c] = bitDepth === 16 ? (px[o] << 8) | px[o + 1] : px[o];
      } else {
        data[i * 4 + c] = max;
      }
    }
  }
  return {
    width,
    height,
    bitDepth,
    colorType,
    data,
    chunks: chunks.filter((c) => c.type !== 'IHDR' && c.type !== 'IDAT' && c.type !== 'IEND'),
  };
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

// Choose, per row, the filter with the smallest sum of absolute values (the usual heuristic).
function filterRows(px, height, stride, bpp) {
  const out = Buffer.alloc((stride + 1) * height);
  const cand = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    const prev = row - stride;
    for (let x = 0; x < stride; x++) {
      const v = px[row + x];
      const a = x >= bpp ? px[row + x - bpp] : 0;
      const b = y > 0 ? px[prev + x] : 0;
      const c = x >= bpp && y > 0 ? px[prev + x - bpp] : 0;
      cand[0][x] = v;
      cand[1][x] = (v - a) & 0xff;
      cand[2][x] = (v - b) & 0xff;
      cand[3][x] = (v - ((a + b) >> 1)) & 0xff;
      cand[4][x] = (v - paeth(a, b, c)) & 0xff;
    }
    let best = 0;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      let s = 0;
      for (let x = 0; x < stride; x++) {
        const v = cand[f][x];
        s += v < 128 ? v : 256 - v;
      }
      if (s < bestSum) {
        bestSum = s;
        best = f;
      }
    }
    out[y * (stride + 1)] = best;
    cand[best].copy(out, y * (stride + 1) + 1);
  }
  return out;
}

// img: { width, height, bitDepth (8|16), data: Uint16Array RGBA, chunks?: [{type,data}] (written after IHDR) }
// opts.colorType: 6 (default) or 2 (alpha dropped).
function encode(img, opts = {}) {
  const colorType = opts.colorType || 6;
  const { width, height, bitDepth } = img;
  const channels = colorType === 6 ? 4 : 3;
  const bytesPer = bitDepth / 8;
  const bpp = channels * bytesPer;
  const stride = width * bpp;
  const px = Buffer.alloc(stride * height);
  const n = width * height;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < channels; c++) {
      const v = img.data[i * 4 + c];
      const o = (i * channels + c) * bytesPer;
      if (bitDepth === 16) {
        px[o] = v >> 8;
        px[o + 1] = v & 0xff;
      } else {
        px[o] = v;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  const idat = zlib.deflateSync(filterRows(px, height, stride, bpp), { level: opts.level || 6 });
  const parts = [SIGNATURE, chunk('IHDR', ihdr)];
  for (const c of img.chunks || []) parts.push(chunk(c.type, c.data));
  parts.push(chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

module.exports = { SIGNATURE, crc32, isPng, readChunks, readHeader, decode, encode };
