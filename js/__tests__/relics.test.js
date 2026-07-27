import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RELICS } from '../../data/relics.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { state } from '../state.js';

const RARITIES = ['common', 'uncommon', 'rare'];

describe('RELICS roster', () => {
  it('has 10 relics', () => {
    expect(Object.keys(RELICS)).toHaveLength(10);
  });

  it('every relic has a valid rarity tier', () => {
    Object.values(RELICS).forEach(r => {
      expect(RARITIES).toContain(r.rarity);
    });
  });
});

describe.skip('relic effects fire — REMOVED: relics disabled', () => {
  let player;
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.gameOver = false;
    state.player = player = new Player('0');
  });

  it.skip('Least Common reduces dash cooldown by 20% (not full reset) — REMOVED: legacy relic effects', () => {
    player.relics = [{ id: 'leastCommonMult' }];
    player.dashCooldown = 1.0;
    const e = new Enemy(10, player.x + 60, player.y, 'normal');
    state.enemies.push(e);
    e.takeDamage(9999, player);
    expect(player.dashCooldown).toBeCloseTo(0.8, 5);
    expect(player.dashCooldown).toBeGreaterThan(0); // NOT reset to 0
  });

  it.skip('Off By One saves you once per wave from a lethal hit — REMOVED: legacy relic effects', () => {
    player.relics = [{ id: 'offByOne' }];
    player.hp = 1;
    player.takeDamage(9999);
    expect(player.hp).toBe(1);
    player.invincible = 0;
    player.takeDamage(9999); // second lethal: no charge left
    expect(state.gameOver).toBe(true);
  });

  it.skip('Contradiction Resolved negates a hit and detonates a nova — REMOVED: legacy relic effects', () => {
    player.relics = [{ id: 'contradictionResolved' }];
    player.noDamageTimer = 8;
    player.contradictionArmed = true;
    const victim = new Enemy(10, player.x + 50, player.y, 'normal');
    state.enemies.push(victim);
    const before = victim.hp;
    player.takeDamage(50);
    expect(player.hp).toBe(player.maxHp); // hit negated
    expect(victim.hp).toBeLessThan(before); // nova reached it
    expect(player.contradictionArmed).toBe(false);
  });

  it.skip('Ricochet lets the gun pierce a second enemy in line — REMOVED: legacy relic effects', () => {
    player.relics = [{ id: 'ricochet' }];
    const a = { x: player.x + 100, y: player.y, size: 25, dead: false, takeDamage: vi.fn() };
    const b = { x: player.x + 200, y: player.y, size: 25, dead: false, takeDamage: vi.fn() };
    state.enemies.push(a, b);
    player.gunCooldown = 0;
    player.shootGun(0);
    expect(a.takeDamage).toHaveBeenCalled();
    expect(b.takeDamage).toHaveBeenCalled();
  });

  it.skip('Momentum stacks bonus damage when chaining one enemy — REMOVED: legacy relic effects', () => {
    player.relics = [{ id: 'momentum' }];
    const e = new Enemy(10, player.x + 40, player.y, 'normal');
    state.enemies.push(e);
    player.operators = ['add'];
    player.activeOpIndex = 0;
    player.attackCooldown = 0;
    player.attack(0);
    player.attackCooldown = 0;
    player.hitEnemies.clear();
    player.attack(0);
    expect(player.momentumStacks).toBeGreaterThan(0);
  });
});
