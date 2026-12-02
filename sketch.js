/*
  Peg Light Board — a glowing peg drawing board built with p5.js 2.x

  - 16×16 or 32×32 grid of holes on a black board
  - Tap an empty hole to place a peg in the current color; tap a peg to remove it
  - Drag to place (or remove) many pegs; the color button picks from 16 colors
  - Menu option "Ask color each tap" opens the palette for each hole instead
  - Copy to / paste from MakeCode Arcade image text (img`...`)
  - Undo, clear, save to JSON, open from JSON
  - Keyboard: arrow keys move, Enter/Space choose color, Delete removes a peg,
    Ctrl/Cmd+Z undo

  p5.js draws the board; plain HTML controls handle the UI so they work with
  screen readers, keyboards, and touch.
*/

// ---------- Constants ----------

const PALETTE = Object.freeze([
  { name: "White", hex: "#FFFFFF" },
  { name: "Light Gray", hex: "#C0C0C0" },
  { name: "Gray", hex: "#808080" },
  { name: "Brown", hex: "#8B4513" },
  { name: "Red", hex: "#FF0000" },
  { name: "Orange", hex: "#FF8C00" },
  { name: "Yellow", hex: "#FFFF00" },
  { name: "Lime", hex: "#00FF00" },
  { name: "Green", hex: "#008000" },
  { name: "Teal", hex: "#008080" },
  { name: "Cyan", hex: "#00FFFF" },
  { name: "Sky Blue", hex: "#87CEEB" },
  { name: "Blue", hex: "#0000FF" },
  { name: "Purple", hex: "#800080" },
  { name: "Magenta", hex: "#FF00FF" },
  { name: "Pink", hex: "#FF69B4" },
]);

// MakeCode Arcade default palette (index character → color).
// Index 0 is transparent and is written as "." for empty holes.
// Source: https://arcade.makecode.com/developer/images
const ARCADE_PALETTE = Object.freeze([
  { ch: "1", name: "Arcade white", hex: "#FFFFFF" },
  { ch: "2", name: "Arcade red", hex: "#FF2121" },
  { ch: "3", name: "Arcade pink", hex: "#FF93C4" },
  { ch: "4", name: "Arcade orange", hex: "#FF8135" },
  { ch: "5", name: "Arcade yellow", hex: "#FFF609" },
  { ch: "6", name: "Arcade teal", hex: "#249CA3" },
  { ch: "7", name: "Arcade green", hex: "#78DC52" },
  { ch: "8", name: "Arcade blue", hex: "#003FAD" },
  { ch: "9", name: "Arcade light blue", hex: "#87F2FF" },
  { ch: "a", name: "Arcade purple", hex: "#8E2EC4" },
  { ch: "b", name: "Arcade mauve", hex: "#A4839F" },
  { ch: "c", name: "Arcade dark purple", hex: "#5C406C" },
  { ch: "d", name: "Arcade tan", hex: "#E5CDC4" },
  { ch: "e", name: "Arcade brown", hex: "#91463D" },
  { ch: "f", name: "Arcade black", hex: "#000000" },
]);

const APP_ID = "ltbrt-peg-board";
const FILE_VERSION = 1;
// Grid presets (width × height). MakeCode micro:bit images are 5 × 5;
// Arcade sprites are commonly 8 × 8, 16 × 16 or 32 × 32, and the Arcade
// screen is 160 × 120. Custom sizes go up to 160 on each side.
const PRESETS = Object.freeze([
  [5, 5],
  [5, 7],
  [8, 8],
  [16, 16],
  [32, 32],
  [160, 120], // full MakeCode Arcade screen
]);
const MAX_SIDE = 160;
const MAX_UNDO = 100;

// ---------- State ----------

let gridW = 16; // columns
let gridH = 16; // rows
let cells = []; // flat array: null (empty hole) or "#RRGGBB"
let sel = { r: 0, c: 0 }; // selected / keyboard-focused cell
let keyboardActive = false; // show the selection ring only for keyboard use
let brushColor = PALETTE[4].hex; // red
let askColor = false; // Menu option: tap opens the palette for that hole
let pendingAsk = null; // hole tapped while Ask color each tap is on
let strokeAction = null; // during a tap/drag: a color to place, or null to remove
let lightBoard = false; // Menu option: white board background
const BLACK = "#000000";
// black pegs are drawn in this gray on the dark board so they stay visible
// (#5E5E5E is just over 3:1 against the dark board). The stored color stays black.
const BLACK_ON_DARK = "#5E5E5E";
let showOutlines = true; // light hole outlines (3:1+ contrast on the board)
let undoStack = [];
let boardLayout = { cw: 0, ch: 0, cell: 0, ox: 0, oy: 0 }; // cw/ch: column/row spacing
let paletteTarget = null; // { r, c } for a cell, or "brush"
let returnFocusTo = null;
let painting = false;
let strokeChanged = false;
let lastPainted = null;
let cnv;
let ui = {};
let toastTimer = null;
let lastDialogOpen = 0;

// ---------- p5 lifecycle ----------

function setup() {
  const stage = document.getElementById("stage");
  cnv = createCanvas(
    Math.max(1, Math.floor(stage.clientWidth)),
    Math.max(1, Math.floor(stage.clientHeight))
  );
  cnv.parent(stage);
  noLoop(); // only redraw when something changes

  cacheUI();
  setupCanvasA11y();
  buildPalette();
  wireToolbar();
  wireCanvasInput();
  wireDialogs();
  resetBoard(16, 16);
  updateBrushButton();
  updateUndoButton();

  new ResizeObserver(fitCanvas).observe(stage);
  fitCanvas();
}

