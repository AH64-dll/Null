import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Player } from '../player.js';
import { KatanaPlayer } from '../katana-player.js';
import { Enemy } from '../enemy.js';
import { CHARACTERS, isCharacterUnlocked } from '../../data/characters.js';
import { state } from '../state.js';
import { hooks } from '../hooks.js';
import { BombProjectile, BlackHoleZone } from '../effects.js';

describe('CHARACTERS', () => {
  it('exports 13 characters', () => {
    expect(Object.keys(CHARACTERS)).toHaveLength(13);
    expect(CHARACTERS['0']).toBeDefined();
    expect(CHARACTERS['1']).toBeDefined();
    expect(CHARACTERS['-1']).toBeDefined();
    expect(CHARACTERS['h']).toBeDefined();
    expect(CHARACTERS['i']).toBeDefined();
    expect(CHARACTERS['inf']).toBeDefined();
    expect(CHARACTERS['fact']).toBeDefined();
    expect(CHARACTERS['root']).toBeDefined();
    expect(CHARACTERS['pi']).toBeDefined();
    expect(CHARACTERS['intg']).toBeDefined();
    expect(CHARACTERS['euler']).toBeDefined();
    expect(CHARACTERS['phi']).toBeDefined();
    expect(CHARACTERS['nan']).toBeDefined();
  });

  it('each character has required fields', () => {
    Object.values(CHARACTERS).forEach(ch => {
      expect(ch.symbol).toBeTypeOf('string');
      expect(ch.name).toBeTypeOf('string');
      expect(ch.desc).toBeTypeOf('string');
      expect(ch.absorbMult).toBeTypeOf('number');
      expect(ch.startValue).toBeTypeOf('number');
      expect(ch.unlock).toBeTypeOf('string');
    });
  });

  it('Zero is always unlocked', () => {
    expect(CHARACTERS['0'].unlock).toBe('always');
  });

  it('Neg-One has doubleDmg and valueHp flags', () => {
    const neg = CHARACTERS['-1'];
    expect(neg.doubleDmg).toBe(true);
    expect(neg.valueHp).toBe(true);
  });

  it('Half has clone flag', () => {
    expect(CHARACTERS['h'].clone).toBe(true);
  });

  it('Imaginary has phasing flag', () => {
    expect(CHARACTERS['i'].phasing).toBe(true);
  });

  it('One has absorbMult 0.5', () => {
    expect(CHARACTERS['1'].absorbMult).toBe(0.5);
  });
});

describe('isCharacterUnlocked', () => {
  beforeEach(() => {
    localStorage.clear();
    state.bestWave = 0;
  });

  it('Zero is always unlocked', () => {
    expect(isCharacterUnlocked('0')).toBe(true);
  });

  it('returns false for unknown id', () => {
    expect(isCharacterUnlocked('nope')).toBe(false);
  });

  it('wave5 unlock requires bestWave >= 5', () => {
    state.bestWave = 4;
    expect(isCharacterUnlocked('1')).toBe(false);
    state.bestWave = 5;
    expect(isCharacterUnlocked('1')).toBe(true);
  });

  it('wave10 unlock requires bestWave >= 10', () => {
    state.bestWave = 9;
    expect(isCharacterUnlocked('-1')).toBe(false);
    state.bestWave = 10;
    expect(isCharacterUnlocked('-1')).toBe(true);
  });

  it('wave20 unlock requires bestWave >= 20', () => {
    state.bestWave = 19;
    expect(isCharacterUnlocked('h')).toBe(false);
    state.bestWave = 20;
    expect(isCharacterUnlocked('h')).toBe(true);
  });

  it('allFragments unlock requires all 20 fragments', () => {
    expect(isCharacterUnlocked('i')).toBe(false);
    localStorage.setItem('nz_fragments', JSON.stringify(
      Array.from({ length: 20 }, (_, i) => `f${String(i + 1).padStart(2, '0')}`)
    ));
    expect(isCharacterUnlocked('i')).toBe(true);
  });
});

describe('Player max HP', () => {
  it('spawns with 85 maxHp and 85 hp', () => {
    const p = new Player('0');
    expect(p.maxHp).toBe(85);
    expect(p.hp).toBe(85);
  });

  it('Infinity overrides maxHp to 80 via characters.js', () => {
    const p = new Player('inf');
    expect(p.maxHp).toBe(80);
    expect(p.hp).toBe(80);
  });
});

