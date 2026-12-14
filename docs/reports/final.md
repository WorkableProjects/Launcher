# Final integration and review (S9)

Status: **done, with the items in "Needs a human on a real Mac" still open.** Every step of plan 9.5 ran; none is red or skipped. Where a step cannot run in this Linux sandbox, it ran on the GitHub Actions macOS runner, and this report says which.

Green macOS build: https://github.com/WorkableProjects/Launcher/actions/runs/49243129674 (commit `fd3d73a`; the latest code change). Universal DMG and zip uploaded as the `macos-build` artifact (465 MB together; each file about 229 MB).

## 1. Clean build check
A fresh clone of `app-macOS` into an empty folder:

| Command | Result |
|---|---|
| `npm ci` | ok |
| `npm run lint` | clean |
| `npm test` | 234 pass, 0 fail, 1 skipped (macOS-only icon check; runs on the CI runner) |
| `npm run smoke` | `SMOKE OK`, shell ready in about 260 to 340 ms, all nine renderer modules mounted |
| `node scripts/build-icons.js --check` | inputs OK |

## 2. Smoke test (driven in Electron under Xvfb)
Each section's own Electron check was re-run after every S9 change: `check-s1` (tabs open, close, reorder, restore lazily, error panel, two launches), `check-s3` (secrets, vault capture, wipe, restore, auto-restore against the real tab preload), `check-s4` (19 checks: every intro length, settings, skip, reduced motion, no hidden tiles), `check-s6` (19 checks: sidebar, palette, notes, utilities, status allow-list), `check-s7` (update reaches ready, verified, toast, bundle swap; damaged download refused). All pass.

Driven by hand with Playwright on top of those:
- Home loads the live repo list; clicking a tile opens the app in its own tab (Chemistry Works, Zuno); the new tab stays hidden for the grow animation (hidden at 80 ms, visible at 680 ms), an existing tab shows at once.
- Every tool opens with no console errors (AI Chat, Webhooks, Notes, App Status, Utilities); App Status pings the live sites (all up).
- Closing the window and reopening it (macOS keeps the app running) restores the tab in the new window.
- A toast shown while an app tab is active shrinks the tab view (733 to 666 px) and is visible below it.
- Settings shows the Updates group; a tab that fails to load shows the plain error panel and no "secure" lock.

## 3. Integration review
An independent review agent read the whole codebase (findings: 3 high, 6 medium, 19 low; every one checked against the code; one reproduced in Electron). Confirmed fine: every IPC name used matches the contract and is registered only by its owner; each store file has one writer; no service is used before it is published; tokens are used, not copied (except item 22 below).

## 4. Security review
Confirmed fine: context isolation on, Node integration off and sandbox on in every window, tab view and popup; webviews blocked; the shell preload exposes only its contract channels, the tab preload exposes nothing; strict CSP, no `innerHTML` of untrusted content; only `github-token` is readable by the page; no secrets in logs or in the repo; vault restore script JSON-encodes its values; updater checks manifest, hash, bundle id and helper arguments.

