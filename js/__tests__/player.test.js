import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Player, CHARACTERS, isCharacterUnlocked } from '../player.js';
import { state } from '../state.js';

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

describe('Player Dual Weapons & Dodge Systems', () => {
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

  it('shootGun fires ranged laser beam and increments combo on hit', () => {
    const enemy = { x: player.x + 100, y: player.y, size: 25, dead: false, takeDamage: vi.fn() };
    state.enemies.push(enemy);

    const shot = player.shootGun(0); // 0 angle towards +x
    expect(shot).toBe(true);
    expect(player.gunCooldown).toBeGreaterThan(0);
    expect(enemy.takeDamage).toHaveBeenCalled();
    expect(state.combo).toBe(1);
  });

  it('attackSword advances 3-hit combo steps', () => {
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

  it('executeCounterStrike teleports behind enemy and deals massive damage', () => {
    const enemy = { x: 300, y: 300, size: 25, dead: false, takeDamage: vi.fn() };
    state.enemies.push(enemy);

    player.executeCounterStrike(enemy);
    expect(enemy.takeDamage).toHaveBeenCalled();
    expect(state.perfectDodgeTimeDilation).toBe(0);
    expect(state.screenShake).toBeGreaterThan(5);
  });
});
