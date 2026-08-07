import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { state } from '../state.js';
import { Player } from '../player.js';
import { hooks } from '../hooks.js';
import { Enemy } from '../enemy.js';
import { ENEMY_TYPES, ENEMY_UNLOCK_WAVE } from '../../data/enemies.js';
import { MAX_ENEMIES_HARD_CAP } from '../enemy-utils.js';

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Wave progression', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 0;
    state.waveState = 'idle';
    state.bossActive = false;
    state.gameRunning = true;
    state.modifiers = [];
    state.eventType = null;
    localStorage.clear();
  });

  it('starts at wave 0 idle', () => {
    expect(state.wave).toBe(0);
    expect(state.waveState).toBe('idle');
  });

  it('startWave increments wave and sets state to active', async () => {
    const { startWave } = await import('../wave.js');
    startWave();
    expect(state.wave).toBe(1);
    expect(state.waveState).toBe('active');
    expect(state.waveSpawnCount).toBe(0);
  });

  it('boss lifecycle: spawn → phase 2 → death → reward → wave clear', async () => {
    const { startWave } = await import('../wave.js');
    for (let i = 0; i < 5; i++) {
      state.wave = i;
      startWave();
    }
    expect(state.wave).toBe(5);

    // spawn
    const boss = state.enemies.find(e => e.constructor.name === 'Boss');
    expect(boss).toBeDefined();
    expect(state.bossActive).toBe(true);
    expect(state.waveSpawnCount).toBe(999); // boss wave blocks regular spawns

    // phase 2 below 50% HP
    const p = state.player;
    p.x = boss.x + 400; // far: closing burst should engage, not idle
    p.y = boss.y;
    boss.hp = Math.floor(boss.maxHp * 0.4);
    for (let i = 0; i < 90; i++) boss.update(1 / 60);
    expect(boss.phase).toBe(2);

    // death → reward granted exactly once
    const valueBefore = p.value;
    const scoreBefore = state.score;
    const killsBefore = state.kills;
    boss.takeDamage(99999, p);
    expect(boss.dying || boss.dead).toBe(true);
    expect(p.value).toBeGreaterThan(valueBefore);
    expect(state.score).toBeGreaterThan(scoreBefore);
    expect(state.kills).toBe(killsBefore + 1);
    boss.takeDamage(99999, p); // no double reward on a dead/dying boss
    expect(state.kills).toBe(killsBefore + 1);

    for (let i = 0; i < 60 && !boss.dead; i++) boss.update(1 / 60);
    expect(boss.dead).toBe(true);
    expect(boss.update(1 / 60)).toBe(false); // leaves play → wave-clear check passes

    // wave clear
    expect(state.bossActive).toBe(false);
    expect(state.enemies.some(e => !e.dead)).toBe(false);
  });

  it('endWave sets rest state and resets wave timer', async () => {
    const { endWave } = await import('../wave.js');
    state.wave = 3;
    endWave();
    expect(state.waveState).toBe('rest');
    expect(state.waveTimer).toBe(0);
  });

  it('rest lasts exactly restDuration — the 2s bar matches reality', async () => {
    const { update } = await import('../main.js');
    state.waveState = 'rest';
    state.waveTimer = 0;
    update(1.9);
    expect(state.waveState).toBe('rest');
    expect(state.restDuration).toBe(2);
    update(0.3);
    expect(state.waveState).toBe('active');
  });
});

describe('Wave hooks: waveStart / waveClear', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 0;
    state.waveState = 'idle';
    state.bossActive = false;
    state.gameRunning = true;
    state.modifiers = [];
    state.eventType = null;
    hooks._l = {};
  });

  it('startWave emits waveStart with the new wave number', async () => {
    const { startWave } = await import('../wave.js');
    const spy = vi.spyOn(hooks, 'emit');
    startWave();
    expect(spy).toHaveBeenCalledWith('waveStart', 1);
    spy.mockRestore();
  });

  it('endWave emits waveClear with the cleared wave number', async () => {
    const { endWave } = await import('../wave.js');
    const spy = vi.spyOn(hooks, 'emit');
    state.wave = 3;
    endWave();
    expect(spy).toHaveBeenCalledWith('waveClear', 3);
    spy.mockRestore();
  });

  it('waveStart listeners receive the wave number via on()', async () => {
    const { startWave } = await import('../wave.js');
    const listener = vi.fn();
    hooks.on('waveStart', listener);
    startWave();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(1);
    hooks.off('waveStart', listener);
  });
});

