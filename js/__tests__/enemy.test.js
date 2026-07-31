import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { Enemy } from '../enemy.js';
import { EnemyProjectile } from '../enemy-projectile.js';
import { pickEnemyType } from '../enemy-utils.js';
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

describe('Prime enemy combo window', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 12;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.comboMilestones = new Set();
  });

  it('3 hits within the 1s window breach and deal damage', () => {
    const e = new Enemy(10, 100, 200, 'prime');
    const initialHp = e.hp;
    e.takeDamage(50, state.player);
    e.update(0.1);
    e.takeDamage(50, state.player);
    e.update(0.1);
    e.takeDamage(50, state.player);
    expect(e.hp).toBeLessThan(initialHp);
  });

  it('combo resets once the 1s window elapses without a hit', () => {
    const e = new Enemy(10, 100, 200, 'prime');
    const initialHp = e.hp;
    e.takeDamage(50, state.player);
    e.takeDamage(50, state.player);
    e.update(1.1);
    e.takeDamage(50, state.player);
    e.takeDamage(50, state.player);
    expect(e.hp).toBe(initialHp);
  });
});

describe('Imaginary enemy phase window', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 10;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.comboMilestones = new Set();
  });

  it('is damageable during the solid half of the cycle only', () => {
    const e = new Enemy(10, 100, 200, 'imaginary');
    e.update(0.1); // phaseTimer wraps into the intangible window (0.8 > 0.45)
    const hpBefore = e.hp;
    expect(e.takeDamage(5, state.player)).toBe(false);
    expect(e.hp).toBe(hpBefore);

    e.phaseTimer = e.phaseInterval * 0.2; // solid window
    expect(e.takeDamage(5, state.player)).toBe(true);
    expect(e.hp).toBeLessThan(hpBefore);
  });
});

describe('Explosive enemy fuse', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 3;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.comboMilestones = new Set();
    state.screenShake = 0;
  });

  it('detonates when the fuse expires, damaging the player in range', () => {
    const e = new Enemy(5, 400, 350, 'explosive');
    state.enemies = [e];
    const hpBefore = state.player.hp;
    e.update(3.0);
    expect(e.dead).toBe(true);
    expect(state.player.hp).toBeLessThan(hpBefore);
    expect(state.screenShake).toBeGreaterThanOrEqual(4);
  });

  it('does not detonate when killed before the fuse runs out', () => {
    const e = new Enemy(5, 400, 350, 'explosive');
    state.enemies = [e];
    e.takeDamage(9999, state.player);
    const hpAfterKill = state.player.hp;
    e.update(3.0);
    expect(e.dead).toBe(true);
    expect(state.player.hp).toBe(hpAfterKill);
  });
});

describe('Dead enemies leave play immediately', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.comboMilestones = new Set();
  });

  it('is marked dead immediately and removed after the dissolve animation', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    state.enemies = [e];
    e.takeDamage(9999, state.player);
    expect(e.dead).toBe(true);

    state.enemies = state.enemies.filter(en => { const alive = en.update(1 / 60); return alive; });
    expect(state.enemies).toContain(e); // kept while dissolving

    for (let i = 0; i < 40; i++) {
      state.enemies = state.enemies.filter(en => { const alive = en.update(1 / 60); return alive; });
    }
    expect(state.enemies).not.toContain(e);
  });

  it('cannot be re-killed after death (single reward)', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    state.enemies = [e];
    const killsBefore = state.kills;
    e.takeDamage(9999, state.player);
    e.takeDamage(9999, state.player);
    expect(state.kills).toBe(killsBefore + 1);
  });
});

