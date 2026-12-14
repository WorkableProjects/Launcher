// Small DOM helpers and icons for the tab strip (S1). No innerHTML with data: text goes through textContent.
const SVG_NS = 'http://www.w3.org/2000/svg';

export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}

const ICONS = {
  home: ['M4 11 12 4l8 7', 'M6 10v10h12V10'],
  back: ['M15 5l-7 7 7 7'],
  forward: ['M9 5l7 7-7 7'],
  reload: ['M20 12a8 8 0 1 1-2.6-5.9', 'M20 4v5h-5'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  plus: ['M12 5v14', 'M5 12h14'],
  lockClosed: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  lockOpen: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 7.5-2'],
  alert: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17.5v.5'],
  external: ['M14 5h5v5', 'M10 14L19 5', 'M19 13v6H5V5h6'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-4-4'],
};

export function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ICONS[name]) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

export function iconButton(name, label, onClick) {
  const b = el('button', { type: 'button', class: 'icon-btn ts-btn', 'aria-label': label, title: label });
  b.append(icon(name));
  b.addEventListener('click', onClick);
  return b;
}

// Reads the app list S2 caches. Missing or unreadable file means an empty list.
export async function readRepos(api) {
  try {
    const cache = await api.store.read('repo-cache.json');
    const repos = cache && Array.isArray(cache.repos) ? cache.repos : [];
    return repos.filter((r) => r && typeof r.name === 'string' && typeof r.url === 'string' && /^https:/i.test(r.url));
  } catch {
    return [];
  }
}
