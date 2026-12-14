// 16 px line icons (S6): 24 px grid, 2 px stroke, currentColor. Written by hand, geometric.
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
};

export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'square');
  svg.setAttribute('stroke-linejoin', 'miter');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of PATHS[name] || PATHS.app) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
