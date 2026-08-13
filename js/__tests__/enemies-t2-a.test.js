import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Enemy } from '../enemy.js';
import { state } from '../state.js';
import { Player } from '../player.js';
import { ENEMY_TYPES, ENEMY_UNLOCK_WAVE } from '../../data/enemies.js';
import { BARKS, SHAKE_MAP } from '../../data/lore.js';

// Stateful fake ctx (same contract as boss.test.js / enemy.test.js):
// save/restore push/pop a real stack so draw() save/restore balance is
// caught by the depth assertions.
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

// W8 tier-2 enemies owned by Task A (data entries are a cross-task contract:
// B/C implement against them).
const T2_IDS = ['inverse', 'denominator', 'mirror', 'modulus', 'matrix', 'zero', 'epsilon', 'vector', 'plotter', 'tangent'];

// Counts seeded rng() draws while the wrapped implementation keeps serving
// them — used to prove a mechanic consumes no randomness (determinism). The
// original (setup.js-seeded) rng is always restored via guard.restore().
const rngDraws = () => {
  const orig = window.rng;
  let draws = 0;
  window.rng = () => { draws++; return orig(); };
  return {
    restore: () => { window.rng = orig; },
    draws: () => draws,
  };
};

describe('W8 tier-2 enemy data (Task A contract)', () => {
  it.each(T2_IDS)('%s has a full ENEMY_TYPES entry', (id) => {
    const def = ENEMY_TYPES.find(t => t.id === id);
    expect(def).toBeTruthy();
    expect(def.weight).toBeGreaterThan(0);
    for (const k of ['hpMult', 'hpFlat', 'speedMin', 'speedScale', 'speedCap', 'sizeBase', 'sizeScale', 'sizeCap', 'dmgMult']) {
      expect(typeof def[k]).toBe('number');
    }
  });

  it.each(T2_IDS)('%s has an unlock wave in the 10-50 band', (id) => {
    const w = ENEMY_UNLOCK_WAVE[id];
    expect(typeof w).toBe('number');
    expect(w).toBeGreaterThanOrEqual(10);
    expect(w).toBeLessThanOrEqual(50);
  });

  it.each(T2_IDS)('%s has a lore BARKS line', (id) => {
    expect(typeof BARKS[id]).toBe('string');
    expect(BARKS[id].length).toBeGreaterThan(0);
  });

  it.each(T2_IDS)('%s has a SHAKE_MAP entry', (id) => {
    expect(SHAKE_MAP[id]).toBeGreaterThan(0);
  });
});

describe('W8 INVERSE f⁻¹ — counter retaliation (Task A)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 1;
    state.kills = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones = new Set();
    state.hitstop = 0;
    state.gameTime = 0;
    fakeCtx.reset();
  });
  const stubPlayer = () => ({ x: 500, y: 400, value: 10, size: 40, takeDamage: vi.fn() });

  it('a counter hit (source "counter") fires a 1.5× shockwave once per counter', () => {
    const e = new Enemy(10, 900, 100, 'inverse');
    const p = stubPlayer();
    const hpBefore = e.hp;
    e.takeDamage(100, p, 'counter');
    expect(p.takeDamage).toHaveBeenCalledTimes(1);
    expect(p.takeDamage).toHaveBeenCalledWith(150);
    expect(e.hp).toBe(hpBefore - 100); // the counter still lands
  });

  it('the counter STILL kills it — retaliation is a consequence, not a negation', () => {
    const e = new Enemy(10, 900, 100, 'inverse');
    const p = stubPlayer();
    e.takeDamage(99999, p, 'counter');
    expect(p.takeDamage).toHaveBeenCalledTimes(1);
    expect(p.takeDamage).toHaveBeenCalledWith(99999 * 1.5);
    expect(e.dead).toBe(true);
    expect(e.dissolveTimer).toBeGreaterThan(0);
  });

  it('does not retaliate on non-counter sources (sword/pistol/burn/burst)', () => {
    const e = new Enemy(10, 900, 100, 'inverse');
    const p = stubPlayer();
    e.takeDamage(50, p);           // default source (sword/pistol path)
    e.takeDamage(50, p, 'burn');   // ∫ burn DoT
    e.takeDamage(50, p, 'burst');  // ! Factorial Burst AoE
    e.takeDamage(50, p, 'mod3');   // ℤ mod-3 counter — NOT a perfect-dodge counter
    expect(p.takeDamage).not.toHaveBeenCalled();
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it('a hit that never lands does not retaliate (dying guard)', () => {
    const e = new Enemy(10, 900, 100, 'inverse');
    const p = stubPlayer();
    e.dissolveTimer = 0.4; // mid-death — takeDamage refuses the hit
    e.takeDamage(50, p, 'counter');
    expect(p.takeDamage).not.toHaveBeenCalled();
    expect(e.dead).toBe(false);
  });
});

