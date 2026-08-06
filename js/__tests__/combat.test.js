import { describe, it, expect, beforeEach, vi } from 'vitest';
import { KatanaPlayer } from '../katana-player.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { Pickup, Powerup, LedgerFragmentPickup } from '../powerups.js';
import { state } from '../state.js';
import { update } from '../main.js';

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
  state.comboMilestones = new Set();
  state.hitstop = 0;
  state.screenShake = 0;
  state.score = 0;
  state.kills = 0;
  state.wave = 1;
  window.keys = {};
  window.keyBindings = null;
}

describe('B4: blink i-frames', () => {
  beforeEach(resetState);

  it('blink grants exactly BLINK_IFRAME of invincibility (jump removed)', () => {
    const p = new Player('0');
    p.invincible = 0;
    p.blink(0);
    expect(p.invincible).toBe(KatanaPlayer.BLINK_IFRAME);
    for (let i = 0; i < 25; i++) p.update(0.01);
    expect(p.invincible).toBe(0);
    // the Z-hop jump is fully removed — no stale jump state may survive
    expect(p.z).toBeUndefined();
    expect(p.vz).toBeUndefined();
    expect(p.jumping).toBeUndefined();
    p.takeDamage(10);
    expect(p.hp).toBe(p.maxHp - 10);
  });
});

describe('B4: dash contact damage', () => {
  beforeEach(resetState);

  it('hits each enemy exactly once per dash', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.dashTimer = 0.05;
    p.dashDir = { x: 1, y: 0 };
    p.dashHitSet = new Set();
    const e1 = new Enemy(10, 510, 350, 'normal');
    const e2 = new Enemy(10, 520, 350, 'normal');
    state.enemies = [e1, e2];

    update(0.01);
    expect(e1.maxHp - e1.hp).toBe(5);
    expect(e2.maxHp - e2.hp).toBe(5);

    update(0.01);
    expect(e1.maxHp - e1.hp).toBe(5);
    expect(e2.maxHp - e2.hp).toBe(5);
    expect(state.hitstop).toBeLessThanOrEqual(0.03);
  });
});

describe('B4: dash direction respects key rebinds', () => {
  beforeEach(resetState);

  it('dashes along the rebound moveLeft key', () => {
    const p = new Player('0');
    state.player = p;
    window.keys = { l: true };
    window.keyBindings = { moveLeft: ['l'], moveRight: ['d'], moveUp: ['w'], moveDown: ['s'] };
    p.dashCooldown = 0;
    p.dashTimer = 0;
    p.dash();
    expect(p.dashDir.x).toBe(-1);
    expect(p.dashDir.y).toBeCloseTo(0, 10);
  });
});

describe('B4: counter without a target', () => {
  beforeEach(resetState);

  it('does not consume the swing when no enemy exists', () => {
    const p = new Player('0');
    state.player = p;
    p.perfectDodgeWindow = 1;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    p.swingSword(0);
    expect(p.swordCooldown).toBeGreaterThan(0);
    expect(p.attackDuration).toBeGreaterThan(0);
    expect(p.executeCounter(0)).toBe(false);
  });
});

