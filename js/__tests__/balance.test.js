import { describe, it, expect, beforeEach } from 'vitest';
import { effectiveValue } from '../utils.js';
import { Enemy, getHpMult } from '../enemy.js';
import { state } from '../state.js';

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

describe('K-tier HP scaling is continuous', () => {
  beforeEach(() => { state.enemies = []; });

  it('grows monotonically with kills (non-fodder)', () => {
    state.kills = 0;   const a = new Enemy(10, 0, 0, 'tank').maxHp;
    state.kills = 9;   const b = new Enemy(10, 0, 0, 'tank').maxHp;
    state.kills = 100; const c = new Enemy(10, 0, 0, 'tank').maxHp;
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });

  it('has no stepped jump at decile boundaries', () => {
    state.kills = 9;   const justBefore = new Enemy(10, 0, 0, 'tank').maxHp;
    state.kills = 10;  const justAfter = new Enemy(10, 0, 0, 'tank').maxHp;
    // Continuous: ~1.014. The old stepped formula jumped ~1.15 here.
    expect(justAfter / justBefore).toBeLessThan(1.05);
    state.kills = 0;
  });
});

describe('K-tier multiplier behind the HUD indicator', () => {
  beforeEach(() => { state.kills = 0; });

  it('is 1.0 at zero kills and grows with kills', () => {
    state.kills = 0;
    expect(getHpMult()).toBeCloseTo(1.0, 5);
    state.kills = 10;
    const m10 = getHpMult();
    expect(m10).toBeGreaterThan(1.0);
    state.kills = 50;
    expect(getHpMult()).toBeGreaterThan(m10);
  });

  it('matches 1.15^(kills/10)', () => {
    state.kills = 20;
    expect(getHpMult()).toBeCloseTo(Math.pow(1.15, 2), 5);
  });
});
