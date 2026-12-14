// Self-check hook (S7). Inert unless LAUNCHER_CHECK=s7 and update test mode are on; run by scripts/check-s7.js.
// LAUNCHER_S7_SCENARIO=good: check through the shell page (IPC), expect ready and a verified zip, look for the
// toast, then install with relaunch so the outer script can check the swapped fake bundle.
// LAUNCHER_S7_SCENARIO=damaged: the feed's hash does not match the zip; expect error and no zip left behind.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shellWindow(ctx) {
  for (let i = 0; i < 100; i++) {
    const win = ctx.getMainWindow();
    if (win && !win.webContents.isLoading()) return win;
    await sleep(100);
  }
  throw new Error('no main window');
}

function start(ctx, { engine, updatesDir }) {
  const { app } = require('electron');
  const scenario = process.env.LAUNCHER_S7_SCENARIO || 'good';
  const out = (o) => process.stdout.write('S7CHECK ' + JSON.stringify(o) + '\n');

  (async () => {
    const win = await shellWindow(ctx);
    const wc = win.webContents;
    const idle = await wc.executeJavaScript('window.launcher.updates.getState()');
    const r = { scenario, idleStatus: idle.status };
    const state = await wc.executeJavaScript('window.launcher.updates.check()');
    r.status = state.status;
    r.version = state.version;
    r.error = state.error;
    const files = fs.existsSync(updatesDir) ? fs.readdirSync(updatesDir) : [];
    r.files = files;
    if (scenario === 'good') {
      const zip = path.join(updatesDir, state.version + '.zip');
      const persisted = JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'update-state.json'), 'utf8'));
      const sha = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
      r.zipVerified = persisted.downloaded && persisted.downloaded.sha256 === sha && persisted.downloaded.path === zip;
      await sleep(400);
      r.toast = await wc.executeJavaScript(`(() => { const t = document.querySelector('.update-toast'); return t ? t.textContent : null; })()`);
      r.ok = state.status === 'ready' && r.zipVerified === true && !!r.toast && /Restart to update/.test(r.toast);
      out(r);
      await engine.install({ relaunch: true });
    } else {
      r.ok = state.status === 'error' && /damaged/.test(state.error || '') && !files.some((f) => /\.zip(\.part)?$/.test(f));
      out(r);
      app.exit(r.ok ? 0 : 1);
    }
  })().catch((e) => {
    out({ ok: false, error: e.message });
    app.exit(1);
  });
}

module.exports = { start };