describe('C3 ∞ Infinity damage mult', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.combo = 0;
  });

  it('_damageMult is 1 at combo 0 and 1.25 at combo 25', () => {
    const p = new Player('inf');
    state.player = p;
    state.combo = 25;
    expect(p._damageMult()).toBeCloseTo(1.25, 5);
    state.combo = 0;
    expect(p._damageMult()).toBe(1);
  });

  it('_damageMult caps at 1.5 from combo 50 up', () => {
    const p = new Player('inf');
    state.player = p;
    state.combo = 50;
    expect(p._damageMult()).toBeCloseTo(1.5, 5);
    state.combo = 200;
    expect(p._damageMult()).toBeCloseTo(1.5, 5);
  });

  it('a plain character never applies the eternal-combo mult', () => {
    const p = new Player('0');
    state.player = p;
    state.combo = 50;
    expect(p._damageMult()).toBe(1);
  });

  it('pistol damage at the real damage site scales with the combo', () => {
    const p = new Player('inf');
    state.player = p;
    p.x = 500;
    p.y = 350;
    state.combo = 50;
    const e = new Enemy(100, 300, 350, 'normal');
    state.enemies = [e];
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI);
    const buffed = e.maxHp - e.hp;

    const e2 = new Enemy(100, 300, 350, 'normal');
    state.enemies = [e2];
    state.combo = 0;
    p.pistolCooldown = 0;
    p.shootPistol(Math.PI);
    const base = e2.maxHp - e2.hp;
    expect(buffed).toBeCloseTo(base * 1.5, 0);
  });
});

describe('C5 F! Factorial', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.kills = 0;
  });

  function makePlayer() {
    const p = new Player('fact');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.lastKillsSeen = 0;
    return p;
  }

  it('starts at mult 1 and stacks 1→2→6→24 on kills', () => {
    const p = makePlayer();
    expect(p.factStack).toBe(0);
    expect(p._damageMult()).toBe(1);
    state.kills = 1;
    p.update(1 / 60);
    expect(p.factStack).toBe(1);
    expect(p._damageMult()).toBe(1);
    state.kills = 2;
    p.update(1 / 60);
    expect(p.factStack).toBe(2);
    expect(p._damageMult()).toBe(2);
    state.kills = 3;
    p.update(1 / 60);
    expect(p.factStack).toBe(3);
    expect(p._damageMult()).toBe(6);
    state.kills = 4;
    p.update(1 / 60);
    expect(p.factStack).toBe(4);
    expect(p._damageMult()).toBe(24);
    state.kills = 5;
    p.update(1 / 60);
    expect(p.factStack).toBe(4); // capped
    expect(p._damageMult()).toBe(24);
  });

  it('shows the kill-count FloatingText 4! = 24×', () => {
    const p = makePlayer();
    for (let i = 1; i <= 4; i++) {
      state.kills = i;
      p.update(1 / 60);
    }
    expect(state.floatingTexts.map(f => f.text)).toContain('4! = 24×');
  });

  it('a real kill via enemy.takeDamage increments the stack', () => {
    const p = makePlayer();
    const e = new Enemy(10, 560, 350, 'normal');
    state.enemies = [e];
    e.takeDamage(9999, p);
    expect(state.kills).toBe(1);
    p.update(1 / 60);
    expect(p.factStack).toBe(1);
  });

  it('resets the stack on takeDamage', () => {
    const p = makePlayer();
    p.factStack = 4;
    p.factIdleTimer = 2;
    p.hp = 70;
    p.invincible = 0;
    p.dashTimer = 0;
    p.takeDamage(5);
    expect(p.factStack).toBe(0);
  });

  it('resets the stack on a sword miss', () => {
    const p = makePlayer();
    p.factStack = 4;
    p.factIdleTimer = 2;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    p.swingSword(0);
    p.update(0.1);
    p.update(0.1); // mid-sweep (0.17s); no enemies → miss resets the stack
    expect(p.comboStep).toBe(1);
    expect(p.factStack).toBe(0);
  });

  it('does not reset the stack when a sword swing lands', () => {
    const p = makePlayer();
    p.factStack = 4;
    p.factIdleTimer = 2;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    const e = new Enemy(500, 600, 350, 'normal');
    state.enemies = [e];
    p.swingSword(0);
    p.update(0.1);
    p.update(0.1); // mid-sweep (0.17s) → step-1 hit lands
    expect(e.maxHp - e.hp).toBeCloseTo(14 * 24, 0);
    expect(p.factStack).toBe(4);
  });

  it('resets the stack after 2s without a kill', () => {
    const p = makePlayer();
    p.factStack = 3;
    p.factIdleTimer = 2;
    p.lastKillsSeen = 7;
    state.kills = 7;
    for (let i = 0; i < 121; i++) p.update(1 / 60);
    expect(p.factStack).toBe(0);
  });

  it('a non-factorial character has no factStack behavior', () => {
    const p = new Player('0');
    state.player = p;
    state.kills = 5;
    p.update(1 / 60);
    expect(p.factStack).toBe(0);
    expect(p._damageMult()).toBe(1);
  });
});

