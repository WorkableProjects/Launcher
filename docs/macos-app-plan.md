# Launcher for macOS: build plan

Branch: `app-macOS`. Status: all waves done (S0 to S9). The final review is in `docs/reports/final.md`; what is left to finish (release, real-Mac checks, decisions, assets, merge) is in `docs/macOSapp/finish-plan.md`. `main` and its GitHub Pages deploy stay untouched.

The goal is a real macOS app that eventually replaces the web frontend. It opens from the Dock to the same home page as the frontend, opens every WorkableProjects app in browser-style tabs, remembers sign-ins and saved keys, and carries a few native tools that make it worth keeping open all day.

---

## 1. Decisions

| Topic | Decision | Why |
|---|---|---|
| Framework | **Electron** (not Tauri) | Tabs with embedded web apps and persistent logins are the core of this app. Electron's `WebContentsView` and per-app session partitions are stable. Tauri's multi-webview is still unstable, and WKWebView makes OAuth popups and storage persistence harder to control. The cost is size (about 100 to 150 MB). |
| Target | macOS 12 and later (covers macOS 27), universal (Apple Silicon and Intel) | |
| Signing | **None** (no paid Apple account). The build is ad-hoc signed only, because Apple Silicon will not launch a completely unsigned binary. | Users go to System Settings > Privacy & Security and click **Open Anyway** once. This goes in the README and on the DMG window. |
| Updates | In-app updater, automatic where possible. See section 8. | |
| Build | GitHub Actions `macos-latest`, triggered by a version tag. It produces the DMG and a zip, attached to a GitHub Release. | The dev machine for this repo is Linux and cannot build a `.app`. |
| Name / bundle ID | Itz Workable Launcher, `com.workableprojects.launcher` | Change here if you want something else. |

## 2. Architecture

```
app-macOS
├─ package.json, electron-builder config
├─ main/        window, tab manager, menus, tray, global hotkey, IPC, vault, updater
├─ preload/     small bridge (contextIsolation on, nodeIntegration off)
├─ renderer/    the existing launcher UI, ported with minimal changes
│   ├─ intro/   intro sequences (section 5)
│   ├─ home/    tile grid, search, themes, greeting
│   ├─ tabs/    tab bar
│   └─ tools/   native tools
├─ branding/    logo files go here (section 6)
├─ docs/        this plan
└─ .github/workflows/mac-build.yml
```

- The home page reuses the frontend's `index.html`, `styles.css`, `app.js` and `config.js`. `localStorage` is replaced by a store that writes files through the preload bridge.
- Each app opens in its own `WebContentsView`, never an `<iframe>`, because GitHub Pages apps and Discord OAuth can refuse framing.
- Data lives in `~/Library/Application Support/Launcher/`.

## 3. Features

### 3.1 Tabs (our apps only)
- A pinned Home tab. Clicking a tile opens the app in a new tab.
- Cmd+T opens an app picker. Also Cmd+W, Cmd+1 to 9, Cmd+Shift+[ and ], drag to reorder, duplicate tab.
- Each tab has back, forward and reload, a lock icon and the host name.
- Navigation is limited to the WorkableProjects origins. Anything else opens in the default browser.
- Discord OAuth (Zuno) opens in a controlled popup that shares that app's session, so sign-in completes inside the app.
- Tabs and window position are restored on next launch.

### 3.2 Saved data
- Every app has its own persistent session partition (`persist:app-<repo>`). Cookies, `localStorage` and IndexedDB survive restarts. This covers the Zuno and Discord sign-in.
- **Wipe-proof vault.** Chemistry Works deletes the admin key after a while. A tab script watches that app's `localStorage` and `sessionStorage`. The main process keeps an encrypted copy (Electron `safeStorage`, backed by Keychain). When the site wipes the key, the app offers "Restore saved admin key", or restores it automatically if you turn that on.
- A Data screen lists what is saved per app, with Clear, Export and Import (encrypted backup file).
- Open question: exactly how Chemistry Works stores its key (which storage key, or a cookie). The `ChemistryWorks` repo must be read before the vault is finished. Until then the vault captures any storage change for that app.

