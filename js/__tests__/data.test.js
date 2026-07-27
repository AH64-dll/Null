import { describe, it, expect } from 'vitest';
import { OPERATORS } from '../../data/operators.js';
import { ENEMY_TYPES, ANOMALY_MODIFIERS, ENEMY_UNLOCK_WAVE, MATH_SYMBOLS, NUMBER_FONTS } from '../../data/enemies.js';
import { RELICS, CHOICE_POOL, SPECIALIZATION_TREES } from '../../data/relics.js';
import { BARKS, LEDGER_FRAGMENTS, REST_FLAVOR, BOSS_ENCOUNTER_LINES, BOSS_DEFEAT_LINES, EPILOGUE_LINES, SHAKE_MAP } from '../../data/lore.js';

describe('data/operators.js', () => {
  const expected = ['add', 'subtract', 'multiply', 'divide', 'equals'];

  it('exports all 5 operators', () => {
    expect(Object.keys(OPERATORS)).toEqual(expected);
  });

  it.each(expected)('operator %s has required fields', (key) => {
    const op = OPERATORS[key];
    expect(op).toBeDefined();
    expect(op.symbol).toBeDefined();
    expect(op.name).toBeDefined();
    expect(op.desc).toBeDefined();
    expect(op.cooldown).toBeTypeOf('number');
  });

  it('multiply has dmgScale', () => {
    expect(OPERATORS.multiply.dmgScale).toBeTypeOf('number');
  });

  it('equals has parryWindowMs', () => {
    expect(OPERATORS.equals.parryWindowMs).toBeTypeOf('number');
  });

  it.each(expected)('operator %s has gunType and weaponDesc', (key) => {
    const op = OPERATORS[key];
    expect(op.gunType).toBeTypeOf('string');
    expect(op.weaponDesc).toBeTypeOf('string');
  });

  it('has valid gunType values', () => {
    const valid = ['beam', 'shotgun', 'burst', 'missile', 'magic'];
    Object.values(OPERATORS).forEach(op => {
      expect(valid).toContain(op.gunType);
    });
  });
});

describe('data/enemies.js', () => {
  it('exports 13 base enemy types', () => {
    expect(ENEMY_TYPES).toHaveLength(13);
    const ids = ENEMY_TYPES.map(e => e.id);
    expect(ids).toContain('normal');
    expect(ids).toContain('fast');
    expect(ids).toContain('tank');
    expect(ids).toContain('shooter');
    expect(ids).toContain('splitter');
    expect(ids).toContain('shield');
    expect(ids).toContain('dasher');
    expect(ids).toContain('bomber');
    expect(ids).toContain('voidcaller');
    expect(ids).toContain('explosive');
    expect(ids).toContain('elite');
    expect(ids).toContain('kMelee');
    expect(ids).toContain('kRanged');
  });

  it.each(ENEMY_TYPES)('enemy $id has required numeric fields', (enemy) => {
    expect(enemy.weight).toBeTypeOf('number');
    expect(enemy.hpMult).toBeTypeOf('number');
    expect(enemy.hpFlat).toBeTypeOf('number');
    expect(enemy.speedMin).toBeTypeOf('number');
    expect(enemy.speedScale).toBeTypeOf('number');
    expect(enemy.speedCap).toBeTypeOf('number');
    expect(enemy.sizeBase).toBeTypeOf('number');
    expect(enemy.dmgMult).toBeTypeOf('number');
  });

  it('shooter has shootInterval and preferredDistMin', () => {
    const shooter = ENEMY_TYPES.find(e => e.id === 'shooter');
    expect(shooter.shootInterval).toBeTypeOf('number');
    expect(shooter.preferredDistMin).toBeTypeOf('number');
  });

  it('exports 4 anomaly modifiers', () => {
    expect(ANOMALY_MODIFIERS).toHaveLength(4);
    expect(ANOMALY_MODIFIERS).toContain('recursive');
    expect(ANOMALY_MODIFIERS).toContain('irrational');
    expect(ANOMALY_MODIFIERS).toContain('complex');
    expect(ANOMALY_MODIFIERS).toContain('primeTouched');
  });

  it('exports unlock waves for 9 enemy types', () => {
    expect(Object.keys(ENEMY_UNLOCK_WAVE)).toHaveLength(9);
    expect(ENEMY_UNLOCK_WAVE.fraction).toBe(5);
    expect(ENEMY_UNLOCK_WAVE.dasher).toBe(6);
    expect(ENEMY_UNLOCK_WAVE.negative).toBe(8);
    expect(ENEMY_UNLOCK_WAVE.bomber).toBe(9);
    expect(ENEMY_UNLOCK_WAVE.imaginary).toBe(10);
    expect(ENEMY_UNLOCK_WAVE.prime).toBe(12);
    expect(ENEMY_UNLOCK_WAVE.voidcaller).toBe(14);
    expect(ENEMY_UNLOCK_WAVE.exponent).toBe(15);
    expect(ENEMY_UNLOCK_WAVE.infinity).toBe(20);
  });

  it('exports at least 15 math symbols', () => {
    expect(MATH_SYMBOLS.length).toBeGreaterThanOrEqual(15);
  });

  it('exports 5 number fonts', () => {
    expect(NUMBER_FONTS).toHaveLength(5);
  });
});

