import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { Enemy, getHpMult } from '../enemy.js';
import { EnemyProjectile } from '../enemy-projectile.js';
import { pickEnemyType } from '../enemy-utils.js';
import { state } from '../state.js';
import { Player } from '../player.js';
import { KatanaPlayer } from '../katana-player.js';
import { hooks } from '../hooks.js';
import { ENEMY_UNLOCK_WAVE } from '../../data/enemies.js';
import { LEDGER_FRAGMENTS } from '../../data/lore.js';

// Stateful fake ctx (same semantics as draw-state.test.js): save/restore
// push/pop a real stack of transform + globalAlpha so the W3 telegraph
// draws (tether, rings, spiral, chains, pulses) can be asserted on balance.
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

describe('Enemy', () => {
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
    state.screenShake = 0;
    localStorage.clear();
  });

  it('creates an enemy with value and position', () => {
    const e = new Enemy(10, 100, 200);
    expect(e.x).toBe(100);
    expect(e.y).toBe(200);
    expect(e.value).toBe(10);
    expect(e.dead).toBe(false);
  });

  it('generates display number for small values', () => {
    const e = new Enemy(5, 100, 200, 'normal');
    expect(e.displayNumber).toBe('5');
  });

  it('takeDamage reduces hp', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    const initialHp = e.hp;
    e.takeDamage(5, state.player);
    expect(e.hp).toBe(initialHp - 5);
    expect(e.hitFlash).toBeGreaterThan(0);
  });

  it('takeDamage kills enemy when hp <= 0', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(9999, state.player);
    expect(e.dissolveTimer).toBeGreaterThan(0);
  });

  it('die increments kills and score', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(9999, state.player);
    expect(state.kills).toBe(1);
    expect(state.score).toBeGreaterThan(0);
  });

  it('fast type has higher speed', () => {
    const fast = new Enemy(10, 100, 200, 'fast');
    const normal = new Enemy(10, 100, 200, 'normal');
    expect(fast.speed).toBeGreaterThan(normal.speed);
  });

  it('tank type has higher hp', () => {
    const tank = new Enemy(10, 100, 200, 'tank');
    const normal = new Enemy(10, 100, 200, 'normal');
    expect(tank.hp).toBeGreaterThan(normal.hp);
  });

  it('splitter splits into 2 on death', () => {
    const splitter = new Enemy(10, 100, 200, 'splitter');
    state._spawnQueue = [];
    splitter.takeDamage(9999, state.player);
    expect(state._spawnQueue.length).toBe(2);
    expect(state._spawnQueue[0]).toBeInstanceOf(Enemy);
    expect(state.enemies.filter(e => e !== splitter).length).toBe(0);
  });

  it('negative type has zero speed', () => {
    const neg = new Enemy(10, 100, 200, 'negative');
    expect(neg.speed).toBe(0);
  });

  it('anomaly modifier applied when wave >= 5', () => {
    state.wave = 5;
    const e = new Enemy(10, 100, 200, 'normal');
    if (e.anomaly) {
      expect(ENEMY_ANOMALIES).toContain(e.anomaly);
    }
  });
});

const ENEMY_ANOMALIES = ['recursive', 'irrational', 'complex', 'primeTouched'];

describe('Enemy HP ×3', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
  });

  it('normal enemy has triple HP scaled by wave inflation', () => {
    const e = new Enemy(10, 100, 100, 'normal');
    const hpMult = getHpMult();
    const expectedSingle = Math.floor((10 * 2 + 5) * hpMult);
    expect(e.hp).toBe(expectedSingle * 3);
  });

  it('tank enemy has triple HP scaled by wave inflation', () => {
    const e = new Enemy(10, 100, 100, 'tank');
    const hpMult = getHpMult();
    const expectedSingle = Math.floor((10 * 4 + 10) * hpMult);
    expect(e.hp).toBe(expectedSingle * 3);
  });
});

describe('Bomber enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 9;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('creates a bomber with bomb timer', () => {
    const e = new Enemy(5, 100, 100, 'bomber');
    expect(e.bombTimer).toBeDefined();
  });

  it('drops a bomb when timer expires', () => {
    const e = new Enemy(5, 100, 100, 'bomber');
    e.bombTimer = 0;
    e.update(0.1);
    const hasBomb = state.projectiles.some(p => p.constructor.name === 'BombProjectile');
    expect(hasBomb).toBe(true);
  });
});

describe('Voidcaller enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 14;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
  });

  it('creates a voidcaller with void timer', () => {
    const e = new Enemy(5, 100, 100, 'voidcaller');
    expect(e.voidTimer).toBeDefined();
  });
});

describe('Dasher enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 6;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('creates a dasher with dash timer', () => {
    const e = new Enemy(5, 100, 100, 'dasher');
    expect(e.dashTimer).toBeDefined();
    expect(e.dashing).toBe(false);
  });

  it('dasher dashes toward player when timer expires', () => {
    const e = new Enemy(5, 100, 100, 'dasher');
    e.dashTimer = 0;
    e.dashWindup = 0;
    const origX = e.x;
    e.update(0.2);
    expect(e.x).not.toBe(origX);
  });
});

describe('Enemy edge-stuck fix', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
  });

  it('enemy at right edge moves left toward player', () => {
    const e = new Enemy(5, 1020, 300, 'normal');
    const origX = e.x;
    e.update(0.016);
    expect(e.x).toBeLessThan(origX);
  });
});

describe('Prime enemy combo window', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 12;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.comboMilestones = new Set();
  });

  it('3 hits within the 1s window breach and deal damage', () => {
    const e = new Enemy(10, 100, 200, 'prime');
    const initialHp = e.hp;
    e.takeDamage(50, state.player);
    e.update(0.1);
    e.takeDamage(50, state.player);
    e.update(0.1);
    e.takeDamage(50, state.player);
    expect(e.hp).toBeLessThan(initialHp);
  });

  it('combo resets once the 1s window elapses without a hit', () => {
    const e = new Enemy(10, 100, 200, 'prime');
    const initialHp = e.hp;
    e.takeDamage(50, state.player);
    e.takeDamage(50, state.player);
    e.update(1.1);
    e.takeDamage(50, state.player);
    e.takeDamage(50, state.player);
    expect(e.hp).toBe(initialHp);
  });
});

describe('Imaginary enemy phase window', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 10;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.comboMilestones = new Set();
  });

  it('is damageable during the solid half of the cycle only', () => {
    const e = new Enemy(10, 100, 200, 'imaginary');
    e.update(0.1); // phaseTimer wraps into the intangible window (0.8 > 0.45)
    const hpBefore = e.hp;
    expect(e.takeDamage(5, state.player)).toBe(false);
    expect(e.hp).toBe(hpBefore);

    e.phaseTimer = e.phaseInterval * 0.2; // solid window
    expect(e.takeDamage(5, state.player)).toBe(true);
    expect(e.hp).toBeLessThan(hpBefore);
  });
});

describe('Explosive enemy fuse', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 3;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.comboMilestones = new Set();
    state.screenShake = 0;
  });

  it('fuse starts only when the player enters aggro range, then detonates', () => {
    const e = new Enemy(5, 900, 600, 'explosive'); // far corner
    state.enemies = [e];
    const p = state.player; // default spawn (500,350): d ≈ 472 > 360
    e.update(2.5);
    expect(e.ticking).toBe(false); // fuse never starts from spawn
    expect(e.dead).toBe(false);
    expect(e.fuseTimer).toBe(2.5); // and never ticked

    // player enters aggro → fuse armed and counting
    p.x = 900;
    p.y = 550; // ~50-160px away depending on the enemy's wobble walk
    e.update(0.1);
    expect(e.ticking).toBe(true);
    e.update(0.1); // fuse ticks from the frame after arming
    expect(e.fuseTimer).toBeLessThan(2.5);

    // point-blank boom: the fuse branch explodes BEFORE the contact check in
    // the same update, so no contact i-frames are up when the blast lands
    p.x = e.x;
    p.y = e.y;
    p.invincible = 0;
    const hpBefore = p.hp;
    e.fuseTimer = 0.05;
    e.update(0.1);
    expect(e.dead).toBe(true);
    expect(p.hp).toBeLessThan(hpBefore); // player in blast radius
    expect(state.screenShake).toBeGreaterThanOrEqual(4);
  });

  it('is armed by attack even outside aggro range', () => {
    const e = new Enemy(5, 900, 600, 'explosive');
    state.enemies = [e];
    state.player.x = 100;
    state.player.y = 100;
    e.takeDamage(1, state.player); // ranged hit from far away
    expect(e.ticking).toBe(true);
  });

  it('kill-during-fuse triggers the on-death AoE', () => {
    const e = new Enemy(5, 400, 350, 'explosive');
    state.enemies = [e];
    state.player.x = 400;
    state.player.y = 500; // inside blast radius (160), outside contact range
    e.update(0.1); // aggro → fuse armed
    expect(e.ticking).toBe(true);
    const hpBefore = state.player.hp; // untouched: no contact hit
    e.takeDamage(9999, state.player);
    expect(e.dead).toBe(true);
    expect(state.player.hp).toBeLessThan(hpBefore); // the boom itself hurt
    expect(state.screenShake).toBeGreaterThanOrEqual(4);
  });
});

