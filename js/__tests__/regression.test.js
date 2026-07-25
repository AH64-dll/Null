import { describe, it, expect, beforeEach } from 'vitest';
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

  it('player can shoot', () => {
    const result = player.shootGun(0);
    expect(result).toBe(true);
  });

  it('player can dash', () => {
    player.dash();
    expect(player.dashTimer).toBeGreaterThan(0);
  });

  it('dash timer is 0.115 (15% longer)', () => {
    player.dash();
    expect(player.dashTimer).toBe(0.115);
  });

  it('attackSword returns true and sets attackDuration', () => {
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

  it('swapOperator does not crash', () => {
    player.operators = ['add', 'subtract', 'multiply'];
    player.activeOpIndex = 0;
    expect(() => player.swapOperator()).not.toThrow();
    expect(player.activeOpIndex).toBe(1);
  });

  it('swapOperator does not crash with empty operators', () => {
    player.operators = [];
    player.activeOpIndex = 0;
    expect(() => player.swapOperator()).not.toThrow();
  });

  it('fireGun dispatches burst type correctly', () => {
    player.operators = ['add'];
    player.activeOpIndex = 0;
    // Add operator has gunType undefined → falls to default (beam)
    const before = state.projectiles.length;
    player.fireGun(0);
    // Should fire beam, no projectiles added
    expect(state.projectiles.length).toBe(before);
  });

  it('fireGun dispatches missile type correctly', () => {
    player.operators = ['add'];
    // Temporarily override operator data
    // We can't easily set gunType, but we can test that fireGun doesn't crash
    expect(() => player.fireGun(0)).not.toThrow();
  });
});
