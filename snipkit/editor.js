'use strict';

// ── State ────────────────────────────────────────────────────────────────────

let screenshotImage = null;
let shapes          = [];
let historyStack    = [];
let redoStack       = [];
let currentTool     = 'select';
let currentColor    = '#FF3B30';
let currentStroke   = 2;
let currentFontSize = 18;
let isDrawing       = false;
let currentShape    = null;
let textState       = null; // { canvasX, canvasY }
let cropState       = null; // { x1, y1, x2, y2 } in canvas-pixel coords
let dragState       = null; // { shapeIndex, lastX, lastY, startX, startY, moved }
let selectedIndex   = -1;  // index into shapes[] for the currently selected shape

// ── DOM refs ─────────────────────────────────────────────────────────────────

const canvas      = document.getElementById('mainCanvas');
const ctx         = canvas.getContext('2d');
const container   = document.getElementById('canvas-container');
const textInput   = document.getElementById('textInput');
const colorPicker = document.getElementById('colorPicker');
const strokeRange = document.getElementById('strokeWidth');
const strokeLabel = document.getElementById('strokeValue');
const fontRange   = document.getElementById('fontSize');
const fontLabel   = document.getElementById('fontValue');
const undoBtn     = document.getElementById('undoBtn');
const redoBtn     = document.getElementById('redoBtn');

// ── Init ──────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  canvas.className = 'tool-' + currentTool; // set correct cursor before screenshot loads
  loadScreenshot();
  wireToolbar();
  wireCanvas();
  wireKeyboard();
  window.addEventListener('resize', scaleCanvasToFit);
});

function loadScreenshot() {
  if (typeof chrome === 'undefined' || !chrome.storage) {
    canvas.width  = 1280;
    canvas.height = 720;
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#999';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('No screenshot — open via extension', canvas.width / 2, canvas.height / 2);
    scaleCanvasToFit();
    return;
  }

  chrome.storage.local.get(['pendingScreenshot'], (data) => {
    chrome.storage.local.remove('pendingScreenshot');
    if (!data.pendingScreenshot) {
      canvas.width  = 1280;
      canvas.height = 720;
      ctx.fillStyle = '#1e1e2e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      scaleCanvasToFit();
      return;
    }
    const img = new Image();
    img.onload = () => {
      canvas.width  = img.naturalWidth;
      canvas.height = img.naturalHeight;
      screenshotImage = img;
      render();
      scaleCanvasToFit();
    };
    img.src = data.pendingScreenshot;
  });
}

// Scale canvas CSS size to fit the visible viewport area (never upscale).
// getCanvasCoords() already accounts for CSS scaling via getBoundingClientRect.
function scaleCanvasToFit() {
  const availW = window.innerWidth  - 40;  // 20px padding on each side
  const availH = window.innerHeight - 48 - 40; // toolbar + padding
  const scale  = Math.min(1, availW / canvas.width, availH / canvas.height);
  canvas.style.width  = Math.round(canvas.width  * scale) + 'px';
  canvas.style.height = Math.round(canvas.height * scale) + 'px';
}

// ── Toolbar wiring ────────────────────────────────────────────────────────────

function wireToolbar() {
  document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
  });

  colorPicker.addEventListener('input', (e) => { currentColor = e.target.value; });

  strokeRange.addEventListener('input', (e) => {
    currentStroke = parseInt(e.target.value, 10);
    strokeLabel.textContent = currentStroke;
  });

  fontRange.addEventListener('input', (e) => {
    currentFontSize = parseInt(e.target.value, 10);
    fontLabel.textContent = currentFontSize;
    if (textInput.style.display !== 'none') {
      textInput.style.fontSize = currentFontSize + 'px';
    }
  });

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  document.getElementById('downloadBtn').addEventListener('click', downloadPNG);
  document.getElementById('clipboardBtn').addEventListener('click', copyToClipboard);
}

