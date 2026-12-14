// AI Chat (S5, main). Bring-your-own Anthropic key from the Keychain-backed secrets service.
// The key and request bodies never leave this process and are never logged.
'use strict';

const crypto = require('node:crypto');
const { validateRequest, runStream } = require('./chat/logic');

function register(ctx, deps = {}) {
  const secrets = () => ctx.services.get('secrets');
  const SDK = deps.sdk || require('@anthropic-ai/sdk');
  const Anthropic = SDK.default || SDK;
  const active = new Map(); // requestId -> AbortController
  let hooked = null;

  // Abort every stream when the window closes.
  function hookWindow() {
    const win = ctx.getMainWindow && ctx.getMainWindow();
    if (!win || win === hooked) return;
    hooked = win;
    win.once('closed', () => {
      for (const c of active.values()) c.abort();
      active.clear();
      hooked = null;
    });
  }

  ctx.handle('chat:send', async (meta, args) => {
    const req = validateRequest(args);
    const key = await secrets().get('anthropic-key');
    if (!key) throw new Error('[INVALID] Add your Anthropic API key first.');
    hookWindow();

    const requestId = crypto.randomUUID();
    const controller = new AbortController();
    active.set(requestId, controller);
    const client = new Anthropic({ apiKey: key });
    const out = {
      chunk: (text) => ctx.emit('chat:chunk', { requestId, text }),
      done: ({ stopReason, usage }) => ctx.emit('chat:done', { requestId, stopReason, usage }),
      error: (message) => ctx.emit('chat:error', { requestId, message }),
    };
    // Stream in the background; the caller only needs the id.
    runStream({ client, E: Anthropic, req, signal: controller.signal, out })
      .catch(() => out.error('Claude returned an error (unknown).'))
      .finally(() => active.delete(requestId));
    return requestId;
  });

  ctx.handle('chat:abort', async (meta, requestId) => {
    const c = active.get(requestId);
    if (c) c.abort();
  });
}

module.exports = { register };