describe('W8 DENOMINATOR p/q — anti-camp buff (Task A)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 1;
    state.kills = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones = new Set();
    state.hitstop = 0;
    state.gameTime = 0;
    fakeCtx.reset();
  });
  it('player idle for 1.5s → +200% speed, +50% damage, one fodder spawned via _spawnQueue', () => {
    const e = new Enemy(10, 900, 100, 'denominator');
    state.player.x = 500; state.player.y = 350;
    e.update(1 / 60); // primes the last-seen position
    const baseSpeed = e.baseSpeed;
    const baseDmg = e.baseDamage;
    for (let i = 0; i < 91; i++) e.update(1 / 60); // ≥ 1.5s of standing still (float-safe)
    expect(e.denActive).toBe(true);
    expect(e.speed).toBe(baseSpeed * 3);
    expect(e.damage).toBe(Math.floor(baseDmg * 1.5));
    const fodder = state._spawnQueue.filter(en => en instanceof Enemy && en.type === 'fast');
    expect(fodder.length).toBe(1); // exactly one per activation
  });

  it('the buff does not stack while the player keeps standing still', () => {
    const e = new Enemy(10, 900, 100, 'denominator');
    state.player.x = 500; state.player.y = 350;
    e.update(1 / 60);
    const baseSpeed = e.baseSpeed;
    const baseDmg = e.baseDamage;
    for (let i = 0; i < 90 * 5; i++) e.update(1 / 60); // 7.5s idle
    expect(e.speed).toBe(baseSpeed * 3); // still ×3, not ×9
    expect(e.damage).toBe(Math.floor(baseDmg * 1.5));
    expect(state._spawnQueue.filter(en => en instanceof Enemy).length).toBe(1);
  });

  it('player movement resets the buff and the timer', () => {
    const e = new Enemy(10, 900, 100, 'denominator');
    state.player.x = 500; state.player.y = 350;
    e.update(1 / 60);
    for (let i = 0; i < 91; i++) e.update(1 / 60);
    expect(e.denActive).toBe(true);
    state.player.x = 600; // player moves
    e.update(1 / 60);
    expect(e.denActive).toBe(false);
    expect(e.speed).toBe(e.baseSpeed);
    expect(e.damage).toBe(e.baseDamage);
    expect(e.denIdleTimer).toBe(0);
  });

  it('re-activates after a fresh 1.5s idle — once per activation, repeatable', () => {
    const e = new Enemy(10, 900, 100, 'denominator');
    state.player.x = 500; state.player.y = 350;
    e.update(1 / 60);
    for (let i = 0; i < 91; i++) e.update(1 / 60);
    state.player.x = 600; // move → reset
    e.update(1 / 60);
    for (let i = 0; i < 91; i++) e.update(1 / 60); // idle again
    expect(e.denActive).toBe(true);
    expect(state._spawnQueue.filter(en => en instanceof Enemy).length).toBe(2);
  });
});

describe('W8 MIRROR e — 6s value copy (Task A)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 1;
    state.kills = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones = new Set();
    state.hitstop = 0;
    state.gameTime = 0;
    fakeCtx.reset();
  });
  it('pins its display glyph to e', () => {
    const e = new Enemy(10, 900, 100, 'mirror');
    expect(e.displayNumber).toBe('e');
  });

  it('copies the player effective value on the 6s gameTime boundary, then re-scales HP/damage', () => {
    const e = new Enemy(10, 900, 100, 'mirror');
    const p = state.player;
    p.x = 500; p.y = 350;
    p.value = 30;
    const startHp = e.maxHp;
    e.update(1 / 60); // gameTime 1/60 — no sync yet
    expect(e.value).toBe(10);

    state.gameTime = 6; // boundary crossed
    e.update(1 / 60);
    expect(e.value).toBe(30); // effectiveValue(30) = 30
    // constructor formula at wave 1 (fold 1.12, no anomaly, ×3 pool):
    //   floor(floor((30 * 2 + 6) * 1.12) * 3)
    expect(e.maxHp).toBe(Math.floor(Math.floor((30 * 2 + 6) * 1.12) * 3));
    expect(e.hp).toBe(e.maxHp); // the copy refills the pool
    // damage = floor((3 + 30*1.2) * 5 * 1.12^0.36)
    expect(e.damage).toBe(Math.floor((3 + 30 * 1.2) * 5 * Math.pow(1.12, 0.36)));
    expect(e.maxHp).toBeGreaterThan(startHp);
  });

  it('does not re-sync mid-interval and syncs again on the next boundary (deterministic)', () => {
    const e = new Enemy(10, 900, 100, 'mirror');
    const p = state.player;
    p.x = 500; p.y = 350;
    p.value = 30;
    state.gameTime = 6;
    e.update(1 / 60);
    expect(e.value).toBe(30);

    p.value = 77;
    state.gameTime = 6.5; // still in the same 6s slot
    e.update(1 / 60);
    expect(e.value).toBe(30); // unchanged — the economy bites on the boundary

    state.gameTime = 12; // next boundary
    e.update(1 / 60);
    expect(e.value).toBe(77);
  });

  it('the 6s sync consumes zero rng() (fully deterministic copy)', () => {
    const e = new Enemy(10, 900, 100, 'mirror');
    const p = state.player;
    p.x = 500; p.y = 350;
    p.value = 30;
    const guard = rngDraws();
    try {
      state.gameTime = 6;
      for (let i = 0; i < 3; i++) e.update(1 / 60);
      state.gameTime = 12;
      for (let i = 0; i < 3; i++) e.update(1 / 60);
      expect(guard.draws()).toBe(0);
    } finally {
      guard.restore();
    }
  });
});