describe('kRanged enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 4;
    state.player = new Player('0');
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('shoot interval comes from ENEMY_TYPES data, not a flat 1.8s', () => {
    const e = new Enemy(10, 100, 200, 'kRanged');
    expect(e.shootInterval).toBe(1.0);
    expect(e.shootIntervalRand).toBe(1.0);
    e.shootTimer = 0;
    e.update(0.01);
    expect(state.projectiles.length).toBe(1);
    expect(e.shootTimer).toBeGreaterThanOrEqual(1.0);
    expect(e.shootTimer).toBeLessThanOrEqual(2.0);
  });
});

describe('Negative enemy drain', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 4;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('drains value only when the player is not invincible', () => {
    const e = new Enemy(10, 500, 350, 'negative');
    state.player.value = 100;
    state.player.invincible = 0.5;
    e.update(0.5);
    expect(state.player.value).toBe(100);
    state.player.invincible = 0;
    e.update(0.5);
    expect(state.player.value).toBeLessThan(100);
  });
});

describe('Tank ledger stacks', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 2;
    state.player = new Player('0');
    state.enemies = [];
  });

  it('decay one stack every 6s without hits', () => {
    const e = new Enemy(10, 100, 200, 'tank');
    e.skillTimer = 1e9; // no skill re-stacking during the window
    e.ledgerStacks = 3;
    for (let i = 0; i < 6 * 60 + 30; i++) e.update(1 / 60); // 6s → 1 decay
    expect(e.ledgerStacks).toBe(2);
    for (let i = 0; i < 6 * 60 + 30; i++) e.update(1 / 60); // 12s → 2 decay
    expect(e.ledgerStacks).toBe(1);
    for (let i = 0; i < 6 * 60 + 30; i++) e.update(1 / 60); // 18s → 3 decay
    expect(e.ledgerStacks).toBe(0);
  });
});

describe('Bomb friendly-fire guards (Task C flag consumed by enemy)', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 12;
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.comboMilestones = new Set();
  });

  it('bomb damage never triggers a fraction split', () => {
    const frac = new Enemy(10, 100, 200, 'fraction');
    frac.hp = Math.floor(frac.maxHp * 0.4); // below the 50% split threshold
    frac.hitByBomb = true; // set by BombProjectile.explode right before takeDamage
    frac.takeDamage(5, state.player);
    expect(state._spawnQueue.length).toBe(0); // no children

    const frac2 = new Enemy(10, 300, 200, 'fraction');
    frac2.hitByBomb = true;
    frac2.takeDamage(99999, state.player); // bomb kill
    expect(state._spawnQueue.length).toBe(0); // no on-death children either
  });

  it('bomb damage never advances the prime combo, but still deals damage', () => {
    const prime = new Enemy(10, 300, 300, 'prime');
    const initialHp = prime.hp;
    prime.hitByBomb = true;
    prime.takeDamage(50, state.player);
    prime.hitByBomb = true;
    prime.takeDamage(50, state.player);
    prime.hitByBomb = true;
    prime.takeDamage(50, state.player);
    expect(prime.comboCount).toBe(0); // no combo advance
    expect(prime.vulnerableTimer).toBe(0); // no breach
    expect(prime.hp).toBe(initialHp - 150); // bombs still hurt
  });

  it('hitByBomb is consumed: the next non-bomb hit behaves normally', () => {
    const frac = new Enemy(10, 100, 200, 'fraction');
    frac.hp = Math.floor(frac.maxHp * 0.4);
    frac.hitByBomb = true;
    frac.takeDamage(5, state.player); // bomb hit → consumed, no split
    expect(frac.hitByBomb).toBe(false);
    frac.takeDamage(5, state.player); // sword hit now
    expect(state._spawnQueue.length).toBeGreaterThan(0); // split triggers
  });
});

describe('Dead enemies leave play immediately', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.comboMilestones = new Set();
  });

  it('is marked dead immediately and removed after the dissolve animation', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    state.enemies = [e];
    e.takeDamage(9999, state.player);
    expect(e.dead).toBe(true);

    state.enemies = state.enemies.filter(en => { const alive = en.update(1 / 60); return alive; });
    expect(state.enemies).toContain(e); // kept while dissolving

    for (let i = 0; i < 40; i++) {
      state.enemies = state.enemies.filter(en => { const alive = en.update(1 / 60); return alive; });
    }
    expect(state.enemies).not.toContain(e);
  });

  it('cannot be re-killed after death (single reward)', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    state.enemies = [e];
    const killsBefore = state.kills;
    e.takeDamage(9999, state.player);
    e.takeDamage(9999, state.player);
    expect(state.kills).toBe(killsBefore + 1);
  });
});

describe('Kill feedback budget (C: kill UI meltdown fix)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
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
    state.flashAlpha = 0;
    window.rng = () => 0.5;
  });

  it('single kill stays within the particle/text budget and never flashes', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    const pBefore = state.particles.length;
    const tBefore = state.floatingTexts.length;
    e.takeDamage(99999999, state.player);

    expect(state.particles.length - pBefore).toBeLessThanOrEqual(25);
    expect(state.floatingTexts.length - tBefore).toBeLessThanOrEqual(5);
    expect(state.hitstop).toBeLessThanOrEqual(0.05);
    expect(state.flashAlpha).toBe(0);
  });

  it('killing 4 enemies in one frame does not stack a particle storm', () => {
    const pBefore = state.particles.length;
    const tBefore = state.floatingTexts.length;
    for (let i = 0; i < 4; i++) {
      const e = new Enemy(10, 100 + i * 10, 200, 'normal');
      e.takeDamage(99999999, state.player);
    }

    expect(state.particles.length - pBefore).toBeLessThanOrEqual(100);
    expect(state.floatingTexts.length - tBefore).toBeLessThanOrEqual(20);
    expect(state.hitstop).toBeLessThanOrEqual(0.05);
  });

  it('anomaly kill has no flash, capped hitstop/shake, bounded burst', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.anomaly = 'irrational';
    state.flashAlpha = 0.2; // e.g. leftover wave-start flash must not be overwritten
    const pBefore = state.particles.length;
    e.takeDamage(99999999, state.player);

    expect(state.particles.length - pBefore).toBeLessThanOrEqual(40);
    expect(state.hitstop).toBeLessThanOrEqual(0.05);
    expect(state.screenShake).toBeLessThanOrEqual(4);
    expect(state.flashAlpha).toBe(0.2);
  });

  it('absorbed value 12345 spawns at most 3 DigitGlyphs total', () => {
    const e = new Enemy(12345, 100, 200, 'normal');
    e.takeDamage(99999999, state.player);

    const glyphs = state.particles.filter(p => p.constructor && p.constructor.name === 'DigitGlyph');
    expect(glyphs.length).toBeLessThanOrEqual(3);
  });

  it('high-value anomaly kill shake is capped at 4', () => {
    const e = new Enemy(100, 100, 200, 'normal');
    e.anomaly = 'irrational';
    e.takeDamage(99999999, state.player);

    expect(state.screenShake).toBeLessThanOrEqual(4);
  });
});

describe('Elite roll uses the seeded rng', () => {
  let mathSpy;
  beforeEach(() => {
    state.kills = 30; // tier 3
    state.wave = 5;
    mathSpy = vi.spyOn(Math, 'random').mockReturnValue(0.1);
  });
  afterEach(() => {
    mathSpy.mockRestore();
    window.rng = undefined;
  });

  it('rolls elite only when rng() < 0.5', () => {
    window.rng = () => 0.1;
    expect(pickEnemyType(5)).toBe('elite');
    window.rng = () => 0.9;
    expect(pickEnemyType(5)).not.toBe('elite');
  });
});

describe('A1 subtraction stamps', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('takeDamage stamps −dmg with a 0.25s life and triggers the squash', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(7, state.player);
    expect(e.subStamp).toEqual({ text: '−7', t: 0.25 });
    expect(e.hitSquash).toBe(0.1);
  });

  it('overwrites the previous stamp with the latest hit', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(3, state.player);
    e.takeDamage(9, state.player);
    expect(e.subStamp.text).toBe('−9');
    expect(e.subStamp.t).toBe(0.25);
  });

  it('stamp and squash clear after their lifetimes', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(5, state.player);
    e.update(0.1);
    expect(e.subStamp.t).toBeCloseTo(0.15, 5);
    e.update(0.2);
    expect(e.subStamp).toBeNull();
    e.takeDamage(2, state.player);
    e.update(0.1);
    expect(e.hitSquash).toBe(0);
  });
});

