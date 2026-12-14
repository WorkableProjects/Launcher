# Rules for every wave agent

You are one of four agents working **at the same time in the same checkout** (`/home/user/Launcher`, branch `app-macOS`). Wave 1 (S0, S1, S2, S3, S8) is done and committed; read their reports in `docs/reports/` when you depend on them. Wave 2 agents build S4, S5, S6 and S7 in parallel. Read these rules before anything else.

## Read first
1. `docs/macos-app-plan.md` (whole plan; your section is in 9.2, your features in sections 3 to 8)
2. `shared/contract.js` (the contract: channels, owners, store files, modules)
3. `shared/store-schema.md` (file fields and shared types)
4. `docs/reports/S0.md` (how sections plug in: `register(ctx)`, `mount(ctx)`, `tool`)
5. `main/index.js`, `preload/index.js`, `renderer/main.js`, `renderer/index.html`, `shared/tokens.css` (read, never edit)
6. Your task spec in `.claude/delegation/macos-app/tasks/`

## Hard rules
- **Only create or edit the paths your spec lists under "Owns".** Anything else (contract, `main/index.js`, `package.json`, another section's folder, the plan) you report instead of touching. If the contract is missing something you need, stop that part and write it under "Contract requests" in your report.
- **Do not run `git commit`, `git push`, `git add`, `git stash`, `git checkout` or anything that changes git state.** The orchestrator commits each section after checking it. Other agents' uncommitted work is in the tree: never revert, delete or "clean up" files you do not own.
- **Do not run `npm install` or change `package.json`.** No new dependencies. Use Node built-ins, Electron APIs and plain browser JS. If a dependency is truly needed, say so in the report.
- **Never change the logos** in `branding/`.
- Never delete or weaken a test to get green, never silence an error, never skip a failing check. Report it.
- If the plan or contract is unclear or contradicts the code, write a specific question in your report rather than guessing on anything structural. Small local choices are yours.

## Code rules
- Main-process code: CommonJS, Node 22, Electron 45. Register only through `ctx` (`ctx.handle`, `ctx.on`, `ctx.emit`, `ctx.store`, `ctx.services`). Throw errors as `new Error('[CODE] text')` with codes `INVALID`, `FORBIDDEN`, `NOT_IMPLEMENTED`, `FAILED`.
- Keep Electron out of the logic you unit-test: put pure logic in small functions that take their dependencies as arguments, so `node --test` can run them without Electron.
- Renderer code: ES modules, no build step, no frameworks, no CDN. CSP is `script-src 'self'` and `style-src 'self'`: no inline scripts, no inline `<style>`, no `style="..."` attributes in HTML strings (setting `el.style.x` from JS is fine). Each module loads its own CSS with a `<link rel="stylesheet">` it appends to `<head>` (path like `/renderer/home/home.css`).
- Use the tokens in `shared/tokens.css` only. No new colours, no gradients, no glows, no shadows beyond what the frontend's `styles.css` already uses. Space Grotesk headings, Inter body, 2 px bold borders, 2 px / 4 px radii, spacing 4/8/16/24/40/64.
- Copy: plain. Headings name things. Buttons are verb + object ("Open app", "Restore key"). No exclamation marks, no emoji, no filler.
- Motion: only `transform` and `opacity`, the `--ease` curve and the `--dur-*` tokens; respect `prefers-reduced-motion` (the tokens already collapse). S4 adds the bigger motion later; do not build intro animations.
- Accessibility: every control has an accessible name, keyboard path works, visible focus (`:focus-visible` from the shell CSS).

## Checks before you report
Run and record the exact output summary of each:
- `npx eslint <your paths>` — clean.
- `node --test test/<your test files>` — all pass. Name test files `test/s<N>-*.test.js`.
- `npm test` and `npm run lint` — if something fails in a file you do not own, note it and move on.
- `npm run smoke` — must print `SMOKE OK`. It starts the real app under Xvfb with a throwaway data folder and reports which renderer modules mounted. If it fails because of another section's file, note it. You may also write your own Electron check script under `scripts/check-s<N>.js` if your spec allows it.

## Report
Write `docs/reports/S<N>.md` (you own it) with: status (`DONE`, `PARTIAL` or `BLOCKED`), what was built (paths), how it plugs into the contract, exact commands run with results, anything skipped and why, contract requests, open questions. Then reply with a 3-line summary.
