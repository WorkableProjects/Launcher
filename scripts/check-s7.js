// End-to-end check for the updater (S7) in Electron on Linux. Serves a local feed and a zip of a fake app,
// then runs the real app twice in update test mode (LAUNCHER_UPDATE_TEST=1) with a throwaway data folder:
//   good     check through the shell page -> ready, zip verified, toast shown, install -> fake bundle swapped
//   damaged  the feed's hash does not match the zip -> error, nothing kept
// The real app is never touched: LAUNCHER_UPDATE_BUNDLE points at a fake .app folder in a temp dir.
'use strict';
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-s7-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeZip() {
  const src = path.join(work, 'src');
  const app = path.join(src, 'Itz Workable Launcher.app', 'Contents');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'marker'), 'NEW');
  fs.writeFileSync(path.join(app, 'Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.workableprojects.launcher</string></dict></plist>');
  const zip = path.join(work, 'fake.zip');
  if (spawnSync('zip', ['-qr', zip, 'Itz Workable Launcher.app'], { cwd: src }).status !== 0) throw new Error('zip is not installed');
  return fs.readFileSync(zip);
}

function runElectron(env, dataDir) {
  let cmd = require('electron');
  let args = [root];
  if (process.getuid && process.getuid() === 0) args.push('--no-sandbox');
  if (!process.env.DISPLAY) {
    args = ['-a', cmd, ...args];
    cmd = 'xvfb-run';
  }
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...env, LAUNCHER_CHECK: 's7', LAUNCHER_UPDATE_TEST: '1', LAUNCHER_DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const timer = setTimeout(() => child.kill(), 60000);
    child.on('exit', () => {
      clearTimeout(timer);
      const line = out.split('\n').find((l) => l.startsWith('S7CHECK '));
      resolve({ result: line ? JSON.parse(line.slice(8)) : null, out });
    });
  });
}

async function main() {
  const zipBytes = fakeZip();
  const goodSha = crypto.createHash('sha256').update(zipBytes).digest('hex');
  let port = 0;
  const server = http.createServer((req, res) => {
    const name = 'L-9.9.0.zip';
    if (req.url === '/latest.json' || req.url === '/bad/latest.json') {
      const bad = req.url.startsWith('/bad');
      const body = {
        version: '9.9.0', pubDate: '2026-12-20T18:00:00Z', notes: '', minimumSystemVersion: '12.0',
        zip: { name, url: 'http://127.0.0.1:' + port + '/' + name, sha256: bad ? 'd'.repeat(64) : goodSha, size: zipBytes.length },
      };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(body));
    } else if (req.url === '/' + name) {
      res.setHeader('content-type', 'application/zip');
      res.end(zipBytes);
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  const feed = (p) => 'http://127.0.0.1:' + port + p;

  const results = {};
  // good
  const apps = path.join(work, 'apps');
  const bundle = path.join(apps, 'Itz Workable Launcher.app');
  fs.mkdirSync(path.join(bundle, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(bundle, 'Contents', 'marker'), 'OLD');
  const dataGood = path.join(work, 'data-good');
  const good = await runElectron({ LAUNCHER_S7_SCENARIO: 'good', LAUNCHER_UPDATE_FEED: feed('/latest.json'), LAUNCHER_UPDATE_BUNDLE: bundle }, dataGood);
  results.good = good.result;
  let swapped = false;
  for (let i = 0; i < 50 && !swapped; i++) {
    const m = path.join(bundle, 'Contents', 'marker');
    swapped = fs.existsSync(m) && fs.readFileSync(m, 'utf8') === 'NEW';
    if (!swapped) await sleep(200);
  }
  const logFile = path.join(dataGood, 'updates', 'install-9.9.0.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  results.swap = { swapped, relaunchLogged: log.includes('RELAUNCH ' + bundle), oldRemoved: fs.readdirSync(apps).length === 1 };

  // damaged
  const damaged = await runElectron({ LAUNCHER_S7_SCENARIO: 'damaged', LAUNCHER_UPDATE_FEED: feed('/bad/latest.json'), LAUNCHER_UPDATE_BUNDLE: bundle }, path.join(work, 'data-bad'));
  results.damaged = damaged.result;
  server.close();

  const ok = !!(results.good && results.good.ok && results.swap.swapped && results.swap.relaunchLogged && results.swap.oldRemoved && results.damaged && results.damaged.ok);
  if (!ok) console.error((good.out + '\n' + damaged.out).slice(-3000));
  fs.rmSync(work, { recursive: true, force: true });
  console.log('S7 CHECK ' + (ok ? 'OK' : 'FAILED') + ' ' + JSON.stringify(results));
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error('S7 CHECK FAILED: ' + e.message);
  process.exit(1);
});