describe('Kill feedback budget (C: kill UI meltdown fix)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.wave = 1;
    state.kills = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones = new Set();
    state.hitstop = 0;
    state.screenShake = 0;
    state.flashAlpha = 0;
    window.rng = () => 0.5;
  });

  it('single kill stays within the particle/text budget and never flashes', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    const pBefore = state.particles.length;
    const tBefore = state.floatingTexts.length;
    e.takeDamage(99999999, state.player);

    expect(state.particles.length - pBefore).toBeLessThanOrEqual(25);
    expect(state.floatingTexts.length - tBefore).toBeLessThanOrEqual(5);
    expect(state.hitstop).toBeLessThanOrEqual(0.05);
    expect(state.flashAlpha).toBe(0);
  });

  it('killing 4 enemies in one frame does not stack a particle storm', () => {
    const pBefore = state.particles.length;
    const tBefore = state.floatingTexts.length;
    for (let i = 0; i < 4; i++) {
      const e = new Enemy(10, 100 + i * 10, 200, 'normal');
      e.takeDamage(99999999, state.player);
    }

    expect(state.particles.length - pBefore).toBeLessThanOrEqual(100);
    expect(state.floatingTexts.length - tBefore).toBeLessThanOrEqual(20);
    expect(state.hitstop).toBeLessThanOrEqual(0.05);
  });

  it('anomaly kill has no flash, capped hitstop/shake, bounded burst', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.anomaly = 'irrational';
    state.flashAlpha = 0.2; // e.g. leftover wave-start flash must not be overwritten
    const pBefore = state.particles.length;
    e.takeDamage(99999999, state.player);

    expect(state.particles.length - pBefore).toBeLessThanOrEqual(40);
    expect(state.hitstop).toBeLessThanOrEqual(0.05);
    expect(state.screenShake).toBeLessThanOrEqual(4);
    expect(state.flashAlpha).toBe(0.2);
  });

  it('absorbed value 12345 spawns at most 3 DigitGlyphs total', () => {
    const e = new Enemy(12345, 100, 200, 'normal');
    e.takeDamage(99999999, state.player);

    const glyphs = state.particles.filter(p => p.constructor && p.constructor.name === 'DigitGlyph');
    expect(glyphs.length).toBeLessThanOrEqual(3);
  });

  it('high-value anomaly kill shake is capped at 4', () => {
    const e = new Enemy(100, 100, 200, 'normal');
    e.anomaly = 'irrational';
    e.takeDamage(99999999, state.player);

    expect(state.screenShake).toBeLessThanOrEqual(4);
  });
});

describe('Elite roll uses the seeded rng', () => {
  let mathSpy;
  beforeEach(() => {
    state.kills = 30; // tier 3
    state.wave = 5;
    mathSpy = vi.spyOn(Math, 'random').mockReturnValue(0.1);
  });
  afterEach(() => {
    mathSpy.mockRestore();
    window.rng = undefined;
  });

  it('rolls elite only when rng() < 0.5', () => {
    window.rng = () => 0.1;
    expect(pickEnemyType(5)).toBe('elite');
    window.rng = () => 0.9;
    expect(pickEnemyType(5)).not.toBe('elite');
  });
});

describe('Frame-rate independent movement', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = new Player('0');
    state.player.x = 300;
    state.player.y = 300;
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    window.rng = () => 0.5;
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('enemy movement covers the same distance at 60fps and 144fps', () => {
    const a = new Enemy(5, 400, 300, 'normal');
    const b = new Enemy(5, 400, 300, 'normal');
    for (let i = 0; i < 60; i++) a.update(1 / 60);
    for (let i = 0; i < 144; i++) b.update(1 / 144);
    expect(Math.abs(a.x - b.x)).toBeLessThan(2);
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  });

  it('projectile travel distance is frame-rate independent', () => {
    const a = new EnemyProjectile(100, 200, 0, 5);
    const b = new EnemyProjectile(100, 200, 0, 5);
    for (let i = 0; i < 60; i++) a.update(1 / 60);
    for (let i = 0; i < 144; i++) b.update(1 / 144);
    expect(Math.abs(a.x - b.x)).toBeLessThan(2);
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  });
});
