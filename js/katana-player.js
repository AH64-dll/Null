// katana-player.js — Workstream 1 Katana-Zero-style gameplay refactor.
// Replaces the old Player (commented out by another workstream). Top-down game:
// no global gravity. Movement/feel values are PLACEHOLDERs flagged for tuning.

import { ctx, W, H } from './canvas.js';
import { rand, clamp, lerp, rng, effectiveValue } from './utils.js';
import { Particle, SlashTrail, HitSpark, LaserTracer, ExpandingRing, FloatingText, BurstRing, DivideGlyph, ReelTether } from './effects.js';
import { playDash, playGun, playStanceAdd, playStanceMultiply, playStanceSubtract, playStanceRoot, playStanceEquals, playPerfectDodge, playCounterStinger, playHit, playKill, playSlash, playHitConfirm, playSpecial, playDivide, playBlink, playSelect, playBlock } from './audio.js';
import { Camera } from './camera.js';
import { state } from './state.js';
import { hooks } from './hooks.js';
import { CHARACTERS } from '../data/characters.js';

// ── Layout-independent input (2026-08-06 WASD fix) ─────────────────────────
// e.key reports the LETTER (layout-dependent: on AZERTY the physical W key
// reports 'z', so letter-based bindings silently die). e.code reports the
// PHYSICAL key position ('KeyW', 'Space', 'ShiftLeft'...) which is identical
// on every layout. main.js keydown/keyup record BOTH ids in window.keys;
// keyIsDown(k) accepts either, and findActionForKey uses CODE_ALIAS to match
// actions by physical position first. Exported for main.js + tests.
export const CODE_ALIAS = {
  w: 'keyw', a: 'keya', s: 'keys', d: 'keyd',
  q: 'keyq', f: 'keyf', r: 'keyr', e: 'keye', tab: 'tab',
  ' ': 'space', shift: ['shiftleft', 'shiftright'],
};

export function keyIsDown(k) {
  if (!window.keys) return false;
  if (window.keys[k]) return true;
  const al = CODE_ALIAS[k];
  if (!al) return false;
  return (Array.isArray(al) ? al : [al]).some((c) => !!window.keys[c]);
}
window.keyIsDown = keyIsDown;
import { getOperator } from '../data/operators.js';
import { OperatorMissile, OperatorFragment, OperatorPellet, OperatorBlackHole, OperatorHomingBolt, opNearestEnemy } from './operator-projectiles.js';
import { EnemyProjectile } from './enemy-projectile.js';

// 0̸ NaN absorb chaos hook — W7 Task C contract (Task E wires the 1-line call
// at the main.js absorb site; C does NOT edit main.js):
//   charAbsorbMult(value) → selectedChar 'nan': value × rng(0.5, 1.5)  (mean 1.0)
//                          → any other char:       value (identity, no rng drawn)
// rng() ONLY — seed-deterministic (the W7 determinism canary). Unseeded
// randomness is forbidden here: this hook is a sim multiplier, not draw-time
// flavor.
export function charAbsorbMult(value) {
  if (state.selectedChar === 'nan') return value * rand(0.5, 1.5);
  return value;
}

export class KatanaPlayer {
  // ── PLACEHOLDER tuning constants — tune later ──
  // 2026-08-06 BLINK (SPACE) — replaces the removed Z-hop jump. Short-range
  // teleport: instant reposition toward the held movement direction (else the
  // aim), clamped to the arena. FAIL-FAST: if the raw destination lands
  // outside the arena, the blink still executes CLAMPED to the edge but the
  // cooldown is only the 0.5s fail penalty — punishing careless wall blinks
  // without blocking them entirely. No damage, no counter, no perfect-dodge
  // interaction: pure movement. i-frames are the 0.22s blink window; the
  // 0.10s cast is VISUAL ONLY (afterimage at origin + arrival flash) — the
  // teleport itself is instant at call time, so the player is never
  // stationary/vulnerable mid-cast. Fully deterministic: no rng, no Date.now.
  static BLINK_RANGE = 230;      // teleport distance (px)
  static BLINK_CD = 2.2;         // cooldown after a successful blink (s)
  static BLINK_FAIL_CD = 0.5;    // cooldown after an out-of-bounds (clamped) blink (s)
  static BLINK_IFRAME = 0.22;    // i-frames granted by a blink (s)
  static BLINK_CAST = 0.10;      // visual cast/telegraph duration (s); teleport is instant
  static DASH_DIST = 150;        // dash travel distance (px)
  static DASH_TIME = 0.12;       // dash duration (s)
  static DASH_CD = 0.9;          // dash cooldown (s)
  static DASH_IFRAME = 0.18;     // i-frames granted by dash (s)
  static PISTOL_CD = 0.18;       // pistol cooldown (s)
  // 3-step sword combo. Step lock cadence keeps single-target DPS within ±20%
  // of the old 360° swing (28/s): see Task C report DPS table.
  static SWORD_CD = 0.5;         // cooldown (s) after the step-3 finisher
  static STEP_LOCK = 0.5;        // cooldown (s) between steps 1→2, 2→3
  static STEP_DMG = [14, 14, 20];          // base damage per step (value-scaled below)
  // 2026-08-06 sword direction rework: EVERY step is centered on the CURRENT
  // aim — the old step-2 reversal (angle + π) is gone, so the player can
  // direct every swing. Step 1 = forward slash (110°), step 2 = return slash
  // over the SAME arc zone sweeping the opposite rotational direction around
  // the same aim axis (110°), step 3 = wide finisher (230° — deliberately NOT
  // a full 360° spin, so the aim still matters on the finisher). Radians:
  // 110° = 1.91986…, 230° = 4.01425…. STEP_DMG + 0.2·eff scaling is the
  // balance contract and is UNCHANGED.
  static STEP_ARC = [
    (110 * Math.PI) / 180,
    (110 * Math.PI) / 180,
    (230 * Math.PI) / 180,
  ];
  static STEP_HITSTOP = [0.03, 0.05, 0.08]; // hitstop on a landed step
  static WINDUP = 0.08;          // anticipation before active frames (aim-locked)
  static SWING_ACTIVE = 0.18;    // active sweep frames after the windup
  static SWING_DURATION = 0.26;  // WINDUP + SWING_ACTIVE per step
  // The delayed hit resolves when the blade crosses the arc CENTER —
  // WINDUP + SWING_ACTIVE/2 = 0.17s in (mid-sweep), so damage connects
  // exactly when the blade visually reaches the aim axis (see update()).
  static COMBO_TIMEOUT = 0.8;    // combo resets if no step lands within this (s)
  // Aim assist: swing centers within 30° of the raw aim snap to a nearby
  // enemy's angle (see _snapSwingAngle). Pure function of state, no rng.
  static AIM_SNAP_HALF = (30 * Math.PI) / 180;
  static FINISHER_KNOCKBACK = 14; // px push away from the player on finisher hit
  // (2026-08-07: 14px was barely readable vs the 120px slash radius; the +
  // stance's knockback identity needs a real shove. Tests use the constant.)
  static PISTOL_DMG = 14;        // base pistol damage (scaled by effectiveValue)
  static SWORD_DMG = 14;         // step-1/2 base damage — same as the pistol (scaled by effectiveValue)
  static COUNTER_BASE = 45;      // counter base damage
  static COUNTER_SCALE = 0.75;   // counter damage per effectiveValue (Task A spec)
  static COUNTER_TELEPORT_RANGE = 260; // max teleport distance on counter (px)
  static SLASH_RADIUS = 120;     // melee hit radius
  static MOVE_SPEED = 3.4;       // top-down move speed
  static PERFECT_DODGE_WINDOW = 1.2;
  static DASH_NEAR_DIST = 65;    // enemy.size + this = perfect-dodge trigger range
  // φ Phi: golden-angle (137.5°) echo arc offset — draw-only cosmetic (the
  // hit arc in _applySwingHit is untouched). See draw() slashActive block.
  static GOLDEN_ANGLE = (137.5 * Math.PI) / 180;
  static HURT_HITSTOP = 0.04;    // player hurt feedback
  static HURT_SHAKE = 2.5;
  static HURT_FLASH = 0.25;      // red vignette duration
  static REGEN = 0.02;           // HP per (dt*60) tick ≈ 1.2 HP/s @ 60Hz
  static REGEN_SLOPE = 0.006;    // +0.6% of maxHp per second (balance study
                                 // 2026-08-11): flat regen ≈ 0.2–0.5%/s of a
                                 // late-game pool — irrelevant against 50–60%
                                 // hits. Scaled term keeps early game ≈ HEAD
                                 // (+0.5 HP/s @ 85) and makes later pools
                                 // (300+) self-sustaining between waves.
  // ── Wave-7 characters (Task A: √2 Radical + π Pi) ──
  // √2 Radical (rootRamp): consecutive hits on the SAME enemy ramp the
  // damage ×ROOT_RAMP per hit, capped at ROOT_MAX_STACKS; hitting any other
  // enemy or idling ROOT_IDLE seconds resets. Stack math: hit 1 = base
  // ×0.75 × 1.414^0; hit n = ×0.75 × 1.414^(n-1); the cap (×4 stacks = the
  // 4th ramp step) is ×0.75 × 1.414^4 = ×0.75 × 4 = ×3 total.
  static ROOT_BASE = 0.75;
  static ROOT_RAMP = 1.414;
  static ROOT_MAX_STACKS = 4;
  static ROOT_IDLE = 0.8;
  // π Pi (piWheel): a circumference arc spins at PI_WHEEL_REV rev/s at
  // radius 70 + 0.2eff, dealing PI_WHEEL_DMG + 0.15eff per enemy swept, with
  // a PI_WHEEL_CD per-enemy cooldown. The sword is the fallback weapon:
  // ×PI_SWORD_MULT damage with a PI_STEP_LOCK_CHANCE to lock the combo step.
  static PI_WHEEL_REV = 2;
  static PI_WHEEL_RADIUS = 70;
  static PI_WHEEL_RADIUS_SCALE = 0.2;
  static PI_WHEEL_DMG = 10;
  static PI_WHEEL_DMG_SCALE = 0.15;
  static PI_WHEEL_CD = 0.33;
  static PI_WHEEL_HALF_ARC = 0.6;   // angular half-width of the drawn arc
  static PI_SWORD_MULT = 0.85;
  static PI_STEP_LOCK_CHANCE = 0.2;
  // ── OPERATORS stances (2026-08-06 Wave B2) ──
  // Sword deflect (ALL stances): during SWING_ACTIVE frames the blade
  // destroys EnemyProjectiles within SLASH_RADIUS — steps 1-2 destroy 1 per
  // swing, step 3 destroys up to 3 (Katana Zero bullet-deflect identity).
  // The = Equalizer stance adds a PARRY window over the first 180ms of a
  // swing: every EnemyProjectile within 120px is destroyed AND reflected
  // back as a player-owned homing bolt, internal 0.9s cd.
  static PARRY_WINDOW = 0.18;   // parry window from the swing start (s)
  static PARRY_RADIUS = 120;    // parry reflect radius (px)
  static PARRY_CD = 0.9;        // internal parry cooldown (s)
  static PARRY_REFLECT_MULT = 0.5; // reflect bolt damage = projectile.value × this
  static SWAP_CD = 0.35;        // stance swap cooldown (s)
  static OP_SWORD_STEP3_BONUS = 120; // step-3 arc = swordArcDeg + 120 (cap 230°)