describe('Task B: amicable pairing (spawnEnemy)', () => {
  // Stand-in entry so pairing can be exercised before Task A lands the real
  // 'amicable' type (data/enemies.js). When A lands, this patch is a no-op
  // and the tests run against the real definition.
  const AMICABLE_DEF = {
    id: 'amicable', class: 'standard', weight: 0.5,
    hpMult: 2.5, hpFlat: 6, speedMin: 0.65, speedScale: 0.026, speedCap: 1.95,
    sizeBase: 25, sizeScale: 0.5, sizeCap: 30, dmgMult: 0.3,
  };
  let patchedAmicable = false;

  function ensureAmicableType() {
    if (!ENEMY_TYPES.some(t => t.id === 'amicable')) {
      ENEMY_TYPES.push(AMICABLE_DEF);
      ENEMY_UNLOCK_WAVE.amicable = 14;
      patchedAmicable = true;
    }
  }

  function restoreAmicableType() {
    if (patchedAmicable) {
      const i = ENEMY_TYPES.findIndex(t => t.id === 'amicable');
      if (i >= 0) ENEMY_TYPES.splice(i, 1);
      delete ENEMY_UNLOCK_WAVE.amicable;
      patchedAmicable = false;
    }
  }

  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 14;
    state.waveState = 'active';
    state.bossActive = false;
    state.gameRunning = true;
    state.modifiers = [];
    state.eventType = null;
    state.difficulty = 20;
    localStorage.clear();
  });
  afterEach(() => {
    restoreAmicableType();
    window.rng = undefined;
  });

  it('amicable roll spawns both members: shared pairId + pairPartner refs', async () => {
    ensureAmicableType();
    state.modifiers = [{ id: 'twin-test', forcedTypes: ['amicable'] }];
    window.rng = () => 0.5;
    const { spawnEnemy } = await import('../wave.js');
    spawnEnemy();

    expect(state.enemies.length).toBe(2);
    const [a, b] = state.enemies;
    expect(a).toBeInstanceOf(Enemy);
    expect(b).toBeInstanceOf(Enemy);
    expect(a.type).toBe('amicable');
    expect(b.type).toBe('amicable');
    expect(a.pairId).toBe(b.pairId);
    expect(a.pairId).toBeGreaterThan(0);
    expect(a.pairPartner).toBe(b);
    expect(b.pairPartner).toBe(a);
    expect(a.value).toBe(b.value);
    expect(a.x).toBe(b.x);
    expect(a.y).toBe(b.y);
  });

  it('pairs get unique pairIds across spawns', async () => {
    ensureAmicableType();
    state.modifiers = [{ id: 'twin-test', forcedTypes: ['amicable'] }];
    window.rng = () => 0.5;
    const { spawnEnemy } = await import('../wave.js');
    spawnEnemy();
    spawnEnemy();
    const ids = [state.enemies[0], state.enemies[1], state.enemies[2], state.enemies[3]].map(e => e.pairId);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).toBe(ids[3]);
    expect(ids[0]).not.toBe(ids[2]);
  });

  it('pairing respects the hard cap: partner skipped when one slot remains', async () => {
    ensureAmicableType();
    state.modifiers = [{ id: 'twin-test', forcedTypes: ['amicable'] }];
    window.rng = () => 0.5;
    state.enemies = Array.from({ length: MAX_ENEMIES_HARD_CAP - 1 }, () => ({ dummy: true }));
    const { spawnEnemy } = await import('../wave.js');
    spawnEnemy();

    expect(state.enemies.length).toBe(MAX_ENEMIES_HARD_CAP);
    const amicables = state.enemies.filter(e => e.type === 'amicable');
    expect(amicables.length).toBe(1);
    expect(amicables[0].pairPartner).toBeNull(); // A's constructor default — no partner spawned
  });
});

