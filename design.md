# Classic Theme Design Guide

This document defines Mahjo's **Classic** theme: the dark green and gold private-club visual style exposed in Settings as `Classic`.

Implementation note:

- UI label: `Classic`
- Stored theme key: `classic`
- Applied body dataset: `body[data-theme="club"]`
- Mapping lives in `public/js/client-v2.js`

## Design Intent

Classic should feel like an elegant private Mahjong room:

- Deep green felt and lacquered dark surfaces.
- Warm gold highlights with restrained shine.
- Ivory tile faces that remain crisp against the darker table.
- Strong game readability, even with the richer atmosphere.
- Premium and composed, not casino-noisy or overly decorative.

## Theme Character

Classic should read as:

- Emerald table field.
- Dark green shell and player panels.
- Brushed gold controls, wind chips, and emphasis states.
- Cream-gold typography for readability.
- White-ivory tile faces and warm amber tile backs.

Classic should avoid:

- Pale beige app surfaces.
- Rose-led accents as the dominant language.
- Flat monochrome dark UI.
- Bright neon green.
- 3D rack theatrics that belong to the separate `3D` theme.

## Core Tokens

Classic is defined by `body[data-theme="club"]` in `public/css/game.css`.

| Role | Token | Value |
| --- | --- | --- |
| App background | `--bg` | `#05261e` |
| Secondary background | `--bg2` | `#0a3329` |
| Border / trim | `--bg3` | `#a8894d` |
| Warm accent | `--rose` | `#d3b875` |
| Warm highlight | `--rose-lt` | `#efd88f` |
| Warm wash | `--rose-pale` | `rgba(211,184,117,0.18)` |
| Primary gold | `--gold` | `#d9b35d` |
| Gold highlight | `--gold-lt` | `#f2d78a` |
| Gold wash | `--gold-pale` | `rgba(217,179,93,0.18)` |
| Table green | `--teal` | `#0f6f5a` |
| Table highlight | `--teal-lt` | `#35a686` |
| Table wash | `--teal-pale` | `rgba(53,166,134,0.20)` |
| Primary text | `--text` | `#f8edd0` |
| Secondary text | `--text2` | `#e8d8a7` |
| Muted text | `--text3` | `#c6ad72` |
| Panel base | `--panel-bg` | `rgba(8,41,34,0.92)` |
| Tile face | `--tile-bg` | `#fff9e9` |
| Tile backs | `--tile-back-a`, `--tile-back-b` | `#be8736`, `#e2b75f` |

## Color Hierarchy

Use color by role:

- **Green** owns the environment: table, shell, quiet containers.
- **Gold** owns emphasis: chips, active actions, accents, callouts.
- **Cream text** owns readability on dark surfaces.
- **Ivory tile faces** remain the brightest repeated element in gameplay.

The visual hierarchy should usually be:

1. Tile faces.
2. Active player/action state.
3. Discard pool and table field.
4. Secondary player labels and scores.
5. Background chrome.

## Typography

### Families

- **Brand / elevated headings:** `Cormorant Garamond`
- **UI text:** `Nunito`
- **Room codes:** `Space Mono`
- **Wind chips:** `Noto Serif TC`

### Tone

- The Classic theme may feel slightly more formal than Lite.
- Use cream/gold text contrast carefully; avoid dim labels that disappear into dark green.
- Compact gameplay typography remains preferred over oversized display text.

## Layout System

Classic keeps the normal non-3D game structure:

- Fixed top header.
- Main game table and right chat rail.
- Center discard pool.
- Opponent panels around the table.
- Human hand at the bottom.
- Action bar anchored to the lower edge.

The composition should feel polished and framed, but not spatially theatrical. Perspective tricks and exaggerated table depth belong to `3D`, not Classic.

## Surface Language

### Background

The outer background uses a dark green base with subtle wood-like striping and soft radial accents. It should feel atmospheric without becoming a texture showcase.

### Panels

Panels should use:

- Dark green translucent fills.
- Gold-adjacent borders.
- Softer shadow depth than the 3D theme.
- Clear separation from the table without looking like floating beige cards.

### Header

Header styling should:

