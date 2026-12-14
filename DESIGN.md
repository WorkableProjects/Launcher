---
name: Itz Workable Launcher
description: Every WorkableProjects app in one calm macOS window.
colors:
  ink-dark: "#f4f4f5"
  chrome-dark: "#08090b"
  surface-dark: "#0e0f12"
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
    fontSize: "40px"
    fontWeight: 700
    lineHeight: "44px"
    letterSpacing: "-0.03em"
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
  sm: "4px"
  md: "6px"
  lg: "10px"
  xl: "14px"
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
    rounded: "{rounded.md}"
    height: "34px"
    padding: "0 12px"
  button-secondary:
    backgroundColor: "{colors.raised-dark}"
    textColor: "{colors.ink-dark}"
    rounded: "{rounded.md}"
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
    backgroundColor: "{colors.panel-dark}"
    rounded: "{rounded.lg}"
    padding: "16px"
---

# Design System: Itz Workable Launcher

The source of truth for values is `shared/tokens.css`; the shared components live in
`renderer/shell/shell.css`. This file explains how to use them. Values in the frontmatter mirror the
dark theme; the light, cyan and pink themes swap the same token names.

## Overview

**Creative North Star: "The Quiet Console"**

Launcher is a tool people open many times a day to get somewhere else: an app, a note, a chat. It
should feel like a well-made macOS utility. The chrome steps back, the apps' own logos carry the
colour, and the one signal colour (brand cyan in dark, a deep teal in light) appears only where the
user's attention is: the current place, the focused field, the link.

v0.0.2 shipped with a brutalist dialect (2px full-ink borders on every field, solid white slabs for
selection, uppercase tracked labels) and every view re-declared its own buttons. That is the look
this system replaces. Operate mode: precision and restraint, patterns people already know.