  constructor(charId) {
    const charCfg = CHARACTERS[charId] || CHARACTERS['0'];
    this.charCfg = charCfg;
    this.size = 40;
    this.baseSize = 40;
    this.x = W / 2;
    this.y = H / 2;
    this.value = charCfg.startValue || 0;
    this.maxHp = charCfg.maxHp || 85;
    this.hp = this.maxHp;

    // Movement feel (PLACEHOLDER — keep property name `speed` for wasd.test)
    this.speed = KatanaPlayer.MOVE_SPEED;

    // Cooldowns / timers read by other modules
    this.invincible = 0;
    this.perfectDodgeWindow = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    // BLINK (SPACE, 2026-08-06): cooldown + the 0.10s visual cast telegraph.
    // bufferedBlink queues a SPACE press made during another action (sword
    // swing / dash / step lock) — update() executes it the moment no action
    // is active (mirrors bufferedSword). blinkOrigin/blinkDest are the
    // afterimage + arrival-flash positions while the telegraph plays.
    this.blinkCooldown = 0;
    this.blinkCast = 0;
    this.bufferedBlink = false;
    this.blinkOrigin = null;
    this.blinkDest = null;
    this.pistolCooldown = 0;
    // W4 SQUARE (Task E): true while the LMB pistol charge is in progress
    // (main.js mousedown/mouseup own the lifecycle). READ by the main.js
    // auto-fire gate (suppressed while charging) and the move-speed ×0.85
    // below; the charge seconds themselves live on state.pistolCharge.
    this.pistolCharging = false;
    this.swordCooldown = 0;
    this.attackDuration = 0;
    this.bufferedSword = null;
    this.bufferedSwordAge = 0;
    this.killCounter = 0;
    // φ Phi: wired from the character entry (lifestealPct: 0.382). The
    // consume point is _healLifesteal() at each damage-dealt site below.
    this.lifestealPct = charCfg.lifestealPct || 0; // default 0
    this.phaseIntangible = false; // default false
    this.reflectionBudget = 3;    // reflections per dash window (consumed by enemy-projectile.js)

    // Aim + slash visuals
    this.angle = 0;
    this.slashAngle = 0;
    this.slashRadius = KatanaPlayer.SLASH_RADIUS;
    this.slashActive = false;
    this.swingArc = 0; // arc snapshot taken at swing start (OPERATORS)
    this.dashing = false;
    this.dashDir = { x: 0, y: 0 };
    this.nearEnemyDuringDash = null;

    // 3-step combo state
    this.comboStep = 1;
    this.currentStep = 1;
    this.lastSwingTime = 0;
    this.swingHitDone = true;    // no pending delayed hit
    this.swingDuration = KatanaPlayer.SWING_DURATION;

    // Hurt feedback
    this.hurtFlash = 0;

    // Visual trail state (reused by draw())
    this.trail = [];
    this.dashTrail = [];

    // Buffs kept minimal (no relics/skills in this workstream)
    this.dmgBuff = 1;
    this.dmgBuffTimer = 0;
    this.speedBuff = 1;
    this.speedBuffTimer = 0;
    this.shieldHp = 0;
    this.dashHitSet = new Set();

    // ── Wave-2 powerup buff flags (constructor-initialized: a fresh player
    // per run auto-resets all of them; nothing lazy on the player).
    this.integralBuffTimer = 0;   // ∫ Integral: each hit queues a burn DoT
    this.x10BuffTimer = 0;        // ×10 Multiply: damage ×1.4 (absorb side: Task B)
    this.rootBuffTimer = 0;       // √ Extract Root: 4th hit on an enemy ×2.5
    this.divFieldTimer = 0;       // ÷ Divide Field: enemies within 250px ×1.5
    this.limitBuffTimer = 0;      // ∞ Limit: combo freeze (consumed by Task E)
    this.partialHits = 0;         // ∂ Partial Derivative: next 3 attacks add a 50% hit
    this.piBuffTimer = 0;         // π Circumference: all 3 sword steps sweep 360°
    this.burnQueue = [];          // ∫ queued DoT entries {enemy, dps, t}
    this.hitCounts = new Map();   // √ per-enemy hit counters
    // ℤ Integers (intg): per-enemy mod-3 hit counters — every 3rd direct hit
    // on the SAME enemy fires a 110px AoE burst (see _trackIntgHit). Reset on
    // target switch or 0.8s idle (mirrors the √2 root cadence).
    this.intgHits = new Map();    // enemy → hit count (0..2)
    this.intgIdleTimer = 0;       // 0.8s idle → clear the map
    this.intgLastTarget = null;   // last enemy hit (target switch resets)

    // Wave-2 skills
    this.burstCooldown = 0;       // W1 "!" Factorial Burst cooldown (8s)
    this.burstWindup = 0;         // W1 windup timer (aim-locked, dt-based)
    this.burstStartHp = 0;        // W1 hp at windup start (hurt → fires at 50%)
    this.burstAim = 0;            // W1 aim locked at cast time
    this.divideCooldown = 0;      // W2 ÷ Divide & Conquer cooldown (6s)

    // W3 √ Root Reel state (Task D)
    this.reelCooldown = 0;        // W3 Root Reel cooldown (4s)
    this.reelTether = null;       // active tether {x1,y1,x2,y2,t} — drawn by draw()

    // C5 F! Factorial stack state
    this.factStack = 0;           // 0-4 → damage mult [1,2,6,24]
    this.factIdleTimer = 0;       // 2s without a kill resets the stack
    this.lastKillsSeen = 0;       // state.kills delta detector

    // ── Wave-7 character state (Task A; per-player, auto-reset per run) ──
    // √2 Radical ramp: current target + ramp count + idle window.
    this.rootTarget = null;       // enemy the ramp is focused on
    this.rootStacks = 0;          // 0-4 ramp steps applied (0 = first hit)
    this.rootIdleTimer = 0;       // counts down to the 0.8s idle reset
    // π Pi wheel: rotating arc angle + per-enemy last-hit timestamps.
    this.piWheelAngle = 0;        // radians; 2 rev/s
    this.piWheelLastHit = new Map(); // enemy → state.gameTime of last hit

    // ── OPERATORS stances (2026-08-06 Wave B2) ──
    // math-symbol weapon stances: `operators` is the OWNED set (unlock order
    // = data/operators.js ARRAY ORDER — the swap cycle and the HUD indicator
    // rely on it), activeOpIndex points at the live stance.
    this.operators = ['add'];
    this.activeOpIndex = 0;
    this.swapCooldown = 0;        // TAB stance-swap cooldown
    this.parryCd = 0;             // = stance parry internal cooldown
    this.deflectedCount = 0;      // sword-deflect kills this swing (budget by step)
    this.subtractDrainThisVolley = 0; // − lifedrain heals landed this volley (cap 3)
  }

  // ── OPERATORS helpers ─────────────────────────────────────────────────────
  // The active operator config (data/operators.js); unknown/missing ids fall
  // back to the starter stance so a corrupt saved run can never lose the gun.
  activeOperator() {
    return getOperator(this.operators[this.activeOpIndex]) || getOperator('add');
  }

  // TAB / E: cycle the active stance over the OWNED operators (2026-08-07:
  // dir=-1 gives a reverse cycle via the E binding — with 6 stances, forward
  // only meant up to 5 taps to reach = (parry) mid-fight). 0.35s swap
  // cooldown prevents accidental double-swaps; FloatingText shows the symbol.
  swapOperator(dir = 1) {
    if (this.swapCooldown > 0 || this.operators.length < 2) return false;
    this.swapCooldown = KatanaPlayer.SWAP_CD;
    const n = this.operators.length;
    this.activeOpIndex = ((this.activeOpIndex + (dir < 0 ? n - 1 : 1)) % n);
    const op = this.activeOperator();
    state.floatingTexts.push(new FloatingText(
      this.x, this.y - this.size - 30, op.symbol, '#111', 0.8, null, 26
    ));
    if (typeof playSelect === 'function') playSelect();
    return true;
  }

  // Wave-milestone unlock (wave.js startWave): pushes the operator into the
  // owned set (idempotent) and plays the banner. The 'TAB to swap stance'
  // subtitle fires on the FIRST unlock only (wave 3).
  unlockOperator(id) {
    if (this.operators.includes(id)) return false;
    this.operators.push(id);
    const op = getOperator(id);
    if (op) {
      state.floatingTexts.push(new FloatingText(
        W / 2, H / 2 - 80, `${op.symbol} ${op.name.toUpperCase()} UNLOCKED`, '#111', 1.6, null, 24
      ));
      if (typeof playSelect === 'function') playSelect();
      if (this.operators.length === 2) {
        state.floatingTexts.push(new FloatingText(
          W / 2, H / 2 - 45, 'TAB to swap stance', '#555', 1.6, null, 14
        ));
      }
    }
    return true;
  }

  // Per-operator sword arcs: steps 1-2 use swordArcDeg, step 3 widens it by
  // +120° capped at 230° (the default + stance reproduces 110/110/230 exactly).
  _stepArcRad(step) {
    const op = this.activeOperator();
    const deg = step === 3 ? Math.min(op.swordArcDeg + KatanaPlayer.OP_SWORD_STEP3_BONUS, 230) : op.swordArcDeg;
    return (deg * Math.PI) / 180;
  }

  // ÷ split-on-kill / missile fragments: 3 OperatorFragments at 0.4× dmg,
  // deterministic ±0.5 rad offsets around `baseAngle`.
  _spawnDivideFragments(x, y, dmg, baseAngle) {
    for (let i = 0; i < 3; i++) {
      const a = baseAngle + (i - 1) * 0.5;
      state.projectiles.push(new OperatorFragment(x, y, a, dmg * 0.4));
    }
  }

  // Small deterministic spark for a deflected/parried projectile (no rng).
  _spawnDeflectSpark(x, y) {
    const a = Math.atan2(y - this.y, x - this.x);
    for (let i = 0; i < 3; i++) {
      const sa = a + (i - 1) * 0.9;
      state.particles.push(new Particle(
        x, y, Math.cos(sa) * 2.5, Math.sin(sa) * 2.5, 2.5,
        i % 2 === 0 ? '#999' : '#d4a017', 0.25
      ));
    }
  }

  // Sword deflect + = stance parry, called every frame while a swing is in
  // flight (see update()). Deterministic: scans state.projectiles in order,
  // resolves up to the step budget, plays playBlock() per resolve.
  // The = Equalizer parry runs from the PRESS ITSELF (during the windup too)
  // for the first PARRY_WINDOW (0.18s) of the swing, gated by the 0.9s
  // internal cd and by the swing not having resolved yet: it destroys every
  // EnemyProjectile within PARRY_RADIUS and spawns a player-owned
  // OperatorHomingBolt (damage = value × 0.5, aimed at the nearest enemy).
  // The generic deflect (ALL stances) runs during the SWING_ACTIVE frames
  // only, within SLASH_RADIUS: steps 1-2 destroy up to 1 per swing; STEP 3
  // REFLECTS — each destroyed projectile spawns a player-owned
  // OperatorHomingBolt at its position (damage = projectile base value, life
  // 0.6s) aimed at the nearest enemy (the Katana-Zero "send it back" moment).
  // Deflects and reflects share the step-3 budget of 3.
  _deflectProjectiles() {
    const elapsed = this.swingDuration - this.attackDuration;
    const inActive = elapsed >= KatanaPlayer.WINDUP &&
      elapsed < KatanaPlayer.WINDUP + KatanaPlayer.SWING_ACTIVE;

    const op = this.activeOperator();

    // = Equalizer parry window: from the press (elapsed 0) through
    // PARRY_WINDOW, while the swing is unresolved — the full 180ms is real
    // (during the windup too), not clipped to the active frames.
    if (op.id === 'equals' && this.parryCd <= 0 && !this.swingHitDone &&
        elapsed < KatanaPlayer.PARRY_WINDOW) {
      let reflectedAny = false;
      for (const proj of [...state.projectiles]) {
        if (!(proj instanceof EnemyProjectile) || !proj.alive) continue;
        if (Math.hypot(proj.x - this.x, proj.y - this.y) > KatanaPlayer.PARRY_RADIUS) continue;
        proj.alive = false;
        reflectedAny = true;
        this._spawnDeflectSpark(proj.x, proj.y);
        const target = opNearestEnemy(proj.x, proj.y);
        const ang = target
          ? Math.atan2(target.y - proj.y, target.x - proj.x)
          : Math.atan2(-proj.vy, -proj.vx); // no enemy: send it back the way it came
        state.projectiles.push(new OperatorHomingBolt(
          proj.x, proj.y, ang, proj.value * KatanaPlayer.PARRY_REFLECT_MULT
        ));
      }
      if (reflectedAny) {
        this.parryCd = KatanaPlayer.PARRY_CD;
        if (typeof playBlock === 'function') playBlock();
      }
    }

    // Generic deflect (ALL stances): SWING_ACTIVE frames only. Steps 1-2:
    // destroy-only, budget 1. Step 3: reflect — destroy + spawn a
    // player-owned homing bolt at the projectile's position, base damage,
    // 0.6s life. Both count toward the same step-3 budget of 3.
    if (!inActive) return;
    const budget = this.currentStep === 3 ? 3 : 1;
    if (this.deflectedCount >= budget) return;
    for (const proj of [...state.projectiles]) {
      if (this.deflectedCount >= budget) break;
      if (!(proj instanceof EnemyProjectile) || !proj.alive) continue;
      if (Math.hypot(proj.x - this.x, proj.y - this.y) > KatanaPlayer.SLASH_RADIUS) continue;
      proj.alive = false;
      this.deflectedCount++;
      this._spawnDeflectSpark(proj.x, proj.y);
      if (this.currentStep === 3) {
        const target = opNearestEnemy(proj.x, proj.y);
        const ang = target
          ? Math.atan2(target.y - proj.y, target.x - proj.x)
          : Math.atan2(-proj.vy, -proj.vx);
        state.projectiles.push(new OperatorHomingBolt(
          proj.x, proj.y, ang, proj.value, { life: 0.6 }
        ));
      }
      if (typeof playBlock === 'function') playBlock();
    }
  }

