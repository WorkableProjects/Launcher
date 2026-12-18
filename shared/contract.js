// The shared contract for the macOS app (plan section 9, S0).
// Every section builds against this file. Change it only through the orchestrator.
//
// Used by main and tests (require) and by the shell page (<script src="/shared/contract.js">,
// which sets window.LAUNCHER_CONTRACT). It must stay dependency-free plain JS.
// The preload never loads it: sandboxed preloads cannot load local files, so the preload
// asks main for its channel list once at start-up (see BOOTSTRAP_CHANNEL).
(function (root) {
'use strict';

/* ------------------------------------------------------------------ */
/* App identity                                                        */
/* ------------------------------------------------------------------ */

const APP = Object.freeze({
  name: 'Itz Workable Launcher',
  bundleId: 'com.workableprojects.launcher',
  // Folder under ~/Library/Application Support/
  dataDir: 'Launcher',
  org: 'WorkableProjects',
  // Every bundled page is served from app://launcher/<repo path>, never file://.
  scheme: 'app',
  host: 'launcher',
  origin: 'app://launcher',
  shellPage: 'app://launcher/renderer/index.html',
});

// true for pages the app itself serves. Node's URL gives origin "null" for custom
// schemes, so compare protocol and host instead of origin.
function isShellUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === APP.scheme + ':' && u.host === APP.host;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

const SECTIONS = Object.freeze({
  S0: 'Foundation and contract',
  S1: 'Shell and tabs',
  S2: 'Home and first-run',
  S3: 'Saved data and vault',
  S4: 'Intro and motion',
  S5: 'Tools A: AI Chat and Webhooks',
  S6: 'Tools B: Notes, Status, utilities, Quick Launch',
  S7: 'Updater',
  S8: 'Build, packaging and branding pipeline',
});

/* ------------------------------------------------------------------ */
/* Main-process modules                                                */
/* ------------------------------------------------------------------ */
// main/index.js loads each module below if its file exists, in this order.
// A module exports:
//   register(ctx)           required. ctx is scoped to the module's section (see main/index.js).
//   services                optional object, published as ctx.services.get(<service>).
// main/window.js is special: it exports createMainWindow(ctx) -> BrowserWindow.
// A missing module is skipped and logged, so the app runs at every stage of the build.

const MAIN_MODULES = Object.freeze([
  { section: 'S1', path: 'main/window.js', service: 'window' },
  { section: 'S1', path: 'main/menu.js', service: null },
  { section: 'S1', path: 'main/tabs/index.js', service: 'tabs' },
  { section: 'S3', path: 'main/session.js', service: 'sessions' },
  { section: 'S3', path: 'main/vault/index.js', service: 'secrets' },
  { section: 'S5', path: 'main/tools/chat.js', service: null },
  { section: 'S5', path: 'main/tools/webhooks.js', service: null },
  { section: 'S6', path: 'main/tray.js', service: null },
  { section: 'S6', path: 'main/hotkey.js', service: null },
  { section: 'S6', path: 'main/tools/status.js', service: null },
  { section: 'S6', path: 'main/tools/clipboard.js', service: null },
  { section: 'S7', path: 'main/updater/index.js', service: 'updates' },
  { section: 'S8', path: 'main/dock-icon.js', service: 'dock' },
]);

// Main-to-main services. Shapes are fixed; only the owner implements them.
// All methods may be async (callers always await).
const SERVICES = Object.freeze({
  window: {
    owner: 'S1',
    methods: {
      get: '() -> BrowserWindow | null',
      show: '() -> void            // show, focus and un-minimise the main window',
    },
  },
  tabs: {
    owner: 'S1',
    methods: {
      open: '({ repo, url }) -> tabId',
      activate: "(tabId | 'home') -> void",
      list: '() -> TabState[]',
      byWebContentsId: '(id) -> { tabId, repo, partition } | null   // used to validate tab senders',
    },
  },
  sessions: {
    owner: 'S3',
    methods: {
      forRepo: '(repo) -> Electron.Session   // persist:app-<slug>, configured once',
    },
  },
  secrets: {
    owner: 'S3',
    methods: {
      get: '(name) -> string | null',
      set: '(name, value) -> void',
      delete: '(name) -> void',
      has: '(name) -> boolean',
    },
  },
  updates: {
    owner: 'S7',
    methods: {
      getState: '() -> UpdateState',
      check: '() -> UpdateState',
    },
  },
  dock: {
    owner: 'S8',
    methods: {
      setVariant: "('auto' | 'mono') -> void",
    },
  },
});

/* ------------------------------------------------------------------ */
/* Partitions and navigation                                           */
/* ------------------------------------------------------------------ */

// The shell (home, tools, settings) has its own partition.
const SHELL_PARTITION = 'persist:shell';

function repoSlug(repo) {
  return String(repo).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// One persistent partition per app: cookies, localStorage and IndexedDB survive restarts.
function appPartition(repo) {
  const slug = repoSlug(repo);
  if (!slug) throw new Error('appPartition: empty repo name');
  return 'persist:app-' + slug;
}

// Apps closed in the Launcher (owner decision, 2026-12-18): Chemistry Works' Google sign-in does
// not work inside an app tab yet. A locked app is hidden from Home, the sidebar, the palette, the
// menu-bar and Dock menus, and main refuses to open, restore or navigate a tab to it. No code was
// removed. There is deliberately no setting, menu item or environment variable that reopens it:
// to reopen an app, remove its name here (an agent's code change, shipped in a new build).
const LOCKED_APPS = Object.freeze(['ChemistryWorks']);

// Case, spaces and punctuation ignored: "Chemistry-Works" and "chemistryworks" are both locked.
function lockKey(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isLockedApp(name) {
  if (typeof name !== 'string') return false;
  const key = lockKey(name);
  return !!key && LOCKED_APPS.some((n) => lockKey(n) === key);
}

// true for a locked app's site on the org host (https://workableprojects.github.io/<App>/...).
function isLockedUrl(url) {
  try {
    const u = new URL(url);
    if (!ORG_HOSTS.includes(u.hostname.toLowerCase())) return false;
    return isLockedApp(decodeURIComponent(u.pathname.split('/')[1] || ''));
  } catch {
    return false;
  }
}

// Hosts every app tab may navigate to, in addition to the tab's own start host.
const ORG_HOSTS = Object.freeze(['workableprojects.github.io']);
// Hosts that open in a controlled popup sharing the opener's partition:
// Discord OAuth (Zuno) and Google Identity Services sign-in (Chemistry Works).
const AUTH_POPUP_HOSTS = Object.freeze(['discord.com', 'discordapp.com', 'www.discord.com', 'accounts.google.com']);

// true if `url` may load inside a tab whose start URL was `startUrl`.
// Anything else opens in the default browser.
function isAllowedTabNavigation(url, startUrl) {
  let u;
  let s;
  try {
    u = new URL(url);
    s = new URL(startUrl);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return host === s.hostname.toLowerCase() || ORG_HOSTS.includes(host);
}

function isAuthPopup(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && AUTH_POPUP_HOSTS.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isGoogleAuth(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return u.protocol === 'https:' && (host === 'google.com' || host.endsWith('.google.com') || host === 'googleapis.com' || host.endsWith('.googleapis.com'));
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */
// kind:
//   invoke  renderer -> main, returns a promise   launcher.<ns>.<method>(...args)
//   send    renderer -> main, no reply            launcher.<ns>.<method>(...args)
//   event   main -> renderer                      launcher.on('<channel>', cb) -> unsubscribe
// from: which renderer may call it. 'shell' = the main window's own page (app://launcher).
//       'tab' = an app tab's preload (preload/tab.js). Main rejects any other sender.
// owner: the only section that may register a handler for (or emit) the channel.
// The preload exposes exactly these channels and nothing else.
//
// Errors: a rejected invoke carries an Error whose message starts with a code in brackets,
// e.g. "[NOT_IMPLEMENTED] tabs:open", "[FORBIDDEN] ...", "[INVALID] ...", "[FAILED] ...".

const BOOTSTRAP_CHANNEL = 'contract:bootstrap'; // sync, preload only, answered by main/index.js

const CHANNELS = Object.freeze({
  // App (S0)
  'app:info': { kind: 'invoke', from: 'shell', owner: 'S0', sig: '() -> { name, version, platform, arch, dataDir, smoke, branding: { wMark, tray, dmgBackground } }' },
  'app:openExternal': { kind: 'invoke', from: 'shell', owner: 'S0', sig: '(url) -> void   // https: and mailto: only' },
  'app:getAppearance': { kind: 'invoke', from: 'shell', owner: 'S0', sig: '() -> { dark, reducedMotion }' },
  'app:appearance': { kind: 'event', from: 'shell', owner: 'S0', sig: '{ dark, reducedMotion }' },
  'app:rendererReady': { kind: 'send', from: 'shell', owner: 'S0', sig: '({ mounted: string[], failed: {id, error}[], ms })' },
  'menu:command': { kind: 'event', from: 'shell', owner: 'S1', sig: '{ command }   // see MENU_COMMANDS' },

  // Store (S0 implements; each file has one writer, see STORE_FILES)
  'store:read': { kind: 'invoke', from: 'shell', owner: 'S0', sig: '(file) -> object | null' },
  'store:write': { kind: 'invoke', from: 'shell', owner: 'S0', sig: '(file, data) -> void   // whole-file replace' },

  // Secrets in Keychain-backed storage (S3). Renderer may only read RENDERER_SECRETS.
  'secrets:has': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '(name) -> boolean' },
  'secrets:get': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '(name) -> string | null   // RENDERER_SECRETS only' },
  'secrets:set': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '(name, value) -> void' },
  'secrets:delete': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '(name) -> void' },

  // Tabs (S1)
  'tabs:list': { kind: 'invoke', from: 'shell', owner: 'S1', sig: '() -> { tabs: TabState[], activeId }' },
  'tabs:open': { kind: 'invoke', from: 'shell', owner: 'S1', sig: '({ repo, url, fromRect? }) -> tabId   // reuses an open tab for the same repo' },
  'tabs:close': { kind: 'invoke', from: 'shell', owner: 'S1', sig: '(tabId) -> void' },
  'tabs:activate': { kind: 'invoke', from: 'shell', owner: 'S1', sig: "(tabId | 'home') -> void" },
  'tabs:move': { kind: 'invoke', from: 'shell', owner: 'S1', sig: '(tabId, toIndex) -> void' },
  'tabs:duplicate': { kind: 'invoke', from: 'shell', owner: 'S1', sig: '(tabId) -> tabId' },
  'tabs:back': { kind: 'invoke', from: 'shell', owner: 'S1', sig: '(tabId) -> void' },
  'tabs:forward': { kind: 'invoke', from: 'shell', owner: 'S1', sig: '(tabId) -> void' },
  'tabs:reload': { kind: 'invoke', from: 'shell', owner: 'S1', sig: '(tabId) -> void' },
  'tab:prompt': { kind: 'sync', from: 'tab', owner: 'S1', sig: '({ message, defaultValue }) -> string | null   // native prompt for embedded pages' },
  'tabs:setContentBounds': { kind: 'send', from: 'shell', owner: 'S1', sig: '({ x, y, width, height })   // CSS px of #view, sent by the shell' },
  'tabs:changed': { kind: 'event', from: 'shell', owner: 'S1', sig: '{ tabs: TabState[], activeId }' },

  // Saved data and vault (S3)
  'vault:list': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '() -> VaultEntry[]' },
  'vault:restore': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '({ repo, key }) -> void' },
  'vault:forget': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '({ repo, key? }) -> void   // drops the saved copy only' },
  'vault:getSettings': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '() -> { autoRestore: { [repo]: boolean } }   // restore on open, default true' },
  'vault:setAutoRestore': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '({ repo, on }) -> void' },
  'vault:wiped': { kind: 'event', from: 'shell', owner: 'S3', sig: "{ repo, key, restored, reason: 'missing' | 'removed' }   // missing: app reopened (restored quietly unless turned off); removed: Lock pressed (offered, never auto)" },
  'vault:capture': { kind: 'send', from: 'tab', owner: 'S3', sig: "({ area: 'local' | 'session', key, value | null })" },
  'data:list': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '() -> { repo, partition, bytes, vaultKeys }[]' },
  'data:clear': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '({ repo }) -> void   // cookies, storage and saved keys for one app' },
  'data:export': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '({ passphrase }) -> { saved: boolean, path? }   // native save dialog' },
  'data:import': { kind: 'invoke', from: 'shell', owner: 'S3', sig: '({ passphrase }) -> { imported: boolean, repos? }   // native open dialog' },

  // AI Chat (S5)
  'chat:send': { kind: 'invoke', from: 'shell', owner: 'S5', sig: '({ messages, model?, system? }) -> requestId' },
  'chat:abort': { kind: 'invoke', from: 'shell', owner: 'S5', sig: '(requestId) -> void' },
  'chat:chunk': { kind: 'event', from: 'shell', owner: 'S5', sig: '{ requestId, text }' },
  'chat:done': { kind: 'event', from: 'shell', owner: 'S5', sig: '{ requestId, stopReason, usage }' },
  'chat:error': { kind: 'event', from: 'shell', owner: 'S5', sig: '{ requestId, message }' },

  // Discord Webhooks (S5). URLs live in secrets as webhook:<id>, never in the renderer.
  'webhooks:list': { kind: 'invoke', from: 'shell', owner: 'S5', sig: '() -> { id, name, createdAt }[]' },
  'webhooks:save': { kind: 'invoke', from: 'shell', owner: 'S5', sig: '({ id?, name, url? }) -> id' },
  'webhooks:delete': { kind: 'invoke', from: 'shell', owner: 'S5', sig: '(id) -> void' },
  'webhooks:send': { kind: 'invoke', from: 'shell', owner: 'S5', sig: '({ id, payload }) -> { ok, status, error? }' },
  'webhooks:history': { kind: 'invoke', from: 'shell', owner: 'S5', sig: '() -> { id, webhookId, sentAt, ok, status, preview }[]' },

  // App Status (S6). Pinged from main to avoid CORS.
  'status:ping': { kind: 'invoke', from: 'shell', owner: 'S6', sig: '(urls[]) -> { url, ok, status, ms, checkedAt }[]' },

  // Clipboard history (S6). Off by default, kept in memory only, never written to disk.
  'clip:getState': { kind: 'invoke', from: 'shell', owner: 'S6', sig: '() -> { enabled, items: { id, text, at }[] }' },
  'clip:setEnabled': { kind: 'invoke', from: 'shell', owner: 'S6', sig: '(on) -> void   // off also clears the history' },
  'clip:copy': { kind: 'invoke', from: 'shell', owner: 'S6', sig: '(id) -> void   // puts an item back on the clipboard' },
  'clip:clear': { kind: 'invoke', from: 'shell', owner: 'S6', sig: '() -> void' },
  'clip:changed': { kind: 'event', from: 'shell', owner: 'S6', sig: '{ enabled, items }' },

  // Updater (S7)
  'updates:getState': { kind: 'invoke', from: 'shell', owner: 'S7', sig: '() -> UpdateState' },
  'updates:check': { kind: 'invoke', from: 'shell', owner: 'S7', sig: '() -> UpdateState' },
  'updates:install': { kind: 'invoke', from: 'shell', owner: 'S7', sig: '() -> void   // restart to update' },
  'updates:state': { kind: 'event', from: 'shell', owner: 'S7', sig: 'UpdateState' },

  // Dock icon (S8)
  'dock:setVariant': { kind: 'invoke', from: 'shell', owner: 'S8', sig: "('auto' | 'mono') -> void" },
});