function draw() {
  const light = lightBoard;
  background(light ? 232 : 0);
  const { cw, ch, cell, ox, oy } = boardLayout;
  if (cell <= 0) return;
  const W = gridW;
  const H = gridH;
  const ctx = drawingContext;
  const TAU = Math.PI * 2;
  const rad = cell * 0.39;

  // board plate
  const pad = Math.max(2, cell * 0.3);
  noStroke();
  fill(light ? 255 : 10);
  rect(ox - pad, oy - pad, cw * W + pad * 2, ch * H + pad * 2, Math.max(4, cell * 0.5));

  // Everything below is drawn in batches (one path per kind of circle) so
  // big boards like 160 × 120 (19,200 holes) still redraw quickly.
  // save/restore keeps p5's own fill/stroke tracking in sync with the
  // canvas, since these batches set the canvas colors directly.
  ctx.save();

  // empty holes — outlines: #787878 on the dark board ≈ 4.5:1,
  // #767676 on white ≈ 4.5:1 (WCAG 1.4.11 needs 3:1)
  ctx.beginPath();
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (cells[r * W + c]) continue;
      const x = ox + (c + 0.5) * cw;
      const y = oy + (r + 0.5) * ch;
      ctx.moveTo(x + rad, y);
      ctx.arc(x, y, rad, 0, TAU);
    }
  }
  ctx.fillStyle = light ? "#F6F6F6" : "#141414";
  ctx.fill();
  ctx.lineWidth = showOutlines
    ? Math.max(Math.min(1.5, cell * 0.2), cell * 0.06)
    : Math.max(Math.min(1, cell * 0.15), cell * 0.05);
  ctx.strokeStyle = light
    ? (showOutlines ? "#767676" : "#CDCDCD")
    : (showOutlines ? "#787878" : "#343434");
  ctx.stroke();

  // pegs, grouped by the color they're drawn in (exact peg color; black
  // shows as gray on the dark board)
  const groups = new Map();
  for (let i = 0; i < cells.length; i++) {
    const col = cells[i];
    if (!col) continue;
    const shown = !light && col.toUpperCase() === BLACK ? BLACK_ON_DARK : col;
    if (!groups.has(shown)) groups.set(shown, []);
    groups.get(shown).push(i);
  }
  const glow = W * H <= 4096 && cell >= 6;
  const blur = glow
    ? (light ? Math.min(16, cell * 0.25) : Math.min(40, cell * 0.6)) * pixelDensity()
    : 0;
  for (const [shown, list] of groups) {
    ctx.beginPath();
    for (const i of list) {
      const x = ox + ((i % W) + 0.5) * cw;
      const y = oy + (Math.floor(i / W) + 0.5) * ch;
      ctx.moveTo(x + rad, y);
      ctx.arc(x, y, rad, 0, TAU);
    }
    ctx.shadowBlur = blur;
    ctx.shadowColor = glow ? shown : "transparent";
    ctx.fillStyle = shown;
    ctx.fill();
    if (light) {
      // thin dark rim so light colors (white, yellow) show on the white board
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(Math.min(1, cell * 0.1), cell * 0.04);
      ctx.strokeStyle = "#282828";
      ctx.stroke();
    }
  }
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";

  // small highlight so pegs read as plastic (skipped when holes are tiny)
  if (cell >= 8 && groups.size) {
    const hr = rad * 0.33;
    ctx.beginPath();
    for (const list of groups.values()) {
      for (const i of list) {
        const x = ox + ((i % W) + 0.5) * cw - rad * 0.46;
        const y = oy + (Math.floor(i / W) + 0.5) * ch - rad * 0.46;
        ctx.moveTo(x + hr, y);
        ctx.arc(x, y, hr, 0, TAU);
      }
    }
    ctx.fillStyle = "rgba(255, 255, 255, 0.27)";
    ctx.fill();
  }
  ctx.restore();

  // selection ring (keyboard focus, or the cell the palette is editing)
  const showForKeys = keyboardActive && document.activeElement === cnv.elt;
  const showForPalette = paletteTarget && paletteTarget !== "brush";
  if (showForKeys || showForPalette) {
    const t = showForPalette ? paletteTarget : sel;
    drawSelection(t.r, t.c);
  }
}

function drawSelection(r, c) {
  const { cw, ch, cell, ox, oy } = boardLayout;
  const x = ox + c * cw;
  const y = oy + r * ch;
  noFill();
  // two-tone ring: visible on dark holes and on bright pegs
  stroke(0);
  strokeWeight(Math.max(4, cell * 0.16));
  rect(x + 1, y + 1, cw - 2, ch - 2, cell * 0.18);
  stroke(255, 212, 0);
  strokeWeight(Math.max(2, cell * 0.08));
  rect(x + 1, y + 1, cw - 2, ch - 2, cell * 0.18);
}

// ---------- Layout ----------

function fitCanvas() {
  const stage = document.getElementById("stage");
  const w = Math.max(1, Math.floor(stage.clientWidth));
  const h = Math.max(1, Math.floor(stage.clientHeight));
  computeLayout(w, h);
  if (w !== width || h !== height) resizeCanvas(w, h);
  redraw();
}

function computeLayout(w = width, h = height) {
  // Exactly gridW × gridH evenly spaced holes, as large as possible
  // while the whole grid fits on screen (portrait or landscape), centered.
  const pad = Math.max(8, Math.min(w, h) * 0.02);
  const cell = Math.max(
    0.5,
    Math.min((w - pad * 2) / gridW, (h - pad * 2) / gridH)
  );
  boardLayout = {
    cw: cell,
    ch: cell,
    cell,
    ox: (w - cell * gridW) / 2,
    oy: (h - cell * gridH) / 2,
  };
}

function cellAt(e) {
  const rect = cnv.elt.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const { cw, ch, ox, oy } = boardLayout;
  const c = Math.floor((x - ox) / cw);
  const r = Math.floor((y - oy) / ch);
  if (r < 0 || c < 0 || r >= gridH || c >= gridW) return null;
  return { r, c };
}

// ---------- Board state ----------

function idx(r, c) {
  return r * gridW + c;
}

function sizeText(w = gridW, h = gridH) {
  return `${w} × ${h}`;
}

// Apply a board size + contents (used by new board, undo, open, paste)
function setBoard(w, h, newCells) {
  gridW = w;
  gridH = h;
  cells = newCells || new Array(w * h).fill(null);
  sel = { r: Math.min(sel.r, h - 1), c: Math.min(sel.c, w - 1) };
  syncGridSelect();
  computeLayout();
  updateCanvasLabel();
  redraw();
}

function resetBoard(w, h = w) {
  setBoard(w, h, null);
}

