import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { effectiveValue } from '../utils.js';
import { Enemy, getHpMult } from '../enemy.js';
import { getDamageMult } from '../enemy-utils.js';
import { state } from '../state.js';

// Player-state checkpoints at wave starts, taken from the validated balance sim
// (/tmp/opencode/nz-audit/sim-v3.js run with the final proposed values).
const MAX_HP = { 1: 86, 3: 93, 5: 180, 10: 489, 15: 1177, 20: 2381, 25: 4215 };
const PISTOL = { 1: 18, 5: 128, 10: 533, 15: 1508 };
const EFF_VALUE = { 1: 13, 5: 380, 10: 1729, 15: 4980 };

const baseValue = (w) => Math.floor(1 + w * 1.5);
const maxValue = (w) => baseValue(w) + Math.floor(baseValue(w) * 0.5);
const pistolDamage = (w) => 14 + 0.3 * EFF_VALUE[w];

describe('effectiveValue diminishing curve', () => {
  it('is identity (linear) at or below 100', () => {
    expect(effectiveValue(0)).toBe(0);
    expect(effectiveValue(50)).toBe(50);
    expect(effectiveValue(100)).toBe(100);
  });

  it('damps growth above 100 (half-rate)', () => {
    expect(effectiveValue(200)).toBe(150); // 100 + (100)*0.5
    expect(effectiveValue(300)).toBe(200);
  });
});

describe('wave-based HP scaling (was kills-based 1.15^(kills/10))', () => {
  beforeEach(() => { state.enemies = []; window.rng = () => 0.9; });
  afterEach(() => { state.wave = 0; state.kills = 0; window.rng = undefined; });

  it('grows monotonically with wave (non-fodder)', () => {
    state.wave = 1;  const a = new Enemy(10, 0, 0, 'tank').maxHp;
    state.wave = 5;  const b = new Enemy(10, 0, 0, 'tank').maxHp;
    state.wave = 15; const c = new Enemy(10, 0, 0, 'tank').maxHp;
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });

  it('has no stepped jump at wave boundaries', () => {
    state.wave = 9;  const justBefore = new Enemy(10, 0, 0, 'tank').maxHp;
    state.wave = 10; const justAfter = new Enemy(10, 0, 0, 'tank').maxHp;
    // Continuous: (1+0.12*10^2)/(1+0.12*9^2) ≈ 1.21. The old formula jumped exactly 1.15 per 10 kills.
    expect(justAfter / justBefore).toBeLessThan(1.25);
  });

  it('no longer depends on kills (no feedback loop)', () => {
    state.wave = 10;
    state.kills = 0;
    const noKills = new Enemy(10, 0, 0, 'tank').maxHp;
    state.kills = 500;
    const manyKills = new Enemy(10, 0, 0, 'tank').maxHp;
    expect(manyKills).toBe(noKills);
  });

  it('does not inflate fodder', () => {
    state.wave = 15;
    const fodder = new Enemy(10, 0, 0, 'kMelee').maxHp;
    state.wave = 1;
    const fodderW1 = new Enemy(10, 0, 0, 'kMelee').maxHp;
    expect(fodder).toBe(fodderW1);
  });

  it('matches 1 + 0.12*wave^2', () => {
    state.wave = 5;
    expect(getHpMult()).toBeCloseTo(1 + 0.12 * 25, 5);
    state.wave = 15;
    expect(getHpMult()).toBeCloseTo(1 + 0.12 * 225, 5);
  });

  it('caps at 100 until wave 29, then keeps scaling into endless (2026-08-11)', () => {
    state.wave = 29; // 1 + 0.12*29^2 = 101.92 → capped 100
    expect(getHpMult()).toBe(100);
    // Past the old cap the mult grows at ×1.03 per wave (design audit: the
    // flat cap made endless waves flatten in HP while player value
    // snowballed — endless got EASIER).
    state.wave = 40;
    expect(getHpMult()).toBeCloseTo(100 * Math.pow(1.03, 11), 6);
    const hp40 = new Enemy(10, 0, 0, 'normal').maxHp;
    state.wave = 50;
    const hp50 = new Enemy(10, 0, 0, 'normal').maxHp;
    expect(hp50).toBeGreaterThan(hp40);
    // …but only past wave 29: the validated 1+0.12·wave² curve is intact.
    state.wave = 15;
    expect(getHpMult()).toBeCloseTo(1 + 0.12 * 225, 5);
  });
});

describe('projectile damage vs player (no one-shot at any wave)', () => {
  beforeEach(() => { state.enemies = []; window.rng = () => 0.9; });
  afterEach(() => { state.wave = 0; state.kills = 0; window.rng = undefined; });

  it('max-value projectile never one-shots the player at wave checkpoints 1-25', () => {
    // Projectile formula (enemy-projectile.js): value * 5 * getDamageMult().
    // maxHp fixtures are validated sim checkpoints (maxHp = 85 + 0.1*absorbed value).
    for (const w of [1, 3, 5, 10, 15, 20, 25]) {
      state.wave = w;
      const dmg = maxValue(w) * 5 * getDamageMult();
      expect(dmg).toBeLessThan(MAX_HP[w]);
    }
  });

  it('stays at least ~1.5 hits-to-die even at the tightest wave (w10)', () => {
    state.wave = 10;
    const dmg = maxValue(10) * 5 * getDamageMult();
    expect(MAX_HP[10] / dmg).toBeGreaterThan(1.4);
  });
});

describe('normal enemy TTK stays in the 2-5 pistol-hit band', () => {
  beforeEach(() => { state.enemies = []; window.rng = () => 0.9; });
  afterEach(() => { state.wave = 0; state.kills = 0; window.rng = undefined; });

  it('w1/w5/w10/w15 normal enemies die in 2-5 pistol hits', () => {
    // Pistol fixtures are validated sim checkpoints: 14 + 0.3*effectiveValue.
    expect(pistolDamage(1)).toBeCloseTo(14 + 0.3 * EFF_VALUE[1], 5);
    for (const w of [1, 5, 10, 15]) {
      state.wave = w;
      const e = new Enemy(baseValue(w), 0, 0, 'normal');
      const hits = Math.ceil(e.maxHp / pistolDamage(w));
      expect(hits).toBeGreaterThanOrEqual(2);
      expect(hits).toBeLessThanOrEqual(5);
    }
  });

  it('elite stays threatening but finite (hpMult 6 -> 8)', () => {
    state.wave = 15;
    const elite = new Enemy(baseValue(15), 0, 0, 'elite').maxHp;
    const normal = new Enemy(baseValue(15), 0, 0, 'normal').maxHp;
    // elite hpMult 8 + hpFlat 25 vs normal hpMult 2 + hpFlat 5 -> ~4.1x at base value
    expect(elite / normal).toBeGreaterThan(3.5);
    expect(elite / normal).toBeLessThan(4.5);
  });
});