// Commands carried by the menu:command event (menu, tray and hotkey all emit these).
const MENU_COMMANDS = Object.freeze([
  'tab:new', // Cmd+T: show the app picker
  'tab:close', // Cmd+W
  'tab:next', // Cmd+Shift+]
  'tab:prev', // Cmd+Shift+[
  'tab:select', // Cmd+1..9, payload { command, index }
  'tab:duplicate',
  'tab:reload', // Cmd+R
  'tab:back', // Cmd+[
  'tab:forward', // Cmd+]
  'palette:open', // Cmd+K
  'sidebar:toggle', // Cmd+Shift+S
  'view:home', // Cmd+Shift+H
  'view:settings', // Cmd+,
  'view:data',
  'tool:open', // payload { command, tool }
  'find', // Cmd+F, reserved
]);

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */
// JSON files in <userData> = ~/Library/Application Support/Launcher/.
// writer: 'renderer' (via store:write) or 'main' (via ctx.store in main). owner: the section.
// rendererRead: whether store:read may return it. Full field list: shared/store-schema.md.

const STORE_FILES = Object.freeze({
  'settings.json': { owner: 'S2', writer: 'renderer', rendererRead: true },
  'profile.json': { owner: 'S2', writer: 'renderer', rendererRead: true },
  'repo-cache.json': { owner: 'S2', writer: 'renderer', rendererRead: true },
  'launch-state.json': { owner: 'S4', writer: 'renderer', rendererRead: true },
  'ui-state.json': { owner: 'S6', writer: 'renderer', rendererRead: true },
  'notes.json': { owner: 'S6', writer: 'renderer', rendererRead: true },
  'status-cache.json': { owner: 'S6', writer: 'renderer', rendererRead: true },
  'chat-history.json': { owner: 'S5', writer: 'renderer', rendererRead: true },
  'window.json': { owner: 'S1', writer: 'main', rendererRead: false },
  'tabs.json': { owner: 'S1', writer: 'main', rendererRead: false },
  'secrets.json': { owner: 'S3', writer: 'main', rendererRead: false },
  'vault.json': { owner: 'S3', writer: 'main', rendererRead: false },
  'webhooks.json': { owner: 'S5', writer: 'main', rendererRead: false },
  'webhook-history.json': { owner: 'S5', writer: 'main', rendererRead: false },
  'update-state.json': { owner: 'S7', writer: 'main', rendererRead: false },
});