// Keep the Grid menu showing the current size; add a "W × H" entry for custom sizes
function syncGridSelect() {
  const value = `${gridW}x${gridH}`;
  const sel_ = ui.gridSize;
  let custom = sel_.querySelector("option[data-custom-size]");
  const isPreset = PRESETS.some(([w, h]) => w === gridW && h === gridH);
  if (isPreset) {
    if (custom) custom.remove();
  } else {
    if (!custom) {
      custom = document.createElement("option");
      custom.dataset.customSize = "1";
      sel_.insertBefore(custom, sel_.querySelector('option[value="custom"]'));
    }
    custom.value = value;
    custom.textContent = sizeText();
  }
  sel_.value = value;
}

function pushUndo() {
  undoStack.push({ w: gridW, h: gridH, cells: cells.slice() });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  updateUndoButton();
}

function undo() {
  const snap = undoStack.pop();
  if (!snap) {
    toast("Nothing to undo.");
    return;
  }
  setBoard(snap.w, snap.h, snap.cells);
  updateUndoButton();
  toast("Undone.");
}

function clearBoard() {
  if (cells.every((v) => !v)) {
    toast("The board is already empty.");
    return;
  }
  pushUndo();
  cells.fill(null);
  redraw();
  toast("Board cleared. Use Undo to bring it back.");
}

function setCell(r, c, col) {
  const i = idx(r, c);
  if (cells[i] === col) return false;
  cells[i] = col;
  return true;
}

function colorName(col) {
  if (!col) return "empty";
  const key = col.toUpperCase();
  if (key === BLACK) return lightBoard ? "Black" : "Black (shown gray)";
  const p = PALETTE.find((p) => p.hex === key);
  if (p) return p.name;
  const a = ARCADE_PALETTE.find((a) => a.hex === key);
  return a ? a.name : col;
}

// ---------- Painting ----------

function paintAt(hit) {
  // fill in any cells skipped between fast pointer moves (Bresenham line)
  const from = lastPainted || hit;
  let x0 = from.c, y0 = from.r;
  const x1 = hit.c, y1 = hit.r;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let changed = false;
  while (true) {
    if (setCell(y0, x0, strokeAction)) changed = true;
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  lastPainted = hit;
  if (changed) {
    strokeChanged = true;
    redraw();
  }
}

function finishStroke() {
  painting = false;
  lastPainted = null;
  if (!strokeChanged) {
    undoStack.pop(); // nothing changed, drop the snapshot
    updateUndoButton();
  } else {
    announce(
      strokeAction
        ? `Placed ${colorName(strokeAction)}.`
        : "Removed."
    );
  }
  strokeChanged = false;
}

// ---------- Canvas input & accessibility ----------

function setupCanvasA11y() {
  const el = cnv.elt;
  el.setAttribute("tabindex", "0");
  el.setAttribute("role", "application");
  el.setAttribute("aria-roledescription", "peg board");
  el.setAttribute("aria-describedby", "boardHelp");
}

function updateCanvasLabel() {
  const filled = cells.filter(Boolean).length;
  cnv.elt.setAttribute(
    "aria-label",
    `Peg board, ${gridW} columns by ${gridH} rows, ${filled} pegs placed.`
  );
}

function wireCanvasInput() {
  const el = cnv.elt;

  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    el.focus({ preventScroll: true });
    keyboardActive = false;
    const hit = cellAt(e);
    if (!hit) {
      redraw();
      return;
    }
    sel = hit;
    if (askColor) {
      // open on "click", not here: on touch screens the tap's click would
      // otherwise land on the dialog's backdrop and close it right away
      pendingAsk = hit;
    } else {
      // tap an empty hole: place the locked color; tap a peg: remove it.
      // Dragging keeps doing whatever the first hole did.
      strokeAction = cells[idx(hit.r, hit.c)] ? null : brushColor;
      pushUndo();
      painting = true;
      strokeChanged = false;
      lastPainted = null;
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      paintAt(hit);
    }
  });

  el.addEventListener("pointermove", (e) => {
    if (!painting) return;
    e.preventDefault();
    const hit = cellAt(e);
    if (hit) paintAt(hit);
  });

  const end = () => {
    if (painting) {
      finishStroke();
      updateCanvasLabel();
    }
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("lostpointercapture", end);

  el.addEventListener("click", () => {
    if (askColor && pendingAsk) {
      const hit = pendingAsk;
      pendingAsk = null;
      openPalette(hit);
    }
  });

  el.addEventListener("contextmenu", (e) => e.preventDefault());
  el.addEventListener("focus", () => redraw());
  el.addEventListener("blur", () => redraw());

  el.addEventListener("keydown", (e) => {
    let moved = false;
    const step = e.shiftKey ? 8 : 1;
    switch (e.key) {
      // Shift + arrow jumps 8 holes (handy on big boards)
      case "ArrowUp": sel.r = Math.max(0, sel.r - step); moved = true; break;
      case "ArrowDown": sel.r = Math.min(gridH - 1, sel.r + step); moved = true; break;
      case "ArrowLeft": sel.c = Math.max(0, sel.c - step); moved = true; break;
      case "ArrowRight": sel.c = Math.min(gridW - 1, sel.c + step); moved = true; break;
      case "Home":
        sel.c = 0;
        if (e.ctrlKey || e.metaKey) sel.r = 0;
        moved = true;
        break;
      case "End":
        sel.c = gridW - 1;
        if (e.ctrlKey || e.metaKey) sel.r = gridH - 1;
        moved = true;
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        keyboardActive = true;
        if (askColor) {
          openPalette({ ...sel });
        } else {
          pushUndo();
          setCell(sel.r, sel.c, cells[idx(sel.r, sel.c)] ? null : brushColor);
          updateCanvasLabel();
          redraw();
          announceCell();
        }
        return;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        keyboardActive = true;
        if (cells[idx(sel.r, sel.c)]) {
          pushUndo();
          setCell(sel.r, sel.c, null);
          updateCanvasLabel();
          redraw();
        }
        announceCell();
        return;
      default:
        return;
    }
    if (moved) {
      e.preventDefault();
      keyboardActive = true;
      announceCell();
      redraw();
    }
  });
}

function announceCell() {
  announce(
    `Row ${sel.r + 1}, column ${sel.c + 1}: ${colorName(cells[idx(sel.r, sel.c)])}.`
  );
}

