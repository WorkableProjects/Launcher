// S1 Electron check: runs the app twice against one throwaway data folder (Xvfb on Linux).
// Phase 1 opens, duplicates, moves, closes, crashes and reloads tabs, then quits.
// Phase 2 starts again and checks the tabs and window bounds were restored, lazily.
// The hook inside main/tabs/selfcheck.js stays inert unless LAUNCHER_CHECK=s1.
'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const electron = require('electron');
const root = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-s1-'));

function run(phase) {
  let cmd = electron;
  let args = [root];
  if (process.platform === 'linux') {
    if (process.getuid && process.getuid() === 0) args.push('--no-sandbox');
    if (!process.env.DISPLAY) {
      args = ['-a', cmd, ...args];
      cmd = 'xvfb-run';
    }
  }
  const r = spawnSync(cmd, args, {
    env: { ...process.env, LAUNCHER_CHECK: 's1', LAUNCHER_CHECK_PHASE: String(phase), LAUNCHER_DATA_DIR: dataDir },
    encoding: 'utf8',
    timeout: 60000,
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/^S1CHECK (.+)$/m);
  if (!m) {
    console.error(out.split('\n').filter((l) => /launcher|Error|Uncaught/.test(l)).join('\n'));
    return null;
  }
  return JSON.parse(m[1]);
}

let bad = false;
for (const phase of [1, 2]) {
  const res = run(phase);
  if (!res || res.error) {
    console.error('phase', phase, 'crashed:', res ? res.error : 'no result');
    bad = true;
    break;
  }
  for (const [name, ok] of Object.entries(res.results)) console.log((ok ? 'ok   ' : 'FAIL ') + 'phase ' + phase + ': ' + name);
  if (res.failed.length) bad = true;
}
fs.rmSync(dataDir, { recursive: true, force: true });
if (bad) {
  console.error('S1 CHECK FAILED');
  process.exit(1);
}
console.log('S1 CHECK OK');
