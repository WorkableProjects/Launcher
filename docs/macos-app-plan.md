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
2. **The W is built (0.4 to 1.8 s).** The layers appear back to front: black shadow, cyan stripe, pink stripe, then the white face with its black outline. Each wipes in along the W's own slope.
3. **The ground changes (1.8 to 3.2 s).** The surface behind the mark steps through the four themes: white, cyan, pink, black. The mark itself stays as drawn. It lands on whichever theme matches the time of day.
4. **The name (3.2 to 4.2 s).** "Itz Workable" sets in beside the mark in Space Grotesk, then "It works." beneath it, the headline already used on the frontend's sign-in.
5. **The first question (4.2 s onward).** The mark and wordmark shrink up into the title bar position, and the name field slides in: "Your name". On submit, the greeting appears and the home tiles enter with the same 45 ms stagger the frontend already uses.

The name step is the only part that waits for the user.

### 5.3 Welcome back (about 2.5 s)
1. The mark appears at centre, layers building in about 0.6 s.
2. "Good morning, <name>" (the existing greeting logic) sets in underneath.
3. The mark moves into the title bar, the home tiles stagger in.

### 5.4 Quick (about 0.9 s)
The mark fades up for 0.3 s, then moves to the title bar while the tiles enter. No greeting, no wordmark.

### 5.5 Build notes
- The mark is `branding/w-mark.svg` (and its layers in `branding/source/`), supplied by you (section 6), never redrawn. The intro animates those layers. Until the files arrive, the build uses the existing `assets/logo-*.png` as a stand-in.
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
Everything goes in `branding/`. Names must match exactly, because the build looks for them.

| File | What it is | Size and format |
|---|---|---|
| `branding/AppIcon.icon` | The Icon Composer document. **This is the main file.** | Icon Composer canvas, 1024 x 1024 |
| `branding/source/w-black.svg` | Layer 1, black shadow | Vector SVG, same 1024 x 1024 artboard as the others |
| `branding/source/w-cyan.svg` | Layer 2, cyan stripe | Vector SVG, same artboard |
| `branding/source/w-pink.svg` | Layer 3, pink stripe | Vector SVG, same artboard |
| `branding/source/w-face.svg` | Layer 4, white W with black outline | Vector SVG, same artboard |
| `branding/w-mark.svg` | The full layered W flattened to one image. Used by the intro animation, tab strip and empty states. | Vector SVG, transparent background |
| `branding/w-mono.svg` | The W silhouette in one colour (black), no stripes or outline. Used for the menu bar. | Vector SVG, transparent background |
| `branding/AppIcon-1024.png` | **Fallback only**, exported from Icon Composer | 1024 x 1024 PNG, sRGB, no transparency |

The four layer SVGs must share one artboard so they line up when stacked. Fonts are not involved, so nothing needs outlining.

**Layout inside the 1024 x 1024 canvas**
- The whole layered W, shadows included, fits inside a centred box of about 820 x 820 px (80%), leaving about 100 px of margin on each side.
- Centre it by its visual bounds including the stripes, not by the face alone.
- The outline keeps its current proportion to the W. Check the icon at 16, 32, 128 and 512 px before sending. At 16 px the W's shape must still read.

### 6.3 Background colours (the ground behind the W)
Set these inside Icon Composer, one per appearance. There are three: Default, Dark and Mono. Use plain grounds. Do **not** use pink or cyan, because they hide that colour's stripe. Do **not** use a pink-to-cyan gradient, which passes through purple and grey.

| Appearance | Top | Bottom | Layer notes |
|---|---|---|---|
| **Default** | `#ffffff` | `#e4e4e4` | All four layers as drawn. Optional: bottom `#d9f7f8` (pale cyan) for a hint of brand. Not deeper. |
| **Dark** | `#222222` | `#000000` | Set the black outline and the black shadow layer to white or light grey (`#ffffff`), or they disappear into the ground. Pink and cyan stripes unchanged. |
| **Mono** | `#ffffff` | `#d0d0d0` | One-colour version that the system tints. Use greys only, and keep each layer a different grey so none merge: face `#ffffff`, outline `#000000`, black shadow `#000000`, pink stripe `#5a5a5a`, cyan stripe `#9a9a9a`. Pink and cyan are close in brightness, so they need different greys. |

Gradients run top to bottom, subtle, one hue, light to dark.

### 6.4 Menu bar icon
- Files: `branding/tray/trayTemplate.png` at **18 x 18 px** and `branding/tray/trayTemplate@2x.png` at **36 x 36 px**.
- Black on a transparent background, from `w-mono.svg`. The names must end in `Template`, so macOS treats the image as a template and tints it for light and dark menu bars.

### 6.5 DMG background
- `branding/dmg-background.png` at **1320 x 800 px** (the 2x of a 660 x 400 window) is optional. If it is missing, the build makes a plain one from `w-mark.svg` without altering the mark. It shows the app and the Applications folder with the Open Anyway steps beneath.

### 6.6 What the build does with it
- It reads `branding/AppIcon.icon` and compiles it into the app icon. Newer `electron-builder` releases accept an Icon Composer `.icon` file and compile it with Xcode's tools on the macOS runner. **This must be checked on the first real build.** If it is not supported, the build uses `branding/AppIcon-1024.png` and generates an `.icns` from it.
- The DMG volume icon uses the same source.
- Until the files arrive, the build uses a **clearly named placeholder**: the existing `assets/logo-pink.png` on the standard icon shape, with no changes to the mark. The placeholder is marked in a file name and a comment so it is never taken for the final icon.
- If a file is missing or the wrong size, the build stops with a message naming the file and the size it expected. It never guesses or resizes silently.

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
