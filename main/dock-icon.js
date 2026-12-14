// Runtime Dock icon (S8). Swaps the Dock image between the padded Default/Dark/Mono PNGs.
// Finder and the closed app always show the bundle icon (Default); this only changes the running Dock tile.
'use strict';

const path = require('node:path');
const fs = require('node:fs');

const VARIANTS = ['auto', 'mono'];
// Set by register(); lets other sections call services.get('dock').setVariant().
let impl = () => {};

// Pure decision: which file in the dock folder for a variant and the system theme.
function pickFile(variant, dark) {
  if (variant === 'mono') return 'mono.png';
  return dark ? 'dark.png' : 'default.png';
}

function normalise(variant) {
  return VARIANTS.includes(variant) ? variant : 'auto';
}

function dockDir({ isPackaged, resourcesPath, root }) {
  return isPackaged ? path.join(resourcesPath, 'dock') : path.join(root, 'build', 'dock');
}

// Electron is required lazily so the pure parts load under plain node --test.
function register(ctx, deps) {
  const electron = deps || require('electron');
  const { app, nativeTheme } = electron;
  const nativeImage = electron.nativeImage;
  const isMac = process.platform === 'darwin' && !!app.dock;
  const dir = dockDir({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, root: ctx.root });

  let variant = 'auto';
  try {
    const saved = ctx.store.read('settings.json');
    variant = normalise(saved && saved.iconVariant);
  } catch {
    variant = 'auto';
  }
  let warned = false;

  function apply() {
    if (!isMac) return;
    const file = path.join(dir, pickFile(variant, nativeTheme.shouldUseDarkColors));
    if (!fs.existsSync(file)) {
      if (!warned) {
        warned = true;
        ctx.warn('dock icon not found, leaving the Dock icon alone: ' + file);
      }
      return;
    }
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) {
      ctx.warn('dock icon could not be read: ' + file);
      return;
    }
    app.dock.setIcon(img);
  }

  function setVariant(next) {
    if (!VARIANTS.includes(next)) throw new Error("[INVALID] dock variant must be 'auto' or 'mono'");
    variant = next;
    apply();
  }

  ctx.handle('dock:setVariant', (meta, next) => {
    setVariant(next);
  });

  if (isMac) {
    nativeTheme.on('updated', () => {
      if (variant === 'auto') apply();
    });
    // The dock exists once the app is ready; register() runs after ready.
    apply();
  }

  impl = setVariant;
}

module.exports = {
  register,
  services: { setVariant: (v) => impl(v) },
  pickFile,
  normalise,
  dockDir,
};
