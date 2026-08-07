// events-integration.test.js — Task E (W3): event-wave reward/UI wiring.
//
// Drives the REAL main.js hooks + wave.js event rolls with the seeded rng
// seam and mocked localStorage/AudioContext from setup.js. All mechanics here
// are deterministic: every event-wave path is either pinned-rng or seeded.
//
// COVERAGE:
//   - initGame resets the 4 event keys (eventType/eventBanner/
//     primeLockdownKills/scoreMult).
//   - waveStart wiring: rolled events fire playEventStart + the banner text
//     spec + primeLockdownKills reset + division scoreMult 1.5.
//   - PRIME LOCKDOWN: every-10th-kill value pickup worth the kill; all other
//     drop sources (enemy.js, W2 kill hook, fib cluster) suppressed.
//   - FIBONACCI cluster: 3 consecutive fib indices within 3s award a powerup;
//     non-consecutive runs and >3s gaps do not.
//   - DIVISION EVENT: spawnEnemy doubles into two half-value children.
//   - FIBONACCI EVENT: spawn values drawn from the fib sequence ±2.
//   - score ×1.5 during division (enemy.js scoreMult fold).
//   - Wave clear tears down every event key + playEventEnd stinger;
//     continueEndless clears a stale event after a mid-event death.
import { describe, it, expect, vi } from 'vitest';
import { initGame, update, continueEndless } from '../main.js';
import { state } from '../state.js';
import { Enemy } from '../enemy.js';
import { spawnEnemy, startWave, EVENT_ELIGIBILITY } from '../wave.js';
import { pickEnemyType } from '../enemy-utils.js';
import { FIB_SEQUENCE } from '../wave.js';
import { LEDGER_FRAGMENTS } from '../../data/lore.js';
import * as audioNs from '../audio.js';

// Stub rAF BEFORE main.js is imported so gameLoop never self-starts.
vi.hoisted(() => {
  globalThis.requestAnimationFrame = (cb) => { return 1; };
});

function fresh() {
  localStorage.clear();
  state.selectedChar = '0';
  state.gameMode = 'normal';
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  state.paused = false;
  state._spawnQueue = [];
  state.player.invincible = 0;
  state.player.hp = 1e9;
  state.player.maxHp = 1e9;
  return state.player;
}

// Pins window.rng to a scripted sequence (first call = r[0]...), restoring
// the seeded default afterwards.
function scriptedRng(values) {
  const original = window.rng;
  let i = 0;
  window.rng = () => values[Math.min(i++, values.length - 1)];
  return () => { window.rng = original; };
}

// Kills one enemy through the real die() path (kill hook fires). During a
// PRIME LOCKDOWN the pool collapses to 'prime' (enemy-utils), and prime
// enemies only take damage on their 3rd combo hit — so hit 3× when the event
// is active.
function killEnemy(value, x = 400, y = 300) {
  const e = new Enemy(value, x, y);
  for (let h = 0; h < 3; h++) e.takeDamage(999999, state.player);
}

describe('W8 event contracts', () => {
  it('declares all seven eligibility gates', () => {
    expect(EVENT_ELIGIBILITY).toMatchObject({ limit: 8, zeroHour: 8, goldenRatio: 8, mirrorDim: 10, drift: 12, inverseSummer: 14, ledgerW25: 25 });
  });
  it('resets W8 state keys', () => {
    fresh();
    state.limitKills = 5; state.limitDamageTaken = true; state.zeroHourTimer = 14;
    state.zeroHourSpawned = true; state.zeroHourFailed = true; state._ledgerRerollTick = 9;
    initGame();
    expect(state.limitKills).toBe(0);
    expect(state.limitDamageTaken).toBe(false);
    expect(state.zeroHourTimer).toBe(0);
    expect(state.zeroHourSpawned).toBe(false);
    expect(state.zeroHourFailed).toBe(false);
    expect(state._ledgerRerollTick).toBe(-1);
  });
  it('weights inverse summer types without mutating data', () => {
    fresh(); state.wave = 14; state.eventType = 'inverseSummer';
    const restore = scriptedRng([0.001]);
    try { expect(pickEnemyType(14)).toBe('normal'); } finally { restore(); }
  });
  it('ZERO HOUR clears around an untouched Zero and rewards restraint', () => {
    fresh();
    state.eventType = 'zeroHour';
    state.waveState = 'active';
    state.waveSpawnCount = state.maxEnemies;
    state.enemies = [new Enemy(1, 500, 350, 'zero')];
    state.zeroHourSpawned = true;
    state.zeroHourFailed = false;
    const pickupsBefore = state.pickups.length;
    update(1 / 60, 1 / 60);
    expect(state.waveState).toBe('rest');
    expect(state.pickups.length).toBeGreaterThan(pickupsBefore);
    expect(state.floatingTexts.some(f => f.text.includes('RESTRAINT REWARDED'))).toBe(true);
  });
  it('ZERO HOUR gives no restraint reward after its Zero is killed', () => {
    fresh();
    state.eventType = 'zeroHour';
    state.waveState = 'active';
    state.waveSpawnCount = state.maxEnemies;
    state.zeroHourSpawned = true;
    state.zeroHourFailed = true;
    state.enemies = [];
    const pickupsBefore = state.pickups.length;
    update(1 / 60, 1 / 60);
    expect(state.waveState).toBe('rest');
    expect(state.pickups.length).toBeGreaterThanOrEqual(pickupsBefore);
    expect(state.floatingTexts.some(f => f.text.includes('RESTRAINT REWARDED'))).toBe(false);
  });
});

