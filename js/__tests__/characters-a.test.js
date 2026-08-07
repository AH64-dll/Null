// characters-a.test.js — Wave 7 (Task A): √2 Radical ramp + π Pi wheel.
//
// OWNERSHIP: this file tests ONLY the root/pi mechanics hosted in
// js/katana-player.js (the same-enemy ramp, the circumference wheel, the π
// sword fallback ×0.85 + step-lock). Data contract assertions for the 6 W7
// entries live in data.test.js (also Task A's). Mechanics gate on the
// charCfg flags (rootRamp/piWheel), so tests construct players with the
// actual roster ids — 'root' and 'pi' both exist in data/characters.js.
//
// DETERMINISM CANARY: neither mechanic uses rng() or Math.random — the wheel
// is a pure geometric sweep (gameTime-clocked per-enemy cd) and the ramp is
// pure state arithmetic. Every test that can touch randomness pins window.rng
// to a counting stub and asserts ZERO draws; the swing step-lock is the ONE
// sanctioned rng draw per π swing (asserted to be exactly 1).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { KatanaPlayer } from '../katana-player.js';
import { state } from '../state.js';
import { effectiveValue } from '../utils.js';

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

// mulberry32 — same family as setup.js's default seed; used to restore the
// seeded default after tests that pin window.rng (identical seeds → identical
// streams for every other test file).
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
  state.textScale = 1;
  state.accessibilityMode = false;
  window.keys = {};
  window.keyBindings = {};
  window.mouseX = undefined;
  window.mouseY = undefined;
}

// Pin window.rng to a counting stub. Returns the counter; with no `val` the
// stub returns 0.9 (a value that never triggers the π step-lock).
function countRng(val = 0.9) {
  let draws = 0;
  window.rng = () => { draws++; return val; };
  return { draws: () => draws };
}

function makeRootPlayer() {
  resetState();
  state.selectedChar = 'root';
  const p = new KatanaPlayer('root');
  state.player = p;
  return p;
}

function makePiPlayer() {
  resetState();
  state.selectedChar = 'pi';
  const p = new KatanaPlayer('pi');
  state.player = p;
  return p;
}

// A minimal enemy stand-in: the ramp/wheel/swing paths only read x/y/size/
// dead and call takeDamage — no enemy.js internals (no anomaly rolls, no rng).
// Registered into state.enemies because the wheel and the swing iterate that
// array (matches how the game sees enemies).
function spyEnemy(x, y) {
  const e = { x, y, size: 20, dead: false, takeDamage: vi.fn(() => true) };
  state.enemies.push(e);
  return e;
}

afterEach(() => {
  // setup.js seeds window.rng once at module load; tests that pin it must
  // restore the seeded default or the next test file inherits the pin.
  window.rng = mulberry32(1);
  resetState();
});

// ─────────────────────────────────────────────────────────────────────────────
// √2 Radical — same-enemy damage ramp (wave 7, spec §III row)
// ─────────────────────────────────────────────────────────────────────────────