// ---------- Palette dialog ----------

function buildPalette() {
  ui.swatches.innerHTML = "";
  PALETTE.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch-btn";
    b.dataset.hex = p.hex;
    b.setAttribute("aria-pressed", "false");
    b.title = `${p.name} ${p.hex}`;
    const dot = document.createElement("span");
    dot.className = "swatch";
    dot.style.backgroundColor = p.hex;
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "swatch-name";
    label.textContent = p.name;
    b.append(dot, label);
    b.addEventListener("click", () => choosePaletteColor(p.hex));
    ui.swatches.appendChild(b);
  });

  // arrow-key movement inside the swatch grid
  ui.swatches.addEventListener("keydown", (e) => {
    const btns = [...ui.swatches.querySelectorAll(".swatch-btn")];
    const i = btns.indexOf(document.activeElement);
    if (i < 0) return;
    const cols = getComputedStyle(ui.swatches).gridTemplateColumns.split(" ").length;
    let j = i;
    if (e.key === "ArrowRight") j = Math.min(btns.length - 1, i + 1);
    else if (e.key === "ArrowLeft") j = Math.max(0, i - 1);
    else if (e.key === "ArrowDown") j = Math.min(btns.length - 1, i + cols);
    else if (e.key === "ArrowUp") j = Math.max(0, i - cols);
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = btns.length - 1;
    else return;
    e.preventDefault();
    btns[j].focus();
  });
}

function openPalette(target) {
  paletteTarget = target;
  returnFocusTo = document.activeElement;
  let current;
  if (target === "brush") {
    ui.paletteTitle.textContent = "Choose peg color";
    ui.paletteSub.textContent = "Tapping an empty hole places this color.";
    ui.erasePeg.hidden = true; // tapping a peg removes it, so no eraser needed
    current = brushColor;
  } else {
    current = cells[idx(target.r, target.c)];
    ui.paletteTitle.textContent = "Choose a peg color";
    ui.paletteSub.textContent = `Row ${target.r + 1}, column ${target.c + 1} — currently ${colorName(current)}.`;
    ui.erasePeg.hidden = false;
    ui.erasePeg.textContent = "Remove peg";
  }
  let focusBtn = null;
  ui.swatches.querySelectorAll(".swatch-btn").forEach((b) => {
    const on = !!current && b.dataset.hex.toUpperCase() === current.toUpperCase();
    b.setAttribute("aria-pressed", on ? "true" : "false");
    if (on) focusBtn = b;
  });
  ui.erasePeg.setAttribute("aria-pressed", current ? "false" : "true");
  ui.paletteDialog.showModal();
  lastDialogOpen = performance.now();
  (focusBtn || ui.swatches.querySelector(".swatch-btn")).focus();
  redraw();
}

function choosePaletteColor(col) {
  const target = paletteTarget;
  if (target === "brush") {
    brushColor = col;
    updateBrushButton();
    toast(`Peg color: ${colorName(col)}.`);
  } else if (target) {
    if (cells[idx(target.r, target.c)] !== col) {
      pushUndo();
      setCell(target.r, target.c, col);
      updateCanvasLabel();
    }
    if (col) {
      brushColor = col;
      updateBrushButton();
    }
    sel = { r: target.r, c: target.c };
    announce(
      `Row ${target.r + 1}, column ${target.c + 1}: ${colorName(col)}.`
    );
  }
  ui.paletteDialog.close();
}

// ---------- Toolbar ----------

function cacheUI() {
  const $ = (id) => document.getElementById(id);
  ui = {
    gridSize: $("gridSize"),
    askBtn: $("askBtn"),
    brushBtn: $("brushBtn"),
    brushSwatch: $("brushSwatch"),
    brushName: $("brushName"),
    undoBtn: $("undoBtn"),
    clearBtn: $("clearBtn"),
    saveBtn: $("saveBtn"),
    openBtn: $("openBtn"),
    fileInput: $("fileInput"),
    fullBtn: $("fullBtn"),
    helpBtn: $("helpBtn"),
    outlineBtn: $("outlineBtn"),
    menuBtn: $("menuBtn"),
    moreMenu: $("moreMenu"),
    paletteDialog: $("paletteDialog"),
    paletteTitle: $("paletteTitle"),
    paletteSub: $("paletteSub"),
    swatches: $("swatches"),
    erasePeg: $("erasePeg"),
    cancelPalette: $("cancelPalette"),
    saveDialog: $("saveDialog"),
    saveForm: $("saveForm"),
    fileName: $("fileName"),
    cancelSave: $("cancelSave"),
    helpDialog: $("helpDialog"),
    closeHelp: $("closeHelp"),
    arcadeBtn: $("arcadeBtn"),
    arcadeMenuBtn: $("arcadeMenuBtn"),
    arcadeDialog: $("arcadeDialog"),
    arcadeText: $("arcadeText"),
    arcadeMap: $("arcadeMap"),
    arcadeSize: $("arcadeSize"),
    arcadeStatus: $("arcadeStatus"),
    arcadeCopy: $("arcadeCopy"),
    arcadeClose: $("arcadeClose"),
    pasteBtn: $("pasteBtn"),
    pasteMenuBtn: $("pasteMenuBtn"),
    pasteDialog: $("pasteDialog"),
    pasteForm: $("pasteForm"),
    pasteText: $("pasteText"),
    pasteConvert: $("pasteConvert"),
    pasteBlack: $("pasteBlack"),
    pasteMatch: $("pasteMatch"),
    sizeDialog: $("sizeDialog"),
    sizeForm: $("sizeForm"),
    sizeW: $("sizeW"),
    sizeH: $("sizeH"),
    sizeError: $("sizeError"),
    sizeCancel: $("sizeCancel"),
    lightBtn: $("lightBtn"),
    pasteInfo: $("pasteInfo"),
    pasteClipboard: $("pasteClipboard"),
    pasteCancel: $("pasteCancel"),
    toast: $("toast"),
    srLive: $("srLive"),
  };
}