describe('wave-2 powerup buffs', () => {
  beforeEach(resetState);

  it('initializes every wave-2 buff flag on a fresh player', () => {
    const p = new Player('0');
    expect(p.integralBuffTimer).toBe(0);
    expect(p.x10BuffTimer).toBe(0);
    expect(p.rootBuffTimer).toBe(0);
    expect(p.divFieldTimer).toBe(0);
    expect(p.limitBuffTimer).toBe(0);
    expect(p.partialHits).toBe(0);
    expect(p.piBuffTimer).toBe(0);
    expect(p.burnQueue).toEqual([]);
    expect(p.hitCounts).toBeInstanceOf(Map);
  });

  it('buff timers all decay with dt and clamp at 0', () => {
    const p = new Player('0');
    p.integralBuffTimer = 1; p.x10BuffTimer = 1; p.rootBuffTimer = 1;
    p.divFieldTimer = 1; p.limitBuffTimer = 1; p.piBuffTimer = 1;
    p.update(1.1);
    expect(p.integralBuffTimer).toBe(0);
    expect(p.x10BuffTimer).toBe(0);
    expect(p.rootBuffTimer).toBe(0);
    expect(p.divFieldTimer).toBe(0);
    expect(p.limitBuffTimer).toBe(0);
    expect(p.piBuffTimer).toBe(0);
  });

  it('∫ Integral queues a 3s burn DoT at 10% dps per hit and ticks it', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.integralBuffTimer = 8;
    const e = new Enemy(100, 300, 350, 'normal');
    state.enemies = [e];
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI);
    expect(p.burnQueue).toHaveLength(1);
    const burst = e.maxHp - e.hp;
    const dps = burst * 0.1;
    for (let i = 0; i < 60; i++) p.update(1 / 60); // ~1s of ticking
    expect(e.maxHp - e.hp).toBeGreaterThan(burst + dps * 0.9);
    for (let i = 0; i < 130; i++) p.update(1 / 60); // past 3s → drained
    expect(p.burnQueue).toHaveLength(0);
  });

  it('∫ Integral burn ticks use the burn source', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.integralBuffTimer = 8;
    let seenSource = null;
    const spy = { takeDamage(dmg, playerRef, source) { seenSource = source; } };
    p.burnQueue.push({ enemy: spy, dps: 10, t: 3 });
    p.update(1 / 60);
    expect(seenSource).toBe('burn');
    expect(p.burnQueue).toHaveLength(1);
  });

  it('×10 Multiply multiplies damage by 1.4', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.x10BuffTimer = 8;
    const e = new Enemy(100, 300, 350, 'normal');
    state.enemies = [e];
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI);
    const buffed = e.maxHp - e.hp;
    const e2 = new Enemy(100, 300, 350, 'normal');
    state.enemies = [e2];
    p.x10BuffTimer = 0;
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI);
    const base = e2.maxHp - e2.hp;
    expect(buffed).toBeCloseTo(base * 1.4, 0);
  });

  it('√ Extract Root: every 4th hit on the same enemy deals ×2.5', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.rootBuffTimer = 8;
    const e = new Enemy(500, 300, 350, 'normal');
    state.enemies = [e];
    const hits = [];
    for (let i = 0; i < 4; i++) {
      p.pistolCooldown = 0;
      const before = e.hp;
      p.shootPistol(Math.PI);
      hits.push(before - e.hp);
    }
    expect(hits[0]).toBeCloseTo(hits[1], 0);
    expect(hits[1]).toBeCloseTo(hits[2], 0);
    expect(hits[3]).toBeCloseTo(hits[2] * 2.5, 0);
    expect(p.hitCounts.get(e)).toBe(0); // counter resets on the 4th
  });

  it('√ Extract Root does nothing without the buff', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    const e = new Enemy(500, 300, 350, 'normal');
    state.enemies = [e];
    const hits = [];
    for (let i = 0; i < 4; i++) {
      p.pistolCooldown = 0;
      const before = e.hp;
      p.shootPistol(Math.PI);
      hits.push(before - e.hp);
    }
    expect(hits[3]).toBeCloseTo(hits[0], 0);
  });

  it('÷ Divide Field: enemies within 250px take ×1.5, outside do not', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.divFieldTimer = 8;
    const near = new Enemy(100, 520, 350, 'normal'); // 20px — inside the field
    state.enemies = [near];
    p.pistolCooldown = 0;
    p.shootPistol(0);
    expect(near.maxHp - near.hp).toBeCloseTo(14 * 1.5, 0);
    const far = new Enemy(100, 820, 350, 'normal'); // 320px — outside
    state.enemies = [far];
    p.pistolCooldown = 0;
    p.shootPistol(0);
    expect(far.maxHp - far.hp).toBeCloseTo(14, 0);
  });

  it('∂ Partial Derivative: an attack also applies a 50% second hit, consuming a charge', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.partialHits = 3;
    const e = new Enemy(500, 300, 350, 'normal');
    state.enemies = [e];
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI);
    expect(e.maxHp - e.hp).toBeCloseTo(14 * 1.5, 0);
    expect(p.partialHits).toBe(2);
  });

  it('∂ Partial Derivative: a whiffed attack does not consume a charge', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.partialHits = 1;
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI); // no enemies
    expect(p.partialHits).toBe(1);
  });

  it('π Circumference: every sword step sweeps 360° while active', () => {
    function fakeEnemy(x, y, hp, size) {
      return {
        x, y, size: size || 10, hp, maxHp: hp, dead: false,
        takeDamage(dmg) { this.hp -= dmg; if (this.hp <= 0) this.dead = true; },
      };
    }
    function swingAndHit(p, angle) {
      p.swingSword(angle);
      p.update(0.1);
      p.update(0.5);
    }
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.piBuffTimer = 8;
    const front = fakeEnemy(600, 350, 100);
    const behind = fakeEnemy(400, 350, 100);
    state.enemies = [front, behind];
    swingAndHit(p, 0); // step 1 normally only covers the front arc
    expect(front.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);
    expect(behind.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);
  });
});

