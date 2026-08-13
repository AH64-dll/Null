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
//
// PERF (2026-08-11): the full backdrop — radial gradient fill over the whole
// canvas, 25 ruled strokes, margin/binding rules and the watermark text — was
// repainted EVERY frame. At DPR 1–2 that is the single most expensive
// fixed-cost draw in the frame. It is static (geometric + one wave-5 wash
// gate), so it is now prerendered once into an offscreen canvas and blitted
// with one drawImage per frame. The cache invalidates only when the backing
// store resizes, the biome changes (wave 5 wash), or the first draw happens
// on a fresh ctx. Determinism untouched: pure presentation, no rng.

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
let _bgGradKey = null;

function bgGradient(ctx, key) {
  if ((!_bgGrad || _bgGradKey !== key) && ctx && typeof ctx.createRadialGradient === 'function') {
    _bgGrad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.7);
    _bgGrad.addColorStop(0, '#fdfcfa');
    _bgGrad.addColorStop(0.7, '#f8f6f2');
    _bgGrad.addColorStop(1, '#f0ece4');
    _bgGradKey = key;
  }
  return _bgGrad;
}

// Paints the backdrop into any 2D context in WORLD coordinates (the
// -40px overscan margin included, so camera shake never reveals a hard
// edge). Balanced save/restore — depth + globalAlpha untouched.
function paintBackdrop(ctx, biome, wave, key) {
  ctx.save();

  // Parchment base, drawn with an overscan margin so camera shake never
  // reveals a hard edge.
  ctx.fillStyle = bgGradient(ctx, key) || (biome && biome.bg) || '#ffffff';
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

let _backdropCache = null;

// Draw the complete paper backdrop. `biome` is the active biome descriptor
// ({ bg, tint, name, accent } from main.js getBiome) used for the base fill
// fallback and the faint regional tint wash; `wave` gates the wash (wave 5+).
export function drawLedgerBackground(ctx, biome, wave) {
  if (!ctx) return;

  // Cache the static backdrop in an offscreen canvas sized to the live
  // backing store (DPR-aware). Rebuild only when the store resizes, the
  // biome/wash gate changes, or the first draw lands on a fresh context.
  const backing = ctx.canvas;
  const bw = (backing && backing.width) || 0;
  const bh = (backing && backing.height) || 0;
  const scale = (bw && bh) ? Math.min(bw / W, bh / H) : 0;
  const key = `${bw}x${bh}|${(biome && biome.name) || ''}|${wave >= 5 ? 1 : 0}`;
  const canCache = scale > 0
    && typeof document !== 'undefined' && typeof document.createElement === 'function';

  if (!canCache || !_backdropCache || _backdropCache.key !== key) {
    if (!canCache) {
      paintBackdrop(ctx, biome, wave, key);
      return;
    }
    const off = document.createElement('canvas');
    off.width = Math.round((W + 80) * scale);
    off.height = Math.round((H + 80) * scale);
    const octx = off.getContext('2d');
    if (!octx) {
      paintBackdrop(ctx, biome, wave, key);
      return;
    }
    // Paint in world coordinates: cache pixel (x+40)·scale ↔ world x.
    octx.save();
    octx.setTransform(scale, 0, 0, scale, 40 * scale, 40 * scale);
    paintBackdrop(octx, biome, wave, key);
    octx.restore();
    _backdropCache = { key, canvas: off };
  }

  ctx.drawImage(_backdropCache.canvas, -40, -40, W + 80, H + 80);
}