### 3.3 Native tools (sidebar and Cmd+K palette)
- **AI Chat.** Bring your own Anthropic API key (stored in Keychain). Streaming, saved history. Optional.
- **Discord Webhooks.** Save named webhooks (encrypted), compose a message or embed, send, keep a send history. This is the groundwork for the announcements idea.
- **Notes.** Quick scratchpad with autosave.
- **App Status.** Pings every tile's URL: up or down, response time, last updated.
- **Quick Launch.** Global hotkey (Cmd+Shift+Space) plus a menu-bar icon that opens the Launcher or any app directly.
- **Small utilities.** JSON formatter, Base64, hash, color picker, clipboard history.

Each tool is a plain module with one job. If a tool is not good enough to use daily, it is cut, not shipped half-finished.

## 4. How it will feel polished

The look comes from the existing Itz Workable design system: hard black hairlines, flat colour, tight Space Grotesk headings, Inter body, the four themes (Light, Dark, Cyan, Pink) and the auto theme by time of day. The plan keeps that identity and adds the native craft around it.

### 4.1 Design rules
- **One system.** Same tokens as the frontend (`--surface`, `--ink`, `--line`, 2 px / 4 px radii, 2 px bold borders). One button pair, one card style, one link style. No new colours.
- **Plain copy.** Headings name things. Buttons are a verb and an object ("Open app", "Send message", "Restore key"). No filler words, no exclamation marks, no emoji labels, no "powered by" lines.
- **Real content, not decoration.** Real app logos, real data, real states. No generic dashboard, no placeholder charts, no gradients or glows behind things.
- **Equal edges and spacing** on the 4/8/16/24/40/64 scale. Everything aligns to the same content width.
- **Fonts and assets are bundled** (Inter and Space Grotesk as local files), so the app is fast and looks identical offline. No CDN requests on launch.

### 4.2 Native feel
- Hidden-inset title bar: the traffic lights sit on the tab strip, the whole strip is draggable.
- Real macOS menu bar (File, Edit, View, Tab, Window, Help) with every shortcut listed.
- Dock icon with a badge for "update ready", Dock menu with recent apps.
- Native context menus, native dialogs, native notifications, native text editing in every field.
- Remembers window size, position, last tabs, last tool.
- Cmd+K command palette to open any app, tool or setting.
- Full keyboard path through every screen. Visible focus rings (the existing 2 px outline).
- VoiceOver labels on every control. Text contrast checked in all four themes.
- Follows system appearance when the theme is set to Auto, and the time-of-day theme when set to the Workable auto mode.

### 4.3 States nobody notices until they are missing
- Skeleton tiles while the repo list loads (already in the frontend). Cached list on a bad connection.
- A tab that fails to load shows a plain error with a Reload button, not a white page.
- A crashed tab is replaced by a "This tab stopped. Reload" panel; other tabs keep running.
- Empty states for every tool, written in one line with one action.
- Offline banner that clears itself when the connection returns.
- Every destructive action (clear data, delete webhook) asks first and says exactly what goes.

### 4.4 Performance budget
- Window visible within 400 ms of launch; home interactive within 1 s.
- Animations use `transform` and `opacity` only, at 60 fps. Checked with a recorded trace.
- A tab is not created until first opened. Background tabs are throttled.
- Memory stays under about 300 MB with five tabs open.

### 4.5 Motion rules
- One easing curve (`cubic-bezier(.2, .8, .2, 1)`, already in the design system). Durations: 120 ms for press, 200 to 300 ms for hover and tab changes, 450 to 600 ms for entrances.
- Interactive things answer the pointer: tiles lift 2 px, logos zoom 1.02 inside their frame, buttons step on hover and press on click, underlines draw in.
- Tab open: the new tab grows from the clicked tile's position. Tab close: it collapses and neighbours slide to fill the gap.
- Theme change cross-fades over 400 ms (the frontend already does this).
- No tilt, no parallax, no scroll-triggered fades, no looping decoration, no bouncing.
- **Reduced motion:** every animation collapses to an instant change or a 150 ms fade, and nothing stays hidden.