function setActiveTool(tool) {
  if (textState) finalizeText();
  if (cropState && tool !== 'crop') { cropState = null; render(); }
  dragState     = null;
  selectedIndex = -1;

  currentTool = tool;
  document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
  const btn = document.querySelector(`.tool-btn[data-tool="${tool}"]`);
  if (btn) btn.classList.add('active');
  // Clear any inline cursor override set by the select-tool hover logic.
  canvas.style.cursor = '';
  canvas.className = `tool-${tool}`;
}

// ── Canvas wiring ─────────────────────────────────────────────────────────────

function wireCanvas() {
  canvas.addEventListener('mousedown',  onMouseDown);
  canvas.addEventListener('mousemove',  onMouseMove);
  canvas.addEventListener('mouseup',    onMouseUp);
  canvas.addEventListener('dblclick',   onDblClick);
  canvas.addEventListener('mouseleave', (e) => {
    if (isDrawing) onMouseUp(e);
    if (dragState) { dragState = null; }
  });
}

// Convert viewport mouse coords to canvas-pixel coords, accounting for CSS scaling.
function getCanvasCoords(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (canvas.width  / rect.width),
    y: (e.clientY - rect.top)  * (canvas.height / rect.height),
  };
}

function onMouseDown(e) {
  if (e.button !== 0) return;
  const { x, y } = getCanvasCoords(e);

  if (currentTool === 'text') {
    if (textState) finalizeText();
    showTextInput(e.clientX, e.clientY, x, y);
    return;
  }

  if (currentTool === 'select') {
    const idx = hitTest(x, y);
    selectedIndex = idx;
    if (idx >= 0) {
      dragState = { shapeIndex: idx, lastX: x, lastY: y, startX: x, startY: y, moved: false };
    }
    render();
    return;
  }

  if (currentTool === 'crop') {
    cropState = { x1: x, y1: y, x2: x, y2: y };
    return;
  }

  pushHistory();
  isDrawing = true;
  currentShape = {
    type:        toolToType(currentTool),
    x1: x, y1: y,
    x2: x, y2: y,
    color:       currentColor,
    strokeWidth: currentStroke,
    arrowType:   currentTool === 'arrow-single' ? 'single'
               : currentTool === 'arrow-double' ? 'double' : null,
    text:        null,
    fontSize:    currentFontSize,
  };
}

function onMouseMove(e) {
  const { x, y } = getCanvasCoords(e);

  if (currentTool === 'select') {
    if (dragState) {
      const dx = x - dragState.lastX;
      const dy = y - dragState.lastY;
      // Only push history on the first actual movement (avoids orphan undo entries for clicks).
      if (!dragState.moved && Math.hypot(x - dragState.startX, y - dragState.startY) > 3) {
        pushHistory();
        dragState.moved = true;
      }
      if (dragState.moved) {
        const s = shapes[dragState.shapeIndex];
        s.x1 += dx; s.y1 += dy;
        if (s.x2 != null) { s.x2 += dx; s.y2 += dy; }
        render();
      }
      dragState.lastX = x;
      dragState.lastY = y;
      canvas.style.cursor = 'grabbing';
    } else {
      // Hover: show move cursor over any shape.
      canvas.style.cursor = hitTest(x, y) >= 0 ? 'move' : 'default';
    }
    return;
  }

  if (currentTool === 'crop' && cropState) {
    cropState.x2 = x;
    cropState.y2 = y;
    render();
    return;
  }

  if (!isDrawing || !currentShape) return;
  currentShape.x2 = x;
  currentShape.y2 = y;
  render();
}