describe('hook splices: kill and hit', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.comboMilestones = new Set();
    hooks._l = {};
  });

  it('emits hit on takeDamage with the enemy and the applied damage', () => {
    const spy = vi.spyOn(hooks, 'emit');
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(5, state.player);
    expect(spy).toHaveBeenCalledWith('hit', e, 5);
    spy.mockRestore();
  });

  it('emits kill on die, after rewards are granted', () => {
    const spy = vi.spyOn(hooks, 'emit');
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(9999, state.player);
    expect(spy).toHaveBeenCalledWith('kill', e);
    expect(state.kills).toBe(1);
    expect(state.score).toBeGreaterThan(0);
    spy.mockRestore();
  });

  it('kill listeners receive the dead enemy via on()', () => {
    const listener = vi.fn();
    hooks.on('kill', listener);
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(9999, state.player);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(e);
    hooks.off('kill', listener);
  });

  it('no kill emit on a non-lethal hit', () => {
    const spy = vi.spyOn(hooks, 'emit');
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(5, state.player);
    expect(spy).not.toHaveBeenCalledWith('kill', e);
    spy.mockRestore();
  });

  it('kill spawns the P1 NumberCascade at the kill point', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(9999, state.player);
    const cascades = state.particles.filter(p => p.constructor && p.constructor.name === 'NumberCascade');
    expect(cascades.length).toBe(1);
    expect(cascades[0].x).toBe(100);
    expect(cascades[0].y).toBe(200);
    expect(cascades[0].value).toBe(10);
  });
});

describe('Frame-rate independent movement', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = new Player('0');
    state.player.x = 300;
    state.player.y = 300;
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    window.rng = () => 0.5;
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('enemy movement covers the same distance at 60fps and 144fps', () => {
    const a = new Enemy(5, 400, 300, 'normal');
    const b = new Enemy(5, 400, 300, 'normal');
    for (let i = 0; i < 60; i++) a.update(1 / 60);
    for (let i = 0; i < 144; i++) b.update(1 / 144);
    expect(Math.abs(a.x - b.x)).toBeLessThan(2);
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  });

  it('projectile travel distance is frame-rate independent', () => {
    const a = new EnemyProjectile(100, 200, 0, 5);
    const b = new EnemyProjectile(100, 200, 0, 5);
    for (let i = 0; i < 60; i++) a.update(1 / 60);
    for (let i = 0; i < 144; i++) b.update(1 / 144);
    expect(Math.abs(a.x - b.x)).toBeLessThan(2);
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  });
});

describe('W2 divisor debuff (Task B: Divide & Conquer contract)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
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
  });

  it('deals 1.35× damage while divisorTimer is active, none when idle', () => {
    const plain = new Enemy(10, 100, 200, 'normal');
    const marked = new Enemy(10, 300, 200, 'normal');
    marked.divisorTimer = 4;
    const plainHp = plain.hp;
    const markedHp = marked.hp;
    plain.takeDamage(10, state.player);
    marked.takeDamage(10, state.player);
    expect(plain.hp).toBe(plainHp - 10);
    expect(marked.hp).toBe(markedHp - Math.floor(10 * 1.35));
  });

  it('divisorTimer decays in update() and clamps at 0', () => {
    const e = new Enemy(10, 100, 200, 'normal');
    e.divisorTimer = 4;
    for (let i = 0; i < 4 * 60; i++) e.update(1 / 60);
    expect(e.divisorTimer).toBeGreaterThan(0); // 4s of frames → only float residue
    expect(e.divisorTimer).toBeLessThan(0.02);
    e.update(1 / 60); // one more frame crosses zero → clamped
    expect(e.divisorTimer).toBe(0);
    e.update(1 / 60);
    expect(e.divisorTimer).toBe(0); // stays 0, never negative
  });

  it('pays 1.25× absorb and score when killed while active (x10/absorbs unaffected)', () => {
    const marked = new Enemy(4, 100, 200, 'normal');
    marked.divisorTimer = 4;
    const valueBefore = state.player.value;
    const scoreBefore = state.score;
    marked.takeDamage(9999, state.player);
    expect(state.player.value - valueBefore).toBe(Math.floor(4 * 1.25));
    expect(state.score - scoreBefore).toBe(Math.floor(4 * 1.25) * 10);

    const plain = new Enemy(4, 300, 200, 'normal');
    const v2 = state.player.value;
    const s2 = state.score;
    plain.takeDamage(9999, state.player);
    expect(state.player.value - v2).toBe(4);
    expect(state.score - s2).toBe(40);
  });
});

describe('Burn source suppression (W2 ∫ burn DoT)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.wave = 12;
    state.kills = 0;
    state.score = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones = new Set();
    // Deterministic: suppress the wave-12 anomaly roll so the fraction
    // split-count assertions below can never flake on a recursive anomaly
    // (window.rng may have been left unset by an earlier describe).
    window.rng = () => 0.9;
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('burn damage never advances the prime combo but still deals damage', () => {
    const prime = new Enemy(10, 300, 300, 'prime');
    const initialHp = prime.hp;
    prime.takeDamage(5, state.player, 'burn');
    prime.takeDamage(5, state.player, 'burn');
    prime.takeDamage(5, state.player, 'burn');
    expect(prime.comboCount).toBe(0);
    expect(prime.vulnerableTimer).toBe(0);
    expect(prime.hp).toBe(initialHp - 15);
  });

  it('burn damage never triggers a fraction split, on hit or on death', () => {
    const frac = new Enemy(10, 100, 200, 'fraction');
    frac.hp = Math.floor(frac.maxHp * 0.4); // below the 50% split threshold
    frac.takeDamage(5, state.player, 'burn');
    expect(state._spawnQueue.length).toBe(0); // no children

    const frac2 = new Enemy(10, 300, 200, 'fraction');
    frac2.takeDamage(99999, state.player, 'burn'); // burn kill
    expect(state._spawnQueue.length).toBe(0); // no on-death children either

    const frac3 = new Enemy(10, 500, 200, 'fraction');
    frac3.takeDamage(99999, state.player); // a normal kill still splits
    expect(state._spawnQueue.length).toBe(3);
  });
});

describe('Timed powerup drop (W2 expanded table)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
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
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('keeps the total timed drop chance at 5% and drops via the weighted table', () => {
    window.rng = () => 0.04; // passes every sub-5% roll
    const e = new Enemy(10, 100, 200, 'normal');
    e.takeDamage(9999, state.player);
    expect(state.powerups.length).toBe(1);
    expect(state.powerups[0].type).toBe('dmg'); // 0.04×14 = 0.56 → dmg

    window.rng = () => 0.05; // exactly at the 5% gate → no timed powerup
    const e2 = new Enemy(10, 100, 200, 'normal');
    e2.takeDamage(9999, state.player);
    expect(state.powerups.length).toBe(1); // unchanged
  });
});

// ═════════════════════════════════════════════════════════════════════════
// W3 EXPANSION (Task A) — 8 new enemy types
// ═════════════════════════════════════════════════════════════════════════

function w3Setup() {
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
  state.fragmentsPickedUp = LEDGER_FRAGMENTS.map(f => f.id); // no fragment drops
  fakeCtx.reset();
}

describe('W3 constructor stats and registration (Task A)', () => {
  beforeEach(w3Setup);

  const SPECS = {
    factorial: { hpMult: 1.4, hpFlat: 5, unlock: 13, speedMin: 0.35 },
    amicable:  { hpMult: 2.5, hpFlat: 6, unlock: 14, speedMin: 0.6 },
    radix:     { hpMult: 1.6, hpFlat: 5, unlock: 14, speedMin: 0.5 },
    lim:       { hpMult: 1.8, hpFlat: 5, unlock: 15, speedMin: 0.7 },
    phi:       { hpMult: 3,   hpFlat: 8, unlock: 15, speedMin: 0.4 },
    pi:        { hpMult: 1.2, hpFlat: 4, unlock: 16, speedMin: 0.4 },
    canceller: { hpMult: 1.5, hpFlat: 3, unlock: 16, speedMin: 0.5 },
    summation: { hpMult: 2,   hpFlat: 4, unlock: 17, speedMin: 0.45 },
  };

  it('each type computes hp from its own stats (wave-1 formula, no anomaly)', () => {
    const hpMult = getHpMult();
    for (const [type, spec] of Object.entries(SPECS)) {
      const e = new Enemy(10, 100, 100, type);
      const expected = Math.floor(Math.floor((10 * spec.hpMult + spec.hpFlat) * hpMult) * 3);
      expect(e.hp).toBe(expected);
      expect(e.maxHp).toBe(expected);
      expect(e.baseSpeed).toBe(e.speed);
      expect(e.speed).toBeGreaterThanOrEqual(spec.speedMin);
      expect(e.dead).toBe(false);
    }
  });

  it('registers unlock waves for all 8 types', () => {
    for (const [type, spec] of Object.entries(SPECS)) {
      expect(ENEMY_UNLOCK_WAVE[type]).toBe(spec.unlock);
    }
  });

  it('initializes the per-type AI fields', () => {
    const f = new Enemy(10, 100, 100, 'factorial');
    expect(f.factorialTick).toBe(1);
    expect(f.factorialTimer).toBe(2.5);
    expect(f.factTicks).toBe(0);

    const a = new Enemy(10, 100, 100, 'amicable');
    expect(a.pairPartner).toBeNull();
    expect(a.pairId).toBeNull();
    expect(a.pairWindowT).toBe(0);
    expect(a.pairMutual).toBe(false);
    expect(a.griefed).toBe(false);
    expect(a.orbitRadius).toBe(70);

    const l = new Enemy(10, 100, 100, 'lim');
    expect(l.limShots).toBe(0);
    expect(l.limTimer).toBe(2.2);
    expect(l.limShot).toBeNull();

    const ph = new Enemy(10, 100, 100, 'phi');
    expect(ph.regenTimer).toBe(0);

    const p = new Enemy(10, 100, 100, 'pi');
    expect(p.ringTimer).toBe(3.0);
    expect(p.rings).toEqual([]);
    expect(p.ringMaxAlive).toBe(3);

    const c = new Enemy(10, 100, 100, 'canceller');
    expect(c.cancelPulse).toBe(0);
    expect(c.cancelPulseRadius).toBe(130);

    const s = new Enemy(10, 100, 100, 'summation');
    expect(s.sumState).toBe('idle');
    expect(s.sumTimer).toBe(5.0);
    expect(s.sumWindupTime).toBe(1.0);
  });
});