## 5. Intro sequences

The app may become a daily tool, so the intro has to earn its place the first time and then get out of the way. There are three lengths, chosen automatically.

### 5.1 Which intro plays

| Situation | Intro | Length |
|---|---|---|
| First launch ever | **Full intro** | about 6 s |
| Returning after 7 days or more | **Welcome back** | about 2.5 s |
| Regular use (opened within the last 7 days) | **Quick** | about 0.9 s |
| Reopened within 30 minutes of the last launch | **None**, straight to home | 0 s |

- State lives in a small file: first run date, launch count, last launch. Setting: Intro, **Full / Short / Off**.
- Press any key, click, or Esc to skip at any point. Skipping never loses anything.
- The intro is an overlay. The app starts loading under it from time zero, so it never delays readiness. If the app is ready earlier than the animation, the quick path wins.
- Reduced motion: the mark fades in for 200 ms, holds, and fades out. No other movement.
- Sound is off by default. Not part of v1.

### 5.2 Full intro (first launch)
Built around the Workable W mark and the design system's four colours. All of it is vector (SVG) and CSS, no video.

1. **Blank (0 to 0.4 s).** Window opens on the current auto theme's surface colour. Nothing else.
2. **The W appears (0.4 to 1.8 s).** The W wipes in along its own slope, from the lower left to the upper right, as one image.
3. **The ground changes (1.8 to 3.2 s).** The surface behind the mark steps through the four themes: white, cyan, pink, black. The mark itself stays as drawn. It lands on whichever theme matches the time of day.
4. **The name (3.2 to 4.2 s).** "Itz Workable" sets in beside the mark in Space Grotesk, then "It works." beneath it, the headline already used on the frontend's sign-in.
5. **The first question (4.2 s onward).** The mark and wordmark shrink up into the title bar position, and the name field slides in: "Your name". On submit, the greeting appears and the home tiles enter with the same 45 ms stagger the frontend already uses.

The name step is the only part that waits for the user.

### 5.3 Welcome back (about 2.5 s)
1. The mark appears at centre, wiping in over about 0.6 s.
2. "Good morning, <name>" (the existing greeting logic) sets in underneath.
3. The mark moves into the title bar, the home tiles stagger in.

### 5.4 Quick (about 0.9 s)
The mark fades up for 0.3 s, then moves to the title bar while the tiles enter. No greeting, no wordmark.

### 5.5 Build notes
- The mark is `branding/w-mark.png` (or `Default.png` if that is missing), supplied by you (section 6), never redrawn. The intro animates it as one image. Until the files arrive, the build uses the existing `assets/logo-*.png` as a stand-in.
- Animation is CSS and the Web Animations API. No animation library.
- Timings are constants in one file, so the sequence is easy to tune.
- Verified by recording frames in Electron under a virtual display, checking that skip works at every step and that reduced motion shows the simple version.

## 6. The logo (your asset, not the agent's)

**Agents do not design, redraw, recolour, restyle or "improve" the logo.** You supply it from Apple's Icon Composer. This section says what the logo is, what files are needed, their sizes and colours, and exactly what the build does with them.

### 6.1 What the logo is
The Workable W, layered. From back to front:
1. a black offset shadow,
2. a cyan stripe,
3. a pink stripe,
4. the face: a **white** W with a **black outline**.

The stripes step down and to the right of the face. The W's shape (sloped left end, long right stroke rising above the rest, sharp cut ends) is used exactly as drawn: no rounded corners, no extra letters, no wordmark inside the icon.

Brand colours (exact):

| Name | Hex |
|---|---|
| Pink | `#ff009d` |
| Cyan | `#5ce1e6` |
| Black | `#000000` |
| White | `#ffffff` |

