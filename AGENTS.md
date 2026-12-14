# CLAUDE.md

Itz Workable Launcher: the web launcher (repo root: `index.html`, `styles.css`, `app.js`, `config.js`, deployed to GitHub Pages from `main`) and the Electron macOS app (branch `app-macOS`).

## Releasing the macOS app

**Short answer: let CI create the release. Do not make the release on GitHub first.**

1. On `app-macOS`, set `version` in `package.json` (and `package-lock.json`, `npm install --package-lock-only`) to the new version, for example `0.0.2`. Commit and push.
2. Push a matching tag **from your own computer**:
   ```bash
   git fetch origin && git tag v0.0.2 origin/app-macOS && git push origin v0.0.2
   ```
3. `.github/workflows/mac-build.yml` runs on the tag: tests, lint, icons, universal build, inspection (signature, architectures, fuses, DMG, a real launch), then the release job checks that the tag matches `package.json`. It then creates the GitHub Release with the DMG, the zip and `latest.json`. The in-app updater reads `latest.json` from the latest release.
4. Done when the workflow is green and the release shows the three files.

Why CI first: the release then always has its files from the same green run, and nothing can clash.

**If you do make the release on GitHub first** (Releases > Draft a new release, new tag `v<version>`, target `app-macOS`): that also works since the fix in commit "Release job uploads into a release made on GitHub instead of failing". Creating the tag starts the same workflow, which uploads the three files into your release and keeps its title, notes and pre-release flag. Use this only when you want a custom title, notes or the pre-release flag up front. A release CI creates itself is a normal (not pre-release) release titled with the tag, with generated notes; edit it afterwards if needed.

**If a release run fails:** fix the problem on `app-macOS`. A re-run uses the workflow as it was at the tag's commit, so to pick up a fix, move the tag: `git tag -f v<version> origin/app-macOS && git push -f origin v<version>`. A release that already exists is updated, not duplicated.

**Cloud Claude sessions cannot push tags or create or edit releases** (the session's git proxy only allows the working branch, and the GitHub API refuses release edits). The tag step is always yours; an agent can prepare everything up to it.

## Working on the macOS app

- Design and sections: `docs/macos-app-plan.md`. What is left: `docs/macOSapp/finish-plan.md`. Reports: `docs/reports/`.
- Contract first: new IPC channels, store files, settings, bus events or modules go into `shared/contract.js` and `shared/store-schema.md` before code. `main/index.js` refuses channels that are not in the contract or not owned by the registering section.
- Design system only (`DESIGN.md`): tokens in `shared/tokens.css`, shared components (`.btn`, `.input`, `.seg`, `.group`, `.list-item`, `.page`, `.menu`, `.modal`…) in `renderer/shell/shell.css`; views use them and never re-declare buttons or fields. Hairline borders, selection is a tint (`--surface-selected`), never a full-ink border or slab; plain copy (buttons are a verb plus an object, no exclamation marks, no emoji); motion through `--dur-*` and `--ease`; reduced motion respected.
- See your change: `npm i --prefix .claude/tools` once, then `ELECTRON_RUN_AS_NODE= node .claude/tools/shot.js /tmp/shots --theme dark` (also `light`, `cyan`, `pink`, `--rail`, `--views home,chat,…`) saves PNGs of the real app with seeded data.
- Renderer CSS is enforced by `test/s4-motion.test.js`: never use raw durations (e.g. `1.4s`) or easing keywords (e.g. `ease-in-out`)—always use `var(--dur-*)` and `var(--ease)`.
- Never draw, recolour or edit the logos in `branding/`; the build only scales and centres them.
- Checks before pushing: `npm run lint`, `npm test`, `npm run smoke`, plus the Electron check for the area you changed (`scripts/check-s1.js`, `check-s3.js`, `check-s4.js`, `check-s6.js`, `check-s7.js`; on Linux most need `NODE_PATH=$(npm root -g) xvfb-run -a node ...`). Every push to `app-macOS` runs the real macOS build and launch check in CI.
- When running Electron checks from an Electron-hosted terminal or agent, unset `ELECTRON_RUN_AS_NODE` (e.g. `ELECTRON_RUN_AS_NODE= npm run smoke`). If `node_modules/electron/dist` is missing after `npm ci`, run `node node_modules/electron/install.js`.
- Keep `main` untouched until the merge steps in `docs/macOSapp/finish-plan.md` Phase 7 are done (the Pages workflow would publish the whole repo).
- Keep `CLAUDE.md` and `AGENTS.md` identical whenever either file is updated, so all agents use the same rules and follow every instruction consistently.
