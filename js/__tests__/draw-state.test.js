import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Enemy } from '../enemy.js';
import { Boss } from '../boss.js';
import { SlashTrail, ChainLine, PulseRing, ZoneRing, MirrorAxis, RunningSum, CommitFlash, WhiteoutWipe, PrimeFactorBurst } from '../effects.js';
import { initHazards, updateHazards, drawHazards } from '../hazards.js';
import { EnemyProjectile } from '../enemy-projectile.js';
import { Camera } from '../camera.js';
import { state } from '../state.js';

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

vi.mock('../canvas.js', () => ({ ctx: fakeCtx, W: 1000, H: 700 }));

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

function makeRef() {
  return { value: 5, x: 0, y: 0, charCfg: null, hp: 100, maxHp: 100, lifestealPct: 0, killCounter: 0 };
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
  state.comboMilestones = new Set();
  state.hitstop = 0;
  state.screenShake = 0;
  state.flashAlpha = 0;
  state.bossActive = false;
  state.bossesDefeated = 0;
  state.fragmentsPickedUp = [];
  state.textScale = 1;
  fakeCtx.reset();
}

describe('ctx draw-state balance', () => {
  beforeEach(resetState);

  it('a: drawing a live enemy leaves depth and transform untouched', () => {
    const e = new Enemy(10, 100, 100, 'normal');
    e.spawnTimer = 0;
    e.hitFlash = 0;
    const depthBefore = fakeCtx.depth;
    e.draw();
    expect(fakeCtx.depth).toBe(depthBefore);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  });

  it('b: drawing a dissolving enemy restores depth and transform (P0 leak)', () => {
    const e = new Enemy(10, 100, 100, 'normal');
    e.dead = true;
    e.dissolveTimer = 0.2;
    const depthBefore = fakeCtx.depth;
    e.draw();
    expect(fakeCtx.depth).toBe(depthBefore);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  });

  it('c: spawning and hitFlash enemies leave globalAlpha at its pre-draw value', () => {
    const spawning = new Enemy(10, 100, 100, 'normal');
    spawning.spawnTimer = 0.15;
    spawning.draw();
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.depth).toBe(0);

    const flashing = new Enemy(10, 100, 100, 'normal');
    flashing.spawnTimer = 0;
    flashing.hitFlash = 0.1;
    flashing.draw();
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.depth).toBe(0);
  });

  it('d: a killed enemy keeps the ctx balanced across its whole dissolve', () => {
    const e = new Enemy(10, 100, 100, 'normal');
    e.takeDamage(9999, makeRef());
    expect(e.dissolveTimer).toBeGreaterThan(0);
    for (let i = 0; i < 25; i++) {
      e.update(1 / 60);
      e.draw();
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });

  it('e: Boss.draw is balanced with and without hitFlash', () => {
    const b = new Boss(50, 500, 300, 5);
    b.draw();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });

    b.hitFlash = 0.05;
    b.draw();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.top.tx).toBe(0);
    expect(fakeCtx.top.ty).toBe(0);
  });

  it('f: takeDamage never shrinks a larger existing state.hitstop', () => {
    state.hitstop = 0.15;
    const e = new Enemy(10, 100, 100, 'normal');
    e.takeDamage(1, makeRef());
    expect(state.hitstop).toBe(0.15);
  });

  it('g: die() children land in state._spawnQueue, not state.enemies', () => {
    const splitter = new Enemy(10, 100, 100, 'splitter');
    state.enemies.push(splitter);
    splitter.takeDamage(9999, makeRef());
    expect(state._spawnQueue.length).toBe(2);
    expect(state._spawnQueue[0]).toBeInstanceOf(Enemy);
    expect(state.enemies.filter(e => e !== splitter).length).toBe(0);
  });

  it('h: SlashTrail animated sweep leaves depth and alpha untouched', () => {
    const trail = new SlashTrail(100, 100, 0, 80, Math.PI, '#00e5ff', 0.3);
    for (let i = 0; i < 6; i++) {
      trail.update(1 / 60);
      trail.draw();
    }
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('i: guaranteed lim projectile draws a balanced reticle on the player', () => {
    state.player = { x: 200, y: 300, size: 20, charCfg: null, takeDamage: () => {} };
    const p = new EnemyProjectile(400, 300, Math.PI, 10, { guaranteed: true });
    p.draw();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  });

  it('j: ChainLine and PulseRing leave the ctx balanced at any t', () => {
    state.player = { x: 200, y: 300, size: 20, charCfg: null, takeDamage: () => {} };
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      ChainLine(0, 0, 100, 100, '#f00', t);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      PulseRing(50, 50, 130, '#f00', t);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });

  it('k: ZoneRing and MirrorAxis leave the ctx balanced at any t', () => {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      ZoneRing(100, 100, 55, '#222', t);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      MirrorAxis(500, 350, Math.PI / 4, t);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });

  it('l: the bleed arena boundary draws balanced at wave 80+ with a margin', () => {
    state.wave = 80;
    state.permanentShrink = true;
    initHazards();
    state._arenaMargin = 120;
    drawHazards(fakeCtx);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    state.permanentShrink = false;
  });
});

