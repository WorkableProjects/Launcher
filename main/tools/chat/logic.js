// AI Chat: pure logic (request building, error mapping, chunk coalescing). No Electron, no network.
'use strict';

const MODELS = Object.freeze([
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', fallback: true },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', fallback: true },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', fallback: false },
  { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', fallback: true },
]);
const DEFAULT_MODEL = MODELS[0].id;
const MAX_TOKENS = 64000;
const MAX_BYTES = 400 * 1024;
const MAX_SYSTEM = 4000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

function fail(code, text) {
  return new Error('[' + code + '] ' + text);
}

// Validates { messages, model?, system? } from the renderer. Returns { model, messages, system }.
function validateRequest(req) {
  if (!req || typeof req !== 'object') throw fail('INVALID', 'Request is missing.');
  const model = req.model == null ? DEFAULT_MODEL : req.model;
  if (!MODELS.some((m) => m.id === model)) throw fail('INVALID', 'Unknown model.');

  const { messages } = req;
  if (!Array.isArray(messages) || messages.length === 0) throw fail('INVALID', 'Add a message first.');
  let bytes = 0;
  const clean = messages.map((m, i) => {
    if (!m || typeof m !== 'object') throw fail('INVALID', 'Bad message.');
    const expected = i % 2 === 0 ? 'user' : 'assistant';
    if (m.role !== expected) throw fail('INVALID', 'Messages must alternate, starting with the user.');
    if (typeof m.content !== 'string' || m.content.trim() === '') throw fail('INVALID', 'Messages cannot be empty.');
    bytes += Buffer.byteLength(m.content);
    return { role: m.role, content: m.content };
  });
  if (clean[clean.length - 1].role !== 'user') throw fail('INVALID', 'The last message must be from the user.');

  let system;
  if (req.system != null) {
    if (typeof req.system !== 'string') throw fail('INVALID', 'System prompt must be text.');
    if (req.system.length > MAX_SYSTEM) throw fail('INVALID', 'System prompt is too long.');
    bytes += Buffer.byteLength(req.system);
    if (req.system.trim()) system = req.system;
  }
  if (bytes > MAX_BYTES) throw fail('INVALID', 'This conversation is too long. Start a new chat.');
  return { model, messages: clean, system };
}

// Params for client.beta.messages.stream (fallback models) or client.messages.stream (others).
// No thinking, temperature, top_p, top_k: these models reject them.
function buildParams({ model, messages, system }) {
  const meta = MODELS.find((m) => m.id === model);
  const params = {
    model,
    max_tokens: MAX_TOKENS,
    messages,
    output_config: { effort: 'medium' },
  };
  if (system) params.system = system;
  const beta = Boolean(meta && meta.fallback);
  if (beta) {
    params.betas = [FALLBACK_BETA];
    params.fallbacks = 'default';
  }
  return { params, beta };
}

// Plain message for an SDK error. `E` is the SDK's export object (Anthropic.AuthenticationError etc.),
// passed in so tests can supply the real classes or fakes.
function mapError(err, E) {
  if (E.APIUserAbortError && err instanceof E.APIUserAbortError) return null; // user stopped it
  if (E.AuthenticationError && err instanceof E.AuthenticationError) return 'The API key was rejected.';
  if (E.RateLimitError && err instanceof E.RateLimitError) return 'Rate limited. Try again in a moment.';
  if (E.APIConnectionError && err instanceof E.APIConnectionError) {
    return 'Could not reach Anthropic. Check your connection.';
  }
  if (E.APIError && err instanceof E.APIError) return 'Claude returned an error (' + (err.status || 'unknown') + ').';
  return 'Claude returned an error (unknown).';
}

// Emits buffered text at most once per `ms`. Timers are injectable for tests.
function createCoalescer(emit, ms = 30, timers = { set: setTimeout, clear: clearTimeout }) {
  let buf = '';
  let t = null;
  function flush() {
    if (t) {
      timers.clear(t);
      t = null;
    }
    if (buf) {
      const text = buf;
      buf = '';
      emit(text);
    }
  }
  return {
    push(text) {
      if (!text) return;
      buf += text;
      if (!t) t = timers.set(flush, ms);
    },
    flush,
  };
}

// Runs one request against a client. Emits through `out` ({ chunk, done, error }); returns when finished.
// `client` needs messages.stream / beta.messages.stream returning a stream with .on('text'), .finalMessage(), .abort().
async function runStream({ client, E, req, signal, out, timers }) {
  const { params, beta } = buildParams(req);
  const co = createCoalescer(out.chunk, 30, timers);
  try {
    const api = beta ? client.beta.messages : client.messages;
    const stream = api.stream(params, { signal });
    stream.on('text', (t) => co.push(t));
    const msg = await stream.finalMessage();
    co.flush();
    if (msg.stop_reason === 'refusal') {
      out.error('Claude declined this request.');
      return;
    }
    const u = msg.usage || {};
    out.done({
      stopReason: msg.stop_reason,
      usage: { input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0 },
    });
  } catch (err) {
    co.flush();
    if (signal && signal.aborted) {
      out.done({ stopReason: 'aborted', usage: { input_tokens: 0, output_tokens: 0 } });
      return;
    }
    const text = mapError(err, E);
    if (text === null) out.done({ stopReason: 'aborted', usage: { input_tokens: 0, output_tokens: 0 } });
    else out.error(text);
  }
}

module.exports = {
  MODELS,
  DEFAULT_MODEL,
  MAX_TOKENS,
  MAX_BYTES,
  FALLBACK_BETA,
  validateRequest,
  buildParams,
  mapError,
  createCoalescer,
  runStream,
};