function wireToolbar() {
  ui.gridSize.addEventListener("change", () => {
    const v = ui.gridSize.value;
    if (v === "custom") {
      openSizeDialog();
      return;
    }
    const m = v.match(/^(\d+)x(\d+)$/);
    if (!m) return;
    changeBoardSize(Number(m[1]), Number(m[2]));
  });

  ui.askBtn.addEventListener("click", () => {
    askColor = !askColor;
    ui.askBtn.setAttribute("aria-pressed", String(askColor));
    toast(
      askColor
        ? "Tapping a hole now opens the color palette."
        : `Tap to place ${colorName(brushColor)}; tap a peg to remove it.`
    );
  });

  document.getElementById("skipLink").addEventListener("click", (e) => {
    e.preventDefault();
    keyboardActive = true;
    cnv.elt.focus();
    announceCell();
  });

  wireMenu();

  ui.brushBtn.addEventListener("click", () => openPalette("brush"));
  ui.lightBtn.addEventListener("click", () => setLightBoard(!lightBoard, true));
  ui.outlineBtn.addEventListener("click", () => {
    showOutlines = !showOutlines;
    ui.outlineBtn.setAttribute("aria-pressed", String(showOutlines));
    redraw();
    toast(showOutlines ? "Hole outlines on." : "Hole outlines off.");
  });
  ui.arcadeBtn.addEventListener("click", openArcadeDialog);
  ui.arcadeMenuBtn.addEventListener("click", openArcadeDialog);
  ui.pasteBtn.addEventListener("click", openPasteDialog);
  ui.pasteMenuBtn.addEventListener("click", openPasteDialog);
  ui.undoBtn.addEventListener("click", undo);
  ui.clearBtn.addEventListener("click", clearBoard);
  ui.saveBtn.addEventListener("click", openSaveDialog);
  ui.openBtn.addEventListener("click", () => ui.fileInput.click());
  ui.fileInput.addEventListener("change", handleFileOpen);
  ui.helpBtn.addEventListener("click", () => {
    returnFocusTo = document.activeElement;
    ui.helpDialog.showModal();
    lastDialogOpen = performance.now();
  });

  // fullscreen (hidden where unsupported, e.g. iPhone Safari —
  // there, "Add to Home Screen" launches full screen instead)
  const root = document.documentElement;
  const canFull =
    (root.requestFullscreen && document.fullscreenEnabled) ||
    (root.webkitRequestFullscreen && document.webkitFullscreenEnabled);
  if (!canFull) {
    ui.fullBtn.hidden = true;
  } else {
    ui.fullBtn.addEventListener("click", () => {
      const isFull = document.fullscreenElement || document.webkitFullscreenElement;
      if (isFull) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        const req = root.requestFullscreen || root.webkitRequestFullscreen;
        const p = req.call(root);
        if (p && p.catch) p.catch(() => toast("Full screen isn't available here."));
      }
    });
    const sync = () => {
      const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
      ui.fullBtn.setAttribute("aria-pressed", String(isFull));
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
  }

  // global undo shortcut
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
    if (document.querySelector("dialog[open]")) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea") return;
    e.preventDefault();
    undo();
  });
}

// Disclosure menu for Clear / Save / Open / Full screen / Help
function wireMenu() {
  const btn = ui.menuBtn;
  const menu = ui.moreMenu;
  const items = () => [...menu.querySelectorAll("button:not([hidden])")];

  const place = () => {
    const r = btn.getBoundingClientRect();
    menu.style.top = `${Math.round(r.bottom + 6)}px`;
    menu.style.right = `${Math.max(6, Math.round(window.innerWidth - r.right))}px`;
  };
  window.addEventListener("resize", () => { if (!menu.hidden) place(); });

  const open = () => {
    place();
    menu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    items()[0].focus();
  };
  ui.closeMenu = (returnFocus = true) => {
    if (menu.hidden) return;
    menu.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (returnFocus) btn.focus();
  };

  btn.addEventListener("click", () => (menu.hidden ? open() : ui.closeMenu()));

  // runs before each item's own click handler, so dialogs that open next
  // return focus to the Menu button when they close
  menu.addEventListener("click", () => ui.closeMenu(true), true);

  menu.addEventListener("keydown", (e) => {
    const list = items();
    const i = list.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); ui.closeMenu(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); list[(i + 1) % list.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
    else if (e.key === "Home") { e.preventDefault(); list[0].focus(); }
    else if (e.key === "End") { e.preventDefault(); list[list.length - 1].focus(); }
    else if (e.key === "Tab") { ui.closeMenu(false); }
  });

  // tap/click anywhere else closes it
  document.addEventListener("pointerdown", (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) {
      ui.closeMenu(false);
    }
  });
}

function changeBoardSize(w, h) {
  if (w === gridW && h === gridH) {
    syncGridSelect();
    return;
  }
  const hadPegs = cells.some(Boolean);
  if (hadPegs) pushUndo();
  resetBoard(w, h);
  toast(
    `New ${sizeText(w, h)} board.` + (hadPegs ? " Use Undo to get the previous drawing back." : "")
  );
}

function openSizeDialog() {
  returnFocusTo = ui.gridSize;
  ui.sizeW.value = String(gridW);
  ui.sizeH.value = String(gridH);
  ui.sizeError.textContent = "";
  ui.sizeDialog.showModal();
  lastDialogOpen = performance.now();
  ui.sizeW.focus();
  ui.sizeW.select();
}

function setLightBoard(on, announceIt = false) {
  lightBoard = !!on;
  ui.lightBtn.setAttribute("aria-pressed", String(lightBoard));
  document.body.classList.toggle("light-board", lightBoard);
  redraw();
  if (announceIt) {
    toast(
      lightBoard
        ? "Light board on. Black pegs show as black."
        : "Dark board on. Black pegs show as gray."
    );
  }
}

function updateBrushButton() {
  if (brushColor) {
    ui.brushSwatch.style.backgroundColor = brushColor;
    ui.brushSwatch.classList.remove("eraser");
  } else {
    ui.brushSwatch.style.backgroundColor = "transparent";
    ui.brushSwatch.classList.add("eraser");
  }
  ui.brushName.textContent = brushColor ? colorName(brushColor) : "Eraser";
}

function updateUndoButton() {
  ui.undoBtn.disabled = undoStack.length === 0;
}

// ---------- Dialog plumbing ----------