describe('Task B: event waves (fibonacci / primeLockdown / division)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 0;
    state.waveState = 'idle';
    state.bossActive = false;
    state.gameRunning = true;
    state.modifiers = [];
    state.eventType = null;
    state.difficulty = 1;
    localStorage.clear();
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('rolls no rng below wave 8 and exactly one gate call when it fails', async () => {
    const { startWave } = await import('../wave.js');
    let calls = 0;
    window.rng = () => { calls++; return 0.9; };
    state.wave = 6;
    startWave(); // wave 7 — below eligibility: no rng consumed
    expect(state.eventType).toBe(null);
    expect(calls).toBe(0);
    state.wave = 7;
    startWave(); // wave 8 — gate fails (0.9 >= 0.25): exactly one rng call
    expect(state.eventType).toBe(null);
    expect(calls).toBe(1);
  });

  it('eligibility: full EVENT_ELIGIBILITY table applies from wave 8 (2026-08-07)', async () => {
    const { startWave, EVENT_ELIGIBILITY } = await import('../wave.js');
    // The W8 expansion's event types must be reachable in a normal run —
    // previously the picker restricted waves <25 to fibonacci/primeLockdown/
    // division, so limit/zeroHour/goldenRatio/mirrorDim/drift/inverseSummer
    // never appeared in the campaign (endless-only).
    const eligibleAt = (wave) =>
      Object.keys(EVENT_ELIGIBILITY).filter(id => wave >= EVENT_ELIGIBILITY[id]);
    expect(eligibleAt(8)).toEqual(['fibonacci', 'limit', 'zeroHour', 'goldenRatio']);
    expect(eligibleAt(12)).toEqual(['fibonacci', 'primeLockdown', 'limit', 'zeroHour', 'goldenRatio', 'mirrorDim', 'drift']);
    expect(eligibleAt(14)).toEqual(['fibonacci', 'primeLockdown', 'division', 'limit', 'zeroHour', 'goldenRatio', 'mirrorDim', 'drift', 'inverseSummer']);
    expect(eligibleAt(25)).toEqual(Object.keys(EVENT_ELIGIBILITY));

    // Picker honors the table: with the gate passing, the LAST eligible id is
    // reachable at each wave (pick = 0.99 lands on the last entry).
    const rollAt = (wave, pick) => {
      let calls = 0;
      window.rng = () => (calls++ === 0 ? 0.1 : pick);
      state.wave = wave - 1;
      state.eventType = null;
      startWave();
      return state.eventType;
    };
    expect(rollAt(8, 0.99)).toBe('goldenRatio');       // last of 4 at w8
    expect(rollAt(12, 0.99)).toBe('drift');            // last of 7 at w12
    expect(rollAt(14, 0.99)).toBe('inverseSummer');    // last of 9 at w14
    expect(rollAt(25, 0.99)).toBe('ledgerW25');        // all 10 at w25
  });

  it('event roll is deterministic: same seed → identical eventType over 30 waves', async () => {
    const { startWave } = await import('../wave.js');
    const run = () => {
      const events = [];
      state.wave = 0;
      for (let i = 0; i < 30; i++) {
        startWave();
        events.push(state.eventType);
      }
      return events;
    };
    window.rng = mulberry32(20260801);
    const a = run();
    window.rng = mulberry32(20260801);
    const b = run();
    expect(a).toEqual(b);
    expect(a.slice(0, 7)).toEqual([null, null, null, null, null, null, null]);
    expect(a.slice(7)).toContain('fibonacci'); // w8+ can fire at all
  });

  it('FIBONACCI event draws values from the fib sequence (±2 spread)', async () => {
    state.eventType = 'fibonacci';
    state.wave = 8;
    state.difficulty = 100;
    window.rng = mulberry32(42);
    const { spawnEnemy, FIB_SEQUENCE } = await import('../wave.js');
    for (let i = 0; i < 60; i++) spawnEnemy();
    expect(state.enemies.length).toBe(60);
    for (const e of state.enemies) {
      expect(FIB_SEQUENCE.some(f => Math.abs(e.value - f) <= 2)).toBe(true);
    }
  });

  it('FIBONACCI with pinned rng: value drawn from the sequence, not difficulty', async () => {
    state.eventType = 'fibonacci';
    state.wave = 8;
    state.difficulty = 100; // difficulty roll would give ~100; fib must not
    window.rng = () => 0.5;
    const { spawnEnemy } = await import('../wave.js');
    spawnEnemy();
    const e = state.enemies[0];
    expect(e.value).toBe(8); // FIB_SEQUENCE[5] + randInt(-2,2) with rng 0.5
    expect(e.value).toBeLessThan(15);
  });

  it('DIVISION event spawns 2 half-value children via the standard constructor', async () => {
    state.eventType = 'division';
    state.wave = 14;
    state.difficulty = 20;
    window.rng = () => 0.5;
    const { spawnEnemy } = await import('../wave.js');
    spawnEnemy();

    expect(state.enemies.length).toBeGreaterThanOrEqual(2);
    const children = state.enemies.slice(0, 2);
    for (const c of children) {
      expect(c).toBeInstanceOf(Enemy);
      expect(c.value).toBe(10); // Math.max(1, floor(20 / 2))
      expect(c.hp).toBe(c.maxHp);
      expect(c.hp).toBeGreaterThan(0);
    }
    expect(children[0].hp).toBe(children[1].hp);
  });

  it('DIVISION event respects the hard cap (second child skipped when full)', async () => {
    state.eventType = 'division';
    state.wave = 14;
    state.difficulty = 20;
    window.rng = () => 0.5;
    state.enemies = Array.from({ length: MAX_ENEMIES_HARD_CAP - 1 }, () => ({ dummy: true }));
    const { spawnEnemy } = await import('../wave.js');
    spawnEnemy();

    expect(state.enemies.length).toBe(MAX_ENEMIES_HARD_CAP);
    const real = state.enemies.filter(e => e instanceof Enemy);
    expect(real.length).toBe(1);
    expect(real[0].value).toBe(10);
  });

  it('non-event waves spawn exactly one enemy per spawnEnemy', async () => {
    state.eventType = null;
    state.wave = 14;
    state.difficulty = 20;
    state.modifiers = [{ id: 'plain', forcedTypes: ['normal'] }];
    window.rng = () => 0.5;
    const { spawnEnemy } = await import('../wave.js');
    spawnEnemy();
    expect(state.enemies.length).toBe(1);
    expect(state.enemies[0].type).toBe('normal');
  });
});