### 6.2 Files you supply
You export these from Icon Composer, which gives PNGs. Put them in `branding/`. Names must match exactly, because the build looks for them. Agents never draw or edit them.

| File | Used for | Size and format |
|---|---|---|
| `branding/Default.png` | The app icon (Dock, Finder, DMG). The build turns it into the `.icns`. | 1024 x 1024 PNG (Display P3, as Icon Composer exports it) |
| `branding/Dark.png` | Dock icon while macOS is in dark mode (the app swaps it at runtime) | 1024 x 1024 PNG (Display P3, as Icon Composer exports it) |
| `branding/Mono.png` | Dock icon when Settings > Icon is set to Mono | 1024 x 1024 PNG (Display P3, as Icon Composer exports it) |
| `branding/w-mark.png` (optional) | The W alone, used by the intro animation, tab strip and empty states | PNG with a transparent background, at least 1024 px wide |
| `branding/tray/trayTemplate.png` and `trayTemplate@2x.png` (optional) | Menu bar icon | 18 x 18 and 36 x 36, black on transparent |
| `branding/dmg-background.png` (optional) | DMG window background | 1320 x 800 |

- The three supplied icons are the rounded square filling the whole 1024 x 1024 canvas, with transparent corners. 16-bit colour and the Display P3 profile are fine; leave them as exported. The build never recolours or redraws them. It only scales and centres them (section 6.4).
- If `w-mark.png` is missing, the intro uses `Default.png`. If the tray files are missing, the menu bar shows the placeholder.
- The three icons need no transparency rules beyond what Icon Composer exports.

**Layout inside the icon**
- As supplied, the W with its stripes spans about 94% of the icon's width, so the tips sit close to the edge of the rounded square (the left tip nearly touches it). That is your call and it reads well at small sizes. If the tips ever look clipped (macOS applies its own masking), re-export with the W at about 85% of the width.
- Check the icon at 16, 32, 128 and 512 px before final. At 16 px the W's shape must still read.

### 6.3 Colours per type (as supplied)
Sampled from the three supplied files. The icons are lit by Liquid Glass, so the rendered stripes are slightly darker and softer than the brand tokens (the pink renders about `#e0339c`, not `#ff009d`). Do not colour-correct them to match the tokens.

| Type | Ground | Face | Pink stripe | Cyan stripe | Outline and shadow |
|---|---|---|---|---|---|
| **Default** | Top to bottom gradient: cyan `#6dffff`, through blue about `#699cea`, to pink-violet `#d768e2` | white, about `#f5fafd` | about `#e0339c` | light cyan, close to the Dark file's | black |
| **Dark** | Near-black gradient `#222222` at the top to `#000000` at the bottom | white, about `#f4f4f4` | about `#db2f8d` | about `#79ced5` | black, merging into the ground |
| **Mono** | Flat grey `#808080` (about `#919191` along the bottom edge) | white, about `#f7f7f7` | light grey, about `#9f9f9f` | lighter grey, about `#d4d4d4` | outline darker grey, about `#5b5b5b` |

Rules for each type:
- **Default** is the only icon with a colour ground. The cyan-to-pink blend passes through blue and violet on purpose. That violet belongs to the icon only. The app's own screens never use violet.
- **Dark** keeps a near-black ground, never mid grey. The black outline and shadow stay black and disappear into the ground. The white face and the two stripes carry the shape.
- **Mono** has no hue: every pixel is a pure grey. The face, the two stripes and the ground stay clearly different greys, so no layer merges into another when the system tints it.
- Anything in the app drawn next to the icon (the intro, About screen, settings) uses the design-system tokens, not the sampled values above.

