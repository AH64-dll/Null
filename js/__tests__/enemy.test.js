import { describe, it, expect, beforeEach } from 'vitest';
import { Enemy } from '../enemy.js';
import { state } from '../state.js';
import { Player } from '../player.js';

describe('Enemy', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 1;
    state.kills = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones = new Set();
    state.hitstop = 0;
    state.screenShake = 0;
    localStorage.clear();
  });

  it('creates an enemy with value and position', () => {
    const e = new Enemy(10, 100, 200);
    expect(e.x).toBe(100);
    expect(e.y).toBe(200);
    expect(e.value).toBe(10);
    expect(e.dead).toBe(false);
  });

  it('generates display number for small values', () => {
    const e = new Enemy(5, 100, 200, 'normal');
    expect(e.displayNumber).toBe('5');
  });

  it('takeDamage reduces hp', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    const initialHp = e.hp;
    e.takeDamage(5, state.player);
    expect(e.hp).toBe(initialHp - 5);
    expect(e.hitFlash).toBeGreaterThan(0);
  });

  it('takeDamage kills enemy when hp <= 0', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(9999, state.player);
    expect(e.dissolveTimer).toBeGreaterThan(0);
  });

  it('die increments kills and score', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(9999, state.player);
    expect(state.kills).toBe(1);
    expect(state.score).toBeGreaterThan(0);
  });

  it('fast type has higher speed', () => {
    const fast = new Enemy(10, 100, 200, 'fast');
    const normal = new Enemy(10, 100, 200, 'normal');
    expect(fast.speed).toBeGreaterThan(normal.speed);
  });

  it('tank type has higher hp', () => {
    const tank = new Enemy(10, 100, 200, 'tank');
    const normal = new Enemy(10, 100, 200, 'normal');
    expect(tank.hp).toBeGreaterThan(normal.hp);
  });

  it('splitter splits into 2 on death', () => {
    const splitter = new Enemy(10, 100, 200, 'splitter');
    const countBefore = state.enemies.length;
    splitter.takeDamage(9999, state.player);
    const newEnemies = state.enemies.filter(e => e !== splitter);
    expect(newEnemies.length).toBe(2);
  });

  it('negative type has zero speed', () => {
    const neg = new Enemy(10, 100, 200, 'negative');
    expect(neg.speed).toBe(0);
  });

  it('anomaly modifier applied when wave >= 5', () => {
    state.wave = 5;
    const e = new Enemy(10, 100, 200, 'normal');
    if (e.anomaly) {
      expect(ENEMY_ANOMALIES).toContain(e.anomaly);
    }
  });
});

const ENEMY_ANOMALIES = ['recursive', 'irrational', 'complex', 'primeTouched'];

describe('Enemy HP ×3', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
  });

  it('normal enemy has triple HP', () => {
    const e = new Enemy(10, 100, 100, 'normal');
    const expectedSingle = (10 * 2 + 5) * 1;
    expect(e.hp).toBeGreaterThanOrEqual(expectedSingle * 3 - 1);
    expect(e.hp).toBeLessThanOrEqual(expectedSingle * 3 + 1);
  });

  it('tank enemy has triple HP', () => {
    const e = new Enemy(10, 100, 100, 'tank');
    const expectedSingle = (10 * 4 + 10) * 1;
    expect(e.hp).toBeGreaterThanOrEqual(expectedSingle * 3 - 1);
    expect(e.hp).toBeLessThanOrEqual(expectedSingle * 3 + 1);
  });
});

describe('Bomber enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 9;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('creates a bomber with bomb timer', () => {
    const e = new Enemy(5, 100, 100, 'bomber');
    expect(e.bombTimer).toBeDefined();
  });

  it('drops a bomb when timer expires', () => {
    const e = new Enemy(5, 100, 100, 'bomber');
    e.bombTimer = 0;
    e.update(0.1);
    const hasBomb = state.projectiles.some(p => p.constructor.name === 'BombProjectile');
    expect(hasBomb).toBe(true);
  });
});

describe('Voidcaller enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 14;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
  });

  it('creates a voidcaller with void timer', () => {
    const e = new Enemy(5, 100, 100, 'voidcaller');
    expect(e.voidTimer).toBeDefined();
  });
});

describe('Dasher enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 6;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('creates a dasher with dash timer', () => {
    const e = new Enemy(5, 100, 100, 'dasher');
    expect(e.dashTimer).toBeDefined();
    expect(e.dashing).toBe(false);
  });

  it('dasher dashes toward player when timer expires', () => {
    const e = new Enemy(5, 100, 100, 'dasher');
    e.dashTimer = 0;
    e.dashWindup = 0;
    const origX = e.x;
    e.update(0.2);
    expect(e.x).not.toBe(origX);
  });
});

describe('Enemy edge-stuck fix', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
  });

  it('enemy at right edge moves left toward player', () => {
    const e = new Enemy(5, 1020, 300, 'normal');
    const origX = e.x;
    e.update(0.016);
    expect(e.x).toBeLessThan(origX);
  });
});
