// skills-e.test.js — Wave 7 Task E: W4 SQUARE Charged Pistol (tiers,
// penetration, speed slow, dash-no-cancel, auto-fire interaction), R2 ROUND
// UP cashout, E2 reflection budget-close + draw tint, and the charAbsorbMult
// wiring at the main.js absorb sites.
//
// Patterns follow skills-d.test.js (real Player + real Enemy, exact
// assertions) and projectile-effects.test.js (stateful fake ctx for
// draw-time checks). Every skill is rng()-only — assertions are exact where
// no rng is consumed, and range-bounded where the seeded chaos hook draws.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { EnemyProjectile } from '../enemy-projectile.js';
import { Pickup } from '../powerups.js';
import { LaserTracer, ExpandingRing } from '../effects.js';
import { charAbsorbMult } from '../katana-player.js';
import { state } from '../state.js';
import { initGame, update } from '../main.js';
import { DEFAULT_KEYS } from '../../data/keys.js';

// Stateful fake ctx (same semantics as skills-d.test.js): records the
// fillStyle in force at each arc() call so draw-time colors (the E2
// reflected tint) can be asserted without coupling to paint order.
const fakeCtx = vi.hoisted(() => {
  const makeBase = () => [{ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 }];
  const ctx = {
    __stack: makeBase(),
    fillAtArc: [],
    reset() { this.__stack = makeBase(); this.fillAtArc = []; },
    get depth() { return this.__stack.length - 1; },
    get top() { return this.__stack[this.__stack.length - 1]; },
    get globalAlpha() { return this.top.alpha; },
    set globalAlpha(v) { this.top.alpha = v; },
    save() { this.__stack.push({ ...this.top }); },
    restore() { if (this.__stack.length > 1) this.__stack.pop(); },
    translate(x, y) { this.top.tx += x; this.top.ty += y; },
    scale(x, y) { this.top.sx *= x; this.top.sy *= y; },
    rotate() {}, beginPath() {}, fill() {}, stroke() {}, fillRect() {},
    moveTo() {}, lineTo() {}, setLineDash() {}, fillText() {}, strokeText() {},
    arc() { this.fillAtArc.push(this.fillStyle); },
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    lineDashOffset: 0,
  };
  return ctx;
});

vi.mock('../canvas.js', () => ({ ctx: fakeCtx, W: 1000, H: 700, wrapCtxDepth: () => {}, flushCtxDepth: () => {} }));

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
  state.roundUpCd = 0;
  state.pistolCharge = 0;
  state.selectedChar = '0';
  state.hitstop = 0;
  state.screenShake = 0;
  state.score = 0;
  state.kills = 0;
  state.wave = 0;
  state.nextShotUnequal = false;
  window.keys = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    window.keyBindings[action] = [...keys];
  }
  fakeCtx.reset();
}

// Full main.js context: initGame + running + parked wave machine (no spawns,
// no wave-clear — the arena holds exactly what the test places).
function freshGame(char = '0') {
  state.selectedChar = char;
  state.gameMode = 'normal';
  state.endless = false;
  state._spawnQueue = [];
  state.epilogueShown = false;
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  state.paused = false;
  window.keys = {};
  state.waveState = 'rest';
  state.waveTimer = -1e6;
  const p = state.player;
  p.x = 500;
  p.y = 350;
  p.invincible = 0;
  return p;
}

function enemyAt(x, y, value = 10, type = 'normal') {
  const e = new Enemy(value, x, y, type);
  return e;
}

function mouseDownAt(button, x, y) {
  const canvas = document.getElementById('gameCanvas');
  canvas.dispatchEvent(new MouseEvent('mousedown', { button, clientX: x, clientY: y, bubbles: true }));
}

function mouseUp(button) {
  window.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true }));
}

function pressKey(key) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key }));
}

function releaseKey(key) {
  window.keys[key] = false;
  document.dispatchEvent(new KeyboardEvent('keyup', { key }));
}

