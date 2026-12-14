// Vault (S3): keeps an encrypted copy of the watched storage keys (contract VAULT_TARGETS) and
// restores them when a page loses them. Pure logic: storage, crypto and the tab bridge are injected.
'use strict';

const { MAX_VALUE } = require('./secrets');

const FILE = 'vault.json';

function fail(code, text) {
  return new Error('[' + code + '] ' + text);
}

function pretty(repo) {
  return String(repo).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

// Script run inside the tab to put a value back. Key and value are JSON-encoded, never concatenated raw.
// true when the tab's page is on the host it was opened on (S9). The tab may wander to another
// allowed org host; its storage there belongs to a different site, so the vault neither reads
// "missing" from it nor writes the key into it. Without a known start URL, allow (older callers).
function onStartHost(sender, startUrl) {
  if (!startUrl) return true;
  try {
    return new URL(sender.getURL()).host === new URL(startUrl).host;
  } catch {
    return false;
  }
}

function restoreScript(area, key, value) {
  const store = area === 'local' ? 'localStorage' : 'sessionStorage';
  return (
    '(() => { try { window.' + store + '.setItem(' + JSON.stringify(key) + ', ' + JSON.stringify(value) + '); return true; }' +
    ' catch (e) { return false; } })()'
  );
}

// deps:
//   store        { read(file), write(file, data) }
//   crypto       { isEncryptionAvailable, encryptString, decryptString }
//   targets      contract VAULT_TARGETS
//   emit(channel, payload)   used for vault:wiped
//   now()        ISO string
//   log(...)
function createVault({ store, crypto, targets, emit, now = () => new Date().toISOString(), log = () => {} }) {
  let state = null;
  // wcId -> { repo, sender, keys: Map<"area|key", 'present' | 'absent'> }
  const tabs = new Map();

  function load() {
    if (state) return state;
    const raw = store.read(FILE);
    const ok = raw && raw.v === 1;
    state = {
      v: 1,
      settings: { autoRestore: { ...(ok && raw.settings && raw.settings.autoRestore) } },
      entries: ok && Array.isArray(raw.entries) ? raw.entries.filter((e) => e && typeof e.cipher === 'string') : [],
    };
    return state;
  }

  const save = () => store.write(FILE, load());

  function target(repo, area, key) {
    const list = targets[repo];
    return list ? list.find((t) => t.area === area && t.key === key) || null : null;
  }

  function entry(repo, area, key) {
    return load().entries.find((e) => e.repo === repo && e.area === area && e.key === key) || null;
  }

  function requireCrypto() {
    if (!crypto.isEncryptionAvailable()) throw fail('FAILED', 'secure storage unavailable');
  }

  function decrypt(e) {
    requireCrypto();
    return crypto.decryptString(Buffer.from(e.cipher, 'base64'));
  }

  function isLive(t) {
    return !(t.sender && typeof t.sender.isDestroyed === 'function' && t.sender.isDestroyed());
  }

  function track(meta, repo) {
    const id = meta.sender.id;
    let t = tabs.get(id);
    if (!t || t.sender !== meta.sender) {
      t = { repo, sender: meta.sender, keys: new Map() };
      tabs.set(id, t);
      if (typeof meta.sender.once === 'function') meta.sender.once('destroyed', () => tabs.delete(id));
    }
    t.repo = repo;
    return t;
  }

  async function writeInto(sender, area, key, value, startUrl) {
    if (!onStartHost(sender, startUrl)) return false;
    try {
      return (await sender.executeJavaScript(restoreScript(area, key, value), true)) === true;
    } catch (e) {
      log('restore failed:', e.message);
      return false;
    }
  }

  // Called for every vault:capture from a tab. meta.tab.repo is trusted, the payload's repo is not (there is none).
  // Restore-on-open is on unless the user turned it off for that app (owner decision, S9).
  function autoOn(repo) {
    return load().settings.autoRestore[repo] !== false;
  }

  async function capture(meta, payload) {
    const repo = meta && meta.tab && meta.tab.repo;
    if (!repo || !meta.sender || !payload || typeof payload !== 'object') return { handled: false };
    const { area, key, value } = payload;
    if (!target(repo, area, key)) return { handled: false };
    if (value !== null && typeof value !== 'string') return { handled: false };
    if (typeof value === 'string' && Buffer.byteLength(value) > MAX_VALUE) return { handled: false };

    if (!onStartHost(meta.sender, meta.tab.startUrl)) return { handled: false };
    const t = track(meta, repo);
    t.startUrl = meta.tab.startUrl || t.startUrl || null;
    const slot = area + '|' + key;
    const was = t.keys.get(slot);

    if (typeof value === 'string') {
      t.keys.set(slot, 'present');
      const e = entry(repo, area, key);
      if (e) {
        let same;
        try {
          same = decrypt(e) === value;
        } catch {
          same = false; // unreadable old copy: overwrite it
        }
        if (same) return { handled: true, saved: false };
      }
      requireCrypto();
      const cipher = crypto.encryptString(value).toString('base64');
      const s = load();
      if (e) {
        e.cipher = cipher;
        e.savedAt = now();
      } else {
        s.entries.push({ repo, area, key, cipher, savedAt: now() });
      }
      await save();
      return { handled: true, saved: true };
    }

    // value === null: the key is gone in this tab. Two cases (owner decision, S9):
    //   missing  the first report from this tab has no key: the app was reopened (sessionStorage does
    //            not survive a restart). Restore it without asking, unless turned off for this app.
    //   removed  the key was there and went away while open: the user pressed Lock. Never restore on
    //            its own; the shell offers "Restore key".
    t.keys.set(slot, 'absent');
    const e = entry(repo, area, key);
    if (!e || was === 'absent') return { handled: true, wiped: false };
    const reason = was === 'present' ? 'removed' : 'missing';
    let restored = false;
    if (reason === 'missing' && autoOn(repo)) {
      try {
        restored = await writeInto(meta.sender, area, key, decrypt(e), meta.tab.startUrl);
      } catch (err) {
        log('auto restore failed:', err.message);
      }
      if (restored) t.keys.set(slot, 'present');
    }
    emit('vault:wiped', { repo, key, restored, reason });
    return { handled: true, wiped: true, restored, reason };
  }

  async function restore({ repo, key } = {}) {
    if (typeof repo !== 'string' || !targets[repo]) throw fail('INVALID', 'nothing saved for that app');
    const list = targets[repo].filter((t) => key === undefined || t.key === key);
    const saved = list.map((t) => ({ t, e: entry(repo, t.area, t.key) })).filter((x) => x.e);
    if (!saved.length) throw fail('INVALID', 'nothing saved for that app');
    const live = [...tabs.values()].filter((t) => t.repo === repo && isLive(t));
    if (!live.length) throw fail('FAILED', 'Open ' + pretty(repo) + ' first.');
    let wrote = 0;
    for (const { t, e } of saved) {
      const value = decrypt(e);
      for (const tab of live) {
        if (await writeInto(tab.sender, t.area, t.key, value, tab.startUrl)) {
          wrote++;
          tab.keys.set(t.area + '|' + t.key, 'present');
        }
      }
    }
    if (!wrote) throw fail('FAILED', 'Could not write the key into the open tab.');
  }

  function list() {
    const s = load();
    return Object.keys(targets).map((repo) => ({
      repo,
      keys: s.entries
        .filter((e) => e.repo === repo)
        .map((e) => ({
          area: e.area,
          key: e.key,
          savedAt: e.savedAt,
          present: [...tabs.values()].some((t) => t.repo === repo && isLive(t) && t.keys.get(e.area + '|' + e.key) === 'present'),
        })),
      autoRestore: autoOn(repo),
    }));
  }

  // match: (repoName) -> boolean, so callers can pass a slug comparison.
  async function forget({ repo, key } = {}, match = (r) => r === repo) {
    if (typeof repo !== 'string') throw fail('INVALID', 'repo required');
    const s = load();
    const before = s.entries.length;
    s.entries = s.entries.filter((e) => !(match(e.repo) && (key === undefined || e.key === key)));
    if (s.entries.length !== before) await save();
  }

  function getSettings() {
    const out = {};
    for (const repo of Object.keys(targets)) out[repo] = autoOn(repo);
    return { autoRestore: out };
  }

  async function setAutoRestore({ repo, on } = {}) {
    if (typeof repo !== 'string' || !targets[repo]) throw fail('INVALID', 'unknown app');
    if (typeof on !== 'boolean') throw fail('INVALID', 'on must be true or false');
    load().settings.autoRestore[repo] = on;
    await save();
  }

  function count(match) {
    return load().entries.filter((e) => match(e.repo)).length;
  }

  // For backups: decrypted entries and settings.
  function exportAll() {
    const s = load();
    return {
      settings: { autoRestore: { ...s.settings.autoRestore } },
      entries: s.entries.map((e) => ({ repo: e.repo, area: e.area, key: e.key, value: decrypt(e), savedAt: e.savedAt })),
    };
  }

  // Merge imported entries. Only watched targets are accepted. Returns the repos touched.
  async function importAll(data) {
    requireCrypto();
    const s = load();
    const repos = new Set();
    for (const e of data.entries) {
      if (!target(e.repo, e.area, e.key) || Buffer.byteLength(e.value) > MAX_VALUE) continue;
      const cipher = crypto.encryptString(e.value).toString('base64');
      const savedAt = typeof e.savedAt === 'string' ? e.savedAt : now();
      const cur = entry(e.repo, e.area, e.key);
      if (cur) {
        cur.cipher = cipher;
        cur.savedAt = savedAt;
      } else {
        s.entries.push({ repo: e.repo, area: e.area, key: e.key, cipher, savedAt });
      }
      repos.add(e.repo);
    }
    const ar = data.settings && data.settings.autoRestore;
    if (ar && typeof ar === 'object') {
      for (const [repo, on] of Object.entries(ar)) {
        if (targets[repo] && typeof on === 'boolean') s.settings.autoRestore[repo] = on;
      }
    }
    await save();
    return [...repos];
  }

  return { capture, restore, list, forget, getSettings, setAutoRestore, count, exportAll, importAll };
}

module.exports = { createVault, restoreScript };
