---
name: Itz Workable Launcher
description: Every WorkableProjects app in one calm macOS window.
colors:
  ink-dark: "#f4f4f5"
  chrome-dark: "#07080b"
  surface-dark: "#07080b"
  panel-dark: "#15171c"
  raised-dark: "#191b21"
  hover-dark: "#1e2028"
  active-dark: "#262932"
  muted-dark: "#a1a1aa"
  signal-cyan: "#5ce1e6"
  signal-teal: "#00737a"
  brand-pink: "#ff009d"
  ink-light: "#000000"
  surface-light: "#ffffff"
  panel-light: "#fafafa"
typography:
  display:
    fontFamily: "Space Grotesk, -apple-system, system-ui, sans-serif"
    fontSize: "52px"
    fontWeight: 700
    lineHeight: "56px"
    letterSpacing: "-0.04em"
  title:
    fontFamily: "Space Grotesk, -apple-system, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: "32px"
    letterSpacing: "-0.02em"
  heading:
    fontFamily: "Space Grotesk, -apple-system, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: "24px"
  body:
    fontFamily: "Inter, -apple-system, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  ui:
    fontFamily: "Inter, -apple-system, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: "18px"
  caption:
    fontFamily: "Inter, -apple-system, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "16px"
rounded:
  sm: "6px"
  md: "10px"
  lg: "18px"
  xl: "16px"
  pane: "22px"
  panel: "24px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "12": "48px"
  "16": "64px"
components:
  button-primary:
    backgroundColor: "{colors.ink-dark}"
    textColor: "{colors.surface-dark}"
    rounded: "{rounded.pill}"
    height: "34px"
    padding: "0 12px"
  button-secondary:
    backgroundColor: "rgba(255, 255, 255, .06) over the lens"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.pill}"
    height: "34px"
    padding: "0 12px"
  input:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.md}"
    height: "34px"
    padding: "0 12px"
  list-item-selected:
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.md}"
    height: "32px"
  card:
    backgroundColor: "rgba(255, 255, 255, .045)"
    rounded: "{rounded.lg}"
    padding: "20px"
---

# Design System: Itz Workable Launcher

The source of truth for values is `shared/tokens.css`; the shared components live in
`renderer/shell/shell.css`; the scene and the lens filter are inline SVG in `renderer/index.html`.
This file explains how to use them. Values in the frontmatter mirror the dark theme; the light,
cyan and pink themes swap the same token names.

## Overview

**Creative North Star: "Lens over light" (v0.0.4)**

Launcher is a tool people open many times a day to get somewhere else: an app, a note, a chat. The
window is a lit scene, three brand ribbons (cyan, pink, deep teal) under a veil, and everything you
touch is liquid glass floating over it: a frosted sidebar pane, clear capsules for controls, a sheet
thick enough to read on behind every page, and a lens of glass over every app icon. The apps' own
logos and the scene carry the colour; the chrome is clear.

v0.0.3 was a charcoal console with faint "glass" rims on near-black, which read as grey panels:
glass needs something behind it to bend. v0.0.4 gives it a scene and real optics.

**Key characteristics:**
- The scene: a base colour and three blurred ribbons per theme (`--scene-*`), a gloss line along two of them, a veil to calm it. It is the only colour field; nothing else adds gradients of hue.
- Floating panes: the sidebar and the view float `--well-inset` (10px) from the window edges and each other, rounded `--radius-well` (22px). Native app tabs are rounded to match.
- Home sits straight on the scene. Every other view sits on a sheet (`--glass-sheet`).
- One light source, top left, for the whole window: every rim is brightest at the top-left and again where the light leaves at the bottom-right.
- Capsules for controls (buttons, search, tabs, segmented, toasts), 18px slabs for cards and groups, 22px panes, 24px dialogs.
- One signal colour (`--accent`), used sparingly: focus rings, links, the caret.
- Space Grotesk for titles only; Inter for everything you read or click (brand faces, shared with the web launcher).