describe('W6 draw-only VFX primitives', () => {
  beforeEach(resetState);

  it('m: RunningSum leaves the ctx balanced at any t, incl. t<0 and t>0.8', () => {
    state.textScale = 1.25;
    for (const t of [-0.5, 0, 0.2, 0.55, 0.8, 2]) {
      RunningSum(300, 250, [3, 7, 12], t);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });

  it('n: RunningSum on an empty segment list is a balanced no-op', () => {
    RunningSum(300, 250, [], 0.1);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  });

  it('o: CommitFlash leaves the ctx balanced at any t, incl. t<0 and t>0.3', () => {
    for (const t of [-0.2, 0, 0.05, 0.3, 1]) {
      CommitFlash(300, 250, t);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });

  it('p: WhiteoutWipe leaves the ctx balanced at any t, default and explicit maxT', () => {
    for (const t of [-0.5, 0, 0.1, 0.25, 1]) {
      WhiteoutWipe(400, 300, t);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
    for (const t of [-0.5, 0, 0.25, 0.5, 2]) {
      WhiteoutWipe(400, 300, t, 0.5);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });

  it('q: PrimeFactorBurst leaves the ctx balanced for composite, prime, and empty factors', () => {
    for (const t of [-0.3, 0, 0.35, 0.7, 1.5]) {
      PrimeFactorBurst(400, 300, [2, 2, 3], '#d4a017', t);
      PrimeFactorBurst(400, 300, [7], '#d4a017', t);
      PrimeFactorBurst(400, 300, [], '#d4a017', t);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });
});

describe('camera kicks', () => {
  beforeEach(resetState);

  it('kick() injects a decaying directional offset into apply', () => {
    state.accessibilityMode = false;
    state.screenShake = 0;
    fakeCtx.reset();
    Camera.kick(5, 0);
    Camera.update(1 / 60);
    Camera.apply(fakeCtx);
    expect(fakeCtx.top.tx).toBeCloseTo(5 * 0.75, 5);
    expect(fakeCtx.top.ty).toBeCloseTo(0, 5);

    for (let i = 0; i < 120; i++) Camera.update(1 / 60);
    fakeCtx.reset();
    Camera.apply(fakeCtx);
    expect(fakeCtx.top.tx).toBe(0);
    expect(fakeCtx.top.ty).toBe(0);
  });

  it('accessibility mode zeroes kick offsets too', () => {
    state.accessibilityMode = true;
    Camera.kick(8, Math.PI / 2);
    Camera.update(1 / 60);
    fakeCtx.reset();
    Camera.apply(fakeCtx);
    expect(fakeCtx.top.tx).toBe(0);
    expect(fakeCtx.top.ty).toBe(0);
    state.accessibilityMode = false;
  });
});

// mulberry32 — same family as setup.js / hazards.test.js; injected into
// window.rng so the real updateHazards dispatcher is seeded and deterministic.
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('UNDEFINED BLEED (wave ≥ 80) — permanent arena shrink', () => {
  beforeEach(() => {
    state.wave = 80;
    state.permanentShrink = true;
    state.accessibilityMode = false;
    state.player = null; // no entity interactions — pure hazard-system sim
    initHazards();
  });
  afterEach(() => {
    state.permanentShrink = false;
    state.accessibilityMode = false;
  });

  it('keeps contracting forever: once shrunk, the margin never returns to 0', () => {
    const prevRng = window.rng;
    window.rng = mulberry32(7);
    try {
      let contracted = false;
      for (let i = 0; i < 200 / (1 / 60); i++) {
        updateHazards(1 / 60);
        if (state._arenaMargin > 0) {
          contracted = true;
          // The bleed never returns to the expanding phase.
          expect(state._arenaPhase).toBe('contracted');
        }
        // After the first contract (~6s in), the margin never returns to 0.
        if (contracted) expect(state._arenaMargin).toBeGreaterThan(0);
      }
      expect(contracted).toBe(true);
    } finally {
      window.rng = prevRng;
    }
  });

  it('the cycle repeats: the margin is re-randomized every 8-10s, not stuck', () => {
    const prevRng = window.rng;
    window.rng = mulberry32(7);
    try {
      const margins = new Set();
      const last = { m: -1 };
      for (let i = 0; i < 100 / (1 / 60); i++) {
        updateHazards(1 / 60);
        if (state._arenaMargin !== last.m) {
          last.m = state._arenaMargin;
          if (last.m > 0) margins.add(last.m);
        }
      }
      expect(margins.size).toBeGreaterThan(3); // many distinct 80-150 margins
    } finally {
      window.rng = prevRng;
    }
  });

  it('is not banded: permanentShrink forces the arena cycle even at wave 5', () => {
    state.wave = 5; // pillars band — normally no arena contraction
    const prevRng = window.rng;
    window.rng = mulberry32(9);
    try {
      for (let i = 0; i < 10 / (1 / 60); i++) updateHazards(1 / 60);
      expect(state._arenaMargin).toBeGreaterThan(0);
      expect(state._arenaPhase).toBe('contracted');

      // Control: without the bleed flag the wave-5 band never contracts.
      state.permanentShrink = false;
      initHazards();
      for (let i = 0; i < 10 / (1 / 60); i++) updateHazards(1 / 60);
      expect(state._arenaMargin).toBe(0);
    } finally {
      window.rng = prevRng;
    }
  });

  it('accessibilityMode: the boundary is drawn but never shoves or damages the player', () => {
    // Wave 5 + bleeding isolates the arena system (pillars band only — no
    // binary grid / gravity wells to chip the corner player).
    state.wave = 5;
    const prevRng = window.rng;
    window.rng = mulberry32(3);
    try {
      for (let i = 0; i < 8 / (1 / 60); i++) updateHazards(1 / 60);
      expect(state._arenaMargin).toBeGreaterThan(0);
    } finally {
      window.rng = prevRng;
    }
    const player = { x: 5, y: 5, takeDamage: vi.fn() };
    state.player = player;
    state.accessibilityMode = true;
    updateHazards(1 / 60);
    expect(player.takeDamage).not.toHaveBeenCalled();
    expect(player.x).toBe(5);
    expect(player.y).toBe(5);

    state.accessibilityMode = false;
    updateHazards(1 / 60);
    expect(player.takeDamage).toHaveBeenCalled();
    expect(player.x).toBe(state._arenaMargin);
    expect(player.y).toBe(state._arenaMargin);
  });

  it('is deterministic: identical seed → identical contraction timeline', () => {
    const prevRng = window.rng;
    const sim = () => {
      window.rng = mulberry32(21);
      initHazards();
      const trace = [];
      const last = { m: -1 };
      for (let i = 0; i < 30 / (1 / 60); i++) {
        updateHazards(1 / 60);
        if (state._arenaMargin !== last.m) {
          last.m = state._arenaMargin;
          trace.push(last.m);
        }
      }
      return trace;
    };
    try {
      expect(sim()).toEqual(sim());
    } finally {
      window.rng = prevRng;
    }
  });

  it('initHazards resets the cycle for a fresh run', () => {
    state._arenaPhase = 'contracted';
    state._arenaMargin = 90;
    initHazards();
    expect(state._arenaPhase).toBe('expanding');
    expect(state._arenaMargin).toBe(0);
  });
});
