import { describe, expect, it, vi } from 'vitest';
import { flushCtxDepth, wrapCtxDepth } from '../canvas.js';
import { KatanaPlayer } from '../katana-player.js';
import { Enemy } from '../enemy.js';

const baseCtx = () => ({
  saves: 0,
  save() { this.saves++; },
  restore() { this.saves--; },
});

describe('release hardening', () => {
  it('flushes tracked canvas saves, including contexts without restore', () => {
    const ctx = baseCtx();
    wrapCtxDepth(ctx);
    ctx.save();
    ctx.save();
    expect(ctx.__nzDepth).toBe(2);
    flushCtxDepth(ctx);
    expect(ctx.__nzDepth).toBe(0);
    const broken = { __nzDepth: 2 };
    flushCtxDepth(broken);
    expect(broken.__nzDepth).toBe(0);
  });

  it('uses dt rather than wall-clock time for sword buffering and combo timeout', () => {
    const player = new KatanaPlayer('0');
    player.swordCooldown = 0.2;
    player.swingSword(0);
    expect(player.bufferedSword).not.toBeNull();
    vi.spyOn(Date, 'now').mockReturnValue(999999999);
    player.update(0.1);
    expect(player.bufferedSword).not.toBeNull();
    player.update(0.11);
    expect(player.bufferedSword).toBeNull();
    vi.restoreAllMocks();
  });

  it('does not consume Math.random while drawing anomaly accents', () => {
    const enemy = new Enemy(10, 100, 100, 'normal');
    enemy.anomaly = 'test';
    const random = vi.spyOn(Math, 'random');
    enemy.draw();
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });
});
