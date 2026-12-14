# v0.0.3 final round: "paid app" polish + liquid glass (applies to T07–T10)

Owner: "UI looks very basic still… add liquid glass and liquid glass buttons… this is supposed to look like a paid
app." Reference bar: Linear, Raycast, Arc, Vercel, Apple's liquid glass. Read COMMON.md rules (they still apply) with
these changes:
- **No screenshots.** Implement, then run `npm run lint`, `npm test`, `ELECTRON_RUN_AS_NODE= npm run smoke`. The
  orchestrator does the visual pass.
- If writing the report file is refused, put the report in your final message.

## New foundation (already in, read `shared/tokens.css` and `renderer/shell/shell.css`)
- Dark surfaces are tiered charcoal: chrome `#08090b`, well `--surface #0e0f12`, `--surface-panel #15171c`,
  `--surface-raised #191b21`, `--surface-hover #1e2028`, `--surface-active #262932`; ink is off-white `#f4f4f5`;
  borders `--hair` = rgba(255,255,255,.08). Light: white cards with `#e4e4e7` hairlines.
- **Liquid glass**: tokens `--glass-fill`, `--glass-specular`, `--glass-rim`, `--glass-sheen`, `--glass-clear`,
  `--glass-blur`. Class `.glass` (any floating surface), glass is automatic on `.menu`, `.modal`, `.toast`,
  `.btn`/`.btn-secondary`/`.btn-glass`. `.btn-pill` makes a capsule. `.btn-primary` is solid with a specular sheen.
- `.seg` controls get a sliding glass thumb automatically (main.js) — just keep `role="radio" aria-checked` (or
  `role="tab" aria-selected`) on the options.
- `.kbd` is now a mono keycap. Scrollbars, focus rings, selection colour, font smoothing are global already.
- Keyframes may animate only transform, opacity, clip-path (test-enforced in the files `test/s4-motion.test.js`
  lists; keep that rule everywhere). Durations/easing: tokens only.
- Copy: sentence case everywhere ("AI chat", "Saved data", "Ping all now"), verbs on buttons, no emoji, no "!".
  Keep data-key / ids / classes that tests and `scripts/check-*.js` use.
