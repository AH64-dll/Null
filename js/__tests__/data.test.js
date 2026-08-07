import { describe, it, expect } from 'vitest';
import { ENEMY_TYPES, ANOMALY_MODIFIERS, ENEMY_UNLOCK_WAVE, MATH_SYMBOLS, NUMBER_FONTS } from '../../data/enemies.js';
import { BARKS, LEDGER_FRAGMENTS, REST_FLAVOR, BOSS_ENCOUNTER_LINES, BOSS_DEFEAT_LINES, EPILOGUE_LINES, SHAKE_MAP } from '../../data/lore.js';
import { CHARACTERS, isCharacterUnlocked } from '../../data/characters.js';
import { DEFAULT_KEYS, KEY_LABELS } from '../../data/keys.js';
import { state } from '../../js/state.js';

describe('data/enemies.js', () => {
  it('exports 37 enemy types', () => {
    expect(ENEMY_TYPES).toHaveLength(37);
    const ids = ENEMY_TYPES.map(e => e.id);
    expect(ids).toContain('normal');
    expect(ids).toContain('fast');
    expect(ids).toContain('tank');
    expect(ids).toContain('shooter');
    expect(ids).toContain('splitter');
    expect(ids).toContain('fraction');
    expect(ids).toContain('negative');
    expect(ids).toContain('imaginary');
    expect(ids).toContain('prime');
    expect(ids).toContain('exponent');
    expect(ids).toContain('infinity');
    expect(ids).toContain('shield');
    expect(ids).toContain('dasher');
    expect(ids).toContain('bomber');
    expect(ids).toContain('voidcaller');
    expect(ids).toContain('explosive');
    expect(ids).toContain('elite');
    expect(ids).toContain('kMelee');
    expect(ids).toContain('kRanged');
    // W3 expansion (Task A)
    expect(ids).toContain('factorial');
    expect(ids).toContain('amicable');
    expect(ids).toContain('radix');
    expect(ids).toContain('lim');
    expect(ids).toContain('phi');
    expect(ids).toContain('pi');
    expect(ids).toContain('canceller');
    expect(ids).toContain('summation');
    // W8 tier-2 expansion (Task A)
    expect(ids).toContain('inverse');
    expect(ids).toContain('denominator');
    expect(ids).toContain('mirror');
    expect(ids).toContain('modulus');
    expect(ids).toContain('matrix');
    expect(ids).toContain('zero');
    expect(ids).toContain('epsilon');
    expect(ids).toContain('vector');
    expect(ids).toContain('plotter');
    expect(ids).toContain('tangent');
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

  it('exports unlock waves for 29 enemy types', () => {
    expect(Object.keys(ENEMY_UNLOCK_WAVE)).toHaveLength(29);
    expect(ENEMY_UNLOCK_WAVE.shield).toBe(3);
    expect(ENEMY_UNLOCK_WAVE.explosive).toBe(3);
    expect(ENEMY_UNLOCK_WAVE.fraction).toBe(5);
    expect(ENEMY_UNLOCK_WAVE.dasher).toBe(5);
    expect(ENEMY_UNLOCK_WAVE.negative).toBe(8);
    expect(ENEMY_UNLOCK_WAVE.bomber).toBe(6);
    expect(ENEMY_UNLOCK_WAVE.imaginary).toBe(10);
    expect(ENEMY_UNLOCK_WAVE.prime).toBe(12);
    expect(ENEMY_UNLOCK_WAVE.voidcaller).toBe(8);
    expect(ENEMY_UNLOCK_WAVE.exponent).toBe(15);
    expect(ENEMY_UNLOCK_WAVE.infinity).toBe(20);
    // W3 expansion (Task A)
    expect(ENEMY_UNLOCK_WAVE.factorial).toBe(13);
    expect(ENEMY_UNLOCK_WAVE.amicable).toBe(14);
    expect(ENEMY_UNLOCK_WAVE.radix).toBe(14);
    expect(ENEMY_UNLOCK_WAVE.lim).toBe(15);
    expect(ENEMY_UNLOCK_WAVE.phi).toBe(15);
    expect(ENEMY_UNLOCK_WAVE.pi).toBe(16);
    expect(ENEMY_UNLOCK_WAVE.canceller).toBe(16);
    expect(ENEMY_UNLOCK_WAVE.summation).toBe(17);
    // W8 tier-2 expansion (Task A) — spread across the 10-50 band
    expect(ENEMY_UNLOCK_WAVE.inverse).toBe(12);
    expect(ENEMY_UNLOCK_WAVE.denominator).toBe(14);
    expect(ENEMY_UNLOCK_WAVE.mirror).toBe(16);
    expect(ENEMY_UNLOCK_WAVE.modulus).toBe(18);
    expect(ENEMY_UNLOCK_WAVE.matrix).toBe(20);
    expect(ENEMY_UNLOCK_WAVE.zero).toBe(22);
    expect(ENEMY_UNLOCK_WAVE.epsilon).toBe(26);
    expect(ENEMY_UNLOCK_WAVE.vector).toBe(30);
    expect(ENEMY_UNLOCK_WAVE.plotter).toBe(36);
    expect(ENEMY_UNLOCK_WAVE.tangent).toBe(42);
  });

  it('exports at least 15 math symbols', () => {
    expect(MATH_SYMBOLS.length).toBeGreaterThanOrEqual(15);
  });

  it('exports 5 number fonts', () => {
    expect(NUMBER_FONTS).toHaveLength(5);
  });
});

describe('data/lore.js', () => {
  it('exports barks for all 23 types', () => {
    expect(Object.keys(BARKS)).toHaveLength(23);
    expect(BARKS.normal).toBeTypeOf('string');
    expect(BARKS.fast).toBeTypeOf('string');
    expect(BARKS.tank).toBeTypeOf('string');
    expect(BARKS.shooter).toBeTypeOf('string');
    expect(BARKS.splitter).toBeTypeOf('string');
    // W3 expansion (Task A)
    expect(BARKS.factorial).toBeTypeOf('string');
    expect(BARKS.amicable).toBeTypeOf('string');
    expect(BARKS.radix).toBeTypeOf('string');
    expect(BARKS.lim).toBeTypeOf('string');
    expect(BARKS.phi).toBeTypeOf('string');
    expect(BARKS.pi).toBeTypeOf('string');
    expect(BARKS.canceller).toBeTypeOf('string');
    expect(BARKS.summation).toBeTypeOf('string');
    // W8 tier-2 expansion (Task A)
    expect(BARKS.inverse).toBeTypeOf('string');
    expect(BARKS.denominator).toBeTypeOf('string');
    expect(BARKS.mirror).toBeTypeOf('string');
    expect(BARKS.modulus).toBeTypeOf('string');
    expect(BARKS.matrix).toBeTypeOf('string');
    expect(BARKS.zero).toBeTypeOf('string');
    expect(BARKS.epsilon).toBeTypeOf('string');
    expect(BARKS.vector).toBeTypeOf('string');
    expect(BARKS.plotter).toBeTypeOf('string');
    expect(BARKS.tangent).toBeTypeOf('string');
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

  it('exports boss encounter lines for waves 5-65', () => {
    expect(Object.keys(BOSS_ENCOUNTER_LINES)).toEqual(['5', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55', '60', '65']);
  });

  it('exports boss defeat lines for waves 5-65', () => {
    expect(Object.keys(BOSS_DEFEAT_LINES)).toEqual(['5', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55', '60', '65']);
  });

  it('exports 6 epilogue lines', () => {
    expect(EPILOGUE_LINES).toHaveLength(6);
  });

  it('exports shake map for every enemy type', async () => {
    const { ENEMY_TYPES } = await import('../../data/enemies.js');
    expect(Object.keys(SHAKE_MAP)).toHaveLength(ENEMY_TYPES.length);
    for (const t of ENEMY_TYPES) expect(SHAKE_MAP[t.id]).toBeGreaterThan(0);
    expect(SHAKE_MAP.tank).toBeGreaterThan(SHAKE_MAP.fast);
  });
});

describe('data/keys.js', () => {
  it('declares exactly the 12 gameplay actions', () => {
    expect(Object.keys(DEFAULT_KEYS)).toHaveLength(13); // 2026-08-07: +swapBack (E)
    for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
      expect(keys.length).toBeGreaterThan(0);
      for (const k of keys) expect(k).toBeTypeOf('string');
      expect(KEY_LABELS[action]).toBeTypeOf('string');
    }
  });

  it('binds sword to mouse3 with mouse2 fallback (roadmap: 3-step combo)', () => {
    expect(DEFAULT_KEYS.sword).toContain('mouse3');
    expect(DEFAULT_KEYS.sword).toContain('mouse2');
    expect(DEFAULT_KEYS.dash).toContain('shift');
    expect(DEFAULT_KEYS.blink).toContain(' ');
    expect(DEFAULT_KEYS.reel).toContain('r');
  });

  it('binds the wave-2 skills: special (! Burst) to q, divide (÷ Shot) to f', () => {
    expect(DEFAULT_KEYS.special).toEqual(['q']);
    expect(DEFAULT_KEYS.divide).toEqual(['f']);
    expect(KEY_LABELS.special).toBe('Special (! Burst)');
    expect(KEY_LABELS.divide).toBeTypeOf('string');
  });

  it('never binds the same key to two different actions', () => {
    const seen = new Map();
    for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
      for (const k of keys) {
        expect(seen.has(k)).toBe(false);
        seen.set(k, action);
      }
    }
  });
});

describe('data/characters.js', () => {
  // Wave 7 roster (Task A owns these entries): 7 base + 6 new = 13.
  const EXPECTED_IDS = ['0', '1', '-1', 'h', 'i', 'inf', 'fact', 'root', 'pi', 'intg', 'euler', 'phi', 'nan'];

  it('declares exactly the 13 roster characters with their contract fields', () => {
    expect(Object.keys(CHARACTERS)).toEqual(EXPECTED_IDS);
    for (const id of EXPECTED_IDS) {
      const ch = CHARACTERS[id];
      expect(ch.symbol).toBeTypeOf('string');
      expect(ch.name).toBeTypeOf('string');
      expect(ch.desc).toBeTypeOf('string');
      expect(ch.absorbMult).toBeTypeOf('number');
      expect(ch.startValue).toBeTypeOf('number');
      expect(ch.unlock).toBeTypeOf('string');
    }
  });

  it('flags are declared exactly where the roadmap says', () => {
    expect(CHARACTERS['-1'].doubleDmg).toBe(true);
    expect(CHARACTERS['-1'].valueHp).toBe(true);
    expect(CHARACTERS['h'].clone).toBe(true);
    expect(CHARACTERS['i'].phasing).toBe(true);
    expect(CHARACTERS['inf'].eternalCombo).toBe(true);
    expect(CHARACTERS['fact'].factorial).toBe(true);
    // Wave 7 (Task A): √2 Radical + π Pi carry their mechanic flags.
    expect(CHARACTERS['root'].rootRamp).toBe(true);
    expect(CHARACTERS['pi'].piWheel).toBe(true);
    expect(CHARACTERS['root'].doubleDmg).toBeUndefined();
    expect(CHARACTERS['root'].factorial).toBeUndefined();
    expect(CHARACTERS['pi'].rootRamp).toBeUndefined();
    expect(CHARACTERS['0'].doubleDmg).toBeUndefined();
    expect(CHARACTERS['0'].valueHp).toBeUndefined();
    expect(CHARACTERS['0'].clone).toBeUndefined();
    expect(CHARACTERS['0'].phasing).toBeUndefined();
    expect(CHARACTERS['1'].clone).toBeUndefined();
  });

  it('wave-2 characters carry their contract fields', () => {
    expect(CHARACTERS['inf'].symbol).toBe('∞');
    expect(CHARACTERS['inf'].maxHp).toBe(80);
    expect(CHARACTERS['inf'].absorbMult).toBe(0.9);
    expect(CHARACTERS['inf'].unlock).toBe('wave25');
    expect(CHARACTERS['fact'].symbol).toBe('F!');
    expect(CHARACTERS['fact'].absorbMult).toBe(1.1);
    expect(CHARACTERS['fact'].unlock).toBe('wave20');
  });

  it('wave-7 characters carry their contract fields', () => {
    expect(CHARACTERS['root'].symbol).toBe('√2');
    expect(CHARACTERS['root'].name).toBe('Radical');
    expect(CHARACTERS['root'].absorbMult).toBe(1);
    expect(CHARACTERS['root'].unlock).toBe('wave10');
    expect(CHARACTERS['pi'].symbol).toBe('π');
    expect(CHARACTERS['pi'].name).toBe('Pi');
    expect(CHARACTERS['pi'].absorbMult).toBe(0.6);
    expect(CHARACTERS['pi'].unlock).toBe('wave15');
    expect(CHARACTERS['intg'].unlock).toBe('wave15');
    expect(CHARACTERS['euler'].unlock).toBe('wave15');
    expect(CHARACTERS['phi'].unlock).toBe('wave20');
    expect(CHARACTERS['nan'].unlock).toBe('wave20');
  });

  it('unlock gates match the roadmap (wave5/wave10/wave15/wave20/wave25/allFragments)', () => {
    expect(CHARACTERS['1'].unlock).toBe('wave5');
    expect(CHARACTERS['-1'].unlock).toBe('wave10');
    expect(CHARACTERS['root'].unlock).toBe('wave10');
    expect(CHARACTERS['pi'].unlock).toBe('wave15');
    expect(CHARACTERS['h'].unlock).toBe('wave20');
    expect(CHARACTERS['fact'].unlock).toBe('wave20');
    expect(CHARACTERS['inf'].unlock).toBe('wave25');
    expect(CHARACTERS['i'].unlock).toBe('allFragments');
  });

  it('isCharacterUnlocked respects state.bestWave gates', () => {
    state.bestWave = 0;
    expect(isCharacterUnlocked('0')).toBe(true);
    expect(isCharacterUnlocked('1')).toBe(false);
    expect(isCharacterUnlocked('-1')).toBe(false);
    expect(isCharacterUnlocked('root')).toBe(false);
    expect(isCharacterUnlocked('pi')).toBe(false);
    expect(isCharacterUnlocked('h')).toBe(false);
    expect(isCharacterUnlocked('fact')).toBe(false);
    expect(isCharacterUnlocked('inf')).toBe(false);
    state.bestWave = 5;
    expect(isCharacterUnlocked('1')).toBe(true);
    expect(isCharacterUnlocked('-1')).toBe(false);
    expect(isCharacterUnlocked('root')).toBe(false);
    state.bestWave = 10;
    expect(isCharacterUnlocked('-1')).toBe(true);
    expect(isCharacterUnlocked('root')).toBe(true);
    expect(isCharacterUnlocked('pi')).toBe(false);
    expect(isCharacterUnlocked('h')).toBe(false);
    state.bestWave = 15;
    expect(isCharacterUnlocked('pi')).toBe(true);
    expect(isCharacterUnlocked('h')).toBe(false);
    state.bestWave = 20;
    expect(isCharacterUnlocked('h')).toBe(true);
    expect(isCharacterUnlocked('fact')).toBe(true);
    expect(isCharacterUnlocked('inf')).toBe(false);
    state.bestWave = 25;
    expect(isCharacterUnlocked('inf')).toBe(true);
    state.bestWave = 0;
  });

  it('isCharacterUnlocked never throws when localStorage is unavailable', () => {
    const origGet = window.localStorage.getItem;
    window.localStorage.getItem = () => { throw new Error('denied'); };
    try {
      state.bestWave = 20;
      expect(isCharacterUnlocked('0')).toBe(true);
      expect(() => isCharacterUnlocked('i')).not.toThrow();
      expect(isCharacterUnlocked('i')).toBe(false);
      expect(() => isCharacterUnlocked('h')).not.toThrow();
    } finally {
      window.localStorage.getItem = origGet;
      state.bestWave = 0;
    }
  });
});
