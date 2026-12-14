# v0.0.3 plan: design system + UI/UX pass

Goal: replace v0.0.2's brutalist, inconsistent UI with one design system (DESIGN.md) and apply it to every view,
plus the UX gaps the owner called out (sidebar) and a few missing features (pinned apps on Home, tile context
menu, keyboard shortcuts sheet, chat example prompts).

## Decisions (Opus)
- Keep brand: Space Grotesk + Inter, the four themes, monochrome primary buttons. Add one signal accent per theme
  (cyan dark / teal light / ink on brand themes) for current place, focus and links.
- Hairline borders + tonal layering; selection is a tint. Uppercase tracked labels, eyebrows, hero metric removed.
- Shared components live in `renderer/shell/shell.css`; views stop re-declaring buttons/inputs.
- No new IPC channels or bus events: pin/unpin from Home reuses `ui:changed`; the shortcuts sheet lives in the palette.

## Waves
- Wave 0 (Opus, done): `shared/tokens.css` (full spacing scale incl. the missing `--space-3`, type scale, radii,
  accent/selection/shadow tokens), `renderer/shell/shell.css` component layer, `DESIGN.md`, `.claude/tools/shot.js`.
- Wave 1 (parallel, disjoint files):
  - T01 Sonnet: sidebar, tab strip, palette, picker, shortcuts sheet
  - T02 Sonnet: Home, Settings, Saved data
  - T03 Sonnet: AI Chat, Discord Webhooks
  - T04 Nemotron (T2): Notes, Utilities, Status, update toast (CSS only)
- Wave 2 (Opus): verify each diff, screenshots in all themes, integration fixes, intro/first-run check,
  version 0.0.3, docs, commit, push, tag.
