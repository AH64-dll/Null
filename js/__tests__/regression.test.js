import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Player } from '../player.js';
import { state } from '../state.js';

describe('Critical gameplay regression checks', () => {
  let player;

  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.projectiles = [];
    state.gameRunning = true;
    state.gameOver = false;
    state.combo = 0;
    window.keys = {};
    window.mouseX = 500;
    window.mouseY = 350;
    player = new Player('0');
    state.player = player;
    player.x = 500;
    player.y = 350;
  });

  it('player can move in all 4 directions', () => {
    // Test W
    window.keys['w'] = true;
    const y0 = player.y;
    player.update(0.016);
    expect(player.y).toBeLessThan(y0);

    // Test S
    window.keys['w'] = false;
    window.keys['s'] = true;
    const y1 = player.y;
    player.update(0.016);
    expect(player.y).toBeGreaterThan(y1);

    // Test A
    window.keys['s'] = false;
    window.keys['a'] = true;
    const x2 = player.x;
    player.update(0.016);
    expect(player.x).toBeLessThan(x2);

    // Test D
    window.keys['a'] = false;
    window.keys['d'] = true;
    const x3 = player.x;
    player.update(0.016);
    expect(player.x).toBeGreaterThan(x3);
  });

  it('player is at the correct starting position', () => {
    expect(player.x).toBe(500);
    expect(player.y).toBe(350);
    expect(player.hp).toBe(70);
    expect(player.maxHp).toBe(70);
  });

  it.skip('player can shoot — REMOVED: legacy shootGun', () => {
    const result = player.shootGun(0);
    expect(result).toBe(true);
  });

  it('player can dash', () => {
    player.dash();
    expect(player.dashTimer).toBeGreaterThan(0);
  });

  it.skip('dash timer is 0.115 (15% longer) — REMOVED: legacy dash tuning', () => {
    player.dash();
    expect(player.dashTimer).toBe(0.115);
  });

  it.skip('attackSword returns true and sets attackDuration — REMOVED: legacy attackSword', () => {
    const result = player.attackSword(0);
    expect(result).toBe(true);
    expect(player.attackDuration).toBeGreaterThan(0);
  });

  it('takeDamage reduces HP', () => {
    const hp = player.hp;
    const dmg = 10;
    player.takeDamage(dmg, { isEnemy: true });
    expect(player.hp).toBeLessThan(hp);
  });

  it.skip('swapOperator does not crash — REMOVED: legacy operators', () => {
    player.operators = ['add', 'subtract', 'multiply'];
    player.activeOpIndex = 0;
    expect(() => player.swapOperator()).not.toThrow();
    expect(player.activeOpIndex).toBe(1);
  });

  it.skip('swapOperator does not crash with empty operators — REMOVED: legacy operators', () => {
    player.operators = [];
    player.activeOpIndex = 0;
    expect(() => player.swapOperator()).not.toThrow();
  });

  it.skip('gun base damage uses 1.05 multiplier (1.5 × 0.7) — REMOVED: legacy fireGun', () => {
    const mockEnemy = {
      x: player.x + 50, y: player.y, size: 10, dead: false,
      takeDamage: vi.fn(), hp: 999
    };
    state.enemies = [mockEnemy];
    player.value = 0;
    player.dmgBuff = 1;
    player.specializationDmgBuff = 0;
    const before = state.floatingTexts.length;
    player.fireGun(0);
    const calls = mockEnemy.takeDamage.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(1);
    const dmg = calls[0][0];
    expect(dmg).toBeGreaterThanOrEqual(7);
    expect(dmg).toBeLessThanOrEqual(18);
  });

  it.skip('infinity burst damage is reduced by 30% — REMOVED: legacy infinity burst', () => {
    const enemy = {
      x: player.x, y: player.y, size: 10, dead: false,
      takeDamage: vi.fn(), hp: 999
    };
    state.enemies = [enemy];
    player.value = 0;
    player.infinityCharged = true;
    player.activateInfinityBurst();
    const dmgArg = enemy.takeDamage.mock.calls[0][0];
    expect(dmgArg).toBeCloseTo(21, 0);
  });

  it.skip('counter strike damage is reduced by 30% — REMOVED: legacy attackSword/counter', () => {
    const mockEnemy = {
      x: player.x, y: player.y, size: 10, dead: false,
      takeDamage: vi.fn(), hp: 999
    };
    state.enemies = [mockEnemy];
    player.value = 0;
    player.dmgBuff = 1;
    player.specializationDmgBuff = 0;
    player.perfectDodgeWindow = 1.0;
    player.nearEnemyDuringDash = mockEnemy;
    player.attackSword(0);
    const calls = mockEnemy.takeDamage.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(1);
    const dmg = calls[0][0];
    expect(dmg).toBeCloseTo(78.75, 0);
  });

  it.skip('perfect dash damage is reduced by 30% — REMOVED: legacy attackSword/perfect dash', () => {
    const mockEnemy = {
      x: player.x + 30, y: player.y, size: 10, dead: false,
      takeDamage: vi.fn(), hp: 999
    };
    state.enemies = [mockEnemy];
    player.value = 0;
    player.dmgBuff = 1;
    player.dash();
    player.perfectDodgeWindow = 0;
    player.dashTimer = 0.1;
    player.dashing = true;
    player.nearEnemyDuringDash = mockEnemy;
    player.attackSword(0);
    const calls = mockEnemy.takeDamage.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(1);
    const dmg = calls[0][0];
    expect(dmg).toBeCloseTo(16.8, 0);
  });

  it.skip('fireGun dispatches burst type correctly — REMOVED: legacy fireGun', () => {
    player.operators = ['add'];
    player.activeOpIndex = 0;
    // Add operator has gunType undefined → falls to default (beam)
    const before = state.projectiles.length;
    player.fireGun(0);
    // Should fire beam, no projectiles added
    expect(state.projectiles.length).toBe(before);
  });

  it.skip('fireGun dispatches missile type correctly — REMOVED: legacy fireGun', () => {
    player.operators = ['add'];
    // Temporarily override operator data
    // We can't easily set gunType, but we can test that fireGun doesn't crash
    expect(() => player.fireGun(0)).not.toThrow();
  });
});
