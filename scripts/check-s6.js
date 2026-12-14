// S6 Electron check (Playwright _electron). Run:
//   NODE_PATH=$(npm root -g) xvfb-run -a node scripts/check-s6.js
// Seeds a throwaway data folder, then exercises the sidebar, palette, Notes, App Status,
// Utilities and status:ping from inside the shell page. Screenshots go to /tmp.
/* global window, document */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');

const root = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-s6-'));
const shots = [];
const results = [];
const check = (name, ok, extra) => {
  results.push(ok);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra && !ok ? ' (' + extra + ')' : ''));
};

fs.writeFileSync(path.join(dataDir, 'profile.json'), JSON.stringify({ v: 1, name: 'Test' }));
fs.writeFileSync(
  path.join(dataDir, 'repo-cache.json'),
  JSON.stringify({
    v: 1,
    fetchedAt: new Date().toISOString(),
    repos: [
      { name: 'Alpha', title: 'Alpha App', url: 'https://workableprojects.github.io/Alpha/', logo: '', pushedAt: '2026-12-01T00:00:00Z' },
      { name: 'Beta', title: 'Beta App', url: 'https://workableprojects.github.io/Beta/', logo: '', pushedAt: '2026-11-01T00:00:00Z' },
    ],
    unlinked: [],
  }),
);
fs.writeFileSync(path.join(dataDir, 'launch-state.json'), JSON.stringify({ v: 1, firstRunAt: new Date().toISOString(), launchCount: 3 }));
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ v: 1, themeMode: 'light', intro: 'off' }));

async function shot(page, name) {
  const p = path.join(os.tmpdir(), 's6-' + name + '.png');
  await page.screenshot({ path: p });
  shots.push(p);
}

