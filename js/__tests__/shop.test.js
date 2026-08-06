import { describe, it, expect } from 'vitest';
import { SHOP_ITEMS, computeDigits } from '../../data/shop.js';

describe('data/shop.js — SHOP_ITEMS', () => {
  it('exports exactly 3 items with the expected ids', () => {
    expect(SHOP_ITEMS).toHaveLength(3);
    expect(SHOP_ITEMS.map(i => i.id)).toEqual(['borrowedZero', 'pocketTheorem', 'epitaph']);
  });

  it('prices are 150/100/25 in a stable order', () => {
    expect(SHOP_ITEMS[0].price).toBe(150);
    expect(SHOP_ITEMS[1].price).toBe(100);
    expect(SHOP_ITEMS[2].price).toBe(25);
  });

  it.each(SHOP_ITEMS)('item $id has the full shape (name/desc/price/effect)', (item) => {
    expect(item.name).toBeTypeOf('string');
    expect(item.name.length).toBeGreaterThan(0);
    expect(item.desc).toBeTypeOf('string');
    expect(item.desc.length).toBeGreaterThan(0);
    expect(item.price).toBeTypeOf('number');
    expect(item.price).toBeGreaterThan(0);
    expect(item.effect).toBeTypeOf('string');
    expect(item.effect.length).toBeGreaterThan(0);
  });

  it('ids are unique (purchase + flags key off id)', () => {
    expect(new Set(SHOP_ITEMS.map(i => i.id)).size).toBe(SHOP_ITEMS.length);
  });

  it('describes the persistence flags for each item', () => {
    const effect = id => SHOP_ITEMS.find(i => i.id === id).effect;
    expect(effect('borrowedZero')).toContain('nz_borrowedZero');
    expect(effect('pocketTheorem')).toContain('nz_pocketTheorem');
    expect(effect('epitaph')).toContain('nz_epitaph');
  });
});

describe('data/shop.js — computeDigits(state, won = false)', () => {
  const st = (player, wave, bosses) => ({ player: player === null ? null : { value: player }, wave, bossesDefeated: bosses });

  it('is a pure function returning a non-negative number', () => {
    expect(computeDigits({})).toBe(0);
    expect(computeDigits({ player: { value: 0 }, wave: 0, bossesDefeated: 0 })).toBeTypeOf('number');
  });

  it('low run: wave 5, value ~40, 0 bosses ≈ 10-20 digits', () => {
    // floor(sqrt(40)) = 6 → 6 + 5*2 + 0 = 16 (design estimate "dying wave 5
    // ≈ 10-15" corresponds to value ~16-25; see low-run value tests below).
    expect(computeDigits(st(40, 5, 0))).toBe(16);
    expect(computeDigits(st(40, 5, 0))).toBeGreaterThanOrEqual(10);
  });

  it('low run design estimate: value 16-25 at wave 5 lands in 10-15', () => {
    expect(computeDigits(st(16, 5, 0))).toBe(14);
    expect(computeDigits(st(25, 5, 0))).toBe(15);
    expect(computeDigits(st(16, 5, 0))).toBeGreaterThanOrEqual(10);
    expect(computeDigits(st(25, 5, 0))).toBeLessThanOrEqual(15);
  });

  it('winning run: wave 25, value 500, 5 bosses, won = 122 (≥ 120)', () => {
    // floor(sqrt(500)) = 22 → 22 + 50 + 25 + 25(win) = 122.
    expect(computeDigits(st(500, 25, 5), true)).toBe(122);
    expect(computeDigits(st(500, 25, 5), true)).toBeGreaterThanOrEqual(120);
  });

  it('win bonus only applies when won is true', () => {
    expect(computeDigits(st(0, 25, 5))).toBe(75);
    expect(computeDigits(st(0, 25, 5), true)).toBe(100);
  });

  it('zero/negative-safe: negative value clamps to 0, no negative total', () => {
    expect(computeDigits(st(-50, 0, 0))).toBe(0);
    expect(computeDigits(st(-50, 5, 0))).toBe(10);
    expect(computeDigits(st(-1, 3, 2))).toBe(16);
  });

  it('handles a null player (falls back to state.value, then 0)', () => {
    expect(computeDigits(st(null, 5, 0))).toBe(10);
    expect(computeDigits({ player: null, value: 36, wave: 5, bossesDefeated: 0 })).toBe(16);
  });

  it('handles a player with value 0 without falling through (?? keeps 0)', () => {
    expect(computeDigits(st(0, 7, 1))).toBe(19);
  });

  it('missing fields default to 0', () => {
    expect(computeDigits({})).toBe(0);
    expect(computeDigits(null)).toBe(0);
    expect(computeDigits({ player: { value: 9 } })).toBe(3);
  });
});