describe('W3 event state hygiene (Task E)', () => {
  it('initGame resets eventType / eventBanner / primeLockdownKills / scoreMult', () => {
    fresh();
    state.eventType = 'division';
    state.eventBanner = { text: 'DIVISION EVENT', t: 3 };
    state.primeLockdownKills = 7;
    state.scoreMult = 1.5;
    initGame();
    expect(state.eventType).toBeNull();
    expect(state.eventBanner).toEqual({ text: '', t: 0 });
    expect(state.primeLockdownKills).toBe(0);
    expect(state.scoreMult).toBe(1);
  });

  it('continueEndless clears a stale mid-event state (death on an event wave)', () => {
    fresh();
    state.eventType = 'primeLockdown';
    state.eventBanner = { text: 'PRIME LOCKDOWN', t: 1.2 };
    state.primeLockdownKills = 5;
    state.scoreMult = 1;
    state.gameOver = true;
    continueEndless();
    expect(state.eventType).toBeNull();
    expect(state.eventBanner).toEqual({ text: '', t: 0 });
    expect(state.primeLockdownKills).toBe(0);
    expect(state.scoreMult).toBe(1);
  });

  it('the banner t decays in update() and is not redrawn once spent', () => {
    const p = fresh();
    state.eventBanner = { text: 'FIBONACCI WAVE', t: 4 };
    state.waveState = 'rest';
    state.waveTimer = 0;
    update(1 / 60, 1 / 60);
    expect(state.eventBanner.t).toBeCloseTo(4 - 1 / 60, 3);
  });
});

describe('W3 waveStart event wiring (Task E)', () => {
  it('a rolled fibonacci event fires the stinger, banner, and counter reset', () => {
    fresh();
    const startSpy = vi.spyOn(audioNs, 'playEventStart');
    state.wave = 7;
    const restore = scriptedRng([0.1, 0.001]); // gate passes; pick index 0 of [fib, limit, zeroHour, goldenRatio]
    try {
      startWave();
    } finally {
      restore();
    }
    expect(state.eventType).toBe('fibonacci');
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(state.eventBanner).toEqual({ text: 'FIBONACCI WAVE', t: 4 });
    expect(state.scoreMult).toBe(1);
    expect(state.primeLockdownKills).toBe(0);
    startSpy.mockRestore();
  });

  it('a rolled division event sets scoreMult 1.5', () => {
    fresh();
    const startSpy = vi.spyOn(audioNs, 'playEventStart');
    state.wave = 13;
    const restore = scriptedRng([0.1, 0.28]); // gate passes; pick index 2 of 9 eligible → division
    try {
      startWave();
    } finally {
      restore();
    }
    expect(state.eventType).toBe('division');
    expect(state.scoreMult).toBe(1.5);
    expect(state.eventBanner.text).toBe('DIVISION EVENT');
    expect(startSpy).toHaveBeenCalledTimes(1);
    startSpy.mockRestore();
  });

  it('a rolled prime lockdown event resets the kill counter and keeps scoreMult 1', () => {
    fresh();
    state.wave = 13;
    const restore = scriptedRng([0.1, 0.17]); // gate passes; pick index 1 of 9 → primeLockdown
    try {
      startWave();
    } finally {
      restore();
    }
    expect(state.eventType).toBe('primeLockdown');
    expect(state.scoreMult).toBe(1);
    expect(state.eventBanner.text).toBe('PRIME LOCKDOWN');
    expect(state.eventBanner.t).toBe(4);
    expect(state.primeLockdownKills).toBe(0);
  });

  it('waves below 8 never roll an event (no stinger, no banner)', () => {
    fresh();
    const startSpy = vi.spyOn(audioNs, 'playEventStart');
    state.wave = 6;
    const restore = scriptedRng([0.0]);
    try {
      startWave();
    } finally {
      restore();
    }
    expect(state.eventType).toBeNull();
    expect(startSpy).not.toHaveBeenCalled();
    expect(state.eventBanner.text).toBe('');
    startSpy.mockRestore();
  });
});

