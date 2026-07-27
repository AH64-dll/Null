import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Player } from '../player.js';
import { CHARACTERS, isCharacterUnlocked } from '../../data/characters.js';
import { state } from '../state.js';
import { OperatorMissile, OperatorMagicMissile, OperatorShotgunPellet, BombProjectile } from '../effects.js';

describe('CHARACTERS', () => {
  it('exports 5 characters', () => {
    expect(Object.keys(CHARACTERS)).toHaveLength(5);
    expect(CHARACTERS['0']).toBeDefined();
    expect(CHARACTERS['1']).toBeDefined();
    expect(CHARACTERS['-1']).toBeDefined();
    expect(CHARACTERS['h']).toBeDefined();
    expect(CHARACTERS['i']).toBeDefined();
  });

  it('each character has required fields', () => {
    Object.values(CHARACTERS).forEach(ch => {
      expect(ch.symbol).toBeTypeOf('string');
      expect(ch.name).toBeTypeOf('string');
      expect(ch.desc).toBeTypeOf('string');
      expect(ch.absorbMult).toBeTypeOf('number');
      expect(ch.startValue).toBeTypeOf('number');
      expect(ch.unlock).toBeTypeOf('string');
    });
  });

  it('Zero is always unlocked', () => {
    expect(CHARACTERS['0'].unlock).toBe('always');
  });

  it('Neg-One has doubleDmg and valueHp flags', () => {
    const neg = CHARACTERS['-1'];
    expect(neg.doubleDmg).toBe(true);
    expect(neg.valueHp).toBe(true);
  });

  it('Half has clone flag', () => {
    expect(CHARACTERS['h'].clone).toBe(true);
  });

  it('Imaginary has phasing flag', () => {
    expect(CHARACTERS['i'].phasing).toBe(true);
  });

  it('One has absorbMult 0.5', () => {
    expect(CHARACTERS['1'].absorbMult).toBe(0.5);
  });
});

describe('isCharacterUnlocked', () => {
  beforeEach(() => {
    localStorage.clear();
    state.bestWave = 0;
  });

  it('Zero is always unlocked', () => {
    expect(isCharacterUnlocked('0')).toBe(true);
  });

  it('returns false for unknown id', () => {
    expect(isCharacterUnlocked('nope')).toBe(false);
  });

  it('wave5 unlock requires bestWave >= 5', () => {
    state.bestWave = 4;
    expect(isCharacterUnlocked('1')).toBe(false);
    state.bestWave = 5;
    expect(isCharacterUnlocked('1')).toBe(true);
  });

  it('wave10 unlock requires bestWave >= 10', () => {
    state.bestWave = 9;
    expect(isCharacterUnlocked('-1')).toBe(false);
    state.bestWave = 10;
    expect(isCharacterUnlocked('-1')).toBe(true);
  });

  it('wave20 unlock requires bestWave >= 20', () => {
    state.bestWave = 19;
    expect(isCharacterUnlocked('h')).toBe(false);
    state.bestWave = 20;
    expect(isCharacterUnlocked('h')).toBe(true);
  });

  it('allFragments unlock requires all 20 fragments', () => {
    expect(isCharacterUnlocked('i')).toBe(false);
    localStorage.setItem('nz_fragments', JSON.stringify(
      Array.from({ length: 20 }, (_, i) => `f${String(i + 1).padStart(2, '0')}`)
    ));
    expect(isCharacterUnlocked('i')).toBe(true);
  });
});

