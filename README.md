# Peg Light Board

A glowing peg drawing board made with p5.js 2.4. It fills the screen on phones, iPads, and desktops.

## Overview
Peg Light Board is a digital take on the classic light-up peg toy. You get a black board full of empty holes. Fill a hole with a colored peg and it glows against the dark background, so you can build pixel-art pictures one peg at a time.

Pick a color with the color button, then tap an empty hole to place a peg in that color. Tap a peg again to remove it. Drag across the board to place a whole line of pegs, or start a drag on a peg to remove several at once. Pick a board size to match what you're making: 5 × 5 (micro:bit), 5 × 7, 8 × 8, 16 × 16, 32 × 32, the full 160 × 120 MakeCode Arcade screen, or any custom size up to 160 × 160. Save your drawing as a JSON file and open it again later on any device.

The app runs in the browser and needs no install. It fills the whole screen on iPads, phones, and computers, and it was built to meet WCAG 2.2 AA and Section 508. Everything works with touch, a mouse, a keyboard, or a screen reader.

[Production url](https://chaoaj.github.io/ltbrt/)

## Features
- Board sizes: 5 × 5 (micro:bit), 5 × 7, 8 × 8, 16 × 16, 32 × 32, 160 × 120 (Arcade screen), or Custom (any width × height up to 160). Holes are evenly spaced and sized as large as fits the screen in portrait or landscape
- **Tap an empty hole** to place a peg in the current color; **tap a peg** to remove it
- **Drag** to place a line of pegs, or start a drag on a peg to remove several
- The **color button** locks in one of 16 colors for placing pegs
- One-line toolbar: Grid, color, Undo (up to 100 steps), and a Menu with Clear board, Save, Open, Ask color each tap, Hole outlines, Full screen (where supported), and Help
- **Ask color each tap** (in the Menu) opens the 16-color palette for every hole you tap instead
- **Menu → Save** downloads the drawing as JSON; **Menu → Open** loads it back
- **Copy for MakeCode Arcade** (toolbar Copy on wider screens, and in the Menu) copies the board as MakeCode Arcade image text you can paste into the Arcade image editor. Each peg color uses the nearest Arcade palette color, and empty holes are transparent.
- **Paste from MakeCode Arcade** (toolbar Paste on wider screens, the Menu, or Ctrl/⌘+V on the board) brings in a copied MakeCode Arcade image up to 160 × 160. By default the board changes to the image's size; uncheck that option to center the image on the current board instead (the board still grows if the image doesn't fit). The image replaces the board, and Undo brings the old board back. Colors stay exact Arcade colors unless you choose to change them to the 16 peg colors. Black (`f`) pixels become black pegs (or empty holes if you uncheck that option), and transparent pixels become empty holes.
- **Light board** (in the Menu) switches to a white board where black pegs show as true black. On the dark board, black pegs show as dark gray (#5E5E5E) so you can see them, but they're still saved and copied as black. Your board choice is saved in the JSON file.

## Accessibility (WCAG 2.2 AA / Section 508)
- All controls are real HTML buttons with visible text labels and 44 × 44 px touch targets
- Keyboard: Tab to the board, then use the arrow keys to move (Shift + arrow jumps 8 holes), Enter/Space to place or remove a peg, Delete to remove a peg, and Ctrl/⌘+Z to undo. Arrow keys also move around the palette, and Esc closes it.
- Screen readers announce the row, column, and color as you move. Actions such as saving and opening a file are announced too.
- Every palette color shows its name, so you don't have to tell colors apart by sight
- The focus ring is yellow with a black edge, so it shows on dark holes and on bright pegs

## Palette (exact hex values)
White `#FFFFFF`, Light Gray `#C0C0C0`, Gray `#808080`, Brown `#8B4513`,
Red `#FF0000`, Orange `#FF8C00`, Yellow `#FFFF00`, Lime `#00FF00`,
Green `#008000`, Teal `#008080`, Cyan `#00FFFF`, Sky Blue `#87CEEB`,
Blue `#0000FF`, Purple `#800080`, Magenta `#FF00FF`, Pink `#FF69B4`

## MakeCode Arcade export
Copy puts the board on the clipboard as an image literal:
```
img`
. . 2 4 . .
. . 8 7 . .
`
```
Each character is one hole: `.` is empty (transparent), and `1`–`9` and `a`–`f` are MakeCode Arcade's default palette colors.

| Peg color | Arcade | Peg color | Arcade |
|---|---|---|---|
| White | `1` #FFFFFF | Lime | `7` #78DC52 |
| Light Gray | `d` #E5CDC4 | Green | `7` #78DC52 |
| Gray | `b` #A4839F | Teal | `6` #249CA3 |
| Brown | `e` #91463D | Cyan | `9` #87F2FF |
| Red | `2` #FF2121 | Sky Blue | `9` #87F2FF |
| Orange | `4` #FF8135 | Blue | `8` #003FAD |
| Yellow | `5` #FFF609 | Purple | `c` #5C406C |
| Pink | `3` #FF93C4 | Magenta | `a` #8E2EC4 |

Colors from a loaded file that aren't in the peg palette use the nearest Arcade color in OKLab color space.

### Pasting from MakeCode Arcade
Paste accepts the same `` img`…` `` text, with or without the `` img` `` wrapper. Each Arcade color keeps its exact color, so copying a pasted image back out gives the same Arcade image. If you choose **Change colors to the 16 peg colors**, each Arcade color becomes the peg color it was copied from: Arcade green becomes Lime, purple becomes Magenta, dark purple becomes Purple, light blue becomes Sky Blue, mauve becomes Gray, and tan becomes Light Gray. Black (`f`) becomes a black peg (shown gray on the dark board, true black on the Light board), or an empty hole if you uncheck **Place black pixels as black pegs**. Black stays black, even with the 16-peg-color option, because the peg palette has no black.

## File format
```json
{
  "app": "ltbrt-peg-board",
  "version": 1,
  "width": 16,
  "height": 16,
  "background": "dark",
  "savedAt": "2026-12-02T15:22:00.000Z",
  "palette": [{ "name": "White", "hex": "#FFFFFF" }, ...],
  "cells": [
    [null, "#FF0000", null, ...],
    ...
  ]
}
```
`cells` holds `height` rows of `width` entries. Each entry is `null` (an empty hole) or a `"#RRGGBB"` color.
`background` is `"dark"` or `"light"` and is optional. Older files that use `"gridSize"` for square boards still open. Open also accepts a flat array of `width × height` cells, and palette index numbers (0–15) in place of hex colors.

## Files
- `index.html` + `sketch.js`: production build, using `libraries/p5.js`
- `index-dev.html` + `sketch-dev.js`: development build, using p5 2.4.0 from the CDN
- `style.css`, `manifest.webmanifest` (lets Android "Install app" open full screen)

## Large boards
A 160 × 120 board has 19,200 holes. The board is drawn in batches, so it still redraws in a few milliseconds. The glow effect is turned off above 64 × 64, where holes are too small for it to show. On a phone, the holes on a 160 × 120 board are only about 2 px wide, so it works best on an iPad or a computer, with drag-painting and the keyboard.
