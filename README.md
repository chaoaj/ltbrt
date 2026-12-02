# Peg Light Board

A glowing peg drawing board made with p5.js 2.4. It fills the screen on phones, iPads, and desktops.

## Overview
Peg Light Board is a digital take on the classic light-up peg toy. You get a black board full of empty holes. Fill a hole with a colored peg and it glows against the dark background, so you can build pixel-art pictures one peg at a time.

You can work in two ways. Tap any hole to choose its color from a 16-color palette. Or turn on Paint mode and drag across the board to fill many holes at once. Start with a 16 × 16 grid for quick pictures, or switch to 32 × 32 for more detail. Save your drawing as a JSON file and open it again later on any device.

The app runs in the browser and needs no install. It fills the whole screen on iPads, phones, and computers, and it was built to meet WCAG 2.2 AA and Section 508. Everything works with touch, a mouse, a keyboard, or a screen reader.

[Production url](https://chaoaj.github.io/ltbrt/)

## Features
- 16 × 16 or 32 × 32 grid of holes on a black board
- Tap a hole to pick from a 16-color palette, or remove the peg
- **Paint mode**: tap or drag to paint with the brush color (or the eraser)
- One-line toolbar: Grid, Paint, brush color, Undo (up to 100 steps), and a Menu with Clear, Save, Open, Full screen (where supported), and Help
- **Menu → Save** downloads the drawing as JSON; **Menu → Open** loads it back

## Accessibility (WCAG 2.2 AA / Section 508)
- All controls are real HTML buttons with visible text labels and 44 × 44 px touch targets
- Keyboard: Tab to the board, then use the arrow keys to move, Enter/Space to choose a color (or paint), Delete to remove a peg, and Ctrl/⌘+Z to undo. Arrow keys also move around the palette, and Esc closes it.
- Screen readers announce the row, column, and color as you move. Actions such as saving and opening a file are announced too.
- Every palette color shows its name, so you don't have to tell colors apart by sight
- The focus ring is yellow with a black edge, so it shows on dark holes and on bright pegs

## Palette (exact hex values)
White `#FFFFFF`, Light Gray `#C0C0C0`, Gray `#808080`, Brown `#8B4513`,
Red `#FF0000`, Orange `#FF8C00`, Yellow `#FFFF00`, Lime `#00FF00`,
Green `#008000`, Teal `#008080`, Cyan `#00FFFF`, Sky Blue `#87CEEB`,
Blue `#0000FF`, Purple `#800080`, Magenta `#FF00FF`, Pink `#FF69B4`

## File format
```json
{
  "app": "ltbrt-peg-board",
  "version": 1,
  "gridSize": 16,
  "savedAt": "2026-12-02T15:22:00.000Z",
  "palette": [{ "name": "White", "hex": "#FFFFFF" }, ...],
  "cells": [
    [null, "#FF0000", null, ...],
    ...
  ]
}
```
`cells` holds `gridSize` rows of `gridSize` entries. Each entry is `null` (an empty hole) or a `"#RRGGBB"` color.
Open also accepts a flat array of `gridSize²` cells, and palette index numbers (0–15) in place of hex colors.

## Files
- `index.html` + `sketch.js`: production build, using `libraries/p5.js`
- `index-dev.html` + `sketch-dev.js`: development build, using p5 2.4.0 from the CDN
- `style.css`, `manifest.webmanifest` (lets Android "Install app" open full screen)
