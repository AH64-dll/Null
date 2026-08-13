// characters-c.test.js — Wave 7 (Task C): e Euler compound economy + 0̸ NaN chaos.
//
// OWNERSHIP: this file tests ONLY the euler/nan mechanics hosted in
// js/katana-player.js (compound tick, chaos multipliers, charAbsorbMult hook).
// data/characters.js is Task A's — char state is CONSTRUCTED here (specced
// configs), never assumed present. The one data read (CHARACTERS['euler']) is
// conditional: asserted when Task A's entry has landed, skipped otherwise.
//
// DETERMINISM CANARY: NaN chaos uses rng() ONLY (utils.js → window.rng, seeded
// in setup.js). Every chaos formula is asserted against a PINNED window.rng
// constant (no averages — formulas and seed-equality only), and the NaN soak
// asserts Math.random is never called (spy/guard).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { KatanaPlayer, charAbsorbMult } from '../katana-player.js';
import { Enemy } from '../enemy.js';
import { state } from '../state.js';
import { effectiveValue } from '../utils.js';
import { CHARACTERS } from '../../data/characters.js';

vi.mock('../canvas.js', () => {
  const ctx = {
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    rotate: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
    stroke: vi.fn(), fillRect: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    setLineDash: vi.fn(), fillText: vi.fn(), strokeText: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    font: '', textAlign: 'center', textBaseline: 'middle', fillStyle: '#000',
    strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, shadowBlur: 0, shadowColor: '',
  };
  return { ctx, W: 1000, H: 700 };
});

// mulberry32 — same family as setup.js's default seed; used for the
// deterministic NaN soak (identical seeds → identical chaos streams).
function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resetState() {
  state.selectedChar = '0';
  state.player = null;
  state.enemies = [];
  state.particles = [];
  state.floatingTexts = [];
  state.pickups = [];
  state.powerups = [];
  state.projectiles = [];
  state.mathSymbols = [];
  state._spawnQueue = [];
  state.wave = 1; // < 5 → the Enemy constructor's anomaly roll is skipped
  state.waveState = 'active';
  state.bossActive = false;
  state.gameOver = false;
  state.gameTime = 0;
  state.combo = 0;
  state.comboTimer = 0;
  state.comboMilestones = new Set();
  state.hitstop = 0;
  state.screenShake = 0;
  state.score = 0;
  state.kills = 0;
  state.fragmentsPickedUp = null;
  window.keys = {};
  window.keyBindings = {};
  window.mouseX = undefined;
  window.mouseY = undefined;
}

// Pin window.rng to a constant — every chaos draw returns exactly c, so the
// formula assertions (x × (a + b·c)) hold exactly no matter how many draws a
// code path makes.
function pinRng(c) {
  window.rng = () => c;
}

function makeEulerPlayer() {
  resetState();
  state.selectedChar = 'euler';
  const p = new KatanaPlayer('0');
  state.player = p;
  return p;
}

function makeNanSetup() {
  resetState();
  state.selectedChar = 'nan';
  const p = new KatanaPlayer('0');
  state.player = p;
  p.value = 0;
  const e = new Enemy(10, p.x + 100, p.y, 'normal');
  e.hp = 1e9;
  e.maxHp = 1e9;
  state.enemies = [e];
  return { p, e };
}

afterEach(() => {
  // setup.js seeds window.rng once at module load; tests that pin it must
  // restore the seeded default or the next test file inherits the pin.
  window.rng = mulberry32(1);
  resetState();
});

// ─────────────────────────────────────────────────────────────────────────────
// e Euler — compound economy (wave 7, spec §III row)
// ─────────────────────────────────────────────────────────────────────────────