  update(dt) {
    this.lastSwingTime += dt;
    // Decay timers
    this.pistolCooldown = Math.max(0, this.pistolCooldown - dt);
    this.swordCooldown = Math.max(0, this.swordCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.blinkCooldown = Math.max(0, this.blinkCooldown - dt);
    this.blinkCast = Math.max(0, this.blinkCast - dt);
    this.invincible = Math.max(0, this.invincible - dt);
    this.perfectDodgeWindow = Math.max(0, this.perfectDodgeWindow - dt);
    this.attackDuration = Math.max(0, this.attackDuration - dt);
    this.burstCooldown = Math.max(0, this.burstCooldown - dt);
    this.divideCooldown = Math.max(0, this.divideCooldown - dt);
    this.reelCooldown = Math.max(0, this.reelCooldown - dt);
    this.integralBuffTimer = Math.max(0, this.integralBuffTimer - dt);
    this.x10BuffTimer = Math.max(0, this.x10BuffTimer - dt);
    this.rootBuffTimer = Math.max(0, this.rootBuffTimer - dt);
    this.divFieldTimer = Math.max(0, this.divFieldTimer - dt);
    this.limitBuffTimer = Math.max(0, this.limitBuffTimer - dt);
    this.piBuffTimer = Math.max(0, this.piBuffTimer - dt);
    this.swapCooldown = Math.max(0, this.swapCooldown - dt);
    this.parryCd = Math.max(0, this.parryCd - dt);

    // Counter window ends when the perfect-dodge window expires — NOT at dash
    // end (the window outlives the 0.12s dash by ~1.08s, so the RMB counter
    // stays alive for the whole 1.2s). E2 (Task E): the reflection budget
    // also resets here — a fresh window always starts with the full 3
    // bounces (enemy-projectile.js consumes it; dash() pre-seeds it, and the
    // close resets it, so a window can never leak budget across dashes).
    if (this.perfectDodgeWindow <= 0) {
      this.nearEnemyDuringDash = null;
      this.reflectionBudget = 3;
    }

    // Buffered sword swing fires when the cooldown clears; age is gameplay
    // time, not wall-clock time, so paused/slow frames remain deterministic.
    if (this.bufferedSword) {
      this.bufferedSwordAge -= dt;
      if (this.swordCooldown <= 0) {
        if (this.bufferedSwordAge >= 0) this._doSwing(this.bufferedSword.angle);
        this.bufferedSword = null;
        this.bufferedSwordAge = 0;
      } else if (this.bufferedSwordAge <= 0) {
        this.bufferedSword = null;
        this.bufferedSwordAge = 0;
      }
    }

    // Powerup buff decay
    if (this.dmgBuffTimer > 0) {
      this.dmgBuffTimer -= dt;
      if (this.dmgBuffTimer <= 0) {
        this.dmgBuffTimer = 0;
        this.dmgBuff = 1;
      }
    }
    if (this.speedBuffTimer > 0) {
      this.speedBuffTimer -= dt;
      if (this.speedBuffTimer <= 0) {
        this.speedBuffTimer = 0;
        this.speedBuff = 1;
      }
    }
    if (this.charCfg && this.charCfg.phasing && this.dashTimer <= 0) {
      this.phaseIntangible = false;
    }

    // ∫ Integral burn DoT ticks (dt-based; 'burn' source — Task B suppresses
    // prime-combo advance and fraction splits for it, like 'bomb').
    for (let i = this.burnQueue.length - 1; i >= 0; i--) {
      const b = this.burnQueue[i];
      if (!b.enemy || b.enemy.dead) { this.burnQueue.splice(i, 1); continue; }
      b.t -= dt;
      if (b.t <= 0) { this.burnQueue.splice(i, 1); continue; }
      b.enemy.takeDamage(b.dps * dt, this, 'burn');
    }

    // C5 F! Factorial: stack on kills (state.kills delta), reset after 2s idle.
    if (this.charCfg && this.charCfg.factorial) {
      const killsNow = state.kills || 0;
      if (killsNow !== this.lastKillsSeen) {
        this.lastKillsSeen = killsNow;
        this.factIdleTimer = 2;
        if (this.factStack < 4) {
          this.factStack++;
          state.floatingTexts.push(new FloatingText(
            this.x, this.y - this.size - 30,
            `${this.factStack}! = ${[1, 2, 6, 24][this.factStack - 1]}×`,
            '#333', 1.0, null, 16
          ));
        }
      } else if (this.factStack > 0) {
        this.factIdleTimer -= dt;
        if (this.factIdleTimer <= 0) this.factStack = 0;
      }
    }

    // √2 Radical: 0.8s without a hit resets the ramp (target + stacks).
    if (this.charCfg && this.charCfg.rootRamp && this.rootTarget) {
      this.rootIdleTimer -= dt;
      if (this.rootIdleTimer <= 0) {
        this.rootTarget = null;
        this.rootStacks = 0;
      }
    }

    // π Pi: the rotating circumference arc sweeps enemies every frame.
    if (this.charCfg && this.charCfg.piWheel) this._updatePiWheel(dt);

    // ℤ Integers: 0.8s idle clears the per-enemy mod-3 hit counters.
    if (this.intgIdleTimer > 0) {
      this.intgIdleTimer -= dt;
      if (this.intgIdleTimer <= 0) {
        this.intgIdleTimer = 0;
        this.intgHits.clear();
        this.intgLastTarget = null;
      }
    }

    // e Euler: value compounds at e/100 per second. EXACT formula:
    //   value += value × (e/100) × dt   (e = Math.E ≈ 2.71828 → 0.0271828/s)
    // The spec's "~1.718%/s" is loose prose for the slow-start economy — the
    // e/100 formula is authoritative (1s tick from 100 → 102.7182…). Pure dt
    // math, zero rng: seed-deterministic by construction. With absorbMult 0.6
    // (data/characters.js, Task A) early game trails Zero; the compound curve
    // overtakes it late (≈2× Zero's by spec §III).
    if (state.selectedChar === 'euler') {
      this.value += this.value * (Math.E / 100) * dt;
    }

    // BLINK buffering (2026-08-06): a SPACE press queued during another
    // action (sword swing, step lock, dash) executes here the moment no
    // action is active — exactly like bufferedSword above. The queued blink
    // never expires and is idempotent (re-pressing SPACE while buffered just
    // re-sets the flag). Deterministic: pure timer/flag math, no rng.
    if (this.bufferedBlink &&
        this.swordCooldown <= 0 && this.attackDuration <= 0 &&
        this.dashTimer <= 0 && !this.dashing) {
      this.bufferedBlink = false;
      this._startBlink();
    }

    // Dash movement
    if (this.dashTimer > 0) {
      const dashSpd = KatanaPlayer.DASH_DIST / KatanaPlayer.DASH_TIME;
      this.x += this.dashDir.x * dashSpd * dt;
      this.y += this.dashDir.y * dashSpd * dt;
      this.dashTimer -= dt;
      this.invincible = Math.max(this.invincible, KatanaPlayer.DASH_IFRAME);
      this.dashTrail.push({ x: this.x, y: this.y, alpha: 0.6, size: rand(0.85, 1.05) });
      if (this.dashTimer <= 0) {
        this.dashing = false;
        // nearEnemyDuringDash survives the dash end: the counter window
        // (perfectDodgeWindow) decides when it clears (see above).
      }
    } else {
      // WASD movement (identical semantics to old Player for wasd.test)
      this.dashing = false;
      const kb = (window.keyBindings) || {};
      const moveUp = kb.moveUp || ['w', 'arrowup'];
      const moveDown = kb.moveDown || ['s', 'arrowdown'];
      const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
      const moveRight = kb.moveRight || ['d', 'arrowright'];
      let dx = 0, dy = 0;
      if (moveUp.some(k => keyIsDown(k))) dy = -1;
      if (moveDown.some(k => keyIsDown(k))) dy = 1;
      if (moveLeft.some(k => keyIsDown(k))) dx = -1;
      if (moveRight.some(k => keyIsDown(k))) dx = 1;
      if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }
      // W4 SQUARE (Task E): move speed ×0.85 while the LMB charge is held —
      // the cost of carrying a charge; released (or cancelled) instantly
      // restores full speed. Deterministic — no rng.
      const chargeSlow = this.pistolCharging ? 0.85 : 1;
      this.x += dx * this.speed * (this.speedBuff || 1) * chargeSlow * dt * 60;
      this.y += dy * this.speed * (this.speedBuff || 1) * chargeSlow * dt * 60;
    }

    // Clamp to arena
    this.x = clamp(this.x, this.size / 2, W - this.size / 2);
    this.y = clamp(this.y, this.size / 2, H - this.size / 2);

    // Delayed swing hit: damage lands when the blade crosses the arc CENTER —
    // mid-sweep, WINDUP + SWING_ACTIVE/2 = 0.17s into the swing, so the hit
    // connects exactly when the blade visually reaches the aim axis (the
    // single-instant wedge test in _applySwingHit fires once, no sweeping
    // hitbox). No attackDuration guard: a large dt may decay the whole swing
    // in one frame, and the pending hit must still resolve — at the end of
    // the swing at latest.
    if (!this.swingHitDone) {
      const elapsed = this.swingDuration - this.attackDuration;
      if (elapsed >= KatanaPlayer.WINDUP + KatanaPlayer.SWING_ACTIVE / 2) {
        this._applySwingHit();
        this.swingHitDone = true;
      }
    }

    // OPERATORS sword deflect/parry (2026-08-06): during the SWING_ACTIVE
    // frames the blade destroys EnemyProjectiles within SLASH_RADIUS (steps
    // 1-2: 1 per swing, step 3: up to 3); the = stance adds a 180ms parry
    // window at the swing start that reflects everything within 120px.
    // Purely projectile-side — it never touches the mid-sweep hit resolution
    // above or the enemy wedge test in _applySwingHit.
    if (this.slashActive && this.attackDuration > 0) {
      this._deflectProjectiles();
    }

    // W1 "!" Factorial Burst windup: fires on expiry; if the player took
    // damage during the windup it fires at 50% (no cancel).
    if (this.burstWindup > 0) {
      this.burstWindup -= dt;
      if (this.burstWindup <= 0) {
        this.burstWindup = 0;
        this._fireBurst(this.hp < this.burstStartHp);
      }
    }

    // Natural HP regen — dt-normalized; frozen during hitstop / counter
    // slow-mo and while UNDEFINED BLEED is active (state.permanentShrink —
    // set by main.js Task E at wave ≥ 80, reset in initGame).
    if (this.hp < this.maxHp && state.hitstop <= 0 && state.perfectDodgeTimeDilation <= 0 && !state.permanentShrink) {
      this.hp = Math.min(this.maxHp, this.hp + (KatanaPlayer.REGEN + this.maxHp * KatanaPlayer.REGEN_SLOPE) * dt * 60);
    }

    // Aim toward mouse when not dashing; locked during a swing windup so the
    // arc direction is a commitment (the burst windup locks its cast aim too).
    // The lock spans exactly the windup (elapsed < WINDUP ⟺ attackDuration >
    // SWING_DURATION - WINDUP): once the blade starts sweeping, slashAngle is
    // already fixed, so the aim is free to track the mouse for the next
    // swing. dt-independent — a huge dt that decays the whole swing in one
    // frame also resolves the pending hit (above) and releases the lock.
    if (!this.dashing) {
      if (this.burstWindup > 0) {
        this.angle = this.burstAim;
      } else {
        const windupLock = !this.swingHitDone &&
          this.attackDuration > KatanaPlayer.SWING_DURATION - KatanaPlayer.WINDUP;
        if (windupLock) {
          this.angle = this.slashAngle;
        } else {
          this.angle = Math.atan2(
            (window.mouseY || H / 2) - this.y,
            (window.mouseX || W / 2) - this.x
          );
        }
      }
    }

    // Value-based size growth — value contribution to the hitbox is capped
    this.size = this.baseSize + Math.min(this.value * 0.3, 60);

    // Slash visual active flag
    this.slashActive = this.attackDuration > 0;

    // Fade dash trail
    this.dashTrail = this.dashTrail.filter(g => { g.alpha -= dt * 3.5; return g.alpha > 0; });

    // W3 √ Root Reel tether ages out (~0.3s life, then the draw no-ops)
    if (this.reelTether) {
      this.reelTether.t -= dt;
      if (this.reelTether.t <= 0) this.reelTether = null;
    }

    // Feedback timers
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
  }