// Secret names. Values are encrypted with safeStorage (Keychain) by S3.
const SECRETS = Object.freeze({
  'github-token': { owner: 'S2' },
  'anthropic-key': { owner: 'S5' },
  'webhook:*': { owner: 'S5' }, // webhook:<id>
});
// The only secrets the renderer may read back (the home page calls the GitHub API itself).
const RENDERER_SECRETS = Object.freeze(['github-token']);
// The only secrets the renderer may set or delete (S9). Webhook URLs go through webhooks:save,
// which validates them; the renderer never writes webhook:* directly.
const RENDERER_WRITABLE_SECRETS = Object.freeze(['github-token', 'anthropic-key']);

function secretOwner(name) {
  if (SECRETS[name]) return SECRETS[name].owner;
  const prefix = String(name).split(':')[0];
  return SECRETS[prefix + ':*'] ? SECRETS[prefix + ':*'].owner : null;
}

/* ------------------------------------------------------------------ */
/* Renderer modules                                                    */
/* ------------------------------------------------------------------ */
// renderer/main.js (S0) imports each entry if present and calls mount(ctx).
// ctx = { api: window.launcher, slot: HTMLElement, bus, shell }   (see renderer/main.js)
// Tools are not mounted at start: each exports `tool` = { id, title, keywords, mount(el, ctx), unmount?() }
// and the shell mounts it into #view when opened.