describe('e Euler — compound growth', () => {
  beforeEach(() => {
    window.rng = mulberry32(1);
  });

  it('compounds at exactly value × (e/100) × dt (1s tick from 100 → 102.7182…)', () => {
    const p = makeEulerPlayer();
    p.value = 100;
    p.update(1);
    // EXACT documented formula: value += value × (e/100) × dt with
    // e = Math.E ≈ 2.71828 → rate 0.0271828/s. 100 × 0.0271828 = 2.71828.
    expect(p.value - 100).toBeCloseTo(100 * (Math.E / 100), 10);
    expect(p.value).toBeCloseTo(102.718281828, 6);
  });

  it('grows super-linearly over 10s (each second beats the last, compound > linear)', () => {
    const p = makeEulerPlayer();
    p.value = 100;
    const increments = [];
    for (let i = 0; i < 10; i++) {
      const before = p.value;
      p.update(1);
      increments.push(p.value - before);
    }
    // Compound curve: 100 × (1 + e/100)^10 ≈ 130.73. Linear baseline:
    // 100 × (1 + 10 × e/100) ≈ 127.18 — compounding strictly beats it.
    const linear = 100 * (1 + 10 * (Math.E / 100));
    expect(p.value).toBeGreaterThan(linear);
    expect(p.value).toBeCloseTo(100 * Math.pow(1 + Math.E / 100, 10), 6);
    for (let i = 1; i < increments.length; i++) {
      expect(increments[i]).toBeGreaterThan(increments[i - 1]);
    }
  });

  it('stays at zero when value is 0 (no phantom growth)', () => {
    const p = makeEulerPlayer();
    p.value = 0;
    p.update(1);
    expect(p.value).toBe(0);
    p.update(5);
    expect(p.value).toBe(0);
  });

  it('does not tick for other characters', () => {
    resetState();
    state.selectedChar = '0';
    const p = new KatanaPlayer('0');
    state.player = p;
    p.value = 50;
    p.update(1);
    expect(p.value).toBe(50);
  });

  it('absorbMult 0.6 field — euler pays out 60% of enemy value on kill', () => {
    // Data entry lives in data/characters.js (Task A owns it) — assert it
    // when it has landed; construct the specced char state otherwise.
    const entry = CHARACTERS['euler'];
    if (entry) {
      expect(entry.absorbMult).toBe(0.6);
      expect(entry.unlock).toBe('wave15');
    }
    resetState();
    state.selectedChar = 'euler';
    const p = new KatanaPlayer('euler');
    // Constructed specced state (data file is Task A's — must pass before
    // and after that entry lands).
    p.charCfg = { ...(p.charCfg || {}), absorbMult: 0.6 };
    state.player = p;
    p.hp = p.maxHp = 1e9;
    p.value = 0;
    const e = new Enemy(10, p.x + 100, p.y, 'normal');
    e.hp = 1;
    e.maxHp = 1;
    state.enemies = [e];
    e.takeDamage(1000, p);
    expect(e.dead).toBe(true);
    expect(p.value).toBe(6); // floor(10 × 0.6) — the 0.6 absorbMult field
    expect(p.maxHp - 1e9).toBeCloseTo(0.72, 4); // maxHp += absorbed × 0.12 (float ULP at 1e9 scale)
  });

  it('consumes zero rng — the tick is pure dt math (seed-deterministic by construction)', () => {
    const p = makeEulerPlayer();
    p.value = 100;
    let draws = 0;
    window.rng = () => { draws++; return 0.5; };
    p.update(1);
    expect(p.value).toBeCloseTo(102.718281828, 6);
    expect(draws).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 0̸ NaN — chaos (wave 7, spec §III row). Formulas (rng() only):
//   damage    × (0.4 + rng() × 1.4)   → range 0.4–1.8, mean 1.1
//   absorb    × (0.5 + rng() × 1.0)   → range 0.5–1.5, mean 1.0
//   cooldowns × (0.7 + rng() × 0.6)   → range 0.7–1.3, mean 1.0
// Mean ≈ baseline is documented; the tests assert the FORMULAS with a pinned
// rng constant and seed-equality, never averages.
// ─────────────────────────────────────────────────────────────────────────────

describe('0̸ NaN — chaos multipliers', () => {
  beforeEach(() => {
    window.rng = mulberry32(1);
  });

  it('damage formula ×(0.4 + 1.4·c) at the pistol site', () => {
    const { p, e } = makeNanSetup();
    const c = 0.5;
    pinRng(c);
    const hpBefore = e.hp;
    p.shootPistol(Math.atan2(e.y - p.y, e.x - p.x));
    const expected = (KatanaPlayer.PISTOL_DMG + effectiveValue(p.value) * 0.3) * (0.4 + 1.4 * c);
    expect(hpBefore - e.hp).toBeCloseTo(expected, 6);
  });

  it('damage formula ×(0.4 + 1.4·c) at the sword site (delayed swing hit)', () => {
    const { p, e } = makeNanSetup();
    const c = 0.25;
    pinRng(c);
    const hpBefore = e.hp;
    p.swingSword(0); // step 1 — enemy 100px ahead is inside the 120px arc
    p.update(0.1);
    p.update(0.1);   // resolves the delayed hit at mid-sweep (0.17s ≥ WINDUP + SWING_ACTIVE/2)
    const expected = (KatanaPlayer.STEP_DMG[0] + effectiveValue(p.value) * 0.2) * (0.4 + 1.4 * c);
    expect(hpBefore - e.hp).toBeCloseTo(expected, 6);
  });

  it('damage spans the full ×0.4–×1.8 range (endpoint check, c = 0 and c = 1)', () => {
    const { p, e } = makeNanSetup();
    const base = KatanaPlayer.PISTOL_DMG + effectiveValue(0) * 0.3;
    for (const [c, expectMult] of [[0, 0.4], [1, 1.8]]) {
      pinRng(c);
      p.pistolCooldown = 0;
      e.hp = 1e9;
      const hpBefore = e.hp;
      p.shootPistol(0);
      expect(hpBefore - e.hp).toBeCloseTo(base * expectMult, 6);
    }
  });

  it('charAbsorbMult(value) → NaN: value × (0.5 + c); other chars: identity, no rng drawn', () => {
    state.selectedChar = 'nan';
    const c = 0.5;
    pinRng(c);
    expect(charAbsorbMult(100)).toBeCloseTo(100 * (0.5 + c), 10);
    expect(charAbsorbMult(37)).toBeCloseTo(37 * (0.5 + c), 10);
    expect(charAbsorbMult(0)).toBe(0);
    // Identity for every other character — and no rng draw (the stub throws).
    state.selectedChar = '0';
    window.rng = () => { throw new Error('rng must not be consumed for non-NaN chars'); };
    expect(charAbsorbMult(100)).toBe(100);
    state.selectedChar = 'euler';
    expect(charAbsorbMult(100)).toBe(100);
  });

  it('pistol cooldown formula ×(0.7 + 0.6·c) at set-time', () => {
    const { p } = makeNanSetup();
    const c = 0.5;
    pinRng(c);
    p.shootPistol(0);
    expect(p.pistolCooldown).toBeCloseTo(KatanaPlayer.PISTOL_CD * (0.7 + 0.6 * c), 10);
    // Endpoints: ×0.7 at c=0, ×1.3 at c=1.
    for (const [end, expectMult] of [[0, 0.7], [1, 1.3]]) {
      pinRng(end);
      p.pistolCooldown = 0;
      p.shootPistol(0);
      expect(p.pistolCooldown).toBeCloseTo(KatanaPlayer.PISTOL_CD * expectMult, 10);
    }
  });

  it('sword cooldown formula ×(0.7 + 0.6·c) at set-time (both STEP_LOCK and finisher SWORD_CD)', () => {
    const { p } = makeNanSetup();
    const c = 0.5;
    pinRng(c);
    p.swingSword(0);
    expect(p.swordCooldown).toBeCloseTo(KatanaPlayer.STEP_LOCK * (0.7 + 0.6 * c), 10);
    p.comboStep = 3;
    p.swordCooldown = 0;
    p.swingSword(0);
    expect(p.swordCooldown).toBeCloseTo(KatanaPlayer.SWORD_CD * (0.7 + 0.6 * c), 10);
  });

  it('cooldowns stay exact for non-NaN chars (base values unchanged — chaos scale not applied)', () => {
    // NOTE: shootPistol/swingSword legitimately draw rng for their VFX
    // particles on ANY char (muzzle flash, trail) — what must stay exact is
    // the SET cooldown value. Constant stub, assert base equality.
    resetState();
    state.selectedChar = '0';
    const p = new KatanaPlayer('0');
    state.player = p;
    pinRng(0.5);
    p.shootPistol(0);
    expect(p.pistolCooldown).toBe(KatanaPlayer.PISTOL_CD);
    p.swingSword(0);
    expect(p.swordCooldown).toBe(KatanaPlayer.STEP_LOCK);
    p.comboStep = 3;
    p.swordCooldown = 0;
    p.swingSword(0);
    expect(p.swordCooldown).toBe(KatanaPlayer.SWORD_CD);
  });

  it('mean ≈ baseline documented via the range midpoint (c = 0.5 → 1.1 / 1.0 / 1.0)', () => {
    // Damage mean (0.4+1.8)/2 = 1.1; absorb mean (0.5+1.5)/2 = 1.0;
    // cooldown mean (0.7+1.3)/2 = 1.0. At the midpoint the pinned stream
    // must reproduce exactly those means through the real code paths.
    const { p, e } = makeNanSetup();
    const c = 0.5;
    pinRng(c);
    const hpBefore = e.hp;
    p.shootPistol(0);
    const basePistol = KatanaPlayer.PISTOL_DMG + effectiveValue(0) * 0.3;
    expect((hpBefore - e.hp) / basePistol).toBeCloseTo(1.1, 6); // damage mean
    expect(p.pistolCooldown / KatanaPlayer.PISTOL_CD).toBeCloseTo(1.0, 10); // cooldown mean
    state.selectedChar = 'nan';
    expect(charAbsorbMult(100) / 100).toBeCloseTo(1.0, 10); // absorb mean
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 0̸ NaN — determinism canary. playThrough() pins state.selectedChar = '0'
// (playtest.test.js:126), so the soak simulates DIRECTLY: same seeded rng →
// same chaos draws → identical digest; different seeds diverge.
// ─────────────────────────────────────────────────────────────────────────────

describe('0̸ NaN — seed determinism (rng() only, Math.random forbidden)', () => {
  beforeEach(() => {
    window.rng = mulberry32(1);
  });

  function nanSim(seed, frames = 600) {
    resetState();
    window.rng = mulberry32(seed);
    state.selectedChar = 'nan';
    const p = new KatanaPlayer('0');
    state.player = p;
    p.value = 100;
    p.hp = 1e9;
    p.maxHp = 1e9;
    const e = new Enemy(10, p.x + 100, p.y, 'normal');
    e.hp = 1e9;
    e.maxHp = 1e9;
    state.enemies = [e];
    for (let i = 0; i < frames; i++) {
      if (p.pistolCooldown <= 0) p.shootPistol(0);
      if (p.swordCooldown <= 0) p.swingSword(0);
      p.update(1 / 60);
    }
    return JSON.stringify({
      value: p.value,
      hp: p.hp,
      pistolCooldown: p.pistolCooldown,
      swordCooldown: p.swordCooldown,
      enemyHp: e.hp,
      particles: state.particles.length,
      score: state.score,
      kills: state.kills,
    });
  }

  it('identical seeds → identical digests; different seeds diverge', () => {
    const a = nanSim(42);
    const b = nanSim(42);
    const c = nanSim(43);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('consumes zero Math.random calls across the whole NaN soak (spy/guard)', () => {
    const spy = vi.spyOn(Math, 'random');
    try {
      nanSim(7, 300);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
