// enemies-t2-c.test.js — Wave 8 (Task C): ε epsilon, î vector, f(x) plotter,
// tangent. OWNERSHIP: this file tests ONLY the four W8 mechanics hosted in
// js/enemy.js (constructor/update/draw branches). data/enemies.js entries are
// Task A's — enemies are CONSTRUCTED here with forcedType; every def read in
// the constructor falls back to defaults, so these tests run with or without
// Task A's data having landed.
//
// DETERMINISM CANARY: none of the four mechanics consume rng (epsilon: no
// randomness; vector: constant orbit + fixed shot interval; plotter: pure
// timer math; tangent: same homing pattern as existing enemies). The final
// soak asserts Math.random is never called across constructor + update + draw.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Enemy } from '../enemy.js';
import { EnemyProjectile } from '../enemy-projectile.js';
import { state } from '../state.js';
import { Player } from '../player.js';

// Stateful fake ctx (same semantics as enemy.test.js / draw-state.test.js):
// save/restore push/pop a real stack of transform + globalAlpha so draw
// balance can be asserted on depth/alpha.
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

vi.mock('../audio.js', () => ({
  initAudio: vi.fn(), suspendAudio: vi.fn(), resumeAudio: vi.fn(),
  playSlash: vi.fn(), playHit: vi.fn(), playKill: vi.fn(), playDash: vi.fn(),
  playBossAppear: vi.fn(), playWave: vi.fn(), playGun: vi.fn(),
  playPerfectDodge: vi.fn(), playWaveComplete: vi.fn(), playHeartbeat: vi.fn(),
  playHitConfirm: vi.fn(), playBlock: vi.fn(), playExplosion: vi.fn(),
  playBossPhaseStinger: vi.fn(), playCounterStinger: vi.fn(), initMusic: vi.fn(),
  startMusic: vi.fn(), stopMusic: vi.fn(), updateMusic: vi.fn(),
  setMusicVolume: vi.fn(),
  playSpecial: vi.fn(), playDivide: vi.fn(), playPowerupPickup: vi.fn(),
  playEventStart: vi.fn(), playEventEnd: vi.fn(),
  playBuy: vi.fn(), playSelect: vi.fn(), playGauntletStart: vi.fn(),
  playBestiaryComplete: vi.fn(),
  playZoneDetonate: vi.fn(), playBossTick: vi.fn(),
  getMasterVolume: vi.fn(() => 1), setMasterVolume: vi.fn(),
}));

function resetState() {
  state.player = new Player('0');
  state.enemies = [];
  state._spawnQueue = [];
  state.projectiles = [];
  state.particles = [];
  state.floatingTexts = [];
  state.pickups = [];
  state.powerups = [];
  state.wave = 1;
  state.kills = 0;
  state.score = 0;
  state.combo = 0;
  state.comboTimer = 0;
  state.comboMilestones = new Set();
  state.hitstop = 0;
  state.screenShake = 0;
  state.scoreMult = 1;
  state.eventType = null;
  state.fragmentsPickedUp = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6']; // no fragment drops
  state.gameTime = 0;
  state.selectedChar = '0';
  state.clone = null;
  state.accessibilityMode = false;
  fakeCtx.reset();
}

describe('W8 ε epsilon (Task C)', () => {
  beforeEach(resetState);

  it('contact pierces phaseIntangible: a phasing player still takes damage', () => {
    const e = new Enemy(10, 500, 350, 'epsilon'); // on top of the player
    state.player.charCfg = { ...state.player.charCfg, phasing: true };
    state.player.phaseIntangible = true;
    state.player.invincible = 0;
    const hp0 = state.player.hp;
    e.update(1 / 60);
    expect(state.player.hp).toBeCloseTo(hp0 - e.damage * 0.3, 5);
    expect(e.contactCd).toBe(0.5);
  });

  it('regression: non-epsilon enemies still respect phaseIntangible', () => {
    const e = new Enemy(10, 500, 350, 'normal');
    state.player.charCfg = { ...state.player.charCfg, phasing: true };
    state.player.phaseIntangible = true;
    state.player.invincible = 0;
    const hp0 = state.player.hp;
    e.update(1 / 60);
    expect(state.player.hp).toBe(hp0);
    expect(e.contactCd).toBe(0); // the gate never armed the contact cooldown
  });

  it('contact damage still respects the 0.5s contact cooldown', () => {
    const e = new Enemy(10, 500, 350, 'epsilon');
    state.player.charCfg = { ...state.player.charCfg, phasing: true };
    state.player.phaseIntangible = true;
    state.player.invincible = 0;
    e.update(1 / 60);
    const hp1 = state.player.hp;
    state.player.invincible = 0; // takeDamage grants 0.3s i-frames — isolate contactCd
    for (let i = 0; i < 5; i++) e.update(1 / 60);
    expect(state.player.hp).toBeCloseTo(hp1, 5); // no re-hit inside the window
  });
});

