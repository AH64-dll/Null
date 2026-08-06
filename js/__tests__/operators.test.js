// operators.test.js — OPERATORS stance system (2026-08-06 Wave B2):
// data/operators.js config, swap/unlock, gun dispatch per gunType, sword
// arcs per stance, sword deflect + = parry, HUD stance indicator, and
// seeded determinism (no unseeded rng in the new sim paths).

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { KatanaPlayer } from '../katana-player.js';
import { Player } from '../player.js';
import { EnemyProjectile } from '../enemy-projectile.js';
import { OperatorMissile, OperatorFragment, OperatorPellet, OperatorBlackHole, OperatorHomingBolt } from '../operator-projectiles.js';
import { OPERATORS, getOperator } from '../../data/operators.js';
import { state } from '../state.js';
import { W, H } from '../canvas.js';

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

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fake enemy with a plain takeDamage — zero rng draws, same pattern as
// sword-direction.test.js / combat.test.js.
function makeEnemy(x, y, hp, size) {
  return {
    x, y, size: size || 10, hp, maxHp: hp, dead: false,
    takeDamage(dmg) { this.hp -= dmg; if (this.hp <= 0) this.dead = true; return true; },
  };
}

function makePlayer(value = 0) {
  const p = new Player('0');
  state.player = p;
  p.x = 500;
  p.y = 350;
  p.value = value;
  p.swordCooldown = 0;
  p.attackDuration = 0;
  p.pistolCooldown = 0;
  return p;
}

// Give the player an extra stance + switch to it.
function addStance(p, id) {
  p.unlockOperator(id);
  p.activeOpIndex = p.operators.indexOf(id);
}

// Swing + advance past the mid-sweep hit (elapsed 0.26 ≥ WINDUP +
// SWING_ACTIVE/2 = 0.17) AND the 0.5s step lock, so consecutive swings chain.
function swingAndResolve(p, angle) {
  p.swingSword(angle);
  p.update(0.1);
  p.update(0.5);
}

function resetState() {
  state.player = null;
  state.enemies = [];
  state.particles = [];
  state.floatingTexts = [];
  state.projectiles = [];
  state.hitstop = 0;
  state.screenShake = 0;
  state.selectedChar = '0';
  state.gameTime = 0;
  state.kills = 0;
  state.combo = 0;
  state.wave = 0;
  state.gameMode = 'normal';
  window.rng = mulberry32(1);
}

const DEG = Math.PI / 180;

describe('data/operators.js config sanity', () => {
  it('has exactly 6 operators with all fields present', () => {
    expect(OPERATORS).toHaveLength(6);
    const fields = ['id', 'symbol', 'name', 'desc', 'gunType', 'spellsPerCast', 'spreadDeg', 'castDelayS', 'rechargeS', 'dmgMult', 'swordArcDeg', 'unlockWave', 'weaponDesc'];
    for (const op of OPERATORS) {
      for (const f of fields) {
        expect(op, `${op.id}.${f}`).toHaveProperty(f);
      }
    }
  });

  it('unlock waves are 1/3/6/9/12/15 and symbols are unique', () => {
    expect(OPERATORS.map(op => op.unlockWave)).toEqual([1, 3, 6, 9, 12, 15]);
    const syms = OPERATORS.map(op => op.symbol);
    expect(new Set(syms).size).toBe(6);
    const ids = OPERATORS.map(op => op.id);
    expect(new Set(ids).size).toBe(6);
  });

  it('getOperator resolves ids and returns undefined for unknown ids', () => {
    expect(getOperator('add').gunType).toBe('beam');
    expect(getOperator('multiply').spellsPerCast).toBe(5);
    expect(getOperator('nope')).toBeUndefined();
  });

  it('array order is the swap cycle order (UI/stability contract)', () => {
    expect(OPERATORS.map(op => op.id)).toEqual(['add', 'multiply', 'subtract', 'root', 'divide', 'equals']);
  });
});

