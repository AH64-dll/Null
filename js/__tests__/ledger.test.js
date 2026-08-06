import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  drawLedgerBackground,
  LEDGER_LINE_SPACING,
  LEDGER_MARGIN_X,
  LEDGER_STAMP_TEXT,
  LEDGER_STAMP_ALPHA,
  LEDGER_STAMP_ROTATION,
} from '../ledger.js';

// Small stateful fake ctx mirroring the draw-state discipline: save/restore
// push/pop a real stack holding globalAlpha (like the real canvas), and every
// draw call is recorded so we can assert what got painted.
function makeCtx() {
  const calls = [];
  const stack = [{ alpha: 1 }];
  const ctx = {
    __depth: 0,
    save() { this.__depth += 1; stack.push({ alpha: this.globalAlpha }); },
    restore() { if (this.__depth > 0) { this.__depth -= 1; stack.pop(); } },
    beginPath() { calls.push('beginPath'); },
    moveTo() { calls.push('moveTo'); },
    lineTo() { calls.push('lineTo'); },
    stroke() { calls.push('stroke'); },
    fill() { calls.push('fill'); },
    fillRect() { calls.push('fillRect'); },
    translate() { calls.push('translate'); },
    rotate() { calls.push('rotate'); },
    fillText() { calls.push('fillText'); },
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    get globalAlpha() { return stack[stack.length - 1].alpha; },
    set globalAlpha(v) { stack[stack.length - 1].alpha = v; },
  };
  return { ctx, calls };
}

describe('ledger paper layer constants', () => {
  it('exposes the ruled-line cadence, margin, and stamp text', () => {
    expect(LEDGER_LINE_SPACING).toBe(28);
    expect(LEDGER_MARGIN_X).toBe(64);
    expect(LEDGER_STAMP_TEXT).toContain('NON-VALUE');
    expect(LEDGER_STAMP_TEXT).toContain('DO NOT TALLY');
    expect(LEDGER_STAMP_ALPHA).toBeGreaterThan(0);
    expect(LEDGER_STAMP_ALPHA).toBeLessThan(0.1);
    expect(LEDGER_STAMP_ROTATION).toBeLessThan(0);
  });
});

describe('drawLedgerBackground', () => {
  let ctx, calls;
  beforeEach(() => {
    ({ ctx, calls } = makeCtx());
  });

  it('is a no-op when ctx is null', () => {
    expect(() => drawLedgerBackground(null, null, 1)).not.toThrow();
  });

  it('paints the parchment base, ruled lines, and the watermark stamp', () => {
    const biome = { bg: '#ffffff', tint: '#f2f5fa' };
    drawLedgerBackground(ctx, biome, 1);
    // Base fill + (no wash below wave 5) + margin rule + binding line +
    // watermark text.
    expect(calls.filter(c => c === 'fillRect').length).toBe(1);
    expect(calls.filter(c => c === 'stroke').length).toBe(3);
    expect(calls.includes('fillText')).toBe(true);
    expect(calls.includes('translate')).toBe(true);
    expect(calls.includes('rotate')).toBe(true);
  });

  it('adds the biome tint wash from wave 5 onward', () => {
    drawLedgerBackground(ctx, { bg: '#ffffff', tint: '#f2f5fa' }, 5);
    // base fill + tint wash
    expect(calls.filter(c => c === 'fillRect').length).toBe(2);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('leaves depth and globalAlpha untouched (draw-state discipline)', () => {
    drawLedgerBackground(ctx, { bg: '#ffffff', tint: '#f2f5fa' }, 8);
    expect(ctx.__depth).toBe(0);
    expect(ctx.globalAlpha).toBe(1);
  });
});