describe('B4: pickups render at their real Y', () => {
  beforeEach(resetState);

  it('Pickup.draw translates to this.x, this.y + bobY', async () => {
    const canvasMod = await import('../canvas.js');
    const p = new Pickup(100, 200, 'hp');
    p.bob = 0;
    p.draw();
    const lastTranslate = canvasMod.ctx.translate.mock.calls.at(-1);
    expect(lastTranslate).toEqual([100, 200]);
  });

  it('LedgerFragmentPickup.draw translates to this.x, this.y + bobY', async () => {
    const canvasMod = await import('../canvas.js');
    const p = new LedgerFragmentPickup(100, 200, 'f01');
    p.bob = 0;
    p.draw();
    const lastTranslate = canvasMod.ctx.translate.mock.calls.at(-1);
    expect(lastTranslate).toEqual([100, 200]);
  });

  it('Powerup.draw translates to this.x, this.y + bobY', async () => {
    const canvasMod = await import('../canvas.js');
    const p = new Powerup(100, 200, 'dmg');
    p.bob = 0;
    p.draw();
    const lastTranslate = canvasMod.ctx.translate.mock.calls.at(-1);
    expect(lastTranslate).toEqual([100, 200]);
  });
});

describe('B4: powerup buffs apply', () => {
  beforeEach(resetState);

  it('dmgBuff doubles pistol damage and decays with the timer', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    const e = new Enemy(10, 300, 350, 'normal');
    state.enemies = [e];
    p.dmgBuff = 2;
    p.dmgBuffTimer = 5;
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI);
    const buffedDelta = e.maxHp - e.hp;

    p.update(5.1);
    expect(p.dmgBuff).toBe(1);

    const e2 = new Enemy(10, 300, 350, 'normal');
    state.enemies = [e2];
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI);
    const baseDelta = e2.maxHp - e2.hp;
    expect(buffedDelta).toBeCloseTo(baseDelta * 2, 0);
  });

  it('speedBuff doubles movement speed', () => {
    const p = new Player('0');
    state.player = p;
    p.speedBuff = 2;
    p.speedBuffTimer = 5;
    window.keys = { d: true };
    p.update(1 / 60);
    const fastDelta = p.x - 500;
    p.speedBuff = 1;
    p.x = 500;
    p.update(1 / 60);
    expect(fastDelta).toBeCloseTo(2 * (p.x - 500), 5);
  });

  it('shieldHp absorbs damage before HP', () => {
    const p = new Player('0');
    state.player = p;
    p.hp = 70;
    p.invincible = 0;
    p.dashTimer = 0;
    p.shieldHp = 10;
    p.takeDamage(10);
    expect(p.hp).toBe(70);
    expect(p.shieldHp).toBe(0);
  });
});

