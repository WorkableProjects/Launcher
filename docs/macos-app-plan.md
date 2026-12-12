# Launcher for macOS: build plan

Branch: `app-macOS`. Status: plan only, nothing built yet. `main` and its GitHub Pages deploy stay untouched.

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
├─ branding/    AppIcon.icon goes here (section 6)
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
2. **The W is drawn (0.4 to 1.8 s).** The mark's strokes build in order: left stroke, the middle peak, the long right stroke, each wiping in along its own direction. The angled cuts of the mark are what the motion follows.
3. **The ground changes (1.8 to 3.2 s).** The surface steps through the four themes: white, cyan, pink, black. The mark flips to its contrasting colour on each step (as in the four logo files). It lands on whichever theme matches the time of day.
4. **The name (3.2 to 4.2 s).** "Itz Workable" sets in beside the mark in Space Grotesk, then "It works." beneath it, the headline already used on the frontend's sign-in.
5. **The first question (4.2 s onward).** The mark and wordmark shrink up into the title bar position, and the name field slides in: "Your name". On submit, the greeting appears and the home tiles enter with the same 45 ms stagger the frontend already uses.

The name step is the only part that waits for the user.

### 5.3 Welcome back (about 2.5 s)
1. The mark appears at centre in the current theme, drawn in about 0.6 s.
2. "Good morning, <name>" (the existing greeting logic) sets in underneath.
3. The mark moves into the title bar, the home tiles stagger in.

### 5.4 Quick (about 0.9 s)
The mark fades up for 0.3 s, then moves to the title bar while the tiles enter. No greeting, no wordmark.

### 5.5 Build notes
- The mark is an inline SVG path, taken from the real logo, never redrawn from scratch. Details: trace the existing `assets/logo-*.png` once (clean polygon, no curves), keep it in one file, reuse it in the intro, the tab strip, the tray icon and the empty states. When the Icon Composer logo arrives (section 6), the mark is re-exported from it.
- Animation is CSS and the Web Animations API. No animation library.
- Timings are constants in one file, so the sequence is easy to tune.
- Verified by recording frames in Electron under a virtual display, checking that skip works at every step and that reduced motion shows the simple version.

## 6. The logo (your asset, not the agent's)

**Agents do not design, redraw, restyle or "improve" the logo.** You are supplying it from Apple's Icon Composer. This section only says what it should look like, so the build knows where to put it and what to expect.

### 6.1 What it should look like
- **The Workable W mark.** The existing angular W: one long zigzag with sharp, cut-off ends, the left end sloped and the long right stroke rising higher than the rest. Keep its exact shape. No rounding of corners, no outline, no extra letters, no wordmark inside the icon.
- **Two layers in Icon Composer:** a flat ground layer and the W as the foreground layer, so the system's glass depth and lighting do the work, not painted-on shine.
- **Default appearance:** brand pink ground (`#ff009d`) with the cyan W (`#5ce1e6`). This is the existing "Pink" logo file and the most recognisable pairing. The alternative is a cyan ground with a pink W.
- **Dark appearance:** black ground with the W in cyan or pink.
- **Tinted and clear appearances:** let Icon Composer derive them from the W's silhouette, so the shape must stay strong without colour.
- **Reads at 16 px.** The W has to stay recognisable in the menu bar, the tab strip and the Dock at small size, so no fine detail.
- **Sits inside the macOS icon grid:** the W is centred with generous margin, not touching the edges of the rounded icon shape.
- **Menu bar icon:** a separate single-colour W (black with transparency, as a macOS template image) so the system can tint it for light and dark menu bars. This one is cut from the same shape.

### 6.2 What the build does with it
- Drop the file into `branding/AppIcon.icon` (the Icon Composer document). The build reads it from there and nothing else.
- The build step compiles it into the app icon. Newer `electron-builder` releases accept an Icon Composer `.icon` file and compile it with Xcode's tools on the macOS runner. This must be checked on the first real build. If it is not supported, the fallback is to export a 1024 px PNG from Icon Composer and generate an `.icns` from it.
- Until the file is added, the app uses a **clearly named placeholder**: the existing `assets/logo-pink.png` placed on the standard icon shape, with no changes to the mark. A file or comment marks it as a placeholder so it is never mistaken for the final icon.
- The DMG volume icon and the intro's mark come from the same source.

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

## 9. Delegation and order of work

| Wave | Who | Work |
|---|---|---|
| 0 | Orchestrator | Scaffold, then write the shared contract: IPC names, store schema, vault format, preload API. Tokens and the W mark in one shared file. |
| 1 (parallel) | Sonnet x3 | **A** tab manager, tab bar, OAuth popups. **B** home port, themes, first-run, Keychain token. **C** vault, Data screen, export and import. |
| 2 (parallel) | Sonnet x3, Haiku x1 | **D** AI Chat and Webhooks. **E** Notes, Status, utilities, tray and hotkey. **F** intro sequences and motion layer. **G** (Haiku) README, DMG window text, placeholder icon wiring. |
| 3 | Orchestrator | Integration, in-app updater, build workflow, smoke test in Electron under a virtual display, performance and accessibility pass, final review. |

Each task owns separate files. The design lead is the taste skill (plain copy, real UI, one system, motion layer), applied to the app's screens.

## 10. Open items

1. How Chemistry Works stores its admin key (read that repo).
2. The Icon Composer file (`branding/AppIcon.icon`) arrives from you.
3. Confirm: app name, bundle ID, universal build, and Claude (Anthropic API) as the chat provider.
4. Keychain behaviour after an update (tested on a real Mac).

## 11. Done means

- Opens from the Dock to home in under 1 s, and the three intro lengths each play correctly and can be skipped.
- Zuno sign-in survives a restart. The Chemistry Works admin key is kept and restorable after the site wipes it.
- Every tool works offline where it can and says so where it can't.
- A DMG from a tagged release installs on a clean Mac using only the Open Anyway steps.
- An update from the previous version installs without a manual download.
- No console errors, no layout shift on launch, keyboard-complete, all four themes checked.
