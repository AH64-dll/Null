// sword-direction.test.js — 2026-08-06 sword rework (Wave A): direction
// control, 110°/110°/230° arcs, mid-sweep hit timing, aim assist, clean draw.
// Every swing is centered on the CURRENT aim (the old step-2 reversal is
// gone); step 3 is a wide 230° finisher, NOT a 360° spin; damage connects at
// the arc CENTER (WINDUP + SWING_ACTIVE/2 = 0.17s in).

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Player } from '../player.js';
import { KatanaPlayer } from '../katana-player.js';
import { state } from '../state.js';

// Stateful fake ctx (same pattern as characters-b/draw-state): save/restore
// push/pop a real stack holding transform + globalAlpha so draw() imbalances
// are caught by depth/alpha assertions; every canvas call is recorded in
// `log` (type + args) so the slash draw block can be asserted precisely.
const fakeCtx = vi.hoisted(() => {
  const makeBase = () => [{ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 }];
  const ctx = {
    __stack: makeBase(),
    log: [],
    reset() { this.__stack = makeBase(); this.log = []; },
    get depth() { return this.__stack.length - 1; },
    get top() { return this.__stack[this.__stack.length - 1]; },
    get globalAlpha() { return this.top.alpha; },
    set globalAlpha(v) { this.top.alpha = v; },
    save() { this.__stack.push({ ...this.top }); this.log.push({ type: 'save' }); },
    restore() { if (this.__stack.length > 1) this.__stack.pop(); this.log.push({ type: 'restore' }); },
    translate(x, y) { this.top.tx += x; this.top.ty += y; this.log.push({ type: 'translate', args: [x, y] }); },
    scale(x, y) { this.top.sx *= x; this.top.sy *= y; },
    rotate(a) { this.log.push({ type: 'rotate', args: [a] }); },
    beginPath() { this.log.push({ type: 'beginPath' }); },
    arc(...args) { this.log.push({ type: 'arc', args }); },
    fill() { this.log.push({ type: 'fill' }); },
    stroke() { this.log.push({ type: 'stroke' }); },
    fillRect() {}, strokeRect() {}, moveTo() { this.log.push({ type: 'moveTo', args: [...arguments] }); },
    lineTo() { this.log.push({ type: 'lineTo', args: [...arguments] }); },
    setLineDash() {}, fillText() {}, strokeText() {}, quadraticCurveTo() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return ctx;
});

vi.mock('../canvas.js', () => ({ ctx: fakeCtx, W: 1000, H: 700, flushCtxDepth: () => {} }));

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fake enemy with a plain takeDamage (no die()/particles → zero rng draws,
// so the seeded stream stays untouched — same pattern as combat.test.js).
function makeEnemy(x, y, hp, size) {
  return {
    x, y, size: size || 10, hp, maxHp: hp, dead: false,
    takeDamage(dmg) { this.hp -= dmg; if (this.hp <= 0) this.dead = true; },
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
  return p;
}

// Swing + advance past the mid-sweep hit AND the 0.5s step lock (the hit
// resolves inside the second update: elapsed 0.26s ≥ WINDUP + SWING_ACTIVE/2
// = 0.17s), so consecutive swings chain 1→2→3 like the live game.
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
  window.rng = mulberry32(1);
  fakeCtx.reset();
}

const DEG = Math.PI / 180;

describe('sword direction control (all steps centered on the aim)', () => {
  beforeEach(resetState);

  it('step 1: 110° arc toward the aim — hits the enemy at the aim, not behind', () => {
    const p = makePlayer(0);
    const front = makeEnemy(600, 350, 100);  // 100px at angle 0 (the aim)
    const behind = makeEnemy(400, 350, 100); // 100px at angle π
    state.enemies = [front, behind];
    swingAndResolve(p, 0);
    expect(front.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);
    expect(behind.hp).toBe(100);
    expect(p.comboStep).toBe(2);
  });

  it('step 2: SAME aim axis — hits the enemy in front again, still not behind', () => {
    const p = makePlayer(0);
    const front = makeEnemy(600, 350, 100);
    const behind = makeEnemy(400, 350, 100);
    state.enemies = [front, behind];
    swingAndResolve(p, 0); // step 1
    swingAndResolve(p, 0); // step 2 — NO reversal: center is the aim, not aim+π
    expect(front.hp).toBe(100 - KatanaPlayer.STEP_DMG[0] - KatanaPlayer.STEP_DMG[1]);
    expect(behind.hp).toBe(100);
    expect(p.comboStep).toBe(3);
  });

  it('step 2 aimed at a DIFFERENT direction follows that aim (no hardwired side)', () => {
    const p = makePlayer(0);
    // enemy below-left; swing step 2 aimed at it (d = 100 ≤ 125)
    const target = makeEnemy(440, 430, 100);
    const aim = Math.atan2(430 - 350, 440 - 500); // atan2(80, -60) ≈ 126.9°
    state.enemies = [target];
    p.comboStep = 2;
    swingAndResolve(p, aim);
    expect(target.hp).toBe(100 - KatanaPlayer.STEP_DMG[1]);
    expect(p.comboStep).toBe(3);
  });

  it('step 3: 230° finisher hits a wide zone (0° and 90°) but NOT the full circle (180° misses)', () => {
    const p = makePlayer(0);
    const front = makeEnemy(600, 350, 100);  // 0°
    const side = makeEnemy(500, 470, 100);   // 90° (d=120 < 120+size*0.5)
    const behind = makeEnemy(400, 350, 100); // 180°
    state.enemies = [front, side, behind];
    p.comboStep = 3;
    swingAndResolve(p, 0);
    expect(front.hp).toBe(100 - KatanaPlayer.STEP_DMG[2]);
    expect(side.hp).toBe(100 - KatanaPlayer.STEP_DMG[2]);
    expect(behind.hp).toBe(100); // 180° > 115° half-sweep → the finisher is NOT a spin
    expect(p.comboStep).toBe(1); // non-lethal finisher resolves back to 1
  });
});

describe('mid-sweep hit timing', () => {
  beforeEach(resetState);

  it('no damage just before the arc center; damage exactly at WINDUP + SWING_ACTIVE/2', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 100);
    state.enemies = [e];
    p.swingSword(0);
    p.update(0.16); // elapsed 0.16 < 0.17 → blade NOT at the center yet
    expect(p.swingHitDone).toBe(false);
    expect(e.hp).toBe(100);
    p.update(0.01); // elapsed 0.17 = WINDUP + SWING_ACTIVE/2 → hit connects
    expect(p.swingHitDone).toBe(true);
    expect(e.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);
  });

  it('a huge dt that decays the whole swing in one frame still resolves the hit', () => {
    const p = makePlayer(0);
    const e = makeEnemy(600, 350, 100);
    state.enemies = [e];
    p.swingSword(0);
    p.update(1.0); // whole swing (0.26s) decays in one frame
    expect(p.swingHitDone).toBe(true);
    expect(p.attackDuration).toBe(0);
    expect(e.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);
  });

  it('the aim stays locked through the windup, then tracks the mouse again', () => {
    const p = makePlayer(0);
    state.enemies = [];
    p.swingSword(0); // slashAngle 0 (aim 0)
    window.mouseX = 300; // aim left (π)
    window.mouseY = 350;
    p.update(0.05); // still in the 0.08s windup
    expect(p.angle).toBe(0); // locked to the committed slashAngle
    p.update(0.05); // elapsed 0.10 > WINDUP 0.08 → lock released
    expect(p.angle).toBeCloseTo(Math.PI, 6);
  });
});

