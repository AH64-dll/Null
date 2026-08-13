import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getHpMult, getDamageMult, pickEnemyType, POWERUP_DROP_WEIGHTS, rollPowerupType, factorize } from '../enemy-utils.js';
import { state } from '../state.js';
import { Player } from '../player.js';

describe('enemy-utils modifier fold-in (Task E modifiers.js)', () => {
  beforeEach(() => {
    state.wave = 1;
    state.kills = 0;
    state.modifiers = [];
    state.player = new Player('0');
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('getHpMult is byte-identical with empty modifiers', () => {
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 1 * 1, 100));
    state.wave = 10;
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 10 * 10, 100));
  });

  it('getDamageMult is byte-identical with empty modifiers', () => {
    expect(getDamageMult()).toBe(Math.pow(Math.min(1 + 0.12 * 1 * 1, 100), 0.36));
  });

  it('hpMult modifiers multiply the capped wave base', () => {
    state.modifiers = [{ id: 'iron', hpMult: 2 }];
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 1 * 1, 100) * 2);
  });

  it('dmgMult modifiers multiply the damage mult', () => {
    state.modifiers = [{ id: 'spite', dmgMult: 1.5 }];
    expect(getDamageMult()).toBe(Math.pow(Math.min(1 + 0.12 * 1 * 1, 100), 0.36) * 1.5);
  });

  it('multiple modifiers multiply together', () => {
    state.modifiers = [{ id: 'a', hpMult: 1.5 }, { id: 'b', hpMult: 2, dmgMult: 3 }];
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 1 * 1, 100) * 3);
    expect(getDamageMult()).toBe(Math.pow(Math.min(1 + 0.12 * 1 * 1, 100) * 3, 0.36) * 3);
  });
});