const RENDERER_MODULES = Object.freeze([
  { id: 'tabs', section: 'S1', entry: 'renderer/tabs/index.js', slot: 'tabstrip' },
  { id: 'home', section: 'S2', entry: 'renderer/home/index.js', slot: 'home' },
  { id: 'settings', section: 'S2', entry: 'renderer/settings/index.js', slot: 'settings' },
  { id: 'data', section: 'S3', entry: 'renderer/data/index.js', slot: 'data' },
  { id: 'motion', section: 'S4', entry: 'renderer/motion/index.js', slot: null },
  { id: 'intro', section: 'S4', entry: 'renderer/intro/index.js', slot: 'intro' },
  { id: 'sidebar', section: 'S6', entry: 'renderer/sidebar/index.js', slot: 'sidebar' },
  { id: 'palette', section: 'S6', entry: 'renderer/palette/index.js', slot: 'palette' },
  { id: 'updates', section: 'S7', entry: 'renderer/updates/index.js', slot: 'toasts' },
]);

const TOOLS = Object.freeze([
  { id: 'chat', section: 'S5', entry: 'renderer/tools/chat/index.js', title: 'AI Chat' },
  { id: 'webhooks', section: 'S5', entry: 'renderer/tools/webhooks/index.js', title: 'Discord Webhooks' },
  { id: 'notes', section: 'S6', entry: 'renderer/tools/notes/index.js', title: 'Notes' },
  { id: 'status', section: 'S6', entry: 'renderer/tools/status/index.js', title: 'App Status' },
  { id: 'utils', section: 'S6', entry: 'renderer/tools/utils/index.js', title: 'Utilities' },
]);

