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
  });

  it('player can move in all 4 directions (free-floating)', () => {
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

  it('player spawns at the center of the screen (free-floating)', () => {
    expect(player.x).toBe(500);
    expect(player.y).toBe(350);
    expect(player.jumping).toBe(false);
    expect(player.hp).toBe(85);
    expect(player.maxHp).toBe(85);
  });

  it('jump is a Z-axis hop: rises off its floating height and returns', () => {
    player.jump();
    expect(player.jumping).toBe(true);
    let rose = false;
    for (let i = 0; i < 60; i++) {
      player.update(1 / 60);
      expect(player.y).toBe(350); // floating height never changes
      if (player.z > 0) rose = true;
    }
    expect(rose).toBe(true);          // the hop actually rises
    expect(player.z).toBe(0);         // and returns to its own height
    expect(player.jumping).toBe(false);
  });

  it('player can dash', () => {
    player.dash();
    expect(player.dashTimer).toBeGreaterThan(0);
  });

  it('takeDamage reduces HP', () => {
    const hp = player.hp;
    const dmg = 10;
    player.takeDamage(dmg, { isEnemy: true });
    expect(player.hp).toBeLessThan(hp);
  });
});