describe('W3 n! Factorial (Task A)', () => {
  beforeEach(w3Setup);

  it('grows value ×1,×2,×3,×4 on successive 2.5s ticks with size growth and full HP refill', () => {
    const e = new Enemy(10, 100, 100, 'factorial');
    e.factorialTimer = 0;
    e.update(0.01);
    expect(e.factTicks).toBe(1);
    expect(e.value).toBe(10); // ×1 warm-up tick
    const maxHp0 = e.maxHp;
    expect(e.hp).toBe(maxHp0);
    const size0 = e.size;

    e.factorialTimer = 0;
    e.update(0.01);
    expect(e.value).toBe(20); // ×2
    expect(e.maxHp).toBeGreaterThan(maxHp0);
    expect(e.hp).toBe(e.maxHp); // refilled to the recomputed max
    expect(e.size).toBeCloseTo(size0 * 1.15, 5);
    expect(e.size).toBeCloseTo(size0 * 1.15, 5);

    e.factorialTimer = 0;
    e.update(0.01);
    expect(e.value).toBe(60); // ×3

    e.factorialTimer = 0;
    e.update(0.01);
    expect(e.value).toBe(240); // ×4
    expect(e.factTicks).toBe(4);
  });

  it('recomputes maxHp via the constructor formula (anomaly multiplier honored)', () => {
    const e = new Enemy(10, 100, 100, 'factorial');
    e.anomaly = 'irrational'; // simulate an anomaly'd factorial
    const def = { hpMult: 1.4, hpFlat: 5 };
    e.factorialTimer = 0;
    e.factorialTick = 3; // next tick: value ×3 → 30
    e.update(0.01);
    expect(e.value).toBe(30);
    const hpMult = getHpMult();
    const expected = Math.floor(Math.floor(Math.floor((30 * def.hpMult + def.hpFlat) * hpMult) * 1.3) * 3);
    expect(e.maxHp).toBe(expected);
    expect(e.hp).toBe(expected);
  });

  it('caps speed at 1.6× base', () => {
    const e = new Enemy(10, 100, 100, 'factorial');
    e.speed = e.baseSpeed * 1.59;
    e.factorialTimer = 0;
    e.update(0.01);
    expect(e.speed).toBeCloseTo(e.baseSpeed * 1.6, 5);
  });

  it('growth is deterministic: two identical factorials evolve identically', () => {
    const a = new Enemy(10, 100, 100, 'factorial');
    const b = new Enemy(10, 500, 400, 'factorial');
    for (let i = 0; i < 6; i++) {
      a.factorialTimer = 0;
      b.factorialTimer = 0;
      a.update(0.01);
      b.update(0.01);
    }
    expect(a.value).toBe(b.value);
    expect(a.size).toBeCloseTo(b.size, 10);
    expect(a.hp).toBe(b.hp);
    expect(a.speed).toBeCloseTo(b.speed, 10);
  });

  it('pays its current (grown) value on death', () => {
    const e = new Enemy(10, 100, 100, 'factorial');
    e.factorialTimer = 0;
    e.update(0.01); // ×1
    e.factorialTimer = 0;
    e.update(0.01); // ×2 → value 20
    const valueBefore = state.player.value;
    e.takeDamage(9999, state.player);
    expect(state.player.value - valueBefore).toBe(20);
  });

  it('the snowball is bounded — a 60s-neglected factorial is still killable (2026-08-11 regression)', () => {
    // User: "the unkillable enemies still exist". The unbounded ×N! growth
    // (value 399,168,000 / hp 82,148,775,135 after 30s, full refill every
    // 2.5s) made any neglected factorial literally unkillable, and its kill
    // payout would add millions of maxHp. Now: value plateaus at
    // FACTORIAL_VALUE_CAP and maxHp at FACTORIAL_HP_CAP × the spawn maxHp —
    // the snowball identity holds, the softlock is gone.
    const e = new Enemy(10, 100, 100, 'factorial');
    const baseMaxHp = e.maxHp;
    for (let s = 0; s < 60 * 60; s++) e.update(1 / 60); // 60s of neglect
    expect(e.value).toBeLessThanOrEqual(2000);          // value plateau
    expect(e.maxHp).toBeLessThanOrEqual(baseMaxHp * 4); // hp plateau
    expect(e.maxHp).toBeGreaterThan(baseMaxHp);         // still snowballs
    // and the plateaued monster is killable in bounded hits (tap = 74 at
    // player value 300): ≤ ceil(4×base/74)+1 = well under 200 taps.
    const p = state.player;
    p.value = 300;
    const tap = KatanaPlayer.PISTOL_DMG + 200 * 0.3; // effectiveValue(300) = 200
    let hits = 0;
    e.hp = e.maxHp;
    while (e.hp > 0 && hits < 200) {
      e.takeDamage(tap, p);
      hits++;
    }
    expect(e.dead).toBe(true);
    expect(hits).toBeLessThanOrEqual(200);
  });
});

describe('W3 Amicable pair 220/284 (Task A)', () => {
  beforeEach(w3Setup);

  function makePair(v = 10) {
    const a = new Enemy(v, 300, 300, 'amicable');
    const b = new Enemy(v, 300, 300, 'amicable');
    a.pairPartner = b;
    b.pairPartner = a;
    a.pairId = 'pair-1';
    b.pairId = 'pair-1';
    state.enemies = [a, b];
    return [a, b];
  }

  it('fresh hit: target takes 50%, partner 25% (75% total), both windows reset', () => {
    const [a, b] = makePair();
    const ha = a.hp, hb = b.hp;
    a.takeDamage(20, state.player);
    expect(a.hp).toBe(ha - 10);
    expect(b.hp).toBe(hb - 5);
    expect(a.pairWindowT).toBe(2);
    expect(b.pairWindowT).toBe(2);
    expect(a.pairMutual).toBe(false);
  });

  it('hit inside the 2s window: both take FULL damage and go mutual', () => {
    const [a, b] = makePair();
    const ha = a.hp, hb = b.hp;
    a.takeDamage(20, state.player); // fresh → 10 / 5
    a.takeDamage(20, state.player); // b was hit within 2s → full both
    expect(a.hp).toBe(ha - 10 - 20);
    expect(b.hp).toBe(hb - 5 - 20);
    expect(a.pairMutual).toBe(true);
    expect(b.pairMutual).toBe(true);
  });

  it('windows lapse after 2s without hits → damage law reverts to 50/25', () => {
    const [a, b] = makePair();
    a.takeDamage(20, state.player);
    a.pairWindowT = 0;
    b.pairWindowT = 0;
    a.pairMutual = false;
    const ha = a.hp, hb = b.hp;
    a.takeDamage(20, state.player);
    expect(a.hp).toBe(ha - 10);
    expect(b.hp).toBe(hb - 5);
    expect(a.pairMutual).toBe(false);
  });

  it('pairWindowT decays in update() and clears pairMutual', () => {
    const [a, b] = makePair();
    a.takeDamage(20, state.player);
    a.pairMutual = true;
    b.pairMutual = true;
    for (let i = 0; i < 60 * 2 + 5; i++) {
      a.update(1 / 60);
      b.update(1 / 60);
    }
    expect(a.pairWindowT).toBe(0);
    expect(b.pairWindowT).toBe(0);
    expect(a.pairMutual).toBe(false);
  });

  it('mirrored orbit: keeps 140px separation and rotates ~1.2 rad/s toward the player', () => {
    const [a, b] = makePair();
    a.x = 300; a.y = 300;
    b.x = 440; b.y = 300;
    state.player.x = 900;
    state.player.y = 350;
    const initialAngle = Math.atan2(b.y - a.y, b.x - a.x); // 0
    const midBefore = Math.hypot(state.player.x - (a.x + b.x) / 2, state.player.y - (a.y + b.y) / 2);
    for (let i = 0; i < 60; i++) {
      a.update(1 / 60);
      b.update(1 / 60);
    }
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    expect(dist).toBeGreaterThan(138);
    expect(dist).toBeLessThan(142);
    const angleNow = Math.atan2(b.y - a.y, b.x - a.x);
    let diff = angleNow - initialAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    expect(Math.abs(diff)).toBeGreaterThan(0.9);
    expect(Math.abs(diff)).toBeLessThan(1.5);
    const midAfter = Math.hypot(state.player.x - (a.x + b.x) / 2, state.player.y - (a.y + b.y) / 2);
    expect(midAfter).toBeLessThan(midBefore); // pair homes toward the player
  });

  it('partner death griefs the survivor: full heal, +50% speed/damage, unlinked, MOURNS', () => {
    const [a, b] = makePair();
    a.hp = a.maxHp * 300; // survivor must survive the mirrored 25% half-hit
    const bDamage = b.damage;
    const bBaseSpeed = b.baseSpeed;
    b.takeDamage(99999, state.player);
    expect(b.dead).toBe(true);
    expect(a.griefed).toBe(true);
    expect(a.pairPartner).toBeNull();
    expect(a.hp).toBe(a.maxHp);
    expect(a.speed).toBeCloseTo(bBaseSpeed * 1.5, 5);
    expect(a.damage).toBe(Math.floor(bDamage * 1.5));
    expect(state.floatingTexts.some(t => t.text === '284 MOURNS')).toBe(true);
  });

  it('griefed survivor pays 0.5× reward; mutual double-kill pays 1.5× each', () => {
    const [a, b] = makePair();
    a.hp = a.maxHp * 300;
    b.takeDamage(99999, state.player); // pair broken
    const valueBefore = state.player.value;
    a.takeDamage(99999, state.player);
    expect(state.player.value - valueBefore).toBe(5); // 10 × 0.5

    const [c, d] = makePair();
    c.takeDamage(20, state.player); // open the window
    expect(c.pairMutual).toBe(false);
    const valueBefore2 = state.player.value;
    c.takeDamage(99999, state.player); // mutual → both take full damage
    expect(c.dead).toBe(true);
    expect(d.dead).toBe(true);
    expect(state.player.value - valueBefore2).toBe(15 + 15); // 10 × 1.5 each
  });

  it('a partnerless amicable (no pairPartner set) takes full damage', () => {
    const e = new Enemy(10, 300, 300, 'amicable');
    const hp0 = e.hp;
    e.takeDamage(20, state.player);
    expect(e.hp).toBe(hp0 - 20);
  });
});

