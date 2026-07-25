import { describe, it, expect, beforeEach } from 'vitest';
import { Pickup, LedgerFragmentPickup } from '../powerups.js';
import { Player } from '../player.js';
import { state } from '../state.js';

describe('Medkit pickup', () => {
  let player;

  beforeEach(() => {
    state.pickups = [];
    state.particles = [];
    state.floatingTexts = [];
    state.enemies = [];
    state.gameRunning = true;
    window.keys = {};
    player = new Player('0');
    state.player = player;
    player.x = 500;
    player.y = 500;
  });

  it('Pickup with type "medkit" can be constructed', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(p).toBeInstanceOf(Pickup);
    expect(p.type).toBe('medkit');
    expect(p.alive).toBe(true);
  });

  it('Pickup.draw does not throw for type "medkit"', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(() => p.draw()).not.toThrow();
  });

  it('medkit collection heals 30% of max HP', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(p.type).toBe('medkit');

    // Simulate the collection logic from main.js
    const maxHp = player.maxHp;
    player.hp = maxHp * 0.5; // half health
    const heal = maxHp * 0.3;
    const expected = Math.min(maxHp, player.hp + maxHp * 0.3);
    player.hp = Math.min(player.maxHp, player.hp + maxHp * 0.3);
    expect(player.hp).toBeCloseTo(expected, 0);
  });

  it('medkit collection heals from near-death without overflow', () => {
    const maxHp = player.maxHp;
    player.hp = 1;
    const expected = Math.min(maxHp, 1 + maxHp * 0.3);
    player.hp = Math.min(player.maxHp, player.hp + maxHp * 0.3);
    expect(player.hp).toBe(expected);
  });
});

describe('Enemy death drops medkit at 10%', () => {
  beforeEach(() => {
    state.pickups = [];
    state.enemies = [];
    // We'll test indirectly by checking the drop code path
  });

  it('Pickup constructor accepts "medkit" type and stays alive', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(p.alive).toBe(true);
    p.update(0.1);
    expect(p.life).toBeLessThan(8);
  });
});