describe('B4: character gimmicks', () => {
  beforeEach(resetState);

  it('-1: valueHp reduces value before HP', () => {
    const p = new Player('-1');
    state.player = p;
    p.value = 50;
    p.hp = 70;
    p.invincible = 0;
    p.dashTimer = 0;
    p.takeDamage(10);
    expect(p.value).toBe(40);
    expect(p.hp).toBe(70);
  });

  it('-1: doubleDmg doubles sword damage', () => {
    const p = new Player('-1');
    state.player = p;
    p.x = 500;
    p.y = 350;
    const e = new Enemy(10, 500, 350, 'normal');
    state.enemies = [e];
    p.swordCooldown = 0;
    p.swingSword(0);
    p.update(0.1);
    p.update(0.1); // mid-sweep (0.17s) → step-1 hit lands
    expect(e.maxHp - e.hp).toBeCloseTo(KatanaPlayer.SWORD_DMG * 2, 0);
  });

  it('i: dash grants pass-through (phaseIntangible during the dash)', () => {
    const p = new Player('i');
    state.player = p;
    p.dashCooldown = 0;
    p.dashTimer = 0;
    p.dash();
    expect(p.phaseIntangible).toBe(true);
    p.dashTimer = 0;
    p.update(0.01);
    expect(p.phaseIntangible).toBe(false);
  });
});

