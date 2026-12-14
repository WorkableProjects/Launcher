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

export const MODEL_OPTIONS = [
  ['claude-opus-5-5', 'Claude Opus 5.5'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5'],
  ['claude-fable-5-2', 'Claude Fable 5.2'],
];

export const MAX_CONVERSATIONS = 200;

export function capConversations(list) {
  // Newest first in the array; drop the oldest beyond the cap.
  return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_CONVERSATIONS);
}
