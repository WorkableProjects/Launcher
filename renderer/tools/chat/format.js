// Safe message formatting: text -> blocks -> inline runs. Pure; the caller builds DOM nodes with textContent.

// Splits on ``` fences. An unclosed fence runs to the end (a reply that is still streaming).
export function parseBlocks(text) {
  const blocks = [];
  const lines = String(text).split('\n');
  let para = [];
  let code = null;
  const flush = () => {
    const t = para.join('\n').trim();
    if (t) blocks.push({ type: 'p', text: t });
    para = [];
  };
  for (const line of lines) {
    if (code) {
      if (/^\s*```\s*$/.test(line)) {
        blocks.push({ type: 'code', lang: code.lang, text: code.lines.join('\n') });
        code = null;
      } else code.lines.push(line);
      continue;
    }
    const open = /^\s*```\s*([\w+#.-]*)\s*$/.exec(line);
    if (open) {
      flush();
      code = { lang: open[1], lines: [] };
    } else if (line.trim() === '') flush();
    else para.push(line);
  }
  if (code) blocks.push({ type: 'code', lang: code.lang, text: code.lines.join('\n'), open: true });
  else flush();
  return blocks;
}

// `inline code` runs; everything else is plain text.
export function parseInline(text) {
  const runs = [];
  const re = /`([^`\n]+)`/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) runs.push({ code: false, text: text.slice(last, m.index) });
    runs.push({ code: true, text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) runs.push({ code: false, text: text.slice(last) });
  return runs;
}

export function titleFrom(text) {
  return String(text).trim().replace(/\s+/g, ' ').slice(0, 40);
}

// Models come from the shared contract (window.LAUNCHER_CONTRACT in the shell, globalThis in tests).
// Returns [[id, label], ...], default first. Reads the contract lazily; an injected contract wins.
export function modelOptions(contract) {
  const c = contract || globalThis.LAUNCHER_CONTRACT;
  const list = c && Array.isArray(c.CHAT_MODELS) ? c.CHAT_MODELS : [];
  return list.map((m) => [m.id, m.label]);
}

export const MAX_CONVERSATIONS = 200;
// The store refuses files over 5 MB; stay well under.
export const MAX_HISTORY_BYTES = 4 * 1024 * 1024;

const byteLength = (v) => new TextEncoder().encode(JSON.stringify(v)).length;

export function capConversations(list) {
  // Newest first in the array; drop the oldest beyond the cap.
  return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_CONVERSATIONS);
}

// Caps by count and by serialized size, dropping the oldest first. The newest chat always stays.
// Returns { list, dropped } where dropped is how many conversations were removed.
export function capHistory(list, maxBytes = MAX_HISTORY_BYTES) {
  const sorted = capConversations(list);
  let dropped = list.length - sorted.length;
  const sizes = sorted.map(byteLength);
  let total = sizes.reduce((a, b) => a + b, 0) + 40; // file wrapper
  let n = sorted.length;
  while (n > 1 && total > maxBytes) {
    n -= 1;
    total -= sizes[n] + 1;
    dropped += 1;
  }
  return { list: sorted.slice(0, n), dropped };
}

// What to do with a send that ended. Pure.
//   messages: the conversation's messages, last one is the unanswered user turn
//   text: assistant text streamed so far; failed: the send errored (not a plain stop)
// Returns { messages, restore, retry }:
//   messages: new array; partial assistant text is kept as the reply, an unanswered user turn is removed
//   restore: user text to put back in the composer (null when the turn was answered)
//   retry: text "Try again" resends (only for a failure with no reply)
export function settleSend(messages, text, failed, at = new Date().toISOString()) {
  const list = [...messages];
  if (text) {
    list.push({ role: 'assistant', content: text, at });
    return { messages: list, restore: null, retry: null };
  }
  const last = list[list.length - 1];
  if (last && last.role === 'user') {
    list.pop();
    return { messages: list, restore: last.content, retry: failed ? last.content : null };
  }
  return { messages: list, restore: null, retry: null };
}