(async () => {
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [])],
    env: { ...process.env, LAUNCHER_DATA_DIR: dataDir },
  });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector('.sb-row', { timeout: 15000 });
    await page.setViewportSize({ width: 1200, height: 800 }).catch(() => {});

    const labels = await page.$$eval('.sb-row .sb-label', (els) => els.map((e) => e.textContent));
    check('sidebar lists Home, five tools, Saved data, Settings', ['Home', 'AI Chat', 'Discord Webhooks', 'Notes', 'App Status', 'Utilities', 'Saved data', 'Settings'].every((l) => labels.includes(l)), labels.join(','));
    check('Home is current', (await page.getAttribute('.sb-row[data-key="home"]', 'aria-current')) === 'page');
    await shot(page, 'sidebar');

    // Palette
    await page.evaluate(() => window.launcher.app.info()); // bridge alive
    await page.keyboard.press('Control+k').catch(() => {});
    let opened = await page.waitForSelector('.pal-dialog', { timeout: 1500 }).then(() => true, () => false);
    if (!opened) {
      // The menu accelerator is native; fall back to the same bus event the menu emits.
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', { command: 'palette:open' }));
      opened = await page.waitForSelector('.pal-dialog', { timeout: 3000 }).then(() => true, () => false);
    }
    check('palette opens', opened);
    check('palette dialog has aria-modal and combobox input', (await page.getAttribute('.pal-dialog', 'aria-modal')) === 'true' && (await page.getAttribute('.pal-input', 'role')) === 'combobox');
    await page.waitForSelector('.pal-option');
    // Home may replace the seeded cache with the live list, so search for whatever is first.
    const first = await page.evaluate(() => window.launcher.store.read('repo-cache.json').then((c) => c.repos[0]));
    await page.fill('.pal-input', first.title.slice(0, 4));
    const found = await page
      .waitForFunction((t) => [...document.querySelectorAll('.pal-option')].some((e) => e.textContent.includes(t)), first.title, { timeout: 3000 })
      .then(() => true, () => false);
    check('palette finds an app', found, first.title);
    await new Promise((r) => setTimeout(r, 400));
    await shot(page, 'palette');
    await page.fill('.pal-input', 'zzzzqq');
    check('palette empty result', (await page.textContent('.pal-empty')) === 'No matches.');
    await page.fill('.pal-input', 'notes');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.notes-text', { timeout: 5000 });
    check('palette opens a tool', (await page.$('.pal-dialog')) === null);
    check('Notes row is current', (await page.getAttribute('.sb-row[data-key="tool:notes"]', 'aria-current')) === 'page');

    // Notes
    await page.fill('.notes-text', 'hello from the check');
    await page.waitForFunction(() => document.querySelector('.notes-foot [role=status]').textContent === 'Saved', null, { timeout: 4000 });
    const note = JSON.parse(fs.readFileSync(path.join(dataDir, 'notes.json'), 'utf8'));
    check('notes.json saved', note.v === 1 && note.text === 'hello from the check' && !!note.updatedAt);
    await shot(page, 'notes');

    // Utilities
    await page.click('.sb-row[data-key="tool:utils"]');
    await page.waitForSelector('.ut-tab');
    await page.fill('#ut-f1', '{"a":1,"b":[1,2]}');
    await page.click('text=Format');
    const formatted = await page.inputValue('.ut-panel textarea[readonly]');
    check('JSON format works', formatted === '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}');
    await page.fill('.ut-panel textarea:not([readonly])', '{"a":}');
    await page.click('text=Validate');
    check('JSON error shows line and column', /line 1, column 6/.test(await page.textContent('.ut-msg')));
    await page.click('.ut-tab:has-text("Hash")');
    await page.fill('.ut-panel textarea', 'abc');
    await page.waitForFunction(() => /^ba7816bf/.test(document.querySelectorAll('.ut-hash')[1].textContent), null, { timeout: 3000 });
    check('SHA-256 of abc', true);
    await page.click('.ut-tab:has-text("Colour")');
    await page.fill('.ut-line', 'rgb(255, 0, 157)');
    check('colour shows HEX', (await page.textContent('.ut-hash')) === '#ff009d');
    await shot(page, 'utils');
    await page.click('.ut-tab:has-text("Clipboard")');
    await page.check('#ut-clip-on');
    await page.waitForFunction(() => window.launcher.clip.getState().then((s) => s.enabled), null, { timeout: 3000 }).catch(() => {});
    const state = await page.evaluate(() => window.launcher.clip.getState());
    check('clipboard history turns on', state.enabled === true);
    await page.uncheck('#ut-clip-on');
    check('clipboard history turns off and clears', await page.evaluate(() => window.launcher.clip.getState().then((s) => !s.enabled && s.items.length === 0)));

    // App Status
    await page.click('.sb-row[data-key="tool:status"]');
    await page.waitForSelector('.st-row');
    const cached = await page.evaluate(() => window.launcher.store.read('repo-cache.json').then((c) => c.repos.length));
    check('status lists every cached app', (await page.$$('.st-row')).length === cached && cached > 0);
    await shot(page, 'status');
    const rejected = await page.evaluate(() => window.launcher.status.ping(['https://example.com/']).then(() => 'resolved', (e) => e.message));
    check('status:ping rejects a URL not in the cache', /FORBIDDEN/.test(rejected), rejected);
    const bad = await page.evaluate(() => window.launcher.status.ping(['file:///etc/passwd']).then(() => 'resolved', (e) => e.message));
    check('status:ping rejects file: URLs', /FORBIDDEN/.test(bad), bad);

    // Sidebar toggle persistence
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', { command: 'sidebar:toggle' }));
    await page.waitForFunction(() => document.getElementById('shell').classList.contains('sidebar-closed'));
    await new Promise((r) => setTimeout(r, 700));
    const ui = JSON.parse(fs.readFileSync(path.join(dataDir, 'ui-state.json'), 'utf8'));
    check('ui-state.json holds sidebarOpen false and lastTool', ui.sidebarOpen === false && ui.lastTool === 'status', JSON.stringify(ui));
  } finally {
    await app.close().catch(() => {});
  }
})()
  .then(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
    console.log('screenshots:', shots.join(' '));
    if (results.includes(false)) {
      console.error('S6 CHECK FAILED');
      process.exit(1);
    }
    console.log('S6 CHECK OK');
  })
  .catch((e) => {
    console.error('S6 CHECK CRASHED', e.stack || e.message);
    process.exit(1);
  });
