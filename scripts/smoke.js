// Start-up smoke test (S0): launches the app with LAUNCHER_SMOKE=1 and a throwaway data
// folder, waits for the shell to report ready, prints the result. Linux uses a virtual display.
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const electron = require('electron'); // path to the binary
const root = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-smoke-'));

let cmd = electron;
let args = [root];
if (process.platform === 'linux') {
  if (process.getuid && process.getuid() === 0) args.push('--no-sandbox');
  if (!process.env.DISPLAY) {
    args = ['-a', cmd, ...args];
    cmd = 'xvfb-run';
  }
}

const child = spawn(cmd, args, {
  env: { ...process.env, LAUNCHER_SMOKE: '1', LAUNCHER_DATA_DIR: dataDir, ELECTRON_ENABLE_LOGGING: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let out = '';
let result = null;
child.stdout.on('data', (d) => {
  out += d;
  const m = out.match(/^SMOKE (.+)$/m);
  if (m && !result) result = JSON.parse(m[1]);
});
let errText = '';
child.stderr.on('data', (d) => (errText += d));

child.on('exit', (code) => {
  fs.rmSync(dataDir, { recursive: true, force: true });
  const launcherLines = (out + errText).split('\n').filter((l) => l.includes('[launcher]') || l.includes('CONSOLE') || /Uncaught/.test(l));
  if (launcherLines.length) console.log(launcherLines.join('\n'));
  const p = (result && result.probe) || {};
  const checks = {
    'role is shell': p.role === 'shell',
    'no Node in the page': p.node === 'undefined/undefined',
    'store round-trip': p.storeRoundTrip === true,
    'secrets.json unreadable from page': p.secretsBlocked === true,
    'unbuilt channels reject with NOT_IMPLEMENTED': p.unbuiltReportsNotImplemented === true,
    'repo root not served': p.repoRootHidden === true,
    'bundled fonts load': p.fontsLoaded === true,
  };
  for (const [name, ok] of Object.entries(checks)) console.log((ok ? 'ok   ' : 'FAIL ') + name);
  if (!result || !result.ok || result.report.failed.length || Object.values(checks).includes(false)) {
    console.error('SMOKE FAILED', JSON.stringify(result), 'exit', code);
    process.exit(1);
  }
  console.log('SMOKE OK: shell ready in', result.startupMs, 'ms; mounted:', result.report.mounted.join(', ') || 'none');
});
