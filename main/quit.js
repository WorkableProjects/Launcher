// Quit coordinator (S9). One before-quit handler: run every registered quit task (capped), then the
// final flush, then let the app exit. app.quit() fires before-quit again; the state machine lets
// that second pass through only when all work is done.
'use strict';

function wireQuit(app, { tasks, flush, warn, capMs = 25000 }) {
  let state = 'running'; // running -> finishing -> done
  app.on('before-quit', (e) => {
    if (state === 'done') return;
    e.preventDefault();
    if (state === 'finishing') return;
    state = 'finishing';
    const all = Promise.allSettled(
      tasks.map(({ section, fn }) =>
        Promise.resolve()
          .then(fn)
          .catch((err) => warn('[' + section + '] quit task failed:', err && err.message)),
      ),
    );
    let timer;
    const cap = new Promise((resolve) => {
      timer = setTimeout(resolve, capMs);
    });
    Promise.race([all, cap])
      .then(() => flush())
      .catch((err) => warn('flush on quit failed:', err && err.message))
      .finally(() => {
        clearTimeout(timer);
        state = 'done';
        app.quit();
      });
  });
  return { state: () => state };
}

module.exports = { wireQuit };