describe('√2 Radical — same-enemy ramp', () => {
  beforeEach(() => {
    window.rng = mulberry32(1);
  });

  it('first hit on an enemy deals the ×0.75 base', () => {
    const p = makeRootPlayer();
    const e = spyEnemy(p.x + 100, p.y);
    expect(p._damageMult(e)).toBeCloseTo(0.75, 10);
    expect(p.rootTarget).toBe(e);
    expect(p.rootStacks).toBe(1); // next hit ramps
  });

  it('consecutive hits on the same enemy ramp ×1.414 per hit to the ×3 cap', () => {
    const p = makeRootPlayer();
    const e = spyEnemy(p.x + 100, p.y);
    // hit n = ×0.75 × 1.414^(n-1); the 5th hit hits the ×4-stack cap → ×3 total
    const seq = [0.75, 0.75 * 1.414, 0.75 * 1.414 ** 2, 0.75 * 1.414 ** 3, 0.75 * 1.414 ** 4, 0.75 * 1.414 ** 4];
    for (let i = 0; i < seq.length; i++) {
      expect(p._damageMult(e)).toBeCloseTo(seq[i], 4);
    }
    expect(p.rootStacks).toBe(KatanaPlayer.ROOT_MAX_STACKS);
    expect(p.rootTarget).toBe(e);
  });

  it('hitting any other enemy resets the ramp (target + stacks)', () => {
    const p = makeRootPlayer();
    const a = spyEnemy(p.x + 100, p.y);
    const b = spyEnemy(p.x + 100, p.y + 80);
    p._damageMult(a);
    p._damageMult(a);
    expect(p._damageMult(a)).toBeCloseTo(0.75 * 1.414 ** 2, 4);
    // switch to b: back to base, target = b
    expect(p._damageMult(b)).toBeCloseTo(0.75, 10);
    expect(p.rootTarget).toBe(b);
    expect(p.rootStacks).toBe(1);
    // switching back to a resets again
    expect(p._damageMult(a)).toBeCloseTo(0.75, 10);
  });

  it('0.8s idle resets the ramp (update-driven)', () => {
    const p = makeRootPlayer();
    const e = spyEnemy(p.x + 100, p.y);
    p._damageMult(e);
    p._damageMult(e);
    expect(p.rootStacks).toBe(2);
    // partial idle (< 0.8s) keeps the ramp
    p.update(0.3);
    expect(p.rootStacks).toBe(2);
    // a full idle window wipes it
    p.update(0.6);
    expect(p.rootStacks).toBe(0);
    expect(p.rootTarget).toBeNull();
    // the next hit starts fresh at ×0.75
    expect(p._damageMult(e)).toBeCloseTo(0.75, 10);
  });

  it('ramp arithmetic consumes no rng and no Math.random', () => {
    const p = makeRootPlayer();
    const e = spyEnemy(p.x + 100, p.y);
    const rng = countRng();
    const mathSpy = vi.spyOn(Math, 'random');
    try {
      for (let i = 0; i < 6; i++) p._damageMult(e);
      expect(rng.draws()).toBe(0);
      expect(mathSpy).not.toHaveBeenCalled();
    } finally {
      mathSpy.mockRestore();
    }
  });

  it('rootHudText renders the ramp power as a unicode superscript', () => {
    const p = makeRootPlayer();
    const expected = ['√2×', '√2¹×', '√2²×', '√2³×', '√2⁴×'];
    for (let s = 0; s < 5; s++) {
      p.rootStacks = s;
      expect(p.rootHudText()).toBe(expected[s]);
    }
  });

  it('draw() shows the ramp HUD above the player only for the Radical', async () => {
    const { ctx } = await import('../canvas.js');
    const p = makeRootPlayer();
    p.value = 0;
    p.rootStacks = 2;
    ctx.fillText.mockClear();
    p.draw();
    expect(ctx.fillText).toHaveBeenCalledWith('√2²×', 0, -p.size * 0.5);
    // not for other characters
    const zero = new KatanaPlayer('0');
    ctx.fillText.mockClear();
    zero.draw();
    expect(ctx.fillText).not.toHaveBeenCalledWith('√2²×', 0, -zero.size * 0.5);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// π Pi — circumference wheel + sword fallback (wave 7, spec §III row)
// ─────────────────────────────────────────────────────────────────────────────

describe('π Pi — circumference wheel', () => {
  beforeEach(() => {
    window.rng = mulberry32(1);
  });

  it('sweeps an enemy on the arc for 10 + 0.15eff', () => {
    const p = makePiPlayer();
    p.value = 100; // eff 100 → radius 70 + 20 = 90
    const e = spyEnemy(p.x + 90, p.y); // on the circle, angle 0
    p.piWheelAngle = 0;
    p._updatePiWheel(0.016);
    expect(e.takeDamage).toHaveBeenCalledTimes(1);
    expect(e.takeDamage).toHaveBeenCalledWith(10 + 0.15 * 100, p, 'melee');
  });

  it('respects the 0.33s per-enemy cooldown (gameTime-clocked)', () => {
    const p = makePiPlayer();
    p.value = 100;
    const e = spyEnemy(p.x + 90, p.y);
    p._updatePiWheel(0.016);            // t=0: first sweep hits
    expect(e.takeDamage).toHaveBeenCalledTimes(1);
    p._updatePiWheel(0.016);            // t=0: still inside the cd
    expect(e.takeDamage).toHaveBeenCalledTimes(1);
    state.gameTime = 0.4;               // 0.4 - 0 = 0.4 ≥ 0.33 → hits again
    p.piWheelAngle = 0;                 // keep the arc over the enemy
    p._updatePiWheel(0.016);
    expect(e.takeDamage).toHaveBeenCalledTimes(2);
    state.gameTime = 0.7;               // 0.7 - 0.4 = 0.3 < 0.33 → cuddled
    p.piWheelAngle = 0;
    p._updatePiWheel(0.016);
    expect(e.takeDamage).toHaveBeenCalledTimes(2);
    state.gameTime = 0.75;              // 0.75 - 0.4 = 0.35 ≥ 0.33 → hits
    p.piWheelAngle = 0;
    p._updatePiWheel(0.016);
    expect(e.takeDamage).toHaveBeenCalledTimes(3);
  });

  it('skips enemies outside the radius band or the arc sweep', () => {
    const p = makePiPlayer();
    p.value = 100;
    const tooClose = spyEnemy(p.x + 40, p.y);     // 40px — outside the band
    const opposite = spyEnemy(p.x - 90, p.y);     // on the circle, angle π
    const dead = spyEnemy(p.x + 90, p.y);         // on the arc but dead
    dead.dead = true;
    p.piWheelAngle = 0;
    p._updatePiWheel(0.016);
    expect(tooClose.takeDamage).not.toHaveBeenCalled();
    expect(opposite.takeDamage).not.toHaveBeenCalled();
    expect(dead.takeDamage).not.toHaveBeenCalled();
    // the dead entry is pruned from the cooldown map
    expect(p.piWheelLastHit.has(dead)).toBe(false);
  });

  it('the wheel consumes no rng and no Math.random', () => {
    const p = makePiPlayer();
    p.value = 100;
    const e = spyEnemy(p.x + 90, p.y);
    p.piWheelAngle = 0;
    const rng = countRng();
    const mathSpy = vi.spyOn(Math, 'random');
    try {
      p._updatePiWheel(0.016);
      state.gameTime = 0.4;
      p.piWheelAngle = 0;
      p._updatePiWheel(0.016);
      state.gameTime = 0.8;
      p.piWheelAngle = 0;
      p._updatePiWheel(0.016);
      expect(e.takeDamage).toHaveBeenCalledTimes(3);
      expect(rng.draws()).toBe(0);
      expect(mathSpy).not.toHaveBeenCalled();
    } finally {
      mathSpy.mockRestore();
    }
  });

  it('the wheel rotates at 2 rev/s (2π per 0.5s)', () => {
    const p = makePiPlayer();
    p.piWheelAngle = 0;
    p.update(0.25);
    expect(p.piWheelAngle).toBeCloseTo(Math.PI, 5);
  });

  it('sword damage is ×0.85 (the wheel is the weapon)', () => {
    const p = makePiPlayer();
    p.value = 100;
    const e = spyEnemy(p.x + 100, p.y); // inside the 120px step-1 arc
    countRng(0.9);                      // no step-lock
    p._doSwing(0);
    const hit = p._applySwingHit();
    expect(hit).toBe(true);
    const base = KatanaPlayer.STEP_DMG[0] + effectiveValue(p.value) * 0.2;
    expect(e.takeDamage).toHaveBeenCalledWith(base * KatanaPlayer.PI_SWORD_MULT, p, 'melee');
  });

  it('20% step-lock whiffs the swing without advancing the combo', () => {
    const p = makePiPlayer();
    const e = spyEnemy(p.x + 100, p.y);
    const rng = countRng(0.1);          // below the 0.2 lock threshold
    p.comboStep = 2;                    // lock must NOT advance 2 → 3 (or reset to 1)
    p._doSwing(0);
    const hit = p._applySwingHit();
    expect(hit).toBe(false);
    expect(e.takeDamage).not.toHaveBeenCalled();
    expect(p.comboStep).toBe(2);        // frozen on the locked step
    expect(p.swordCooldown).toBeGreaterThan(0); // the swing burned the cd
    // A whiffed π swing draws EXACTLY one rng: the lock roll — no HitSpark,
    // no kill finisher, nothing else. (A landed swing legitimately draws more
    // for its HitSpark VFX, like every other character's sword.)
    expect(rng.draws()).toBe(1);
  });

  it('draw() renders the arc at radius 70+0.2eff, thinned in accessibility mode', async () => {
    const { ctx } = await import('../canvas.js');
    const p = makePiPlayer();
    p.value = 100; // radius 90
    ctx.arc.mockClear();
    ctx.fillText.mockClear();
    p.draw();
    expect(ctx.arc).toHaveBeenCalledWith(0, 0, 90, -KatanaPlayer.PI_WHEEL_HALF_ARC, KatanaPlayer.PI_WHEEL_HALF_ARC);
    expect(ctx.fillText).toHaveBeenCalledWith('π', 100, 0);
    expect(ctx.lineWidth).toBe(6);
    // accessibility mode: thinner arc, same radius/damage
    state.accessibilityMode = true;
    p.draw();
    expect(ctx.lineWidth).toBe(2);
    expect(ctx.arc).toHaveBeenCalledWith(0, 0, 90, -KatanaPlayer.PI_WHEEL_HALF_ARC, KatanaPlayer.PI_WHEEL_HALF_ARC);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Cross-character isolation — the new mechanics never leak onto other rosters
// ─────────────────────────────────────────────────────────────────────────────

describe('Wave-7 flag isolation', () => {
  beforeEach(() => {
    window.rng = mulberry32(1);
  });

  it('Zero has no ramp, no wheel, no sword penalty', () => {
    const p = new KatanaPlayer('0');
    const e = spyEnemy(p.x + 100, p.y);
    countRng(0.1); // would lock a π swing; a Zero swing must ignore it
    for (let i = 0; i < 3; i++) {
      expect(p._damageMult(e)).toBe(1);
    }
    p._doSwing(0);
    expect(p._applySwingHit()).toBe(true);
    const base = KatanaPlayer.STEP_DMG[0] + effectiveValue(0) * 0.2;
    expect(e.takeDamage).toHaveBeenCalledWith(base, p, 'melee'); // no ×0.85 penalty
    expect(p.rootStacks).toBe(0);
    expect(p.piWheelAngle).toBe(0);
  });

  it('the factorial stack is unaffected by the radical ramp', () => {
    const p = new KatanaPlayer('fact');
    const e = spyEnemy(p.x + 100, p.y);
    p.factStack = 2; // ×2!
    expect(p._damageMult(e)).toBe(2); // exactly 2, no ×0.75 baked in
    expect(p.rootTarget).toBeNull();
  });
});