describe('aim assist (_snapSwingAngle)', () => {
  beforeEach(resetState);

  it('snaps the swing center to an enemy within 30° of the raw aim', () => {
    const p = makePlayer(0);
    const e = makeEnemy(560, 370, 100); // atan2(20,60) ≈ 18.4° — inside 30°
    state.enemies = [e];
    p.swingSword(0);
    const expected = Math.atan2(e.y - p.y, e.x - p.x);
    expect(p.slashAngle).toBeCloseTo(expected, 6);
    // and the snapped swing still resolves a hit on that enemy
    p.update(0.1);
    p.update(0.1);
    expect(e.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]);
  });

  it('does NOT snap when the enemy is more than 30° off the raw aim', () => {
    const p = makePlayer(0);
    const e = makeEnemy(540, 395, 100); // atan2(45,40) ≈ 48.4° — outside 30°
    state.enemies = [e];
    p.swingSword(0);
    expect(p.slashAngle).toBe(0); // raw aim kept (48.4° is still inside the 55° arc)
    p.update(0.1);
    p.update(0.1);
    expect(e.hp).toBe(100 - KatanaPlayer.STEP_DMG[0]); // arc still covers it
  });

  it('does NOT snap to an enemy beyond SLASH_RADIUS + size*0.5', () => {
    const p = makePlayer(0);
    const far = makeEnemy(560, 520, 100); // d ≈ 180 > 125 — angle 19.4° would snap
    state.enemies = [far];
    p.swingSword(0);
    expect(p.slashAngle).toBe(0);
  });

  it('does not affect the perfect-dodge counter (executeCounter ignores the snap)', () => {
    const p = makePlayer(0);
    const near = makeEnemy(560, 370, 100); // would snap a normal swing
    const target = makeEnemy(530, 340, 100);
    state.enemies = [near, target];
    p.perfectDodgeWindow = 1.0;
    p.nearEnemyDuringDash = target;
    p.swingSword(0); // counter path — no _doSwing, no snap
    expect(p.perfectDodgeWindow).toBe(0); // counter executed
    expect(p.slashActive).toBe(false);    // no normal swing started
    expect(target.maxHp - target.hp).toBe(KatanaPlayer.COUNTER_BASE);
  });
});