function onMouseUp(e) {
  const { x, y } = getCanvasCoords(e);

  if (currentTool === 'select') {
    dragState = null;
    // Reset to hover cursor at current position.
    canvas.style.cursor = hitTest(x, y) >= 0 ? 'move' : 'default';
    return;
  }

  if (currentTool === 'crop') {
    if (!cropState) return;
    cropState.x2 = x;
    cropState.y2 = y;
    if (Math.abs(cropState.x2 - cropState.x1) < 5 || Math.abs(cropState.y2 - cropState.y1) < 5) {
      cropState = null;
    }
    render();
    return;
  }

  if (!isDrawing || !currentShape) return;
  isDrawing = false;
  currentShape.x2 = x;
  currentShape.y2 = y;

  const dist = Math.hypot(currentShape.x2 - currentShape.x1, currentShape.y2 - currentShape.y1);
  if (dist > 2) {
    shapes.push(currentShape);
  } else {
    historyStack.pop();
    updateHistoryButtons();
  }
  currentShape = null;
  render();
}

function onDblClick(e) {
  if (currentTool === 'crop' && cropState) applyCrop();
}

function toolToType(tool) {
  if (tool === 'arrow-single' || tool === 'arrow-double') return 'arrow';
  return tool;
}

// ── Text tool ─────────────────────────────────────────────────────────────────

// Dismiss textarea if the user mousedowns outside it (capture phase fires before canvas handlers).
function onTextOutsideClick(e) {
  if (!textState) { removeTextOutsideListener(); return; }
  if (e.target === textInput) return;
  finalizeText();
}

function removeTextOutsideListener() {
  document.removeEventListener('mousedown', onTextOutsideClick, true);
}

function showTextInput(clientX, clientY, canvasX, canvasY) {
  // Remove any stale listener before attaching a fresh one.
  removeTextOutsideListener();

  // Position fixed in viewport — immune to container scroll and padding offsets.
  textInput.style.position = 'fixed';
  textInput.style.left     = clientX + 'px';
  textInput.style.top      = clientY + 'px';
  textInput.style.fontSize = currentFontSize + 'px';
  textInput.style.color    = currentColor;
  textInput.style.display  = 'block';
  textInput.value          = '';
  textInput.style.width    = 'auto';
  textInput.style.height   = 'auto';
  textInput.focus();
  textState = { canvasX, canvasY };

  document.addEventListener('mousedown', onTextOutsideClick, true);
}

function finalizeText() {
  removeTextOutsideListener();
  if (!textState) return;
  const val = textInput.value.trim();
  if (val) {
    pushHistory();
    shapes.push({
      type:        'text',
      x1:          textState.canvasX,
      y1:          textState.canvasY,
      x2:          null,
      y2:          null,
      color:       currentColor,
      strokeWidth: currentStroke,
      arrowType:   null,
      text:        val,
      fontSize:    currentFontSize,
    });
    render();
  }
  textInput.value         = '';
  textInput.style.display = 'none';
  textState = null;
}

textInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finalizeText(); return; }
  if (e.key === 'Escape') {
    removeTextOutsideListener();
    textInput.value         = '';
    textInput.style.display = 'none';
    textState = null;
    return;
  }
  // Auto-grow textarea height as text wraps.
  setTimeout(() => {
    textInput.style.height = 'auto';
    textInput.style.height = textInput.scrollHeight + 'px';
  }, 0);
});

// ── Crop tool ─────────────────────────────────────────────────────────────────

function applyCrop() {
  if (!cropState) return;
  const minX = Math.round(Math.min(cropState.x1, cropState.x2));
  const minY = Math.round(Math.min(cropState.y1, cropState.y2));
  const w    = Math.round(Math.abs(cropState.x2 - cropState.x1));
  const h    = Math.round(Math.abs(cropState.y2 - cropState.y1));
  if (w < 10 || h < 10) { cropState = null; render(); return; }

  // Extract the cropped region of the screenshot (without annotations).
  const tmp = document.createElement('canvas');
  tmp.width  = w;
  tmp.height = h;
  const tmpCtx = tmp.getContext('2d');
  if (screenshotImage) tmpCtx.drawImage(screenshotImage, minX, minY, w, h, 0, 0, w, h);

  const dataUrl = tmp.toDataURL('image/png');
  const img = new Image();
  img.onload = () => {
    screenshotImage = img;
    // Shift annotation coordinates so they stay in the right place on the new canvas.
    shapes = shapes.map(s => ({
      ...s,
      x1: s.x1 - minX,
      y1: s.y1 - minY,
      x2: s.x2 != null ? s.x2 - minX : null,
      y2: s.y2 != null ? s.y2 - minY : null,
    }));
    canvas.width  = w;
    canvas.height = h;
    cropState     = null;
    selectedIndex = -1;
    render();
    scaleCanvasToFit();
  };
  img.src = dataUrl;
}

