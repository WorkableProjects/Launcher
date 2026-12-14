// Small DOM helpers for the Utilities tool (S6).
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'readOnly' || k === 'spellcheck') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

const copyTimers = new WeakMap();
const copyLabels = new WeakMap();

export function flashCopied(button) {
  if (!copyLabels.has(button)) copyLabels.set(button, button.textContent);
  clearTimeout(copyTimers.get(button));
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M5 12l5 5L20 7');
  svg.append(path);
  button.replaceChildren(svg, document.createTextNode('Copied'));
  copyTimers.set(button, setTimeout(() => {
    button.textContent = copyLabels.get(button) || 'Copy';
  }, 1500));
}

// A button that copies `getText()` and flashes success for a moment.
export function copyButton(getText, label = 'Copy', name) {
  const b = h('button', { type: 'button', class: 'btn btn-glass ut-btn', text: label });
  if (name) b.setAttribute('aria-label', name);
  b.addEventListener('click', async () => {
    const text = getText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      flashCopied(b);
    } catch {
      b.textContent = 'Not copied';
      clearTimeout(copyTimers.get(b));
      copyTimers.set(b, setTimeout(() => (b.textContent = label), 1500));
    }
  });
  return b;
}

let uid = 0;
export function field(labelText, control) {
  const id = 'ut-f' + ++uid;
  control.id = id;
  return h('div', { class: 'ut-field' }, h('label', { for: id, text: labelText }), control);
}
