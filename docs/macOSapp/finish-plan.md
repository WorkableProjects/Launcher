# macOS app: plan to finish

Status on 2026-12-14: everything in `docs/macos-app-plan.md` is built, every macOS CI build is green, and the final review is in `docs/reports/final.md`. This file lists what is **not** finished yet, in the order it should happen. It is a living plan: add, reorder or drop items as the app changes (see "Changing this plan" at the end).

Each item has: what to do, who does it (**Owner** = you, on GitHub or a real Mac; **Agent** = a Claude session in this repo), the files involved, and when it counts as done.

---

## Phase 1: First release (v0.0.1)

**1.1 Finish the v0.0.1 release** (Owner)
State: the release "Launcher-macOS Version 0.0.1" (pre-release) exists and the tag points at `3972d73`. That tag's build passed, but its release step failed ("a release with the same tag name already exists"). The workflow is now fixed to upload into an existing release, but a re-run would reuse the old workflow from the tag's commit. Cloud sessions cannot push tags or edit releases, so one of these is yours:
- **Quickest, no new build:** open the [failed run](https://github.com/WorkableProjects/Launcher/actions/runs/49245545971), download the `macos-build` artifact, unzip it, then edit the v0.0.1 release and drag in `Itz-Workable-Launcher-0.0.1-universal.dmg`, `Itz-Workable-Launcher-0.0.1-universal-mac.zip` and `latest.json`. These are the exact files the green build made; their SHA-256 match `latest.json` (zip `a12cec16...1b75`, DMG `4c3ff873...2db4`).
- **Or rebuild with the fixed workflow:** move the tag to the latest `app-macOS` commit on your computer: `git fetch origin && git tag -f v0.0.1 origin/app-macOS && git push -f origin v0.0.1`. The new run uploads into the existing release and keeps its title, notes and pre-release flag.
- Done when: the release shows the DMG, the zip and `latest.json`.

**Next releases:** let CI create the release: set `version` in `package.json`, push, then push the tag `v<version>` from your computer. Making the release on GitHub first also works now, but is only worth it for a custom title, notes or the pre-release flag. Full steps: `CLAUDE.md` > Releasing the macOS app.

**1.2 Check the release job ran the version check** (Owner or Agent)
The release job refuses to publish if `package.json` version and the tag differ. If it fails, set `version` to match the tag on `app-macOS`, push, delete the tag (`git push origin :refs/tags/v0.0.1`) and tag again.

---

## Phase 2: Checks only a real Mac can do

Do these on the downloaded v0.0.1 DMG, on Apple Silicon and, if possible, Intel. Write results into `docs/reports/mac-verification.md` (new file). Anything that fails becomes an Agent task in Phase 4 with the exact steps to reproduce.

| # | Check | Expected | If it fails |
|---|---|---|---|
| 2.1 | Install: open the DMG, drag to Applications, open | macOS blocks once; System Settings > Privacy & Security > **Open Anyway** works | Check the README and DMG note wording; check `codesign -dv` shows `Signature=adhoc` |
| 2.2 | Dock icon size next to other apps | Same visual size as other apps (824 px square on a 1024 canvas) | If too small or large: re-export or run `node scripts/build-icons.js --no-pad` (plan 6.4) |
| 2.3 | Dark mode Dock icon; Settings > App icon > Mono | Dock swaps to Dark / Mono | `main/dock-icon.js` |
| 2.4 | First launch | Full intro, name prompt, tiles stagger in | `renderer/intro/` |
| 2.5 | Keychain prompt on first secret save (GitHub token or API key) | One prompt; "Always Allow" sticks | Note how often it asks |
| 2.6 | Zuno: Discord sign-in in the popup, then quit and reopen | Signed in after restart | `main/tabs/` popup handling; Discord may need a user-agent change (open question in S3 report) |
| 2.7 | Chemistry Works: Google sign-in in the popup | Signs in | Google may refuse embedded browsers. Fallback: open Google sign-in in the default browser; needs a design decision |
| 2.8 | Chemistry Works admin key: enter it, quit, reopen | Key is back without asking; Lock then shows "Restore key" | `main/vault/` |
| 2.9 | Cmd+Shift+Space, menu bar "IW", close window then use both | Window shows / reopens | `main/hotkey.js`, `main/tray.js` |
| 2.10 | Dock menu (right-click the Dock icon) | Lists recent apps; each opens in a tab | `main/tray.js` `buildDockTemplate` |
| 2.11 | Drag tabs to reorder; Cmd+T, Cmd+W, Cmd+1..9, Cmd+[ ] | All work | `renderer/tabs/`, `main/menu.js` |
| 2.12 | AI Chat with a real API key | Streams a reply; Stop works; history saves | `main/tools/chat.js` |
| 2.13 | Discord webhook with a real webhook | "Sent." and the message appears in the channel | `main/tools/webhooks.js` |
| 2.14 | Performance | Window visible in about 0.4 s, Home usable within 1 s; memory under about 300 MB with five tabs (Activity Monitor) | Profile start-up; see plan 4.4 |

---

## Phase 3: Update path (needs two releases)

**3.1 Release v0.0.2** (Owner + Agent) with any small change: set `version` to `0.0.2` on `app-macOS`, push, tag `v0.0.2`.

**3.2 Update from v0.0.1** (Owner, on the Mac from Phase 2)
- Within about 15 s of launch (or Settings > Check for updates) the "Update ready" toast appears and the Dock shows a badge.
- "Restart to update" swaps the app and relaunches it as 0.0.2, without Open Anyway.
- Repeat with "Later" then Cmd+Q: the next launch is 0.0.2.
- Note whether Keychain asks again after the update (expected once per update with ad-hoc signing; plan 8).
- If the app is not in `/Applications` or the folder is not writable, the toast offers the download page instead.
- Done when: both paths install, and the result is written in `docs/reports/mac-verification.md`.
- If Keychain prompts after every update are annoying: decide on the fallback in plan 8 (vault key in an app-protected file instead of Keychain; weaker).

---

## Phase 4: Owner decisions still open

Answer these any time; each is a small Agent task once decided.

| # | Decision | Today | Where it changes |
|---|---|---|---|
| 4.1 | Cmd+1 | Selects Home; apps on Cmd+2..9 | `main/menu.js`, `renderer/tabs/index.js` |
| 4.2 | Tile corners and hover shadow | 10/12 px radii and a soft shadow, matching the web frontend | `renderer/home/home.css` (plan 4.1 says 2/4 px and flat) |
| 4.3 | AI Chat refusal fallbacks | On for Opus, Sonnet, Fable (a declined request is retried on a fallback model, may add cost) | `main/tools/chat/logic.js`, `shared/contract.js` `CHAT_MODELS` |
| 4.4 | Keychain fallback after updates | Keychain | Phase 3 result decides |

---

## Phase 5: Assets you supply (Owner), then wiring (Agent)

Put files in `branding/` with the exact names (see `branding/README.md`). Agents never draw or edit them.

| File | Then the agent |
|---|---|
| `branding/w-mark.png` (W alone, transparent, at least 1024 px wide) | Nothing to code: the intro picks it up automatically (`app:info` reports it). Check the intro frames. |
| `branding/tray/trayTemplate.png` and `@2x` (18 and 36 px, black on transparent) | The menu bar uses them instead of the "IW" text automatically. Check on a Mac. |
| `branding/dmg-background.png` (1320 x 800) | Adjust the icon positions in `electron-builder.yml` `dmg.contents` for a 660 x 400 window; rebuild and look at the DMG. |
| A screenshot of the Open Anyway step | Add it to the README "macOS app" section (plan 7: one screenshot, five lines). |

---

## Phase 6: Known gaps, low priority (Agent)

From the final review; none blocks a release.

- **Last tool not reopened at launch.** `ui-state.json` `lastTool` is saved but unused. Decide whether a tool should reopen (plan 4.2 says "remembers last tool"); Home stays first today. Files: `renderer/sidebar/index.js`.
- **Cross-section imports.** `renderer/tabs/strip.js` imports `renderer/motion/flip.js`; `renderer/intro/logic.js` imports `renderer/home/logic.js`. Fine while all sections exist; move shared helpers to `renderer/shell/` if a section is ever removed.
- **Backup key derivation blocks briefly.** `scryptSync` (about 100 ms) in `main/vault/backup.js` during export and import. Switch to async `crypto.scrypt`; tests in `test/s3-backup.test.js`.
- **GitHub Pages apps share one origin.** All `workableprojects.github.io/<App>` sites share storage per origin, so an app tab could read another org app's storage. Inherent to GitHub Pages; only custom domains separate them. No code change; note for app owners.
- **Status tool keeps polling** every 5 minutes after you leave it. Stop the timer on unmount in `renderer/tools/status/`.
- **Universal download size** is about 229 MB per file. If that matters, ship separate arm64 and x64 builds (`electron-builder.yml` `mac.target` arch list) and teach the updater and `latest.json` to pick by `process.arch`.

---

## Phase 7: Merging into main (Owner decides, Agent does)

`main` is untouched and runs the GitHub Pages deploy. Before merging `app-macOS` into `main`:

1. **Pages would publish the app's files.** `.github/workflows/pages.yml` uploads the whole repo (`path: .`) on every push to `main`. Change it to upload only the web frontend (`index.html`, `styles.css`, `app.js`, `config.js`, `assets/`, `public/`), for example by copying those into a `_site/` folder in the job and uploading that.
2. **Workflow trigger.** After the merge, `workflow_dispatch` works from the Actions tab, so the push trigger on `app-macOS` in `.github/workflows/mac-build.yml` can be removed or switched to `main`. Update `test/s8-workflow.test.js` to match.
3. **README.** The root README describes both the web frontend and the macOS app; check it reads well on `main`.
4. **Web frontend parity.** The app hides dot-repos; the web frontend still lists `.github`. Apply the same filter in the root `app.js` if wanted.
5. Open the pull request from `app-macOS` to `main`, let both workflows run, merge.

---

## Phase 8: Later, if wanted

- **Developer ID signing and notarisation** (paid Apple account): removes Open Anyway and the Keychain prompts after updates, and lets the updater move to the standard path. Slot signing into the `mac-build.yml` build step (secrets for the certificate and notarisation), set `hardenedRuntime: true`, and keep the custom updater or switch to `electron-updater`.
- **Announcements tool** built on Discord Webhooks (plan 3.3 mentions it as the next step).
- Anything new from daily use: add it here as a new item.

---

## Changing this plan

The app was built so later changes stay safe. For any change:

1. **Read first:** `docs/macos-app-plan.md` (the design), `shared/contract.js` (IPC channels, owners, store files, modules), `shared/store-schema.md`, and the section report in `docs/reports/` for the area you touch.
2. **Contract first:** a new IPC channel, store file, setting, bus event or renderer module goes into `shared/contract.js` (and `shared/store-schema.md`) before the code. `main/index.js` refuses channels that are not in the contract or not owned by the registering section.
3. **Stay in the design system:** tokens from `shared/tokens.css`, plain copy (verb plus object buttons, no exclamation marks or emoji), motion only through the `--dur-*` tokens and `--ease`, reduced motion respected.
4. **Never touch the logos** in `branding/`; the build only scales and centres them.
5. **Checks before pushing:** `npm run lint`, `npm test`, `npm run smoke`, and the Electron check of the section you changed (`scripts/check-s1.js`, `check-s3.js`, `check-s4.js`, `check-s6.js`, `check-s7.js`; most need `NODE_PATH=$(npm root -g) xvfb-run -a` on Linux). Every push to `app-macOS` runs the real macOS build and launch check in CI.
6. **Big changes:** split them into sections with their own owned files and run them in waves, as `docs/macos-app-plan.md` section 9 describes; task specs live in `.claude/delegation/macos-app/`.
7. **Record it:** tick or edit the item here, and add a short report in `docs/reports/` for anything non-trivial.