describe('W3 √ Radix (Task A)', () => {
  beforeEach(w3Setup);

  it('shapes every hit to max(1, floor(√dmg))', () => {
    const e = new Enemy(10, 100, 100, 'radix');
    e.hp = e.maxHp * 10; // survive the full sequence
    const hp0 = e.hp;
    e.takeDamage(16, state.player);
    expect(e.hp).toBe(hp0 - 4);
    e.takeDamage(9999, state.player);
    expect(e.hp).toBe(hp0 - 4 - 99);
    e.takeDamage(1, state.player);
    expect(e.hp).toBe(hp0 - 4 - 99 - 1);
    e.takeDamage(0.4, state.player);
    expect(e.hp).toBe(hp0 - 4 - 99 - 1 - 1); // floor(√0.4)=0 → floored at 1
  });

  it('stamps the reduced number with a √ prefix', () => {
    const e = new Enemy(10, 100, 100, 'radix');
    e.takeDamage(100, state.player);
    expect(e.subStamp).toEqual({ text: '√−10', t: 0.25 });
  });

  it('contact damage is 0.25×', () => {
    const e = new Enemy(10, 100, 100, 'radix');
    const n = new Enemy(10, 300, 100, 'normal');
    state.player.x = e.x;
    state.player.y = e.y;
    state.player.invincible = 0;
    e.contactCd = 0;
    const hp0 = state.player.hp;
    e.update(0.016);
    const radixDmg = hp0 - state.player.hp;

    state.player.x = n.x;
    state.player.y = n.y;
    state.player.invincible = 0;
    n.contactCd = 0;
    const hp1 = state.player.hp;
    n.update(0.016);
    const normalDmg = hp1 - state.player.hp;

    expect(normalDmg).toBeGreaterThan(0);
    expect(radixDmg / normalDmg).toBeCloseTo(0.25 / 0.3, 5);
  });

  it('pays 0.8× value', () => {
    const e = new Enemy(10, 100, 100, 'radix');
    const valueBefore = state.player.value;
    e.takeDamage(9999, state.player);
    expect(state.player.value - valueBefore).toBe(8);
  });

  it('real hits floor at maxHp×0.06 — a radix dies in ≤17 hits at ANY scale (2026-08-11 regression)', () => {
    // User: "the unkillable enemy glitch is back". The √ shape is fixed
    // compression while maxHp scales linearly — via the real spawner a radix
    // at wave 14/18/22/26 (hp 507/789/1167/1623) needed 169/263/389/541 taps
    // to kill (and 6008 at value 2000) = minutes of focused fire on ONE
    // enemy. Real hits (≥10) floor at maxHp×0.06 → ≤17 hits at every scale;
    // the anti-burst identity survives (√ still compresses big hits below
    // the floor) and micro-hits keep the raw √ shape (pinned above).
    const tap = 14 + 600 * 0.3; // realistic wave-26 pistol tap
    for (const [hp, expectHits] of [[507, 17], [1623, 17], [18024, 17], [78, 17]]) {
      const e = new Enemy(10, 100, 100, 'radix');
      e.maxHp = hp;
      e.hp = hp;
      let hits = 0;
      while (e.hp > 0 && hits < 30) {
        e.takeDamage(tap, state.player);
        hits++;
      }
      expect(e.dead, `hp ${hp}: ${hits} taps`).toBe(true);
      expect(hits).toBeLessThanOrEqual(17);
    }
    // Shape pins hold at small hp (pinned above); at scale the floor
    // dominates and the efficiency identity is preserved: a 9999 hit and a
    // 194 hit both land maxHp×0.06, so small hits are ~50× more efficient
    // per input damage (194→1081 amplification vs 9999→1081 compression).
    const e = new Enemy(10, 100, 100, 'radix');
    e.maxHp = 18024;
    e.hp = 18024;
    e.takeDamage(9999, state.player);
    expect(18024 - e.hp).toBe(1081); // floor(maxHp×0.06) — big hit compressed
    e.takeDamage(194, state.player);
    expect(e.hp).toBe(18024 - 1081 - 1081); // small hit amplified to the floor
  });
});

describe('W3 lim Converger (Task A)', () => {
  beforeEach(w3Setup);

  it('fires a homing EnemyProjectile with escalating turnRate, one alive max', () => {
    const e = new Enemy(10, 100, 100, 'lim');
    state.player.x = 400;
    state.player.y = 300;
    const expected = [1.5, 1.5 * 1.35, 1.5 * 1.35 * 1.35, 1.5 * 1.35 ** 3, 1.5 * 1.35 ** 4];
    for (let i = 0; i < 5; i++) {
      e.limTimer = 0;
      e.update(0.01);
      expect(state.projectiles.length).toBe(i + 1);
      const shot = state.projectiles[i];
      expect(shot).toBeInstanceOf(EnemyProjectile);
      expect(shot.turnRate).toBeCloseTo(expected[i], 5);
      expect(shot.guaranteed).toBe(false);
      shot.alive = false; // shot resolves → next can fire
    }
    expect(e.limShots).toBe(5);
  });

  it('shot #6 is the guaranteed lock-on (turnRate 25)', () => {
    const e = new Enemy(10, 100, 100, 'lim');
    state.player.x = 400;
    state.player.y = 300;
    for (let i = 0; i < 5; i++) {
      e.limTimer = 0;
      e.update(0.01);
      e.limShot.alive = false;
    }
    e.limTimer = 0;
    e.update(0.01);
    const shot = state.projectiles[5];
    expect(shot.turnRate).toBe(25);
    expect(shot.guaranteed).toBe(true);
    expect(e.limShots).toBe(6);
  });

  it('waits while a shot is alive (max 1) and the ε counter counts down', () => {
    const e = new Enemy(10, 100, 100, 'lim');
    state.player.x = 400;
    state.player.y = 300;
    e.limTimer = 0;
    e.update(0.01);
    expect(state.projectiles.length).toBe(1);
    const timerBefore = e.limTimer;
    e.update(1.0); // shot still alive → no second shot, timer waits
    expect(state.projectiles.length).toBe(1);
    expect(e.limTimer).toBe(timerBefore);
  });

  it('ANY damage resets convergence', () => {
    const e = new Enemy(10, 100, 100, 'lim');
    e.limShots = 4;
    e.takeDamage(1, state.player);
    expect(e.limShots).toBe(0);
    // even a lethal hit resets before death
    const e2 = new Enemy(10, 300, 100, 'lim');
    e2.limShots = 4;
    e2.takeDamage(9999, state.player);
    expect(e2.limShots).toBe(0);
  });
});