// Renderer bus events (in-page only, never IPC). Payload shapes in brackets.
const BUS_EVENTS = Object.freeze([
  'view:show', // { view: 'home' | 'settings' | 'data' | 'tool', tool? }   shell switches #view
  'view:shown', // { view, tool? }                                          emitted after the switch
  'theme:changed', // { mode, theme }   S2 emits after applying data-theme
  'profile:changed', // { name }         S2
  'intro:start', // {}                  S4
  'intro:done', // { skipped }          S4, also emitted at once when no intro plays
  'intro:preview', // {}                S2/S6 -> S4, plays full intro without updating gate timestamp
  'home:ready', // {}                   S2, tiles rendered (S4 staggers them in)
  'tab:opening', // { repo, fromRect }  S2, just before tabs.open from a tile (S4 animates from fromRect)
  'palette:open', // {}                 S6
  'sidebar:reset', // {}                S2 -> S6, resets sidebar layout to default
  'ui:changed', // { pinnedApps?, recentApps?, statusByUrl? }   in-page sync between Home/Sidebar/Status
  'toast', // { text, tone?, action?: { label, run }, timeout? }   any section; rendered by the shell
]);

// Storage keys the vault watches, per repo (plan 3.2). Only these are ever captured.
// ChemistryWorks: js/lib/storage.js prefixes keys with "cw:" and JSON-encodes values;
// js/lib/admin-session.js keeps the admin key in sessionStorage, so it is gone after every
// restart and when the user presses Lock.
const VAULT_TARGETS = Object.freeze({
  ChemistryWorks: Object.freeze([{ area: 'session', key: 'cw:adminKey', label: 'Admin key' }]),
});