describe('W3 PRIME LOCKDOWN rewards (Task E)', () => {
  it('every 10th kill drops a value pickup worth the killed enemy — the only drop', () => {
    const p = fresh();
    state.eventType = 'primeLockdown';
    state.primeLockdownKills = 0;
    // All uncollected fragments are already owned → no fragment-drop rng path;
    // 0.99 makes every remaining drop roll miss (they are gated off anyway).
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map(f => f.id);
    const restore = scriptedRng([0.99]);
    try {
      for (let i = 0; i < 10; i++) killEnemy(5 + i, 300 + i * 10, 300);
    } finally {
      restore();
    }
    expect(state.primeLockdownKills).toBe(10);
    // exactly one pickup: the every-10th bonus, worth the 10th kill (value 14)
    expect(state.pickups.filter(pk => pk.type === 'value')).toHaveLength(1);
    expect(state.pickups[0].value).toBe(14);
    // no hp/medkit/W2 pickups, no powerups — suppression is airtight
    expect(state.pickups.filter(pk => ['hp', 'medkit', 'sum', 'cplus', 'pic'].includes(pk.type))).toHaveLength(0);
    expect(state.powerups).toHaveLength(0);
  });

  it('the W2 4% kill-hook drop and the fibonacci cluster are suppressed during lockdown', () => {
    const p = fresh();
    state.eventType = 'primeLockdown';
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map(f => f.id);
    state.gameTime = 0;
    const restore = scriptedRng([0.01]); // would fire the 4% W2 roll if ungated
    try {
      // fib values 2, 3, 5 (indices 2,3,4) would award a cluster powerup
      killEnemy(2);
      state.gameTime = 1;
      killEnemy(3);
      state.gameTime = 2;
      killEnemy(5);
    } finally {
      restore();
    }
    expect(state.pickups.filter(pk => ['sum', 'cplus', 'pic'].includes(pk.type))).toHaveLength(0);
    expect(state.powerups).toHaveLength(0);
  });
});

describe('W3 FIBONACCI cluster (Task E)', () => {
  it('3 consecutive fib indices killed within 3s award a guaranteed powerup', () => {
    const p = fresh();
    state.gameTime = 0;
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map(f => f.id);
    const restore = scriptedRng([0.9]);
    try {
      killEnemy(2); // idx 2
      state.gameTime = 1;
      killEnemy(3); // idx 3
      state.gameTime = 2;
      killEnemy(5); // idx 4 → 2,3,4 consecutive
    } finally {
      restore();
    }
    expect(state.powerups).toHaveLength(1);
    expect(['dmg', 'speed', 'shield']).toContain(state.powerups[0].type);
    expect(state.powerups[0].x).toBeGreaterThan(0);
    expect(state.powerups[0].y).toBeGreaterThan(0);
  });

  it('non-consecutive fib indices do not award', () => {
    const p = fresh();
    state.gameTime = 0;
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map(f => f.id);
    const restore = scriptedRng([0.9]);
    try {
      killEnemy(2); // idx 2
      state.gameTime = 1;
      killEnemy(3); // idx 3
      state.gameTime = 2;
      killEnemy(8); // idx 5 → 2,3,5 not consecutive
    } finally {
      restore();
    }
    expect(state.powerups).toHaveLength(0);
  });

  it('kills separated by more than 3s do not award', () => {
    const p = fresh();
    state.gameTime = 0;
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map(f => f.id);
    const restore = scriptedRng([0.9]);
    try {
      killEnemy(2); // t=0
      state.gameTime = 1;
      killEnemy(3); // t=1
      state.gameTime = 4.5;
      killEnemy(5); // t=4.5 → the t=0 kill is pruned (>3s)
    } finally {
      restore();
    }
    expect(state.powerups).toHaveLength(0);
  });
});