describe('3-step sword combo', () => {
  beforeEach(resetState);

  function makeEnemy(x, y, hp, size) {
    return {
      x, y, size: size || 10, hp, maxHp: hp, dead: false,
      takeDamage(dmg) { this.hp -= dmg; if (this.hp <= 0) this.dead = true; },
    };
  }

  function makePlayer(value) {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.value = value;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    return p;
  }

  // swing + advance past the mid-sweep hit (0.17s in: WINDUP +
  // SWING_ACTIVE/2) and the 0.5s step lock (next step can fire)
  function swingAndHit(p, angle) {
    p.swingSword(angle);
    p.update(0.1);
    p.update(0.5);
  }

  it('step 1 is a 110° arc toward aim: hits front, misses behind', () => {
    const p = makePlayer(0);
    const front = makeEnemy(600, 350, 100);  // 100px right of the aim
    const behind = makeEnemy(400, 350, 100); // 100px behind the aim
    state.enemies = [front, behind];
    swingAndHit(p, 0);
    expect(front.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);
    expect(behind.hp).toBe(100);
    expect(p.comboStep).toBe(2);
  });

  it('step 2 is centered on the aim too (direction control): hits front, misses behind', () => {
    const p = makePlayer(0);
    const front = makeEnemy(600, 350, 100);
    const behind = makeEnemy(400, 350, 100);
    state.enemies = [front, behind];
    swingAndHit(p, 0); // step1: front
    swingAndHit(p, 0); // step2: SAME aim axis → front again, not the rear
    expect(front.hp).toBe(100 - KatanaPlayer.STEP_DMG[0] - KatanaPlayer.STEP_DMG[1]);
    expect(behind.hp).toBe(100);
    expect(p.comboStep).toBe(3);
  });

  it('step 3 is a 230° finisher: 20 dmg in a wide arc, knockback, combo reset', () => {
    const p = makePlayer(0);
    // OPERATORS (Wave B2): the default + stance knocks back on EVERY landed
    // step (14px, FINISHER_KNOCKBACK), so the front enemy starts 20px closer
    // to stay inside SLASH_RADIUS through the 3-step chain.
    const front = makeEnemy(580, 350, 100);     // 0° — dead ahead
    const side = makeEnemy(500, 470, 100);      // 90° — inside the 115° half-sweep
    const behind = makeEnemy(400, 350, 100);    // 180° — outside the 230° arc
    state.enemies = [front, side, behind];
    const fx = front.x;
    const sx = side.x;
    swingAndHit(p, 0);
    swingAndHit(p, 0);
    swingAndHit(p, 0); // finisher
    expect(front.hp).toBe(100 - KatanaPlayer.STEP_DMG[0] - KatanaPlayer.STEP_DMG[1] - KatanaPlayer.STEP_DMG[2]);
    expect(side.hp).toBe(100 - KatanaPlayer.STEP_DMG[2]); // 90° is outside the 110° steps, inside the 230° finisher
    expect(behind.hp).toBe(100); // the finisher is NOT a 360° spin
    expect(front.x).toBeCloseTo(fx + KatanaPlayer.FINISHER_KNOCKBACK * 3, 5); // + stance pushes every step (angle 0)
    expect(side.x).toBeCloseTo(sx, 5);                                        // side knockback is vertical-only
    expect(p.comboStep).toBe(1);
    expect(state.hitstop).toBe(KatanaPlayer.STEP_HITSTOP[2]);
  });

  it('deals 14/14/20 base damage per step (all centered on the same aim)', () => {
    const p = makePlayer(0);
    // one enemy in the aim arc: every step hits the SAME zone now
    const e1 = makeEnemy(600, 350, 100);
    state.enemies = [e1];
    swingAndHit(p, 0); // step1
    expect(e1.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);

    const e2 = makeEnemy(600, 350, 100);
    state.enemies = [e2];
    swingAndHit(p, 0); // step2 — same arc zone
    expect(e2.hp).toBe(100 - KatanaPlayer.STEP_DMG[1]);

    const e3 = makeEnemy(600, 350, 100);
    state.enemies = [e3];
    swingAndHit(p, 0); // step3 finisher
    expect(e3.hp).toBe(100 - KatanaPlayer.STEP_DMG[2]);
  });

  it('value scaling matches the old formula: 34 on step 1 at value 100', () => {
    const p = makePlayer(100);
    const e = makeEnemy(600, 350, 200);
    state.enemies = [e];
    swingAndHit(p, 0);
    expect(e.hp).toBe(200 - (KatanaPlayer.STEP_DMG[0] + 100 * 0.2));
    expect(e.hp).toBe(200 - 34);
  });

  it('hitstop scales per landed step: 0.03 / 0.05 / 0.08', () => {
    const p = makePlayer(0);
    // front starts 20px closer so the + stance's per-step knockback (14px)
    // keeps it inside SLASH_RADIUS for all three steps (Wave B2 operators).
    state.enemies = [makeEnemy(580, 350, 500), makeEnemy(400, 350, 500)];
    swingAndHit(p, 0); // step1 hits front
    expect(state.hitstop).toBe(0.03);
    state.hitstop = 0;
    swingAndHit(p, 0); // step2 hits front (same aim axis)
    expect(state.hitstop).toBe(0.05);
    state.hitstop = 0;
    swingAndHit(p, 0); // finisher
    expect(state.hitstop).toBe(0.08);
  });

  it('combo resets when a step misses', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 100);
    state.enemies = [e];
    swingAndHit(p, 0); // step1 hits → combo 2
    state.enemies = [];
    swingAndHit(p, 0); // step2 whiffs
    expect(p.comboStep).toBe(1);
    state.enemies = [e];
    swingAndHit(p, 0); // step1 again (14 dmg)
    expect(e.hp).toBe(100 - 28);
    expect(p.comboStep).toBe(2);
  });

  it('combo resets after the 0.8s timeout', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 100);
    state.enemies = [e];
    swingAndHit(p, 0); // step1 → combo 2
    p.lastSwingTime = Date.now() - 900; // expire the window
    swingAndHit(p, 0); // timeout reset → step1 again (a stale step2 would also hit the front now)
    expect(p.comboStep).toBe(2);
    expect(e.hp).toBe(100 - 28);
  });

  it('respects the per-step lock: mash during it buffers the next step', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 100);
    state.enemies = [e];
    const first = p.swingSword(0);
    expect(first).toBe(true);
    expect(p.swordCooldown).toBe(KatanaPlayer.STEP_LOCK);
    expect(p.attackDuration).toBe(KatanaPlayer.SWING_DURATION);
    p.update(0.1); // windup passes (0.08s) but the mid-sweep hit (0.17s) has NOT resolved yet
    expect(p.swingHitDone).toBe(false);
    p.update(0.1); // mid-sweep: step1 hit resolves → combo 2
    p.update(0.1); // step lock down to 0.2s
    const second = p.swingSword(0); // mash during the lock → buffered
    expect(second).toBe(false);
    expect(p.bufferedSword).toBeTruthy();
    p.update(0.25); // lock clears → buffered step2 fires (age 0.3 still fresh)
    expect(p.bufferedSword).toBeNull();
    expect(p.attackDuration).toBeGreaterThan(0);
    p.update(0.2); // step2 resolves — same aim axis, so it HITS the front enemy
    expect(e.hp).toBe(100 - KatanaPlayer.STEP_DMG[0] - KatanaPlayer.STEP_DMG[1]);
    expect(p.comboStep).toBe(3);
  });

  it('finisher grants the longer 0.5s cooldown', () => {
    const p = makePlayer(0);
    state.enemies = [makeEnemy(600, 350, 500), makeEnemy(400, 350, 500)];
    swingAndHit(p, 0);
    p.update(0.5);
    swingAndHit(p, 0);
    p.update(0.5);
    p.swingSword(0); // finisher
    expect(p.swordCooldown).toBe(KatanaPlayer.SWORD_CD);
  });

  it('drops a buffered swing older than 0.3s without firing it', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 100);
    state.enemies = [e];
    p.swingSword(0);
    p.swingSword(0);
    p.bufferedSwordAge = 0;
    p.swordCooldown = 0;
    p.update(0.01);
    expect(p.bufferedSword).toBeNull();
    expect(e.hp).toBe(100);
  });

  it('hits at distance 100 but misses beyond the 120px radius', () => {
    const p = makePlayer(0);
    const near = makeEnemy(600, 350, 100, 10); // 100px away
    const far = makeEnemy(630, 350, 100, 10);  // 130px away
    state.enemies = [near, far];
    swingAndHit(p, 0);
    expect(near.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);
    expect(far.hp).toBe(100);
  });

  it('does not one-shot: an enemy with hp 40 survives one step at value 0', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 40);
    state.enemies = [e];
    swingAndHit(p, 0);
    expect(e.dead).toBe(false);
    expect(e.hp).toBe(40 - KatanaPlayer.STEP_DMG[0]);
    expect(e.hp).toBeGreaterThan(0);
  });

  it('kills count and spawn the kill-finisher burst', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 14);
    state.enemies = [e];
    swingAndHit(p, 0);
    expect(e.dead).toBe(true);
    expect(p.killCounter).toBe(1);
    expect(state.particles.some(pt => pt.constructor && pt.constructor.name === 'ExpandingRing')).toBe(true);
  });

  it('finisher momentum: a killing step 3 chains back to step 2 (2→3→2→3)', () => {
    const p = makePlayer(0);
    // enemy in the aim arc: covered by every step (same arc zone now)
    const front = makeEnemy(560, 350, 34); // 14 + 14 + 20 → finisher kills
    state.enemies = [front];
    swingAndHit(p, 0); // step 1
    expect(p.comboStep).toBe(2);
    swingAndHit(p, 0); // step 2
    expect(p.comboStep).toBe(3);
    swingAndHit(p, 0); // finisher kills
    expect(front.dead).toBe(true);
    expect(p.comboStep).toBe(2);
    // the chain continues: the next swing is a step 2, still aimed forward
    const next = makeEnemy(560, 350, 100);
    state.enemies = [next];
    swingAndHit(p, 0); // step 2 hits the front enemy
    expect(next.hp).toBe(100 - KatanaPlayer.STEP_DMG[1]);
    expect(p.comboStep).toBe(3);
    swingAndHit(p, 0); // non-lethal finisher resolves back to 1
    expect(next.hp).toBe(100 - KatanaPlayer.STEP_DMG[1] - KatanaPlayer.STEP_DMG[2]);
    expect(p.comboStep).toBe(1);
  });

  it('finisher momentum: a finisher that kills multiple enemies still chains to step 2', () => {
    const p = makePlayer(0);
    state.enemies = [makeEnemy(560, 350, 34), makeEnemy(600, 350, 34)];
    swingAndHit(p, 0); // step 1 hits both
    swingAndHit(p, 0); // step 2 hits both
    swingAndHit(p, 0); // finisher kills both
    expect(p.comboStep).toBe(2);
  });

  it('finisher momentum: a non-lethal finisher resolves back to step 1', () => {
    const p = makePlayer(0);
    const front = makeEnemy(560, 350, 100);
    state.enemies = [front];
    swingAndHit(p, 0); // step 1
    swingAndHit(p, 0); // step 2
    swingAndHit(p, 0); // finisher hits but does not kill
    expect(front.dead).toBe(false);
    expect(front.hp).toBe(100 - KatanaPlayer.STEP_DMG[0] - KatanaPlayer.STEP_DMG[1] - KatanaPlayer.STEP_DMG[2]);
    expect(p.comboStep).toBe(1);
  });

  it('finisher momentum: a whiffed finisher still resets to step 1', () => {
    const p = makePlayer(0);
    const side = makeEnemy(500, 450, 100);
    state.enemies = [side];
    swingAndHit(p, 0); // step 1
    swingAndHit(p, 0); // step 2
    state.enemies = [];
    swingAndHit(p, 0); // finisher whiffs
    expect(p.comboStep).toBe(1);
  });
});