describe('W1 "!" Factorial Burst', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.combo = 0;
    state.kills = 0;
    state.aimAngle = 0;
  });

  function makePlayer(value) {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.value = value;
    return p;
  }

  it('winds up 0.35s then fires a 300px AoE, deducting the value cost', () => {
    const p = makePlayer(100);
    const e = new Enemy(100, 650, 350, 'normal'); // 150px away
    state.enemies = [e];
    expect(p.factorialBurst()).toBe(true);
    expect(p.burstWindup).toBe(0.35);
    p.update(0.1);
    expect(p.burstWindup).toBeCloseTo(0.25, 5);
    expect(e.maxHp - e.hp).toBe(0); // nothing before the windup resolves
    p.update(0.26);
    expect(p.burstWindup).toBe(0);
    // spent = min(floor(100*0.1), 50) = 10 → dmg = 20 + 3*10 = 50
    expect(e.maxHp - e.hp).toBe(50);
    expect(p.value).toBe(90);
    expect(p.burstCooldown).toBe(8);
  });

  it('caps the spend at 50 value', () => {
    const p = makePlayer(600);
    p.factorialBurst();
    p.update(0.36);
    expect(p.value).toBe(550);
  });

  it('fires at 50% damage when hurt during the windup (no cancel)', () => {
    const p = makePlayer(100);
    p.hp = 80;
    p.invincible = 0;
    p.dashTimer = 0;
    const e = new Enemy(100, 650, 350, 'normal');
    state.enemies = [e];
    p.factorialBurst();
    p.update(0.1);
    p.takeDamage(10);
    p.update(0.26);
    expect(e.maxHp - e.hp).toBe(25); // 50 * 0.5
  });

  it('does not start a windup while on cooldown', () => {
    const p = makePlayer(100);
    p.burstCooldown = 8;
    expect(p.factorialBurst()).toBe(false);
    expect(p.burstWindup).toBe(0);
  });

  it('spawns the Task C BurstRing visual on fire', () => {
    const p = makePlayer(100);
    p.factorialBurst();
    p.update(0.36);
    expect(state.particles.some(pr => pr.constructor && pr.constructor.name === 'BurstRing')).toBe(true);
  });

  it('aim is locked to state.aimAngle during the windup', () => {
    const p = makePlayer(100);
    state.aimAngle = 1.23;
    p.factorialBurst();
    expect(p.burstAim).toBeCloseTo(1.23, 5);
    p.angle = 0;
    p.update(0.01);
    expect(p.angle).toBeCloseTo(1.23, 5);
  });
});

describe('W2 ÷ Divide & Conquer', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.projectiles = [];
  });

  it('divideShot pushes a DivideGlyph into state.projectiles', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    expect(p.divideShot(0)).toBe(true);
    expect(state.projectiles).toHaveLength(1);
    expect(state.projectiles[0].constructor.name).toBe('DivideGlyph');
    expect(state.projectiles[0].x).toBe(500);
    expect(state.projectiles[0].y).toBe(350);
    expect(state.projectiles[0].angle).toBe(0);
  });

  it('respects the 6s cooldown', () => {
    const p = new Player('0');
    state.player = p;
    p.divideShot(0);
    expect(p.divideShot(0.5)).toBe(false);
    expect(state.projectiles).toHaveLength(1);
    p.divideCooldown = 0;
    expect(p.divideShot(0.5)).toBe(true);
    expect(state.projectiles).toHaveLength(2);
  });
});