### 6.4 What the build does with it
- `Default.png` becomes the app icon. The icons as supplied fill the whole canvas, which would look larger than other Dock icons. So the build scales each PNG so the rounded square is 824 x 824 px, centred on a transparent 1024 x 1024 canvas (the standard macOS icon grid), then generates the `.icns` (all sizes). Scaling and centring only: no recolouring, no redrawing. This is checked on a real Mac. If you re-export already padded, tell me and the step is skipped. The DMG volume icon uses the same result.
- At runtime, the app sets the Dock icon from `Dark.png` when macOS is in dark mode, and from `Mono.png` when you choose Mono in Settings. These are normal in-app image swaps and get the same scaling and centring. Note that macOS shows the icon file inside the app bundle in Finder and when the app is closed, which is `Default.png`.
- Until the files arrive, the build uses a **clearly named placeholder**: the existing `assets/logo-pink.png` on the standard icon shape, with no changes to the mark. The placeholder is marked in a file name and a comment so it is never taken for the final icon.
- If a required file is missing or the wrong size, the build stops with a message naming the file and the size it expected. It never guesses or resizes silently.

## 7. Distribution

- The README and the DMG window say: "Open the app. If macOS blocks it, go to System Settings > Privacy & Security, scroll down, and click **Open Anyway**." One screenshot, five lines.
- Releases are built by GitHub Actions from a version tag. Each release carries the DMG, a zip for the updater and a `latest.json` with the version and SHA-256.

## 8. Updating

**Requirement:** updates should not be manual. **Reality, stated plainly:** macOS's standard auto-update machinery (Electron's `autoUpdater`, `electron-updater`, Sparkle) needs a properly signed app to verify updates. Without a paid Developer ID, those cannot be used.

**What the plan does instead: a custom in-app updater.** It is automatic for the user in the normal case.
1. On launch and every 6 hours the app asks the GitHub Releases for `latest.json`.
2. If a newer version exists, it downloads the zip in the background and checks the SHA-256 against `latest.json`.
3. A quiet "Update ready" toast and a Dock badge appear. One click on **Restart to update** (or it installs on the next quit).
4. A small helper waits for the app to quit, swaps the app bundle in place, and relaunches it.
5. Because the app itself downloaded the file, macOS does not quarantine it. The update does not trigger **Open Anyway** again.

**Limits and fallbacks**
- It needs the app to be in a folder the user can write to (normally `/Applications` on an admin account). If not, the toast opens the Releases page instead (manual).
- A manual download from the browser **is** quarantined, so a manual update needs **Open Anyway** again.
- Each release has a new ad-hoc signature, so Keychain may ask once after each update ("Always Allow") before the app can read the vault key. This will be tested on a real Mac. If it is annoying, the fallback is to hold the vault key in the app's own protected file instead of Keychain, which is weaker. This is your call when it comes up.
- The repo must stay public so the app can read its releases without a token.
- Fully silent, Chrome-style updates are possible only with a paid Apple Developer ID. If you ever get one, signing and notarisation slot into the same workflow and the updater switches to the standard path.

## 9. Build sections and agent hand-off

This section is written for an orchestrating agent. The orchestrator reads the whole plan, then splits the work into the sections below and hands each one to its own subagent. Subagents cannot create other subagents, so the orchestrator launches all of them itself, in waves.

### 9.1 Rules for every agent
- Work only on branch `app-macOS`. Do not touch `main`. Do not open a pull request, create a release, or push a tag unless the owner asks.
- A subagent starts with no memory of this conversation. Its brief is its section below, plus this plan, plus the contract from Section 0 (`shared/contract.js`, `shared/store-schema.md`, `docs/reports/S0.md`). It must read those first.
- Every section adds its own tests under `test/` (named after the section, e.g. `test/s1-tabs.test.js`) and keeps `npm test`, `npm run lint` and `npm run smoke` green.
- **Own your files.** A section may only create or edit the paths listed under "Owns". If it needs a change elsewhere, it stops and reports to the orchestrator, who decides.
- **Do not change the logos** in `branding/`. Never recolour, redraw or replace them (section 6).
- Never delete or weaken a test to get green, never silence an error, and never skip a failing check. Report it instead.
- If something in the plan is unclear or contradicts the code, stop and report a specific question rather than guessing.
- Every section ends with a short report in `docs/reports/<section>.md`: what was built, the exact commands run and their results, anything skipped, open questions.
- One focused commit per section, with a message naming the section.
- Design lead for anything visible: the taste skill (plain copy, real content, one design system, the motion layer in section 4).