describe('counter corpse guard', () => {
  beforeEach(resetState);

  it('swing does not counter-execute on a corpse killed mid-dash', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    const e = new Enemy(10, 530, 350, 'kMelee');
    state.enemies = [e];
    p.dash();
    expect(p.perfectDodgeWindow).toBeGreaterThan(0);
    expect(p.nearEnemyDuringDash).toBe(e);
    e.takeDamage(9999, p);
    expect(e.dead).toBe(true);
    const xBefore = p.x;
    const yBefore = p.y;
    const kcBefore = p.killCounter;
    const comboBefore = state.combo;
    p.swingSword(0);
    expect(p.x).toBe(xBefore);
    expect(p.y).toBe(yBefore);
    expect(state.combo).toBe(comboBefore);
    expect(p.killCounter).toBe(kcBefore);
    expect(p.executeCounter(0)).toBe(false);
  });
});

describe('counter damage multiplier', () => {
  beforeEach(resetState);

  it('counter respects the dmgBuff ×2 multiplier', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    const e = new Enemy(100, 530, 350, 'kMelee');
    state.enemies = [e];
    p.dash();
    p.dmgBuff = 2;
    p.dmgBuffTimer = 5;
    p.executeCounter(0);
    expect(e.maxHp - e.hp).toBeCloseTo(KatanaPlayer.COUNTER_BASE * 2, 0);
  });
});

describe('sword hit sound', () => {
  beforeEach(resetState);

  it('plays exactly one playHit per sword hit (enemy takeDamage owns it)', async () => {
    const audio = await import('../audio.js');
    const spy = vi.spyOn(audio, 'playHit');
    try {
      const p = new Player('0');
      state.player = p;
      p.x = 500;
      p.y = 350;
      p.swordCooldown = 0;
      const e = new Enemy(50, 500, 350, 'normal');
      state.enemies = [e];
      p.swingSword(0);
      p.update(0.1);
      p.update(0.1); // mid-sweep (0.17s) → step-1 hit lands → enemy takeDamage plays the hit sound
      expect(spy).toHaveBeenCalledTimes(1);
      expect(e.maxHp - e.hp).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  });
});