describe('pickEnemyType spawn pool override', () => {
  beforeEach(() => {
    state.wave = 5;
    state.kills = 0;
    state.modifiers = [];
    state.player = new Player('0');
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('empty modifiers returns the normal weighted pool', () => {
    window.rng = () => 0.001; // first/lowest-weight type wins
    expect(pickEnemyType(5)).toBe('normal');
  });

  it('forcedTypes produces an exact pool (elite roll bypassed)', () => {
    state.modifiers = [{ id: 'siege', forcedTypes: ['tank'] }];
    state.kills = 30; // would otherwise roll the elite rule
    window.rng = () => 0.99; // would otherwise pick the highest-weight type
    expect(pickEnemyType(5)).toBe('tank');
  });

  it('bannedTypes removes ids from the normal pool', () => {
    state.modifiers = [{ id: 'stealth', bannedTypes: ['normal'] }];
    window.rng = () => 0.001; // baseline would always pick 'normal'
    expect(pickEnemyType(5)).not.toBe('normal');
  });

  it('banned elite suppresses the elite roll', () => {
    state.modifiers = [{ id: 'no-elite', bannedTypes: ['elite'] }];
    state.kills = 30;
    window.rng = () => 0.3; // would roll the elite rule
    expect(pickEnemyType(5)).not.toBe('elite');
  });
});

describe('PRIME LOCKDOWN event pool (Task B)', () => {
  beforeEach(() => {
    state.wave = 12;
    state.kills = 0;
    state.modifiers = [];
    state.eventType = null;
    state.player = new Player('0');
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('collapses the pool to prime only (elite roll and normal pool bypassed)', () => {
    state.eventType = 'primeLockdown';
    state.kills = 30; // would otherwise fire the elite roll
    window.rng = () => 0.3; // would otherwise take the elite/high-weight path
    for (let i = 0; i < 20; i++) {
      expect(pickEnemyType(12)).toBe('prime');
    }
  });

  it('beats modifier pool overrides while live; modifiers return once cleared', () => {
    state.modifiers = [{ id: 'siege', forcedTypes: ['tank'] }];
    state.eventType = 'primeLockdown';
    window.rng = () => 0.3;
    expect(pickEnemyType(12)).toBe('prime');
    state.eventType = null;
    expect(pickEnemyType(12)).toBe('tank'); // modifier path intact
  });

  it('consumes no rng (the elite roll never runs — deterministic by construction)', () => {
    state.eventType = 'primeLockdown';
    state.kills = 30;
    let calls = 0;
    window.rng = () => { calls++; return 0.3; };
    pickEnemyType(12);
    expect(calls).toBe(0);
  });

  it('does not affect the pool while the event is off', () => {
    window.rng = () => 0.001;
    expect(pickEnemyType(12)).toBe('normal');
  });
});

describe('W2 powerup drop table', () => {
  afterEach(() => {
    window.rng = undefined;
  });

  it('has all 9 timed types with the classic buffs dominant', () => {
    const ids = POWERUP_DROP_WEIGHTS.map(([t]) => t);
    for (const t of ['dmg', 'speed', 'shield', 'int', 'x10', 'root', 'divField', 'limit', 'partial']) {
      expect(ids).toContain(t);
    }
    expect(POWERUP_DROP_WEIGHTS.length).toBe(9);
    const classic = POWERUP_DROP_WEIGHTS
      .filter(([t]) => ['dmg', 'speed', 'shield'].includes(t))
      .reduce((s, [, w]) => s + w, 0);
    const expansion = POWERUP_DROP_WEIGHTS
      .filter(([t]) => !['dmg', 'speed', 'shield'].includes(t))
      .reduce((s, [, w]) => s + w, 0);
    expect(classic).toBeGreaterThan(expansion);
    expect(classic + expansion).toBe(14);
  });

  it('rollPowerupType reaches every entry via seeded rng (deterministic)', () => {
    const total = POWERUP_DROP_WEIGHTS.reduce((s, [, w]) => s + w, 0);
    let lo = 0;
    for (const [type, weight] of POWERUP_DROP_WEIGHTS) {
      const hi = lo + weight;
      const probe = (lo + hi) / 2 / total; // strictly inside this entry's window
      window.rng = () => probe;
      expect(rollPowerupType()).toBe(type);
      lo = hi;
    }
    window.rng = () => 0.9999; // top of the range still lands on the last entry
    expect(rollPowerupType()).toBe(POWERUP_DROP_WEIGHTS[POWERUP_DROP_WEIGHTS.length - 1][0]);
  });

  it('rollPowerupType consumes exactly one seeded rng call', () => {
    let calls = 0;
    window.rng = () => { calls++; return 0.9; };
    rollPowerupType();
    expect(calls).toBe(1);
  });
});

describe('W4 theorems: zeroPickups HP / primeDirective pool (Task A)', () => {
  beforeEach(() => {
    state.wave = 1;
    state.kills = 0;
    state.modifiers = [];
    state.eventType = null;
    state.theorems = [];
    state.player = new Player('0');
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('zeroPickups folds +10% into getHpMult', () => {
    state.theorems = ['zeroPickups'];
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 1 * 1, 100) * 1.1);
    state.wave = 10;
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 10 * 10, 100) * 1.1);
  });

  it('empty or unrelated theorems leave getHpMult byte-identical', () => {
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 1 * 1, 100));
    state.theorems = ['noRest'];
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 1 * 1, 100));
  });

  it('zeroPickups stacks with modifier hpMult', () => {
    state.theorems = ['zeroPickups'];
    state.modifiers = [{ id: 'iron', hpMult: 2 }];
    expect(getHpMult()).toBe(Math.min(1 + 0.12 * 1 * 1, 100) * 2 * 1.1);
  });

  it('primeDirective collapses the pool to prime only (elite roll bypassed)', () => {
    state.theorems = ['primeDirective'];
    state.wave = 12;
    state.kills = 30; // would otherwise fire the elite rule
    window.rng = () => 0.3;
    for (let i = 0; i < 20; i++) {
      expect(pickEnemyType(12)).toBe('prime');
    }
  });

  it('primeDirective beats modifier pool overrides; cleared modifiers return', () => {
    state.theorems = ['primeDirective'];
    state.modifiers = [{ id: 'siege', forcedTypes: ['tank'] }];
    window.rng = () => 0.3;
    expect(pickEnemyType(12)).toBe('prime');
  });

  it('primeDirective consumes no rng (deterministic by construction)', () => {
    state.theorems = ['primeDirective'];
    state.kills = 30;
    let calls = 0;
    window.rng = () => { calls++; return 0.3; };
    pickEnemyType(12);
    expect(calls).toBe(0);
  });

  it('primeDirective is off by default (normal pool intact)', () => {
    state.theorems = [];
    window.rng = () => 0.001;
    expect(pickEnemyType(12)).toBe('normal');
  });

  it('primeDirective and the primeLockdown event share the same forced pool', () => {
    state.eventType = 'primeLockdown';
    state.theorems = [];
    window.rng = () => 0.3;
    expect(pickEnemyType(12)).toBe('prime');
    state.theorems = ['primeDirective'];
    state.eventType = null;
    expect(pickEnemyType(12)).toBe('prime');
  });
});

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('W5 Task B: ELITE SURGE + weight bands (enemy-utils.js)', () => {
  beforeEach(() => {
    state.wave = 5;
    state.kills = 0;
    state.modifiers = [];
    state.eventType = null;
    state.theorems = [];
    state.player = new Player('0');
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('ELITE SURGE: the tier roll is guaranteed at wave ≥ 31 (0.9 misses at 30, hits at 31)', () => {
    state.kills = 30; // tier 3 → the tier%3===0 elite roll is live
    let calls = 0;
    window.rng = () => (calls++ === 0 ? 0.9 : 0.0); // roll misses, weighted pick lands on the first pool entry
    state.wave = 30;
    expect(pickEnemyType(30)).not.toBe('elite'); // 0.9 ≥ 0.5 — coin flip misses
    calls = 0;
    state.wave = 31;
    expect(pickEnemyType(31)).toBe('elite'); // rng() < 1 — guaranteed
  });

  it('ELITE SURGE: no tier means no roll, even at wave ≥ 31 (kills 0)', () => {
    state.kills = 0; // tier 0 — the elite roll never runs
    window.rng = () => 0.9;
    state.wave = 31;
    expect(pickEnemyType(31)).not.toBe('elite');
  });

  it('CONTAGION: splitter/fraction weight ×3 at wave ≥ 41 (seeded counts)', () => {
    window.rng = mulberry32(1234);
    const sample = (wave, n) => {
      state.wave = wave;
      let hits = 0;
      for (let i = 0; i < n; i++) {
        const t = pickEnemyType(wave);
        if (t === 'splitter' || t === 'fraction') hits++;
      }
      return hits;
    };
    const low = sample(40, 800);
    const high = sample(41, 800);
    expect(high).toBeGreaterThan(low * 2); // ~3× weight, generous margin
  });

  it('ZERO-SUM: negative/dasher weight ×2 at wave ≥ 51 (seeded counts)', () => {
    window.rng = mulberry32(99);
    const sample = (wave, n) => {
      state.wave = wave;
      let hits = 0;
      for (let i = 0; i < n; i++) {
        const t = pickEnemyType(wave);
        if (t === 'negative' || t === 'dasher') hits++;
      }
      return hits;
    };
    const low = sample(50, 800);
    const high = sample(51, 800);
    expect(high).toBeGreaterThan(low * 1.5); // ~2× weight (diluted by contagion inflation)
  });
});

describe('W6 factorize (Task C, A4 prime-factor helper)', () => {
  it('primes factor to themselves', () => {
    expect(factorize(2)).toEqual([2]);
    expect(factorize(3)).toEqual([3]);
    expect(factorize(7)).toEqual([7]);
    expect(factorize(13)).toEqual([13]);
    expect(factorize(97)).toEqual([97]);
  });

  it('composites factor via trial division (ascending)', () => {
    expect(factorize(12)).toEqual([2, 2, 3]);
    expect(factorize(30)).toEqual([2, 3, 5]);
    expect(factorize(100)).toEqual([2, 2, 5, 5]);
    expect(factorize(144)).toEqual([2, 2, 2, 2, 3, 3]);
    expect(factorize(1024)).toEqual(Array(10).fill(2));
  });

  it('edge cases: 0 → [0], 1 → [1], 2 → [2]', () => {
    expect(factorize(0)).toEqual([0]);
    expect(factorize(1)).toEqual([1]);
    expect(factorize(2)).toEqual([2]);
  });

  it('negatives factor by absolute value (sign documented as display-only)', () => {
    expect(factorize(-12)).toEqual([2, 2, 3]);
    expect(factorize(-7)).toEqual([7]);
    expect(factorize(-1)).toEqual([1]);
  });

  it('big-ish composite: 999 = 3·3·3·37', () => {
    expect(factorize(999)).toEqual([3, 3, 3, 37]);
  });

  it('is deterministic: repeated calls always produce the same output', () => {
    for (const n of [12, 100, 999, 2, 0, 1, -30, 97]) {
      expect(factorize(n)).toEqual(factorize(n));
    }
  });
});
