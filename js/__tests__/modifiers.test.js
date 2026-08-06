// modifiers.test.js — Task E: run-modifier stack helpers (js/modifiers.js).
// Contract: empty/absent modifiers → identity (hpMult 1, dmgMult 1, null
// override); products multiply; forcedTypes takes priority over bannedTypes;
// banned lists merge deduped in first-seen order; helpers are pure and
// order-stable so seeded playthroughs are byte-identical with no modifiers.
import { describe, it, expect, vi } from 'vitest';
import { initGame } from '../main.js';
import { state } from '../state.js';
import { hpMult, dmgMult, spawnPoolOverride } from '../modifiers.js';
import modifiersSource from '../modifiers.js?raw';

function fresh() {
  window.rng = Math.random;
  localStorage.clear();
  initGame();
  return state;
}

describe('modifiers helpers (Task E)', () => {
  it('empty modifiers → identity: hpMult 1, dmgMult 1, null override', () => {
    const s = fresh();
    expect(s.modifiers).toEqual([]);
    expect(hpMult(s)).toBe(1);
    expect(dmgMult(s)).toBe(1);
    expect(spawnPoolOverride(s)).toBeNull();
  });

  it('absent modifiers field (pre-initGame) → same identity values', () => {
    expect(hpMult({})).toBe(1);
    expect(dmgMult({})).toBe(1);
    expect(spawnPoolOverride({})).toBeNull();
  });

  it('hpMult/dmgMult multiply across modifiers', () => {
    const s = fresh();
    s.modifiers = [
      { id: 'a', hpMult: 1.5, dmgMult: 2 },
      { id: 'b', hpMult: 2, dmgMult: 0.5 },
      { id: 'c' },
    ];
    expect(hpMult(s)).toBeCloseTo(3, 6);
    expect(dmgMult(s)).toBeCloseTo(1, 6);
  });

  it('non-numeric / non-finite mults are ignored (identity contribution)', () => {
    const s = fresh();
    s.modifiers = [{ id: 'junk', hpMult: 'x', dmgMult: NaN }, { id: 'real', dmgMult: 4 }];
    expect(hpMult(s)).toBe(1);
    expect(dmgMult(s)).toBe(4);
  });

  it('forcedTypes (first non-empty wins) returns an exact-pool copy', () => {
    const s = fresh();
    const forced = ['tank', 'fast'];
    s.modifiers = [
      { id: 'a', forcedTypes: forced },
      { id: 'b', forcedTypes: ['shooter'] },
      { id: 'c', bannedTypes: ['normal'] },
    ];
    const ov = spawnPoolOverride(s);
    expect(ov).toEqual({ forced: ['tank', 'fast'] });
    expect(ov.forced).not.toBe(forced); // copy, not a live reference
    ov.forced.push('mutated');
    expect(forced).toEqual(['tank', 'fast']);
  });

  it('bannedTypes merges across modifiers, deduped, first-seen order', () => {
    const s = fresh();
    s.modifiers = [
      { id: 'a', bannedTypes: ['shooter', 'tank'] },
      { id: 'b', bannedTypes: ['tank', 'elite'] },
    ];
    const ov = spawnPoolOverride(s);
    expect(ov).toEqual({ banned: ['shooter', 'tank', 'elite'] });
  });

  it('empty lists in every modifier → null (identity), forced absent', () => {
    const s = fresh();
    s.modifiers = [{ id: 'a', forcedTypes: [], bannedTypes: [] }, { id: 'b', bannedTypes: [] }];
    expect(spawnPoolOverride(s)).toBeNull();
  });

  it('non-array forcedTypes/bannedTypes values are tolerated', () => {
    const s = fresh();
    s.modifiers = [{ id: 'a', forcedTypes: 'tank', bannedTypes: 42 }];
    expect(spawnPoolOverride(s)).toBeNull();
    expect(hpMult(s)).toBe(1);
  });

  it('helpers are pure: no RNG, no Date.now, no mutation of the modifier list', () => {
    const src = modifiersSource;
    expect(src).not.toMatch(/Math\.random|new\s+Date\b/);
    const s = fresh();
    s.modifiers = [{ id: 'a', hpMult: 2, bannedTypes: ['x', 'x'] }];
    const snapshot = JSON.stringify(s.modifiers);
    spawnPoolOverride(s);
    hpMult(s);
    expect(JSON.stringify(s.modifiers)).toBe(snapshot);
  });

  it('initGame resets modifiers for a fresh run (no leak between runs)', () => {
    const s = fresh();
    s.modifiers = [{ id: 'leak', hpMult: 99 }];
    expect(hpMult(s)).toBe(99);
    initGame();
    expect(s.modifiers).toEqual([]);
    expect(hpMult(s)).toBe(1);
  });
});