describe('Task A: data/theorems.js (definitions)', () => {
  it('declares exactly the 10 theorems with the contract fields', async () => {
    const { THEOREMS } = await import('../../data/theorems.js');
    expect(THEOREMS).toHaveLength(10);
    const ids = THEOREMS.map((t) => t.id);
    expect(ids).toEqual([
      'primeDirective', 'gravityWells', 'valueEqualsHp', 'binaryWorld',
      'fibonacciHorde', 'noRest', 'underflow', 'recursion', 'zeroPickups', 'division'
    ]);
    for (const t of THEOREMS) {
      expect(t.name).toBeTypeOf('string');
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.desc).toBeTypeOf('string');
      expect(t.desc.length).toBeGreaterThan(0);
      expect(t.scoreMult).toBe(0.15);
    }
    expect(new Set(ids).size).toBe(10); // unique ids
  });

  it('getTheorem resolves ids; theoremMult stacks multiplicatively and ignores unknown ids', async () => {
    const { getTheorem, theoremMult } = await import('../../data/theorems.js');
    expect(getTheorem('noRest').name).toBe('No Rest');
    expect(getTheorem('nope')).toBeNull();
    expect(theoremMult([])).toBe(1);
    expect(theoremMult(['noRest'])).toBe(1.15);
    expect(theoremMult(['noRest', 'division'])).toBeCloseTo(1.15 * 1.15, 10);
    expect(theoremMult(['noRest', 'doesNotExist'])).toBe(1.15);
    expect(theoremMult(null)).toBe(1);
  });
});