// W4 SQUARE damage helpers: char '0' with value 0 → damage = 14 × tier ×
// _damageMult (exactly 1.0 with no buffs). A 'normal' enemy at value 10 has
// hp = (10×2 + 5) × 3 = 75 (the W5/Task-B triple-HP fold-in).
function pistolEnemy() {
  return enemyAt(600, 350, 10, 'normal');
}

describe('W4 SQUARE — charged pistol tiers (Task E)', () => {
  beforeEach(resetState);

  it('charge tiers: 0.25s → ×1, 0.45s → ×2, 0.8s → ×4', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500; p.y = 350; p.value = 0;

    const tap = pistolEnemy(); state.enemies = [tap];
    p.fireChargedPistol(0, 0.25);
    expect(tap.hp).toBeCloseTo(75 - 14, 5); // ×1

    p.pistolCooldown = 0;
    const mid = pistolEnemy(); state.enemies = [mid];
    p.fireChargedPistol(0, 0.45);
    expect(mid.hp).toBeCloseTo(75 - 28, 5); // ×2

    p.pistolCooldown = 0;
    const full = pistolEnemy(); state.enemies = [full];
    p.fireChargedPistol(0, 0.8);
    expect(full.hp).toBeCloseTo(75 - 56, 5); // ×4
  });

  it('exact boundary handling: 0.3s starts ×2, 0.6s starts ×4', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500; p.y = 350; p.value = 0;

    p.pistolCooldown = 0;
    const under2 = pistolEnemy(); state.enemies = [under2];
    p.fireChargedPistol(0, 0.29);
    expect(under2.hp).toBeCloseTo(75 - 14, 5);

    p.pistolCooldown = 0;
    const at2 = pistolEnemy(); state.enemies = [at2];
    p.fireChargedPistol(0, 0.30);
    expect(at2.hp).toBeCloseTo(75 - 28, 5);

    p.pistolCooldown = 0;
    const under4 = pistolEnemy(); state.enemies = [under4];
    p.fireChargedPistol(0, 0.59);
    expect(under4.hp).toBeCloseTo(75 - 28, 5);

    p.pistolCooldown = 0;
    const at4 = pistolEnemy(); state.enemies = [at4];
    p.fireChargedPistol(0, 0.60);
    expect(at4.hp).toBeCloseTo(75 - 56, 5);
  });

  it('shootPistol is a tier-1 tap (the keyboard gun path is unchanged)', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500; p.y = 350; p.value = 0;
    const e = pistolEnemy();
    state.enemies = [e];
    expect(p.shootPistol(0)).toBe(true);
    expect(e.hp).toBeCloseTo(75 - 14, 5);
  });

  it('tiers 2+ penetrate: every enemy on the line takes the full tier damage; the tap only the nearest', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500; p.y = 350; p.value = 0;

    const near = pistolEnemy();          // 100px away
    const far = enemyAt(650, 350, 10, 'normal'); // 150px away, same line
    state.enemies = [far, near];

    // tap → only the nearest is hit (full tier damage, ×1)
    p.fireChargedPistol(0, 0);
    expect(near.hp).toBeCloseTo(75 - 14, 5);
    expect(far.hp).toBe(75);

    // ×2 charge → both take 28
    p.pistolCooldown = 0;
    const n2 = pistolEnemy(); const f2 = enemyAt(650, 350, 10, 'normal');
    state.enemies = [f2, n2];
    p.fireChargedPistol(0, 0.45);
    expect(n2.hp).toBeCloseTo(75 - 28, 5);
    expect(f2.hp).toBeCloseTo(75 - 28, 5);
  });

  it('enemies off the line are untouched even at full charge', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500; p.y = 350; p.value = 0;
    const lined = pistolEnemy();
    const off = enemyAt(600, 300, 10, 'normal'); // 50px off the 0° line
    state.enemies = [lined, off];
    p.fireChargedPistol(0, 0.8);
    expect(lined.hp).toBeCloseTo(75 - 56, 5);
    expect(off.hp).toBe(75);
  });

  it('tier-1 tap lands when aimed at the enemy BODY, not the center needle (GoCombat 2026-08-11)', () => {
    // Regression for "enemies are not dying": the old 0.6·size+6 corridor
    // (±21-24px for wave enemies) made shots miss unless the aim threaded
    // the enemy's exact center — lethal at the 400-600px range where
    // enemies live before they converge. A size-30 normal at 30px off-axis
    // (old corridor 24 → miss) is a shot on the drawn body and MUST land
    // (new corridor 1.2·30+8 = 44 → hit). Damage/rng untouched.
    const p = new Player('0');
    state.player = p;
    p.x = 500; p.y = 350; p.value = 0;
    const body = enemyAt(600, 320, 10, 'normal'); // 30px off the 0° line
    state.enemies = [body];
    p.fireChargedPistol(0, 0);
    expect(body.hp).toBeCloseTo(75 - 14, 5);
    // Genuine-miss contract stays intact: 50px off-axis is still a miss.
    p.pistolCooldown = 0;
    const clear = enemyAt(600, 300, 10, 'normal');
    state.enemies = [clear];
    p.fireChargedPistol(0, 0);
    expect(clear.hp).toBe(75);
    expect(state.projectiles).toHaveLength(0); // still a hitscan, no spawns
  });

  it('CHARGED tiers keep the validated narrow corridor — 30px off-axis stays a miss (GoCombat 2026-08-11)', () => {
    // Judge challenge: the aim-feel widening is scoped to the tier-1 TAP
    // (single-hit, balance-neutral). Tier-2+ PENETRATE every enemy on the
    // line, so their corridor must stay 0.6·size+6 — a 30px off-axis enemy
    // (outside 24, inside the tap's 44) must NOT take charged damage.
    const p = new Player('0');
    state.player = p;
    p.x = 500; p.y = 350; p.value = 0;
    const near = pistolEnemy();
    const off = enemyAt(600, 320, 10, 'normal'); // 30px off the 0° line
    state.enemies = [near, off];
    p.fireChargedPistol(0, 0.45); // tier-2 ×2
    expect(near.hp).toBeCloseTo(75 - 28, 5);
    expect(off.hp).toBe(75); // penetration reach unchanged by the tap fix
  });

  it('beam thickness scales with tier (3/6/9)', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500; p.y = 350; p.value = 0;
    const widths = [];
    for (const chargeSec of [0, 0.45, 0.8]) {
      p.pistolCooldown = 0;
      state.enemies = [pistolEnemy()];
      state.particles = [];
      p.fireChargedPistol(0, chargeSec);
      const beam = state.particles.find(pt => pt instanceof LaserTracer);
      widths.push(beam ? beam.width : -1);
    }
    expect(widths).toEqual([3, 6, 9]);
  });
});