describe('W8 î vector (Task C)', () => {
  beforeEach(resetState);

  it('orbits the player at exactly 140px — including while the player moves', () => {
    state.player.x = 400;
    state.player.y = 300;
    const e = new Enemy(10, 540, 300, 'vector'); // orbit angle 0 (east)
    e.update(1 / 60);
    expect(Math.hypot(e.x - 400, e.y - 300)).toBeCloseTo(140, 5);
    state.player.x = 600;
    state.player.y = 450;
    for (let i = 0; i < 30; i++) e.update(1 / 60);
    expect(Math.hypot(e.x - state.player.x, e.y - state.player.y)).toBeCloseTo(140, 5);
  });

  it('orbit advances at constant angular speed (deterministic, no rng)', () => {
    state.player.x = 400;
    state.player.y = 300;
    const e = new Enemy(10, 540, 300, 'vector');
    e.update(1 / 60);
    const a0 = e.orbitAngle;
    const omega = e.orbitSpeed;
    e.update(0.1);
    expect(e.orbitAngle).toBeCloseTo(a0 + omega * 0.1, 5);
    for (let i = 0; i < 10; i++) e.update(1 / 60);
    expect(e.orbitAngle).toBeCloseTo(a0 + omega * (0.1 + 10 / 60), 5);
  });

  it('fires tangential shots perpendicular to the radius (π ring-style)', () => {
    state.player.x = 400;
    state.player.y = 300;
    const e = new Enemy(10, 540, 300, 'vector');
    e.update(1 / 60);
    e.vectorShotTimer = 0;
    e.update(1 / 60);
    expect(state.projectiles.length).toBe(1);
    const proj = state.projectiles[0];
    expect(proj).toBeInstanceOf(EnemyProjectile);
    const shotAngle = Math.atan2(proj.vy, proj.vx);
    expect(shotAngle).toBeCloseTo(e.orbitAngle + Math.PI / 2, 5);
    // perpendicularity: dot(radiusDir, shotDir) === 0
    const rx = Math.cos(e.orbitAngle), ry = Math.sin(e.orbitAngle);
    const sx = Math.cos(shotAngle), sy = Math.sin(shotAngle);
    expect(rx * sx + ry * sy).toBeCloseTo(0, 5);
  });

  it('fires on a fixed cadence and resets deterministically (seeded rng)', () => {
    window.rng = () => 0.5; // pin the seeded stream: timer reset = interval + 0.5·rand
    state.player.x = 400;
    state.player.y = 300;
    const e = new Enemy(10, 540, 300, 'vector');
    e.update(1 / 60);
    e.vectorShotTimer = 0;
    e.update(1 / 60);
    expect(state.projectiles.length).toBe(1);
    expect(e.vectorShotTimer).toBeCloseTo(e.vectorShotInterval + 0.5 * e.vectorShotRand, 5);
    const count0 = state.projectiles.length;
    const frames = Math.ceil(e.vectorShotTimer / (1 / 60)) + 1;
    for (let i = 0; i < frames; i++) e.update(1 / 60);
    expect(state.projectiles.length).toBe(count0 + 1); // exactly one more shot
  });
});

describe('W8 f(x) plotter (Task C)', () => {
  beforeEach(resetState);

  it('sine path matches x = baseX + amp·sin(k·t), y = baseY + speed·t', () => {
    const e = new Enemy(10, 200, 100, 'plotter');
    e.plotAmp = 90; e.plotK = 0.5; e.plotSpeed = 60; // explicit contract values
    for (let i = 0; i < 42; i++) e.update(1 / 60); // t = 0.7s
    expect(e.plotT).toBeCloseTo(0.7, 5);
    expect(e.x).toBeCloseTo(200 + 90 * Math.sin(0.5 * 0.7), 5);
    expect(e.y).toBeCloseTo(100 + 60 * 0.7, 5);
    for (let i = 0; i < 72; i++) e.update(1 / 60); // +1.2s → t = 1.9s
    expect(e.x).toBeCloseTo(200 + 90 * Math.sin(0.5 * 1.9), 5);
    expect(e.y).toBeCloseTo(100 + 60 * 1.9, 5);
  });

  it('drops a damaging trail — per-frame distance checks, NOT new enemy entities', () => {
    const e = new Enemy(10, 200, 100, 'plotter');
    state.enemies = [e];
    for (let i = 0; i < 60; i++) e.update(1 / 60); // 1s of travel
    expect(e.plotTrail.length).toBeGreaterThan(0);
    const enemies0 = state.enemies.length;
    const queue0 = state._spawnQueue.length;
    const cell = e.plotTrail[e.plotTrail.length - 1]; // freshest cell
    state.player.x = cell.x;
    state.player.y = cell.y;
    state.player.invincible = 0;
    const hp0 = state.player.hp;
    for (let i = 0; i < 10; i++) e.update(1 / 60);
    expect(state.player.hp).toBeCloseTo(hp0 - e.damage * 0.2, 5);
    expect(state.enemies.length).toBe(enemies0); // no mid-frame entity spawns
    expect(state._spawnQueue.length).toBe(queue0);
  });

  it('trail cells expire after their life (data-driven, default ~1s)', () => {
    const e = new Enemy(10, 200, 100, 'plotter');
    e.plotSpeed = 0;
    e.plotAmp = 0; // fully stationary → no new cells can drop
    for (let i = 0; i < 30; i++) e.update(1 / 60);
    e.plotTrail = [{ x: 100, y: 100, t: e.plotTrailLife }]; // deterministic single cell
    expect(e.plotTrail.length).toBe(1);
    const life = e.plotTrailLife;
    const under = Math.ceil((life - 0.05) / (1 / 60));
    for (let i = 0; i < under; i++) e.update(1 / 60); // just under the life
    expect(e.plotTrail.length).toBe(1);
    for (let i = 0; i < 10; i++) e.update(1 / 60); // past the life
    expect(e.plotTrail.length).toBe(0);
  });

  it('trail damage respects phaseIntangible (epsilon is the only exception)', () => {
    const e = new Enemy(10, 200, 100, 'plotter');
    for (let i = 0; i < 60; i++) e.update(1 / 60);
    const cell = e.plotTrail[e.plotTrail.length - 1];
    state.player.x = cell.x;
    state.player.y = cell.y;
    state.player.invincible = 0;
    state.player.charCfg = { ...state.player.charCfg, phasing: true };
    state.player.phaseIntangible = true;
    const hp0 = state.player.hp;
    for (let i = 0; i < 10; i++) e.update(1 / 60);
    expect(state.player.hp).toBe(hp0);
  });
});

