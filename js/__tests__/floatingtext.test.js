import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { FloatingText } from '../effects.js';
import { state } from '../state.js';

const DT = 1 / 60;

// Mirrors game call sites: construction happens inside the push, so each new
// text sees the previously-pushed texts in state.floatingTexts.
function spawn(x, y, size, opts = {}) {
  const t = new FloatingText(x, y, 'T', opts.color || '#fff', opts.life || 1.5, opts.target || null, size, false);
  state.floatingTexts.push(t);
  return t;
}

function run(frames) {
  for (let f = 0; f < frames; f++) {
    state.floatingTexts = state.floatingTexts.filter(t => { t.update(DT); return t.alive; });
  }
}

function drawX(t) {
  return t.x + (t._offsetX || 0);
}

describe('FloatingText: bounded, stable kill-text layout', () => {
  beforeEach(() => {
    state.floatingTexts = [];
  });

  it('texts spawned at the same point stay within ±40px of the spawn x', () => {
    const sizes = [12, 16, 18, 18, 28, 36];
    const texts = sizes.map(s => spawn(400, 300, s));
    run(60);

    for (const t of texts) {
      expect(drawX(t) - 400).toBeGreaterThanOrEqual(-40);
      expect(drawX(t) - 400).toBeLessThanOrEqual(40);
    }
  });

  it('texts spawned at nearly identical points (kill cluster) do not exceed ±40px', () => {
    const dxs = [-2, -1, 0, 1, 2, 0];
    const dys = [-12, -6, 0, 6, 12, 0];
    const sizes = [12, 16, 18, 18, 28, 36];
    const texts = dxs.map((d, i) => spawn(400 + d, 300 + dys[i], sizes[i]));
    run(60);

    for (const t of texts) {
      expect(drawX(t) - t.x).toBeGreaterThanOrEqual(-40);
      expect(drawX(t) - t.x).toBeLessThanOrEqual(40);
    }
  });

  it('offsets are stable from frame to frame (no jitter as texts rise)', () => {
    spawn(400, 300, 16);
    spawn(401, 295, 18);
    spawn(399, 305, 18);
    spawn(400, 310, 28);
    run(30);
    const before = state.floatingTexts.map(t => drawX(t));
    run(30);
    const after = state.floatingTexts.map(t => drawX(t));

    expect(after).toEqual(before);
  });

  it('texts spawned at the same point are separated by the slot layout', () => {
    spawn(400, 300, 16);
    spawn(400, 300, 16);
    spawn(400, 300, 16);
    run(10);

    let minPair = Infinity;
    const texts = state.floatingTexts;
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        minPair = Math.min(minPair, Math.abs(drawX(texts[i]) - drawX(texts[j])));
      }
    }
    expect(minPair).toBeGreaterThanOrEqual(8);
  });

  it('offset stays bounded even with 8+ overlapping texts (no unbounded growth)', () => {
    const deltas = [-3, -2, -1, 0, 1, 2, 3, 0];
    const ys = [-20, -12, -6, 0, 6, 12, 20, -3];
    const sizes = [12, 16, 18, 18, 28, 36, 12, 16];
    for (let i = 0; i < 8; i++) {
      spawn(400 + deltas[i], 300 + ys[i], sizes[i]);
    }
    run(60);

    const maxOffset = Math.max(...state.floatingTexts.map(t => Math.abs(drawX(t) - t.x)));
    expect(maxOffset).toBeLessThanOrEqual(40);

    run(60);
    const maxOffsetLater = Math.max(...state.floatingTexts.map(t => Math.abs(drawX(t) - t.x)));
    expect(maxOffsetLater).toBeLessThanOrEqual(40);
    expect(maxOffsetLater).toBeLessThanOrEqual(maxOffset);
  });

  it('texts expire after their lifetime and are removed by the main.js filter', () => {
    spawn(400, 300, 18, { life: 0.5 });
    run(60);
    expect(state.floatingTexts).toHaveLength(0);

    const src = readFileSync(`${process.cwd()}/js/main.js`, 'utf8');
    expect(src).toContain('state.floatingTexts.filter(f => { f.update(dt); return f.alive; })');
  });

  it('target-mode texts drift toward their target without streaking across the screen', () => {
    const target = { x: 700, y: 300 };
    const t = spawn(400, 300, 18, { target });
    run(30);
    expect(t.alive).toBe(true);
    expect(t.x).toBeGreaterThan(405); // moved toward the target
    expect(t.x).toBeLessThan(450);    // bounded pull (~1px/frame), no 300px streak
  });

  it('target-mode text never travels far enough to cross the screen', () => {
    const target = { x: 950, y: 300 };
    const t = spawn(100, 300, 18, { target, life: 1.5 });
    const startX = t.x;
    let frames = 0;
    while (t.alive && frames < 180) {
      t.update(DT);
      frames++;
    }
    expect(t.x - startX).toBeLessThanOrEqual(100); // 60px/s * 1.5s max life
  });
});
