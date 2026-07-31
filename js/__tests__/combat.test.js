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

describe('B4: jump i-frames', () => {
  beforeEach(resetState);

  it('airtime no longer grants invincibility beyond JUMP_IFRAME', () => {
    const p = new Player('0');
    p.hp = 70;
    p.invincible = 0;
    p.dashTimer = 0;
    p.jumping = true;
    p.takeDamage(10);
    expect(p.hp).toBe(60);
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
    p.jumping = false;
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
    p.jumping = false;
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

describe('sword 360° spin attack', () => {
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

  it('hits every enemy within radius, front AND behind (full 360°)', () => {
    const p = makePlayer(0);
    const front = makeEnemy(600, 350, 100);  // 100px to the right
    const behind = makeEnemy(400, 350, 100); // 100px behind the aim direction
    state.enemies = [front, behind];
    p.swingSword(0);
    expect(front.hp).toBe(100 - KatanaPlayer.SWORD_DMG);
    expect(behind.hp).toBe(100 - KatanaPlayer.SWORD_DMG);
  });

  it('hits at distance 100 but misses beyond the 120px radius', () => {
    const p = makePlayer(0);
    const near = makeEnemy(600, 350, 100, 10); // 100px away
    const far = makeEnemy(630, 350, 100, 10);  // 130px away
    state.enemies = [near, far];
    p.swingSword(0);
    expect(near.hp).toBe(100 - KatanaPlayer.SWORD_DMG);
    expect(far.hp).toBe(100);
  });

  it('deals pistol-equal base damage: 14 at value 0, 34 at value 100', () => {
    const p = makePlayer(0);
    const e = makeEnemy(500, 350, 200);
    state.enemies = [e];
    p.swingSword(0);
    expect(e.hp).toBe(200 - 14);
    expect(e.hp).toBe(200 - KatanaPlayer.SWORD_DMG);

    p.value = 100;
    p.swordCooldown = 0;
    const e2 = makeEnemy(500, 350, 200);
    state.enemies = [e2];
    p.swingSword(0);
    expect(e2.hp).toBe(200 - (KatanaPlayer.SWORD_DMG + 100 * 0.2));
    expect(e2.hp).toBe(200 - 34);
  });

  it('does not one-shot: an enemy with hp 40 survives one swing at value 0', () => {
    const p = makePlayer(0);
    const e = makeEnemy(500, 350, 40);
    state.enemies = [e];
    p.swingSword(0);
    expect(e.dead).toBe(false);
    expect(e.hp).toBe(40 - KatanaPlayer.SWORD_DMG);
    expect(e.hp).toBeGreaterThan(0);
  });

  it('applies exactly one hit per swing call', () => {
    const p = makePlayer(0);
    const e = makeEnemy(500, 350, 100);
    state.enemies = [e];
    p.swingSword(0);
    expect(e.hp).toBe(100 - 14);
    p.swordCooldown = 0;
    p.attackDuration = 0;
    p.swingSword(0);
    expect(e.hp).toBe(100 - 28);
  });

  it('respects the 0.5s cooldown: a second swing within it does not fire', () => {
    const p = makePlayer(0);
    const e = makeEnemy(500, 350, 100);
    state.enemies = [e];
    const first = p.swingSword(0);
    const second = p.swingSword(0);
    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(e.hp).toBe(100 - 14);
    expect(p.swordCooldown).toBe(KatanaPlayer.SWORD_CD);
  });

  it('plays a 0.28s spin animation per swing', () => {
    const p = makePlayer(0);
    p.swingSword(0);
    expect(p.attackDuration).toBe(0.28);
  });
});