describe('W8-A draw balance + accessibility (Task A)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 1;
    state.kills = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones = new Set();
    state.hitstop = 0;
    state.gameTime = 0;
    state.accessibilityMode = false;
    state.textScale = 1;
    fakeCtx.reset();
  });
  afterEach(() => {
    state.accessibilityMode = false;
    state.textScale = 1;
  });

  const drawFor = (type, setup) => {
    fakeCtx.reset();
    const e = new Enemy(10, 900, 100, type);
    if (setup) setup(e);
    e.draw();
    return e;
  };

  it('inverse, denominator and mirror all draw with balanced save/restore and alpha', () => {
    for (const type of ['inverse', 'denominator', 'mirror']) {
      drawFor(type);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
    }
  });

  it('denominator draws balanced in both the idle-fill and buffed states', () => {
    drawFor('denominator', e => { e.denIdleTimer = 0.9; e.denActive = false; });
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    drawFor('denominator', e => { e.denIdleTimer = 0; e.denActive = true; });
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('all three draw balanced under accessibilityMode (reduce-motion)', () => {
    state.accessibilityMode = true;
    for (const type of ['inverse', 'denominator', 'mirror']) {
      drawFor(type, e => { if (type === 'denominator') e.denActive = true; });
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
    }
  });

  it('the f⁻¹ label font scales with state.textScale', () => {
    const readFont = () => {
      fakeCtx.reset();
      let font = null;
      const spy = vi.spyOn(fakeCtx, 'fillText').mockImplementation(function () {
        if (arguments[0] === 'f⁻¹') font = this.font;
      });
      drawFor('inverse');
      spy.mockRestore();
      return font;
    };
    state.textScale = 1;
    expect(readFont()).toBe('10px "Times New Roman", serif');
    state.textScale = 2;
    expect(readFont()).toBe('20px "Times New Roman", serif');
  });
});

describe('W8-A determinism: no Math.random in gameplay paths (spy guard)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 1;
    state.kills = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones = new Set();
    state.hitstop = 0;
    state.gameTime = 0;
    fakeCtx.reset();
  });
  it('inverse retaliation, denominator idle cycle, and mirror sync consume zero Math.random', () => {
    const mathSpy = vi.spyOn(Math, 'random');
    try {
      // inverse: a counter hit + a killing counter
      const inv = new Enemy(10, 900, 100, 'inverse');
      const p = { x: 500, y: 400, value: 10, size: 40, takeDamage: vi.fn() };
      inv.takeDamage(60, p, 'counter');
      inv.takeDamage(99999, p, 'counter');
      // denominator: full idle activation + movement reset
      const den = new Enemy(10, 900, 100, 'denominator');
      state.player.x = 500; state.player.y = 350;
      den.update(1 / 60);
      for (let i = 0; i < 91; i++) den.update(1 / 60);
      state.player.x = 600;
      den.update(1 / 60);
      // mirror: two boundary syncs
      const mir = new Enemy(10, 900, 100, 'mirror');
      state.player.value = 30;
      state.gameTime = 6;
      mir.update(1 / 60);
      state.gameTime = 12;
      mir.update(1 / 60);
      expect(mathSpy).not.toHaveBeenCalled();
    } finally {
      mathSpy.mockRestore();
    }
  });
});