Fixed in S9 (each with a test):
- **app:// path traversal** with encoded slashes (`/renderer%2F..%2Fpackage.json` served any repo file). Paths are now decoded and resolved before the folder check; backslashes, NUL and hidden segments are refused. The smoke probe tries the encoded forms.
- **status:ping** reaches only public https hosts (no IP literals, localhost or internal names) and does not follow redirects. **webhooks:send** re-validates the stored URL. The page may set or delete only `github-token` and `anthropic-key`.
- **Updater redirects**: every hop is checked against the allow-list before it is followed (Electron's `net.fetch` cannot do manual redirects, so a `net.request` helper does it); oversized manifests are refused before reading.
- **Sign-in popups** confine only their main frame, so Google's helper frames work.
- **Vault** reads and restores the admin key only while the tab is on its start host.
- **Electron fuses** in the shipped app: no RunAsNode, no `NODE_OPTIONS`, no `--inspect`, app loads only from its asar with integrity validation, cookies encrypted. The CI inspection reads them back from the built binary.
- Shell session has a permission check handler matching its request handler.

## 5. Quality pass
- Contrast, computed for all four themes: every text token passes WCAG AA; lowest is `--ink-muted` on `--surface` in Pink at 4.76:1.
- Reduced motion honoured by the intro, tile stagger, tab grow, FLIP, loading bar, skeleton and chat caret.
- Performance: no heavy synchronous start-up work; shell ready in about 260 to 340 ms locally, 1.3 to 2.0 s on the cold CI runner's first launch.
- Icons: Default bundled as the `.icns` (padded to 824 on 1024), Dark and Mono shipped in `Resources/dock/` for the runtime swap (checked in CI).

Fixed in S9:
- "Installs when you quit" never installed (two racing `before-quit` handlers). One quit coordinator now runs registered quit work (the updater's install, the tab save) before the final store flush.
- Toasts (including "Restore key") were drawn under the native tab view. They now sit in the layout.
- A chat got stuck after Stop or an error (two user turns in a row). The unanswered message goes back to the composer.
- Chat history could outgrow the 5 MB store limit; capped at about 4 MB.
- Tray, hotkey and Dock menu did nothing after the window was closed; they reopen it.
- Restored tabs lost their own start host; `tabs.json` now keeps it.
- Backups no longer carry webhook URLs that could not be restored; one unreadable secret no longer fails the export.
- Buttons are verb plus object everywhere; focus returns after inline confirms; tab errors read in plain words; Settings has "Check for updates"; Notes loads before listening and flushes on quit; the intro steps back to Home before a restored tab can cover it; the Dock menu lists recent apps; tab-close slides neighbours; one Add webhook button; one-shot bus events replay to late subscribers.

Not fixed, by choice (low severity):
- `lastTool` is saved but no tool reopens at launch (Home stays first, as the S6 brief decided).
- Two renderer modules import another section's module (`tabs` uses `motion/flip.js`, `intro` uses `home/logic.js`); all sections now exist, so this only matters if one is removed.
- Home tiles keep the frontend's hover shadow and 10/12 px radii (owner's call, see below).
- Backup key derivation (`scryptSync`, about 100 ms) blocks the main thread briefly during export and import.

## 6. Real macOS build
`workflow_dispatch` only works once the workflow is on the default branch, and `main` stays untouched, so S9 added a trigger on pushes to `app-macOS` (releases stay tag-only). Rounds:

| Run | Commit | What it built | Result |
|---|---|---|---|
| [49239060603](https://github.com/WorkableProjects/Launcher/actions/runs/49239060603) | `1b3b2c2` | waves 0 to 2 as committed | green |
| [49239431613](https://github.com/WorkableProjects/Launcher/actions/runs/49239431613) | `08cffdd` | tab-close FLIP, Add webhook, sticky bus events | green |
| [49239875041](https://github.com/WorkableProjects/Launcher/actions/runs/49239875041) | `d650190` | renderer ES module marker | green |
| [49242382169](https://github.com/WorkableProjects/Launcher/actions/runs/49242382169) | `bf5e0dd` | all review fixes, Electron fuses | green |
| [49243129674](https://github.com/WorkableProjects/Launcher/actions/runs/49243129674) | `fd3d73a` | fuse read-back added to the inspection | green |

No round failed, so no fix-and-rerun cycle was needed. Every run built the universal app, DMG and zip, ran `npm test` and `npm run lint` on macOS, and passed the inspection below.

## 7. Built app inspection (from the CI log)
From run 49243129674 (`scripts/check-mac-build.sh`):

| Check | Result |
|---|---|
| Bundle | `Itz Workable Launcher.app`, `CFBundleIconFile = icon.icns`, `Resources/icon.icns` present |
| Architectures | `lipo`: `x86_64 arm64` |
| Signature | `codesign -dv`: `Signature=adhoc`; `codesign --verify --deep --strict` passes |
| Electron fuses (read from the binary) | RunAsNode off, NODE_OPTIONS off, `--inspect` off, cookie encryption on, load only from asar on, asar integrity on, file protocol privileges off |
| Dock icons | `Resources/dock/default.png`, `dark.png`, `mono.png` present |
| DMG | mounts read-only; holds the app and an `Applications` symlink; detaches |
| Launch | the packaged app runs with `LAUNCHER_SMOKE=1`: `SMOKE {"ok":true ...}`, all nine renderer modules mounted, page has no Node, store round-trip, `secrets.json` unreadable, IPC errors carry codes, repo root (also encoded paths) not served, bundled fonts load |
| `latest.json` | written with the zip and DMG names, URLs, SHA-256 and sizes |

## Needs a human on a real Mac
- Gatekeeper: open the DMG build, confirm the **Open Anyway** step works once (System Settings > Privacy & Security).
- Keychain: first launch asks for Keychain access for safeStorage; after an update (new ad-hoc signature) it may ask once more. With cookie encryption on, the same prompt covers cookies.
- Dock: the padded icon size next to other apps; the Dark icon swap in dark mode; Mono from Settings.
- Sign-in: Zuno's Discord sign-in and Chemistry Works' Google sign-in in their popups (Google sometimes refuses embedded browsers), and that both survive a restart.
- Updater: a real update from one tagged release to the next (download, swap, relaunch, Dock badge).
- Menu bar placeholder ("IW"), Cmd+Shift+Space, drag to reorder tabs, Cmd shortcuts.
- Real AI Chat and Discord webhook sends (need your API key and a webhook).

## Owner decisions still open
1. ~~Admin key after a restart~~ **Done:** restored quietly when the app reopens (can be turned off per app on the Saved data screen); after Lock it is only offered.
2. Cmd+1 selects Home today; or make Cmd+1 the first app.
3. ~~Hide the `.github` tile~~ **Done:** dot-repos are hidden in the app (`hideDotRepos` in `renderer/home/config.js`).
4. Tile radii 10/12 px and hover shadow (frontend parity) versus the plan's 2/4 px flat rule.
5. AI Chat refusal fallbacks are on (a declined request is retried on a fallback model; may add cost).
6. Assets: README screenshot, `dmg-background.png`, `w-mark.png` (the intro uses the full app icon today), menu bar icons.
7. Before the first release: set `version` in `package.json`, push a `v<version>` tag; the workflow creates the release with the DMG, zip and `latest.json`.