describe('DPS contract (each damage stance within ±15% of the base pistol)', () => {
  beforeEach(resetState);

  it('sustained single-target ceiling per stance is 0.85..1.15 of the pistol (root excluded: AoE utility)', () => {
    // pistol = 14 dmg / 0.18s = 77.8 dps → ratio 1.0. Sustained ceiling per
    // stance = (dmgMult × spellsPerCast [+ divide fragment factor]) /
    // rechargeS × 0.18.
    for (const op of OPERATORS) {
      if (op.id === 'root') continue; // AoE/CC utility — excluded from the contract
      const perVolley = op.id === 'divide'
        ? op.dmgMult * (1 + 3 * 0.4) // missile + all 3 fragments
        : op.dmgMult * op.spellsPerCast;
      const ratio = perVolley / op.rechargeS * 0.18;
      expect(ratio, `${op.id} sustained DPS ratio ${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(0.85);
      expect(ratio, `${op.id} sustained DPS ratio ${ratio.toFixed(3)}`).toBeLessThanOrEqual(1.15);
    }
  });

  it('root stays an AoE/CC utility well: tick is exactly 10 dmg per 0.5s (excluded from the single-target contract)', () => {
    const root = getOperator('root');
    expect(root.gunType).toBe('blackhole');
    const hole = new OperatorBlackHole(500, 350);
    expect(hole.tickDmg).toBe(10);
    // utility cadence: long 6s recharge, not a single-target damage stance
    expect(root.rechargeS).toBe(6.0);
  });

  it('divide: on-hit-with-all-fragments volley factor = dmgMult × (1 + 3·0.4) also lands 0.85..1.15', () => {
    const op = getOperator('divide');
    const fragFactor = op.dmgMult * (1 + 3 * 0.4); // 1.5 × 2.2 = 3.3× per full volley
    expect(fragFactor).toBeCloseTo(3.3, 9);
    const ratio = fragFactor / op.rechargeS * 0.18;
    expect(ratio).toBeGreaterThanOrEqual(0.85);
    expect(ratio).toBeLessThanOrEqual(1.15);
  });
});

describe('stance swap (TAB)', () => {
  beforeEach(resetState);

  it('cycles over owned operators in unlock order and pushes a FloatingText', () => {
    const p = makePlayer(0);
    p.unlockOperator('multiply');
    p.unlockOperator('subtract');
    expect(p.swapOperator()).toBe(true);
    expect(p.activeOpIndex).toBe(1);
    expect(p.activeOperator().id).toBe('multiply');
    expect(state.floatingTexts.length).toBeGreaterThan(0);
    p.swapCooldown = 0;
    expect(p.swapOperator()).toBe(true);
    expect(p.activeOperator().id).toBe('subtract');
    p.swapCooldown = 0;
    expect(p.swapOperator()).toBe(true);
    expect(p.activeOperator().id).toBe('add'); // wraps around
  });

  it('is blocked by the 0.35s swapCooldown and by having only one stance', () => {
    const p = makePlayer(0);
    expect(p.swapOperator()).toBe(false); // only ['add'] owned
    p.unlockOperator('multiply');
    expect(p.swapOperator()).toBe(true);
    expect(p.swapOperator()).toBe(false); // on cd
    p.update(0.36);
    expect(p.swapOperator()).toBe(true);
  });
});

describe('stance unlocks', () => {
  beforeEach(resetState);

  it('unlockOperator adds the id + banner, and is idempotent', () => {
    const p = makePlayer(0);
    expect(p.unlockOperator('multiply')).toBe(true);
    expect(p.operators).toEqual(['add', 'multiply']);
    expect(state.floatingTexts.some(f => f.text && f.text.includes('MULTIPLIER UNLOCKED'))).toBe(true);
    // first unlock also gets the TAB hint
    expect(state.floatingTexts.some(f => f.text && f.text.includes('TAB to swap stance'))).toBe(true);
    expect(p.unlockOperator('multiply')).toBe(false);
    expect(p.operators).toEqual(['add', 'multiply']);
  });

  it('startWave unlocks the right operator at waves 3/6/9/12/15', async () => {
    const { startWave } = await import('../wave.js');
    const cases = [
      [2, 'multiply'], [5, 'subtract'], [8, 'root'], [11, 'divide'], [14, 'equals'],
    ];
    for (const [before, id] of cases) {
      resetState();
      const p = makePlayer(0);
      state.wave = before;
      startWave();
      expect(state.wave).toBe(before + 1);
      expect(p.operators).toContain(id);
    }
  });

  it('startWave does not re-unlock an already owned operator', async () => {
    const { startWave } = await import('../wave.js');
    const p = makePlayer(0);
    p.unlockOperator('multiply');
    state.wave = 2;
    startWave();
    expect(p.operators.filter(o => o === 'multiply')).toHaveLength(1);
  });
});

describe('gun dispatch', () => {
  beforeEach(resetState);

  it('default + stance: beam stays byte-identical (14 dmg, single hit)', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 100);
    state.enemies = [e];
    p.shootPistol(0);
    expect(e.hp).toBe(100 - KatanaPlayer.PISTOL_DMG);
    expect(state.projectiles).toHaveLength(0); // beam is hitscan, no projectiles
  });

  it('multiply: 5 homing missiles at ±8° HALF-width spread, 0.6× dmg each', () => {
    const p = makePlayer(0);
    addStance(p, 'multiply');
    const e = makeEnemy(700, 350, 100);
    state.enemies = [e];
    p.shootPistol(0);
    const missiles = state.projectiles.filter(pr => pr instanceof OperatorMissile);
    expect(missiles).toHaveLength(5);
    expect(state.projectiles).toHaveLength(5);
    // spreadDeg is a HALF-width: the outer missiles sit at exactly ±8°.
    const spreadRad = (8 * DEG);
    const angles = missiles.map(m => Math.atan2(m.vy, m.vx)).sort((a, b) => a - b);
    expect(angles[0]).toBeCloseTo(-spreadRad, 6);
    expect(angles[1]).toBeCloseTo(-spreadRad / 2, 6);
    expect(angles[2]).toBeCloseTo(0, 6);
    expect(angles[3]).toBeCloseTo(spreadRad / 2, 6);
    expect(angles[4]).toBeCloseTo(spreadRad, 6);
    expect(missiles[2].dmg).toBeCloseTo(0.6 * KatanaPlayer.PISTOL_DMG, 9);
    expect(missiles[2].homing).toBe(true);
    expect(missiles[2].split).toBe(false);
    expect(missiles[2].life).toBeCloseTo(1.5, 9);
  });

  it('multiply missile acquires the nearest enemy after 0.15s and turns toward it', () => {
    const p = makePlayer(0);
    addStance(p, 'multiply');
    // enemy 250px away at ~21° below the flight line → the missile must turn
    const e = makeEnemy(750, 440, 100);
    state.enemies = [e];
    p.shootPistol(0);
    const missile = state.projectiles[2]; // the straight-ahead missile
    expect(Math.atan2(missile.vy, missile.vx)).toBeCloseTo(0, 9);
    for (let i = 0; i < 8; i++) missile.update(1 / 60); // 0.133s — before acquire
    expect(Math.atan2(missile.vy, missile.vx)).toBeCloseTo(0, 9); // not yet steered
    for (let i = 0; i < 12; i++) missile.update(1 / 60); // 0.2s of homing
    const afterHoming = Math.atan2(missile.vy, missile.vx);
    const desired = Math.atan2(440 - missile.y, 750 - missile.x);
    expect(afterHoming).toBeGreaterThan(0.1); // turned toward the enemy
    expect(Math.abs(afterHoming - desired)).toBeLessThan(0.5);
    // and it keeps homing until it lands the hit
    for (let i = 0; i < 60 && missile.alive; i++) missile.update(1 / 60);
    expect(missile.alive).toBe(false);
    expect(e.hp).toBeCloseTo(100 - 0.6 * KatanaPlayer.PISTOL_DMG, 6);
  });

  it('subtract: 5 pellets at ±5.7° HALF-width cone, heals capped at 3 per volley', () => {
    const p = makePlayer(0);
    p.hp = p.maxHp - 5;
    addStance(p, 'subtract');
    const e = makeEnemy(560, 350, 100); // close range: all 5 pellets connect
    state.enemies = [e];
    p.shootPistol(0);
    expect(p.subtractDrainThisVolley).toBe(0); // fresh volley → fresh cap
    const pellets = state.projectiles.filter(pr => pr instanceof OperatorPellet);
    expect(pellets).toHaveLength(5);
    // spreadDeg is a HALF-width: the outer pellets sit at exactly ±5.7°.
    const spreadRad = (5.7 * DEG);
    const angles = pellets.map(m => Math.atan2(m.vy, m.vx)).sort((a, b) => a - b);
    expect(angles[0]).toBeCloseTo(-spreadRad, 6);
    expect(angles[1]).toBeCloseTo(-spreadRad / 2, 6);
    expect(angles[2]).toBeCloseTo(0, 6);
    expect(angles[3]).toBeCloseTo(spreadRad / 2, 6);
    expect(angles[4]).toBeCloseTo(spreadRad, 6);
    for (const pellet of pellets) {
      for (let i = 0; i < 30; i++) {
        if (!pellet.alive) break;
        pellet.update(1 / 60);
      }
    }
    // all 5 land: 5 × 0.6 × 14 = 42 dmg; 3 HP healed (cap)
    expect(e.hp).toBeCloseTo(100 - 0.6 * KatanaPlayer.PISTOL_DMG * 5, 6);
    expect(p.hp).toBe(p.maxHp - 2);
    expect(p.subtractDrainThisVolley).toBe(3);
  });

  it('root: black hole spawns at the true aim point (clamped), ticks 10 dmg/0.5s, ACCELERATES enemies in', () => {
    const p = makePlayer(0);
    addStance(p, 'root');
    const e = makeEnemy(800, 350, 100);
    state.enemies = [e];
    p.shootPistol(0);
    const holes = state.projectiles.filter(pr => pr instanceof OperatorBlackHole);
    expect(holes).toHaveLength(1);
    const hole = holes[0];
    // no window.mouseX/Y → the 320px-along-aim fallback
    expect(hole.x).toBeCloseTo(500 + 320, 6);
    expect(hole.y).toBeCloseTo(350, 6);
    expect(hole.radius).toBe(180);
    // true aim point: window.mouseX/Y wins when both are numbers
    window.mouseX = 730;
    window.mouseY = 290;
    state.projectiles = [];
    p.pistolCooldown = 0;
    p.shootPistol(0);
    let atAim = state.projectiles.find(pr => pr instanceof OperatorBlackHole);
    expect(atAim.x).toBe(730);
    expect(atAim.y).toBe(290);
    // clamp: aim outside the arena → 40..W-40 / 40..H-40
    window.mouseX = 10;
    window.mouseY = 10;
    state.projectiles = [];
    p.pistolCooldown = 0;
    p.shootPistol(0);
    const clamped = state.projectiles.find(pr => pr instanceof OperatorBlackHole);
    expect(clamped.x).toBe(40);
    expect(clamped.y).toBe(40);
    window.mouseX = 10;
    window.mouseY = 690;
    state.projectiles = [];
    p.pistolCooldown = 0;
    p.shootPistol(0);
    const clampedLow = state.projectiles.find(pr => pr instanceof OperatorBlackHole);
    expect(clampedLow.x).toBe(40);
    expect(clampedLow.y).toBe(H - 40);
    // pull + ticks: an enemy 150px out must CROSS most of the gap in ~1s
    // (velocity accumulation at 1200 px/s² → 500 px/s cap), and take 2 ticks.
    state.projectiles = [];
    p.pistolCooldown = 0;
    const hole2 = new OperatorBlackHole(500, 350);
    const far = makeEnemy(650, 350, 100);
    state.enemies = [far];
    for (let i = 0; i < 60; i++) hole2.update(1 / 60);
    expect(650 - far.x).toBeGreaterThanOrEqual(100); // moved ≥ 100px toward the center
    expect(far.x).toBeLessThanOrEqual(550);
    expect(far.y).toBeCloseTo(350, 6);
    expect(far.hp).toBe(100 - 20); // 2 ticks × 10 dmg
  });

  it('divide: missile explodes on first hit and spawns 3 fragments at 0.4× dmg', () => {
    const p = makePlayer(0);
    addStance(p, 'divide');
    const e = makeEnemy(650, 350, 100);
    state.enemies = [e];
    p.shootPistol(0);
    const missile = state.projectiles.find(pr => pr instanceof OperatorMissile);
    expect(missile).toBeTruthy();
    expect(missile.homing).toBe(false);
    expect(missile.split).toBe(true);
    for (let i = 0; i < 90 && missile.alive; i++) missile.update(1 / 60);
    expect(missile.alive).toBe(false);
    expect(e.hp).toBeCloseTo(100 - 1.5 * KatanaPlayer.PISTOL_DMG, 6); // 21 dmg direct hit (dmgMult 1.5)
    const fragments = state.projectiles.filter(pr => pr instanceof OperatorFragment);
    expect(fragments).toHaveLength(3);
    for (const f of fragments) {
      expect(f.dmg).toBeCloseTo(1.5 * KatanaPlayer.PISTOL_DMG * 0.4, 9);
    }
    expect(state.particles.some(pr => pr.constructor && pr.constructor.name === 'ExpandingRing')).toBe(true);
  });

  it('equals: fires a homing bolt that seeks the nearest enemy', () => {
    const p = makePlayer(0);
    addStance(p, 'equals');
    const near = makeEnemy(716.5, 475, 100); // 250px at ~30° below-right
    const far = makeEnemy(900, 350, 100);    // 388px straight ahead
    state.enemies = [near, far];
    p.shootPistol(0);
    const bolt = state.projectiles.find(pr => pr instanceof OperatorHomingBolt);
    expect(bolt).toBeTruthy();
    expect(bolt.dmg).toBeCloseTo(2.5 * KatanaPlayer.PISTOL_DMG, 9); // dmgMult 2.5
    for (let i = 0; i < 10; i++) bolt.update(1 / 60); // past 0.15s acquire
    expect(bolt.target).toBe(near);
    for (let i = 0; i < 90 && bolt.alive; i++) bolt.update(1 / 60);
    expect(bolt.alive).toBe(false);
    expect(near.hp).toBeCloseTo(100 - 2.5 * KatanaPlayer.PISTOL_DMG, 6);
    expect(far.hp).toBe(100);
  });
});

describe('sword arcs per stance', () => {
  beforeEach(resetState);

  it('multiply: step-1 arc is 60° — 30° off the aim hits, 45° misses', () => {
    const p = makePlayer(0);
    addStance(p, 'multiply');
    const inArc = makeEnemy(500 + 120 * Math.cos(30 * DEG), 350 + 120 * Math.sin(30 * DEG), 100);
    const outArc = makeEnemy(500 + 120 * Math.cos(45 * DEG), 350 + 120 * Math.sin(45 * DEG), 100);
    state.enemies = [inArc, outArc];
    swingAndResolve(p, 0);
    expect(inArc.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]); // inside ±30°
    expect(outArc.hp).toBe(100); // outside ±30° (60° arc)
  });

  it('the swing arc is SNAPSHOTTED at swing start: a mid-swing stance swap cannot retroactively widen the hit wedge', () => {
    const p = makePlayer(0);
    addStance(p, 'multiply'); // 60° step-1 arc
    const inArc = makeEnemy(500 + 120 * Math.cos(30 * DEG), 350 + 120 * Math.sin(30 * DEG), 100);
    const outArc = makeEnemy(500 + 120 * Math.cos(45 * DEG), 350 + 120 * Math.sin(45 * DEG), 100);
    state.enemies = [inArc, outArc];
    p.swingSword(0); // snapshots the multiply 60° arc
    expect(p.swingArc).toBeCloseTo(60 * DEG, 9);
    // mid-swing stance swap to + (110° arc): hit resolution must STILL use
    // the snapshotted multiply arc — the 45° enemy must keep missing.
    p.activeOpIndex = 0; // swap to add mid-swing (bypasses swap cd, same effect)
    p.update(0.1);
    p.update(0.5);
    expect(inArc.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]); // 30° inside the 60° arc
    expect(outArc.hp).toBe(100); // 45° STILL outside — add's 110° arc must not apply
  });

  it('default + stance keeps the 110° step-1 arc: 45° off still hits', () => {
    const p = makePlayer(0);
    const e = makeEnemy(500 + 120 * Math.cos(45 * DEG), 350 + 120 * Math.sin(45 * DEG), 100);
    state.enemies = [e];
    swingAndResolve(p, 0);
    expect(e.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]); // inside ±55°
  });

  it('divide: a sword kill spawns 3 fragments around the corpse', () => {
    const p = makePlayer(0);
    addStance(p, 'divide');
    const e = makeEnemy(600, 350, 10); // dies to the 14 dmg swing
    state.enemies = [e];
    swingAndResolve(p, 0);
    expect(e.dead).toBe(true);
    const fragments = state.projectiles.filter(pr => pr instanceof OperatorFragment);
    expect(fragments).toHaveLength(3);
    for (const f of fragments) {
      expect(f.dmg).toBeCloseTo(KatanaPlayer.STEP_DMG[0] * 0.4, 9);
    }
  });

  it('subtract: pulls the hit enemy 20px toward the player', () => {
    const p = makePlayer(0);
    addStance(p, 'subtract');
    const e = makeEnemy(600, 350, 100);
    state.enemies = [e];
    swingAndResolve(p, 0);
    expect(e.x).toBeCloseTo(600 - 20, 5); // pulled toward the player at 500
  });
});

describe('sword deflect (all stances, SWING_ACTIVE)', () => {
  beforeEach(resetState);

  function projAt(x, y, value = 5) {
    const pr = new EnemyProjectile(x, y, Math.PI, value);
    state.projectiles.push(pr);
    return pr;
  }

  it('step 1 destroys 1 EnemyProjectile within SLASH_RADIUS, then the budget is spent (destroy-only, no reflect)', () => {
    const p = makePlayer(0);
    const a = projAt(600, 350);
    const b = projAt(610, 340);
    p.swingSword(0);
    p.update(0.1); // elapsed 0.10 ∈ active frames
    expect(a.alive).toBe(false);
    expect(b.alive).toBe(true); // step-1 budget is 1
    expect(p.deflectedCount).toBe(1);
    expect(state.projectiles.filter(pr => pr instanceof OperatorHomingBolt)).toHaveLength(0);
  });

  it('step 2 also destroys exactly 1 per swing (destroy-only, no reflect)', () => {
    const p = makePlayer(0);
    const a = projAt(600, 350);
    const b = projAt(610, 340);
    p.comboStep = 2;
    p.swingSword(0);
    p.update(0.1);
    expect(a.alive).toBe(false);
    expect(b.alive).toBe(true);
    expect(p.deflectedCount).toBe(1);
    expect(state.projectiles.filter(pr => pr instanceof OperatorHomingBolt)).toHaveLength(0);
  });

  it('step 3 REFLECTS up to 3 per swing: destroyed + player-owned 0.6s homing bolts', () => {
    const p = makePlayer(0);
    const enemy = makeEnemy(620, 350, 100);
    state.enemies = [enemy];
    const ps = [projAt(600, 350), projAt(610, 340), projAt(590, 360), projAt(605, 355)];
    p.comboStep = 3;
    p.swingSword(0);
    p.update(0.1);
    expect(ps.filter(pr => !pr.alive)).toHaveLength(3);
    expect(ps.filter(pr => pr.alive)).toHaveLength(1); // 4th is untouched (budget 3)
    expect(p.deflectedCount).toBe(3);
    const bolts = state.projectiles.filter(pr => pr instanceof OperatorHomingBolt);
    expect(bolts).toHaveLength(3);
    for (const bolt of bolts) {
      expect(bolt.life).toBeCloseTo(0.6, 9); // 0.6s ownership timer
      expect(bolt.dmg).toBeCloseTo(5, 9); // projectile base value
      expect(Math.atan2(bolt.vy, bolt.vx)).toBeCloseTo(Math.atan2(enemy.y - bolt.y, enemy.x - bolt.x), 9); // aimed at the nearest enemy
    }
  });

  it('no deflection outside the active frames (windup or swing over)', () => {
    const p = makePlayer(0);
    const a = projAt(600, 350);
    p.swingSword(0);
    p.update(0.05); // elapsed 0.05 < WINDUP 0.08
    expect(a.alive).toBe(true);
    p.update(0.3); // swing fully over
    const b = projAt(600, 350);
    p.update(0.1);
    expect(b.alive).toBe(true);
  });
});

describe('equals stance parry', () => {
  beforeEach(resetState);

  it('reflects EnemyProjectiles within 120px during the first 0.18s of a swing — from the PRESS (windup too)', () => {
    const p = makePlayer(0);
    addStance(p, 'equals');
    const enemy = makeEnemy(620, 350, 100);
    state.enemies = [enemy];
    const a = new EnemyProjectile(560, 350, Math.PI, 10); // 60px from player
    const b = new EnemyProjectile(700, 350, Math.PI, 10); // 200px — outside
    state.projectiles.push(a, b);
    p.swingSword(0);
    // during the windup (elapsed 0.05 < WINDUP 0.08): the parry window starts
    // at the press itself, so the projectile is reflected even though the
    // generic deflect is not active yet.
    p.update(0.05);
    expect(a.alive).toBe(false);
    expect(b.alive).toBe(true); // outside the 120px radius
    const bolts = state.projectiles.filter(pr => pr instanceof OperatorHomingBolt);
    expect(bolts).toHaveLength(1);
    expect(bolts[0].dmg).toBeCloseTo(10 * KatanaPlayer.PARRY_REFLECT_MULT, 9);
    expect(p.parryCd).toBeCloseTo(KatanaPlayer.PARRY_CD, 9);
    expect(p.deflectedCount).toBe(0); // parry reflects; the deflect budget is untouched
  });

  it('respects the 0.9s internal cd: a swing inside it deflects without reflecting, then it works again', () => {
    const p = makePlayer(0);
    addStance(p, 'equals');
    const enemy = makeEnemy(620, 350, 100);
    state.enemies = [enemy];
    const a = new EnemyProjectile(560, 350, Math.PI, 10);
    state.projectiles.push(a);
    p.swingSword(0);
    p.update(0.1);
    expect(a.alive).toBe(false);
    expect(state.projectiles.filter(pr => pr instanceof OperatorHomingBolt)).toHaveLength(1);
    // swing inside the cd → the GENERIC deflect destroys it, no reflect bolt
    const b = new EnemyProjectile(560, 350, Math.PI, 10);
    state.projectiles.push(b);
    p.update(0.3); // swing ends (parryCd 0.6)
    p.update(0.3); // sword cd clears (parryCd 0.3 — still on cd)
    p.swingSword(0);
    p.update(0.1);
    expect(b.alive).toBe(false); // destroyed by the deflect
    expect(state.projectiles.filter(pr => pr instanceof OperatorHomingBolt)).toHaveLength(1);
    expect(p.parryCd).toBeGreaterThan(0);
    // after the cd expires the parry reflects again
    const c = new EnemyProjectile(560, 350, Math.PI, 10);
    state.projectiles.push(c);
    p.update(0.5); // swing over, parryCd 0.3 − 0.5 → 0
    p.swingSword(0);
    p.update(0.1);
    expect(c.alive).toBe(false);
    expect(state.projectiles.filter(pr => pr instanceof OperatorHomingBolt)).toHaveLength(2);
  });

  it('does not parry outside a swing or after the 180ms window', () => {
    const p = makePlayer(0);
    addStance(p, 'equals');
    const enemy = makeEnemy(620, 350, 100);
    state.enemies = [enemy];
    const a = new EnemyProjectile(560, 350, Math.PI, 10);
    state.projectiles.push(a);
    p.update(0.1); // no swing active
    expect(a.alive).toBe(true);
    p.swingSword(0);
    p.update(0.2); // elapsed 0.20 > PARRY_WINDOW 0.18 (still active frames)
    expect(a.alive).toBe(false); // generic deflect destroys it — but NO reflect bolt
    expect(state.projectiles.filter(pr => pr instanceof OperatorHomingBolt)).toHaveLength(0);
    expect(p.parryCd).toBe(0);
  });
});

describe('HUD stance indicator', () => {
  beforeEach(() => {
    resetState();
    // ui.js caches #stance-indicator lazily on the first updateHUD — create it
    // before the first call so the cache picks it up.
    if (!document.getElementById('stance-indicator')) {
      const el = document.createElement('span');
      el.id = 'stance-indicator';
      document.body.appendChild(el);
    }
    document.getElementById('stance-indicator').textContent = '';
  });

  it('updateHUD writes owned symbols with the active bracketed', async () => {
    const { updateHUD } = await import('../ui.js');
    state.gameRunning = true;
    state.gameOver = false;
    const p = makePlayer(0);
    expect(p.operators).toEqual(['add']);
    updateHUD();
    expect(document.getElementById('stance-indicator').textContent).toBe('[+]');
    addStance(p, 'multiply');
    p.activeOpIndex = 0; // back to add, multiply owned
    updateHUD();
    expect(document.getElementById('stance-indicator').textContent).toBe('[+] ×');
    p.activeOpIndex = 1;
    updateHUD();
    expect(document.getElementById('stance-indicator').textContent).toBe('+ [×]');
  });
});

describe('determinism', () => {
  beforeEach(resetState);

  function runScenario(seed) {
    resetState();
    window.rng = mulberry32(seed);
    const p = makePlayer(0);
    addStance(p, 'multiply');
    const e1 = makeEnemy(650, 330, 50);
    const e2 = makeEnemy(700, 380, 50);
    const e3 = makeEnemy(620, 420, 50);
    state.enemies = [e1, e2, e3];
    p.shootPistol(0);
    // drive the volley + player for 2s
    for (let i = 0; i < 120; i++) {
      for (const pr of [...state.projectiles]) pr.update(1 / 60);
      state.projectiles = state.projectiles.filter(pr => pr.alive);
      p.update(1 / 60);
    }
    return JSON.stringify({
      hp: state.enemies.map(e => Math.round(e.hp * 1000)),
      proj: state.projectiles.map(pr => [Math.round(pr.x * 1000), Math.round(pr.y * 1000), pr.constructor.name]),
      particles: state.particles.length,
    });
  }

  it('a seeded operator fight reproduces exactly across two runs', () => {
    const first = runScenario(1234);
    const second = runScenario(1234);
    expect(first).toBe(second);
  });
});