describe('W4 SQUARE — input lifecycle (main.js)', () => {
  beforeEach(() => { resetState(); freshGame(); });

  it('mousedown starts the charge; it accumulates at 1s/s and caps at 1.0s', () => {
    mouseDownAt(0, 600, 350);
    expect(state.player.pistolCharging).toBe(true);
    expect(state.pistolCharge).toBe(0);
    for (let i = 0; i < 30; i++) update(1 / 60, 1 / 60);
    expect(state.pistolCharge).toBeCloseTo(0.5, 3);
    for (let i = 0; i < 90; i++) update(1 / 60, 1 / 60); // +1.5s of charge
    expect(state.pistolCharge).toBe(1.0); // capped at full
  });

  it('a quick tap fires a tier-1 shot on release (mouseup path)', () => {
    const e = pistolEnemy();
    state.enemies = [e];
    mouseDownAt(0, 600, 350);
    for (let i = 0; i < 15; i++) update(1 / 60, 1 / 60); // 0.25s → ×1
    mouseUp(0);
    expect(state.player.pistolCharging).toBe(false);
    expect(state.pistolCharge).toBe(0);
    expect(e.hp).toBeCloseTo(75 - 14, 5);
  });

  it('a held charge fires the ×4 shot on release', () => {
    const e = pistolEnemy();
    state.enemies = [e];
    mouseDownAt(0, 600, 350);
    for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60); // 1.0s → ×4
    mouseUp(0);
    expect(e.hp).toBeCloseTo(75 - 56, 5);
  });

  it('dash does NOT cancel the charge — the release still fires (dash-cancel disabled)', () => {
    const e = enemyAt(800, 350, 10, 'normal'); // past the dash path (500→650)
    state.enemies = [e];
    mouseDownAt(0, 800, 350);
    for (let i = 0; i < 30; i++) update(1 / 60, 1 / 60); // 0.5s → ×2
    state.player.dash();
    expect(state.player.pistolCharging).toBe(true); // charge survived the dash
    for (let i = 0; i < 18; i++) update(1 / 60, 1 / 60); // charge keeps accumulating
    mouseUp(0);
    expect(state.pistolCharge).toBe(0);
    expect(e.hp).toBeCloseTo(75 - 56, 5); // 0.8s total → ×4
  });

  it('blur clears the charge without firing', () => {
    const e = pistolEnemy();
    state.enemies = [e];
    mouseDownAt(0, 600, 350);
    for (let i = 0; i < 30; i++) update(1 / 60, 1 / 60);
    window.keys = {}; // blur clears all held keys
    update(1 / 60, 1 / 60);
    expect(state.player.pistolCharging).toBe(false);
    expect(state.pistolCharge).toBe(0);
    expect(e.hp).toBe(75); // no shot fired
  });

  it('move speed ×0.85 while charging', () => {
    const p = state.player;
    p.pistolCharging = false;
    window.keys['a'] = true;
    for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60);
    const freeMove = p.x - 500;

    freshGame();
    const p2 = state.player;
    p2.pistolCharging = true;
    window.keys['a'] = true;
    window.keys['mouse1'] = true; // held LMB keeps the charge alive (update() cancels otherwise)
    for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60);
    const slowMove = p2.x - 500;

    expect(Math.abs(freeMove)).toBeGreaterThan(0);
    expect(Math.abs(slowMove / freeMove)).toBeCloseTo(0.85, 3);
  });

  it('auto-fire is suspended while charging; the keyboard sword key still swings', () => {
    const p = state.player;
    const spy = vi.spyOn(p, 'swingSword');
    try {
      window.keyBindings.sword = ['j'];
      window.keys['j'] = true;
      mouseDownAt(0, 600, 350); // charging — auto-fire must not swing
      for (let i = 0; i < 30; i++) update(1 / 60, 1 / 60);
      expect(spy).not.toHaveBeenCalled();

      pressKey('j'); // a fresh keypress still swings (keyboard sword)
      expect(spy).toHaveBeenCalledTimes(1);

      mouseUp(0); // release → auto-fire resumes
      for (let i = 0; i < 40; i++) update(1 / 60, 1 / 60);
      expect(spy.mock.calls.length).toBeGreaterThan(1);
    } finally {
      spy.mockRestore();
      window.keys['j'] = false;
      window.keyBindings.sword = ['mouse3', 'mouse2'];
    }
  });
});