describe('W3 φ Phi (Task A)', () => {
  beforeEach(w3Setup);

  it('regens 6%/s unhit and 9%/s below half HP', () => {
    const e = new Enemy(10, 100, 100, 'phi');
    state.player.x = 900;
    state.player.y = 600;
    e.hp = Math.floor(e.maxHp * 0.7);
    const hp0 = e.hp;
    for (let i = 0; i < 60; i++) e.update(1 / 60);
    const gain = e.hp - hp0;
    expect(gain).toBeGreaterThan(e.maxHp * 0.055);
    expect(gain).toBeLessThan(e.maxHp * 0.065);

    const low = new Enemy(10, 200, 100, 'phi');
    low.hp = Math.floor(low.maxHp * 0.4);
    const hp1 = low.hp;
    for (let i = 0; i < 60; i++) low.update(1 / 60);
    const gainLow = low.hp - hp1;
    expect(gainLow).toBeGreaterThan(low.maxHp * 0.085);
    expect(gainLow).toBeLessThan(low.maxHp * 0.095);
  });

  it('any hit pauses regen for 3s, then it resumes; spiral freezes while paused', () => {
    const e = new Enemy(10, 100, 100, 'phi');
    state.player.x = 900;
    state.player.y = 600;
    e.hp = Math.floor(e.maxHp * 0.7);
    const hp0 = e.hp;
    e.takeDamage(1, state.player);
    expect(e.regenTimer).toBe(3);
    e.update(0.1);
    expect(e.regenTimer).toBeCloseTo(2.9, 5);
    const spiral0 = e.phiSpiralAngle;
    for (let i = 0; i < 120; i++) e.update(1 / 60); // 2s inside the pause
    expect(e.hp).toBe(hp0 - 1); // no regen during the pause
    expect(e.phiSpiralAngle).toBe(spiral0); // spiral stopped

    for (let i = 0; i < 120; i++) e.update(1 / 60); // past the pause
    expect(e.hp).toBeGreaterThan(hp0 - 1);
    expect(e.phiSpiralAngle).toBeGreaterThan(spiral0); // spiral rotates again
  });

  it('pays 1.2× value', () => {
    const e = new Enemy(10, 100, 100, 'phi');
    const valueBefore = state.player.value;
    e.takeDamage(9999, state.player);
    expect(state.player.value - valueBefore).toBe(12);
  });
});

describe('W3 π Ring-Emitter (Task A)', () => {
  beforeEach(w3Setup);

  it('emits a ring every 3s and tracks it as {r,t} from 40→500 over 2.3s', () => {
    const e = new Enemy(10, 100, 100, 'pi');
    state.player.x = 900;
    state.player.y = 600;
    e.ringTimer = 0;
    e.update(0.01);
    expect(e.rings.length).toBe(1);
    expect(e.rings[0].r).toBe(40); // emitted this frame: r = start radius
    expect(e.rings[0].t).toBe(0); // t advances from the NEXT update
    expect(e.ringTimer).toBeCloseTo(3.0, 5);

    e.update(0.01);
    expect(e.rings[0].t).toBeCloseTo(0.01, 5);
    expect(e.rings[0].r).toBeGreaterThan(40);
    e.rings[0].t = 2.3;
    e.update(0.01);
    expect(e.rings.length).toBe(0); // expired
  });

  it('caps at 3 rings alive', () => {
    const e = new Enemy(10, 100, 100, 'pi');
    state.player.x = 900;
    state.player.y = 600;
    e.rings = [
      { r: 100, t: 0.5, hitPlayer: true },
      { r: 100, t: 0.6, hitPlayer: true },
      { r: 100, t: 0.7, hitPlayer: true },
    ];
    e.ringTimer = 0;
    e.update(0.1);
    expect(e.rings.length).toBe(3);
    expect(e.ringTimer).toBeLessThan(0.2); // retries shortly
  });

  it('a ring crossing the player deals 0.5× damage exactly once', () => {
    const e = new Enemy(10, 100, 100, 'pi');
    e.speed = 0; // stationary emitter
    state.player.x = 240;
    state.player.y = 100;
    state.player.invincible = 0;
    e.ringTimer = 0;
    const hp0 = state.player.hp;
    for (let i = 0; i < 35; i++) e.update(1 / 60);
    expect(state.player.hp).toBe(hp0 - Math.floor(e.damage * 0.5));
    // standing inside the swept band later: no second hit
    for (let i = 0; i < 60; i++) e.update(1 / 60);
    expect(state.player.hp).toBe(hp0 - Math.floor(e.damage * 0.5));
  });

  it('rings respect phaseIntangible (i-dash pass-through)', () => {
    const e = new Enemy(10, 100, 100, 'pi');
    e.speed = 0;
    state.player.x = 240;
    state.player.y = 100;
    state.player.invincible = 0;
    state.player.charCfg = { ...state.player.charCfg, phasing: true };
    state.player.phaseIntangible = true;
    e.ringTimer = 0;
    const hp0 = state.player.hp;
    for (let i = 0; i < 35; i++) e.update(1 / 60);
    expect(state.player.hp).toBe(hp0);
  });

  it('pays 1.2× value', () => {
    const e = new Enemy(10, 100, 100, 'pi');
    const valueBefore = state.player.value;
    e.takeDamage(9999, state.player);
    expect(state.player.value - valueBefore).toBe(12);
  });
});

describe('W3 ∅ Canceller (Task A)', () => {
  beforeEach(w3Setup);

  it('death pulse cuts 30% HP from enemies inside 130px and adds its value to the payout', () => {
    const c = new Enemy(10, 100, 100, 'canceller');
    const victim = new Enemy(10, 200, 100, 'normal');
    const victimHp = victim.hp;
    state.enemies = [c, victim];
    const valueBefore = state.player.value;
    const playerHpBefore = state.player.hp;
    c.takeDamage(9999, state.player);
    const cut = Math.max(1, Math.floor(victimHp * 0.3));
    expect(victim.hp).toBe(victimHp - cut);
    const cancelValue = Math.floor(cut * (victim.value / victim.maxHp));
    expect(state.player.value - valueBefore).toBe(10 + cancelValue);
    expect(c.cancelPulse).toBe(0.3);
    expect(state.player.hp - playerHpBefore).toBe(0.5); // standard kill-heal, 0 damage
  });

  it('enemies outside the pulse radius are untouched', () => {
    const c = new Enemy(10, 100, 100, 'canceller');
    const far = new Enemy(10, 500, 100, 'normal');
    state.enemies = [c, far];
    const farHp = far.hp;
    c.takeDamage(9999, state.player);
    expect(far.hp).toBe(farHp);
  });

  it('pulse-killed enemies die and pay their own rewards normally', () => {
    const c = new Enemy(10, 100, 100, 'canceller');
    const victim = new Enemy(10, 200, 100, 'normal');
    victim.hp = 1;
    state.enemies = [c, victim];
    const kills0 = state.kills;
    const value0 = state.player.value;
    c.takeDamage(9999, state.player);
    expect(victim.dead).toBe(true);
    expect(state.kills).toBe(kills0 + 2); // canceller + pulse-killed victim
    // canceller pays own 10 + floor(1 × 10/84) = 0 cut-value; victim pays its own 10
    expect(state.player.value - value0).toBe(10 + 10);
  });
});