describe('data/relics.js', () => {
  const expected = ['ricochet', 'momentum', 'leastCommonMult', 'afterimage',
    'operatorEcho', 'carriedRemainder', 'nullSet', 'contradictionResolved',
    'offByOne', 'emptySet'];

  it('exports all 10 relics', () => {
    expect(Object.keys(RELICS)).toEqual(expected);
  });

  it.each(expected)('relic %s has symbol, name, desc', (key) => {
    const r = RELICS[key];
    expect(r.symbol).toBeTypeOf('string');
    expect(r.name).toBeTypeOf('string');
    expect(r.desc).toBeTypeOf('string');
  });

  it('exports CHOICE_POOL with build-defining picks', () => {
    expect(CHOICE_POOL).toHaveLength(16);
    const types = CHOICE_POOL.map(c => c.type);
    expect(types).toContain('magnitude');
    expect(types).toContain('velocity');
    expect(types).toContain('tempo');
    expect(types).toContain('relic');
    expect(types).toContain('lifesteal');
    expect(types).toContain('gunSplit');
    expect(types).toContain('comboShield');
    expect(types).toContain('dashTrail');
    expect(types).toContain('reaperBomb');
    expect(types).toContain('gunnerRapid');
    expect(types).toContain('phantomIframe');
    expect(types).toContain('mageValue');
  });

  it('tree-exclusive upgrades are gated by reqTree', () => {
    const reaper = CHOICE_POOL.filter(c => c.reqTree === 'reaper');
    expect(reaper.length).toBeGreaterThan(0);
    expect(reaper.every(c => c.reqTree === 'reaper')).toBe(true);
  });

  it('exports 4 specialization trees', () => {
    expect(Object.keys(SPECIALIZATION_TREES)).toEqual(['reaper', 'gunner', 'phantom', 'battlemage']);
  });

  it.each(CHOICE_POOL)('choice $type has label, symbol, desc', (c) => {
    expect(c.label).toBeTypeOf('string');
    expect(c.symbol).toBeTypeOf('string');
    expect(c.desc).toBeTypeOf('string');
  });
});

describe('data/lore.js', () => {
  it('exports barks for all 5 base types', () => {
    expect(Object.keys(BARKS)).toHaveLength(5);
    expect(BARKS.normal).toBeTypeOf('string');
    expect(BARKS.fast).toBeTypeOf('string');
    expect(BARKS.tank).toBeTypeOf('string');
    expect(BARKS.shooter).toBeTypeOf('string');
    expect(BARKS.splitter).toBeTypeOf('string');
  });

  it('exports 20 ledger fragments', () => {
    expect(LEDGER_FRAGMENTS).toHaveLength(20);
    LEDGER_FRAGMENTS.forEach(f => {
      expect(f.id).toMatch(/^f\d{2}$/);
      expect(f.title).toBeTypeOf('string');
      expect(f.text).toBeTypeOf('string');
    });
  });

  it('exports REST_FLAVOR descending by min value', () => {
    expect(REST_FLAVOR).toHaveLength(5);
    for (let i = 0; i < REST_FLAVOR.length - 1; i++) {
      expect(REST_FLAVOR[i].min).toBeGreaterThan(REST_FLAVOR[i + 1].min);
    }
  });

  it('exports boss encounter lines for waves 5,10,15,20,25', () => {
    expect(Object.keys(BOSS_ENCOUNTER_LINES)).toEqual(['5', '10', '15', '20', '25']);
  });

  it('exports boss defeat lines for waves 5,10,15,20,25', () => {
    expect(Object.keys(BOSS_DEFEAT_LINES)).toEqual(['5', '10', '15', '20', '25']);
  });

  it('exports 6 epilogue lines', () => {
    expect(EPILOGUE_LINES).toHaveLength(6);
  });

  it('exports shake map for 5 types', () => {
    expect(Object.keys(SHAKE_MAP)).toHaveLength(5);
    expect(SHAKE_MAP.tank).toBeGreaterThan(SHAKE_MAP.fast);
  });
});
