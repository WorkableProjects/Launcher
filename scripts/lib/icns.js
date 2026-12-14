// ICNS container writer and reader (PNG payloads).
'use strict';

// type -> pixel size
const ICNS_TYPES = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32], // 16 @2x
  ['ic12', 64], // 32 @2x
  ['ic13', 256], // 128 @2x
  ['ic14', 512], // 256 @2x
];

// entries: [{ type, png: Buffer }]
function writeIcns(entries) {
  const total = 8 + entries.reduce((n, e) => n + 8 + e.png.length, 0);
  const out = Buffer.alloc(total);
  out.write('icns', 0, 'latin1');
  out.writeUInt32BE(total, 4);
  let o = 8;
  for (const e of entries) {
    out.write(e.type, o, 'latin1');
    out.writeUInt32BE(8 + e.png.length, o + 4);
    e.png.copy(out, o + 8);
    o += 8 + e.png.length;
  }
  return out;
}

function readIcns(buf) {
  if (buf.length < 8 || buf.toString('latin1', 0, 4) !== 'icns') throw new Error('not an ICNS file');
  if (buf.readUInt32BE(4) !== buf.length) throw new Error('ICNS header length does not match the file');
  const entries = [];
  let o = 8;
  while (o < buf.length) {
    const len = buf.readUInt32BE(o + 4);
    if (len < 8 || o + len > buf.length) throw new Error('ICNS entry has a bad length');
    entries.push({ type: buf.toString('latin1', o, o + 4), png: buf.subarray(o + 8, o + len) });
    o += len;
  }
  return entries;
}

module.exports = { ICNS_TYPES, writeIcns, readIcns };
