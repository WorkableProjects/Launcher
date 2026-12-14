// JSON, Base64, Hash and Colour panels (S6).
import { h, copyButton, field } from './dom.js';
import { formatJson, minifyJson, validateJson } from './json.js';
import { encodeBase64, decodeBase64 } from './base64.js';
import { ALGORITHMS, hashHex } from './hash.js';
import { parseColour, toHex, toRgbString, toHslString } from './colour.js';

function textarea(label, props = {}) {
  const t = h('textarea', { class: 'ut-text', spellcheck: false, ...props });
  return field(label, t);
}
const val = (fieldEl) => fieldEl.querySelector('textarea, input');

export function jsonPanel() {
  const input = textarea('JSON input');
  const output = textarea('Result', { readOnly: true });
  const msg = h('p', { class: 'ut-msg', role: 'status' });
  const inEl = val(input);
  const outEl = val(output);
  function run(fn) {
    const r = fn(inEl.value);
    msg.textContent = r.ok ? (r.output === 'Valid JSON.' ? r.output : '') : r.message;
    msg.classList.toggle('ut-error', !r.ok);
    outEl.value = r.ok && r.output !== 'Valid JSON.' ? r.output : '';
    if (!r.ok) {
      // Put the caret near the problem so the user can fix it.
      inEl.focus();
    }
  }
  return h(
    'div',
    { class: 'ut-panel' },
    input,
    h(
      'div',
      { class: 'ut-actions' },
      h('button', { type: 'button', class: 'btn btn-glass ut-btn', text: 'Format', onclick: () => run(formatJson) }),
      h('button', { type: 'button', class: 'btn btn-glass ut-btn', text: 'Minify', onclick: () => run(minifyJson) }),
      h('button', { type: 'button', class: 'btn btn-glass ut-btn', text: 'Validate', onclick: () => run(validateJson) }),
    ),
    msg,
    output,
    h('div', { class: 'ut-actions' }, copyButton(() => outEl.value, 'Copy', 'Copy result')),
  );
}

export function base64Panel() {
  const input = textarea('Input');
  const output = textarea('Result', { readOnly: true });
  const urlSafe = h('input', { type: 'checkbox', id: 'ut-urlsafe' });
  const msg = h('p', { class: 'ut-msg', role: 'status' });
  const inEl = val(input);
  const outEl = val(output);
  function run(mode) {
    if (mode === 'encode') {
      outEl.value = encodeBase64(inEl.value, urlSafe.checked);
      msg.textContent = '';
      msg.classList.remove('ut-error');
    } else {
      const r = decodeBase64(inEl.value);
      outEl.value = r.ok ? r.output : '';
      msg.textContent = r.ok ? '' : r.message;
      msg.classList.toggle('ut-error', !r.ok);
    }
  }
  return h(
    'div',
    { class: 'ut-panel' },
    input,
    h(
      'div',
      { class: 'ut-actions' },
      h('button', { type: 'button', class: 'btn btn-glass ut-btn', text: 'Encode', onclick: () => run('encode') }),
      h('button', { type: 'button', class: 'btn btn-glass ut-btn', text: 'Decode', onclick: () => run('decode') }),
      h('label', { class: 'ut-check', for: 'ut-urlsafe' }, urlSafe, 'URL-safe'),
    ),
    msg,
    output,
    h('div', { class: 'ut-actions' }, copyButton(() => outEl.value, 'Copy', 'Copy result')),
  );
}

export function hashPanel() {
  const input = textarea('Text to hash');
  const inEl = val(input);
  let seq = 0;
  const rows = ALGORITHMS.map((algo) => {
    const out = h('output', { class: 'ut-hash', 'aria-label': algo + ' hash', text: '' });
    return { algo, out, row: h('div', { class: 'ut-hash-row' }, h('strong', { text: algo }), out, copyButton(() => out.textContent, 'Copy', 'Copy ' + algo)) };
  });
  async function update() {
    const mine = ++seq;
    const text = inEl.value;
    for (const r of rows) {
      const hex = await hashHex(r.algo, text);
      if (mine !== seq) return;
      r.out.textContent = hex;
    }
  }
  inEl.addEventListener('input', update);
  update();
  return h('div', { class: 'ut-panel' }, input, h('div', { class: 'ut-hashes' }, rows.map((r) => r.row)));
}

export function colourPanel() {
  const picker = h('input', { type: 'color', class: 'ut-picker', 'aria-label': 'Pick a colour', value: '#5ce1e6' });
  const text = h('input', { type: 'text', class: 'ut-line', value: '#5ce1e6', spellcheck: false, placeholder: '#5ce1e6, rgb(92, 225, 230) or hsl(182, 74%, 63%)' });
  const swatch = h('div', { class: 'ut-swatch', role: 'img', 'aria-label': 'Colour preview' });
  const msg = h('p', { class: 'ut-msg', role: 'status' });
  const outs = [
    ['HEX', toHex],
    ['RGB', toRgbString],
    ['HSL', toHslString],
  ].map(([name, fn]) => {
    const out = h('output', { class: 'ut-hash', 'aria-label': name + ' value' });
    return { fn, out, row: h('div', { class: 'ut-hash-row' }, h('strong', { text: name }), out, copyButton(() => out.textContent, 'Copy', 'Copy ' + name)) };
  });

  function apply(rgb, fromText) {
    swatch.style.background = toHex(rgb);
    picker.value = toHex(rgb);
    if (!fromText) text.value = toHex(rgb);
    for (const o of outs) o.out.textContent = o.fn(rgb);
    msg.textContent = '';
    msg.classList.remove('ut-error');
  }
  text.addEventListener('input', () => {
    const rgb = parseColour(text.value);
    if (rgb) apply(rgb, true);
    else {
      msg.textContent = 'Use HEX, rgb() or hsl().';
      msg.classList.add('ut-error');
    }
  });
  picker.addEventListener('input', () => apply(parseColour(picker.value)));
  apply(parseColour('#5ce1e6'));

  const actions = h('div', { class: 'ut-actions' });
  if ('EyeDropper' in window) {
    actions.append(
      h('button', {
        type: 'button',
        class: 'btn btn-glass ut-btn',
        text: 'Pick from screen',
        onclick: async () => {
          try {
            const r = await new window.EyeDropper().open();
            const rgb = parseColour(r.sRGBHex);
            if (rgb) apply(rgb);
          } catch {
            /* cancelled */
          }
        },
      }),
    );
  }
  return h(
    'div',
    { class: 'ut-panel' },
    h('div', { class: 'ut-colour-top' }, picker, field('Colour', text), swatch),
    msg,
    actions,
    h('div', { class: 'ut-hashes' }, outs.map((o) => o.row)),
  );
}
