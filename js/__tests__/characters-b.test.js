// characters-b.test.js — Wave 7 Task B: ℤ Integers (intg) + φ Phi (phi).
// Covers the mod-3 hit counter + 110px AoE burst, the lifesteal consume
// point, maxHp 70, the golden-angle arc cosmetic (draw-balanced), the
// determinism contract, and the data/characters.js entry contract (Task A
// owns the entries — these tests inject the shape directly and restore it,
// so they pass whether or not A has landed).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Player } from '../player.js';
import { KatanaPlayer } from '../katana-player.js';
import { Enemy } from '../enemy.js';
import { CHARACTERS, isCharacterUnlocked } from '../../data/characters.js';
import { state } from '../state.js';
import { initGame, update } from '../main.js';

// Stateful fake ctx: save/restore push/pop a real stack holding the
// transform (tx/ty), scale, and globalAlpha — mirroring real canvas
// semantics so draw() imbalances are caught by depth/alpha assertions.
const fakeCtx = vi.hoisted(() => {
  const makeBase = () => [{ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 }];
  const ctx = {
    __stack: makeBase(),
    reset() { this.__stack = makeBase(); },
    get depth() { return this.__stack.length - 1; },
    get top() { return this.__stack[this.__stack.length - 1]; },
    get globalAlpha() { return this.top.alpha; },
    set globalAlpha(v) { this.top.alpha = v; },
    save() { this.__stack.push({ ...this.top }); },
    restore() { if (this.__stack.length > 1) this.__stack.pop(); },
    translate(x, y) { this.top.tx += x; this.top.ty += y; },
    scale(x, y) { this.top.sx *= x; this.top.sy *= y; },
    rotate() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, fillRect() {},
    strokeRect() {},
    moveTo() {}, lineTo() {}, setLineDash() {}, fillText() {}, strokeText() {},
    quadraticCurveTo() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return ctx;
});

vi.mock('../canvas.js', () => ({ ctx: fakeCtx, W: 1000, H: 700, flushCtxDepth: () => {} }));

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resetState() {
  state.player = null;
  state.enemies = [];
  state.projectiles = [];
  state.particles = [];
  state.floatingTexts = [];
  state.pickups = [];
  state.powerups = [];
  state._spawnQueue = [];
  state.wave = 1;
  state.kills = 0;
  state.score = 0;
  state.combo = 0;
  state.comboTimer = 0;
  state.hitstop = 0;
  state.screenShake = 0;
  state.flashAlpha = 0;
  state.bossActive = false;
  state.bossesDefeated = 0;
  state.fragmentsPickedUp = [];
  state.textScale = 1;
  state.selectedChar = '0';
  state.permanentShrink = false;
  state.accessibilityMode = false;
  state.highContrast = false;
  fakeCtx.reset();
}

// ℤ player: char state built directly (data/characters.js is Task A's).
function intgPlayer() {
  const p = new Player('0');
  state.player = p;
  p.x = 500;
  p.y = 350;
  p.charCfg = { ...p.charCfg, intgMod3: true };
  return p;
}

// φ player: char state built directly (data/characters.js is Task A's).
function phiPlayer() {
  const p = new Player('0');
  state.player = p;
  p.x = 500;
  p.y = 350;
  p.charCfg = { ...p.charCfg, lifestealPct: 0.382, maxHp: 70 };
  p.maxHp = 70;
  p.hp = 70;
  p.lifestealPct = 0.382;
  return p;
}

// Enemy with controllable hp (established test pattern: lifecycle/events
// tests reassign maxHp directly).
function enemy(value, x, y, maxHp = 1e6) {
  const e = new Enemy(value, x, y, 'normal');
  e.maxHp = maxHp;
  e.hp = maxHp;
  return e;
}

// Land one step-1 sword hit on the enemy at `aimAngle`. Uses the internal
// swing+hook methods directly (no update()) so HP deltas are exact — no
// natural regen ticks, no cooldown gating. swingHitDone is marked so a
// later update() never re-resolves the same swing.
function swingOnce(p, aimAngle) {
  p.comboStep = 1;
  p._doSwing(aimAngle);
  p._applySwingHit();
  p.swingHitDone = true;
  p.attackDuration = 0;
}

const SWING_DMG = KatanaPlayer.STEP_DMG[0]; // 14 (value 0)

beforeEach(resetState);
afterEach(() => { window.rng = mulberry32(1); });

describe('ℤ Integers — mod-3 hit counter', () => {
  it('hits 1 and 2 on the same enemy do nothing; the 3rd fires the burst with correct damage', () => {
    const p = intgPlayer();
    const t = enemy(10, 600, 350, 100); // 100px in front, maxHp 100 → burst 25 (uncapped)
    const n1 = enemy(10, 700, 350);     // 100px behind t — outside the sword arc
    state.enemies = [t, n1];

    swingOnce(p, 0);
    expect(p.intgHits.get(t)).toBe(1);
    expect(n1.maxHp - n1.hp).toBe(0);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(false);

    swingOnce(p, 0);
    expect(p.intgHits.get(t)).toBe(2);
    expect(n1.maxHp - n1.hp).toBe(0);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(false);

    swingOnce(p, 0); // 3rd → burst (0.25 × 100 = 25)
    expect(p.intgHits.get(t)).toBe(0); // counter reset after the burst
    expect(n1.maxHp - n1.hp).toBe(25);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(true);
  });

  it('burst damage caps at 60 + 0.4×effectiveValue', () => {
    const p = intgPlayer(); // eff 0 → cap 60
    const t = enemy(10, 600, 350, 1000); // 0.25 × 1000 = 250 → capped 60
    const n1 = enemy(10, 700, 350);
    state.enemies = [t, n1];
    for (let i = 0; i < 3; i++) swingOnce(p, 0);
    expect(n1.maxHp - n1.hp).toBe(60);

    const p2 = intgPlayer();
    p2.value = 500; // eff 300 → cap 60 + 120 = 180
    const t2 = enemy(10, 600, 350, 1000); // 250 → capped 180
    const n2 = enemy(10, 700, 350);
    state.enemies = [t2, n2];
    for (let i = 0; i < 3; i++) swingOnce(p2, 0);
    expect(n2.maxHp - n2.hp).toBe(180);
  });

  it('AoE hits neighbors exactly once (snapshot semantics) and never the target', () => {
    const p = intgPlayer();
    const t = enemy(10, 600, 350, 100); // burst = 25
    const n1 = enemy(10, 700, 350);     // 100px from t — in burst range
    const n2 = enemy(10, 700, 300);     // ~111.8px from t — in burst range
    const far = enemy(10, 800, 350);    // 200px from t — outside 110px
    state.enemies = [t, n1, n2, far];

    for (let i = 0; i < 3; i++) swingOnce(p, 0);

    expect(n1.maxHp - n1.hp).toBe(25);  // exactly one burst hit each
    expect(n2.maxHp - n2.hp).toBe(25);
    expect(far.maxHp - far.hp).toBe(0); // out of range untouched
    // the target only ever took the 3 direct hits (12.6 each with ×0.9)
    expect(t.maxHp - t.hp).toBeCloseTo(3 * SWING_DMG * 0.9, 5);
  });

  it('counter resets when the target switches', () => {
    const p = intgPlayer();
    // a starts 40px closer so the + stance knockback (14px/hit) keeps it in
    // SLASH_RADIUS through the 5 swings this test lands (Wave B2 operators).
    const a = enemy(10, 560, 350, 1000); // in front (aim 0)
    const b = enemy(10, 400, 350, 1000); // behind (aim π)
    state.enemies = [a, b];

    swingOnce(p, 0); // a: 1
    swingOnce(p, 0); // a: 2
    swingOnce(p, Math.PI); // b: 1 — a's counter wiped
    expect(p.intgHits.get(a)).toBeUndefined();
    expect(p.intgHits.get(b)).toBe(1);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(false);

    swingOnce(p, 0); // a: 1 again (fresh)
    swingOnce(p, 0); // a: 2
    expect(p.intgHits.get(a)).toBe(2);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(false);

    swingOnce(p, 0); // a: 3 → burst
    expect(p.intgHits.get(a)).toBe(0);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(true);
  });

  it('counter resets after 0.8s idle', () => {
    const p = intgPlayer();
    // t starts 40px closer so the + stance knockback (14px/hit) keeps it in
    // SLASH_RADIUS through the 5 swings this test lands (Wave B2 operators).
    const t = enemy(10, 560, 350, 1000);
    state.enemies = [t];

    swingOnce(p, 0);
    swingOnce(p, 0);
    expect(p.intgHits.get(t)).toBe(2);

    for (let i = 0; i < 50; i++) p.update(1 / 60); // 0.833s idle
    expect(p.intgHits.size).toBe(0);
    expect(p.intgLastTarget).toBeNull();

    swingOnce(p, 0); // 1 (fresh — no burst)
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(false);
    swingOnce(p, 0); // 2
    swingOnce(p, 0); // 3 → burst
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(true);
  });

  it('the burst and its visuals consume ZERO rng (counting stub)', () => {
    const p = intgPlayer();
    const t = enemy(10, 600, 350, 1000);
    state.enemies = [t]; // no neighbors → burst has no damage target
    let draws = 0;
    window.rng = () => { draws++; return 0.5; };

    const counts = [];
    for (let i = 0; i < 3; i++) {
      const before = draws;
      swingOnce(p, 0);
      counts.push(draws - before);
    }
    // swings 1 and 2 draw identical VFX rng; swing 3 adds the burst on top —
    // if it consumed any rng, counts[2] would exceed counts[1].
    expect(counts[1]).toBeGreaterThan(0);
    expect(counts[2]).toBe(counts[1]);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(true);
    expect(state.particles.some(pr => pr.constructor.name === 'ExpandingRing')).toBe(true);
  });

  it('pistol and counter hits feed the mod-3 counter', () => {
    const p = intgPlayer();
    const t = enemy(10, 600, 350, 1000);
    const n1 = enemy(10, 700, 350);
    state.enemies = [t, n1];

    p.pistolCooldown = 0;
    p.shootPistol(0); // pistol: t hit 1
    expect(p.intgHits.get(t)).toBe(1);

    p.nearEnemyDuringDash = t;
    p.perfectDodgeWindow = 1;
    p.executeCounter(0); // counter: t hit 2
    expect(p.intgHits.get(t)).toBe(2);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(false);

    p.pistolCooldown = 0;
    p.shootPistol(0); // pistol: t hit 3 → burst
    expect(p.intgHits.get(t)).toBe(0);
    expect(n1.maxHp - n1.hp).toBeGreaterThan(0);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(true);
  });

  it('base damage is ×0.9', () => {
    const p = intgPlayer();
    const t = enemy(10, 600, 350, 1e6);
    state.enemies = [t];
    swingOnce(p, 0);
    expect(t.maxHp - t.hp).toBeCloseTo(SWING_DMG * 0.9, 5);

    const base = new Player('0');
    state.player = base;
    const t2 = enemy(10, 600, 350, 1e6);
    state.enemies = [t2];
    swingOnce(base, 0);
    expect(t2.maxHp - t2.hp).toBeCloseTo(SWING_DMG, 5);
  });

  it('other characters never run the mod-3 counter', () => {
    const p = new Player('0');
    state.player = p;
    const t = enemy(10, 600, 350, 1e6);
    state.enemies = [t];
    for (let i = 0; i < 5; i++) swingOnce(p, 0);
    expect(p.intgHits.size).toBe(0);
    expect(state.floatingTexts.some(f => f.text === '≡ 0 (mod 3)')).toBe(false);
  });
});

describe('φ Phi — lifesteal', () => {
  it('heals 38.2% of damage dealt', () => {
    const p = phiPlayer(); // maxHp 70
    p.hp = 40;
    p._healLifesteal(50); // 19.1 < 30 headroom — uncapped, exact math
    expect(p.hp).toBeCloseTo(40 + 50 * 0.382, 5);
  });

  it('heals through the real sword damage path', () => {
    const p = phiPlayer();
    p.hp = 40;
    const t = enemy(10, 600, 350, 1e6);
    state.enemies = [t];
    swingOnce(p, 0);
    const dealt = t.maxHp - t.hp; // 14 (no intg mult on phi)
    expect(dealt).toBeCloseTo(SWING_DMG, 5);
    expect(p.hp).toBeCloseTo(40 + dealt * 0.382, 5);
  });

  it('respects the hp cap', () => {
    const p = phiPlayer();
    p.hp = 69;
    p._healLifesteal(100);
    expect(p.hp).toBe(70);
    p.hp = 70; // full hp → stays capped
    p._healLifesteal(100);
    expect(p.hp).toBe(70);
  });

  it('heals 0 when lifestealPct is 0 — other characters unaffected', () => {
    const p = phiPlayer();
    p.lifestealPct = 0;
    p.hp = 40;
    p._healLifesteal(100);
    expect(p.hp).toBe(40);

    const base = new Player('0');
    base.hp = 40;
    base._healLifesteal(100);
    expect(base.hp).toBe(40);
  });

  it('a plain player takes no heal on a real sword hit', () => {
    const p = new Player('0');
    state.player = p;
    p.hp = 40;
    const t = enemy(10, 600, 350, 1e6);
    state.enemies = [t];
    swingOnce(p, 0);
    expect(p.hp).toBe(40);
  });

  it('does not break existing natural HP regen', () => {
    const p = phiPlayer();
    p.hp = 40;
    p.update(1 / 60);
    expect(p.hp).toBeCloseTo(40 + KatanaPlayer.REGEN + p.maxHp * KatanaPlayer.REGEN_SLOPE, 5);
  });
});

describe('φ Phi — maxHp + data wiring (Task A contract)', () => {
  it('a phi entry wires lifestealPct 0.382, maxHp 70 and the wave-20 gate', () => {
    const before = CHARACTERS['phi'];
    CHARACTERS['phi'] = {
      symbol: 'φ', name: 'Phi', desc: '', absorbMult: 1, startValue: 0,
      unlock: 'wave20', lifestealPct: 0.382, maxHp: 70,
    };
    try {
      const p = new Player('phi');
      expect(p.lifestealPct).toBe(0.382);
      expect(p.maxHp).toBe(70);
      expect(p.hp).toBe(70);
      state.bestWave = 0;
      expect(isCharacterUnlocked('phi')).toBe(false);
      state.bestWave = 19;
      expect(isCharacterUnlocked('phi')).toBe(false);
      state.bestWave = 20;
      expect(isCharacterUnlocked('phi')).toBe(true);
    } finally {
      if (before === undefined) delete CHARACTERS['phi'];
      else CHARACTERS['phi'] = before;
      state.bestWave = 0;
    }
  });

  it('a plain player keeps maxHp 85 and lifestealPct 0', () => {
    const p = new Player('0');
    expect(p.maxHp).toBe(85);
    expect(p.lifestealPct).toBe(0);
  });
});

describe('ℤ Integers — data wiring (Task A contract)', () => {
  it('an intg entry wires intgMod3, ×0.9 base and the wave-15 gate', () => {
    const before = CHARACTERS['intg'];
    CHARACTERS['intg'] = {
      symbol: 'ℤ', name: 'Integers', desc: '', absorbMult: 1, startValue: 0,
      unlock: 'wave15', intgMod3: true,
    };
    try {
      const p = new Player('intg');
      expect(p.charCfg.intgMod3).toBe(true);
      expect(p._damageMult()).toBeCloseTo(0.9, 10);
      state.bestWave = 0;
      expect(isCharacterUnlocked('intg')).toBe(false);
      state.bestWave = 15;
      expect(isCharacterUnlocked('intg')).toBe(true);
    } finally {
      if (before === undefined) delete CHARACTERS['intg'];
      else CHARACTERS['intg'] = before;
      state.bestWave = 0;
    }
  });
});

describe('φ Phi — golden-angle arc cosmetic (draw)', () => {
  it('draws the 137.5° golden echo arc for phi and stays draw-balanced', () => {
    state.selectedChar = 'phi';
    const p = new Player('0');
    p.x = 500;
    p.y = 350;
    p.swingSword(0); // step 1: slashActive, slashAngle 0
    const arcSpy = vi.spyOn(fakeCtx, 'arc');

    const depthBefore = fakeCtx.depth;
    p.draw();

    expect(fakeCtx.depth).toBe(depthBefore);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    // phiStart re-derives from the new 110° step-1 sweep (half = STEP_ARC[0]/2)
    const goldenStart = p.slashAngle + KatanaPlayer.GOLDEN_ANGLE - KatanaPlayer.STEP_ARC[0] / 2;
    expect(arcSpy.mock.calls.some((c) =>
      c[0] === 0 && c[1] === 0
      && Math.abs(c[2] - p.slashRadius) < 1e-9
      && Math.abs(c[3] - goldenStart) < 1e-6
    )).toBe(true);
  });

  it('no golden echo arc for any other character', () => {
    state.selectedChar = '0';
    const p = new Player('0');
    p.x = 500;
    p.y = 350;
    p.swingSword(0);
    const arcSpy = vi.spyOn(fakeCtx, 'arc');
    p.draw();
    const goldenStart = p.slashAngle + KatanaPlayer.GOLDEN_ANGLE - KatanaPlayer.STEP_ARC[0] / 2;
    expect(arcSpy.mock.calls.some((c) =>
      c[0] === 0 && c[1] === 0
      && Math.abs(c[2] - p.slashRadius) < 1e-9
      && Math.abs(c[3] - goldenStart) < 1e-6
    )).toBe(false);
    expect(fakeCtx.depth).toBe(0);
  });
});

describe('determinism (both chars)', () => {
  // playtest's playThrough hardcodes state.selectedChar = '0' (Task E owns
  // the harness and adds the char option in parallel), so determinism is
  // asserted via direct seeded sim loops driving the real update().
  function runSim(seed, charId) {
    window.rng = mulberry32(seed);
    localStorage.clear();
    state.selectedChar = charId;
    state.gameMode = 'endless';
    window.keys = {};
    initGame();
    state.gameRunning = true;
    state.gameOver = false;
    state.paused = false;
    state.epilogueShown = false;
    state.endless = false;
    state.textScale = 1;
    const p = state.player;
    p.hp = 5e8;
    p.maxHp = 1e9;
    p.invincible = 0;
    if (charId === 'intg') p.charCfg = { ...p.charCfg, intgMod3: true };
    if (charId === 'phi') p.lifestealPct = 0.382;

    for (let i = 0; i < 4000; i++) {
      update(1 / 60, 1 / 60);
      const e = state.enemies.find(en => !en.dead);
      if (e) {
        p.comboStep = 1;
        p._doSwing(Math.atan2(e.y - p.y, e.x - p.x));
        p._applySwingHit();
        p.swingHitDone = true;
        p.attackDuration = 0;
      }
    }
    return JSON.stringify([
      state.score, state.kills, state.wave, state.gameTime, state.combo,
      p.hp, p.value, state.enemies.length, state.particles.length,
      state.floatingTexts.filter(f => f.text === '≡ 0 (mod 3)').length,
    ]);
  }

  it('ℤ Integers: identical seed → identical playthrough', () => {
    const a = runSim(20260803, 'intg');
    const b = runSim(20260803, 'intg');
    expect(a).toBe(b);
  });

  it('φ Phi: identical seed → identical playthrough', () => {
    const a = runSim(20260803, 'phi');
    const b = runSim(20260803, 'phi');
    expect(a).toBe(b);
  });
});
