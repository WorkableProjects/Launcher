// Discord Webhooks: pure logic (validation, payload building, history, sending with an injected fetch).
// Nothing here ever puts a webhook URL or token into an error string or a log.
'use strict';

const HOSTS = ['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com'];
const NAME_MAX = 40;
const HISTORY_MAX = 200;
const TIMEOUT_MS = 10000;
const LIMITS = {
  content: 2000,
  username: 80,
  embeds: 10,
  title: 256,
  description: 4096,
  fields: 25,
  fieldName: 256,
  fieldValue: 1024,
  footer: 2048,
  author: 256,
  total: 6000,
};

function fail(code, text) {
  return new Error('[' + code + '] ' + text);
}

function validateName(name) {
  if (typeof name !== 'string') throw fail('INVALID', 'Name is required.');
  const n = name.trim();
  if (n.length < 1 || n.length > NAME_MAX) throw fail('INVALID', 'Name must be 1 to ' + NAME_MAX + ' characters.');
  return n;
}

// Strict: https, a Discord host, /api/webhooks/<digits>/<token>, no query, hash, port or credentials.
function validateWebhookUrl(url) {
  const bad = fail('INVALID', 'That is not a Discord webhook URL.');
  if (typeof url !== 'string' || url.length > 300) throw bad;
  const m = /^https:\/\/([a-z.]+)\/api\/webhooks\/(\d{1,25})\/([A-Za-z0-9_-]+)$/.exec(url);
  if (!m || !HOSTS.includes(m[1])) throw bad;
  return url;
}

function isHttps(u) {
  if (typeof u !== 'string' || u.length > 2048) return false;
  try {
    const p = new URL(u);
    return p.protocol === 'https:' && !p.username && !p.password;
  } catch {
    return false;
  }
}

function str(v, max, label) {
  if (v == null) return undefined;
  if (typeof v !== 'string') throw fail('INVALID', label + ' must be text.');
  if (v.length > max) throw fail('INVALID', label + ' is longer than ' + max + ' characters.');
  return v;
}

function httpsUrl(v, label) {
  if (v == null || v === '') return undefined;
  if (!isHttps(v)) throw fail('INVALID', label + ' must be an https link.');
  return v;
}

function cleanEmbed(e, counter) {
  if (!e || typeof e !== 'object') throw fail('INVALID', 'Bad embed.');
  const out = {};
  const title = str(e.title, LIMITS.title, 'Embed title');
  if (title) out.title = title;
  const description = str(e.description, LIMITS.description, 'Embed description');
  if (description) out.description = description;
  const url = httpsUrl(e.url, 'Embed link');
  if (url) out.url = url;
  if (e.color != null) {
    if (!Number.isInteger(e.color) || e.color < 0 || e.color > 0xffffff) throw fail('INVALID', 'Embed colour is out of range.');
    out.color = e.color;
  }
  if (e.footer != null) {
    const text = str(e.footer && e.footer.text, LIMITS.footer, 'Embed footer');
    if (text) out.footer = { text };
  }
  if (e.author != null) {
    const name = str(e.author && e.author.name, LIMITS.author, 'Embed author');
    if (name) out.author = { name };
  }
  for (const key of ['image', 'thumbnail']) {
    if (e[key] != null) {
      const u = httpsUrl(e[key] && e[key].url, 'Embed ' + key + ' link');
      if (u) out[key] = { url: u };
    }
  }
  if (e.fields != null) {
    if (!Array.isArray(e.fields)) throw fail('INVALID', 'Embed fields must be a list.');
    if (e.fields.length > LIMITS.fields) throw fail('INVALID', 'An embed can have up to ' + LIMITS.fields + ' fields.');
    out.fields = e.fields.map((f) => {
      const name = str(f && f.name, LIMITS.fieldName, 'Field name');
      const value = str(f && f.value, LIMITS.fieldValue, 'Field value');
      if (!name || !value) throw fail('INVALID', 'Each field needs a name and a value.');
      counter.n += name.length + value.length;
      return { name, value, inline: f.inline === true };
    });
    if (!out.fields.length) delete out.fields;
  }
  counter.n += (out.title || '').length + (out.description || '').length;
  counter.n += (out.footer ? out.footer.text.length : 0) + (out.author ? out.author.name.length : 0);
  if (!out.title && !out.description && !out.fields && !out.image && !out.author && !out.footer && !out.thumbnail) {
    throw fail('INVALID', 'An embed needs a title, description, fields or an image.');
  }
  return out;
}

// payload from the renderer -> the JSON body for Discord. Throws [INVALID] with a plain message.
function buildBody(payload) {
  if (!payload || typeof payload !== 'object') throw fail('INVALID', 'Message is missing.');
  const body = {};
  const content = str(payload.content, LIMITS.content, 'Message');
  if (content && content.trim()) body.content = content;
  const username = str(payload.username, LIMITS.username, 'Username');
  if (username && username.trim()) body.username = username;
  const avatar = httpsUrl(payload.avatar_url, 'Avatar link');
  if (avatar) body.avatar_url = avatar;

  if (payload.embeds != null) {
    if (!Array.isArray(payload.embeds)) throw fail('INVALID', 'Embeds must be a list.');
    if (payload.embeds.length > LIMITS.embeds) throw fail('INVALID', 'A message can have up to ' + LIMITS.embeds + ' embeds.');
    const counter = { n: 0 };
    const embeds = payload.embeds.map((e) => cleanEmbed(e, counter));
    if (counter.n > LIMITS.total) throw fail('INVALID', 'Embeds can hold up to ' + LIMITS.total + ' characters in total.');
    if (embeds.length) body.embeds = embeds;
  }
  if (!body.content && !body.embeds) throw fail('INVALID', 'Add a message or an embed first.');

  const parse = [];
  if (payload.allowMentions === true) parse.push('users', 'roles');
  if (payload.mentionEveryone === true) parse.push('everyone');
  body.allowed_mentions = { parse };
  return body;
}

function previewOf(body) {
  if (body.content) return body.content.slice(0, 80);
  const e = body.embeds && body.embeds.find((x) => x.title);
  return e ? e.title.slice(0, 80) : '';
}

function addHistory(sends, entry) {
  return [entry, ...(Array.isArray(sends) ? sends : [])].slice(0, HISTORY_MAX);
}

// POST the body. `doFetch` is injected (Electron net.fetch or global fetch). Never throws; never leaks the URL.
async function sendBody({ url, body, doFetch, timeoutMs = TIMEOUT_MS }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await doFetch(url + '?wait=true', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (res.status === 429) {
      let secs = 1;
      try {
        const j = await res.json();
        if (j && Number.isFinite(j.retry_after)) secs = Math.max(1, Math.ceil(j.retry_after));
      } catch {
        // keep the default
      }
      return { ok: false, status: 429, error: 'Rate limited. Try again in ' + secs + ' s.' };
    }
    if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status };
    const known = {
      400: 'Discord rejected this message.',
      401: 'Discord no longer accepts this webhook.',
      403: 'Discord no longer accepts this webhook.',
      404: 'This webhook no longer exists on Discord.',
    };
    return { ok: false, status: res.status, error: known[res.status] || 'Discord returned an error (' + res.status + ').' };
  } catch (e) {
    const timedOut = ctl.signal.aborted;
    return {
      ok: false,
      status: 0,
      error: timedOut ? 'Discord did not answer in time.' : 'Could not reach Discord. Check your connection.',
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  HOSTS,
  NAME_MAX,
  HISTORY_MAX,
  LIMITS,
  validateName,
  validateWebhookUrl,
  buildBody,
  previewOf,
  addHistory,
  sendBody,
};