## Glass

Three grades, one recipe. Every glass shape has three layers:

1. **Backdrop.** `--glass-lens` (clear: controls, tabs, the sidebar pill, the segmented thumb) or
   `--glass-frost` (panes and floating things: sidebar, Home tiles, menus, dialogs, toasts). Both start
   with `url(#lg-lens)`, an SVG displacement filter (`renderer/index.html`) whose map is neutral in the
   middle and pushes outward near every edge, so what is behind bends at the rim like a thick lens.
   Reading surfaces use `--glass-sheet-filter` (blur only) under `--glass-sheet`.
2. **Rim.** A `::after` ring, `background: var(--glass-edge)` (or `--glass-edge-soft` on slabs),
   masked to the edge with `mask: var(--glass-ring); mask-composite: exclude` and `padding:
   var(--glass-rim-width)`. Panes that scroll (the sidebar, the view) draw the rim with
   `--glass-panel-rim` inset shadows instead.
3. **Depth.** `--glass-depth` (inner highlight at the top, caustic at the bottom) plus `--glass-shine`
   in the background (a specular crescent at the top-left, a soft glow at the bottom-right), and
   `--glass-drop` under things that float over the scene.

Fills: `--glass-tint` / `--glass-tint-hover` (controls), `--glass-panel` (frost), `--glass-sheet`
(reading), `--field-fill` (recessed fields and the segmented track).

**The Material Rule.** Glass gradients are lighting on a material, not colour decoration. Hue comes
only from the scene behind the glass.

**The Sheet Rule.** Text you read for more than a line sits on a sheet or a slab, never straight on
the scene. The Home greeting is the one exception (display size, checked for contrast in every theme).

## Colors

The scene plus a neutral ink ramp and one signal colour per theme. Status colours appear only as
dots, badges and toasts, never as large fills.

- **Scene** (`--scene-base`, `--scene-a1/a2`, `--scene-b1/b2`, `--scene-c1/c2`, `--scene-hi`, `--scene-veil`): dark is ink with cyan, pink and deep teal ribbons; light is pale blue-grey with pastel cyan and pink; cyan and pink are their brand colour with white and the other brand colour.
- **Signal** (`--accent`): cyan #5ce1e6 in dark, teal #00737a in light, ink in the cyan and pink themes.
- **Surface tints** (`--surface-panel`, `--surface-raised`, `--surface-hover`, `--surface-active`, `--surface-selected`) are translucent so they read on any glass. `--surface` stays opaque (intro, native views).
- **Ink** (`--ink`, `--ink-secondary`, `--ink-muted` ≥4.5:1 on its sheet, `--ink-disabled` for placeholders only).
- **Hair** (`--hair`): dividers inside glass. Glass edges are rims, not borders.

**The Tint, Not Slab Rule.** Selection and "current" are a glass pill (`--surface-selected` + depth + soft rim), never a solid `--action` fill.
**The One Signal Rule.** If more than one accent-coloured thing is visible in an area, one of them is wrong.

## Typography

**Display font:** Space Grotesk 700 (bundled). Page titles, section headings, the Home greeting.
**Body font:** Inter 400/500/600 (bundled). Everything else.