**Key characteristics:**
- The content well: window chrome (`--surface-chrome`) carries the sidebar and tabs; content floats in one rounded, lit panel.
- Liquid glass for everything that floats and for buttons: blurred, saturated backdrop, a specular top rim, a sheen.
- Tiered charcoal (chrome #08090b, well #0e0f12, panel #15171c, hover #1e2028), off-white ink #f4f4f5, white borders at 8%.
- Hairline borders, tonal layering (surface < panel < raised < hover < active), real shadows only on things that float.
- One signal colour, used sparingly. Never a gradient, never a glow.
- Space Grotesk for titles only; Inter for everything you read or click.
- One title per view, sentence-case labels, verbs on buttons.

## Colors

Neutral tonal ramp plus one signal colour per theme. Status colours appear only as dots, badges and
toasts, never as large fills.

### Primary
- **Signal Cyan** (`--accent`, #5ce1e6 dark): the current sidebar icon, focus rings, field focus, links, the selected tint (`--surface-selected`, 10% cyan).
- **Signal Teal** (#00737a light): the same role in the light theme (5.6:1 on white).
- In the cyan and pink brand themes the accent is ink (#0a0a0a); the theme surface is already the colour.

### Neutral
- **Surface** (`--surface`): the content area. **Panel** (`--surface-panel`): sidebar, list columns, cards, menus, dialogs. **Raised** (`--surface-raised`): buttons, search fields, tiles. **Hover / Active**: interaction states only.
- **Ink** (`--ink`), **Ink secondary** (rows, ghost buttons), **Ink muted** (descriptions, meta; ≥4.5:1), **Ink disabled** (placeholders only).
- **Hair** (`--hair`): every divider and resting border. **Line strong** (`--line-strong`): resting border of fields. **Line** (`--line`, full ink): reserved; do not use for borders.

### Named Rules
**The Tint, Not Slab Rule.** Selection and "current" are `--surface-selected` plus an accent-coloured icon. A solid `--action` fill means "the primary action", never "you are here".
**The One Signal Rule.** If more than one accent-coloured thing is visible in an area, one of them is wrong.

## Typography

**Display font:** Space Grotesk 700 (bundled). Page titles, section headings, the Home greeting, tile titles.
**Body font:** Inter 400/500/600 (bundled). Everything else.

### Hierarchy (tokens: `font: var(--type-*)`)
- **Display** (`--type-display`, 700 40/44, -0.03em): the Home greeting only.
- **Title** (`--type-title`, 700 26/32, -0.02em): one per view, in `.page-title`.
- **Heading** (`--type-heading`, 700 17/24): sections, dialog titles.
- **Body** (`--type-body`, 400 14/20) and **Body strong** (600): content and row labels.
- **UI** (`--type-ui`, 500 13/18): buttons, sidebar rows, tabs, segmented controls.
- **Small** (`--type-small`, 400 13/18): descriptions and hints.
- **Caption** (`--type-caption`, 500 12/16): meta, badges, group labels.
- **Mono** (`--type-mono`): code, JSON, hashes, URLs being edited. Never as decoration.

Group labels are sentence case in Caption, muted. No uppercase tracked labels anywhere.

## Layout

- Shell: 40px tab strip (title bar), 240px sidebar (56px rail), content area.
- Pages use `.page` (max 880px), `.page-narrow` (640px, settings and forms) or `.page-wide` (1120px, Home). Padding 40px top, 32px sides.
- Two-pane tools (AI Chat, Webhooks) use `.split`: a 240px panel list column and a main column with a 52px `.split-head`.
- Spacing scale 4/8/12/16/20/24/32/40/48/64 (`--space-*`). Tight inside groups (8–12), generous between sections (40). More space above a heading than below it.

## Elevation & Depth

Flat with tonal layering. Shadows only for things that float above the page.
- `--shadow-raise`: segmented control thumb, toasts.
- `--shadow-pop`: menus, the command palette, dialogs, the app picker.
- Tiles get `--shadow-pop` only on hover, with the `--lift` translate.

## Glass

Liquid glass is a material (tokens `--glass-fill`, `--glass-specular`, `--glass-rim`, `--glass-sheen`, `--glass-blur`):
`backdrop-filter: blur(22px) saturate(1.8)`, a translucent fill, a top-to-middle sheen gradient, a 1px specular inset at the
top edge and a faint rim. Where: the command palette, menus, dialogs, toasts, tooltips, the sidebar pill, the active tab,
the segmented thumb (which slides), and buttons (`.btn`, `.btn-secondary`, `.btn-glass`, `.btn-pill`). `.btn-primary`
stays solid for contrast with the same specular sheen. Never glass on large reading surfaces (the well, cards with text).

**The Material Rule.** Glass gradients are lighting on a material, not colour decoration. A gradient that adds a hue is wrong.

## Shapes

- `--radius-sm` 4px: badges, kbd, small marks.
- `--radius-md` 6px: every control (buttons, inputs, rows, segmented thumb, icon buttons).
- `--radius-lg` 10px: cards, tiles, groups, menus, dialogs, toasts.
- `--radius-xl` 14px: app icons on Home.
- Borders are `--border-hair` (1px). `--border-bold` is for focus outlines only.

## Components

All in `renderer/shell/shell.css`. Views use these classes; they do not re-declare them.

- **Buttons** `.btn` + `.btn-primary | .btn-secondary | .btn-ghost | .btn-danger`, sizes `.btn-sm` (28px), default (34px), `.btn-lg` (40px). One primary per area. Label is a verb plus an object ("Save key", "Add webhook").
- **Icon button** `.icon-btn`: 28px square, muted until hover. Always `aria-label` and `title`.
- **Fields** `.field` > `.field-label`, `.input | .select | .textarea` (`.mono` for code), `.field-hint`, `.field-error`. Focus = accent border + 3px `--accent-soft` ring.
- **Search** `.search-box` > svg + input + optional `.kbd`.
- **Segmented** `.seg` > button with `role="radio" aria-checked` or `role="tab" aria-selected`. The selected thumb is `--surface-active` with `--shadow-raise`, not an ink slab.
- **Grouped list** `.group` > `.group-row` > `.group-row-text` (`.group-row-label`, `.group-row-desc`) + `.group-row-control`. Settings, Saved data, Status.
- **Selectable rows** `.list` > `.list-item` (+ `.list-item-label`, `.list-item-meta`); state through `aria-current` or `aria-selected`.
- **Page scaffold** `.page` > `.page-head` (`.page-title`, `.page-desc`, `.page-actions`), `.section` > `.section-head` (`.section-title`, `.section-desc`).
- **Split** `.split` > `.split-list` + `.split-main` (`.split-head`).
- **Card** `.card`, **Badge** `.badge(-success|-warning|-danger|-info)`, **Dot** `.dot`, **Empty state** `.empty-state` (icon, title, desc, one button), **Menu** `.menu` > button[role=menuitem], **Modal** `.modal-backdrop` > `.modal`, **Toast** (`shell.toast`), **Kbd** `.kbd`, **Link** `.link`.

## Do's and Don'ts

### Do:
- **Do** take every size, colour, radius, duration and easing from a token (`var(--…)`). `test/s4-motion.test.js` enforces durations and easing.
- **Do** use `aria-current`/`aria-selected`/`aria-checked` to style state, so the look and the accessibility tree cannot drift apart.
- **Do** show the app's own logo wherever an app is listed (sidebar, palette, picker, status), at 16–20px with `--radius-sm`.
- **Do** give every empty state one sentence and one action.
- **Do** check light, dark, cyan and pink with `node .claude/tools/shot.js <dir> --theme <name>`.

### Don't:
- **Don't** use `--line` or `--border-bold` as a border on fields, cards or panels.
- **Don't** fill a selected row, tab or segment with `--action`.
- **Don't** write uppercase, letter-spaced labels or eyebrows above titles.
- **Don't** add a coloured bar down one side of a row or card to show state.
- **Don't** add colour gradients, glows, emoji, or exclamation marks (glass lighting gradients are the one exception).
- **Don't** draw, recolour or edit the logos in `branding/`.
