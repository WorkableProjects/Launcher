// Image operations for the icon pipeline: area-average downscale on premultiplied alpha,
// centring on a transparent canvas, and bit depth reduction. Nothing here changes colour.
'use strict';

// Separable box filter over the exact (fractional) source footprint of every output pixel.
// Colour is averaged as premultiplied alpha so transparent edges do not darken.
function resize(img, dw, dh) {
  const { width: sw, height: sh, bitDepth } = img;
  const max = bitDepth === 16 ? 65535 : 255;
  // premultiply into floats
  const src = new Float64Array(sw * sh * 4);
  for (let i = 0; i < sw * sh; i++) {
    const a = img.data[i * 4 + 3] / max;
    src[i * 4] = img.data[i * 4] * a;
    src[i * 4 + 1] = img.data[i * 4 + 1] * a;
    src[i * 4 + 2] = img.data[i * 4 + 2] * a;
    src[i * 4 + 3] = img.data[i * 4 + 3];
  }
  const tmp = new Float64Array(dw * sh * 4);
  const sx = sw / dw;
  for (let x = 0; x < dw; x++) {
    const a0 = x * sx;
    const a1 = a0 + sx;
    for (let y = 0; y < sh; y++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = Math.floor(a0); k < Math.min(sw, Math.ceil(a1)); k++) {
        const w = Math.min(a1, k + 1) - Math.max(a0, k);
        const o = (y * sw + k) * 4;
        r += src[o] * w;
        g += src[o + 1] * w;
        b += src[o + 2] * w;
        a += src[o + 3] * w;
      }
      const t = (y * dw + x) * 4;
      tmp[t] = r / sx;
      tmp[t + 1] = g / sx;
      tmp[t + 2] = b / sx;
      tmp[t + 3] = a / sx;
    }
  }
  const out = new Uint16Array(dw * dh * 4);
  const sy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const a0 = y * sy;
    const a1 = a0 + sy;
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = Math.floor(a0); k < Math.min(sh, Math.ceil(a1)); k++) {
        const w = Math.min(a1, k + 1) - Math.max(a0, k);
        const o = (k * dw + x) * 4;
        r += tmp[o] * w;
        g += tmp[o + 1] * w;
        b += tmp[o + 2] * w;
        a += tmp[o + 3] * w;
      }
      r /= sy; g /= sy; b /= sy; a /= sy;
      const o = (y * dw + x) * 4;
      const alpha = a / max;
      if (alpha > 0) {
        out[o] = clamp(Math.round(r / alpha), max);
        out[o + 1] = clamp(Math.round(g / alpha), max);
        out[o + 2] = clamp(Math.round(b / alpha), max);
      }
      out[o + 3] = clamp(Math.round(a), max);
    }
  }
  return { width: dw, height: dh, bitDepth, data: out, chunks: img.chunks };
}

function clamp(v, max) {
  return v < 0 ? 0 : v > max ? max : v;
}

// Put img in the middle of a transparent canvas x canvas. Offsets are whole pixels.
function centre(img, canvas) {
  const ox = Math.floor((canvas - img.width) / 2);
  const oy = Math.floor((canvas - img.height) / 2);
  const out = new Uint16Array(canvas * canvas * 4);
  for (let y = 0; y < img.height; y++) {
    out.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), ((y + oy) * canvas + ox) * 4);
  }
  return { width: canvas, height: canvas, bitDepth: img.bitDepth, data: out, chunks: img.chunks, offset: { x: ox, y: oy } };
}

// Scale the supplied square to the 824 grid and centre it on 1024 (plan 6.4).
function padIcon(img, canvas = 1024, inner = 824) {
  return centre(resize(img, inner, inner), canvas);
}

// 16-bit -> 8-bit by v / 257 (exact for values that came from 8-bit). Values and profile are unchanged.
function to8(img) {
  if (img.bitDepth === 8) return img;
  const data = new Uint16Array(img.data.length);
  for (let i = 0; i < data.length; i++) data[i] = Math.round(img.data[i] / 257);
  return { ...img, bitDepth: 8, data };
}

module.exports = { resize, centre, padIcon, to8 };
