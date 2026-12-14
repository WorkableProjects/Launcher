// Discord Webhooks (S5, main). URLs live in secrets as webhook:<id> and never reach the renderer.
'use strict';

const crypto = require('node:crypto');
const L = require('./webhooks/logic');

const isId = (id) => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);

function register(ctx, deps = {}) {
  const secrets = () => ctx.services.get('secrets');
  const doFetch = deps.fetch || ((...a) => require('electron').net.fetch(...a));
  let hooks = null; // { v, webhooks }
  let history = null; // { v, sends }

  const loadHooks = () => {
    if (!hooks) {
      const d = ctx.store.read('webhooks.json');
      hooks = { v: 1, webhooks: Array.isArray(d && d.webhooks) ? d.webhooks : [] };
    }
    return hooks;
  };
  const loadHistory = () => {
    if (!history) {
      const d = ctx.store.read('webhook-history.json');
      history = { v: 1, sends: Array.isArray(d && d.sends) ? d.sends : [] };
    }
    return history;
  };

  ctx.handle('webhooks:list', async () => loadHooks().webhooks.map(({ id, name, createdAt }) => ({ id, name, createdAt })));

  ctx.handle('webhooks:save', async (meta, args) => {
    const a = args || {};
    const name = L.validateName(a.name);
    const h = loadHooks();
    if (a.id != null) {
      if (!isId(a.id)) throw new Error('[INVALID] Unknown webhook.');
      const item = h.webhooks.find((w) => w.id === a.id);
      if (!item) throw new Error('[INVALID] Unknown webhook.');
      if (a.url != null && a.url !== '') {
        await secrets().set('webhook:' + item.id, L.validateWebhookUrl(a.url));
      }
      item.name = name;
      await ctx.store.write('webhooks.json', h);
      return item.id;
    }
    const url = L.validateWebhookUrl(a.url);
    const id = crypto.randomUUID();
    await secrets().set('webhook:' + id, url);
    h.webhooks.push({ id, name, createdAt: new Date().toISOString() });
    await ctx.store.write('webhooks.json', h);
    return id;
  });

  ctx.handle('webhooks:delete', async (meta, id) => {
    if (!isId(id)) throw new Error('[INVALID] Unknown webhook.');
    const h = loadHooks();
    h.webhooks = h.webhooks.filter((w) => w.id !== id);
    await ctx.store.write('webhooks.json', h);
    await secrets().delete('webhook:' + id);
  });

  ctx.handle('webhooks:send', async (meta, args) => {
    const a = args || {};
    if (!isId(a.id) || !loadHooks().webhooks.some((w) => w.id === a.id)) throw new Error('[INVALID] Unknown webhook.');
    const body = L.buildBody(a.payload);
    const url = await secrets().get('webhook:' + a.id);
    if (!url) throw new Error('[INVALID] This webhook has no saved URL. Edit it and add one.');
    // Check again at send time: the stored value must still be a Discord webhook URL (S9).
    try {
      L.validateWebhookUrl(url);
    } catch {
      throw new Error('[INVALID] This webhook has no valid saved URL. Edit it and add one.');
    }
    const result = await L.sendBody({ url, body, doFetch });
    const hist = loadHistory();
    hist.sends = L.addHistory(hist.sends, {
      id: crypto.randomUUID(),
      webhookId: a.id,
      sentAt: new Date().toISOString(),
      ok: result.ok,
      status: result.status,
      preview: L.previewOf(body),
    });
    await ctx.store.write('webhook-history.json', hist);
    return result;
  });

  ctx.handle('webhooks:history', async () => loadHistory().sends);
}

module.exports = { register };