function wireDialogs() {
  ui.erasePeg.addEventListener("click", () => choosePaletteColor(null));
  ui.cancelPalette.addEventListener("click", () => ui.paletteDialog.close());
  ui.cancelSave.addEventListener("click", () => ui.saveDialog.close());
  ui.closeHelp.addEventListener("click", () => ui.helpDialog.close());
  ui.arcadeClose.addEventListener("click", () => ui.arcadeDialog.close());
  ui.sizeCancel.addEventListener("click", () => ui.sizeDialog.close());
  ui.sizeForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const w = Number(ui.sizeW.value);
    const h = Number(ui.sizeH.value);
    const ok = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_SIDE;
    if (!ok(w) || !ok(h)) {
      ui.sizeError.textContent = `Enter whole numbers from 1 to ${MAX_SIDE} for width and height.`;
      (ok(w) ? ui.sizeH : ui.sizeW).focus();
      return;
    }
    ui.sizeDialog.close();
    changeBoardSize(w, h);
  });
  ui.arcadeCopy.addEventListener("click", copyArcadeText);
  ui.pasteCancel.addEventListener("click", () => ui.pasteDialog.close());
  ui.pasteText.addEventListener("input", updatePasteInfo);
  ui.pasteConvert.addEventListener("change", updatePasteInfo);
  ui.pasteBlack.addEventListener("change", updatePasteInfo);
  ui.pasteMatch.addEventListener("change", updatePasteInfo);
  ui.pasteClipboard.addEventListener("click", pasteFromClipboardButton);
  ui.pasteForm.addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      const img = parseArcadeImage(ui.pasteText.value);
      placeArcadeImage(img, ui.pasteConvert.checked, ui.pasteBlack.checked, ui.pasteMatch.checked);
      ui.pasteDialog.close();
    } catch (err) {
      showPasteInfo(err.message, true);
      ui.pasteText.focus();
    }
  });

  // Ctrl/Cmd+V anywhere outside a text field or dialog pastes onto the board
  document.addEventListener("paste", (e) => {
    if (document.querySelector("dialog[open]")) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    const cd = e.clipboardData;
    if (!cd) return;
    const text = cd.getData("application/makecode-image") || cd.getData("text/plain");
    if (!text || !text.trim()) return;
    e.preventDefault();
    try {
      placeArcadeImage(parseArcadeImage(text), false, true, true);
    } catch (err) {
      toast(`Couldn't paste: ${err.message}`, true);
    }
  });
  ui.saveForm.addEventListener("submit", (e) => {
    e.preventDefault();
    saveDrawing(ui.fileName.value);
    ui.saveDialog.close();
  });

  [ui.paletteDialog, ui.saveDialog, ui.helpDialog, ui.arcadeDialog, ui.pasteDialog, ui.sizeDialog].forEach((dlg) => {
    // tap on the dimmed backdrop closes the dialog
    dlg.addEventListener("click", (e) => {
      // ignore the click that belongs to the tap which opened the dialog
      if (e.target === dlg && performance.now() - lastDialogOpen > 400) dlg.close();
    });
    dlg.addEventListener("close", () => {
      if (dlg === ui.paletteDialog) paletteTarget = null;
      if (dlg === ui.sizeDialog) syncGridSelect(); // cancelled → show the real size again
      if (returnFocusTo && document.contains(returnFocusTo)) {
        returnFocusTo.focus({ preventScroll: true });
      }
      returnFocusTo = null;
      redraw();
    });
  });
}

// ---------- Copy for MakeCode Arcade ----------