describe('E4 combo-scaled counter window', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.combo = 0;
    state.perfectDodgeTimeDilation = 0;
  });

  function dashNear(p, x, y) {
    const e = new Enemy(10, x, y, 'kMelee');
    state.enemies = [e];
    p.dashCooldown = 0;
    p.dashTimer = 0;
    p.dash();
    return e;
  }

  it('window is the base 1.2s at combo 0', () => {
    const p = new Player('0');
    state.player = p;
    state.combo = 0;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(KatanaPlayer.PERFECT_DODGE_WINDOW, 5);
  });

  it('window scales linearly with the combo', () => {
    const p = new Player('0');
    state.player = p;
    state.combo = 10;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(KatanaPlayer.PERFECT_DODGE_WINDOW + 10 * 0.04, 5);
  });

  it('window caps at 2.2s (combo 25+)', () => {
    const p = new Player('0');
    state.player = p;
    state.combo = 25;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(2.2, 5);
    state.combo = 200;
    dashNear(p, p.x + 40, p.y);
    expect(p.perfectDodgeWindow).toBeCloseTo(2.2, 5);
  });
});

describe('Player dash perfect-dodge slow-mo', () => {
  let player;
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.combo = 0;
    state.perfectDodgeTimeDilation = 0;
    player = new Player('0');
    state.player = player;
  });

  it('dash near enemy triggers Perfect Dodge slow-mo', () => {
    const enemy = { x: player.x + 40, y: player.y, size: 25, dead: false };
    state.enemies.push(enemy);

    player.dash();
    expect(player.dashing).toBe(true);
    expect(player.perfectDodgeWindow).toBeGreaterThan(0);
    expect(state.perfectDodgeTimeDilation).toBeGreaterThan(0);
  });
});

describe('BombProjectile', () => {
  it('creates a bomb with fuse and damage', () => {
    const b = new BombProjectile(100, 200, 5);
    expect(b.x).toBe(100);
    expect(b.y).toBe(200);
    expect(b.fuse).toBe(2.0);
    expect(b.alive).toBe(true);
    expect(b.damage).toBeGreaterThan(0);
  });

  it('explodes when fuse expires', () => {
    const b = new BombProjectile(100, 200, 5);
    b.update(3);
    expect(b.alive).toBe(false);
  });

  it('sets hitstop and screenShake on explode', () => {
    const b = new BombProjectile(100, 200, 5);
    b.explode();
    expect(b.alive).toBe(false);
    expect(state.hitstop).toBeGreaterThan(0);
  });

  it('tags enemies with hitByBomb before damaging them (fraction/prime guard)', () => {
    const p = new Player('0');
    state.player = p;
    const e = new Enemy(10, 100, 200, 'normal');
    state.enemies = [e];
    const b = new BombProjectile(100, 200, 5);
    b.explode();
    expect(e.maxHp - e.hp).toBeGreaterThan(0);
    expect(e.hitByBomb).toBe(false);
  });
});

describe('natural HP regen', () => {
  beforeEach(() => {
    state.enemies = [];
    state.hitstop = 0;
    state.perfectDodgeTimeDilation = 0;
    state.permanentShrink = false;
  });

  it('heals 1.2 HP/s at 60fps', () => {
    const p = new Player('0');
    p.hp = 50;
    for (let i = 0; i < 60; i++) p.update(1 / 60);
    expect(p.hp).toBeCloseTo(50 + (KatanaPlayer.REGEN + p.maxHp * KatanaPlayer.REGEN_SLOPE) * 60, 6);
  });

  it('60fps and 120fps heal the same over equal time', () => {
    const p = new Player('0');
    p.hp = 50;
    for (let i = 0; i < 60; i++) p.update(1 / 60);
    const at60 = p.hp - 50;
    p.hp = 50;
    for (let i = 0; i < 120; i++) p.update(1 / 120);
    expect(p.hp - 50).toBeCloseTo(at60, 6);
  });

  it('does not tick during hitstop', () => {
    const p = new Player('0');
    p.hp = 50;
    state.hitstop = 0.2;
    p.update(1 / 60);
    expect(p.hp).toBe(50);
    state.hitstop = 0;
    p.update(1 / 60);
    expect(p.hp).toBeCloseTo(50 + KatanaPlayer.REGEN + p.maxHp * KatanaPlayer.REGEN_SLOPE, 6);
  });

  it('does not tick during counter slow-mo', () => {
    const p = new Player('0');
    p.hp = 50;
    state.perfectDodgeTimeDilation = 1.0;
    p.update(1 / 60);
    expect(p.hp).toBe(50);
  });

  it('does not tick while permanentShrink is active (UNDEFINED BLEED)', () => {
    const p = new Player('0');
    p.hp = 50;
    state.permanentShrink = true;
    for (let i = 0; i < 60; i++) p.update(1 / 60);
    expect(p.hp).toBe(50);
    state.permanentShrink = false;
    p.update(1 / 60);
    expect(p.hp).toBeCloseTo(50 + KatanaPlayer.REGEN + p.maxHp * KatanaPlayer.REGEN_SLOPE, 6);
  });
});