- Blend into the darker green shell.
- Preserve clear round, wall, and utility affordances.
- Use gold-toned trim where emphasis is helpful.
- Keep controls restrained and compact.

## Table and Board

### Center Table

The center table is the heart of Classic:

- Emerald gradient base from deep felt to brighter green.
- Subtle radial highlights.
- Dark translucent discard pool interior.
- Gold-adjacent trim rather than pale ivory framing.

### Discard Pool

- Stay highly legible against the green field.
- Avoid strong flashing in Classic; the theme intentionally suppresses discard-pool flash effects.
- Use containment and spacing, not loud animation, to preserve focus.

## Tiles

### Tile Faces

Tiles should remain:

- Warm ivory.
- Bright enough to sit forward from the table.
- Softly shadowed.
- Crisp in both hand and discard contexts.

### Tile Backs

Classic hidden tiles use a gold/amber family rather than blue backs:

- Warm ochre gradient.
- Readable as premium game pieces.
- Distinct from revealed ivory faces.

### Tile Priority

Do not darken tile faces to match the shell. The bright face-on-dark-field contrast is one of the theme's strongest usability advantages.

## Player State Design

### Wind Chips

Classic wind chips are central identifiers:

- Gold-ivory gradient face.
- Dark green text.
- Warm border.
- Soft shadow for distinction on dark panels.

Both active and inactive chips use the gold treatment; the active state gains stronger glow and emphasis.

### Active Player

The active player state should be unmistakable:

- Warm gold-highlighted panel field.
- Strong pale-gold border.
- Soft outer glow.
- Player text remains high-contrast cream.

Classic intentionally treats the active player as a gold callout, not as a rose-tinted panel.

### Scores and Profile Text

- Primary stat text stays cream.
- Secondary details stay warm muted gold.
- Positive values may use green lift.
- Negative values may use pale warm accent.

## Buttons and Actions

### Neutral Controls

Neutral action controls should feel dark, glassy, and restrained:

- Green translucent background.
- Warm gold border.
- Cream/gold text.

### Available Actions

Available gameplay actions use the unmistakable Classic gold state:

- Gold gradient fill.
- Dark green text.
- Warm luminous border.
- Mild elevation on hover.

### Timed Actions

Timed claim actions preserve the darker green button body while the gold progress layer drains away. This makes urgency readable without flooding the interface with animation.

## Supporting Components

### Chat Rail

- Should remain secondary to the game surface.
- Use dark panel fills and warm borders.
- Text contrast must stay strong against the darker background.

### Modals and Settings

- May use the common component geometry, but in Classic they should inherit the green-and-gold token palette.
- Use warm highlighted borders and cream text.
- Avoid snapping back to pale Lite-theme visuals.

### Theme Swatch

The Classic settings swatch is a green-to-gold diagonal mix and should continue to preview the theme accurately.

## Motion and Feedback

Classic motion should feel controlled:

- Hover states lift gently.
- Active buttons gain polished gold emphasis.
- The discard pool avoids noisy flashing.
- Emphasis should read like table illumination, not like arcade effects.

## Responsive Guidance

- Preserve tile face readability first.
- Keep action buttons easy to distinguish in dim/dark contexts.
- Gold callouts must remain visible on small screens without covering the board.
- Dark green panels should not collapse into one low-contrast mass; borders and spacing need to survive responsive compression.

## Classic Theme Decision Rules

When editing the Classic theme:

1. Confirm the selector is `body[data-theme="club"]`.
2. Prefer green field + gold emphasis before adding any new accent.
3. Keep tile faces bright and warm.
4. Use gold for active, chosen, or actionable states.
5. Keep neutral chrome dark and quiet.
6. Do not borrow 3D perspective treatments from `club3d`.
7. Preserve high contrast for names, scores, actions, and tile edges.

## Implementation References

Primary files:

- `public/css/game.css`
- `public/js/client-v2.js`
- `public/index.html`

Most relevant selectors and mappings:

- `THEME_DATASET.classic = 'club'`
- `body[data-theme="club"]`
- `.theme-swatch-club`
- `.player-panel.active`
- `.wind-chip`
- `.action-bar .btn-outline.can-act`
- `.action-bar .btn-outline.can-act.timed`