function hexToRgb(h) {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

// Hand-picked Arcade color for each of the 16 peg colors, so the main
// colors stay recognizable (e.g. Green stays green, Blue stays blue).
const ARCADE_FOR_PEG = Object.freeze({
  "#FFFFFF": "1", // White      → white
  "#C0C0C0": "d", // Light Gray → tan (lightest neutral)
  "#808080": "b", // Gray       → light purple-gray
  "#8B4513": "e", // Brown      → brown
  "#FF0000": "2", // Red        → red
  "#FF8C00": "4", // Orange     → orange
  "#FFFF00": "5", // Yellow     → yellow
  "#00FF00": "7", // Lime       → green
  "#008000": "7", // Green      → green
  "#008080": "6", // Teal       → teal
  "#00FFFF": "9", // Cyan       → light blue
  "#87CEEB": "9", // Sky Blue   → light blue
  "#0000FF": "8", // Blue       → blue
  "#800080": "c", // Purple     → dark purple
  "#FF00FF": "a", // Magenta    → purple
  "#FF69B4": "3", // Pink       → pink
});

// sRGB → OKLab, for any other color (e.g. from a loaded file)
function hexToOklab(h) {
  const lin = (v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = hexToRgb(h).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const arcadeCache = new Map();
function nearestArcade(hex) {
  const key = hex.toUpperCase();
  if (arcadeCache.has(key)) return arcadeCache.get(key);
  let best = null;
  if (ARCADE_FOR_PEG[key]) {
    best = ARCADE_PALETTE.find((a) => a.ch === ARCADE_FOR_PEG[key]);
  } else {
    const [L1, a1, b1] = hexToOklab(key);
    let bestD = Infinity;
    for (const a of ARCADE_PALETTE) {
      const [L2, a2, b2] = hexToOklab(a.hex);
      const d = (L1 - L2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2;
      if (d < bestD) { bestD = d; best = a; }
    }
  }
  arcadeCache.set(key, best);
  return best;
}

function arcadeImageText() {
  const W = gridW;
  const rows = [];
  for (let r = 0; r < gridH; r++) {
    const row = [];
    for (let c = 0; c < W; c++) {
      const col = cells[r * W + c];
      row.push(col ? nearestArcade(col).ch : ".");
    }
    rows.push(row.join(" "));
  }
  return "img`\n" + rows.join("\n") + "\n`";
}

function openArcadeDialog() {
  returnFocusTo = document.activeElement;
  ui.arcadeText.value = arcadeImageText();
  ui.arcadeSize.textContent = sizeText();
  ui.arcadeStatus.textContent = "";

  // list each peg color on the board and the Arcade color it becomes
  ui.arcadeMap.innerHTML = "";
  const used = [...new Set(cells.filter(Boolean).map((c) => c.toUpperCase()))];
  if (!used.length) {
    const li = document.createElement("li");
    li.textContent = "No pegs yet. The copied image will be fully transparent.";
    ui.arcadeMap.appendChild(li);
  }
  for (const col of used) {
    const a = nearestArcade(col);
    const exact = a.hex === col;
    const li = document.createElement("li");
    const from = document.createElement("span");
    from.className = "mini";
    from.style.backgroundColor = col;
    from.setAttribute("aria-hidden", "true");
    const to = document.createElement("span");
    to.className = "mini";
    to.style.backgroundColor = a.hex;
    to.setAttribute("aria-hidden", "true");
    const code = document.createElement("code");
    code.textContent = a.ch;
    const left = document.createElement("span");
    left.className = "map-part";
    left.append(from, document.createTextNode(`${colorName(col)} →`));
    const right = document.createElement("span");
    right.className = "map-part";
    right.append(
      to,
      document.createTextNode(" Arcade "),
      code,
      document.createTextNode(` ${a.hex}${exact ? " (exact)" : ""}`)
    );
    li.append(left, right);
    ui.arcadeMap.appendChild(li);
  }

  ui.arcadeDialog.showModal();
  lastDialogOpen = performance.now();
  ui.arcadeCopy.focus();
}

async function copyArcadeText() {
  const text = ui.arcadeText.value;
  let ok = false;

  // 1) copy event: put plain text plus MakeCode's own image format on the clipboard
  const onCopy = (e) => {
    e.clipboardData.setData("text/plain", text);
    try { e.clipboardData.setData("application/makecode-image", text); } catch (_) { /* ignore */ }
    e.preventDefault();
    ok = true;
  };
  ui.arcadeText.focus();
  ui.arcadeText.select();
  document.addEventListener("copy", onCopy);
  try { document.execCommand("copy"); } catch (_) { /* ignore */ }
  document.removeEventListener("copy", onCopy);

  // 2) fall back to the async clipboard API
  if (!ok && navigator.clipboard && navigator.clipboard.writeText) {
    try { await navigator.clipboard.writeText(text); ok = true; } catch (_) { /* ignore */ }
  }

  ui.arcadeText.setSelectionRange(0, 0);
  ui.arcadeText.scrollTop = 0;
  ui.arcadeText.scrollLeft = 0;
  ui.arcadeCopy.focus();
  ui.arcadeStatus.textContent = ok
    ? "Copied. Now paste it into the MakeCode Arcade image editor."
    : "Couldn't copy automatically. The text is selected in the box above; copy it with Ctrl+C or ⌘+C.";
  if (!ok) {
    ui.arcadeText.focus();
    ui.arcadeText.select();
  }
}

// ---------- Paste from MakeCode Arcade ----------

// Peg color for each Arcade color when "Change colors to the 16 peg colors"
// is checked. Chosen so Copy → Paste gives back the same Arcade colors.
const PEG_FOR_ARCADE = Object.freeze({
  "1": "#FFFFFF", // white       → White
  "2": "#FF0000", // red         → Red
  "3": "#FF69B4", // pink        → Pink
  "4": "#FF8C00", // orange      → Orange
  "5": "#FFFF00", // yellow      → Yellow
  "6": "#008080", // teal        → Teal
  "7": "#00FF00", // green       → Lime
  "8": "#0000FF", // blue        → Blue
  "9": "#87CEEB", // light blue  → Sky Blue
  "a": "#FF00FF", // purple      → Magenta
  "b": "#808080", // mauve       → Gray
  "c": "#800080", // dark purple → Purple
  "d": "#C0C0C0", // tan         → Light Gray
  "e": "#8B4513", // brown       → Brown
});

// Accepts img`...` text (with or without the img` wrapper), one row per line.
// Pixels are ".", "0" (transparent) or 1-9 / a-f; spaces are ignored.
function parseArcadeImage(text) {
  let t = String(text || "").trim();
  if (!t) throw new Error("there's no image text to paste.");
  const m = t.match(/img\s*`([\s\S]*?)`/);
  if (m) t = m[1];
  else t = t.replace(/^`|`$/g, "");
  const rows = t
    .split(/\r?\n/)
    .map((r) => r.replace(/\s+/g, ""))
    .filter((r) => r.length);
  if (!rows.length) throw new Error("the image is empty.");
  const bad = rows.find((r) => !/^[.0-9a-f]+$/i.test(r));
  if (bad) {
    throw new Error("that isn't MakeCode image text (only . 0-9 a-f are allowed).");
  }
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  if (w > MAX_SIDE || h > MAX_SIDE) {
    throw new Error(
      `the image is ${w} × ${h}; the board holds up to ${MAX_SIDE} × ${MAX_SIDE}.`
    );
  }
  return { w, h, rows: rows.map((r) => r.toLowerCase().padEnd(w, ".")) };
}

function arcadeCharToHex(ch, toPeg, keepBlack) {
  if (ch === "." || ch === "0") return null; // transparent → empty hole
  if (ch === "f") return keepBlack ? BLACK : null; // black peg, or empty hole
  if (toPeg) return PEG_FOR_ARCADE[ch] || null;
  const a = ARCADE_PALETTE.find((a) => a.ch === ch);
  return a ? a.hex : null;
}

// Board size a pasted image will use: the image's own size when matchSize
// is on or when it doesn't fit; otherwise the current board (image centered).
function pasteBoardSize(img, matchSize) {
  if (matchSize || img.w > gridW || img.h > gridH) return [img.w, img.h];
  return [gridW, gridH];
}

// Replaces the board with the image.
function placeArcadeImage(img, toPeg, keepBlack = true, matchSize = true) {
  const [W, H] = pasteBoardSize(img, matchSize);
  const out = new Array(W * H).fill(null);
  const ox = Math.floor((W - img.w) / 2);
  const oy = Math.floor((H - img.h) / 2);
  let pegs = 0;
  img.rows.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      const col = arcadeCharToHex(ch, toPeg, keepBlack);
      if (col) {
        out[(oy + r) * W + (ox + c)] = col;
        pegs++;
      }
    });
  });
  pushUndo();
  setBoard(W, H, out);
  toast(
    `Pasted a ${img.w} × ${img.h} image on a ${sizeText(W, H)} board (${pegs} pegs). ` +
      "Undo brings the old board back."
  );
}