describe('W3 Σ Summation (Task A)', () => {
  beforeEach(w3Setup);

  it('telegraphs 1s then absorbs the nearest non-Σ enemy: gains value+HP+size, target dies silently', () => {
    const e = new Enemy(10, 100, 100, 'summation');
    const target = new Enemy(5, 200, 100, 'normal');
    state.enemies = [e, target];
    state.player.x = 900;
    state.player.y = 600;
    const targetHp = target.hp;
    const targetSize = target.size;
    const eHp0 = e.hp;
    const eSize0 = e.size;
    const kills0 = state.kills;
    const value0 = state.player.value;

    e.sumTimer = 0;
    e.update(0.01);
    expect(e.sumState).toBe('windup');
    expect(e.sumTarget).toBe(target);
    expect(target.dead).toBe(false); // not absorbed during the telegraph

    e.update(1.0);
    expect(target.dead).toBe(true);
    expect(e.sumState).toBe('idle');
    expect(e.value).toBe(15);
    expect(e.hp).toBe(eHp0 + targetHp);
    expect(e.maxHp).toBe(e.maxHp); // grows together
    expect(e.size).toBeCloseTo(eSize0 + targetSize * 0.5, 5);
    expect(e.speed).toBeCloseTo(e.baseSpeed * 1.05, 5);
    expect(state.kills).toBe(kills0); // silent: no kill credit
    expect(state.player.value).toBe(value0); // no reward to the player
  });

  it('speed growth caps at 1.5× base', () => {
    const e = new Enemy(10, 100, 100, 'summation');
    const target = new Enemy(5, 200, 100, 'normal');
    state.enemies = [e, target];
    e.speed = e.baseSpeed * 1.49;
    e.sumState = 'windup';
    e.sumWindup = 0;
    e.sumTarget = target;
    e.update(0.01);
    expect(e.speed).toBeCloseTo(e.baseSpeed * 1.5, 5);
  });

  it('damage during the telegraph cancels and stuns for 1s', () => {
    const e = new Enemy(10, 100, 100, 'summation');
    const target = new Enemy(5, 200, 100, 'normal');
    state.enemies = [e, target];
    e.sumState = 'windup';
    e.sumWindup = 0.5;
    e.sumTarget = target;
    const hp0 = e.hp;
    e.takeDamage(1, state.player);
    expect(e.hp).toBe(hp0 - 1); // damage still lands
    expect(e.sumState).toBe('stunned');
    expect(e.sumStunTimer).toBe(1);
    expect(e.sumTarget).toBeNull();
    expect(target.dead).toBe(false); // no absorb

    for (let i = 0; i < 58; i++) e.update(1 / 60);
    expect(e.sumState).toBe('stunned'); // still stunned just under 1s
    for (let i = 0; i < 61; i++) e.update(1 / 60);
    expect(e.sumState).toBe('idle');
  });

  it('the target dying during the telegraph also cancels + stuns', () => {
    const e = new Enemy(10, 100, 100, 'summation');
    const target = new Enemy(5, 200, 100, 'normal');
    state.enemies = [e, target];
    e.sumState = 'windup';
    e.sumWindup = 0.5;
    e.sumTarget = target;
    target.dead = true;
    e.update(0.1);
    expect(e.sumState).toBe('stunned');
    expect(e.sumStunTimer).toBe(1);
    expect(e.sumTarget).toBeNull();
  });

  it('no target in range: pulls the player 40px and fires 3 projectiles', () => {
    const e = new Enemy(10, 100, 100, 'summation');
    state.enemies = [e];
    state.player.x = 200;
    state.player.y = 100;
    e.sumTimer = 0;
    e.update(0.01);
    expect(Math.abs(state.player.x - 160)).toBeLessThan(0.01);
    expect(Math.abs(state.player.y - 100)).toBeLessThan(0.05);
    expect(state.projectiles.length).toBe(3);
    expect(e.sumTimer).toBeCloseTo(5.0, 5);
  });

  it('no-target pull skips while phaseIntangible but still fires the fan', () => {
    const e = new Enemy(10, 100, 100, 'summation');
    state.enemies = [e];
    state.player.x = 200;
    state.player.y = 100;
    state.player.charCfg = { ...state.player.charCfg, phasing: true };
    state.player.phaseIntangible = true;
    e.sumTimer = 0;
    e.update(0.01);
    expect(state.player.x).toBe(200); // no pull
    expect(state.projectiles.length).toBe(3);
  });
});

describe('W3 Task E contracts in die() (Task A)', () => {
  beforeEach(w3Setup);
  afterEach(() => {
    window.rng = undefined;
  });

  it('score grants are multiplied by state.scoreMult (DIVISION EVENT ×1.5)', () => {
    state.scoreMult = 1.5;
    const e = new Enemy(4, 100, 100, 'normal');
    const score0 = state.score;
    e.takeDamage(9999, state.player);
    expect(state.score - score0).toBe(Math.floor(4 * 10 * 1.5));

    state.scoreMult = 1;
    const e2 = new Enemy(4, 100, 100, 'normal');
    const score1 = state.score;
    e2.takeDamage(9999, state.player);
    expect(state.score - score1).toBe(40);
  });

  it('PRIME LOCKDOWN suppresses all pickup/powerup drop rolls', () => {
    window.rng = () => 0.01; // every roll would fire normally
    state.eventType = 'primeLockdown';
    const e = new Enemy(10, 100, 100, 'normal');
    e.takeDamage(9999, state.player);
    expect(state.pickups.length).toBe(0);
    expect(state.powerups.length).toBe(0);

    state.eventType = null;
    const e2 = new Enemy(10, 100, 100, 'normal');
    e2.takeDamage(9999, state.player);
    expect(state.pickups.length).toBeGreaterThan(0);
    expect(state.powerups.length).toBe(1);
  });
});

describe('W3 telegraph draw-state balance (Task A)', () => {
  beforeEach(w3Setup);

  function assertBalanced() {
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  }

  it('draws all 8 new types cleanly in their default state', () => {
    for (const type of ['factorial', 'amicable', 'radix', 'lim', 'phi', 'pi', 'canceller', 'summation']) {
      fakeCtx.reset();
      const e = new Enemy(10, 100, 100, type);
      e.spawnTimer = 0;
      e.hitFlash = 0;
      expect(() => e.draw()).not.toThrow();
      assertBalanced();
    }
  });

  it('draws factorial with a rotated k! ring and double wrap after 4 ticks', () => {
    fakeCtx.reset();
    const e = new Enemy(10, 100, 100, 'factorial');
    e.spawnTimer = 0;
    e.factTicks = 4;
    e.factorialTick = 5;
    e.factRingAngle = 1.3;
    e.draw();
    assertBalanced();
  });

  it('draws an amicable pair with tether + mutual-window ring, balanced', () => {
    fakeCtx.reset();
    const a = new Enemy(10, 100, 100, 'amicable');
    const b = new Enemy(10, 240, 100, 'amicable');
    a.pairPartner = b;
    b.pairPartner = a;
    a.pairWindowT = 2;
    b.pairWindowT = 2;
    a.spawnTimer = 0;
    b.spawnTimer = 0;
    a.draw();
    assertBalanced();
    b.draw();
    assertBalanced();
  });

  it('draws lim with the ε counter (converged ε0)', () => {
    fakeCtx.reset();
    const e = new Enemy(10, 100, 100, 'lim');
    e.spawnTimer = 0;
    e.limShots = 5;
    e.draw();
    assertBalanced();
  });

  it('draws phi regenerating and regen-paused (spiral stops)', () => {
    fakeCtx.reset();
    const e = new Enemy(10, 100, 100, 'phi');
    e.spawnTimer = 0;
    e.phiSpiralAngle = 1;
    e.draw();
    assertBalanced();

    fakeCtx.reset();
    e.regenTimer = 3;
    e.draw();
    assertBalanced();
  });

  it('draws pi with live rings and during the emission telegraph', () => {
    fakeCtx.reset();
    const e = new Enemy(10, 100, 100, 'pi');
    e.spawnTimer = 0;
    e.rings = [
      { r: 80, t: 0.2, hitPlayer: true },
      { r: 300, t: 1.3, hitPlayer: false },
    ];
    e.ringTimer = 0.2;
    e.draw();
    assertBalanced();
  });

  it('draws the canceller death pulse ring while dissolving', () => {
    fakeCtx.reset();
    const e = new Enemy(10, 100, 100, 'canceller');
    e.spawnTimer = 0;
    e.dead = true;
    e.dissolveTimer = 0.2;
    e.cancelPulse = 0.15;
    e.draw();
    assertBalanced();
  });

  it('draws the Σ telegraph chain (windup) and the stun state', () => {
    fakeCtx.reset();
    const e = new Enemy(10, 100, 100, 'summation');
    const target = new Enemy(5, 300, 100, 'normal');
    e.spawnTimer = 0;
    e.sumState = 'windup';
    e.sumWindup = 0.5;
    e.sumTarget = target;
    e.draw();
    assertBalanced();

    fakeCtx.reset();
    e.sumState = 'stunned';
    e.sumStunTimer = 0.5;
    e.sumTarget = null;
    e.draw();
    assertBalanced();
  });
});

