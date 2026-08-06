// ledger.js — the Stark Ledger paper layer.
//
// Draws the full backdrop behind the game world: the warm parchment radial
// gradient, a faint regional biome tint (wave 5+), ruled accounting lines,
// a left "debit" column margin rule, a thin binding line, and a large,
// slightly-tilted watermark stamp.
//
// PURE presentation layer:
//   - No rng() / Math.random — the stamp and rules are fixed geometry, so a
//     seeded playthrough is byte-identical with or without this module.
//   - No animation — nothing to slow down or skip under reduce-motion.
//   - No state mutation — reads state.wave only for the biome wash.
//   - Every ctx mutation is wrapped in save()/restore() pairs so the
//     draw-state test discipline (balanced depth + globalAlpha) holds.
//
// The parchment gradient is cached module-side (the old _bgGrad cache in
// main.js moved here; main.js keeps its own vignette + low-HP gradients).

import { W, H } from './canvas.js';

// Ruled-line cadence: every 28 px, like a real accounting ledger sheet.
export const LEDGER_LINE_SPACING = 28;
// Left column margin rule — the "debit / credit" divider of the ledger.
export const LEDGER_MARGIN_X = 64;
// Watermark stamp: the Ledger's standing rejection of zero, set at the
// bottom of the Continuum (see the lore in NULL_Redesign_Bible.md §2).
export const LEDGER_STAMP_TEXT = 'NON-VALUE — DO NOT TALLY';
export const LEDGER_STAMP_ALPHA = 0.045;
export const LEDGER_STAMP_ROTATION = -0.14; // radians — a slight tilt

let _bgGrad = null;

function bgGradient(ctx) {
  if (!_bgGrad && ctx && typeof ctx.createRadialGradient === 'function') {
    _bgGrad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.7);
    _bgGrad.addColorStop(0, '#fdfcfa');
    _bgGrad.addColorStop(0.7, '#f8f6f2');
    _bgGrad.addColorStop(1, '#f0ece4');
  }
  return _bgGrad;
}

// Draw the complete paper backdrop. `biome` is the active biome descriptor
// ({ bg, tint, name, accent } from main.js getBiome) used for the base fill
// fallback and the faint regional tint wash; `wave` gates the wash (wave 5+).
export function drawLedgerBackground(ctx, biome, wave) {
  if (!ctx) return;
  ctx.save();

  // Parchment base, drawn with an overscan margin so camera shake never
  // reveals a hard edge.
  ctx.fillStyle = bgGradient(ctx) || (biome && biome.bg) || '#ffffff';
  ctx.fillRect(-40, -40, W + 80, H + 80);

  // Faint regional tint once the Prime Field opens — mirrors the old
  // biome wash (alpha 0.12) exactly, now layered inside the ledger draw.
  if (wave >= 5 && biome && biome.tint) {
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = biome.tint;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  // Ruled ledger lines: faint horizontal rules across the full height.
  ctx.strokeStyle = 'rgba(30, 25, 20, 0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = LEDGER_LINE_SPACING; y < H; y += LEDGER_LINE_SPACING) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // Column margin rule (the "debit" divider).
  ctx.strokeStyle = 'rgba(30, 25, 20, 0.08)';
  ctx.beginPath();
  ctx.moveTo(LEDGER_MARGIN_X, 0);
  ctx.lineTo(LEDGER_MARGIN_X, H);
  ctx.stroke();

  // Thin binding line at the far left edge.
  ctx.strokeStyle = 'rgba(30, 25, 20, 0.12)';
  ctx.beginPath();
  ctx.moveTo(6, 0);
  ctx.lineTo(6, H);
  ctx.stroke();

  // Watermark stamp: oversized, tilted, nearly invisible — the ledger's
  // own seal pressed into the page you are a footnote of.
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(LEDGER_STAMP_ROTATION);
  ctx.globalAlpha = LEDGER_STAMP_ALPHA;
  ctx.fillStyle = '#1e1914';
  ctx.font = 'bold 64px "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(LEDGER_STAMP_TEXT, 0, 0);
  ctx.restore();

  ctx.restore();
}