### 9.2 Sections

| # | Section | Owns (paths) | Depends on | Tier |
|---|---|---|---|---|
| **S0** | **Foundation and contract** | `package.json`, `electron-builder.yml` (base), `main/index.js`, `main/store.js`, `preload/index.js`, `shared/` (contract, store schema, tokens, fonts), `renderer/main.js`, `renderer/shell/`, the structure of `renderer/index.html` (slots and script tags), `eslint.config.js`, `test/contract.test.js`, `test/store.test.js`, `scripts/smoke.js`, empty folder skeleton | none | Orchestrator itself (done) |
| **S1** | **Shell and tabs** | `main/tabs/`, `main/window.js`, `main/menu.js`, `renderer/tabs/` | S0 | Sonnet |
| **S2** | **Home and first-run** | `renderer/home/`, the home markup inside `#home` of `renderer/index.html` (slot structure belongs to S0), `renderer/settings/`, themes, name prompt, GitHub token in Keychain | S0 | Sonnet |
| **S3** | **Saved data and vault** | `main/vault/`, `main/session.js`, `preload/tab.js`, `renderer/data/` | S0 | Sonnet |
| **S4** | **Intro and motion** | `renderer/intro/`, `renderer/motion/` | S0, S2 | Sonnet |
| **S5** | **Tools A: AI Chat and Webhooks** | `renderer/tools/chat/`, `renderer/tools/webhooks/`, `main/tools/chat.js`, `main/tools/webhooks.js` | S0, S3 | Sonnet |
| **S6** | **Tools B: Notes, Status, utilities, Quick Launch** | `renderer/tools/notes/`, `renderer/tools/status/`, `renderer/tools/utils/`, `main/tools/status.js`, `main/tray.js`, `main/hotkey.js`, `renderer/palette/`, `renderer/sidebar/` | S0, S1 | Sonnet |
| **S7** | **Updater** | `main/updater/`, update toast in `renderer/updates/` | S0, S8 | Sonnet |
| **S8** | **Build, packaging and branding pipeline** | `.github/workflows/mac-build.yml`, `scripts/build-icons.js`, DMG config, `README.md` install steps, Dock icon swap in `main/dock-icon.js` | S0 | Sonnet (Haiku for README and DMG text) |
| **S9** | **Final integration and review** | everything, to fix issues | all of the above | Orchestrator or one final review agent (9.5) |

**What each section must deliver**
- **S0.** The shared contract is the key piece: IPC channel names, the preload API, the store file layout, the vault file format and the section's expected exports, written down before any other section starts, so parallel sections fit together. It also creates the runnable empty app (`npm start` opens a blank window) and `npm test` and `npm run lint`.
- **S1.** Everything in section 3.1. Done when you can open, close, reorder and restore tabs and complete a sign-in popup that shares the app's session.
- **S2.** The existing frontend ported as the Home tab with the four themes, the auto theme by time of day, search, the tile grid and the first-run name prompt. Done when it looks and behaves like the frontend on `main`.
- **S3.** Everything in section 3.2. Done when a restart keeps the logins and the vault restores a wiped key.
- **S4.** The three intros and the motion rules from sections 4.5 and 5, with the Intro setting (Full, Short, Off) and reduced motion. Done when each length plays, skips and respects reduced motion.
- **S5.** AI Chat and Discord Webhooks as in section 3.3. Keys live in Keychain.
- **S6.** Notes, App Status, utilities, the menu-bar icon, the global hotkey and the Cmd+K palette.
- **S7.** The updater in section 8, including the helper that swaps the bundle and its fallbacks.
- **S8.** The GitHub Actions workflow, the icon pipeline from section 6.4 (scale and centre, then `.icns`), the DMG and the Open Anyway instructions.

