# Rules for every v0.0.3 task (read fully before starting)

Repo: /Users/caden/T3Code/Launcher, branch `app-macOS`, an Electron macOS app ("Itz Workable Launcher").
Read first: `CLAUDE.md`, `DESIGN.md` (the design system, mandatory), `shared/tokens.css`, `renderer/shell/shell.css`
(the shared component classes you must use).

## Hard rules
1. **Stay inside the files your task "Owns".** Other agents are editing other files at the same time in this same
   checkout. If you need a change in a file you do not own (especially `shared/tokens.css`, `renderer/shell/shell.css`,
   `shared/contract.js`, `renderer/main.js`), do NOT edit it: write the request under "Needs from orchestrator" in
   your report and work around it locally.
2. **No git commands that change state** (no commit, add, stash, checkout, reset, branch). `git diff`/`git status` are fine.
3. **Use the design system.** Use the shared classes from `renderer/shell/shell.css` (`.btn`, `.btn-primary`, `.btn-secondary`,
   `.btn-ghost`, `.btn-sm`, `.icon-btn`, `.field`, `.field-label`, `.field-hint`, `.input`, `.select`, `.textarea`, `.mono`,
   `.search-box`, `.kbd`, `.seg`, `.group`, `.group-row*`, `.list`, `.list-item*`, `.page`, `.page-narrow`, `.page-wide`,
   `.page-head`, `.page-title`, `.page-desc`, `.page-actions`, `.section*`, `.split*`, `.card`, `.badge*`, `.dot`,
   `.empty-state*`, `.menu`, `.modal*`, `.link`, `.divider`). Delete your file's local re-declarations of buttons, inputs,
   segmented controls etc. once markup uses the shared classes. Your own CSS only lays out your view.
4. **Tokens only.** Every colour, size, radius, font, duration and easing is a `var(--…)` from `shared/tokens.css`
   (fonts: `font: var(--type-title)` etc.). Never raw durations like `1.4s` or easing keywords like `ease-in-out`
   (`test/s4-motion.test.js` enforces this). Never `--line` or `--border-bold` as a border on fields/cards/panels
   (focus outlines only). Selection = `--surface-selected` tint + accent icon, never an `--action` fill.
5. **Copy:** buttons are a verb plus an object, sentence case, no exclamation marks, no emoji, no uppercase tracked
   labels, no eyebrow labels above titles. Keep existing factual copy unless the task says otherwise.
6. **Don't break behaviour.** Keep every existing feature, id, data attribute, aria attribute and keyboard shortcut that
   tests or scripts use (grep `test/` and `scripts/` for your selectors before renaming any class or id). Never edit
   tests to make them pass. Never touch logos in `branding/`.
7. **Accessibility:** visible focus, aria-labels on icon buttons, state via aria-current/aria-selected/aria-checked,
   reduced motion respected (durations come from tokens that already go to 0).

## Verify before reporting
```bash
cd /Users/caden/T3Code/Launcher
npm run lint
npm test
ELECTRON_RUN_AS_NODE= npm run smoke
# Screenshots of the real app (seeded data). Look at YOUR views in every theme you touched:
ELECTRON_RUN_AS_NODE= node .claude/tools/shot.js /tmp/v003-<task>/dark --theme dark --views <comma list>
ELECTRON_RUN_AS_NODE= node .claude/tools/shot.js /tmp/v003-<task>/light --theme light --views <comma list>
```
Views for shot.js: home, search, chat, notes, utils, webhooks, status, data, settings, palette. Add `--rail` for the
collapsed sidebar. Open the PNGs and actually look at them; fix what looks wrong, then look again. Other tasks change
other views at the same time, so ignore problems outside your files.

## Report
Write `.claude/delegation/v003/reports/<TASK>.md`: status (DONE / PARTIAL / BLOCKED), files changed, what you
changed and why (short), commands run with results, screenshots you checked, deviations, "Needs from orchestrator".
Final message: 3 lines.