- **Display** (`--type-display`, 700 52/56, -0.04em): the Home greeting only.
- **Title** (`--type-title`, 700 26/32): one per view, in `.page-title`.
- **Heading** (`--type-heading`, 700 17/24): sections (including Home's "Pinned" and "All apps"), dialog titles.
- **Body**, **Body strong**, **UI** (buttons, rows, tabs), **Small** (descriptions), **Caption** (meta, badges), **Mono** (code, JSON, hashes; never decoration).

No uppercase tracked labels anywhere.

## Layout

- Shell: 40px tab strip (title bar, transparent over the scene), then two floating panes with 10px gaps: the sidebar (248px, 56px rail) and the view.
- Home (`.page-wide`, 1120px): the greeting and a 640px search capsule on the scene; Pinned is a dock of lenses (136px glass tiles, a 64px icon over the name); All apps is a grid of frosted cards (min 272px) with a 56px icon lens, the description, then language, age and an Open capsule.
- Pages (`.page` 880px, `.page-narrow` 640px) on the sheet, 48px top padding.
- Two-pane tools (`.split`): a 260px list column (a slightly lighter slab inside the sheet) and the main column with a 56px `.split-head`.
- Spacing scale 4/8/12/16/20/24/32/40/48/64 (`--space-*`). Tight inside groups, generous between sections, more space above a heading than below it.

## Shapes

- `--radius-pill`: buttons, tabs, search, segmented track and thumb, badges, toasts, icon buttons.
- `--radius-md` 10px: rows, inputs, menu items. `--radius-sm` 6px: kbd, small marks.
- `--radius-lg` 18px: cards, tiles, groups, menus. `--radius-xl` 16px: app icon lenses (18px in the Pinned dock).
- `--radius-well` 22px: panes and native app tabs. `--radius-xl-panel` 24px: the palette and dialogs.

## Components

All in `renderer/shell/shell.css`. Views use these classes; they do not re-declare them.

- **Buttons** `.btn` (clear glass capsule) + `.btn-primary` (the one tinted bead per area: solid ink, same rim and depth) | `.btn-secondary` | `.btn-ghost` | `.btn-danger`; sizes `.btn-sm` 28, default 34, `.btn-lg` 40. Label is a verb plus an object.
- **Icon button** `.icon-btn`: 28px round, muted until hover. Always `aria-label` and `title`.
- **Fields** `.field` > `.field-label`, `.input | .select | .textarea`: recessed wells (`--field-fill`, inner shadow), focus = accent border + 3px `--accent-soft` ring.
- **Search** `.search-box`: a clear glass capsule with a leading icon and optional `.kbd`.
- **Segmented** `.seg`: a recessed capsule; the selected option is a sliding glass bead (`.seg-thumb`).
- **Grouped list** `.group` > `.group-row`: an 18px slab with hairline dividers, soft rim.
- **Selectable rows** `.list` > `.list-item`; state through `aria-current` / `aria-selected`.
- **Page scaffold** `.page` > `.page-head`, `.section`. **Split** `.split`. **Card** `.card`. **Badge**, **Dot**, **Empty state**, **Menu**, **Modal**, **Toast**, **Kbd**, **Link**.
- **Glass** `.glass`: any floating frost element (the palette, the tooltip, the picker).

## Motion

One curve (`--ease`) and token durations (`--dur-*`), enforced by `test/s4-motion.test.js`. Views
rise in; page blocks and rows cascade; titles wipe on with a clip-path; pills and the segmented thumb
glide. Reduced motion shrinks all of it to a short fade.

## Do's and Don'ts

### Do:
- **Do** take every size, colour, radius, duration and easing from a token (`var(--…)`).
- **Do** build glass from the three layers above (backdrop, rim, depth); never a flat translucent fill alone.
- **Do** put reading text on a sheet or slab (The Sheet Rule).
- **Do** use `aria-current`/`aria-selected`/`aria-checked` to style state.
- **Do** show the app's own logo wherever an app is listed, inside a lens on Home.
- **Do** give every empty state one sentence and one action.
- **Do** check light, dark, cyan and pink (and `--rail`) with `node .claude/tools/shot.js <dir> --theme <name>`.

### Don't:
- **Don't** add hue with gradients on components, glows, or coloured halos; colour comes from the scene.
- **Don't** give glass a hard border; the rim is a lit gradient ring.
- **Don't** fill a selected row, tab or segment with `--action`.
- **Don't** write uppercase, letter-spaced labels or eyebrows above titles.
- **Don't** add a coloured bar down one side of a row or card to show state.
- **Don't** use emoji or exclamation marks.
- **Don't** draw, recolour or edit the logos in `branding/`.