function drawCropOverlay(c) {
  if (!cropState) return;
  const minX = Math.min(cropState.x1, cropState.x2);
  const minY = Math.min(cropState.y1, cropState.y2);
  const maxX = Math.max(cropState.x1, cropState.x2);
  const maxY = Math.max(cropState.y1, cropState.y2);
  const w = maxX - minX;
  const h = maxY - minY;

  c.save();

  // Dark mask outside the selection.
  c.fillStyle = 'rgba(0,0,0,0.5)';
  c.fillRect(0,    0,    canvas.width, minY);
  c.fillRect(0,    maxY, canvas.width, canvas.height - maxY);
  c.fillRect(0,    minY, minX, h);
  c.fillRect(maxX, minY, canvas.width - maxX, h);

  // Dashed selection border.
  c.strokeStyle = '#ffffff';
  c.lineWidth   = 1.5;
  c.setLineDash([6, 4]);
  c.strokeRect(minX + 0.5, minY + 0.5, w - 1, h - 1);
  c.setLineDash([]);

  // Corner handles.
  const hs = 8;
  c.fillStyle = '#ffffff';
  [[minX, minY], [maxX - hs, minY], [minX, maxY - hs], [maxX - hs, maxY - hs]].forEach(([hx, hy]) => {
    c.fillRect(hx, hy, hs, hs);
  });

  // Dimension label.
  const label = `${Math.round(w)} × ${Math.round(h)}`;
  c.font         = 'bold 12px sans-serif';
  c.textBaseline = 'bottom';
  c.shadowColor  = 'rgba(0,0,0,0.9)';
  c.shadowBlur   = 4;
  c.fillStyle    = '#ffffff';
  const labelY = minY > 22 ? minY - 5 : maxY + 17;
  c.fillText(label, minX + 4, labelY);
  c.shadowColor = 'transparent';

  // "Press Enter or double-click to apply" hint.
  c.font         = '11px sans-serif';
  c.fillStyle    = 'rgba(255,255,255,0.7)';
  c.textBaseline = 'top';
  const hintY = maxY + 6;
  if (hintY + 16 < canvas.height) {
    c.fillText('Enter or double-click to crop · Esc to cancel', minX + 4, hintY);
  }

  c.restore();
}

// ── Hit testing & selection ───────────────────────────────────────────────────

function hitTest(x, y) {
  // Test top-most shape first (last in array = drawn last = on top).
  for (let i = shapes.length - 1; i >= 0; i--) {
    if (isPointOnShape(x, y, shapes[i])) return i;
  }
  return -1;
}