  // ── Combat ──────────────────────────────────────────────────────────────

  // Shared damage multiplier for the 3 katana-player damage sites (pistol,
  // sword, counter). Task E mirrors it at the dash-contact site in main.js.
  // `enemy` is optional: only the per-enemy buffs (√ root, ÷ field) use it.
  _damageMult(enemy) {
    let mult = (this.dmgBuff || 1) * (this.charCfg && this.charCfg.doubleDmg ? 2 : 1);
    if (this.charCfg && this.charCfg.eternalCombo) {
      mult *= 1 + Math.min(state.combo, 50) * 0.01;
    }
    if (this.charCfg && this.charCfg.factorial) {
      // factStack 0→1×, 1→1!, 2→2!, 3→6, 4→24 (cap)
      mult *= [1, 1, 2, 6, 24][this.factStack] || 1;
    }
    if (this.charCfg && this.charCfg.intgMod3) {
      // ℤ Integers: base damage ×0.9
      mult *= 0.9;
    }
    // 0̸ NaN: chaos damage roll ×rng(0.4–1.8) — mean 1.1 (range midpoint).
    // Formula: 0.4 + rng() × 1.4. rng() ONLY (seed-deterministic — the W7
    // determinism canary); unseeded randomness is forbidden in sim multipliers.
    // Applied on every char damage site (pistol, sword, counter) exactly like
    // the 'inf'/'fact' mults above — one rng draw per hit target.
    if (state.selectedChar === 'nan') {
      mult *= rand(0.4, 1.8);
    }
    if (this.x10BuffTimer > 0) mult *= 1.4;
    // √2 Radical: base ×0.75, and consecutive hits on the SAME enemy ramp
    // ×1.414 per hit (cap ×4 stacks = ×0.75 × 1.414⁴ = ×3 total). The first
    // hit on an enemy uses stack 0 (×0.75 × 1); hitting ANY other enemy
    // resets the target and the stack. The idle reset lives in update().
    if (this.charCfg && this.charCfg.rootRamp) {
      mult *= KatanaPlayer.ROOT_BASE;
      if (enemy && !enemy.dead) {
        this.rootIdleTimer = KatanaPlayer.ROOT_IDLE;
        if (this.rootTarget !== enemy) {
          this.rootTarget = enemy;
          this.rootStacks = 0;
        }
        mult *= Math.pow(KatanaPlayer.ROOT_RAMP, this.rootStacks);
        this.rootStacks = Math.min(this.rootStacks + 1, KatanaPlayer.ROOT_MAX_STACKS);
      }
    }
    if (enemy && !enemy.dead) {
      if (this.divFieldTimer > 0 && Math.hypot(enemy.x - this.x, enemy.y - this.y) < 250) {
        mult *= 1.5;
      }
      if (this.rootBuffTimer > 0) {
        const n = (this.hitCounts.get(enemy) || 0) + 1;
        this.hitCounts.set(enemy, n >= 4 ? 0 : n);
        if (n >= 4) mult *= 2.5;
      }
    }
    return mult;
  }

  // 0̸ NaN: cooldown chaos ×rng(0.7–1.3) — mean 1.0 (range midpoint).
  // Formula: 0.7 + rng() × 0.6. Applied at the sword/pistol cooldown SET
  // sites (scale the value at set-time); dash keeps its base cooldown.
  // rng() ONLY (seed-deterministic); identity for every other char so the
  // exact base-cooldown assertions elsewhere stay exact.
  _chaosCooldown(base) {
    if (state.selectedChar === 'nan') return base * rand(0.7, 1.3);
    return base;
  }

  // ∫ Integral: queue a 3s burn DoT at 10% of the hit's damage.
  _queueBurn(enemy, dmg) {
    if (this.integralBuffTimer > 0 && enemy && !enemy.dead) {
      this.burnQueue.push({ enemy, dps: dmg * 0.1, t: 3 });
    }
  }

  // ℤ Integers: per-enemy mod-3 hit counter — every 3rd direct hit on the
  // SAME enemy fires the 110px AoE burst. Target switch or 0.8s idle resets
  // (mirrors the √2 root cadence). Called only from the direct weapon sites
  // (sword/pistol/counter) — burst/DoT/skill damage never re-arms the
  // counter, so bursts can never chain into bursts.
  _trackIntgHit(enemy) {
    if (!(this.charCfg && this.charCfg.intgMod3)) return;
    if (enemy.dead) return;
    if (this.intgLastTarget && this.intgLastTarget !== enemy) {
      this.intgHits.clear();
    }
    this.intgLastTarget = enemy;
    this.intgIdleTimer = 0.8;
    const n = (this.intgHits.get(enemy) || 0) + 1;
    if (n >= 3) {
      this.intgHits.set(enemy, 0);
      this._applyMod3Burst(enemy);
    } else {
      this.intgHits.set(enemy, n);
    }
  }

  // ℤ Integers mod-3 burst: 110px AoE at the target — 0.25× the target's
  // maxHp, capped at 60 + 0.4×effectiveValue — damaging OTHER enemies from
  // the pre-burst snapshot (never the target, never mid-loop spawn mutation).
  // Deterministic: no rng, no Date.now. The `≡ 0 (mod 3)` pop is a plain
  // FloatingText (textScale-aware via FloatingText).
  _applyMod3Burst(target) {
    const eff = effectiveValue(this.value);
    const dmg = Math.min(0.25 * target.maxHp, 60 + 0.4 * eff);
    for (const e of [...state.enemies]) {
      if (e.dead || e === target) continue;
      if (Math.hypot(e.x - target.x, e.y - target.y) < 110 + (e.size || 10) * 0.5) {
        e.takeDamage(dmg, this, 'mod3');
        this._healLifesteal(dmg);
      }
    }
    state.particles.push(new ExpandingRing(target.x, target.y, '#d4a017'));
    state.floatingTexts.push(new FloatingText(
      target.x, target.y - (target.size || 10) - 25,
      '≡ 0 (mod 3)', '#d4a017', 0.9, null, 18
    ));
  }