describe('combo cadence + finisher damage', () => {
  beforeEach(resetState);

  it('advances 1→2→3→1 and each step deals STEP_DMG + 0.2·eff', () => {
    const p = makePlayer(0);
    // OPERATORS (Wave B2): the default + stance knocks back 14px per landed
    // step, so the enemy starts 40px closer to stay in range through 1→2→3.
    const e = makeEnemy(560, 350, 1000);
    state.enemies = [e];
    swingAndResolve(p, 0);
    expect(p.comboStep).toBe(2);
    expect(e.hp).toBe(1000 - KatanaPlayer.STEP_DMG[0]);
    swingAndResolve(p, 0);
    expect(p.comboStep).toBe(3);
    expect(e.hp).toBe(1000 - KatanaPlayer.STEP_DMG[0] - KatanaPlayer.STEP_DMG[1]);
    swingAndResolve(p, 0); // finisher
    expect(e.hp).toBe(1000 - KatanaPlayer.STEP_DMG[0] - KatanaPlayer.STEP_DMG[1] - KatanaPlayer.STEP_DMG[2]);
    expect(p.comboStep).toBe(1);
    expect(state.hitstop).toBe(KatanaPlayer.STEP_HITSTOP[2]);
  });

  it('finisher damage scales with value: STEP_DMG[2] + 0.2·effectiveValue', () => {
    const p = makePlayer(100);
    const e = makeEnemy(600, 350, 1000);
    state.enemies = [e];
    p.comboStep = 3;
    swingAndResolve(p, 0);
    expect(e.hp).toBe(1000 - (KatanaPlayer.STEP_DMG[2] + 100 * 0.2));
    expect(e.hp).toBe(1000 - 40);
  });
});