describe('W8 tangent (Task C)', () => {
  beforeEach(resetState);

  it('homes on the ½ clone while char is h and the clone is alive', () => {
    state.selectedChar = 'h';
    state.clone = { x: 300, y: 200, hp: 50 };
    state.player.x = 600;
    state.player.y = 500;
    const e = new Enemy(10, 500, 400, 'tangent');
    const dClone0 = Math.hypot(state.clone.x - e.x, state.clone.y - e.y);
    const dPlayer0 = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    for (let i = 0; i < 60; i++) e.update(1 / 60); // 1s of homing
    const dClone1 = Math.hypot(state.clone.x - e.x, state.clone.y - e.y);
    const dPlayer1 = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    expect(dClone1).toBeLessThan(dClone0);
    expect(dPlayer1).toBeGreaterThan(dPlayer0); // committed to the clone, not the player
  });

  it('falls back to the player when the clone is dead', () => {
    state.selectedChar = 'h';
    state.clone = { x: 300, y: 200, hp: 0 };
    state.player.x = 600;
    state.player.y = 500;
    const e = new Enemy(10, 500, 400, 'tangent');
    const d0 = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    for (let i = 0; i < 60; i++) e.update(1 / 60);
    const d1 = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    expect(d1).toBeLessThan(d0);
  });

  it('falls back to the player when the character is not h', () => {
    state.selectedChar = '0';
    state.clone = { x: 300, y: 200, hp: 50 }; // clone exists but the char is not Half
    state.player.x = 600;
    state.player.y = 500;
    const e = new Enemy(10, 500, 400, 'tangent');
    const d0 = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    for (let i = 0; i < 60; i++) e.update(1 / 60);
    const d1 = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    expect(d1).toBeLessThan(d0);
  });

  it('falls back to the player when there is no clone at all', () => {
    state.selectedChar = 'h';
    state.clone = null;
    state.player.x = 600;
    state.player.y = 500;
    const e = new Enemy(10, 500, 400, 'tangent');
    const d0 = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    for (let i = 0; i < 60; i++) e.update(1 / 60);
    const d1 = Math.hypot(state.player.x - e.x, state.player.y - e.y);
    expect(d1).toBeLessThan(d0);
  });
});

describe('W8 draw balance + determinism (Task C)', () => {
  beforeEach(resetState);

  it('draw is balanced (depth 0, alpha 1) for all four types — trail included', () => {
    const epsilon = new Enemy(10, 500, 350, 'epsilon');
    epsilon.draw();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);

    const vector = new Enemy(10, 540, 300, 'vector');
    vector.update(1 / 60);
    vector.draw();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);

    const plotter = new Enemy(10, 200, 100, 'plotter');
    for (let i = 0; i < 60; i++) plotter.update(1 / 60);
    expect(plotter.plotTrail.length).toBeGreaterThan(0);
    plotter.draw();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);

    state.selectedChar = 'h';
    state.clone = { x: 300, y: 200, hp: 50 };
    const tangent = new Enemy(10, 500, 400, 'tangent');
    tangent.update(1 / 60);
    tangent.draw();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('vector draw runs under accessibilityMode without pulsing', () => {
    state.accessibilityMode = true;
    const vector = new Enemy(10, 540, 300, 'vector');
    vector.draw(); // must not throw and must stay balanced
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('constructor + update + draw consume zero Math.random for all four types', () => {
    const spy = vi.spyOn(Math, 'random');
    try {
      const types = ['epsilon', 'vector', 'plotter', 'tangent'];
      state.selectedChar = 'h';
      state.clone = { x: 300, y: 200, hp: 50 };
      for (const type of types) {
        const e = new Enemy(10, 500, 350, type);
        for (let i = 0; i < 120; i++) e.update(1 / 60);
        e.draw();
      }
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