describe('reflection budget (E2)', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('a fresh player starts with a full budget of 3', () => {
    const p = new Player('0');
    expect(p.reflectionBudget).toBe(3);
  });

  it('resets to 3 at the start of every dash', () => {
    const p = new Player('0');
    state.player = p;
    p.reflectionBudget = 1;
    p.dash();
    expect(p.reflectionBudget).toBe(3);
  });

  it('does not reset when the dash is refused (on cooldown)', () => {
    const p = new Player('0');
    state.player = p;
    p.reflectionBudget = 1;
    p.dashCooldown = 0.5;
    p.dash();
    expect(p.reflectionBudget).toBe(1);
  });
});

describe('counter window timing', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.combo = 0;
    state.perfectDodgeTimeDilation = 0;
  });

  it('keeps the counter target after the dash ends, until the window expires', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    const e = new Enemy(10, 540, 350, 'kMelee');
    state.enemies = [e];
    p.dash();
    expect(p.nearEnemyDuringDash).toBe(e);
    p.dashTimer = 0;
    p.update(0.01);
    expect(p.dashTimer).toBe(0);
    expect(p.nearEnemyDuringDash).toBe(e); // window outlives the dash
    p.perfectDodgeWindow = 0;
    p.update(0.01);
    expect(p.nearEnemyDuringDash).toBeNull(); // cleared at window end
  });
});

describe('counter teleport cap', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.combo = 0;
    state.perfectDodgeTimeDilation = 0;
    state.gameOver = false;
  });

  it('does not teleport when the target is beyond 260px — the strike still lands', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    const far = new Enemy(100, 820, 350, 'kMelee'); // 320px away
    state.enemies = [far];
    p.executeCounter(0);
    expect(p.x).toBe(500);
    expect(p.y).toBe(350);
    expect(far.maxHp - far.hp).toBeGreaterThan(0);
  });

  it('teleports when the target is within range', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    const near = new Enemy(100, 530, 350, 'kMelee'); // 30px away
    state.enemies = [near];
    p.executeCounter(0);
    expect(p.x).toBeCloseTo(530 - 35, 5);
    expect(p.y).toBe(350);
  });

  it('counter scales at 0.75 per effectiveValue', () => {
    expect(KatanaPlayer.COUNTER_SCALE).toBe(0.75);
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.value = 100;
    const e = new Enemy(100, 530, 350, 'kMelee');
    state.enemies = [e];
    p.executeCounter(0);
    expect(e.maxHp - e.hp).toBeCloseTo(KatanaPlayer.COUNTER_BASE + 100 * KatanaPlayer.COUNTER_SCALE, 0);
  });
});

describe('i-phasing through hazards', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.hitstop = 0;
    state.gameOver = false;
  });

  it('BombProjectile contact does not damage a phasing player', () => {
    const p = new Player('i');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.invincible = 0;
    p.phaseIntangible = true;
    p.hp = 50;
    const b = new BombProjectile(500, 350, 5);
    b.update(0.1);
    expect(p.hp).toBe(50);
  });

  it('a grounded player takes bomb damage on contact', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.invincible = 0;
    const b = new BombProjectile(500, 350, 5);
    b.update(0.1);
    expect(p.hp).toBeLessThan(85);
    expect(b.alive).toBe(false);
  });

  it('BlackHoleZone neither pulls nor damages a phasing player', () => {
    const p = new Player('i');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.invincible = 0;
    p.phaseIntangible = true;
    p.hp = 50;
    const bh = new BlackHoleZone(505, 350, 5);
    bh.update(0.1);
    expect(p.x).toBe(500);
    expect(p.hp).toBe(50);
  });

  it('BlackHoleZone pulls and damages a grounded player', () => {
    const p = new Player('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    p.invincible = 0;
    const bh = new BlackHoleZone(505, 350, 5);
    bh.update(0.1);
    expect(p.x).toBeGreaterThan(500);
    expect(p.hp).toBeLessThan(85);
  });
});

