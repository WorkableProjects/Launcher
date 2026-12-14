// Screenshot harness for design work. Launches the real Electron app with a throwaway, seeded
// data folder and saves one PNG per view.
//   node .claude/tools/shot.js [outDir] [--theme dark|light|cyan|pink] [--rail] [--views home,chat,...] [--width 1280 --height 800]
// Views: home, chat, notes, utils, webhooks, status, data, settings, palette, search
// Run from the repo root. Needs: npm i --prefix .claude/tools (playwright-core is installed there).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; };
const flag = (name) => argv.includes('--' + name);
const outDir = argv[0] && !argv[0].startsWith('--') ? path.resolve(argv[0]) : path.join(os.tmpdir(), 'launcher-shots');
const theme = opt('theme', 'dark');
const width = Number(opt('width', 1280));
const height = Number(opt('height', 800));
const views = opt('views', 'home,search,chat,notes,utils,webhooks,status,data,settings,palette').split(',');
fs.mkdirSync(outDir, { recursive: true });

const now = new Date().toISOString();
const daysAgo = (d) => new Date(Date.now() - d * 864e5).toISOString();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-shot-'));
const seed = (f, d) => fs.writeFileSync(path.join(dir, f), JSON.stringify(d));
seed('profile.json', { name: 'Dutch', createdAt: daysAgo(30) });
seed('settings.json', { themeMode: theme, intro: 'off', iconVariant: 'auto' });
seed('launch-state.json', { firstRunAt: daysAgo(30), lastLaunchAt: now, lastIntroShownAt: now, launchCount: 20, lastIntro: 'none' });
seed('ui-state.json', { sidebarOpen: true, sidebarRail: flag('rail'), lastTool: null, recentApps: ['ChemistryWorks', 'Zuno'], pinnedApps: ['BHSbloodDRIVE'], collapsedGroups: {} });
seed('notes.json', { text: '# Monday\n\n- Check Zuno build\n- Reply to tutoring sign-ups\n\nBlood drive moved to the 19th.', updatedAt: now });
seed('repo-cache.json', {
  fetchedAt: now,
  repos: [
    { name: 'BHSbloodDRIVE', title: 'BHSbloodDRIVE', url: 'https://workableprojects.github.io/BHSbloodDRIVE/', logo: '', homepage: 'https://workableprojects.github.io/BHSbloodDRIVE/', pushedAt: daysAgo(13), description: "A simple tracking system for BHS' Blood Drive donors to ensure they stay the time they signed up for.", language: 'HTML' },
    { name: 'BohrifiedLauncher', title: 'BohrifiedLauncher', url: 'https://workableprojects.github.io/BohrifiedLauncher/', logo: '', homepage: 'https://workableprojects.github.io/BohrifiedLauncher/', pushedAt: daysAgo(2), description: 'One launcher for daily peer tutoring tasks.', language: 'TypeScript' },
    { name: 'Zuno', title: 'Zuno', url: 'https://workableprojects.github.io/Zuno/', logo: '', homepage: 'https://workableprojects.github.io/Zuno/', pushedAt: daysAgo(10), description: 'A browser-based, console-style game launcher and game builder.', language: 'TypeScript' },
    { name: 'ChemistryWorks', title: 'ChemistryWorks', url: 'https://workableprojects.github.io/ChemistryWorks/', logo: '', homepage: 'https://workableprojects.github.io/ChemistryWorks/', pushedAt: now, description: 'A chemistry assessment platform for teachers and students.', language: 'JavaScript' },
  ],
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const env = { ...process.env, LAUNCHER_DATA_DIR: dir };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require(path.join(root, 'node_modules', 'electron')), args: [root], env });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await app.evaluate(({ BrowserWindow }, s) => { const w = BrowserWindow.getAllWindows()[0]; w.setSize(s.width, s.height); }, { width, height });
  await page.waitForSelector('.sb-row', { timeout: 15000 });
  await sleep(1500);
  const shot = async (name) => { await sleep(500); await page.screenshot({ path: path.join(outDir, name + '.png') }); console.log(path.join(outDir, name + '.png')); };
  const nav = async (key) => { await page.click(`.sb-row[data-key="${key}"]`); };
  for (const v of views) {
    try {
      if (v === 'home') { await nav('home'); await shot('home'); }
      else if (v === 'search') { await nav('home'); await page.keyboard.press('/'); await page.keyboard.type('zzzz'); await shot('home-noresults'); await page.keyboard.press('Escape'); }
      else if (v === 'data' || v === 'settings') { await nav(v); await shot(v); }
      else if (v === 'palette') {
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', { command: 'palette:open' }));
        await shot('palette'); await page.keyboard.press('Escape');
      } else { await nav('tool:' + v); await shot(v); }
    } catch (e) { console.error('view ' + v + ' failed: ' + e.message); }
  }
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