describe('E2 counter reflection — window close + draw tint (Task E)', () => {
  beforeEach(resetState);

  it('the reflection budget resets to 3 when the perfect-dodge window closes', () => {
    const p = new Player('0');
    state.player = p;
    p.perfectDodgeWindow = 0.5;
    p.nearEnemyDuringDash = {};
    p.reflectionBudget = 0; // fully spent mid-window
    for (let i = 0; i < 31; i++) p.update(1 / 60); // 0.5167s > 0.5s
    expect(p.perfectDodgeWindow).toBe(0);
    expect(p.reflectionBudget).toBe(3);
    expect(p.nearEnemyDuringDash).toBeNull();
  });

  it('a reflected projectile draws cyan (draw-time tint, no rng)', () => {
    const p = new Player('0');
    state.player = p;
    const proj = new EnemyProjectile(300, 200, 0, 10);
    proj.draw();
    const normalStyles = [...fakeCtx.fillAtArc];
    fakeCtx.reset();

    const refl = new EnemyProjectile(300, 200, 0, 10);
    refl.reflected = true;
    refl.draw();
    expect(normalStyles).toContain('#222');
    expect(normalStyles).not.toContain('#00e5ff');
    expect(fakeCtx.fillAtArc).toContain('#00e5ff');
  });
});