function isPointOnShape(x, y, s) {
  const pad = Math.max(8, (s.strokeWidth || 0) + 4);

  if (s.type === 'arrow') {
    return distToSegment(x, y, s.x1, s.y1, s.x2, s.y2) < pad;
  }

  if (s.type === 'text') {
    const lines  = s.text.split('\n');
    const maxW   = Math.max(...lines.map(l => l.length * s.fontSize * 0.6));
    const height = lines.length * s.fontSize * 1.25;
    return x >= s.x1 - pad && x <= s.x1 + maxW + pad &&
           y >= s.y1 - pad && y <= s.y1 + height + pad;
  }

  // rect, circle, blackbox — click anywhere inside the bounding box.
  const minX = Math.min(s.x1, s.x2), maxX = Math.max(s.x1, s.x2);
  const minY = Math.min(s.y1, s.y2), maxY = Math.max(s.y1, s.y2);
  return x >= minX - pad && x <= maxX + pad && y >= minY - pad && y <= maxY + pad;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function drawSelectionHighlight(c, s) {
  if (!s) return;
  let bx, by, bw, bh;
  const pad = 6;

  if (s.type === 'arrow') {
    bx = Math.min(s.x1, s.x2) - pad;
    by = Math.min(s.y1, s.y2) - pad;
    bw = Math.abs(s.x2 - s.x1) + pad * 2;
    bh = Math.abs(s.y2 - s.y1) + pad * 2;
  } else if (s.type === 'text') {
    const lines = s.text.split('\n');
    const maxW  = Math.max(...lines.map(l => l.length * s.fontSize * 0.6));
    const height = lines.length * s.fontSize * 1.25;
    bx = s.x1 - pad; by = s.y1 - pad; bw = maxW + pad * 2; bh = height + pad * 2;
  } else {
    bx = Math.min(s.x1, s.x2) - pad;
    by = Math.min(s.y1, s.y2) - pad;
    bw = Math.abs(s.x2 - s.x1) + pad * 2;
    bh = Math.abs(s.y2 - s.y1) + pad * 2;
  }

  c.save();
  c.strokeStyle = 'rgba(99,179,237,0.9)';
  c.lineWidth   = 1.5;
  c.setLineDash([5, 3]);
  c.strokeRect(bx, by, bw, bh);
  c.setLineDash([]);
  c.restore();
}

// ── Render ────────────────────────────────────────────────────────────────────

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (screenshotImage) ctx.drawImage(screenshotImage, 0, 0);
  for (const shape of shapes) drawShape(ctx, shape);
  if (currentShape) drawShape(ctx, currentShape);
  if (currentTool === 'select' && selectedIndex >= 0 && shapes[selectedIndex]) {
    drawSelectionHighlight(ctx, shapes[selectedIndex]);
  }
  if (currentTool === 'crop') drawCropOverlay(ctx);
}

