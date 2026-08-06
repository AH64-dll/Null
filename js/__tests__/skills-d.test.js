// skills-d.test.js — Wave 7 Task D: W3 √ Root Reel, W5 ≠ Mismatch,
// E1 Finisher Momentum, E4 Combo-Scaled Counter Window.
//
// Patterns follow combat.test.js / player.test.js (real Player + real Enemy,
// delayed-hit resolution via update) and enemy.test.js (stateful fake ctx for
// draw-balance assertions). All four skills are deterministic — no rng, no
// Math.random — so every assertion is exact.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { KatanaPlayer } from '../katana-player.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { Boss } from '../boss.js';
import { state } from '../state.js';
import { hooks } from '../hooks.js';
import { ReelTether } from '../effects.js';
import { DEFAULT_KEYS, KEY_LABELS } from '../../data/keys.js';
import { initGame } from '../main.js';

// Stateful fake ctx (same semantics as enemy.test.js): save/restore push/pop
// a real stack of transform + globalAlpha so draw-balance can be asserted.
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
    moveTo() {}, lineTo() {}, setLineDash() {}, fillText() {}, strokeText() {},
    quadraticCurveTo() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    lineDashOffset: 0,
  };
  return ctx;
});

vi.mock('../canvas.js', () => ({ ctx: fakeCtx, W: 1000, H: 700, wrapCtxDepth: () => {}, flushCtxDepth: () => {} }));

function resetState() {
  state.player = null;
  state.enemies = [];
  state.particles = [];
  state.floatingTexts = [];
  state.pickups = [];
  state.powerups = [];
  state.projectiles = [];
  state.mathSymbols = [];
  state.waveState = 'active';
  state.waveSpawnCount = 9999;
  state.bossActive = false;
  state.gameOver = false;
  state.gameTime = 0;
  state.combo = 0;
  state.comboTimer = 0;
  state.hitstop = 0;
  state.screenShake = 0;
  state.score = 0;
  state.kills = 0;
  state.wave = 0;
  state.nextShotUnequal = false;
  window.keys = {};
  window.keyBindings = null;
  fakeCtx.reset();
}

function makePlayer(value = 0) {
  const p = new Player('0');
  state.player = p;
  p.x = 500;
  p.y = 350;
  p.value = value;
  p.reelCooldown = 0;
  return p;
}

function enemyAt(x, y, value = 10, type = 'normal') {
  const e = new Enemy(value, x, y, type);
  return e;
}

describe('data/keys.js — W3 reel binding (Task D)', () => {
  it('binds reel to the r key with a label', () => {
    expect(DEFAULT_KEYS.reel).toEqual(['r']);
    expect(KEY_LABELS.reel).toBeTypeOf('string');
  });
});

