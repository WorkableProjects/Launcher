// 16 px line icons (S6): 24 px grid, 1.75 px stroke, round joins, currentColor. Written by hand, geometric.
const NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  home: ['M4 11 12 4l8 7', 'M6 10v10h12V10'],
  chat: ['M4 5h16v11H9l-5 4V5z'],
  webhooks: ['M9 7H6a4 4 0 0 0 0 8h3', 'M15 7h3a4 4 0 0 1 0 8h-3', 'M8 11h8'],
  notes: ['M5 3h10l4 4v14H5V3z', 'M9 11h6', 'M9 15h6'],
  status: ['M3 12h4l3-7 4 14 3-7h4'],
  utils: ['M4 7h10', 'M18 7h2', 'M4 17h2', 'M10 17h10', 'M16 4v6', 'M8 14v6'],
  data: ['M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3z', 'M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6', 'M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3'],
  settings: ['M4 6h16', 'M4 12h16', 'M4 18h16', 'M9 4v4', 'M15 10v4', 'M8 16v4'],
  app: ['M4 5h16v14H4V5z', 'M4 9h16'],
  recent: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 8v4l3 2'],
  chevron: ['M6 9l6 6 6-6'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-4-4'],
  keys: ['M3 6h18v12H3z', 'M7 10h.01', 'M11 10h.01', 'M15 10h.01', 'M7 14h10'],
  sidebar: ['M4 5h16v14H4V5z', 'M9 5v14'],
  play: ['M8 5l11 7-11 7V5z'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  theme: ['M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  more: ['M6 12h.01', 'M12 12h.01', 'M18 12h.01'],
  info: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 11v5', 'M12 8h.01'],
  refresh: ['M20 12a8 8 0 1 1-2.6-5.9', 'M20 4v5h-5'],
};

export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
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
  for (const d of PATHS[name] || PATHS.app) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

// A repo's logo as a 16 px image; falls back to the app icon when missing or broken.
export function appMark(logo, cls) {
  if (typeof logo === 'string' && /^(https:|\/|app:|data:)/.test(logo)) {
    const img = document.createElement('img');
    img.className = cls;
    img.src = logo;
    img.alt = '';
    img.width = 16;
    img.height = 16;
    img.draggable = false;
    img.addEventListener('error', () => img.replaceWith(icon('app')), { once: true });
    return img;
  }
  return icon('app');
}