function drawShape(c, s) {
  c.save();
  c.strokeStyle = s.color;
  c.fillStyle   = s.color;
  c.lineWidth   = s.strokeWidth;
  c.lineCap     = 'round';
  c.lineJoin    = 'round';

  switch (s.type) {
    case 'rect':
      c.strokeRect(s.x1, s.y1, s.x2 - s.x1, s.y2 - s.y1);
      break;

    case 'circle': {
      const cx = (s.x1 + s.x2) / 2;
      const cy = (s.y1 + s.y2) / 2;
      const rx = Math.abs(s.x2 - s.x1) / 2;
      const ry = Math.abs(s.y2 - s.y1) / 2;
      if (rx > 0 && ry > 0) {
        c.beginPath();
        c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        c.stroke();
      }
      break;
    }

    case 'blackbox':
      c.fillStyle = '#000000';
      c.fillRect(s.x1, s.y1, s.x2 - s.x1, s.y2 - s.y1);
      break;

    case 'text': {
      c.font         = `bold ${s.fontSize}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
      c.textBaseline = 'top';
      c.fillStyle    = s.color;
      // Shadow for legibility on any background.
      c.shadowColor  = 'rgba(0,0,0,0.65)';
      c.shadowBlur   = 3;
      c.shadowOffsetX = 1;
      c.shadowOffsetY = 1;
      s.text.split('\n').forEach((line, i) => {
        c.fillText(line, s.x1, s.y1 + i * s.fontSize * 1.25);
      });
      c.shadowColor = 'transparent';
      break;
    }

    case 'arrow':
      drawArrow(c, s.x1, s.y1, s.x2, s.y2, s.arrowType, s.strokeWidth);
      break;
  }

  c.restore();
}

function drawArrow(c, x1, y1, x2, y2, type, strokeWidth) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 2) return;

  const angle   = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(14, strokeWidth * 5);
  const spread  = Math.PI / 6;

  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();

  drawArrowHead(c, x2, y2, angle, headLen, spread);
  if (type === 'double') drawArrowHead(c, x1, y1, angle + Math.PI, headLen, spread);
}

function drawArrowHead(c, tipX, tipY, angle, headLen, spread) {
  c.beginPath();
  c.moveTo(tipX, tipY);
  c.lineTo(tipX - headLen * Math.cos(angle - spread), tipY - headLen * Math.sin(angle - spread));
  c.moveTo(tipX, tipY);
  c.lineTo(tipX - headLen * Math.cos(angle + spread), tipY - headLen * Math.sin(angle + spread));
  c.stroke();
}

// ── History ───────────────────────────────────────────────────────────────────

function pushHistory() {
  historyStack.push(JSON.stringify(shapes));
  redoStack = [];
  updateHistoryButtons();
}

function undo() {
  if (historyStack.length === 0) return;
  redoStack.push(JSON.stringify(shapes));
  shapes = JSON.parse(historyStack.pop());
  selectedIndex = -1;
  render();
  updateHistoryButtons();
}

function redo() {
  if (redoStack.length === 0) return;
  historyStack.push(JSON.stringify(shapes));
  shapes = JSON.parse(redoStack.pop());
  selectedIndex = -1;
  render();
  updateHistoryButtons();
}

function updateHistoryButtons() {
  undoBtn.disabled = historyStack.length === 0;
  redoBtn.disabled = redoStack.length === 0;
}

// ── Export ────────────────────────────────────────────────────────────────────

function downloadPNG() {
  if (textState) finalizeText();
  const a    = document.createElement('a');
  a.download = `snipkit-${Date.now()}.png`;
  a.href     = canvas.toDataURL('image/png');
  a.click();
  showToast('Saved to Downloads');
}

async function copyToClipboard() {
  if (textState) finalizeText();
  try {
    await new Promise((resolve, reject) => {
      canvas.toBlob(async (blob) => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          resolve();
        } catch (err) { reject(err); }
      }, 'image/png');
    });
    showToast('Copied to clipboard');
  } catch {
    showToast('Clipboard failed — try Save instead', 'error');
  }
}

// ── Toast ─────────────────────────────────────────────────────────────────────

function showToast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className   = `toast ${type}`;
  el.textContent = msg;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

// ── Keyboard shortcuts ────────────────────────────────────────────────────────

function wireKeyboard() {
  document.addEventListener('keydown', (e) => {
    const inText = document.activeElement === textInput;
    const ctrl   = e.ctrlKey || e.metaKey;

    if (ctrl && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (ctrl && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (ctrl && e.key === 's') { e.preventDefault(); downloadPNG(); return; }
    if (ctrl && e.key === 'c' && !inText) { e.preventDefault(); copyToClipboard(); return; }

    if (inText) return;

    if (e.key === 'Enter') {
      if (cropState) { e.preventDefault(); applyCrop(); }
      return;
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (selectedIndex >= 0 && selectedIndex < shapes.length) {
        pushHistory();
        shapes.splice(selectedIndex, 1);
        selectedIndex = -1;
        render();
      }
      return;
    }

    if (e.key === 'Escape') {
      if (selectedIndex >= 0) { selectedIndex = -1; render(); return; }
      if (cropState) { cropState = null; render(); return; }
      if (isDrawing) {
        isDrawing    = false;
        currentShape = null;
        historyStack.pop();
        updateHistoryButtons();
        render();
      }
      return;
    }

    const toolMap = {
      s: 'select', t: 'text', c: 'circle', r: 'rect',
      a: 'arrow-single', d: 'arrow-double', b: 'blackbox', x: 'crop',
    };
    if (!ctrl && !e.altKey && toolMap[e.key.toLowerCase()]) {
      setActiveTool(toolMap[e.key.toLowerCase()]);
    }
  });
}