// AI Chat models (S5), default first. fallback: whether server-side refusal fallbacks apply.
const CHAT_MODELS = Object.freeze([
  Object.freeze({ id: 'claude-opus-5-5', label: 'Claude Opus 5.5', fallback: true }),
  Object.freeze({ id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', fallback: true }),
  Object.freeze({ id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', fallback: false }),
  Object.freeze({ id: 'claude-fable-5-2', label: 'Claude Fable 5.2', fallback: true }),
]);

// App tabs load this preload (S3 owns it): it reports storage changes over vault:capture.
const TAB_PRELOAD = 'preload/tab.js';

const CONTRACT = Object.freeze({
  APP,
  TAB_PRELOAD,
  CHAT_MODELS,
  VAULT_TARGETS,
  isShellUrl,
  SECTIONS,
  MAIN_MODULES,
  SERVICES,
  SHELL_PARTITION,
  repoSlug,
  appPartition,
  ORG_HOSTS,
  LOCKED_APPS,
  isLockedApp,
  isLockedUrl,
  AUTH_POPUP_HOSTS,
  isGoogleAuth,
  isAllowedTabNavigation,
  isAuthPopup,
  BOOTSTRAP_CHANNEL,
  CHANNELS,
  MENU_COMMANDS,
  STORE_FILES,
  SECRETS,
  RENDERER_SECRETS,
  RENDERER_WRITABLE_SECRETS,
  secretOwner,
  RENDERER_MODULES,
  TOOLS,
  BUS_EVENTS,
});

if (typeof module !== 'undefined' && module.exports) module.exports = CONTRACT;
else root.LAUNCHER_CONTRACT = CONTRACT;
})(typeof globalThis !== 'undefined' ? globalThis : this);