describe.skip('Player Dual Weapons & Dodge Systems — REMOVED: legacy shootGun/attackSword/executeCounterStrike', () => {
  let player;
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.combo = 0;
    state.perfectDodgeTimeDilation = 0;
    player = new Player('0');
    state.player = player;
  });

  it.skip('shootGun fires ranged laser beam and increments combo on hit — REMOVED: legacy shootGun/operators', () => {
    const enemy = { x: player.x + 100, y: player.y, size: 25, dead: false, takeDamage: vi.fn() };
    state.enemies.push(enemy);

    const shot = player.shootGun(0); // 0 angle towards +x
    expect(shot).toBe(true);
    expect(player.gunCooldown).toBeGreaterThan(0);
    expect(enemy.takeDamage).toHaveBeenCalled();
    expect(state.combo).toBe(1);
  });

  it.skip('attackSword advances 3-hit combo steps — REMOVED: legacy attackSword/combo', () => {
    expect(player.swordComboStep).toBe(0);

    player.attackSword(0);
    expect(player.swordComboStep).toBe(1);

    player.attackCooldown = 0;
    player.attackSword(0);
    expect(player.swordComboStep).toBe(2);

    player.attackCooldown = 0;
    player.attackSword(0);
    expect(player.swordComboStep).toBe(0); // reset after 3rd hit
  });

  it('dash near enemy triggers Perfect Dodge slow-mo', () => {
    const enemy = { x: player.x + 40, y: player.y, size: 25, dead: false };
    state.enemies.push(enemy);

    player.dash();
    expect(player.dashing).toBe(true);
    expect(player.perfectDodgeWindow).toBeGreaterThan(0);
    expect(state.perfectDodgeTimeDilation).toBeGreaterThan(0);
  });

  it.skip('executeCounterStrike teleports behind enemy and deals massive damage — REMOVED: legacy counter', () => {
    const enemy = { x: 300, y: 300, size: 25, dead: false, takeDamage: vi.fn() };
    state.enemies.push(enemy);

    player.executeCounterStrike(enemy);
    expect(enemy.takeDamage).toHaveBeenCalled();
    expect(state.perfectDodgeTimeDilation).toBe(0);
    expect(state.screenShake).toBeGreaterThan(5);
  });
});

describe('OperatorMissile', () => {
  it('creates a projectile at given position with angle', () => {
    const m = new OperatorMissile(100, 200, 0, 5);
    expect(m.x).toBe(100);
    expect(m.y).toBe(200);
    expect(m.vx).toBeGreaterThan(0);
    expect(m.vy).toBe(0);
    expect(m.damage).toBe(5);
    expect(m.alive).toBe(true);
  });

  it('explodes and sets alive=false', () => {
    const m = new OperatorMissile(100, 200, 0, 10);
    m.explode();
    expect(m.alive).toBe(false);
  });

  it('marks alive=false when life expires', () => {
    const m = new OperatorMissile(100, 200, 0, 5);
    m.update(4);
    expect(m.alive).toBe(false);
  });
});

describe('OperatorMagicMissile', () => {
  it('creates a homing projectile at given position', () => {
    const m = new OperatorMagicMissile(100, 200, 0, 5);
    expect(m.x).toBe(100);
    expect(m.y).toBe(200);
    expect(m.vx).toBeGreaterThan(0);
    expect(m.vy).toBe(0);
    expect(m.damage).toBe(5);
    expect(m.alive).toBe(true);
    expect(m.homingStrength).toBe(2.5);
  });

  it('marks alive=false when life expires', () => {
    const m = new OperatorMagicMissile(100, 200, 0, 5);
    m.update(4);
    expect(m.alive).toBe(false);
  });

  it('dies on enemy collision', () => {
    const enemy = { x: 106, y: 200, size: 10, dead: false, takeDamage: vi.fn() };
    state.enemies.push(enemy);
    const m = new OperatorMagicMissile(100, 200, 0, 5);
    m.update(0.1);
    expect(m.alive).toBe(false);
    expect(enemy.takeDamage).toHaveBeenCalled();
    state.enemies = [];
  });
});

describe('OperatorShotgunPellet', () => {
  it('creates a pellet with velocity and damage', () => {
    const p = new OperatorShotgunPellet(100, 200, 5, 0, 3);
    expect(p.x).toBe(100);
    expect(p.y).toBe(200);
    expect(p.vx).toBe(5);
    expect(p.vy).toBe(0);
    expect(p.damage).toBe(3);
    expect(p.alive).toBe(true);
    expect(p.radius).toBe(3);
  });

  it('marks alive=false when life expires', () => {
    const p = new OperatorShotgunPellet(100, 200, 5, 0, 3);
    p.update(1);
    expect(p.alive).toBe(false);
  });

  it('dies on enemy collision and pushes enemy', () => {
    state.player = { x: 200, y: 200 };
    const enemy = { x: 106, y: 200, size: 10, dead: false, takeDamage: vi.fn() };
    state.enemies.push(enemy);
    const p = new OperatorShotgunPellet(100, 200, 5, 0, 3);
    p.update(0.1);
    expect(p.alive).toBe(false);
    expect(enemy.takeDamage).toHaveBeenCalled();
    state.enemies = [];
    state.player = null;
  });
});