### 9.3 Waves

| Wave | Sections | Notes |
|---|---|---|
| 0 | S0 | The orchestrator does this itself. Nothing else starts until the contract and the empty app exist. |
| 1 (parallel) | S1, S2, S3, S8 | Independent files. |
| 2 (parallel) | S4, S5, S6, S7 | S4 needs S2. S7 needs the build from S8. Keep to about three to five agents at once. |
| 3 | S9 | One agent. Runs alone, after every section has reported. |

### 9.4 What the orchestrator checks after each section
- Read the section's report and the diff. Confirm nothing outside "Owns" changed.
- Re-run its commands (lint, tests, a start-up smoke test) and see them pass. A report saying "passed" is not evidence.
- If a section fails: re-send it to the same tier with a corrected brief (two tries at most), then a higher tier, then the orchestrator does it.

### 9.5 Final integration and review (S9)
This is a required last step. The orchestrator does it, or hands it to one final review agent with the whole repo, this plan and every section report. The goal: **the whole app builds and runs as a full macOS application, with every problem found along the way fixed.**

1. **Clean build check.** On a fresh checkout: install, lint, run all tests. Fix every failure at its cause.
2. **Smoke test.** Start the app under a virtual display and drive it: Home loads, a tab opens and closes, an intro plays and skips, each tool opens, the vault saves and restores, themes switch. Fix what breaks.
3. **Integration review.** Check the sections fit together: the IPC names match the contract, no two sections write to the same store file, shared tokens are used rather than copied, no dead code, no leftover placeholders or TODOs.
4. **Security review.** Context isolation on and Node integration off in every window, a navigation allow-list on tabs, the preload exposes only what the contract lists, keys only in Keychain, no secrets in logs or in the repo.
5. **Quality pass.** Section 4's polish list, the performance budget in 4.4, VoiceOver labels and keyboard paths, contrast in all four themes, reduced motion, the Default, Dark and Mono icons in the right places.
6. **Real macOS build.** This Linux environment cannot produce a `.app`, so the build is done by the GitHub Actions `macos-latest` job, started on `app-macOS` with a manual run (no tag, no release). The agent reads the job logs, fixes every failure, pushes, and runs it again, up to five rounds. A green run must produce the universal DMG and zip as workflow artifacts. If it is still failing after five rounds, the agent stops and reports exactly where.
7. **Inspect the built app.** The workflow includes a check step that prints: the app bundle structure, the icon in `Info.plist`, `lipo -info` (both Apple Silicon and Intel present), `codesign -dv` (ad-hoc signed), that the DMG mounts and holds the app and the Applications shortcut, and that the app launches and quits cleanly.
8. **Write `docs/reports/final.md`:** what was checked, what was fixed, the link to the green workflow run, and anything that still needs a human on a real Mac (Gatekeeper's Open Anyway step, Keychain behaviour after an update, the scale-and-centre of the icon in the Dock).

The agent must not mark the app done while any of these steps is red, skipped or unverified. If a step cannot run here, the report says so by name.

## 10. Open items

1. How Chemistry Works stores its admin key (read that repo).
2. The three icon PNGs are in `branding/`. Still open: the optional extras (`w-mark.png`, tray icons, `dmg-background.png`).
3. Confirm: app name, bundle ID, universal build, and Claude (Anthropic API) as the chat provider.
4. Keychain behaviour after an update (tested on a real Mac).

## 11. Done means

- Opens from the Dock to home in under 1 s, and the three intro lengths each play correctly and can be skipped.
- Zuno sign-in survives a restart. The Chemistry Works admin key is kept and restorable after the site wipes it.
- Every tool works offline where it can and says so where it can't.
- The final review (9.5) passed and its report links a green macOS build run that produced the DMG.
- A DMG from a tagged release installs on a clean Mac using only the Open Anyway steps.
- An update from the previous version installs without a manual download.
- No console errors, no layout shift on launch, keyboard-complete, all four themes checked.
