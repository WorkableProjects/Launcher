# Store schema and shared types (S0)

The machine-readable contract is `shared/contract.js`. This file gives the field lists and the shapes it refers to. Change both together, only through the orchestrator.

## Where data lives

`~/Library/Application Support/Launcher/` (`LAUNCHER_DATA_DIR` overrides it for tests and the smoke run).

- JSON files below, one writer each. Written atomically (temp file and rename), mode `0600`, max 5 MB.
- Cookies, `localStorage` and IndexedDB of each app live in Electron's own partition folders (`Partitions/app-<slug>/`), managed by Electron, never touched by hand.
- Unreadable JSON is renamed to `<file>.corrupt-<time>` and treated as missing.

Every file carries `"v": 1` at the top level. A section that changes its file's shape bumps `v` and migrates on read.

## Files

| File | Owner | Writer | Renderer reads | Fields |
|---|---|---|---|---|
| `settings.json` | S2 | renderer | yes | `themeMode`: `auto` \| `light` \| `dark` \| `cyan` \| `pink` \| `system`. `intro`: `full` \| `short` \| `off` (S4 reads). `iconVariant`: `auto` \| `mono` (S8 reads through `dock:setVariant`). |
| `profile.json` | S2 | renderer | yes | `name` (string, max 40). `createdAt` (ISO). |
| `repo-cache.json` | S2 | renderer | yes | `fetchedAt` (ISO). `repos`: the tile list as the frontend builds it (`{ name, title, url, logo, homepage, pushedAt, description }[]`). |
| `launch-state.json` | S4 | renderer | yes | `firstRunAt`, `lastLaunchAt`, `lastIntroShownAt` (ISO). `launchCount` (number). `lastIntro`: `full` \| `welcome` \| `quick` \| `none`. |
| `ui-state.json` | S6 | renderer | yes | `sidebarOpen` (bool). `sidebarRail` (bool). `lastTool` (tool id or null). `recentApps` (repo names, newest first, max 10). `pinnedApps` (repo names, max 10). `collapsedGroups` (object). |
| `notes.json` | S6 | renderer | yes | `text` (string). `updatedAt` (ISO). |
| `status-cache.json` | S6 | renderer | yes | `results`: `{ url, ok, status, ms, checkedAt }[]`. |
| `chat-history.json` | S5 | renderer | yes | `conversations`: `{ id, title, createdAt, model, messages: { role: 'user' \| 'assistant', content, at }[] }[]`. Never holds the API key. |
| `window.json` | S1 | main | no | `bounds` `{ x, y, width, height }`. `maximized`, `fullscreen` (bool). |
| `tabs.json` | S1 | main | no | `tabs`: `{ id, repo, url }[]` in strip order. `activeId` (tab id or `home`). |
| `secrets.json` | S3 | main | no | `items`: `{ [name]: base64 safeStorage ciphertext }`. Names: see below. |
| `vault.json` | S3 | main | no | `settings.autoRestore`: `{ [repo]: bool }` (restore the key when the app reopens; missing means on). `entries`: `{ repo, area: 'local' \| 'session', key, cipher (base64 safeStorage), savedAt }[]`. |
| `webhooks.json` | S5 | main | no | `webhooks`: `{ id, name, createdAt }[]`. The URL is the secret `webhook:<id>`. |
| `webhook-history.json` | S5 | main | no | `sends`: `{ id, webhookId, sentAt, ok, status, preview }[]`, newest first, max 200. |
| `update-state.json` | S7 | main | no | `lastCheckAt` (ISO). `downloaded`: `{ version, path, sha256 }` or null. `skippedVersion`. |

## Secrets

Encrypted with Electron `safeStorage` (Keychain on macOS) by S3, stored in `secrets.json`.

| Name | Owner | Renderer can read it back |
|---|---|---|
| `github-token` | S2 | yes (the home page calls the GitHub API) |
| `anthropic-key` | S5 | no (chat runs in main) |
| `webhook:<id>` | S5 | no (sends run in main) |

`secrets:set`, `secrets:has` and `secrets:delete` work for any name above. `secrets:get` answers only for `RENDERER_SECRETS`.

## Shared types

```ts
type TabState = {
  id: string;              // stable for the tab's life, e.g. "t3"
  repo: string;            // exact repo name, e.g. "ChemistryWorks"
  title: string;           // page title, falls back to repo title
  url: string;
  host: string;            // shown next to the lock icon
  secure: boolean;         // https and a valid certificate
  favicon: string | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  crashed: boolean;        // render process gone: shell shows "This tab stopped. Reload"
  error: null | { code: number; description: string };  // failed load: shell shows the error panel
};

type VaultEntry = {
  repo: string;
  keys: { area: 'local' | 'session'; key: string; savedAt: string; present: boolean }[];
  autoRestore: boolean;
};

type UpdateState = {
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error' | 'manual' | 'current';
  current: string;           // running version
  version: string | null;    // newer version, if any
  progress: number | null;   // 0..1 while downloading
  error: string | null;
  releaseUrl: string | null; // for the manual fallback
  userInitiated?: boolean;   // true on events from a check the user started (errors are shown only then)
};
```

## Release manifest (`latest.json`)

Written by the macOS workflow (S8) and attached to every GitHub Release next to the DMG and zip. Read by the updater (S7) from `https://github.com/WorkableProjects/Launcher/releases/latest/download/latest.json`.

```json
{
  "version": "0.2.0",
  "pubDate": "2026-12-20T18:00:00Z",
  "notes": "Release notes text (may be empty)",
  "minimumSystemVersion": "12.0",
  "zip": { "name": "Itz-Workable-Launcher-0.2.0-universal-mac.zip", "url": "https://github.com/WorkableProjects/Launcher/releases/download/v0.2.0/Itz-Workable-Launcher-0.2.0-universal-mac.zip", "sha256": "<64 hex>", "size": 123456789 },
  "dmg": { "name": "Itz-Workable-Launcher-0.2.0-universal.dmg", "url": "https://github.com/WorkableProjects/Launcher/releases/download/v0.2.0/Itz-Workable-Launcher-0.2.0-universal.dmg", "sha256": "<64 hex>", "size": 123456789 }
}
```

`version` is semver without a leading `v`; the tag is `v<version>`. The zip holds `Itz Workable Launcher.app` at its root.

## Rules

- A file has exactly one writer. Others read it (renderer files through `store:read`, main files through `ctx.store.read`), never write.
- The renderer never sees `secrets.json`, `vault.json` or any secret except `github-token`.
- Data folder is the only place the app writes, apart from the updater's bundle swap (S7).