describe('Task A: W4 theorem effects on the Enemy (recursion / zeroPickups / underflow / division)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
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
    state.eventType = null;
    state.theorems = [];
    state.fragmentsPickedUp = null;
    localStorage.clear();
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('recursion forces the recursive anomaly at wave 1 (below the anomaly gate)', () => {
    state.theorems = ['recursion'];
    const e = new Enemy(10, 100, 100, 'normal');
    expect(e.anomaly).toBe('recursive');
  });

  it('recursion forces the recursive anomaly even when the 10% roll would miss', () => {
    state.theorems = ['recursion'];
    state.wave = 8;
    window.rng = () => 0.9; // the baseline roll at 0.9 always misses
    const e = new Enemy(10, 100, 100, 'normal');
    expect(e.anomaly).toBe('recursive');
  });

  it('recursion consumes no rng at the anomaly roll (deterministic by construction)', () => {
    state.theorems = ['recursion'];
    let calls8 = 0;
    window.rng = () => { calls8++; return 0.9; };
    state.wave = 8;
    new Enemy(10, 100, 100, 'normal');
    let calls1 = 0;
    window.rng = () => { calls1++; return 0.9; };
    state.wave = 1; // below the anomaly gate — baseline consumes no roll rng
    new Enemy(10, 100, 100, 'normal');
    // The forced roll must be free: wave 8 with the theorem consumes exactly
    // as much rng as a wave-1 constructor (no gate call, no anomaly pick).
    expect(calls8).toBe(calls1);
  });

  it('recursion death spawns the recursive copy', () => {
    state.theorems = ['recursion'];
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map((f) => f.id);
    window.rng = () => 0.9;
    const e = new Enemy(10, 100, 100, 'normal');
    expect(e.anomaly).toBe('recursive');
    e.takeDamage(99999, state.player);
    const copies = state._spawnQueue.filter((x) => x instanceof Enemy);
    expect(copies.length).toBe(1);
    expect(copies[0].value).toBe(Math.max(1, Math.floor(10 * 0.3)));
    expect(copies[0].anomaly).toBe('recursive'); // the copy re-enters itself
  });

  it('recursion bottoms out at value 1 — the "number one" chain terminates (2026-08-11 regression)', () => {
    // User: "the number-one enemy does not die — it splits into another
    // number one". The copy formula max(1, floor(value×0.3)) has a FIXED
    // POINT at value 1: with the theorem every enemy carries the anomaly, so
    // a value-1 kill spawned another value-1 forever (measured chain:
    // 64 → 19 → 5 → 1 → 1 → 1 → … — 22 value-1 members in 25 generations,
    // unbounded; a real wave batch never cleared). The copy is now gated on
    // value > 1: the chain descends to the terminal 1 and the kill lands.
    state.theorems = ['recursion'];
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map((f) => f.id);
    window.rng = () => 0.9;
    const values = [];
    let frontier = [new Enemy(64, 100, 100, 'normal')];
    let depth = 0;
    while (frontier.length > 0 && depth < 30) {
      const next = [];
      for (const en of frontier) {
        values.push(en.value);
        const before = state._spawnQueue.length;
        en.takeDamage(99999, state.player);
        next.push(...state._spawnQueue.splice(before));
      }
      frontier = next;
      depth++;
    }
    expect(values).toEqual([64, 19, 5, 1]); // descends and STOPS at 1
    // and the terminal value-1 dies without re-entering:
    const one = new Enemy(1, 200, 200, 'normal');
    one.takeDamage(99999, state.player);
    expect(one.dead).toBe(true);
    expect(state._spawnQueue.filter((x) => x instanceof Enemy)).toHaveLength(0);
  });

  it('no theorem at wave 1 → no anomaly (baseline preserved)', () => {
    state.theorems = [];
    const e = new Enemy(10, 100, 100, 'normal');
    expect(e.anomaly).toBeNull();
  });

  it('zeroPickups suppresses every pickup and powerup drop (rng would roll all)', () => {
    state.theorems = ['zeroPickups'];
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map((f) => f.id);
    window.rng = () => 0.01; // baseline: 0.15 / 0.1 / 0.05 rolls all fire
    const e = new Enemy(10, 100, 100, 'normal');
    e.takeDamage(99999, state.player);
    expect(state.pickups.length).toBe(0);
    expect(state.powerups.length).toBe(0);
  });

  it('without zeroPickups the same seed drops hp/value + medkit + a powerup', () => {
    state.theorems = [];
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map((f) => f.id);
    window.rng = () => 0.01;
    const e = new Enemy(10, 100, 100, 'normal');
    e.takeDamage(99999, state.player);
    expect(state.pickups.length).toBe(2); // hp/value roll + medkit roll
    expect(state.powerups.length).toBe(1);
  });

  it('underflow drops exactly one value pickup worth the kill (absorbed)', () => {
    state.theorems = ['underflow'];
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map((f) => f.id);
    window.rng = () => 0.01; // baseline rolls would fire — underflow overrides
    const e = new Enemy(10, 100, 100, 'normal');
    e.takeDamage(99999, state.player);
    expect(state.pickups.length).toBe(1);
    const pk = state.pickups[0];
    expect(pk.type).toBe('value');
    expect(pk.value).toBe(10); // absorbed = value (no combo milestone)
    expect(state.powerups.length).toBe(0);
  });

  it('underflow value pickup pays out the combo-multiplied absorb', () => {
    state.theorems = ['underflow'];
    state.comboMilestones = new Set([10]); // absorb ×2
    state.fragmentsPickedUp = LEDGER_FRAGMENTS.map((f) => f.id);
    window.rng = () => 0.9;
    const e = new Enemy(10, 100, 100, 'normal');
    e.takeDamage(99999, state.player);
    expect(state.pickups.length).toBe(1);
    expect(state.pickups[0].value).toBe(20);
  });

  it('division bumps splitter splitCount by +1 (constructor) and the death split', () => {
    state.theorems = ['division'];
    const e = new Enemy(10, 100, 100, 'splitter');
    expect(e.splitCount).toBe(4); // def 3 + 1
    e.takeDamage(99999, state.player);
    expect(state._spawnQueue.filter((x) => x instanceof Enemy).length).toBe(3); // 2 + 1
  });

  it('splitter baseline: splitCount 3, death split spawns 2', () => {
    state.theorems = [];
    const e = new Enemy(10, 100, 100, 'splitter');
    expect(e.splitCount).toBe(3);
    e.takeDamage(99999, state.player);
    expect(state._spawnQueue.filter((x) => x instanceof Enemy).length).toBe(2);
  });

  it('division bumps the fraction threshold split to splitCount+1 children', () => {
    state.theorems = ['division'];
    const e = new Enemy(20, 100, 100, 'fraction');
    expect(e.splitCount).toBe(4);
    e.takeDamage(Math.floor(e.maxHp * 0.6), state.player); // hp below the 50% threshold
    expect(state._spawnQueue.filter((x) => x instanceof Enemy).length).toBe(4);
  });

  it('fraction baseline threshold split spawns 3', () => {
    state.theorems = [];
    const e = new Enemy(20, 100, 100, 'fraction');
    expect(e.splitCount).toBe(3);
    e.takeDamage(Math.floor(e.maxHp * 0.6), state.player);
    expect(state._spawnQueue.filter((x) => x instanceof Enemy).length).toBe(3);
  });

  it('division bumps the fraction death split to splitCount children', () => {
    state.theorems = ['division'];
    const e = new Enemy(20, 100, 100, 'fraction');
    e.takeDamage(99999, state.player); // killed outright — death split path
    expect(state._spawnQueue.filter((x) => x instanceof Enemy).length).toBe(4);
  });

  it('division does not touch non-split types', () => {
    state.theorems = ['division'];
    const e = new Enemy(10, 100, 100, 'normal');
    expect(e.splitCount).toBeUndefined();
    e.takeDamage(99999, state.player);
    expect(state._spawnQueue.filter((x) => x instanceof Enemy).length).toBe(0);
  });
});

describe('W5 Task B: ANOMALY SURGE + CONTAGION bands (enemy.js)', () => {
  beforeEach(() => {
    state.wave = 1;
    state.kills = 0;
    state.theorems = [];
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state._spawnQueue = [];
    state.pickups = [];
    state.enemies = [];
    // Deterministic: 0.5 misses every anomaly gate (0.10 / 0.30), so the
    // split-count assertions can never flake on a recursive-anomaly parent
    // spawning an extra _spawnQueue child (the anomaly tests below pin their
    // own rng after this).
    window.rng = () => 0.5;
  });
  afterEach(() => {
    window.rng = undefined;
  });

  it('ANOMALY SURGE: a 0.20 roll (10%-miss, 30%-hit) anomalies at wave 31, not at wave 5', () => {
    window.rng = () => 0.2;
    state.wave = 5;
    const low = new Enemy(10, 100, 100, 'normal');
    expect(low.anomaly).toBeNull();
    state.wave = 31;
    const high = new Enemy(10, 100, 100, 'normal');
    expect(high.anomaly).not.toBeNull();
  });

  it('ANOMALY SURGE: the exact 10% gate holds below wave 31 (0.15 misses at 30)', () => {
    window.rng = () => 0.15;
    state.wave = 30;
    const low = new Enemy(10, 100, 100, 'normal');
    expect(low.anomaly).toBeNull();
    state.wave = 31;
    const high = new Enemy(10, 100, 100, 'normal');
    expect(high.anomaly).not.toBeNull();
  });

  it('CONTAGION: wave ≥ 41 adds +1 split generation (splitter death split spawns 3)', () => {
    state.wave = 41;
    const e = new Enemy(10, 100, 100, 'splitter');
    expect(e.splitCount).toBe(4); // def 3 + contagion 1
    e.takeDamage(99999, state.player);
    expect(state._spawnQueue.filter((x) => x instanceof Enemy).length).toBe(3); // 2 + 1
  });

  it('CONTAGION: below the band splitCount stays at baseline (def 3)', () => {
    state.wave = 40;
    const e = new Enemy(10, 100, 100, 'splitter');
    expect(e.splitCount).toBe(3);
  });

  it('CONTAGION: fraction threshold split spawns splitCount children at wave 41', () => {
    state.wave = 41;
    const e = new Enemy(20, 100, 100, 'fraction');
    expect(e.splitCount).toBe(4);
    e.takeDamage(Math.floor(e.maxHp * 0.6), state.player);
    expect(state._spawnQueue.filter((x) => x instanceof Enemy).length).toBe(4);
  });

  it('CONTAGION: stacks with the DIVISION theorem (+2 total)', () => {
    state.wave = 41;
    state.theorems = ['division'];
    const e = new Enemy(10, 100, 100, 'splitter');
    expect(e.splitCount).toBe(5); // def 3 + division 1 + contagion 1
  });
});