describe('Task A: theorems on spawnEnemy (binaryWorld / primeDirective pool)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 8;
    state.waveState = 'active';
    state.bossActive = false;
    state.gameRunning = true;
    state.modifiers = [];
    state.eventType = null;
    state.theorems = [];
    state.difficulty = 25;
    localStorage.clear();
  });
  afterEach(() => {
    window.rng = undefined;
  });

  const isPow2 = (v) => v > 0 && (v & (v - 1)) === 0;

  it('binaryWorld snaps every spawned value to a power of 2 (seeded)', async () => {
    state.theorems = ['binaryWorld'];
    window.rng = mulberry32(1337);
    const { spawnEnemy } = await import('../wave.js');
    for (let i = 0; i < 60; i++) spawnEnemy();
    expect(state.enemies.length).toBe(60);
    for (const e of state.enemies) {
      expect(isPow2(e.value)).toBe(true);
      expect(e.value).toBeGreaterThan(0);
    }
  });

  it('binaryWorld snaps 3→4, 5→4, 6→8 via the pure helper', async () => {
    const { nearestPowerOf2 } = await import('../wave.js');
    expect(nearestPowerOf2(3)).toBe(4);
    expect(nearestPowerOf2(5)).toBe(4);
    expect(nearestPowerOf2(6)).toBe(8);
    expect(nearestPowerOf2(7)).toBe(8);
    expect(nearestPowerOf2(1)).toBe(1);
    expect(nearestPowerOf2(0)).toBe(1);
  });

  it('binaryWorld is deterministic: same seed → identical snapped value stream', async () => {
    const { spawnEnemy } = await import('../wave.js');
    const run = () => {
      state.enemies = [];
      state.theorems = ['binaryWorld'];
      window.rng = mulberry32(99);
      for (let i = 0; i < 20; i++) spawnEnemy();
      return state.enemies.map((e) => e.value);
    };
    expect(run()).toEqual(run());
  });

  it('no theorem → values unsnapped (byte-identical baseline)', async () => {
    state.theorems = [];
    window.rng = mulberry32(55);
    const { spawnEnemy, nearestPowerOf2 } = await import('../wave.js');
    for (let i = 0; i < 30; i++) spawnEnemy();
    expect(state.enemies.some((e) => e.value !== nearestPowerOf2(e.value))).toBe(true);
  });
  it('primeDirective theorem: pool 100% prime even with elite-roll bait', async () => {
    state.theorems = ['primeDirective'];
    state.kills = 30;
    window.rng = () => 0.3;
    const { spawnEnemy } = await import('../wave.js');
    for (let i = 0; i < 25; i++) spawnEnemy();
    expect(state.enemies.length).toBe(25);
    for (const e of state.enemies) expect(e.type).toBe('prime');
  });
});

describe('Task A: noRest theorem (endWave chaining)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 3;
    state.waveState = 'active';
    state.bossActive = false;
    state.gameRunning = true;
    state.modifiers = [];
    state.eventType = null;
    state.theorems = [];
    state.restDuration = 2;
    localStorage.clear();
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('endWave with noRest zeroes restDuration and pre-arms the instant chain', async () => {
    const { endWave, startWave } = await import('../wave.js');
    state.theorems = ['noRest'];
    endWave();
    expect(state.restDuration).toBe(0);
    expect(state.waveTimer).toBeGreaterThan(2); // next update() chains instantly
    expect(state.waveState).toBe('rest'); // transition still owned by main.js
  });

  it('noRest chains the next wave on the following frame (no 2s wait)', async () => {
    const { endWave } = await import('../wave.js');
    const { update } = await import('../main.js');
    state.theorems = ['noRest'];
    endWave();
    expect(state.wave).toBe(3);
    update(0.05); // one frame
    expect(state.waveState).toBe('active');
    expect(state.wave).toBe(4);
  });

  it('noRest keeps the wave-25 win boundary intact (epilogue sees wave 25)', async () => {
    const { update } = await import('../main.js');
    state.wave = 25;
    state.waveState = 'active';
    state.waveSpawnCount = 999;
    state.maxEnemies = 10;
    state.enemies = [];
    state.bossActive = false;
    state.theorems = ['noRest'];
    state.gameMode = 'normal';
    state.epilogueShown = false;
    update(0.05); // wave-clear → endWave (noRest) → win check fires
    expect(state.wave).toBe(25); // the win freezes the world before the chain
    expect(state.gameOver).toBe(true);
  });

  it('without noRest, endWave keeps restDuration 2 and a 2s rest', async () => {
    const { endWave } = await import('../wave.js');
    state.theorems = [];
    endWave();
    expect(state.restDuration).toBe(2);
    expect(state.waveTimer).toBe(0);
  });
});

