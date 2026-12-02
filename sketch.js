/*
  Peg Light Board — a glowing peg drawing board built with p5.js 2.x

  - 16×16 or 32×32 grid of holes on a black board
  - Tap an empty hole to place a peg in the current color; tap a peg to remove it
  - Drag to place (or remove) many pegs; the color button picks from 16 colors
  - Menu option "Ask color each tap" opens the palette for each hole instead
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

const APP_ID = "ltbrt-peg-board";
const FILE_VERSION = 1;
const SIZES = [16, 32];
const MAX_UNDO = 100;

// ---------- State ----------

let gridSize = 16;
let cells = []; // flat array: null (empty hole) or "#RRGGBB"
let sel = { r: 0, c: 0 }; // selected / keyboard-focused cell
let keyboardActive = false; // show the selection ring only for keyboard use
let brushColor = PALETTE[4].hex; // red
let askColor = false; // Menu option: tap opens the palette for that hole
let pendingAsk = null; // hole tapped while Ask color each tap is on
let strokeAction = null; // during a tap/drag: a color to place, or null to remove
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
  resetBoard(16);
  updateBrushButton();
  updateUndoButton();

  new ResizeObserver(fitCanvas).observe(stage);
  fitCanvas();
}

function draw() {
  background(0);
  const { cw, ch, cell, ox, oy } = boardLayout;
  if (cell <= 0) return;
  const n = gridSize;

  // board plate
  const pad = cell * 0.3;
  noStroke();
  fill(10);
  rect(ox - pad, oy - pad, cw * n + pad * 2, ch * n + pad * 2, cell * 0.5);

  const d = cell * 0.78;
  const ctx = drawingContext;

  // empty holes
  // outline gray 120 on the #0A0A0A board is ~4.5:1 (WCAG 1.4.11 needs 3:1)
  stroke(showOutlines ? 120 : 52);
  strokeWeight(Math.max(showOutlines ? 1.5 : 1, cell * (showOutlines ? 0.06 : 0.05)));
  fill(20);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!cells[r * n + c]) circle(ox + (c + 0.5) * cw, oy + (r + 0.5) * ch, d);
    }
  }

  // lit pegs with glow (exact palette color for the peg itself)
  noStroke();
  ctx.shadowBlur = Math.min(40, cell * 0.6) * pixelDensity();
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const col = cells[r * n + c];
      if (!col) continue;
      ctx.shadowColor = col;
      fill(col);
      circle(ox + (c + 0.5) * cw, oy + (r + 0.5) * ch, d);
    }
  }
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";

  // small specular highlight so pegs read as plastic
  fill(255, 255, 255, 70);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!cells[r * n + c]) continue;
      circle(ox + (c + 0.5) * cw - d * 0.18, oy + (r + 0.5) * ch - d * 0.18, d * 0.26);
    }
  }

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
  // Exactly gridSize × gridSize evenly spaced holes, as large as possible
  // while the whole grid fits on screen (portrait or landscape), centered.
  const pad = Math.max(8, Math.min(w, h) * 0.02);
  const cell = Math.max(1, Math.min(w - pad * 2, h - pad * 2)) / gridSize;
  boardLayout = {
    cw: cell,
    ch: cell,
    cell,
    ox: (w - cell * gridSize) / 2,
    oy: (h - cell * gridSize) / 2,
  };
}

function cellAt(e) {
  const rect = cnv.elt.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const { cw, ch, ox, oy } = boardLayout;
  const c = Math.floor((x - ox) / cw);
  const r = Math.floor((y - oy) / ch);
  if (r < 0 || c < 0 || r >= gridSize || c >= gridSize) return null;
  return { r, c };
}

// ---------- Board state ----------

function idx(r, c) {
  return r * gridSize + c;
}

function resetBoard(n) {
  gridSize = n;
  cells = new Array(n * n).fill(null);
  sel = { r: Math.min(sel.r, n - 1), c: Math.min(sel.c, n - 1) };
  ui.gridSize.value = String(n);
  computeLayout();
  updateCanvasLabel();
  redraw();
}

function pushUndo() {
  undoStack.push({ size: gridSize, cells: cells.slice() });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  updateUndoButton();
}

function undo() {
  const snap = undoStack.pop();
  if (!snap) {
    toast("Nothing to undo.");
    return;
  }
  gridSize = snap.size;
  cells = snap.cells;
  sel = { r: Math.min(sel.r, gridSize - 1), c: Math.min(sel.c, gridSize - 1) };
  ui.gridSize.value = String(gridSize);
  computeLayout();
  updateCanvasLabel();
  updateUndoButton();
  redraw();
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
  const p = PALETTE.find((p) => p.hex.toUpperCase() === col.toUpperCase());
  return p ? p.name : col;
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
    `Peg board, ${gridSize} by ${gridSize}, ${filled} pegs placed.`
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
    const n = gridSize;
    let moved = false;
    switch (e.key) {
      case "ArrowUp": sel.r = Math.max(0, sel.r - 1); moved = true; break;
      case "ArrowDown": sel.r = Math.min(n - 1, sel.r + 1); moved = true; break;
      case "ArrowLeft": sel.c = Math.max(0, sel.c - 1); moved = true; break;
      case "ArrowRight": sel.c = Math.min(n - 1, sel.c + 1); moved = true; break;
      case "Home":
        sel.c = 0;
        if (e.ctrlKey || e.metaKey) sel.r = 0;
        moved = true;
        break;
      case "End":
        sel.c = n - 1;
        if (e.ctrlKey || e.metaKey) sel.r = n - 1;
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
    toast: $("toast"),
    srLive: $("srLive"),
  };
}

function wireToolbar() {
  ui.gridSize.addEventListener("change", () => {
    const n = Number(ui.gridSize.value);
    if (!SIZES.includes(n) || n === gridSize) return;
    const hadPegs = cells.some(Boolean);
    if (hadPegs) pushUndo();
    resetBoard(n);
    toast(
      `New ${n} × ${n} board.` + (hadPegs ? " Use Undo to get the previous drawing back." : "")
    );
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
  ui.outlineBtn.addEventListener("click", () => {
    showOutlines = !showOutlines;
    ui.outlineBtn.setAttribute("aria-pressed", String(showOutlines));
    redraw();
    toast(showOutlines ? "Hole outlines on." : "Hole outlines off.");
  });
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
  ui.saveForm.addEventListener("submit", (e) => {
    e.preventDefault();
    saveDrawing(ui.fileName.value);
    ui.saveDialog.close();
  });

  [ui.paletteDialog, ui.saveDialog, ui.helpDialog].forEach((dlg) => {
    // tap on the dimmed backdrop closes the dialog
    dlg.addEventListener("click", (e) => {
      // ignore the click that belongs to the tap which opened the dialog
      if (e.target === dlg && performance.now() - lastDialogOpen > 400) dlg.close();
    });
    dlg.addEventListener("close", () => {
      if (dlg === ui.paletteDialog) paletteTarget = null;
      if (returnFocusTo && document.contains(returnFocusTo)) {
        returnFocusTo.focus({ preventScroll: true });
      }
      returnFocusTo = null;
      redraw();
    });
  });
}

// ---------- Save / Open JSON ----------

function defaultFileName() {
  const d = new Date();
  const p = (v) => String(v).padStart(2, "0");
  return `peg-board-${gridSize}x${gridSize}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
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
  const n = gridSize;
  const rows = [];
  for (let r = 0; r < n; r++) rows.push(cells.slice(r * n, r * n + n));
  // one grid row per line keeps the file readable
  return [
    "{",
    `  "app": ${JSON.stringify(APP_ID)},`,
    `  "version": ${FILE_VERSION},`,
    `  "gridSize": ${n},`,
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
    gridSize = parsed.size;
    cells = parsed.cells;
    sel = { r: Math.min(sel.r, gridSize - 1), c: Math.min(sel.c, gridSize - 1) };
    ui.gridSize.value = String(gridSize);
    computeLayout();
    updateCanvasLabel();
    redraw();
    toast(`Opened ${file.name} (${gridSize} × ${gridSize}).`);
  } catch (err) {
    toast(`Couldn't open ${file.name}: ${err.message}`, true);
  }
}

// Accepts this app's format: { gridSize, cells: [[...row], ...] }
// Also accepts a flat cells array and palette index numbers.
function parseDrawing(data) {
  if (!data || typeof data !== "object") throw new Error("not a drawing file.");
  const size = Number(data.gridSize ?? data.size);
  if (!SIZES.includes(size)) throw new Error("grid size must be 16 or 32.");
  const raw = data.cells;
  if (!Array.isArray(raw)) throw new Error("missing cells.");

  let flat;
  if (raw.length === size && raw.every(Array.isArray)) {
    if (!raw.every((row) => row.length === size)) {
      throw new Error(`each row must have ${size} cells.`);
    }
    flat = raw.flat();
  } else if (raw.length === size * size) {
    flat = raw;
  } else {
    throw new Error(`expected ${size} rows of ${size} cells.`);
  }

  const out = flat.map((v, i) => {
    if (v === null || v === undefined || v === "" || v === -1) return null;
    if (typeof v === "string" && /^#?[0-9a-f]{6}$/i.test(v)) {
      return ("#" + v.replace("#", "")).toUpperCase();
    }
    if (Number.isInteger(v) && v >= 0 && v < PALETTE.length) return PALETTE[v].hex;
    throw new Error(
      `unrecognized color at row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}.`
    );
  });
  return { size, cells: out };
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