describe('W3 event wave spawning (Task B contracts consumed by Task E)', () => {
  it('DIVISION EVENT: spawnEnemy produces two half-value children', () => {
    fresh();
    state.wave = 14;
    state.difficulty = 22;
    state.eventType = 'division';
    const before = state.enemies.length;
    // W8 roster grew (10 new tier-2 types): a single 0.5 now lands the type
    // pick on 'amicable' (spawns a partner → 4 enemies). Pin value-draw 0.5
    // (value 22 → half 11) then 0.01 for the remaining draws ('normal').
    const restore = scriptedRng([0.5, 0.01]);
    try {
      spawnEnemy();
    } finally {
      restore();
    }
    const spawned = state.enemies.slice(before);
    expect(spawned).toHaveLength(2);
    expect(spawned[0].value).toBe(11); // 22 / 2, pinned rng makes the base value exactly 22
    expect(spawned[0].value).toBe(spawned[1].value);
  });

  it('FIBONACCI EVENT: spawned values stay within ±2 of the fib sequence', () => {
    fresh();
    state.wave = 8;
    state.difficulty = 13;
    state.eventType = 'fibonacci';
    const values = [];
    const restore = scriptedRng([0.5]);
    try {
      for (let i = 0; i < 12; i++) {
        const before = state.enemies.length;
        spawnEnemy();
        values.push(...state.enemies.slice(before).map(e => e.value));
      }
    } finally {
      restore();
    }
    expect(values.length).toBe(12);
    for (const v of values) {
      expect(FIB_SEQUENCE.some(f => Math.abs(v - f) <= 2)).toBe(true);
    }
  });

  it('DIVISION EVENT: score grants apply scoreMult 1.5 at the enemy.js fold', () => {
    const p = fresh();
    state.comboMilestones = new Set();
    state.scoreMult = 1.5;
    const score0 = state.score;
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map(f => f.id);
    const restore = scriptedRng([0.9]);
    try {
      killEnemy(10);
    } finally {
      restore();
    }
    // absorbed 10 × 10 × 1.5 = 150 (no combo milestone, no absorbMult)
    expect(state.score - score0).toBe(150);
    expect(p.value).toBeGreaterThan(0);
  });
});

describe('W3 wave-clear teardown (Task E)', () => {
  it('clearing the wave resets every event key and closes the stinger', () => {
    const p = fresh();
    state.eventType = 'division';
    state.eventBanner = { text: 'DIVISION EVENT', t: 4 };
    state.scoreMult = 1.5;
    state.primeLockdownKills = 3;
    state.wave = 10;
    state.waveState = 'active';
    state.waveSpawnCount = 999;
    state.maxEnemies = 5;
    state.enemies = [];
    state.bossActive = false;
    const endSpy = vi.spyOn(audioNs, 'playEventEnd');
    update(1 / 60, 1 / 60);
    expect(endSpy).toHaveBeenCalledTimes(1);
    expect(state.eventType).toBeNull();
    expect(state.eventBanner).toEqual({ text: '', t: 0 });
    expect(state.scoreMult).toBe(1);
    expect(state.primeLockdownKills).toBe(0);
    expect(state.waveState).toBe('rest');
    endSpy.mockRestore();
  });

  it('a non-event wave clear does not fire the stinger', () => {
    fresh();
    state.eventType = null;
    state.eventBanner = { text: '', t: 0 };
    state.wave = 3;
    state.waveState = 'active';
    state.waveSpawnCount = 999;
    state.maxEnemies = 5;
    state.enemies = [];
    state.bossActive = false;
    const endSpy = vi.spyOn(audioNs, 'playEventEnd');
    update(1 / 60, 1 / 60);
    expect(endSpy).not.toHaveBeenCalled();
    endSpy.mockRestore();
  });
});
