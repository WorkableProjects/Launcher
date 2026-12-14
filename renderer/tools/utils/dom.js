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

// A button that copies `getText()` and says "Copied" for a moment.
export function copyButton(getText, label = 'Copy', name) {
  const b = h('button', { type: 'button', class: 'ut-btn', text: label });
  if (name) b.setAttribute('aria-label', name);
  let t = null;
  b.addEventListener('click', async () => {
    const text = getText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = 'Copied';
    } catch {
      b.textContent = 'Not copied';
    }
    clearTimeout(t);
    t = setTimeout(() => (b.textContent = label), 1500);
  });
  return b;
}

let uid = 0;
export function field(labelText, control) {
  const id = 'ut-f' + ++uid;
  control.id = id;
  return h('div', { class: 'ut-field' }, h('label', { for: id, text: labelText }), control);
}