describe('Task A: BOSS GAUNTLET sequencing (wave.js)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 5;
    state.waveState = 'idle';
    state.bossActive = false;
    state.gameRunning = true;
    state.modifiers = [];
    state.eventType = null;
    state.gameMode = 'gauntlet';
    state.theorems = [];
    state.gauntletIndex = 0;
    state.restDuration = 2;
    localStorage.clear();
  });
  afterEach(() => {
    window.rng = undefined;
    state.gameMode = 'normal';
    state.gauntletIndex = 0;
  });

  it('spawnBoss rotates identities 5→10→15→20→25→5… via gauntletIndex', async () => {
    const { spawnBoss } = await import('../wave.js');
    const seen = [];
    for (let i = 0; i < 6; i++) {
      state.enemies = [];
      spawnBoss();
      const boss = state.enemies.find((e) => e.constructor.name === 'Boss');
      seen.push(boss.identity.symbol);
      expect(boss.wave).toBe([5, 10, 15, 20, 25, 5][i]); // identity wave on the Boss
    }
    expect(seen).toEqual(['+', '−', '×', '÷', '?', '+']);
    expect(state.gauntletIndex).toBe(1); // wrapped back to the second entry
  });

  it('startWave in gauntlet keeps the wave number fixed and spawns a boss', async () => {
    const { startWave } = await import('../wave.js');
    startWave();
    expect(state.wave).toBe(5); // no wave scaling in the gauntlet
    expect(state.waveState).toBe('active');
    const boss = state.enemies.find((e) => e.constructor.name === 'Boss');
    expect(boss).toBeDefined();
    expect(boss.identity.symbol).toBe('+'); // gauntletIndex 0
    expect(state.gauntletIndex).toBe(1);
    expect(state.waveSpawnCount).toBe(999); // no fodder in the gauntlet
  });

  it('endWave sets an 8s inter-boss rest in gauntlet; noRest overrides to instant', async () => {
    const { endWave } = await import('../wave.js');
    state.theorems = [];
    endWave();
    expect(state.restDuration).toBe(8);
    state.theorems = ['noRest'];
    endWave();
    expect(state.restDuration).toBe(0);
    expect(state.waveTimer).toBeGreaterThan(2);
  });
});