function showPasteInfo(msg, isError = false) {
  ui.pasteInfo.textContent = msg;
  ui.pasteInfo.classList.toggle("error", isError);
}

function updatePasteInfo() {
  const text = ui.pasteText.value;
  if (!text.trim()) {
    showPasteInfo("");
    return;
  }
  try {
    const img = parseArcadeImage(text);
    const keepBlack = ui.pasteBlack.checked;
    const colors = new Set(img.rows.join("").replace(keepBlack ? /[.0]/g : /[.0f]/g, ""));
    const [W, H] = pasteBoardSize(img, ui.pasteMatch.checked);
    showPasteInfo(
      `Found a ${img.w} × ${img.h} image with ${colors.size} color${colors.size === 1 ? "" : "s"}. ` +
        `It will go on a ${sizeText(W, H)} board and replace the current drawing.`
    );
  } catch (err) {
    showPasteInfo(`Can't use this yet: ${err.message}`, true);
  }
}

function openPasteDialog() {
  returnFocusTo = document.activeElement;
  ui.pasteText.value = "";
  showPasteInfo("");
  ui.pasteClipboard.hidden = !(navigator.clipboard && navigator.clipboard.readText);
  ui.pasteDialog.showModal();
  lastDialogOpen = performance.now();
  ui.pasteText.focus();
}

async function pasteFromClipboardButton() {
  try {
    const text = await navigator.clipboard.readText();
    ui.pasteText.value = text;
    updatePasteInfo();
    ui.pasteText.focus();
  } catch (_) {
    showPasteInfo(
      "The browser didn't allow reading the clipboard. Paste into the box instead (Ctrl+V, ⌘+V, or long-press → Paste).",
      true
    );
    ui.pasteText.focus();
  }
}

// ---------- Save / Open JSON ----------

function defaultFileName() {
  const d = new Date();
  const p = (v) => String(v).padStart(2, "0");
  return `peg-board-${gridW}x${gridH}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function openSaveDialog() {
  returnFocusTo = document.activeElement;
  ui.fileName.value = defaultFileName();
  ui.saveDialog.showModal();
  lastDialogOpen = performance.now();
  ui.fileName.focus();
  ui.fileName.select();
}

function drawingToJSONText() {
  const W = gridW;
  const rows = [];
  for (let r = 0; r < gridH; r++) rows.push(cells.slice(r * W, r * W + W));
  // one grid row per line keeps the file readable
  return [
    "{",
    `  "app": ${JSON.stringify(APP_ID)},`,
    `  "version": ${FILE_VERSION},`,
    `  "width": ${gridW},`,
    `  "height": ${gridH},`,
    `  "background": ${JSON.stringify(lightBoard ? "light" : "dark")},`,
    `  "savedAt": ${JSON.stringify(new Date().toISOString())},`,
    `  "palette": [`,
    PALETTE.map((p) => "    " + JSON.stringify(p)).join(",\n"),
    "  ],",
    `  "cells": [`,
    rows.map((r) => "    " + JSON.stringify(r)).join(",\n"),
    "  ]",
    "}",
    "",
  ].join("\n");
}

function saveDrawing(rawName) {
  let name = String(rawName || "")
    .replace(/\.json$/i, "")
    .replace(/[^\w\- ]+/g, "")
    .trim()
    .replace(/\s+/g, "-");
  if (!name) name = defaultFileName();
  const filename = `${name}.json`;
  const blob = new Blob([drawingToJSONText()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast(`Saved ${filename}.`);
}

async function handleFileOpen() {
  const file = ui.fileInput.files && ui.fileInput.files[0];
  ui.fileInput.value = ""; // allow opening the same file again
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const parsed = parseDrawing(data);
    pushUndo();
    setBoard(parsed.w, parsed.h, parsed.cells);
    if (parsed.background) setLightBoard(parsed.background === "light");
    toast(`Opened ${file.name} (${sizeText()}).`);
  } catch (err) {
    toast(`Couldn't open ${file.name}: ${err.message}`, true);
  }
}

// Accepts this app's format: { width, height, cells: [[...row], ...] }
// Older files with { gridSize } (square boards) still open.
// Also accepts a flat cells array and palette index numbers.
function parseDrawing(data) {
  if (!data || typeof data !== "object") throw new Error("not a drawing file.");
  const w = Number(data.width ?? data.gridSize ?? data.size);
  const h = Number(data.height ?? data.gridSize ?? data.size);
  const ok = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_SIDE;
  if (!ok(w) || !ok(h)) {
    throw new Error(`the board size must be 1 to ${MAX_SIDE} holes on each side.`);
  }
  const raw = data.cells;
  if (!Array.isArray(raw)) throw new Error("missing cells.");

  let flat;
  if (raw.length === h && raw.every(Array.isArray)) {
    if (!raw.every((row) => row.length === w)) {
      throw new Error(`each row must have ${w} cells.`);
    }
    flat = raw.flat();
  } else if (raw.length === w * h) {
    flat = raw;
  } else {
    throw new Error(`expected ${h} rows of ${w} cells.`);
  }

  const out = flat.map((v, i) => {
    if (v === null || v === undefined || v === "" || v === -1) return null;
    if (typeof v === "string" && /^#?[0-9a-f]{6}$/i.test(v)) {
      return ("#" + v.replace("#", "")).toUpperCase();
    }
    if (Number.isInteger(v) && v >= 0 && v < PALETTE.length) return PALETTE[v].hex;
    throw new Error(
      `unrecognized color at row ${Math.floor(i / w) + 1}, column ${(i % w) + 1}.`
    );
  });
  const background =
    data.background === "light" || data.background === "dark" ? data.background : null;
  return { w, h, cells: out, background };
}

// ---------- Messages ----------

function toast(msg, isError = false) {
  ui.toast.textContent = msg;
  ui.toast.classList.toggle("error", isError);
  ui.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove("show"), isError ? 7000 : 3500);
}

function announce(msg) {
  // screen-reader-only live region; clear first so repeats are re-read
  ui.srLive.textContent = "";
  setTimeout(() => (ui.srLive.textContent = msg), 30);
}