describe('W6 finisherKill hook (Task C)', () => {
  // Drives a full real swing: swingSword(step) → update() resolves the
  // delayed hit at the end of the windup (same path as the live game).
  let p;
  let spy;

  beforeEach(() => {
    p = new KatanaPlayer('0');
    state.player = p;
    p.x = 500;
    p.y = 350;
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.hitstop = 0;
    state.screenShake = 0;
    state.kills = 0;
    state.combo = 0;
    spy = vi.spyOn(hooks, 'emit');
  });

  afterEach(() => {
    spy.mockRestore();
  });

  function swing(step, angle = 0) {
    p.comboStep = step;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    p.swingSword(angle);
    p.update(0.1);
    p.update(0.1); // advance past the mid-sweep hit (WINDUP + SWING_ACTIVE/2)
  }

  // Value-1 enemy trimmed to hp 5: the constructor folds in getHpMult() ×3
  // (enemy.js:145,162), which would put a value-1 normal at 21 hp — above
  // every step's damage. Trimming makes the kill/DPR arithmetic exact.
  function weakEnemy(x, y, type = 'normal') {
    const e = new Enemy(1, x, y, type);
    e.hp = 5;
    e.maxHp = 5;
    return e;
  }

  const finisherCalls = () => spy.mock.calls.filter(c => c[0] === 'finisherKill');

  it('emits exactly once on a step-3 kill, after enemy.dead, with {enemy, dmg}', () => {
    const e = weakEnemy(600, 350); // hp 5 < step-3 dmg 20
    state.enemies = [e];
    swing(3);
    expect(e.dead).toBe(true);
    expect(finisherCalls()).toHaveLength(1);
    const [, payload] = finisherCalls()[0];
    expect(payload.enemy).toBe(e);
    expect(payload.enemy.dead).toBe(true); // emitted AFTER the kill resolved
    expect(payload.dmg).toBe(20); // STEP_DMG[2] + value 0, _damageMult 1
  });

  it('emits once per enemy: two enemies killed by one finisher → exactly 2 emits', () => {
    const e1 = weakEnemy(600, 350); // both INSIDE the 230° finisher arc
    const e2 = weakEnemy(560, 350);
    state.enemies = [e1, e2];
    swing(3);
    expect(e1.dead).toBe(true);
    expect(e2.dead).toBe(true);
    expect(finisherCalls()).toHaveLength(2);
    expect(new Set(finisherCalls().map(([, payload]) => payload.enemy)).size).toBe(2);
  });

  it('does not emit on a step-1 kill', () => {
    const e = weakEnemy(600, 350); // step-1 dmg 14 > hp 5
    state.enemies = [e];
    swing(1);
    expect(e.dead).toBe(true);
    expect(finisherCalls()).toHaveLength(0);
  });

  it('does not emit on a step-2 kill', () => {
    const e = weakEnemy(600, 350); // step-2 is centered on the aim like step 1
    state.enemies = [e];
    swing(2);
    expect(e.dead).toBe(true);
    expect(finisherCalls()).toHaveLength(0);
  });

  it('does not emit when the enemy survives the step-3 hit', () => {
    const e = new Enemy(10, 600, 350, 'normal'); // hp 25 > step-3 dmg 20
    state.enemies = [e];
    swing(3);
    expect(e.dead).toBe(false);
    expect(e.maxHp - e.hp).toBe(20);
    expect(finisherCalls()).toHaveLength(0);
  });

  it('does not emit when the step-3 hit is blocked (shield absorbs)', () => {
    const e = new Enemy(1, 600, 350, 'shield'); // shieldHp 40 > step-3 dmg 20
    state.enemies = [e];
    swing(3);
    expect(e.dead).toBe(false);
    expect(e.shieldHp).toBe(20); // blocked — takeDamage returned false
    expect(finisherCalls()).toHaveLength(0);
  });
});
