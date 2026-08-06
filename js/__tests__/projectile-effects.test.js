import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EnemyProjectile } from '../enemy-projectile.js';
import { NumberCascade, DivideGlyph, BurstRing, ChainLine, PulseRing, ZoneRing, MirrorAxis, RunningSum, CommitFlash, WhiteoutWipe, PrimeFactorBurst } from '../effects.js';
import { Camera } from '../camera.js';
import { Enemy } from '../enemy.js';
import { state } from '../state.js';

// Stateful fake ctx (same semantics as draw-state.test.js): save/restore
// push/pop a real stack of transform + globalAlpha so draw() imbalance is
// caught by depth/alpha assertions. Also records stroke() calls (with the
// alpha at stroke time) and the last arc() radius so telegraph helpers
// (ChainLine/PulseRing) can be asserted on fade + expansion.
const fakeCtx = vi.hoisted(() => {
  const makeBase = () => [{ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 }];
  const ctx = {
    __stack: makeBase(),
    strokes: 0,
    alphaAtStroke: [],
    fills: 0,
    alphaAtFill: [],
    lastArcR: 0,
    fillRects: 0,
    strokeTexts: 0,
    reset() {
      this.__stack = makeBase();
      this.strokes = 0;
      this.alphaAtStroke = [];
      this.fills = 0;
      this.alphaAtFill = [];
      this.lastArcR = 0;
      this.fillRects = 0;
      this.strokeTexts = 0;
    },
    get depth() { return this.__stack.length - 1; },
    get top() { return this.__stack[this.__stack.length - 1]; },
    get globalAlpha() { return this.top.alpha; },
    set globalAlpha(v) { this.top.alpha = v; },
    save() { this.__stack.push({ ...this.top }); },
    restore() { if (this.__stack.length > 1) this.__stack.pop(); },
    translate(x, y) { this.top.tx += x; this.top.ty += y; },
    scale(x, y) { this.top.sx *= x; this.top.sy *= y; },
    rotate() {}, beginPath() {},
    arc(x, y, r) { this.lastArcR = r; },
    stroke() { this.strokes++; this.alphaAtStroke.push(this.globalAlpha); },
    fill() { this.fills++; this.alphaAtFill.push(this.globalAlpha); },
    fillRect() { this.fillRects++; },
    moveTo() {}, lineTo() {}, setLineDash() {}, fillText() {}, strokeText() { this.strokeTexts++; },
    quadraticCurveTo() {},
    createRadialGradient: () => ({ addColorStop() {} }),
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
  state.cameraZoom = 0;
  state.zoomHold = 0;
  state.accessibilityMode = false;
  state.bossActive = false;
  state.bossesDefeated = 0;
  state.textScale = 1;
  fakeCtx.reset();
}

// KatanaPlayer-shaped stand-in: only the fields enemy-projectile.js reads.
function fakePlayer(overrides = {}) {
  return {
    x: 500, y: 350, size: 20, charCfg: null,
    perfectDodgeWindow: 0, nearEnemyDuringDash: null, reflectionBudget: 3,
    dashTimer: 0, dashCooldown: 0,
    takeDamage: vi.fn(),
    ...overrides,
  };
}

describe('E2 counter reflection', () => {
  beforeEach(resetState);

  it('flips velocity, doubles damage, spends budget, and bounces to the nearest enemy', () => {
    const enemy = new Enemy(30, 480, 340, 'normal');
    state.enemies.push(enemy);
    const player = fakePlayer({ perfectDodgeWindow: 1, nearEnemyDuringDash: enemy, dashTimer: 0 });
    state.player = player;

    const p = new EnemyProjectile(560, 350, Math.PI, 10); // 60px left of player, moving left
    const vxBefore = p.vx, vyBefore = p.vy;
    expect(vxBefore).toBeLessThan(0);

    p.update(1 / 60);

    expect(p.reflected).toBe(true);
    expect(p.vx).toBe(-vxBefore);
    expect(p.vy).toBe(-vyBefore);
    expect(p.damage).toBe(20); // value * 2
    expect(player.reflectionBudget).toBe(2); // 3 -> 2
    expect(p.reflectTarget).toBe(enemy);
    expect(state.floatingTexts.some(f => f.text === '÷')).toBe(true);

    // Homing flight: the projectile reaches the enemy and applies damage,
    // never touching the player.
    const hpBefore = enemy.hp;
    for (let i = 0; i < 240 && p.alive; i++) p.update(1 / 60);
    expect(p.alive).toBe(false);
    expect(enemy.hp).toBe(hpBefore - 20);
    expect(player.takeDamage).not.toHaveBeenCalled();
  });

  it('reflected projectile can never damage the player, even when overlapping', () => {
    const enemy = new Enemy(30, 480, 340, 'normal');
    state.enemies.push(enemy);
    const player = fakePlayer({ perfectDodgeWindow: 1, nearEnemyDuringDash: enemy });
    state.player = player;

    const p = new EnemyProjectile(510, 350, Math.PI, 10);
    p.update(1 / 60);
    expect(p.reflected).toBe(true);

    // Force the reflected shot onto the player's position — the collision
    // gate must ignore it.
    p.x = player.x; p.y = player.y;
    p.update(1 / 60);
    expect(player.takeDamage).not.toHaveBeenCalled();
  });

  it('cap at 3: a spent budget (0) never reflects', () => {
    const player = fakePlayer({ perfectDodgeWindow: 1, nearEnemyDuringDash: {}, reflectionBudget: 0 });
    state.player = player;

    const p = new EnemyProjectile(560, 350, Math.PI, 10);
    p.update(1 / 60);
    expect(p.reflected).toBe(false);
    expect(player.reflectionBudget).toBe(0);
  });

  it('no reflection outside the perfect-dodge window or without a nearby enemy', () => {
    const player = fakePlayer({ perfectDodgeWindow: 0, nearEnemyDuringDash: {} });
    state.player = player;
    const p = new EnemyProjectile(560, 350, Math.PI, 10);
    p.update(1 / 60);
    expect(p.reflected).toBe(false);

    const player2 = fakePlayer({ perfectDodgeWindow: 1, nearEnemyDuringDash: null });
    state.player = player2;
    const p2 = new EnemyProjectile(560, 350, Math.PI, 10);
    p2.update(1 / 60);
    expect(p2.reflected).toBe(false);
  });

  it('reflect fizzles harmlessly when no enemy is within 300px', () => {
    const player = fakePlayer({ perfectDodgeWindow: 1, nearEnemyDuringDash: {} });
    state.player = player;
    const p = new EnemyProjectile(560, 350, Math.PI, 10); // 60px from player, no enemies in range
    p.update(1 / 60);
    expect(p.reflected).toBe(true);
    expect(p.alive).toBe(false);
    expect(player.takeDamage).not.toHaveBeenCalled();
  });
});

describe('E3 dash-through graze refund', () => {
  beforeEach(resetState);

  it('shaves 0.45 off dashCooldown once per projectile while dashing', () => {
    const player = fakePlayer({ dashTimer: 0.5, dashCooldown: 1.0 });
    state.player = player;
    const p = new EnemyProjectile(540, 350, Math.PI, 10); // 40px from player
    p.update(1 / 60);

    expect(p.grazed).toBe(true);
    expect(player.dashCooldown).toBeCloseTo(0.55, 6);
    expect(state.floatingTexts.some(f => f.text === '√')).toBe(true);

    // Second update: no double refund from the same projectile.
    p.update(1 / 60);
    expect(player.dashCooldown).toBeCloseTo(0.55, 6);
  });

  it('no graze outside 60px, when not dashing, or without a player', () => {
    const player = fakePlayer({ dashTimer: 0.5, dashCooldown: 1.0 });
    state.player = player;
    const far = new EnemyProjectile(700, 350, Math.PI, 10);
    far.update(1 / 60);
    expect(far.grazed).toBe(false);
    expect(player.dashCooldown).toBe(1.0);

    const notDashing = new EnemyProjectile(540, 350, Math.PI, 10);
    player.dashTimer = 0;
    notDashing.update(1 / 60);
    expect(notDashing.grazed).toBe(false);

    state.player = null;
    const noPlayer = new EnemyProjectile(540, 350, Math.PI, 10);
    noPlayer.update(1 / 60);
    expect(noPlayer.grazed).toBe(false);
  });
});

describe('P1 NumberCascade', () => {
  beforeEach(resetState);

  it('spawns clamp(floor(value/8), 3, 14) glyphs showing the full value', () => {
    expect(new NumberCascade(100, 100, 200, '#222').glyphs.length).toBe(14);
    expect(new NumberCascade(100, 100, 40, '#222').glyphs.length).toBe(5);
    expect(new NumberCascade(100, 100, 5, '#222').glyphs.length).toBe(3); // min
    const first = new NumberCascade(100, 100, 40, '#222').glyphs[0];
    expect(first.size).toBe(24 * 1.3); // first glyph is largest
  });

  it('accessibilityMode cuts the count to 40% (min 1)', () => {
    state.accessibilityMode = true;
    expect(new NumberCascade(100, 100, 40, '#222').glyphs.length).toBe(2);
    state.accessibilityMode = false;
  });

  it('respects the PARTICLE_CAP budget of state.particles', () => {
    for (let i = 0; i < 799; i++) state.particles.push({});
    const c = new NumberCascade(100, 100, 200, '#222');
    expect(c.glyphs.length).toBe(1);
    state.particles = [];
  });

  it('first glyph holds position 0.06s then releases', () => {
    const c = new NumberCascade(100, 100, 40, '#222');
    for (let i = 0; i < 2; i++) c.update(1 / 60); // 0.033s < 0.06s hold
    expect(c.glyphs[0].y).toBe(100);
    for (let i = 0; i < 3; i++) c.update(1 / 60); // 0.083s total > hold
    expect(c.glyphs[0].y).toBeLessThan(100);
  });

  it('glyphs shrink 5%/frame, rise, then die once life elapses', () => {
    const c = new NumberCascade(100, 100, 40, '#222');
    const size0 = c.glyphs[0].size;
    for (let i = 0; i < 20; i++) c.update(1 / 60);
    expect(c.glyphs[0].size).toBeLessThan(size0 * 0.5); // 0.95^20 ~ 0.36
    expect(c.glyphs[1].y).toBeLessThan(100); // negative vy launched it up
    for (let i = 0; i < 60; i++) c.update(1 / 60); // > max life 0.9s
    expect(c.alive).toBe(false);
  });

  it('draw balances save/restore depth and alpha (stateful fake ctx)', () => {
    const c = new NumberCascade(100, 100, 40, '#222');
    for (let i = 0; i < 12; i++) {
      c.update(1 / 60);
      c.draw(fakeCtx);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });
});

describe('W2 DivideGlyph', () => {
  beforeEach(resetState);

  it('travels 500px/s along the throw angle (dt-normalized *dt*60)', () => {
    const east = new DivideGlyph(100, 100, 0);
    for (let i = 0; i < 10; i++) east.update(1 / 60);
    expect(east.x).toBeCloseTo(183.33, 1); // 100 + 500 * (10/60)
    expect(east.traveled).toBeCloseTo(83.33, 1);
    expect(east.alive).toBe(true);

    const south = new DivideGlyph(100, 100, Math.PI / 2);
    for (let i = 0; i < 10; i++) south.update(1 / 60);
    expect(south.y).toBeCloseTo(183.33, 1);
    expect(south.x).toBeCloseTo(100, 1);
  });

  it('despawns at ~400px traveled (0.8s of flight)', () => {
    const g = new DivideGlyph(100, 100, 0);
    for (let i = 0; i < 47; i++) g.update(1 / 60); // 391.7px < 400
    expect(g.alive).toBe(true);
    for (let i = 0; i < 3; i++) g.update(1 / 60); // crosses 400 by frame 49 worst case
    expect(g.alive).toBe(false);
    expect(g.traveled).toBeGreaterThanOrEqual(400);
    expect(g.x).toBeLessThanOrEqual(509); // 500 + one frame of float slack
  });

  it('marks the first enemy hit with divisorTimer=4, spawns ÷ text + particles, and despawns', () => {
    const enemy = new Enemy(30, 200, 200, 'normal');
    state.enemies.push(enemy);
    const g = new DivideGlyph(100, 200, 0);
    for (let i = 0; i < 60 && g.alive; i++) g.update(1 / 60);
    expect(g.alive).toBe(false);
    expect(enemy.divisorTimer).toBe(4);
    expect(state.floatingTexts.some(f => f.text === '÷')).toBe(true);
    expect(state.particles.length).toBeGreaterThan(0);
  });

  it('hit-once: a single glyph never marks more than one enemy', () => {
    const a = new Enemy(30, 200, 200, 'normal');
    const b = new Enemy(30, 205, 200, 'normal');
    state.enemies.push(a, b);
    const g = new DivideGlyph(100, 200, 0);
    for (let i = 0; i < 60 && g.alive; i++) g.update(1 / 60);
    expect(g.alive).toBe(false);
    expect([a, b].filter(e => e.divisorTimer === 4).length).toBe(1);
  });

  it('passes through dead enemies and dies at range instead', () => {
    const dead = new Enemy(30, 200, 200, 'normal');
    dead.dead = true;
    state.enemies.push(dead);
    const g = new DivideGlyph(100, 200, 0);
    for (let i = 0; i < 60 && g.alive; i++) g.update(1 / 60);
    expect(g.alive).toBe(false);
    // Task B's constructor contract declares divisorTimer = 0 (plan §B.1), so
    // an unmarked enemy carries the default 0, never "undefined" (Task B §7).
    expect(dead.divisorTimer).toBe(0);
  });

  it('draw balances save/restore depth and alpha across its flight', () => {
    const g = new DivideGlyph(100, 100, 0);
    for (let i = 0; i < 40; i++) {
      g.update(1 / 60);
      g.draw();
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });
});

describe('W1 BurstRing', () => {
  beforeEach(resetState);

  it('expands from 15% to the full radius over 0.45s, then despawns', () => {
    const b = new BurstRing(300, 300, 300);
    expect(b.radius).toBe(300);
    for (let i = 0; i < 27; i++) b.update(1 / 60); // 0.45s minus float slack
    expect(b.alive).toBe(true);
    b.update(1 / 60);
    b.update(1 / 60);
    expect(b.alive).toBe(false);
  });

  it('carries four factorial-value digit glyphs and draws balanced on the fake ctx', () => {
    const b = new BurstRing(300, 300, 300);
    expect(b.glyphs.length).toBe(4);
    for (let i = 0; i < 12; i++) {
      b.update(1 / 60);
      b.draw(fakeCtx);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
      expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
    }
  });
});

describe('C1 kill-cam micro-zoom (camera side)', () => {
  beforeEach(resetState);

  it('zoomHold forces cameraZoom to a 0.18 floor while active, then normal decay resumes', () => {
    state.zoomHold = 0.12;
    Camera.update(1 / 60);
    expect(state.cameraZoom).toBeCloseTo(0.18, 6);
    expect(state.zoomHold).toBeCloseTo(0.12 - 1 / 60, 6);

    // While the hold runs, the floor persists.
    for (let i = 0; i < 6; i++) Camera.update(1 / 60);
    expect(state.cameraZoom).toBeCloseTo(0.18, 6);

    // Hold expires → decay takes over.
    for (let i = 0; i < 30; i++) Camera.update(1 / 60);
    expect(state.zoomHold).toBeLessThanOrEqual(0);
    expect(state.cameraZoom).toBeLessThan(0.18);
    expect(state.cameraZoom).toBeGreaterThan(0);
  });

  it('accessibilityMode skips the hold entirely', () => {
    state.accessibilityMode = true;
    state.zoomHold = 0.12;
    state.cameraZoom = 0.05;
    Camera.update(1 / 60);
    expect(state.cameraZoom).toBe(0);
    expect(state.zoomHold).toBe(0);
    state.accessibilityMode = false;
  });
});

describe('W3 homing EnemyProjectile (lim Converger contract)', () => {
  beforeEach(resetState);

  it('constructor is backward-compatible: no opts → turnRate 0, unchanged speed/life/size', () => {
    const p = new EnemyProjectile(100, 100, Math.PI / 3, 10);
    expect(p.turnRate).toBe(0);
    expect(p.guaranteed).toBe(false);
    expect(p.reticleT).toBe(0);
    expect(p.life).toBe(3);
    const spd = 4 + 10 * 0.08;
    expect(p.vx).toBeCloseTo(Math.cos(Math.PI / 3) * spd, 6);
    expect(p.vy).toBeCloseTo(Math.sin(Math.PI / 3) * spd, 6);
    expect(p.size).toBe(6);
  });

  it('no-op homing: without turnRate, velocity never steers even with a player present', () => {
    state.player = fakePlayer({ x: 500, y: 0 });
    const p = new EnemyProjectile(0, 0, Math.PI, 10);
    const vx = p.vx, vy = p.vy;
    for (let i = 0; i < 60; i++) p.update(1 / 60);
    expect(p.vx).toBe(vx);
    expect(p.vy).toBe(vy);
  });

  it('turnRate > 0 rotates velocity toward the player, angle converges, speed held', () => {
    // Flying left (π) from (0,0); player due east on the same row: heading
    // must rotate monotonically toward 0 and keep its speed.
    state.player = fakePlayer({ x: 600, y: 0 });
    const p = new EnemyProjectile(0, 0, Math.PI, 10, { turnRate: 1.5 });
    expect(p.turnRate).toBe(1.5);
    const spd0 = Math.hypot(p.vx, p.vy);
    let prev = Math.atan2(p.vy, p.vx);
    let turned = false;
    for (let i = 0; i < 150; i++) {
      p.update(1 / 60);
      const a = Math.atan2(p.vy, p.vx);
      if (a < prev - 1e-9) turned = true;
      prev = a;
      expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(spd0, 4);
    }
    expect(turned).toBe(true);
    // 2.5s at 1.5 rad/s is well past the 90° mark, converging on the player.
    expect(prev).toBeLessThan(Math.PI / 2);
  });

  it('homing is dt-normalized: same rad/s at 60fps and 30fps', () => {
    state.player = fakePlayer({ x: 1000, y: 0 });
    const a = new EnemyProjectile(0, 0, Math.PI, 10, { turnRate: 1.5 });
    for (let i = 0; i < 20; i++) a.update(1 / 60); // 20 frames @ 60fps = 1/3s
    const b = new EnemyProjectile(0, 0, Math.PI, 10, { turnRate: 1.5 });
    for (let i = 0; i < 10; i++) b.update(1 / 30); // 10 frames @ 30fps = 1/3s
    expect(Math.atan2(a.vy, a.vx)).toBeCloseTo(Math.atan2(b.vy, b.vx), 3);
  });

  it('guaranteed locks on: turnRate forced to 25, velocity aligned within a few frames', () => {
    state.player = fakePlayer({ x: 300, y: 0 });
    const p = new EnemyProjectile(0, 0, Math.PI, 10, { turnRate: 1.5, guaranteed: true });
    expect(p.guaranteed).toBe(true);
    expect(p.turnRate).toBe(25); // guaranteed overrides turnRate → lock-on
    expect(p.reticleT).toBe(0.5);
    for (let i = 0; i < 10; i++) p.update(1 / 60);
    // Locked on: heading points exactly at the player's live position.
    const toward = Math.atan2(state.player.y - p.y, state.player.x - p.x);
    expect(Math.abs(Math.atan2(p.vy, p.vx) - toward)).toBeLessThan(0.05);
  });

  it('guaranteed shot paints a 0.5s reticle on the player, then stops', () => {
    state.player = fakePlayer({ x: 300, y: 0 });
    const p = new EnemyProjectile(0, 0, Math.PI, 10, { guaranteed: true });
    p.draw();
    expect(fakeCtx.strokes).toBeGreaterThan(0);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    for (let i = 0; i < 30; i++) p.update(1 / 60); // 0.5s — reticle expires
    expect(p.reticleT).toBeLessThanOrEqual(0.001); // float epsilon on 0.5 - 0.5
    fakeCtx.reset();
    p.draw();
    expect(fakeCtx.strokes).toBe(0);
    expect(fakeCtx.depth).toBe(0);
  });

  it('a non-guaranteed shot draws no reticle strokes', () => {
    state.player = fakePlayer({ x: 300, y: 0 });
    const p = new EnemyProjectile(0, 0, Math.PI, 10, { turnRate: 1.5 });
    p.draw();
    expect(fakeCtx.strokes).toBe(0);
    expect(fakeCtx.depth).toBe(0);
  });

  it('homing shots still despawn on off-screen exit / life expiry', () => {
    state.player = fakePlayer({ x: 600, y: 0 });
    const p = new EnemyProjectile(0, 0, Math.PI, 10, { turnRate: 1.5 });
    for (let i = 0; i < 60; i++) p.update(1 / 60);
    expect(p.alive).toBe(false); // flew off the left edge

    const q = new EnemyProjectile(500, 350, Math.PI, 10, { turnRate: 1.5 });
    for (let i = 0; i < 180; i++) q.update(1 / 60); // 3s life, no player nearby
    expect(q.alive).toBe(false);
  });
});

describe('W3 ChainLine / PulseRing telegraph primitives', () => {
  beforeEach(resetState);

  it('ChainLine fades with t and crawls its dashes, leaving the ctx balanced', () => {
    ChainLine(0, 0, 100, 100, '#f00', 0.1);
    const early = fakeCtx.alphaAtStroke.at(-1);
    fakeCtx.lineDashOffset = 0; // reset so the helper's set is observable
    ChainLine(0, 0, 100, 100, '#f00', 0.9);
    const late = fakeCtx.alphaAtStroke.at(-1);
    expect(late).toBeLessThan(early);
    expect(fakeCtx.lineDashOffset).toBe(0); // helper cleaned the dash state
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  });

  it('PulseRing expands from 15% toward full radius while fading', () => {
    PulseRing(100, 100, 200, '#f00', 0.05);
    const earlyR = fakeCtx.lastArcR;
    const earlyAlpha = fakeCtx.alphaAtStroke.at(-1);
    PulseRing(100, 100, 200, '#f00', 0.95);
    const lateR = fakeCtx.lastArcR;
    const lateAlpha = fakeCtx.alphaAtStroke.at(-1);
    expect(earlyR).toBeCloseTo(200 * (0.15 + 0.85 * 0.05), 3);
    expect(lateR).toBeGreaterThan(earlyR);
    expect(lateAlpha).toBeLessThan(earlyAlpha);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('t out of [0,1] clamps safely (no NaN, still balanced)', () => {
    ChainLine(0, 0, 100, 100, '#f00', 1.5);
    PulseRing(100, 100, 200, '#f00', -0.5);
    expect(Number.isFinite(fakeCtx.lastArcR)).toBe(true);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });
});

describe('W5 boss VFX primitives (ZoneRing / MirrorAxis)', () => {
  beforeEach(resetState);

  it('ZoneRing draws a filled region + stroked boundary, fading with t', () => {
    ZoneRing(100, 100, 55, '#222', 0.1);
    expect(fakeCtx.fills).toBe(1);
    expect(fakeCtx.strokes).toBe(1);
    const earlyFill = fakeCtx.alphaAtFill[0];
    const earlyStroke = fakeCtx.alphaAtStroke[0];
    fakeCtx.reset();
    ZoneRing(100, 100, 55, '#222', 0.9);
    expect(fakeCtx.alphaAtFill[0]).toBeLessThan(earlyFill);
    expect(fakeCtx.alphaAtStroke[0]).toBeLessThan(earlyStroke);
    // All alphas stay in bounds at every t.
    for (const a of [...fakeCtx.alphaAtFill, ...fakeCtx.alphaAtStroke]) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it('ZoneRing keeps a constant radius for the zone (no expansion), balanced ctx', () => {
    ZoneRing(100, 100, 55, '#222', 0.1);
    const rEarly = fakeCtx.lastArcR;
    fakeCtx.reset();
    ZoneRing(100, 100, 55, '#222', 0.9);
    expect(fakeCtx.lastArcR).toBe(rEarly);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  });

  it('MirrorAxis paints the axis line + pivot crosshair (3 strokes), fading with t', () => {
    MirrorAxis(500, 350, Math.PI / 4, 0.1);
    expect(fakeCtx.strokes).toBe(3);
    const early = fakeCtx.alphaAtStroke.at(-1);
    fakeCtx.reset();
    MirrorAxis(500, 350, Math.PI / 4, 0.9);
    const late = fakeCtx.alphaAtStroke.at(-1);
    expect(late).toBeLessThan(early);
    for (const a of fakeCtx.alphaAtStroke) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it('MirrorAxis cleans up its dash state and leaves the ctx balanced', () => {
    MirrorAxis(500, 350, 0, 0.2);
    expect(fakeCtx.lineDashOffset).toBe(0); // helper reset the crawl offset
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  });

  it('t out of [0,1] clamps safely for both new primitives', () => {
    ZoneRing(100, 100, 55, '#222', 1.5);
    MirrorAxis(500, 350, Math.PI / 4, -0.5);
    expect(Number.isFinite(fakeCtx.lastArcR)).toBe(true);
    for (const a of [...fakeCtx.alphaAtFill, ...fakeCtx.alphaAtStroke]) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });
});

describe('W6 VFX primitives (RunningSum / CommitFlash / WhiteoutWipe / PrimeFactorBurst)', () => {
  beforeEach(resetState);

  it('RunningSum renders one text line (`+3 +7 +12 → 22` style) and nothing for empty segments', () => {
    RunningSum(300, 200, [3, 7, 12], 0.2);
    expect(fakeCtx.strokeTexts).toBe(1);
    expect(fakeCtx.depth).toBe(0);
    fakeCtx.reset();
    RunningSum(300, 200, [], 0.2);
    expect(fakeCtx.strokeTexts).toBe(0);
  });

  it('RunningSum is invisible past 0.8s and full before the fade window', () => {
    RunningSum(300, 200, [3, 7, 12], 0.3);
    expect(fakeCtx.strokeTexts).toBe(1);
    fakeCtx.reset();
    RunningSum(300, 200, [3, 7, 12], 0.9);
    expect(fakeCtx.strokeTexts).toBe(0);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('CommitFlash throws 12 fixed-arc particles, 4 under accessibilityMode (floor of ×0.4)', () => {
    state.accessibilityMode = false;
    CommitFlash(100, 100, 0.15);
    expect(fakeCtx.fillRects).toBe(12);
    state.accessibilityMode = true;
    fakeCtx.reset();
    CommitFlash(100, 100, 0.15);
    expect(fakeCtx.fillRects).toBe(4);
    state.accessibilityMode = false;
  });

  it('CommitFlash alphas stay in [0,1] and hit 0 past the 0.3s life', () => {
    const alphas = [];
    for (const t of [-0.5, 0, 0.05, 0.15, 0.3, 0.6]) {
      fakeCtx.reset();
      CommitFlash(100, 100, t);
      alphas.push(...fakeCtx.alphaAtFill);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
    }
    for (const a of alphas) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
    fakeCtx.reset();
    CommitFlash(100, 100, 0.6);
    expect(fakeCtx.alphaAtFill.at(-1)).toBe(0);
  });

  it('WhiteoutWipe expands with t/maxT and collapses to a thinner wipe under accessibilityMode', () => {
    WhiteoutWipe(200, 200, 0.125, 0.25);
    expect(fakeCtx.lastArcR).toBeCloseTo(260 * 0.5, 3);
    const midAlpha = fakeCtx.alphaAtFill.at(-1);
    fakeCtx.reset();
    WhiteoutWipe(200, 200, 0.02, 0.25); // progress 0.08 — inside the alpha ramp
    const earlyAlpha = fakeCtx.alphaAtFill.at(-1);
    expect(midAlpha).toBeGreaterThan(earlyAlpha);
    fakeCtx.reset();
    WhiteoutWipe(200, 200, 0.25, 0.25);
    expect(fakeCtx.fills).toBe(1); // one filled disc per wipe
    expect(fakeCtx.lastArcR).toBeCloseTo(260, 3);
    expect(fakeCtx.alphaAtFill.at(-1)).toBe(1);
    state.accessibilityMode = true;
    fakeCtx.reset();
    WhiteoutWipe(200, 200, 0.25, 0.25);
    expect(fakeCtx.lastArcR).toBeCloseTo(260 * 0.55, 3);
    state.accessibilityMode = false;
  });

  it('WhiteoutWipe defaults maxT to 0.25 and keeps alpha bounded at any t', () => {
    const alphas = [];
    for (const t of [-1, 0, 0.1, 0.25, 2]) {
      fakeCtx.reset();
      WhiteoutWipe(200, 200, t);
      alphas.push(...fakeCtx.alphaAtFill);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
    }
    for (const a of alphas) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it('PrimeFactorBurst: composite draws one `12 = 2·2·3` line, prime draws 6 digit glyphs', () => {
    PrimeFactorBurst(300, 200, [2, 2, 3], '#d4a017', 0.2);
    expect(fakeCtx.strokeTexts).toBe(1);
    fakeCtx.reset();
    PrimeFactorBurst(300, 200, [7], '#d4a017', 0.2);
    expect(fakeCtx.strokeTexts).toBe(6);
    fakeCtx.reset();
    PrimeFactorBurst(300, 200, [], '#d4a017', 0.2);
    expect(fakeCtx.strokeTexts).toBe(0);
  });

  it('PrimeFactorBurst prime shower drops to floor(6 × 0.4) = 2 glyphs under accessibilityMode', () => {
    state.accessibilityMode = true;
    PrimeFactorBurst(300, 200, [7], '#d4a017', 0.2);
    expect(fakeCtx.strokeTexts).toBe(2);
    state.accessibilityMode = false;
  });

  it('PrimeFactorBurst is invisible past 0.7s and keeps alpha bounded at any t', () => {
    const alphas = [];
    for (const t of [-0.5, 0, 0.35, 0.7, 1.5]) {
      fakeCtx.reset();
      PrimeFactorBurst(300, 200, [2, 2, 3], '#d4a017', t);
      alphas.push(...fakeCtx.alphaAtFill);
      fakeCtx.reset();
      PrimeFactorBurst(300, 200, [7], '#d4a017', t);
      alphas.push(...fakeCtx.alphaAtFill);
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
    }
    for (const a of alphas) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
    fakeCtx.reset();
    PrimeFactorBurst(300, 200, [7], '#d4a017', 0.9);
    expect(fakeCtx.strokeTexts).toBe(0);
  });

  it('all four primitives consume zero rng calls (pinned counting stub)', () => {
    const prevRng = window.rng;
    const spy = vi.fn(() => 0.5);
    window.rng = spy;
    try {
      for (const t of [-1, 0, 0.2, 0.8, 2]) {
        RunningSum(100, 100, [3, 7, 12], t);
        CommitFlash(100, 100, t);
        WhiteoutWipe(100, 100, t);
        PrimeFactorBurst(100, 100, [2, 2, 3], '#d4a017', t);
        PrimeFactorBurst(100, 100, [7], '#d4a017', t);
      }
      expect(spy).toHaveBeenCalledTimes(0);
    } finally {
      window.rng = prevRng;
    }
  });
});
