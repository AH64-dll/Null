import { describe, it, expect, beforeEach } from 'vitest';
import { Boss } from '../boss.js';
import { state } from '../state.js';
import { Player } from '../player.js';

describe('Boss', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.wave = 5;
  });

  it('resolves identity from wave', () => {
    const b5 = new Boss(100, 500, 350, 5);
    expect(b5.identity.name).toBe('The Adder');
    expect(b5.identity.symbol).toBe('+');

    const b10 = new Boss(100, 500, 350, 10);
    expect(b10.identity.name).toBe('The Subtractor');
    expect(b10.identity.symbol).toBe('−');

    const b15 = new Boss(100, 500, 350, 15);
    expect(b15.identity.name).toBe('Multiplier Court');
    expect(b15.identity.symbol).toBe('×');

    const b20 = new Boss(100, 500, 350, 20);
    expect(b20.identity.name).toBe('The Divider');
    expect(b20.identity.symbol).toBe('÷');

    const b25 = new Boss(100, 500, 350, 25);
    expect(b25.identity.name).toBe('UNDEFINED');
    expect(b25.identity.symbol).toBe('?');
  });

  it('defaults to Adder for unknown wave', () => {
    const b = new Boss(100, 500, 350, 3);
    expect(b.identity.name).toBe('The Adder');
  });

  it('scales hp from value', () => {
    const b = new Boss(50, 500, 350, 5);
    expect(b.hp).toBe(500);
    expect(b.maxHp).toBe(500);
  });

  it('has correct type', () => {
    const b = new Boss(50, 500, 350, 5);
    expect(b.type).toBe('boss');
  });

  it('takeDamage reduces hp by half the dmg', () => {
    const b = new Boss(100, 500, 350, 5);
    b.takeDamage(50, state.player);
    expect(b.hp).toBe(1000 - 25);
  });

  it('die triggers bossActive false and increments bossesDefeated', () => {
    state.bossesDefeated = 0;
    const b = new Boss(50, 500, 350, 5);
    b.die(state.player);
    expect(b.dead).toBe(true);
    expect(state.bossActive).toBe(false);
    expect(state.bossesDefeated).toBe(1);
  });
});

describe('Wave 15 split boss reward', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 15;
    state.kills = 0;
    state.score = 0;
    state.bossesDefeated = 0;
    state.bossActive = true;
  });

  it('grants absorb/score exactly once across the split copies', () => {
    const b = new Boss(50, 200, 200, 15);
    state.enemies.push(b);
    state.player.value = 0;

    b.takeDamage(500, state.player); // hp 250 = half of 500
    b.update(0.1); // triggers the split

    const copies = state.enemies.filter(e => e instanceof Boss && e !== b);
    expect(copies.length).toBe(2);
    expect(state.score).toBeGreaterThan(0); // granted once at split

    const scoreAfterSplit = state.score;
    const valueAfterSplit = state.player.value;
    for (const c of copies) c.takeDamage(99999, state.player);

    expect(state.score).toBe(scoreAfterSplit);
    expect(state.player.value).toBe(valueAfterSplit);
    expect(state.kills).toBe(1);
    expect(state.bossesDefeated).toBe(1);
  });

  it('boss movement covers the same distance at 60fps and 144fps', () => {
    state.player.x = 700;
    state.player.y = 300;
    const a = new Boss(50, 400, 300, 5);
    const b = new Boss(50, 400, 300, 5);
    for (let i = 0; i < 60; i++) a.update(1 / 60);
    for (let i = 0; i < 144; i++) b.update(1 / 144);
    expect(Math.abs(a.x - b.x)).toBeLessThan(2);
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  });
});
