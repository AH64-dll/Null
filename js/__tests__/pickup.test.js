// pickup.test.js — Task E: exercises REAL pickup collection through the live
// update loop (main.js pickup filter), not re-implemented heal math.
// The canvas module is mocked with a stateful fake ctx (same pattern as
// draw-state.test.js / qa-regression.test.js) so Pickup.draw() can run for
// real and its save/restore balance can be asserted.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { initGame, update } from '../main.js';
import { Pickup, LedgerFragmentPickup } from '../powerups.js';
import { KatanaPlayer } from '../katana-player.js';
import { state } from '../state.js';

const h = vi.hoisted(() => {
  const makeBase = () => [{ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 }];
  const ctx = {
    __stack: makeBase(),
    __nzDepth: 0,
    reset() { this.__stack = makeBase(); this.__nzDepth = 0; },
    get depth() { return this.__stack.length - 1; },
    get top() { return this.__stack[this.__stack.length - 1]; },
    get globalAlpha() { return this.top.alpha; },
    set globalAlpha(v) { this.top.alpha = v; },
    save() { this.__stack.push({ ...this.top }); this.__nzDepth++; },
    restore() { if (this.__stack.length > 1) this.__stack.pop(); if (this.__nzDepth > 0) this.__nzDepth--; },
    translate(x, y) { this.top.tx += x; this.top.ty += y; },
    scale(x, y) { this.top.sx *= x; this.top.sy *= y; },
    rotate() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, fillRect() {},
    moveTo() {}, lineTo() {}, setLineDash() {}, fillText() {}, strokeText() {},
    quadraticCurveTo() {}, strokeRect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    filter: 'none',
  };
  return { ctx };
});

vi.mock('../canvas.js', () => ({ ctx: h.ctx, W: 1000, H: 700, flushCtxDepth: () => {} }));

function freshGame() {
  localStorage.clear();
  state._spawnQueue = [];
  state.epilogueShown = false;
  state.endless = false;
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  state.paused = false;
  window.keys = {};
  const p = state.player;
  p.x = 500;
  p.y = 500;
  p.invincible = 0;
  return p;
}

describe('Pickup construction', () => {
  it('constructs a medkit and stays alive', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(p).toBeInstanceOf(Pickup);
    expect(p.type).toBe('medkit');
    expect(p.alive).toBe(true);
  });
});

describe('Pickup.draw via real ctx (was: never called)', () => {
  beforeEach(() => {
    freshGame();
    h.ctx.reset();
  });

  it('draws medkit without throwing and restores ctx depth', () => {
    const pk = new Pickup(100, 200, 'medkit');
    expect(() => pk.draw()).not.toThrow();
    expect(h.ctx.depth).toBe(0);
  });

  it('draws hp and value pickups without throwing and restores ctx depth', () => {
    for (const type of ['hp', 'value']) {
      h.ctx.reset();
      const pk = new Pickup(100, 200, type);
      expect(() => pk.draw()).not.toThrow();
      expect(h.ctx.depth).toBe(0);
    }
  });

  it('draws a ledger fragment pickup without throwing and restores ctx depth', () => {
    const frag = new LedgerFragmentPickup(100, 200, 'f01');
    expect(() => frag.draw()).not.toThrow();
    expect(h.ctx.depth).toBe(0);
  });
});

describe('Pickup collection through the real update loop', () => {
  beforeEach(() => {
    freshGame();
  });

  it('medkit heals 30% of max HP via the live pickup filter', () => {
    const p = state.player;
    p.hp = p.maxHp * 0.5;
    const pk = new Pickup(p.x, p.y, 'medkit');
    state.pickups = [pk];

    update(1 / 60, 1 / 60);

    expect(state.pickups).toEqual([]);
    // +1 tick of regen (flat + maxHp-scaled) rides the same frame
    expect(p.hp).toBeCloseTo(p.maxHp * 0.8 + KatanaPlayer.REGEN + p.maxHp * KatanaPlayer.REGEN_SLOPE, 1);
  });

  it('medkit is NOT consumed at full HP', () => {
    const p = state.player;
    p.hp = p.maxHp;
    const pk = new Pickup(p.x, p.y, 'medkit');
    state.pickups = [pk];

    update(1 / 60, 1 / 60);

    expect(state.pickups).toHaveLength(1);
    expect(pk.alive).toBe(true);
    expect(p.hp).toBe(p.maxHp);
  });

  it('hp pickup restores 30 HP via the live pickup filter', () => {
    const p = state.player;
    p.hp = p.maxHp * 0.5;
    state.pickups = [new Pickup(p.x, p.y, 'hp')];

    update(1 / 60, 1 / 60);

    expect(state.pickups).toEqual([]);
    // +1 tick of regen (flat + maxHp-scaled) rides the same frame
    expect(p.hp).toBeCloseTo(Math.min(p.maxHp, p.maxHp * 0.5 + 30 + KatanaPlayer.REGEN + p.maxHp * KatanaPlayer.REGEN_SLOPE), 1);
  });

  it('value pickup grants +5 value and +50 score via the live pickup filter', () => {
    const p = state.player;
    const v0 = p.value;
    const s0 = state.score;
    state.pickups = [new Pickup(p.x, p.y, 'value')];

    update(1 / 60, 1 / 60);

    expect(state.pickups).toEqual([]);
    expect(p.value).toBe(v0 + 5);
    expect(state.score).toBe(s0 + 50);
  });

  it('ledger fragment pickup registers the fragment and grants +100 score', () => {
    const p = state.player;
    const s0 = state.score;
    state.pickups = [new LedgerFragmentPickup(p.x, p.y, 'f01')];

    update(1 / 60, 1 / 60);

    expect(state.pickups).toEqual([]);
    expect(state.fragmentsPickedUp).toContain('f01');
    expect(state.score).toBe(s0 + 100);
    expect(localStorage.getItem('nz_fragments')).toContain('f01');
  });
});