describe('W3 √ Root Reel (Task D)', () => {
  beforeEach(resetState);

  it('yanks the nearest eligible enemy to 60px in front of the player', () => {
    const p = makePlayer();
    const near = enemyAt(550, 350); // 50px away
    const far = enemyAt(700, 350);  // 200px away — also eligible but farther
    state.enemies = [far, near];
    expect(p.rootReel()).toBe(true);
    expect(near.x).toBeCloseTo(560, 5);
    expect(near.y).toBeCloseTo(350, 5);
    expect(Math.hypot(near.x - p.x, near.y - p.y)).toBeCloseTo(60, 5);
    expect(far.x).toBe(700);
    expect(far.y).toBe(350);
  });

  it('respects the 240px range gate (240 hits, 260 misses)', () => {
    const p = makePlayer();
    const edge = enemyAt(740, 350); // exactly 240px
    state.enemies = [edge];
    expect(p.rootReel()).toBe(true);
    expect(edge.x).toBeCloseTo(560, 5);

    const tooFar = enemyAt(760, 350); // 260px
    state.enemies = [tooFar];
    p.reelCooldown = 0;
    expect(p.rootReel()).toBe(false);
    expect(p.reelCooldown).toBe(0); // a failed reel does not eat the CD
    expect(tooFar.x).toBe(760);
  });

  it('gates on enemy value ≤ 200', () => {
    const p = makePlayer();
    const rich = enemyAt(550, 350, 300); // value 300 — excluded
    const ok = enemyAt(600, 350, 200);   // value 200 — eligible
    state.enemies = [rich, ok];
    p.rootReel();
    expect(rich.x).toBe(550);
    expect(ok.x).toBeCloseTo(560, 5);
  });

  it('deals 10 + 0.1×effectiveValue damage', () => {
    const p = makePlayer(50); // eff 50 → 10 + 5 = 15
    const e = enemyAt(550, 350);
    state.enemies = [e];
    const before = e.hp;
    p.rootReel();
    expect(before - e.hp).toBe(15);
    expect(e.dead).toBe(false);
  });

  it('stagger wires slowTimer: set to 0.4, consumed by update, movement locked', () => {
    const p = makePlayer();
    const e = enemyAt(550, 350);
    state.enemies = [e];
    p.rootReel();
    expect(e.slowTimer).toBe(0.4);

    // while staggered the enemy cannot move toward the player
    e.update(0.1);
    expect(e.slowTimer).toBeCloseTo(0.3, 5);
    expect(e.x).toBeCloseTo(560, 5);
    expect(e.y).toBeCloseTo(350, 5);

    // the stagger fully expires after 0.4s of updates
    for (let i = 0; i < 5; i++) e.update(0.1);
    expect(e.slowTimer).toBe(0);

    // and the enemy moves again once it has
    const xBefore = e.x;
    e.update(0.1);
    expect(e.x).not.toBe(xBefore);
  });

  it('elites resist: damage lands, but no pull and no stagger', () => {
    const p = makePlayer();
    const e = enemyAt(550, 350, 10, 'elite');
    state.enemies = [e];
    const before = e.hp;
    p.rootReel();
    expect(before - e.hp).toBe(10);
    expect(e.x).toBe(550);
    expect(e.y).toBe(350);
    expect(e.slowTimer).toBe(0);
    expect(p.reelTether).toBeNull();
  });

  it('bosses resist: damage lands, but no pull and no stagger', () => {
    const p = makePlayer();
    const b = new Boss(150, 550, 350, 5); // value ≤ 200, within range
    state.enemies = [b];
    const before = b.hp;
    p.rootReel();
    expect(before - b.hp).toBe(10);
    expect(b.x).toBe(550);
    expect(b.y).toBe(350);
    expect(b.slowTimer).toBeUndefined();
    expect(p.reelTether).toBeNull();
  });

  it('respects the 4s cooldown', () => {
    const p = makePlayer();
    const e = enemyAt(550, 350);
    state.enemies = [e];
    expect(p.rootReel()).toBe(true);
    expect(p.reelCooldown).toBe(4);
    expect(p.rootReel()).toBe(false); // on CD
    expect(e.x).toBeCloseTo(560, 5);  // no second pull
    p.update(4.1); // CD expires
    expect(p.rootReel()).toBe(true);
    expect(p.reelCooldown).toBe(4);
  });

  it('records the tether and ages it out (~0.3s)', () => {
    const p = makePlayer();
    const e = enemyAt(550, 350);
    state.enemies = [e];
    p.rootReel();
    expect(p.reelTether).toEqual({ x1: 550, y1: 350, x2: 560, y2: 350, t: 0.3 });
    p.update(0.2);
    expect(p.reelTether.t).toBeCloseTo(0.1, 5);
    p.update(0.2);
    expect(p.reelTether).toBeNull();
  });

  it('ReelTether glyph is draw-balanced at any t and rng-free', () => {
    ReelTether(100, 200, 400, 200, 0);    // live
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    ReelTether(100, 200, 400, 200, 10);   // expired → invisible, still balanced
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    ReelTether(100, 200, 400, 200, -1);   // pre-age → clamped, still balanced
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('player draw() renders the active tether without breaking draw balance', () => {
    const p = makePlayer();
    const e = enemyAt(550, 350);
    state.enemies = [e];
    p.rootReel();
    p.draw();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('handleAction routes the R key to rootReel', () => {
    const p = makePlayer();
    state.gameRunning = true;
    state.gameOver = false;
    state.paused = false;
    const e = enemyAt(550, 350);
    state.enemies = [e];
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    expect(p.reelCooldown).toBe(4);
    expect(e.x).toBeCloseTo(560, 5);
  });
});

describe('W5 ≠ Mismatch (Task D)', () => {
  beforeEach(resetState);

  it('arms nextShotUnequal on a perfect-dodge counter kill', () => {
    const p = makePlayer();
    const e = enemyAt(550, 350, 1);
    e.hp = 5;
    e.maxHp = 5;
    state.enemies = [e];
    p.perfectDodgeWindow = 1;
    p.nearEnemyDuringDash = e;
    p.executeCounter(0);
    expect(e.dead).toBe(true);
    expect(state.nextShotUnequal).toBe(true);
  });

  it('a counter that does not kill leaves the flag unset', () => {
    const p = makePlayer();
    const e = enemyAt(550, 350, 10); // hp 75 > counter 45
    state.enemies = [e];
    p.perfectDodgeWindow = 1;
    p.nearEnemyDuringDash = e;
    p.executeCounter(0);
    expect(e.dead).toBe(false);
    expect(state.nextShotUnequal).toBe(false);
  });

  it('the next pistol shot consumes the flag and ignores shields', () => {
    const p = makePlayer();
    const s = enemyAt(600, 350, 10, 'shield');
    s.shieldHp = 10;
    s.fractureStacks = 0; // isolate the shield-HP layer (fracture is a separate reduction)
    state.enemies = [s];
    state.nextShotUnequal = true;
    p.pistolCooldown = 0;
    p.shootPistol(0);
    expect(state.nextShotUnequal).toBe(false);
    expect(s.shieldHp).toBe(10);          // shield pool untouched
    expect(s.maxHp - s.hp).toBe(14);      // full damage lands on hp
  });

  it('without the flag the shield blocks as before', () => {
    const p = makePlayer();
    const s = enemyAt(600, 350, 10, 'shield');
    s.shieldHp = 50;
    state.enemies = [s];
    state.nextShotUnequal = false;
    p.pistolCooldown = 0;
    p.shootPistol(0);
    expect(s.shieldHp).toBe(36);          // shield absorbed 14
    expect(s.hp).toBe(s.maxHp);           // no hp damage
    expect(state.nextShotUnequal).toBe(false);
  });

  it('hits imaginary enemies mid-phase with the flag; blocked without', () => {
    const p = makePlayer();
    const im = enemyAt(600, 350, 10, 'imaginary');
    im.phaseTimer = 0.6; // > phaseInterval * 0.5 (0.45) — mid-phase
    state.enemies = [im];

    // without the flag: the phase-intangibility gate blocks the shot
    p.pistolCooldown = 0;
    p.shootPistol(0);
    expect(im.hp).toBe(im.maxHp);

    // with the flag: the shot bypasses the gate
    state.nextShotUnequal = true;
    p.pistolCooldown = 0;
    p.shootPistol(0);
    expect(im.maxHp - im.hp).toBe(14);
    expect(state.nextShotUnequal).toBe(false);
  });

  it('non-counter kills do not arm the flag (sword kill)', () => {
    const p = makePlayer();
    const e = enemyAt(550, 350, 1);
    e.hp = 5;
    e.maxHp = 5;
    state.enemies = [e];
    p.comboStep = 1;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    p.swingSword(0);
    p.update(0.1);
    p.update(0.1); // the delayed step-1 hit resolves at mid-sweep → kill
    expect(e.dead).toBe(true);
    expect(state.nextShotUnequal).toBe(false);
  });

  it('non-counter kills do not arm the flag (pistol kill)', () => {
    const p = makePlayer();
    const e = enemyAt(600, 350, 1);
    e.hp = 5;
    e.maxHp = 5;
    state.enemies = [e];
    p.pistolCooldown = 0;
    p.shootPistol(0);
    expect(e.dead).toBe(true);
    expect(state.nextShotUnequal).toBe(false);
  });

  it('an armed flag is consumed even when the shot misses', () => {
    const p = makePlayer();
    state.enemies = [];
    state.nextShotUnequal = true;
    p.pistolCooldown = 0;
    expect(p.shootPistol(0)).toBe(true);
    expect(state.nextShotUnequal).toBe(false);
  });

  it('takeDamage ignoreShield param: default false, explicit true bypasses shields', () => {
    const p = makePlayer();
    const s = enemyAt(600, 350, 10, 'shield');
    s.shieldHp = 50;
    s.fractureStacks = 0; // isolate the shield-HP layer (fracture is a separate reduction)
    // default (no 4th arg — every existing caller unchanged)
    s.takeDamage(14, p);
    expect(s.shieldHp).toBe(36);
    expect(s.hp).toBe(s.maxHp);
    // explicit true: bypasses the shield pool
    s.takeDamage(14, p, undefined, true);
    expect(s.shieldHp).toBe(36);
    expect(s.maxHp - s.hp).toBe(14);
  });

  it('nextShotUnequal resets to false in initGame', () => {
    state.nextShotUnequal = true;
    initGame();
    expect(state.nextShotUnequal).toBe(false);
  });
});

describe('E1 Finisher Momentum (Task D)', () => {
  beforeEach(resetState);

  // Value-1 enemy trimmed to hp 5 so step damage values stay exact.
  function weakEnemy(x, y) {
    const e = new Enemy(1, x, y, 'normal');
    e.hp = 5;
    e.maxHp = 5;
    return e;
  }

  // swing + advance past the mid-sweep hit (WINDUP + SWING_ACTIVE/2 = 0.17s)
  // so the delayed hit resolves.
  function swing(p, step, angle = 0) {
    p.comboStep = step;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    p.swingSword(angle);
    p.update(0.1);
    p.update(0.1);
  }

  it('a killing finisher keeps the combo at step 2 (not 1)', () => {
    const p = makePlayer();
    const e = weakEnemy(600, 350);
    state.enemies = [e];
    swing(p, 3);
    expect(e.dead).toBe(true);
    expect(p.comboStep).toBe(2);
  });

  it('chains 2→3→2→3 while every finisher kills', () => {
    const p = makePlayer();
    const e1 = weakEnemy(600, 350);
    state.enemies = [e1];
    swing(p, 3); // finisher kills → step 2
    expect(p.comboStep).toBe(2);

    // the next swing is a step 2 — still centered on the aim (direction
    // control), so a second enemy in the same arc zone dies → step 3
    const e2 = weakEnemy(600, 350);
    state.enemies = [e2];
    swing(p, 2);
    expect(e2.dead).toBe(true);
    expect(p.comboStep).toBe(3);

    // finisher kills again → back to step 2
    const e3 = weakEnemy(600, 350);
    state.enemies = [e3];
    swing(p, 3);
    expect(e3.dead).toBe(true);
    expect(p.comboStep).toBe(2);
  });

  it('a non-lethal finisher resolves back to step 1', () => {
    const p = makePlayer();
    const e = enemyAt(600, 350, 10); // hp 75 > step-3 dmg 20
    state.enemies = [e];
    swing(p, 3);
    expect(e.dead).toBe(false);
    expect(p.comboStep).toBe(1);
  });

  it('a step-2 kill still advances to step 3 (momentum only bends finishers)', () => {
    const p = makePlayer();
    const e = weakEnemy(600, 350); // step-2 arc is centered on the aim
    state.enemies = [e];
    swing(p, 2);
    expect(e.dead).toBe(true);
    expect(p.comboStep).toBe(3);
  });

  it('a whiffed finisher resets to step 1', () => {
    const p = makePlayer();
    state.enemies = [];
    swing(p, 3);
    expect(p.comboStep).toBe(1);
  });

  it('the W6 finisherKill hook still fires exactly once on a killing finisher', () => {
    const spy = vi.spyOn(hooks, 'emit');
    try {
      const p = makePlayer();
      const e = weakEnemy(600, 350);
      state.enemies = [e];
      swing(p, 3);
      const finisherCalls = spy.mock.calls.filter(c => c[0] === 'finisherKill');
      expect(finisherCalls).toHaveLength(1);
      expect(finisherCalls[0][1].enemy).toBe(e);
      expect(finisherCalls[0][1].enemy.dead).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('E4 Combo-Scaled Counter Window (Task D)', () => {
  beforeEach(resetState);

  function dashNear(p, x, y) {
    const e = new Enemy(10, x, y, 'kMelee');
    state.enemies = [e];
    p.dashCooldown = 0;
    p.dashTimer = 0;
    p.dash();
    return e;
  }

  it('window is the base 1.2s at combo 0', () => {
    const p = makePlayer();
    state.combo = 0;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(1.2, 5);
  });

  it('window scales linearly: +0.04s per combo point (combo 10 → 1.6)', () => {
    const p = makePlayer();
    state.combo = 10;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(1.6, 5);
  });

  it('window clamps at 2.2s from combo 25 on', () => {
    const p = makePlayer();
    state.combo = 25;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(2.2, 5);
    state.combo = 200;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(2.2, 5);
  });

  it('reads the combo at set-time (window shrinks as the combo decays)', () => {
    const p = makePlayer();
    state.combo = 25;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(2.2, 5);
    // a second perfect dodge after the combo decayed uses the new value
    p.perfectDodgeWindow = 0;
    state.combo = 5;
    p.dashCooldown = 0;
    p.dashTimer = 0;
    p.dash();
    expect(p.perfectDodgeWindow).toBeCloseTo(1.4, 5);
  });
});