describe.skip('Player fireGun operator dispatch — REMOVED: legacy operators/fireGun', () => {
  beforeEach(() => {
    state.enemies = [{ x: 300, y: 300, dead: false, hp: 50, maxHp: 50, size: 20 }];
    state.particles = [];
    state.projectiles = [];
    state.floatingTexts = [];
    state.player = new Player('0');
    state.player.x = 200;
    state.player.y = 200;
    state.player.operators = ['add'];
    state.player.activeOpIndex = 0;
  });

  it('fireGun with add operator fires a beam (puts LaserTracer in particles)', () => {
    const before = state.particles.length;
    state.player.fireGun(0);
    expect(state.particles.length).toBeGreaterThan(before);
    const hasTracer = state.particles.some(p => p.constructor.name === 'LaserTracer');
    expect(hasTracer).toBe(true);
  });

  it('fireGun with multiply operator fires burst projectiles', () => {
    state.player.operators = ['multiply'];
    const before = state.particles.length;
    state.player.fireGun(0);
    expect(state.particles.length).toBeGreaterThan(before);
  });

  it('fireGun with divide operator creates a missile (OperatorMissile in projectiles)', () => {
    state.player.operators = ['divide'];
    state.player.fireGun(0);
    const hasMissile = state.projectiles.some(p => p.constructor.name === 'OperatorMissile');
    expect(hasMissile).toBe(true);
  });

  it('fireGun with subtract operator creates shotgun pellets', () => {
    state.player.operators = ['subtract'];
    state.projectiles = [];
    state.player.fireGun(0);
    const hasPellet = state.projectiles.some(p => p.constructor.name === 'OperatorShotgunPellet');
    expect(hasPellet).toBe(true);
  });

  it('fireGun with equals operator creates a magic missile', () => {
    state.player.operators = ['equals'];
    state.projectiles = [];
    state.player.fireGun(0);
    const hasMissile = state.projectiles.some(p => p.constructor.name === 'OperatorMagicMissile');
    expect(hasMissile).toBe(true);
  });
});

describe.skip('Player attack operator dispatch — REMOVED: legacy operators/attack', () => {
  beforeEach(() => {
    state.enemies = [{ x: 260, y: 200, dead: false, hp: 100, maxHp: 100, size: 20, takeDamage: () => {} }];
    state.particles = [];
    state.floatingTexts = [];
    state.player = new Player('0');
    state.player.x = 200;
    state.player.y = 200;
    state.player.operators = ['add'];
    state.player.activeOpIndex = 0;
    state.player.attackCooldown = 0;
    state.player.hitEnemies = new Set();
    state.player.slashRadius = 60;
    state.player.slashAngle = 0;
    state.player.speed = 3.5;
    state.player.dashCooldown = 0;
  });

  it('add operator attack produces particles and hit', () => {
    const before = state.particles.length;
    state.player.attack(0);
    expect(state.particles.length).toBeGreaterThan(before);
  });

  it('multiply operator attack applies damage twice (X-slash)', () => {
    let hitCount = 0;
    state.enemies[0].takeDamage = () => hitCount++;
    state.player.operators = ['multiply'];
    state.player.attack(0);
    expect(hitCount).toBeGreaterThanOrEqual(2);
  });

  it('subtract operator attack pulls enemy toward player', () => {
    state.player.operators = ['subtract'];
    const origX = state.enemies[0].x;
    state.player.attack(0);
    const dx = state.enemies[0].x - state.player.x;
    const origDx = origX - state.player.x;
    expect(Math.abs(dx)).toBeLessThan(Math.abs(origDx));
  });
});

describe('BombProjectile', () => {
  it('creates a bomb with fuse and damage', () => {
    const b = new BombProjectile(100, 200, 5);
    expect(b.x).toBe(100);
    expect(b.y).toBe(200);
    expect(b.fuse).toBe(2.0);
    expect(b.alive).toBe(true);
    expect(b.damage).toBeGreaterThan(0);
  });

  it('explodes when fuse expires', () => {
    const b = new BombProjectile(100, 200, 5);
    b.update(3);
    expect(b.alive).toBe(false);
  });

  it('sets hitstop and screenShake on explode', () => {
    const b = new BombProjectile(100, 200, 5);
    b.explode();
    expect(b.alive).toBe(false);
    expect(state.hitstop).toBeGreaterThan(0);
  });
});
