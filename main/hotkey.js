// Global hotkey (S6): Cmd+Shift+Space shows or hides the Launcher.
'use strict';

const ACCELERATOR = 'CommandOrControl+Shift+Space';

// What the hotkey should do with the window. Pure.
function decide({ exists, visible, focused, minimized, platform }) {
  if (!exists) return 'show';
  if (visible && focused && !minimized) return platform === 'darwin' ? 'hide' : 'minimize';
  return 'show';
}

function register(ctx) {
  if (ctx.smoke) return; // keep CI runs clean
  const electron = require('electron');
  electron.app.whenReady().then(() => {
    const { globalShortcut } = electron;
    let ok = false;
    try {
      ok = globalShortcut.register(ACCELERATOR, () => {
        const win = ctx.getMainWindow();
        const action = decide({
          exists: !!win,
          visible: !!win && win.isVisible(),
          focused: !!win && win.isFocused(),
          minimized: !!win && win.isMinimized(),
          platform: process.platform,
        });
        if (action === 'hide') win.hide();
        else if (action === 'minimize') win.minimize();
        else {
          const w = ctx.services.get('window');
          if (w && typeof w.show === 'function') w.show();
          else if (win) win.show();
        }
      });
    } catch (e) {
      ctx.warn('hotkey failed:', e.message);
    }
    if (!ok) ctx.warn('hotkey ' + ACCELERATOR + ' is taken by another app; Quick Launch works from the menu bar icon only');
  });
  electron.app.on('will-quit', () => {
    try {
      electron.globalShortcut.unregisterAll();
    } catch {
      /* already gone */
    }
  });
}

module.exports = { register, decide, ACCELERATOR };
