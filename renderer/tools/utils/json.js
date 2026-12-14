// JSON tools (S6). Pure. Errors carry a line and column found by our own scanner, so the
// answer does not depend on how the engine words its parse errors.

// Returns { pos, message } for the first syntax error, or null when text is valid JSON.
export function findJsonError(text) {
  let i = 0;
  const n = text.length;
  let fail = null;
  const err = (pos, message) => {
    if (!fail) fail = { pos, message };
    return false;
  };
  const ws = () => {
    while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++;
  };
  const describe = () => (i >= n ? 'Unexpected end of input' : "Unexpected character '" + text[i] + "'");

  function str() {
    i++; // opening quote
    while (i < n) {
      const c = text[i];
      if (c === '"') {
        i++;
        return true;
      }
      if (c < ' ') return err(i, 'Control character in string');
      if (c === '\\') {
        const e = text[i + 1];
        if (e === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) return err(i, 'Bad unicode escape');
          i += 6;
        } else if ('"\\/bfnrt'.includes(e || '\0')) i += 2;
        else return err(i, 'Bad escape');
      } else i++;
    }
    return err(i, 'Unterminated string');
  }
  function num() {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) return err(i, describe());
    i += m[0].length;
    return true;
  }
  function value(depth) {
    if (depth > 512) return err(i, 'Nested too deeply');
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      ws();
      if (text[i] === '}') {
        i++;
        return true;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') return err(i, i >= n ? 'Unexpected end of input' : 'Expected a property name in double quotes');
        if (!str()) return false;
        ws();
        if (text[i] !== ':') return err(i, i >= n ? 'Unexpected end of input' : "Expected ':'");
        i++;
        if (!value(depth + 1)) return false;
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          return true;
        }
        return err(i, i >= n ? 'Unexpected end of input' : "Expected ',' or '}'");
      }
    }
    if (c === '[') {
      i++;
      ws();
      if (text[i] === ']') {
        i++;
        return true;
      }
      for (;;) {
        if (!value(depth + 1)) return false;
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') {
          i++;
          return true;
        }
        return err(i, i >= n ? 'Unexpected end of input' : "Expected ',' or ']'");
      }
    }
    if (c === '"') return str();
    if (c === '-' || (c >= '0' && c <= '9')) return num();
    for (const word of ['true', 'false', 'null']) {
      if (text.startsWith(word, i)) {
        i += word.length;
        return true;
      }
    }
    return err(i, describe());
  }

  if (!value(0)) return fail;
  ws();
  if (i < n) return { pos: i, message: "Unexpected character '" + text[i] + "' after the value" };
  return null;
}

export function lineCol(text, pos) {
  let line = 1;
  let col = 1;
  for (let k = 0; k < pos && k < text.length; k++) {
    if (text[k] === '\n') {
      line++;
      col = 1;
    } else col++;
  }
  return { line, col };
}

// Returns { ok: true, value } or { ok: false, message, line, col }.
function parse(text) {
  if (!text.trim()) return { ok: false, message: 'Nothing to read. Paste some JSON.', line: 1, col: 1 };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    const e = findJsonError(text) || { pos: 0, message: 'Not valid JSON' };
    const { line, col } = lineCol(text, e.pos);
    return { ok: false, message: e.message + ' at line ' + line + ', column ' + col + '.', line, col };
  }
}

export function formatJson(text) {
  const r = parse(text);
  return r.ok ? { ok: true, output: JSON.stringify(r.value, null, 2) } : r;
}

export function minifyJson(text) {
  const r = parse(text);
  return r.ok ? { ok: true, output: JSON.stringify(r.value) } : r;
}

export function validateJson(text) {
  const r = parse(text);
  return r.ok ? { ok: true, output: 'Valid JSON.' } : r;
}