describe('R2 ROUND UP (Task E)', () => {
  beforeEach(() => {
    resetState();
    freshGame();
    window.keyBindings.sword = ['j']; // the keydown-driven tests press 'j'
  });

  function swordComboSetup(combo = 30) {
    const p = state.player;
    state.combo = combo;
    state.comboTimer = 5;
    const near = enemyAt(600, 350, 10, 'normal');   // 100px → inside the 200px burst
    const far = enemyAt(750, 350, 10, 'normal');    // 250px → outside
    state.enemies = [near, far];
    // One frame consumes the combo-25 milestone heal (the R2 cashout reuses
    // the milestone path — a fresh setup must not surprise the test with a
    // heal it did not request). hp is then set below the cap so the cashout's
    // +20 proves itself.
    update(1 / 60, 1 / 60);
    p.hp = p.maxHp - 20; // heal is exactly +20 — a full heal proves it applied
    return { p, near, far };
  }

  it('a 0.5s sword-key hold at 25+ combo cashes out: +20 heal, 200px burst, 8s cd', () => {
    const { p, near, far } = swordComboSetup();
    const hpBefore = p.hp;
    pressKey('j');
    for (let i = 0; i < 31; i++) update(1 / 60, 1 / 60); // 0.5167s ≥ 0.5s
    expect(p.hp).toBe(p.maxHp);                       // +20 heal (exactly full)
    expect(hpBefore).toBeLessThan(p.maxHp);
    expect(near.hp).toBeCloseTo(75 - 40, 5);          // 40 base burst (eff 0)
    expect(far.hp).toBe(75);                          // outside the burst
    expect(state.roundUpCd).toBeGreaterThan(7.9);     // armed at 8, already ticking
    expect(state.roundUpCd).toBeLessThanOrEqual(8);
    expect(state.floatingTexts.some(f => f.text === 'ROUND UP!')).toBe(true);
    expect(state.particles.some(pt => pt instanceof ExpandingRing)).toBe(true);
  });

  it('0.49s of hold does NOT cash out; releasing early fires the deferred tap swing', () => {
    const { p, near, far } = swordComboSetup();
    const spy = vi.spyOn(p, 'swingSword');
    try {
      pressKey('j');
      for (let i = 0; i < 29; i++) update(1 / 60, 1 / 60); // 0.4833s < 0.5s
      expect(spy).not.toHaveBeenCalled();               // no swing during the hold
      expect(p.hp).toBeGreaterThan(p.maxHp - 21);       // no heal (regen may tick up)
      expect(p.hp).toBeLessThan(p.maxHp);               // …and definitely no +20 cashout
      expect(state.roundUpCd).toBe(0);
      expect(near.hp).toBe(75);

      releaseKey('j');                                  // released early → deferred swing
      update(1 / 60, 1 / 60);                           // the hold resolves on the next frame
      expect(spy).toHaveBeenCalledTimes(1);
      expect(p.hp).toBeLessThan(p.maxHp);               // still no cashout heal
    } finally {
      spy.mockRestore();
    }
  });

  it('below 25 combo the press swings immediately (auto-fire behavior)', () => {
    const p = state.player;
    state.combo = 10;
    const spy = vi.spyOn(p, 'swingSword');
    try {
      pressKey('j');
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('the 8s internal cd blocks a second cashout — the press swings instead', () => {
    const { p } = swordComboSetup();
    pressKey('j');
    for (let i = 0; i < 31; i++) update(1 / 60, 1 / 60); // cash out
    expect(state.roundUpCd).toBeGreaterThan(7.9);
    expect(state.roundUpCd).toBeLessThanOrEqual(8);
    releaseKey('j');
    update(1 / 60, 1 / 60);

    // park the surviving enemies far away so their contact damage can't
    // perturb the second-phase hp assertion
    for (const e of state.enemies) { e.x = 900; e.y = 100; }

    // on cd: a fresh press must not re-charge the cashout
    const spy = vi.spyOn(p, 'swingSword');
    try {
      p.hp = p.maxHp - 20;
      pressKey('j');
      expect(spy).toHaveBeenCalledTimes(1);             // immediate swing
      for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60);
      expect(p.hp).toBeLessThan(p.maxHp);               // no second cashout heal
      expect(state.roundUpCd).toBeGreaterThan(0);       // cd still ticking
    } finally {
      spy.mockRestore();
    }
  });
});

describe('W7 charAbsorbMult wiring at the main.js absorb sites (Task E)', () => {
  beforeEach(() => { resetState(); freshGame(); });

  it('the hook is identity for non-NaN chars and rng-scaled (0.5–1.5) for NaN', () => {
    state.selectedChar = '0';
    expect(charAbsorbMult(10)).toBe(10);

    state.selectedChar = 'nan';
    window.rng = mulberry32(1);
    const a = charAbsorbMult(10);
    window.rng = mulberry32(1);
    const b = charAbsorbMult(10);
    expect(a).toBe(b);               // seeded → deterministic
    expect(a).toBeGreaterThanOrEqual(5);
    expect(a).toBeLessThanOrEqual(15);
  });

  it('value pickups absorb exactly +5 for Zero and a seeded 2.5–7.5 roll for NaN', () => {
    const p = freshGame('0');
    state.pickups = [new Pickup(p.x, p.y, 'value')];
    update(1 / 60, 1 / 60);
    expect(p.value).toBe(5);         // identity — stream untouched

    const pn = freshGame('nan');
    window.rng = mulberry32(42);
    state.pickups = [new Pickup(pn.x, pn.y, 'value')];
    update(1 / 60, 1 / 60);
    const chaosGain = pn.value;
    expect(chaosGain).toBeGreaterThanOrEqual(2.5);
    expect(chaosGain).toBeLessThanOrEqual(7.5);

    // determinism: identical setup → identical chaos roll
    const pn2 = freshGame('nan');
    window.rng = mulberry32(42);
    state.pickups = [new Pickup(pn2.x, pn2.y, 'value')];
    update(1 / 60, 1 / 60);
    expect(pn2.value).toBe(chaosGain);
  });

  it('the ∑ pickup scales its +10 and each vacuumed +5 through the hook', () => {
    const p = freshGame('0');
    state.pickups = [new Pickup(p.x, p.y, 'sum'), new Pickup(p.x + 60, p.y, 'value')];
    update(1 / 60, 1 / 60);
    expect(p.value).toBe(15);        // 10 + 5, both identity

    const pn = freshGame('nan');
    window.rng = mulberry32(7);
    state.pickups = [new Pickup(pn.x, pn.y, 'sum'), new Pickup(pn.x + 60, pn.y, 'value')];
    update(1 / 60, 1 / 60);
    expect(pn.value).toBeGreaterThanOrEqual(7.5); // 10×0.5 + 5×0.5
    expect(pn.value).toBeLessThanOrEqual(22.5);   // 10×1.5 + 5×1.5
  });
});
