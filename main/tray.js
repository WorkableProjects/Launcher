// Menu-bar icon (S6): open the Launcher or any app directly.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_APPS = 15;

// Menu template from the cached app list. Pure: handlers are passed in.
function buildTemplate(repos, { openLauncher, openApp, quit }) {
  const apps = (Array.isArray(repos) ? repos : [])
    .filter((r) => r && typeof r.name === 'string' && typeof r.url === 'string' && /^https:/.test(r.url))
    .slice(0, MAX_APPS);
  const t = [{ label: 'Open Launcher', click: openLauncher }, { type: 'separator' }];
  if (apps.length) {
    for (const r of apps) t.push({ label: r.title || r.name, click: () => openApp(r) });
    t.push({ type: 'separator' });
  }
  t.push({ label: 'Quit', click: quit });
  return t;
}

function register(ctx) {
  if (ctx.smoke) return; // no menu-bar icon in smoke and CI runs
  const electron = require('electron');
  let tray = null;
  let timer = null;

  function openLauncher() {
    const w = ctx.services.get('window');
    if (w && typeof w.show === 'function') w.show();
  }

  async function openApp(r) {
    openLauncher();
    const tabs = ctx.services.get('tabs');
    if (tabs) await tabs.open({ repo: r.name, url: r.url });
  }

  function rebuild() {
    if (!tray) return;
    let repos = [];
    try {
      const cache = ctx.store.read('repo-cache.json');
      repos = cache && Array.isArray(cache.repos) ? cache.repos : [];
    } catch (e) {
      ctx.warn('tray: repo-cache unreadable', e.message);
    }
    const template = buildTemplate(repos, {
      openLauncher,
      openApp: (r) => openApp(r).catch((e) => ctx.warn('tray open failed', e.message)),
      quit: () => electron.app.quit(),
    });
    tray.setContextMenu(electron.Menu.buildFromTemplate(template));
  }

  electron.app.whenReady().then(() => {
    try {
      const dir = path.join(ctx.root, 'branding', 'tray');
      const file = path.join(dir, 'trayTemplate.png');
      let image = electron.nativeImage.createEmpty();
      let placeholder = true;
      if (fs.existsSync(file)) {
        const img = electron.nativeImage.createFromPath(file);
        if (!img.isEmpty()) {
          img.setTemplateImage(true);
          image = img;
          placeholder = false;
        }
      }
      tray = new electron.Tray(image);
      tray.setToolTip(ctx.contract.APP.name);
      // Placeholder until branding/tray/trayTemplate.png is supplied (plan 6.2)
      if (placeholder && process.platform === 'darwin') tray.setTitle('IW');
      rebuild();
      // The cache is replaced by rename, so watch the folder and filter on the name.
      try {
        const watcher = fs.watch(ctx.dataDir, (event, name) => {
          if (name && name !== 'repo-cache.json') return;
          clearTimeout(timer);
          timer = setTimeout(rebuild, 400);
        });
        watcher.on('error', () => {});
        electron.app.on('will-quit', () => watcher.close());
      } catch (e) {
        ctx.warn('tray: cannot watch data folder, menu rebuilds on click', e.message);
        tray.on('click', rebuild);
      }
    } catch (e) {
      ctx.warn('tray failed:', e.message);
    }
  });
  electron.app.on('will-quit', () => {
    clearTimeout(timer);
    if (tray && !tray.isDestroyed()) tray.destroy();
  });
}

module.exports = { register, buildTemplate, MAX_APPS };