describe('W5 Task B: ENDLESS rotation + DOUBLE BOSS + ZERO-SUM (wave.js)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 30;
    state.waveState = 'active';
    state.bossActive = false;
    state.gameRunning = true;
    state.modifiers = [];
    state.eventType = null;
    state.theorems = [];
    state.gameMode = 'endless';
    state.doubleBossPending = false;
    state.restDuration = 2;
    localStorage.clear();
  });
  afterEach(() => {
    window.rng = undefined;
    state.gameMode = 'normal';
    state.doubleBossPending = false;
  });

  it('rotation: 30-65 map to the 8 endless identities and repeat after 65', async () => {
    const { spawnBoss } = await import('../wave.js');
    const want = { 30: '∫', 35: 'π', 40: 'n!', 45: '|x|', 50: '%', 55: 'lim', 60: '∅', 65: '^', 70: '∫', 75: 'π', 80: 'n!', 85: '|x|', 90: '%' };
    for (const [waveStr, symbol] of Object.entries(want)) {
      const wave = Number(waveStr);
      state.enemies = [];
      state.wave = wave;
      spawnBoss();
      const boss = state.enemies.find((e) => e.constructor.name === 'Boss');
      expect(boss.identity.symbol, `wave ${wave} → ${symbol}`).toBe(symbol);
      // the Boss carries the identity wave from the eight-slot endless cycle.
      expect(boss.wave, `wave ${wave} identity wave`).toBe(30 + (Math.floor((wave - 30) / 5) % 8) * 5);
    }
  });

  it('rotation: waves below 30 keep the classic mapping (5/10/15/20/25)', async () => {
    const { spawnBoss } = await import('../wave.js');
    const want = { 5: '+', 10: '−', 15: '×', 20: '÷', 25: '?' };
    for (const [waveStr, symbol] of Object.entries(want)) {
      state.enemies = [];
      state.wave = Number(waveStr);
      spawnBoss();
      const boss = state.enemies.find((e) => e.constructor.name === 'Boss');
      expect(boss.identity.symbol).toBe(symbol);
    }
  });

  it('endWave at 30/40/50/60/70 arms doubleBossPending + the 8s rest bar', async () => {
    const { endWave } = await import('../wave.js');
    for (const wave of [30, 40, 50, 60, 70]) {
      state.wave = wave;
      state.doubleBossPending = false;
      state.restDuration = 2;
      endWave();
      expect(state.doubleBossPending, `wave ${wave}`).toBe(true);
      expect(state.restDuration, `wave ${wave}`).toBe(8);
    }
  });

  it('endWave at non-double-boss waves (20/35/45/55/65) leaves the flag unarmed', async () => {
    const { endWave } = await import('../wave.js');
    for (const wave of [20, 35, 45, 55, 65]) {
      state.wave = wave;
      state.doubleBossPending = false;
      endWave();
      expect(state.doubleBossPending, `wave ${wave}`).toBe(false);
    }
  });

  it('gauntlet mode never arms doubleBossPending (it has its own rotation)', async () => {
    const { endWave } = await import('../wave.js');
    state.gameMode = 'gauntlet';
    state.wave = 5;
    state.doubleBossPending = false;
    endWave();
    expect(state.doubleBossPending).toBe(false);
    expect(state.restDuration).toBe(8); // gauntlet's own inter-boss rest
  });

  it('startWave consumes doubleBossPending and spawns the second boss on the next wave', async () => {
    const { startWave } = await import('../wave.js');
    state.wave = 30;
    state.doubleBossPending = true;
    state.waveState = 'rest';
    startWave();
    expect(state.doubleBossPending).toBe(false);
    expect(state.wave).toBe(31); // the second boss fights on the FOLLOWING wave
    const boss = state.enemies.find((e) => e.constructor.name === 'Boss');
    expect(boss).toBeDefined();
    expect(boss.wave).toBe(30); // ∫ identity — rotation of wave 31
    expect(boss.identity.symbol).toBe('∫');
    expect(state.bossActive).toBe(true);
  });

  it('noRest still arms the double boss but collapses the rest to instant', async () => {
    const { endWave } = await import('../wave.js');
    state.wave = 30;
    state.theorems = ['noRest'];
    endWave();
    expect(state.doubleBossPending).toBe(true);
    expect(state.restDuration).toBe(0);
    expect(state.waveTimer).toBeGreaterThan(2);
  });

  it('ZERO-SUM: value pickups stop spawning at wave ≥ 51 (hp only)', async () => {
    const { endWave } = await import('../wave.js');
    state.wave = 51;
    endWave();
    expect(state.pickups).toHaveLength(3);
    expect(state.pickups.every((p) => p.type === 'hp')).toBe(true);
  });

  it('ZERO-SUM: below the band the value drop is still possible (seeded rng 0.9)', async () => {
    const { endWave } = await import('../wave.js');
    window.rng = () => 0.9; // value branch
    state.wave = 50;
    endWave();
    expect(state.pickups).toHaveLength(3);
    expect(state.pickups.some((p) => p.type === 'value')).toBe(true);
  });
});
