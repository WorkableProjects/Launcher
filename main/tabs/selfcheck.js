// Self-check hook (S1). Inert unless LAUNCHER_CHECK=s1 is set; started from register() in index.js.
// Drives the real tab manager and the real shell page, prints "S1CHECK {json}" and quits.
// LAUNCHER_CHECK_PHASE=1 opens tabs and quits; =2 (same data dir) checks they were restored lazily.
'use strict';

const { app } = require('electron');

const BAD_A = 'https://127.0.0.1:9/a/'; // nothing listens on port 9: the load fails, which is the point
const BAD_B = 'https://127.0.0.1:9/b/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return false;
    await sleep(50);
  }
}

function start(ctx, t) {
  const phase = process.env.LAUNCHER_CHECK_PHASE === '2' ? 2 : 1;
  const results = {};
  const check = (name, ok) => {
    results[name] = !!ok;
  };
  const ready = new Promise((resolve) => ctx.contract && app.once('browser-window-created', () => resolve()));

  ready
    .then(async () => {
      const win = await until(() => ctx.getMainWindow());
      const wc = win.webContents;
      const js = (code) => wc.executeJavaScript(code);
      // The shell reports #view bounds once mounted, which also builds a restored active view.
      await until(() => js("!!document.querySelector('.ts-tab')").catch(() => false));
      await sleep(400);

      if (phase === 1) {
        const a = t.open({ repo: 'A', url: BAD_A });
        const b = t.open({ repo: 'B', url: BAD_B });
        check('open returns ids', a === 't1' && b === 't2');
        check('open reuses repo tab', t.open({ repo: 'A', url: BAD_A }) === 't1');
        t.activate('t2');
        check('failed load sets error', await until(() => t.snapshot().tabs.find((x) => x.id === 't2').error));
        check('error code is a failure', t.snapshot().tabs[1].error.code < 0);
        check('strip shows Home + 2 tabs', await until(async () => (await js("document.querySelectorAll('.ts-tab').length")) === 3));
        check(
          'error panel visible with copy',
          await until(() => js("(() => { const p = document.getElementById('tab-panel'); return !p.hidden && /This page did not load/.test(p.textContent) && /Reload/.test(p.textContent); })()")),
        );
        check('toolbar shown for app tab', await js("!document.querySelector('.ts-toolbar').hidden && /127\\.0\\.0\\.1/.test(document.querySelector('.ts-host').textContent)"));

        // Menu command reaches the renderer: tab:new opens the picker (no repo cache here, so the empty state).
        ctx.emit('menu:command', { command: 'tab:new' });
        check('tab:new opens picker', await until(() => js("!!document.querySelector('.pk-dialog') && /Open Home first/.test(document.querySelector('.pk-dialog').textContent)")));
        check('picker moves app tab out of the way', t.snapshot().activeId === 'home');
        await js("document.querySelector('.pk-overlay').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
        check('Esc closes picker and restores tab', await until(() => js("!document.querySelector('.pk-dialog')")) && (await until(() => t.snapshot().activeId === 't2')));

        const dup = t.duplicate('t1');
        check('duplicate adds third tab after original', t.snapshot().tabs.map((x) => x.id).join() === `t1,${dup},t2`);
        t.move(dup, 2);
        check('move reorders', t.snapshot().tabs.map((x) => x.id).join() === `t1,t2,${dup}`);
        t.close(dup);
        check('close neighbour falls back', t.snapshot().tabs.length === 2 && t.snapshot().activeId === 't2');
        check('byWebContentsId finds live view only', t.hasView('t2') && t.byWebContentsId(-1) === null);

        t.crash('t2');
        check('crash is reported', await until(() => t.snapshot().tabs.find((x) => x.id === 't2').crashed));
        check('crash panel visible', await until(() => js("/This tab stopped\\./.test(document.getElementById('tab-panel').textContent) && !document.getElementById('tab-panel').hidden")));
        t.reload('t2');
        check('reload recreates crashed tab', (await until(() => !t.snapshot().tabs.find((x) => x.id === 't2').crashed)) && t.hasView('t2'));

        const [x, y, width, height] = [20, 30, 900, 650];
        win.setBounds({ x, y, width, height });
        await sleep(900);
        const saved = ctx.store.read('window.json');
        check('window.json saved', saved && saved.v === 1 && saved.bounds && saved.bounds.width === width);

        t.activate('t1'); // t1 active, t2 in the background when the app quits
        await sleep(600);
        const tabsFile = ctx.store.read('tabs.json');
        check('tabs.json saved', tabsFile && tabsFile.tabs.length === 2 && tabsFile.activeId === 't1');
      } else {
        const snap = t.snapshot();
        check('tabs restored in order', snap.tabs.map((x) => x.repo).join() === 'A,B');
        // v0.0.3: every launch plays an intro, which shows Home and then restores the active tab.
        check('active tab restored', await until(() => t.snapshot().activeId === 't1'));
        check('active view built', await until(() => t.hasView('t1')));
        check('background tab has no view yet', !t.hasView('t2'));
        t.activate('t2');
        check('view built on first activation', t.hasView('t2'));
        const b = ctx.getMainWindow().getBounds();
        check('window bounds restored', b.width === 900 && b.height === 650);
      }

      const failed = Object.entries(results).filter(([, ok]) => !ok).map(([n]) => n);
      process.stdout.write('S1CHECK ' + JSON.stringify({ phase, results, failed }) + '\n');
      setTimeout(() => app.quit(), 100);
    })
    .catch((e) => {
      process.stdout.write('S1CHECK ' + JSON.stringify({ phase, error: String(e && e.stack) }) + '\n');
      app.exit(1);
    });
}

module.exports = { start };
