// Runs the S3 self-test (main/vault/selftest.js) inside Electron with a throwaway data folder.
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const electron = require('electron');
const root = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-s3-'));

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
  env: { ...process.env, LAUNCHER_CHECK: 's3', LAUNCHER_DATA_DIR: dataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (d) => (out += d));
child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 60000);
child.on('exit', () => {
  clearTimeout(timer);
  fs.rmSync(dataDir, { recursive: true, force: true });
  const line = out.split('\n').find((l) => l.startsWith('S3CHECK '));
  if (!line) {
    console.error('S3 CHECK FAILED: no result\n' + out.slice(-2000));
    process.exit(1);
  }
  console.log(line);
  process.exit(JSON.parse(line.slice(8)).ok ? 0 : 1);
});