  // φ Phi: lifesteal consume point — heals `lifestealPct` (0.382 for φ) of
  // the damage dealt, capped at maxHp. No-op for every other character
  // (lifestealPct defaults to 0 in the constructor). The existing per-kill
  // heal in enemy.js die() (maxHp × lifestealPct) is untouched.
  _healLifesteal(dmg) {
    if (this.lifestealPct > 0 && dmg > 0 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + dmg * this.lifestealPct);
    }
  }

  shootPistol(angle) {
    // W4 SQUARE (Task E): a plain tap is a tier-1 shot — the charged path is
    // the single implementation (chargeSec 0 → tier 1, byte-identical rng
    // stream to the pre-W7 behavior: 4 muzzle draws, then _damageMult per
    // hit).
    return this.fireChargedPistol(angle, 0);
  }

  // W4 SQUARE (Task E): the charged pistol — one hitscan on release, damage
  // scaled by the charge tier. Tiers: < 0.3s → ×1 (tap), 0.3–0.6s → ×2,
  // ≥ 0.6s → ×4 (charge seconds cap at 1.0 in main.js — full charge).
  // Tiers 2+ PENETRATE: the hitscan hits every enemy along the line (sorted
  // by distance, beam drawn to the farthest hit); the beam is thicker
  // (3/6/9px). Per-hit effects mirror the tap path (lifesteal, intg, burn,
  // partial, finisher); the shared _damageMult applies per enemy so char
  // mults/chaos hold. Muzzle draws are identical for every tier (4), so the
  // rng stream stays deterministic per shot. Dash does NOT cancel the charge
  // (the release still fires — dash-cancel disabled per W7 spec).
  fireChargedPistol(angle, chargeSec) {
    if (this.perfectDodgeWindow > 0) {
      if (this.executeCounter(angle)) return true;
    }
    if (this.pistolCooldown > 0) return false;
    // OPERATORS (2026-08-06): the active stance owns the gun — its rechargeS
    // replaces the pistol cooldown (the NaN chaos-cooldown wrapper is kept).
    // For the default + stance rechargeS === PISTOL_CD, so this is identical.
    const op = this.activeOperator();
    this.pistolCooldown = this._chaosCooldown(op.rechargeS);

    const tier = chargeSec >= 0.6 ? 4 : chargeSec >= 0.3 ? 2 : 1;

    // W5 ≠ Mismatch (Task D): an armed nextShotUnequal flag (counter kill)
    // is consumed the moment the shot fires — hit or miss — and the primary
    // hit ignores shields + imaginary mid-phase intangibility. Projectile
    // stances carry it through the shared volley context below.
    const ignoreShield = !!state.nextShotUnequal;
    state.nextShotUnequal = false;

    const muzzleLen = this.size * 0.3;
    const muzzleX = this.x + Math.cos(angle) * muzzleLen;
    const muzzleY = this.y + Math.sin(angle) * muzzleLen;

    // muzzle flash (gold — 2026-08-07 palette sweep; the player's action
    // language is ledger-gold, cyan is reserved for enemy/foreign effects)
    for (let i = 0; i < 4; i++) {
      const a = angle + rand(-0.3, 0.3);
      state.particles.push(new Particle(
        muzzleX, muzzleY,
        Math.cos(a) * rand(4, 8), Math.sin(a) * rand(4, 8),
        rand(2, 5), '#d4a017', rand(0.1, 0.3)
      ));
    }

    // 2026-08-07: per-stance signature SFX instead of the shared playGun —
    // each operator stance now reads as its own weapon.
    if (typeof playStanceAdd === 'function') {
      const p = op.gunType;
      if (p === 'beam') playStanceAdd();
      else if (p === 'missiles' || p === 'missile') playStanceMultiply();
      else if (p === 'pellets') playStanceSubtract();
      else if (p === 'blackhole') playStanceRoot();
      else if (p === 'homing') playStanceEquals();
      else playGun();
    } else {
      playGun();
    }
    Camera.kick(2, angle + Math.PI); // recoil pushes against the shot direction

    // ── OPERATORS dispatch ──────────────────────────────────────────────────
    // beam (add): the existing hitscan path — byte-identical for the default
    // stance (op.dmgMult 1.0 folds in as identity).
    if (op.gunType === 'beam') {
      // hitscan along angle: collect EVERY enemy on the line (tier 1 keeps
      // the classic nearest-only behavior; tiers 2+ penetrate the full line).
      const range = 600;
      const hits = [];
      for (const enemy of state.enemies) {
        if (enemy.dead) continue;
        const dx = enemy.x - muzzleX;
        const dy = enemy.y - muzzleY;
        const proj = dx * Math.cos(angle) + dy * Math.sin(angle);
        if (proj > 0 && proj < range) {
          const perp = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
          // Hit corridor (GoCombat 2026-08-11): the tap (tier 1) corridor
          // widened from 0.6·size+6 to 1.2·size+8 — the old ±21-24px
          // needle forced a through-the-center aim at the 400-600px range
          // where enemies live before converging, and organic tap fire
          // landed ZERO hits in browser repro (user complaint: "enemies are
          // not dying"). The tap is single-hit (hits.slice(0,1)), so this is
          // pure aim forgiveness: DPS-per-hit, tier math, and the rng stream
          // are untouched. CHARGED tiers (2+) keep the validated 0.6·size+6
          // corridor — they PENETRATE every enemy on the line, so widening
          // them would silently amplify swarm damage (a balance change the
          // aim-feel fix must not ride on; Judge challenge 2026-08-11).
          const corridor = tier === 1 ? enemy.size * 1.2 + 8 : enemy.size * 0.6 + 6;
          if (perp < corridor) hits.push({ enemy, proj });
        }
      }
      hits.sort((a, b) => a.proj - b.proj);
      const lineHits = tier >= 2 ? hits : hits.slice(0, 1);
      const farthest = lineHits.length ? lineHits[lineHits.length - 1].enemy : null;

      const beamEndX = farthest ? farthest.x : muzzleX + Math.cos(angle) * range;
      const beamEndY = farthest ? farthest.y : muzzleY + Math.sin(angle) * range;
      // W4 (Task E): beam thickness by tier — 3 (tap) / 6 (×2) / 9 (×4).
      const beamWidth = tier === 1 ? 3 : tier === 2 ? 6 : 9;
      state.particles.push(new LaserTracer(muzzleX, muzzleY, beamEndX, beamEndY, '#d4a017', beamWidth));

      let landedAny = false;
      let partialApplied = false;
      for (const { enemy } of lineHits) {
        const dmg = op.dmgMult * (KatanaPlayer.PISTOL_DMG + effectiveValue(this.value) * 0.3) * this._damageMult(enemy) * tier;
        const landed = enemy.takeDamage(dmg, this, 'pistol', ignoreShield);
        if (landed !== false) {
          landedAny = true;
          this._healLifesteal(dmg);
          this._trackIntgHit(enemy);
        }
        this._queueBurn(enemy, dmg);
        if (!partialApplied && this.partialHits > 0) {
          enemy.takeDamage(dmg * 0.5, this);
          this.partialHits--;
          partialApplied = true;
        }
        if (enemy.dead) {
          this.killCounter++;
          this.spawnKillFinisher(enemy.x, enemy.y);
        }
      }
      if (landedAny) playHit();
      return true;
    }

    // Non-beam stances: base volley damage = op.dmgMult × pistol base × tier;
    // _damageMult applies PER ENEMY HIT inside each projectile class (exactly
    // like the beam loop above). The shared `volley` context carries the
    // ignoreShield flag and the one-∂-per-volley partial second hit.
    const baseDmg = op.dmgMult * (KatanaPlayer.PISTOL_DMG + effectiveValue(this.value) * 0.3) * tier;
    const volley = { partialApplied: false, ignoreShield };

    // missiles (multiply: 5 homing) / missile (divide: 1 straight, splits).
    if (op.gunType === 'missiles' || op.gunType === 'missile') {
      const n = op.spellsPerCast;
      // spreadDeg is a HALF-WIDTH (design: ±8° / ±5.7°): the outer projectiles
      // sit at exactly ±spreadRad, the rest fan evenly between them.
      const spreadRad = (op.spreadDeg * Math.PI) / 180;
      for (let i = 0; i < n; i++) {
        // deterministic formation: (i − (n−1)/2) / ((n−1)/2) · spreadRad → the
        // volley spans exactly ±spreadRad around the aim.
        const off = n > 1 ? (i - (n - 1) / 2) / Math.max(1, (n - 1) / 2) * spreadRad : 0;
        state.projectiles.push(new OperatorMissile(muzzleX, muzzleY, angle + off, baseDmg, {
          homing: op.gunType === 'missiles', // multiply acquires + steers
          split: op.gunType === 'missile',   // divide explodes into 3 fragments
          life: op.gunType === 'missiles' ? 1.5 : 1.2,
          maxTravel: op.gunType === 'missile' ? 600 : 0,
          symbol: op.symbol,
          volley,
        }));
      }
      return true;
    }

    // pellets (subtract: 5 lifedrain pellets, ±5.7° half-width cone).
    if (op.gunType === 'pellets') {
      this.subtractDrainThisVolley = 0; // fresh volley → fresh 3-heal cap
      const n = op.spellsPerCast;
      const spreadRad = (op.spreadDeg * Math.PI) / 180;
      for (let i = 0; i < n; i++) {
        // Same half-width formation as the missiles: outer pellets at exactly
        // ±spreadRad, the rest fan evenly between them.
        const off = n > 1 ? (i - (n - 1) / 2) / Math.max(1, (n - 1) / 2) * spreadRad : 0;
        state.projectiles.push(new OperatorPellet(muzzleX, muzzleY, angle + off, baseDmg, { volley }));
      }
      return true;
    }

    // blackhole (root): gravity well at the TRUE aim point — (window.mouseX,
    // window.mouseY) when both are numbers, else the 320px-along-the-aim-ray
    // fallback (tests / non-mouse inputs). Always arena-clamped to 40..W-40 /
    // 40..H-40 so the well never spawns half-off-screen.
    if (op.gunType === 'blackhole') {
      let bx, by;
      if (typeof window.mouseX === 'number' && typeof window.mouseY === 'number') {
        bx = window.mouseX;
        by = window.mouseY;
      } else {
        const bhDist = 320;
        bx = this.x + Math.cos(angle) * bhDist;
        by = this.y + Math.sin(angle) * bhDist;
      }
      bx = clamp(bx, 40, W - 40);
      by = clamp(by, 40, H - 40);
      state.projectiles.push(new OperatorBlackHole(bx, by));
      return true;
    }

    // homing (equals): nearest-enemy seeking bolt.
    if (op.gunType === 'homing') {
      state.projectiles.push(new OperatorHomingBolt(muzzleX, muzzleY, angle, baseDmg, { volley }));
      return true;
    }

    return true;
  }

  // R2 ROUND UP (Task E): the cash-out — a 200px burst at the player dealing
  // 40 + 0.3×effectiveValue (base) to every enemy inside, scaled per-enemy
  // by the shared _damageMult (char mults / chaos hold, exactly like the
  // pistol). The +20 heal + 'ROUND UP +20 HP' text is the SHARED milestone
  // path (main.js _applyRoundUpHeal — the combo-25 Set guard fires it once,
  // so the cashout can never double-heal); the internal 8s cd is set by
  // main.js. PURE: no rng here — deterministic per rng() stream.
  roundUpCashout() {
    const dmg = 40 + 0.3 * effectiveValue(this.value);
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < 200 + (e.size || 10) * 0.5) {
        e.takeDamage(dmg * this._damageMult(e), this, 'roundup');
      }
    }
    state.particles.push(new ExpandingRing(this.x, this.y, '#111'));
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 40, 'ROUND UP!', '#111', 1.2, null, 24, true));
  }

  swingSword(angle) {
    if (this.perfectDodgeWindow > 0 && this.nearEnemyDuringDash && !this.nearEnemyDuringDash.dead) {
      if (this.executeCounter(angle)) return true;
    }
    if (this.swordCooldown > 0) {
      this.bufferedSword = { angle };
      this.bufferedSwordAge = Math.max(0.3, this.swordCooldown);
      return false;
    }
    return this._doSwing(angle);
  }

  _doSwing(angle) {
    // Combo timeout is tracked in gameplay seconds by update(), not wall time.
    if (this.lastSwingTime > KatanaPlayer.COMBO_TIMEOUT) this.comboStep = 1;
    const step = this.comboStep;
    // 2026-08-06 direction control: EVERY step is centered on the CURRENT
    // aim (optionally snapped to a nearby enemy by _snapSwingAngle). The old
    // step-2 reversal (angle + π) is gone — step 2 is a return slash over the
    // SAME arc zone, sweeping the opposite rotational direction around the
    // same aim axis. Step 3 stays a wide (230°) finisher, not a spin.
    const center = this._snapSwingAngle(angle);
    this.currentStep = step;
    this.comboStep = step; // current step until the hit resolves
    this.swordCooldown = this._chaosCooldown(step === 3 ? KatanaPlayer.SWORD_CD : KatanaPlayer.STEP_LOCK);
    this.swingDuration = KatanaPlayer.SWING_DURATION;
    this.attackDuration = this.swingDuration;
    this.slashAngle = center;
    this.slashActive = true;
    this.swingHitDone = false;
    this.lastSwingTime = 0;
    // OPERATORS: fresh deflect budget per swing (steps 1-2: 1, step 3: 3).
    this.deflectedCount = 0;

    // OPERATORS (2026-08-06 review): SNAPSHOT the swing arc at swing start —
    // draw() and _applySwingHit read this.swingArc, so TAB-ing to another
    // stance mid-swing cannot retroactively change the drawn arc or the hit
    // wedge. (Fallback to _stepArcRad for pre-snapshot state in old saves.)
    this.swingArc = this._stepArcRad(step);

    if (typeof playSlash === 'function') playSlash();
    else playHitConfirm(1);

    // The single animated sweep trail tracing this step's arc (one per swing,
    // 0.3s life — the only trail particle; the draw() cut arc + blade line
    // are drawn on top of it). The arc comes from the ACTIVE OPERATOR stance
    // (default + = 110°/110°/230°; the step-3 widening is +120° capped 230°).
    // Step 2 sweeps the OPPOSITE rotational direction (whip-back): the trail
    // mirrors around the aim axis via the SlashTrail `reverse` option.
    state.particles.push(new SlashTrail(
      this.x, this.y, center, this.slashRadius,
      this._stepArcRad(step),
      step === 3 ? '#ffd700' : '#d4a017', 0.3,
      { reverse: step === 2 }
    ));
    return true;
  }

  // 2026-08-06 aim assist (optional, deterministic): if an enemy is within
  // SLASH_RADIUS + enemy.size*0.5 of the player AND within 30° of the raw aim
  // angle, the swing center snaps to that enemy's angle — the nearest-to-aim
  // enemy wins. Pure function of state: zero rng, zero Date.now, so the
  // seeded rng stream is untouched. Used by _doSwing ONLY (the perfect-dodge
  // counter executeCounter tracks its own target and is NOT snapped).
  _snapSwingAngle(angle) {
    let snapped = null;
    let bestDiff = KatanaPlayer.AIM_SNAP_HALF;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d >= KatanaPlayer.SLASH_RADIUS + (enemy.size || 0) * 0.5) continue;
      const ang = Math.atan2(enemy.y - this.y, enemy.x - this.x);
      let diff = Math.abs(ang - angle) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < bestDiff) { bestDiff = diff; snapped = ang; }
    }
    return snapped === null ? angle : snapped;
  }

  _applySwingHit() {
    const step = this.currentStep || 1;
    const r = this.slashRadius;
    // π Pi (Task A): the sword is the fallback weapon — ×0.85 damage, and a
    // 20% step-lock: the swing locks up entirely (no damage, the combo does
    // NOT advance; the wheel stays the weapon). One rng() draw per swing.
    const piWheel = !!(this.charCfg && this.charCfg.piWheel);
    if (piWheel && rng() < KatanaPlayer.PI_STEP_LOCK_CHANCE) {
      return false;
    }
    // π Circumference: while the buff is up, every step sweeps the full 360°.
    // Otherwise the arc comes from the SNAPSHOT taken at swing start
    // (this.swingArc — set by _doSwing; fallback for pre-snapshot state). A
    // mid-swing TAB swap cannot retroactively change the hit wedge. Default +
    // = 110°/110°/230° — byte-identical to the old STEP_ARC table.
    const sweep = this.piBuffTimer > 0 ? Math.PI * 2 : (this.swingArc || this._stepArcRad(step));
    const center = this.slashAngle;
    const baseDmg = KatanaPlayer.STEP_DMG[step - 1] + effectiveValue(this.value) * 0.2;
    const op = this.activeOperator();
    let hit = false;
    let killedAny = false;
    for (const enemy of [...state.enemies]) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < r + enemy.size * 0.5) {
        const ang = Math.atan2(enemy.y - this.y, enemy.x - this.x);
        let diff = Math.abs(ang - center) % (Math.PI * 2);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        // π Circumference (piBuffTimer) sweeps the full 2π and hits
        // everything; otherwise the single-instant wedge is ±sweep/2 around
        // the center — step 1/2: ±55° (110° arc), step 3: ±115° (230°
        // finisher — wide, but NOT the full circle).
        if (sweep >= Math.PI * 2 || diff <= sweep / 2) {
          const dmg = baseDmg * this._damageMult(enemy) * (piWheel ? KatanaPlayer.PI_SWORD_MULT : 1);
          const landed = enemy.takeDamage(dmg, this, 'melee');
          if (landed !== false) {
            hit = true;
            state.particles.push(new HitSpark(enemy.x, enemy.y, dmg, step === 3 ? '#ffd700' : '#d4a017', step === 3 ? 1.6 : 1));
            this._queueBurn(enemy, dmg);
            // ℤ mod-3 counter + φ lifesteal (primary hit only; the ∂ partial
            // second hit below never re-arms the counter or double-heals).
            this._healLifesteal(dmg);
            this._trackIntgHit(enemy);
            // ∂ Partial Derivative: this attack also applies a 50% second hit
            if (this.partialHits > 0) {
              enemy.takeDamage(dmg * 0.5, this);
            }
            // ── OPERATORS per-stance sword effects ──
            // + Adder: knockback on steps 1-2 (FINISHER_KNOCKBACK-style push;
            // step 3 already pushes for every stance below, so it never
            // double-pushes). − Subtractor: pull 20px toward the player.
            // √ Radix: small 30px pull (cosmetic, no resist check — decision
            // from Wave B2 design).
            if (op.id === 'add' && step !== 3 && !enemy.dead) {
              enemy.x += Math.cos(ang) * KatanaPlayer.FINISHER_KNOCKBACK;
              enemy.y += Math.sin(ang) * KatanaPlayer.FINISHER_KNOCKBACK;
            } else if (op.id === 'subtract' && !enemy.dead) {
              const pa = Math.atan2(this.y - enemy.y, this.x - enemy.x);
              enemy.x += Math.cos(pa) * 20;
              enemy.y += Math.sin(pa) * 20;
            } else if (op.id === 'root' && !enemy.dead) {
              const pa = Math.atan2(this.y - enemy.y, this.x - enemy.x);
              enemy.x += Math.cos(pa) * 30;
              enemy.y += Math.sin(pa) * 30;
            }
            // The step-3 finisher push stays for every stance (existing behavior).
            if (step === 3 && !enemy.dead) {
              enemy.x += Math.cos(ang) * KatanaPlayer.FINISHER_KNOCKBACK;
              enemy.y += Math.sin(ang) * KatanaPlayer.FINISHER_KNOCKBACK;
            }
            if (enemy.dead) {
              killedAny = true;
              this.killCounter++;
              this.spawnKillFinisher(enemy.x, enemy.y);
              // ÷ Divider: a sword kill splits into 3 weaker fragments around
              // the corpse (deterministic ±0.5 rad offsets).
              if (op.id === 'divide') {
                this._spawnDivideFragments(enemy.x, enemy.y, dmg, ang);
              }
              // W6 finisherKill hook (Task C): exactly-once per step-3 kill —
              // the swing loop visits each enemy once (dead enemies skip at
              // the top; swingHitDone guards re-entry), so this block runs at
              // most once per enemy per finisher. Emitted AFTER the kill
              // resolves (enemy.dead is set by die() inside takeDamage).
              // Deterministic, no rng. Task E's listener factorizes enemy.value.
              if (step === 3) {
                hooks.emit('finisherKill', { enemy, dmg });
              }
            }
          }
        }
      }
    }
    if (hit) {
      // ∂: one charge consumed per attack that lands
      if (this.partialHits > 0) this.partialHits--;
      state.hitstop = Math.max(state.hitstop || 0, KatanaPlayer.STEP_HITSTOP[step - 1]);
      state.screenShake = Math.max(state.screenShake || 0, step === 3 ? 2 : 1);
      Camera.kick(step === 3 ? 4 : 2.5, center);
      // Finisher momentum: a step-3 that kills chains back into step 2
      // (2→3→2→3 at the 0.5s STEP_LOCK cadence); otherwise the combo
      // resolves back to step 1. Conditional-on-kill only — never changes
      // damage numbers, so sustained boss DPS is untouched.
      if (step === 3) {
        this.comboStep = killedAny ? 2 : 1;
      } else {
        this.comboStep = step + 1;
      }
    } else {
      // Missed step: combo resets to step 1 (F! stack resets here too)
      this.comboStep = 1;
      if (this.charCfg && this.charCfg.factorial) this.factStack = 0;
    }
    return hit;
  }

  // ── π Pi wheel (Task A) ──────────────────────────────────────────────────
  // A circumference arc spins at 2 rev/s at radius 70+0.2eff. Enemies whose
  // distance falls inside the band AND whose angle lies within the arc's
  // sweep take 10+0.15eff, once per 0.33s per enemy (per-enemy last-hit
  // times in piWheelLastHit, clocked by state.gameTime so the cd survives
  // multiple sweeps). Fully deterministic: ZERO rng draws.
  _updatePiWheel(dt) {
    this.piWheelAngle = (this.piWheelAngle + KatanaPlayer.PI_WHEEL_REV * Math.PI * 2 * dt) % (Math.PI * 2);
    const eff = effectiveValue(this.value);
    const radius = KatanaPlayer.PI_WHEEL_RADIUS + KatanaPlayer.PI_WHEEL_RADIUS_SCALE * eff;
    const dmg = KatanaPlayer.PI_WHEEL_DMG + KatanaPlayer.PI_WHEEL_DMG_SCALE * eff;
    const band = KatanaPlayer.PI_WHEEL_HALF_ARC;
    for (const enemy of state.enemies) {
      if (enemy.dead) { this.piWheelLastHit.delete(enemy); continue; }
      const last = this.piWheelLastHit.get(enemy);
      if (last !== undefined && state.gameTime - last < KatanaPlayer.PI_WHEEL_CD) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (Math.abs(d - radius) > (enemy.size || 0) * 0.5 + 8) continue;
      const ang = Math.atan2(enemy.y - this.y, enemy.x - this.x);
      let diff = Math.abs(ang - this.piWheelAngle) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff <= band) {
        this.piWheelLastHit.set(enemy, state.gameTime);
        enemy.takeDamage(dmg, this, 'melee');
      }
    }
  }

  _drawPiWheel() {
    const eff = effectiveValue(this.value);
    const radius = KatanaPlayer.PI_WHEEL_RADIUS + KatanaPlayer.PI_WHEEL_RADIUS_SCALE * eff;
    const half = KatanaPlayer.PI_WHEEL_HALF_ARC;
    const ts = state.textScale || 1;
    // accessibilityMode: thinner, dimmer arc — the damage is unchanged.
    const a11y = !!state.accessibilityMode;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.piWheelAngle);
    ctx.strokeStyle = a11y ? 'rgba(212,160,23,0.35)' : 'rgba(212,160,23,0.9)'; // 2026-08-07: ledger gold
    ctx.lineWidth = (a11y ? 2 : 6) * ts;
    ctx.beginPath();
    ctx.arc(0, 0, radius, -half, half);
    ctx.stroke();
    ctx.font = `bold ${13 * ts}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#d4a017';
    ctx.fillText('\u03c0', radius + 10, 0);
    ctx.restore();
  }

  // ── √2 Radical HUD (Task A) ──────────────────────────────────────────────
  // "√2×" + the ramp power as a unicode superscript: √2× (0), √2¹× (1),
  // √2²× (2), √2³× (3), √2⁴× (4 = the ×3 cap). Pure function → testable.
  rootHudText() {
    const SUP = ['', '\u00b9', '\u00b2', '\u00b3', '\u2074'];
    return '\u221a2' + (SUP[this.rootStacks] || '') + '\u00d7';
  }

  executeCounter(angle) {
    // pick target: the dash-tracked enemy, else nearest
    let target = this.nearEnemyDuringDash;
    if (!target) {
      let minDist = Infinity;
      for (const e of state.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < minDist) { minDist = d; target = e; }
      }
    }
    if (!target || target.dead) return false;

    this.perfectDodgeWindow = 0;
    state.perfectDodgeTimeDilation = 0;

    // Teleport is capped: no yanking into a boss across the arena
    const dist = Math.hypot(target.x - this.x, target.y - this.y);
    if (dist <= KatanaPlayer.COUNTER_TELEPORT_RANGE) {
      const tAngle = Math.atan2(target.y - this.y, target.x - this.x);
      this.x = clamp(target.x - Math.cos(tAngle) * 35, this.size, W - this.size);
      this.y = clamp(target.y - Math.sin(tAngle) * 35, this.size, H - this.size);
    }

    const counterDmg = (KatanaPlayer.COUNTER_BASE + effectiveValue(this.value) * KatanaPlayer.COUNTER_SCALE) * this._damageMult(target);

    // gold cross lasers
    state.particles.push(new LaserTracer(this.x - 120, this.y - 120, this.x + 120, this.y + 120, '#ffd700', 8));
    state.particles.push(new LaserTracer(this.x - 120, this.y + 120, this.x + 120, this.y - 120, '#ffd700', 8));

    state.screenShake = 14;
    state.hitstop = 0.08;
    state.flashAlpha = 0.5;
    state.vignetteAlpha = 0.3;
    playCounterStinger();

    state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 25, '⚡ COUNTER STRIKE!', '#ffd700', 1.5, null, 28, true));

    // W8 INVERSE (Task A): the counter damage is tagged with source 'counter'
    // so f⁻¹ can detect the perfect-dodge path in enemy.takeDamage and fire
    // its 1.5× retaliation shockwave. The ∂ partial second hit below keeps
    // its default source — exactly ONE retaliation per counter execution.
    const landed = target.takeDamage(counterDmg, this, 'counter');
    if (landed !== false) {
      this._healLifesteal(counterDmg);
      this._trackIntgHit(target);
    }
    this._queueBurn(target, counterDmg);
    if (this.partialHits > 0) {
      target.takeDamage(counterDmg * 0.5, this);
      this.partialHits--;
    }
    state.combo = (state.combo || 0) + 3;
    state.comboTimer = 4.0;

    for (let i = 0; i < 30; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        target.x, target.y,
        Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 8), '#ffd700', rand(0.3, 0.8)
      ));
    }

    if (target.dead) {
      this.killCounter++;
      this.spawnKillFinisher(target.x, target.y);
      // W5 ≠ Mismatch (Task D): a perfect-dodge COUNTER kill arms the next
      // pistol shot to ignore shields + imaginary mid-phase intangibility.
      state.nextShotUnequal = true;
    }
    return true;
  }

  // ── W1 "!" Factorial Burst (key 'q') ─────────────────────────────────────
  // 0.35s dt-based windup (aim-locked), then a 300px AoE for 20 + 3*spent
  // where spent = min(floor(value*0.10), 50) — the value is the cost. If the
  // player takes damage during the windup it still fires, at 50% damage.
  factorialBurst() {
    if (this.burstCooldown > 0 || this.burstWindup > 0) return false;
    this.burstWindup = 0.35;
    this.burstStartHp = this.hp;
    this.burstAim = typeof state.aimAngle === 'number' ? state.aimAngle : this.angle;
    if (typeof playSpecial === 'function') playSpecial();
    return true;
  }

  _fireBurst(hurt) {
    const spent = Math.min(Math.floor(this.value * 0.10), 50);
    this.value -= spent;
    const dmg = (20 + 3 * spent) * (hurt ? 0.5 : 1);
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < 300 + (e.size || 10) * 0.5) {
        e.takeDamage(dmg, this, 'burst');
        // φ lifesteal applies to burst damage; the burst never feeds the
        // ℤ mod-3 counter (skills don't re-arm the per-enemy counter).
        this._healLifesteal(dmg);
      }
    }
    // Task C's BurstRing carries the W1 visual (deterministic, seed-safe)
    state.particles.push(new BurstRing(this.x, this.y, 300));
    state.particles.push(new ExpandingRing(this.x, this.y, '#b8953a'));
    state.floatingTexts.push(new FloatingText(
      this.x, this.y - this.size - 40,
      hurt ? 'FACTORIAL BURST! (50%)' : 'FACTORIAL BURST!',
      '#b8953a', 1.2, null, 24, true
    ));
    this.burstCooldown = 8;
  }

  // ── W2 ÷ Divide & Conquer (key 'f') ──────────────────────────────────────
  // Throws Task C's DivideGlyph projectile (marks divisorTimer on first hit).
  divideShot(angle) {
    if (this.divideCooldown > 0) return false;
    this.divideCooldown = 6;
    state.projectiles.push(new DivideGlyph(this.x, this.y, angle));
    if (typeof playDivide === 'function') playDivide();
    return true;
  }

  // ── W3 √ Root Reel (key 'r') ─────────────────────────────────────────────
  // Yanks the nearest enemy within 240px (value ≤ 200) to 60px in front of
  // the player: 10 + 0.1*eff damage + a 0.4s stagger (enemy slowTimer — the
  // field was dead; wired in enemy.js update). Elites/bosses RESIST: no pull,
  // no stagger, but still take the damage. CD 4s. Fully deterministic (no
  // rng, no seeded randomness) — the tether draw is handled by effects.ReelTether.
  rootReel() {
    if (this.reelCooldown > 0) return false;
    let target = null;
    let bestD = Infinity;
    for (const e of state.enemies) {
      if (e.dead || e.dissolveTimer > 0) continue;
      if (e.value > 200) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d <= 240 && d < bestD) {
        bestD = d;
        target = e;
      }
    }
    if (!target) return false;
    this.reelCooldown = 4;
    const resist = target._class === 'elite' || target._class === 'boss' || target.type === 'boss' || target.isBoss;
    if (!resist) {
      const ang = Math.atan2(target.y - this.y, target.x - this.x);
      const px = this.x + Math.cos(ang) * 60;
      const py = this.y + Math.sin(ang) * 60;
      this.reelTether = { x1: target.x, y1: target.y, x2: px, y2: py, t: 0.3 };
      target.x = px;
      target.y = py;
      target.slowTimer = 0.4;
    }
    const dmg = 10 + effectiveValue(this.value) * 0.1;
    const landed = target.takeDamage(dmg, this);
    if (landed !== false) {
      this._healLifesteal(dmg);
      this._trackIntgHit(target);
    }
    this._queueBurn(target, dmg);
    if (typeof playHit === 'function') playHit();
    return true;
  }

  // ── Kill finisher: built only from existing primitives ──────────────────
  spawnKillFinisher(x, y) {
    state.particles.push(new ExpandingRing(x, y, '#ffd700'));
    state.particles.push(new SlashTrail(x, y, 0, 80, 1.6, '#ffffff'));
    // two crossing laser tracers for extra flourish
    state.particles.push(new LaserTracer(x - 60, y - 60, x + 60, y + 60, '#ffd700', 3));
    state.particles.push(new LaserTracer(x - 60, y + 60, x + 60, y - 60, '#ffd700', 3));
    state.particles.push(new HitSpark(x, y, 40, '#ffd700', 1.4));
    for (let i = 0; i < 26; i++) {
      const a = rand(0, Math.PI * 2);
      const col = rng() < 0.5 ? '#ffd700' : '#ffffff';
      state.particles.push(new Particle(
        x, y,
        Math.cos(a) * rand(3, 10), Math.sin(a) * rand(3, 10),
        rand(3, 7), col, rand(0.3, 0.7)
      ));
    }
    state.screenShake = Math.max(state.screenShake || 0, 2);
    state.floatingTexts.push(new FloatingText(x, y - 30, 'FINISH', '#222', 0.6, null, 18));
  }

  // ── Dash (Spacebar) ───────────────────────────────────────────────────────
  dash() {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return;
    this.dashCooldown = KatanaPlayer.DASH_CD;
    this.dashTimer = KatanaPlayer.DASH_TIME;
    this.dashHitSet = new Set();
    this.reflectionBudget = 3; // fresh budget per dash (consumed by enemy-projectile.js)

    const keys = window.keys || {};
    const kb = window.keyBindings || {};
    const moveUp = kb.moveUp || ['w', 'arrowup'];
    const moveDown = kb.moveDown || ['s', 'arrowdown'];
    const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
    const moveRight = kb.moveRight || ['d', 'arrowright'];
    let dx = 0, dy = 0;
    if (moveUp.some(k => keyIsDown(k))) dy = -1;
    if (moveDown.some(k => keyIsDown(k))) dy = 1;
    if (moveLeft.some(k => keyIsDown(k))) dx = -1;
    if (moveRight.some(k => keyIsDown(k))) dx = 1;

    let angle;
    if (dx !== 0 || dy !== 0) {
      angle = Math.atan2(dy, dx);
    } else {
      angle = Math.atan2((window.mouseY || H / 2) - this.y, (window.mouseX || W / 2) - this.x);
    }
    this.dashDir = { x: Math.cos(angle), y: Math.sin(angle) };
    playDash();
    Camera.kick(2.5, angle);
    this.dashing = true;
    this.dashTrail.push({ x: this.x, y: this.y, alpha: 0.5 });
    this.invincible = Math.max(this.invincible, KatanaPlayer.DASH_IFRAME);
    if (this.charCfg && this.charCfg.phasing) this.phaseIntangible = true;

    // Perfect dodge check
    let closeEnemy = null;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < enemy.size + KatanaPlayer.DASH_NEAR_DIST) {
        closeEnemy = enemy;
        break;
      }
    }
    if (closeEnemy) {
      this.nearEnemyDuringDash = closeEnemy;
      // E4 (Task D): the counter window scales with the combo —
      // Math.min(2.2, PERFECT_DODGE_WINDOW + 0.04 × state.combo), clamped at
      // 2.2s at combo 25 (state.combo read at set-time). The static constant
      // stays as the base term and for the slow-mo dilation below.
      this.perfectDodgeWindow = Math.min(2.2, KatanaPlayer.PERFECT_DODGE_WINDOW + 0.04 * (state.combo || 0));
      state.perfectDodgeTimeDilation = KatanaPlayer.PERFECT_DODGE_WINDOW;
      playPerfectDodge();
      state.floatingTexts.push(new FloatingText(this.x, this.y - 40, '⚡ PERFECT DODGE!', '#ffd700', 1.0, null, 22, true));
      for (let i = 0; i < 20; i++) {
        const a = rand(0, Math.PI * 2);
        state.particles.push(new Particle(
          this.x, this.y,
          Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8),
          rand(3, 6), '#ffd700', rand(0.3, 0.6)
        ));
      }
    }

    for (let i = 0; i < 12; i++) {
      const a = angle + rand(-1.2, 1.2);
      const spd = rand(2, 6);
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 8), '#d4a017', rand(0.3, 0.6)
      ));
    }
  }

  // ── Blink (Space) — teleport, replaces the removed Z-hop jump ─────────────
  // Public entry point. `angle` is the aim direction (radians; main.js passes
  // state.aimAngle). While another action is active (sword swing / step lock
  // / dash) the press is QUEUED for the action end (bufferedBlink, executed
  // in update()) — Dead Cells-style buffering, same spirit as bufferedSword.
  // Returns true if the press was accepted (executed or buffered), false if
  // the blink is on cooldown.
  blink(angle) {
    if (this.blinkCooldown > 0 || this.blinkCast > 0) return false;
    if (this.swordCooldown > 0 || this.attackDuration > 0 ||
        this.dashTimer > 0 || this.dashing) {
      this.bufferedBlink = true;
      return true;
    }
    return this._startBlink(angle);
  }

  // The teleport itself — INSTANT at call time: position is set immediately,
  // i-frames granted immediately, cooldown set immediately. blinkCast (0.10s)
  // is a VISUAL-ONLY telegraph: the afterimage at the origin and the arrival
  // flash at the destination play while it ticks down (drawn in draw()). The
  // player is never stationary or vulnerable during the cast.
  _startBlink(angle) {
    // Direction: a held movement key WINS (Dead Cells precedent — the blink
    // goes where the player is already moving); otherwise the aim. Same
    // keyBindings read as dash()/move, so rebound movement keys work here.
    const keys = window.keys || {};
    const kb = window.keyBindings || {};
    const moveUp = kb.moveUp || ['w', 'arrowup'];
    const moveDown = kb.moveDown || ['s', 'arrowdown'];
    const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
    const moveRight = kb.moveRight || ['d', 'arrowright'];
    let dx = 0, dy = 0;
    if (moveUp.some(k => keyIsDown(k))) dy = -1;
    if (moveDown.some(k => keyIsDown(k))) dy = 1;
    if (moveLeft.some(k => keyIsDown(k))) dx = -1;
    if (moveRight.some(k => keyIsDown(k))) dx = 1;
    const dir = (dx !== 0 || dy !== 0)
      ? Math.atan2(dy, dx)
      : (typeof angle === 'number' ? angle : this.angle);

    // FAIL-FAST: compute the raw destination, then clamp to the arena
    // (size/2 .. W-size/2, H-size/2). If the RAW destination was out of
    // bounds, the blink still executes — clamped to the edge — but the
    // cooldown is the 0.5s fail penalty instead of the full 2.2s. Pure
    // math, no rng: deterministic.
    const rawX = this.x + Math.cos(dir) * KatanaPlayer.BLINK_RANGE;
    const rawY = this.y + Math.sin(dir) * KatanaPlayer.BLINK_RANGE;
    const minX = this.size / 2, maxX = W - this.size / 2;
    const minY = this.size / 2, maxY = H - this.size / 2;
    const destX = clamp(rawX, minX, maxX);
    const destY = clamp(rawY, minY, maxY);
    const failed = destX !== rawX || destY !== rawY;

    this.blinkCooldown = failed ? KatanaPlayer.BLINK_FAIL_CD : KatanaPlayer.BLINK_CD;
    this.invincible = Math.max(this.invincible, KatanaPlayer.BLINK_IFRAME);

    // Telegraph state for the 0.10s visual cast (draw() renders the ghost
    // '0' at the origin and the arrival flash at the destination).
    this.blinkCast = KatanaPlayer.BLINK_CAST;
    this.blinkOrigin = { x: this.x, y: this.y };
    this.blinkDest = { x: destX, y: destY };

    // Afterimage particles at the origin (gray/ink, drifting out slowly).
    for (let i = 0; i < 12; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * rand(2, 7), Math.sin(a) * rand(2, 7),
        rand(3, 7), 'rgba(30,30,30,0.35)', rand(0.2, 0.4)
      ));
    }
    // Arrival flash at the destination.
    for (let i = 0; i < 10; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        destX, destY,
        Math.cos(a) * rand(3, 9), Math.sin(a) * rand(3, 9),
        rand(3, 7), 'rgba(30,30,30,0.35)', rand(0.15, 0.35)
      ));
    }

    // Instant teleport — position math only, passes through anything
    // (enemies, hazards: no collision — top-down, no physics).
    this.x = destX;
    this.y = destY;

    playBlink();
    return true;
  }

  // ── Damage ────────────────────────────────────────────────────────────────
  takeDamage(dmg, source) {
    if (this.invincible > 0 || this.dashTimer > 0) return;
    // Anti-one-shot guarantee (design audit 2026-08-11, re-tuned by the
    // balance study 2026-08-11): flat max-HP pools (85-120, up to 180 on
    // absorbing play) vs the validated damage curve — ≈80 max-roll bolt at
    // wave 4, ≈130-150 bomber detonation at wave 3, boss charges up to 240 —
    // meant a full-HP player could die to ONE hit before any regen/medkit
    // economy mattered. No single hit ever exceeds 50% of max HP: burst
    // combos still kill, i-frames still matter, but a full-HP player always
    // survives two hits (50%+50% = 100% — the third hit is lethal), gets the
    // hurt feedback, and has a reaction window. Hits that would kill from
    // LOW HP are untouched (the clamp only rescues from-full), so death
    // stays deadly.
    dmg = Math.min(dmg, this.maxHp * 0.5);
    // 2026-08-07 (game-improvement): record what killed the player — the
    // death epilogue shows "Slain by <source>" (enemy type / projectile /
    // hazard / boss). Written BEFORE the lethal-branch guards so even
    // shield-absorbed fatal frames keep a sensible cause.
    if (source) state.lastHitSource = source;
    if (this.shieldHp > 0) {
      const absorbed = Math.min(this.shieldHp, dmg);
      this.shieldHp -= absorbed;
      dmg -= absorbed;
      if (dmg <= 0) return;
    }
    // C5 F!: any real damage wipes the factorial stack
    if (this.charCfg && this.charCfg.factorial) this.factStack = 0;
    if (this.charCfg && this.charCfg.valueHp) {
      this.value -= dmg;
      if (this.value < 0) {
        this.hp += this.value;
        this.value = 0;
        if (this.hp <= 0) {
          this.hp = 0;
          state.gameOver = true;
        }
      }
    } else {
      this.hp -= dmg;
      if (this.hp <= 0) {
        this.hp = 0;
        state.gameOver = true;
      }
    }
    this.invincible = 0.3;
    // Hurt feedback: small hitstop + camera shake + brief red vignette
    // (i-frame blink below in draw() is unchanged)
    this.hurtFlash = KatanaPlayer.HURT_FLASH;
    state.hitstop = Math.max(state.hitstop || 0, KatanaPlayer.HURT_HITSTOP);
    state.screenShake = Math.max(state.screenShake || 0, KatanaPlayer.HURT_SHAKE);
    for (let i = 0; i < 10; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-4, 4), rand(-4, 4),
        rand(2, 5), '#c44', rand(0.3, 0.7)
      ));
    }
  }

  // ── Draw (reuses old Player aesthetic: bold serif '0' glyph + primitives) ─
  draw() {
    // Pistol charge feedback (art audit 2026-08-11): the headline W4 SQUARE
    // charge mechanic had ZERO on-player feedback beyond the ×0.85 move
    // speed — the ×1/×2/×4 tier only appeared on release as beam width.
    // While charging, sweep an ink ring around the player: the arc fills with
    // state.pistolCharge (0→1), tier ticks sit at the 0.3/0.6 thresholds and
    // light up as they pass, and the ring turns gold past ×2. Cosmetic only,
    // deterministic (no rng) — reads state, never writes it.
    const charge = state.pistolCharge || 0;
    if (charge > 0.02) {
      const cr = this.size + 12 + charge * 10;
      const startAngle = -Math.PI / 2;
      const sweep = charge * Math.PI * 2;
      ctx.save();
      ctx.strokeStyle = charge >= 0.6 ? '#d4a017' : charge >= 0.3 ? '#b8953a' : 'rgba(20,20,20,0.65)';
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(this.x, this.y, cr, startAngle, startAngle + sweep);
      ctx.stroke();
      // Tier ticks at 30% and 60% of the sweep — light up once reached.
      for (const t of [0.3, 0.6]) {
        const a = startAngle + t * Math.PI * 2;
        const lit = charge >= t;
        ctx.beginPath();
        ctx.moveTo(this.x + Math.cos(a) * (cr - 5), this.y + Math.sin(a) * (cr - 5));
        ctx.lineTo(this.x + Math.cos(a) * (cr + 4), this.y + Math.sin(a) * (cr + 4));
        ctx.strokeStyle = lit ? (t === 0.6 ? '#d4a017' : '#b8953a') : 'rgba(20,20,20,0.35)';
        ctx.lineWidth = lit ? 3 : 2;
        ctx.stroke();
      }
      // Full-charge pulse: a second, softly expanding ring as an overcharge
      // tell (charge is capped at 1.0 in main.js, so this reads "release!").
      if (charge >= 1) {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#d4a017';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(this.x, this.y, cr + 8, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // BLINK telegraph (2026-08-06): while the 0.10s visual cast plays, draw a
    // fading ghost '0' afterimage at the origin and a gray arrival ring at
    // the destination. Cosmetic only — the teleport already happened.
    if (this.blinkCast > 0 && this.blinkOrigin && this.blinkDest) {
      const cp = this.blinkCast / KatanaPlayer.BLINK_CAST; // 1 → 0
      const ghostSize = this.size * 0.7;
      ctx.save();
      ctx.globalAlpha = 0.4 * cp;
      ctx.fillStyle = '#555';
      ctx.font = `bold ${ghostSize}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('0', this.blinkOrigin.x, this.blinkOrigin.y);
      ctx.globalAlpha = 0.5 * cp;
      ctx.strokeStyle = 'rgba(30,30,30,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.blinkDest.x, this.blinkDest.y, this.size * (0.4 + 0.5 * (1 - cp)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(this.x, this.y);

    const fontSize = this.size * 0.7;

    if (this.dashTrail && this.dashTrail.length > 0) {
      for (const ghost of this.dashTrail) {
        ctx.save();
        ctx.globalAlpha = ghost.alpha * 0.45;
        ctx.fillStyle = '#d4a017';
        ctx.shadowColor = '#d4a017';
        ctx.shadowBlur = 10;
        ctx.font = `bold ${fontSize * (ghost.size || 1)}px "Times New Roman", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('0', ghost.x - this.x, ghost.y - this.y);
        ctx.restore();
      }
    }

    for (const t of this.trail) {
      const alpha = t.life / 0.3 * 0.3;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(t.x - this.x, t.y - this.y);
      ctx.fillStyle = '#999';
      ctx.beginPath();
      ctx.arc(0, 0, t.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const stage = this.value < 10 ? 0 : this.value < 50 ? 1 : this.value < 200 ? 2 : 3;

    if (this.value > 0) {
      const glowSize = this.size * 0.4 + Math.min(this.value, 50);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowSize);
      grad.addColorStop(0, `rgba(0,0,0,${Math.min(this.value * 0.003, 0.15)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowSize, 0, Math.PI * 2);
      ctx.fill();
    }

    if (stage >= 1) {
      const auraSize = this.size * (0.6 + stage * 0.2);
      const auraAlpha = 0.03 + stage * 0.02 + Math.sin(Date.now() * 0.003) * 0.01;
      const auraGrad = ctx.createRadialGradient(0, 0, this.size * 0.3, 0, 0, auraSize);
      auraGrad.addColorStop(0, `rgba(0,0,0,${auraAlpha})`);
      auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(0, 0, auraSize, 0, Math.PI * 2);
      ctx.fill();

      const ringPulse = Math.sin(Date.now() * 0.003) * 0.5 + 0.5;
      for (let i = 0; i < stage; i++) {
        const r = this.size * (0.5 + i * 0.25 + ringPulse * 0.05);
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + i * 0.03})`;
        ctx.lineWidth = 1.5 - i * 0.3;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (this.invincible > 0 && Math.floor(this.invincible * 20) % 2 === 0) {
      ctx.globalAlpha = 0.5;
    }

    if (this.value > 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${Math.max(10, fontSize * 0.25) * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`+${Math.floor(this.value)}`, 0, -this.size * 0.3);
    }

    // √2 Radical HUD: ramp power shown above the value (√2× → √2⁴×), scaled
    // with textScale like every other glyph; purely cosmetic.
    if (this.charCfg && this.charCfg.rootRamp && this.rootStacks > 0) {
      ctx.fillStyle = '#8a5cf6';
      ctx.font = `${Math.max(10, fontSize * 0.25) * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(this.rootHudText(), 0, -this.size * 0.5);
    }

    ctx.font = `bold ${fontSize * (state.textScale || 1)}px "Times New Roman", "Georgia", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const t = clamp(this.value / 100, 0, 1);
    ctx.fillStyle = `rgb(${lerp(30, 200, t)},${lerp(30, 160, t)},${lerp(30, 50, t)})`;

    ctx.save();
    if (this.slashActive) {
      // body visibly twists during the swing: windup crouch → squash-stretch
      const dur = this.swingDuration || KatanaPlayer.SWING_DURATION;
      const progress = clamp(1 - this.attackDuration / dur, 0, 1);
      if (progress < KatanaPlayer.WINDUP / dur) {
        const p = progress * dur / KatanaPlayer.WINDUP;
        ctx.scale(1 - 0.07 * (1 - p), 1 - 0.07 * (1 - p));
      } else {
        const wob = Math.sin(((progress * dur - KatanaPlayer.WINDUP) / KatanaPlayer.SWING_ACTIVE) * Math.PI);
        ctx.scale(1 + wob * 0.18, 1 - wob * 0.18);
      }
    } else if (!this.dashing) {
      const breathe = 1 + Math.sin(Date.now() * 0.003) * 0.015;
      ctx.scale(breathe, breathe);
    }

    if (stage >= 2) {
      ctx.strokeStyle = `rgba(0,0,0,${0.2 + t * 0.3})`;
      ctx.lineWidth = 2;
      ctx.strokeText('0', 0, 2);
    }
    ctx.fillText('0', 0, 2);
    ctx.restore();

    if (this.shieldHp > 0) {
      ctx.strokeStyle = `rgba(0,0,0,${0.1 + Math.sin(Date.now() * 0.005) * 0.05})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (this.dmgBuff > 1) {
      ctx.shadowColor = '#666';
      ctx.shadowBlur = 15;
    }

    if (stage >= 3) {
      const crownPulse = Math.sin(Date.now() * 0.005) * 2;
      ctx.fillStyle = '#555';
      ctx.font = `${fontSize * 0.35 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText('◊', 0, -this.size * 0.35 + crownPulse);
    }

    // Hurt vignette: brief red pulse centered on the player
    if (this.hurtFlash > 0) {
      const hf = this.hurtFlash / KatanaPlayer.HURT_FLASH;
      ctx.save();
      const hg = ctx.createRadialGradient(0, 0, this.size * 0.2, 0, 0, this.size * 2.2);
      hg.addColorStop(0, `rgba(190,30,30,${0.28 * hf})`);
      hg.addColorStop(1, 'rgba(190,30,30,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    if (this.slashActive) {
      ctx.save();
      ctx.translate(this.x, this.y);
      // sweep progress: active frames only (windup holds the blade at the start)
      const dur = this.swingDuration || KatanaPlayer.SWING_DURATION;
      const elapsed = dur - this.attackDuration;
      const drawProgress = clamp((elapsed - KatanaPlayer.WINDUP) / KatanaPlayer.SWING_ACTIVE, 0, 1);
      // 2026-08-06 clean animation: the blade + cut arc sweep with a slight
      // ease-out (fast first 60%, settle last 40%) — VISUAL ONLY; the hit
      // timing in update()/_applySwingHit still uses the raw elapsed time.
      const eased = 1 - (1 - drawProgress) * (1 - drawProgress);
      const step = this.currentStep || 1;
      // OPERATORS: the drawn sweep follows the arc SNAPSHOTTED at swing start
      // (this.swingArc — a mid-swing stance swap cannot retroactively change
      // it; falls back to the active stance's table for pre-snapshot state).
      const sweep = this.swingArc || this._stepArcRad(step);
      // 2026-08-06 whip-back: step 2 sweeps the OPPOSITE rotational direction
      // around the same aim axis (start at the far edge, spin back down);
      // steps 1 and 3 sweep forward (start at the near edge, spin up).
      const start = step === 2
        ? this.slashAngle + sweep / 2
        : this.slashAngle - sweep / 2;
      const spin = step === 2
        ? start - sweep * eased
        : start + sweep * eased;
      const isFinisher = step === 3;

      // Thin crisp cut arc: the swept portion of the swing (start → blade),
      // fading as the blade advances — replaces the old translucent wedge
      // fill so each swing reads as ONE clean crescent (this stroke + the
      // single SlashTrail particle + the blade line; the wedge's heavy
      // overlapping fill is gone). Draw-balanced, no rng.
      ctx.save();
      ctx.globalAlpha = 0.15 + 0.85 * (1 - eased);
      ctx.beginPath();
      ctx.arc(0, 0, this.slashRadius, start, spin);
      ctx.strokeStyle = isFinisher ? 'rgba(255,215,0,0.9)' : 'rgba(212,160,23,0.9)'; // 2026-08-07: ledger gold
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      // φ Phi: golden-angle echo arc — the visible sweep is rotated a golden
      // 137.5° off the hit center. COSMETIC ONLY: this overlay is drawn on
      // top and never used for hit detection. phiStart re-derives from the
      // current STEP_ARC sweep (110°/110°/230° → half 55°/55°/115°), so the
      // echo stays aligned with the new arcs; step 2 mirrors it like the
      // blade (whip-back). Draw-balanced, no rng.
      if (state.selectedChar === 'phi') {
        ctx.save();
        const phiStart = step === 2
          ? this.slashAngle + KatanaPlayer.GOLDEN_ANGLE + sweep / 2
          : this.slashAngle + KatanaPlayer.GOLDEN_ANGLE - sweep / 2;
        ctx.beginPath();
        ctx.arc(0, 0, this.slashRadius, phiStart, step === 2
          ? phiStart - sweep * drawProgress
          : phiStart + sweep * drawProgress);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(212,160,23,0.55)';
        ctx.shadowColor = '#d4a017';
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.restore();
      }

      // katana blade: bright steel edge sweeping from the hand (34px) outward
      // at the EASED angle (ease-out applied to the visual sweep only)
      ctx.save();
      ctx.rotate(spin);
      ctx.lineCap = 'round';
      ctx.shadowColor = isFinisher ? '#ffd700' : '#d4a017';
      ctx.shadowBlur = 15;
      ctx.strokeStyle = isFinisher ? 'rgba(255,240,180,0.95)' : 'rgba(232,196,90,0.9)'; // 2026-08-07: pale gold blade
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(34, 0);
      ctx.lineTo(89, 0);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(34, 0);
      ctx.lineTo(89, 0);
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }

    // W3 √ Root Reel tether (Task D): brief √ tether line from the pulled
    // enemy's pre-pull position to its reeled position, screen-space, drawn
    // by effects.ReelTether (draw-balanced, rng-free). Ages out in update().
    if (this.reelTether && this.reelTether.t > 0) {
      ReelTether(this.reelTether.x1, this.reelTether.y1, this.reelTether.x2, this.reelTether.y2, this.reelTether.t);
    }

    // π Pi: the rotating circumference arc, drawn every frame on top.
    if (this.charCfg && this.charCfg.piWheel) this._drawPiWheel();
  }
}