describe('slash draw block (clean animation)', () => {
  beforeEach(resetState);

  it('draws a balanced ctx while slashActive: the wedge fill is gone, a thin cut arc + eased blade remain', () => {
    const p = makePlayer(0);
    state.enemies = [];
    p.swingSword(0);
    // park the blade mid-sweep: elapsed 0.17 → drawProgress 0.5
    p.attackDuration = KatanaPlayer.SWING_DURATION - KatanaPlayer.WINDUP - KatanaPlayer.SWING_ACTIVE / 2;

    const depthBefore = fakeCtx.depth;
    p.draw();

    // draw-state discipline: balanced save/restore, alpha restored
    expect(fakeCtx.depth).toBe(depthBefore);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });

    const step = p.currentStep || 1;
    const sweep = KatanaPlayer.STEP_ARC[step - 1];
    const start = p.slashAngle - sweep / 2;
    const eased = 1 - (1 - 0.5) * (1 - 0.5); // easeOutQuad(0.5) = 0.75
    const spin = start + sweep * eased;

    // the cut arc: (0,0) at slashRadius from start to the eased blade angle
    const cutArc = fakeCtx.log.findIndex(c =>
      c.type === 'arc' && c.args[0] === 0 && c.args[1] === 0
      && Math.abs(c.args[2] - p.slashRadius) < 1e-9
      && Math.abs(c.args[3] - start) < 1e-9
      && Math.abs(c.args[4] - spin) < 1e-9
    );
    expect(cutArc).toBeGreaterThan(-1);
    // ...and it is STROKED (crisp cut), never FILLED (the old wedge is gone):
    // the next paint op after the cut arc must be a stroke.
    const nextPaint = fakeCtx.log.slice(cutArc + 1).find(c => c.type === 'stroke' || c.type === 'fill');
    expect(nextPaint).toBeTruthy();
    expect(nextPaint.type).toBe('stroke');

    // the blade line rotates to the EASED spin (visual ease-out only)
    expect(fakeCtx.log.some(c => c.type === 'rotate' && Math.abs(c.args[0] - spin) < 1e-9)).toBe(true);
  });

  it('the φ golden-angle overlay still derives from the new sweep (110° step 1)', () => {
    state.selectedChar = 'phi';
    const p = makePlayer(0);
    state.enemies = [];
    p.swingSword(0);
    p.attackDuration = KatanaPlayer.SWING_DURATION - KatanaPlayer.WINDUP - KatanaPlayer.SWING_ACTIVE / 2;
    p.draw();
    const sweep = KatanaPlayer.STEP_ARC[0];
    const phiStart = p.slashAngle + KatanaPlayer.GOLDEN_ANGLE - sweep / 2;
    const phiArc = fakeCtx.log.some(c =>
      c.type === 'arc' && c.args[0] === 0 && c.args[1] === 0
      && Math.abs(c.args[2] - p.slashRadius) < 1e-9
      && Math.abs(c.args[3] - phiStart) < 1e-6
    );
    expect(phiArc).toBe(true);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
  });

  it('draws a balanced ctx for the step-3 finisher too (gold arc + gold blade)', () => {
    const p = makePlayer(0);
    state.enemies = [];
    p.comboStep = 3;
    p.swingSword(0);
    p.attackDuration = KatanaPlayer.SWING_DURATION - KatanaPlayer.WINDUP - KatanaPlayer.SWING_ACTIVE / 2;
    const depthBefore = fakeCtx.depth;
    p.draw();
    expect(fakeCtx.depth).toBe(depthBefore);
    expect(fakeCtx.globalAlpha).toBe(1);
    const sweep = KatanaPlayer.STEP_ARC[2];
    const start = p.slashAngle - sweep / 2;
    const eased = 1 - (1 - 0.5) * (1 - 0.5);
    const spin = start + sweep * eased;
    expect(fakeCtx.log.some(c =>
      c.type === 'arc' && Math.abs(c.args[2] - p.slashRadius) < 1e-9
      && Math.abs(c.args[3] - start) < 1e-9 && Math.abs(c.args[4] - spin) < 1e-9
    )).toBe(true);
  });

  it('step 2 whip-back: the cut arc + blade sweep the MIRRORED direction (from slashAngle + sweep/2 down)', () => {
    const p = makePlayer(0);
    state.enemies = [];
    p.comboStep = 2;
    p.swingSword(0);
    // the SlashTrail spawned at swing start carries the reverse flag
    const trail = state.particles.find(pr => pr.constructor && pr.constructor.name === 'SlashTrail');
    expect(trail).toBeTruthy();
    expect(trail.reverse).toBe(true);
    // park the blade mid-sweep: elapsed 0.17 → drawProgress 0.5
    p.attackDuration = KatanaPlayer.SWING_DURATION - KatanaPlayer.WINDUP - KatanaPlayer.SWING_ACTIVE / 2;

    const depthBefore = fakeCtx.depth;
    p.draw();
    expect(fakeCtx.depth).toBe(depthBefore);
    expect(fakeCtx.globalAlpha).toBe(1);

    const sweep = KatanaPlayer.STEP_ARC[1]; // 110°
    const start = p.slashAngle + sweep / 2; // mirrored start: the FAR edge
    const eased = 1 - (1 - 0.5) * (1 - 0.5); // easeOutQuad(0.5) = 0.75
    const spin = start - sweep * eased;     // sweeps BACKWARD (whip-back)
    expect(spin).toBeLessThan(p.slashAngle); // blade has already passed the center going down

    // the cut arc runs from the mirrored start down to the eased blade angle
    const cutArc = fakeCtx.log.findIndex(c =>
      c.type === 'arc' && c.args[0] === 0 && c.args[1] === 0
      && Math.abs(c.args[2] - p.slashRadius) < 1e-9
      && Math.abs(c.args[3] - start) < 1e-9
      && Math.abs(c.args[4] - spin) < 1e-9
    );
    expect(cutArc).toBeGreaterThan(-1);
    // the blade line rotates to the mirrored EASED spin
    expect(fakeCtx.log.some(c => c.type === 'rotate' && Math.abs(c.args[0] - spin) < 1e-9)).toBe(true);
  });
});
