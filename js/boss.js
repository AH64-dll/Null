import { ctx, W, H } from './canvas.js';
import { rand, randInt, rng, effectiveValue, clamp } from './utils.js';
import { Particle, FloatingText, NumberCascade } from './effects.js';
import { Enemy } from './enemy.js';
import { EnemyProjectile } from './enemy-projectile.js';
import { getDamageMult, MAX_ENEMIES_HARD_CAP } from './enemy-utils.js';
import { NUMBER_FONTS } from '../data/enemies.js';
import { BOSS_ENCOUNTER_LINES, BOSS_DEFEAT_LINES } from '../data/lore.js';
import { playKill, playBossPhaseStinger } from './audio.js';
import { state } from './state.js';
import { hooks } from './hooks.js';
import { hideBossNameplate } from './ui.js';


// Practical sustained DPS the player brings to a boss fight (pure function,
// Agent 4 spec): pistol at its 0.18s cadence + sword at 0.5s, with counter
// and dash contributing at 0.3 weight (they're situational, not continuous).
// Null-guarded: tests construct Boss without state.player.
//
// C3 ∞ (eternalCombo) gets a flat ×1.2: its damage mult `1 + min(combo,50)*
// 0.01` is up 100% of the fight (a boss fight is one long combo — the decay
// floor keeps it ≥ 1× at all times), so it is a sustained damage change that
// belongs in practicalDPS. F!/W1/W2 are deliberately NOT folded in:
//   - F! factorial is a burst multiplier [1,2,6,24] on factStack that resets
//     on damage taken and after 2s without a kill — its uptime is play-
//     dependent and conditional, not sustained.
//   - W1 "!" Burst is a single 300px AoE on an 8s cooldown with a value
//     cost — a burst tool, not part of the continuous rotation.
//   - W2 ÷ Divide & Conquer is a 6s-CD debuff projectile with on-hit uptime
//     that varies with accuracy and spread — conditional, not sustained.
export function practicalDPS(p) {
  if (!p || typeof p.value !== 'number') return 1000;
  const eff = effectiveValue(p.value);
  let dps = (14 + 0.3 * eff) / 0.18
          + (14 + 0.2 * eff) / 0.5
          + (45 + 0.75 * eff) / 0.9 * 0.3
          + (5 + 0.3 * eff) / 0.9 * 0.3;
  if (p.charCfg && p.charCfg.eternalCombo) dps *= 1.2;
  return dps;
}

// Boss pool budget: 56s of practical DPS (2026-08-07: cut 20% from 70s so
// boss fights feel snappier). Agent 4 specified 16·practicalDPS with
// takeDamage halving incoming damage (a hidden ×2 pool). That ×0.5 is
// removed (plan), so the ×2 is folded into the formula: 25.6·practicalDPS is
// exactly the same effective pool as 12.8·practicalDPS + halving.
const BOSS_HP_MULT = 25.6;
// UNDEFINED (w25) is damage-gated by the value match (~1s free window per
// ~2.5s cycle → ~40% uptime), so its pool is scaled to still land a ~56s
// fight (2026-08-07: same 20% cut): 56s × 0.4 ≈ 22.4×practicalDPS.
const UNDEFINED_HP_MULT = 22.4;
// Consecutive value-mismatched rerolls before UNDEFINED locks onto the
// player's value (the softlock escape — no zero-damage state may persist).
const UNDEFINED_LOCK_MISSES = 3;

// A3 BOSS LONG-DIVISION FRACTION: hp/max readout above the HP bar that
// simplifies via gcd ONCE at the P1→P2 phase change and stays simplified for
// the rest of the fight (the phase-change gcd becomes a fixed scale factor).
// Pure + rng-free; gcd(0, max) = max per the Euclidean definition, so hp 0
// renders "0/max" (never a divide-by-zero).
export function gcd(a, b) {
  a = Math.max(0, Math.floor(a));
  b = Math.max(0, Math.floor(b));
  while (b !== 0) { const t = a % b; a = b; b = t; }
  return a;
}

// fractionText(hp, max, factor): "hp/max" reduced by the fixed phase-change
// gcd factor (1 = unreduced). Floor for display; hp clamped at 0; the
// denominator is always ≥ 1, so hp = 0 can never divide by zero.
export function fractionText(hp, max, factor) {
  const g = factor > 0 ? factor : 1;
  return `${Math.max(0, Math.floor(hp / g))}/${Math.max(1, Math.floor(max / g))}`;
}

// ── W5 identities (waves 30-50) — per-identity tuning constants ──────────
// ∫ ACCUMULATOR (30): persistent chase-path zones detonating on INTEGRATE.
const ACCUM_ZONE_RADIUS = 55;
const ACCUM_LAY_INTERVAL = 1.2;   // s between zones laid under the chase path
const ACCUM_INTEGRATE_P1 = 9;     // s between integrates (P1)
const ACCUM_INTEGRATE_P2 = 6;     // s between integrates (P2 UNLEASHED)
const ACCUM_DECAY_P1 = 12;        // s a zone survives undetonated (P1)
const ACCUM_DECAY_P2 = 8;         // s a zone survives undetonated (P2)
const ACCUM_TELEGRAPH = 0.5;      // s of "zones fill black" before detonation
const ACCUM_MAX_ZONES = 24;       // arena-paint cap (bounds the memory)
const ACCUM_HOMING_TURN = 0.6;    // rad/s homing on the pre-integrate shot
// π TRANSCENDENTAL (35): expanding rings + Fibonacci-spiral hops. The boss
// draws the next 3 digits of π as its attack table (thickness / cadence).
const PI_DIGITS = '31415926535897932384626433832795028841971693993751'.split('');
const PI_RING_INTERVAL = 2.5;     // s between ring emissions
const PI_RING_START = 120;        // px starting radius (ring expands outward)
const PI_RING_MAX_R = 620;        // px radius that covers the full arena
const PI_RING_SPEED = 220;        // px/s expansion (×1.3 in P2)
const PI_RING_LIFE = 3;           // s a ring persists
const PI_RING_CAP = 6;            // max alive rings
const PI_RING_DMG = 0.4;          // damage multiplier per ring crossing
const PI_HOP_RADII = [55, 90, 145, 235, 380, 615]; // fib-ish spiral radii
const PI_HOP_SPEED = 620;         // px/s hop travel
const PI_HOPS_PER_BURST = 3;      // hops, then a closing burst at the player
// golden angle (137.5°): the Fibonacci-spiral lattice step between hops
const FIB_HOP_ANGLE = Math.PI * 2 * (1 - 1 / 1.618033988749895);
// n! GRANDFACTORIAL (40): periodic self-growth ("factorialization") ticks.
const FACT_TICK_P1 = 9;           // s between growth ticks (P1)
const FACT_TICK_P2 = 6;           // s between growth ticks (P2 UNLEASHED)
const FACT_MAX_SIZE = 240;        // px hard cap — never fills the arena
const FACT_DMG_CAP = 4;           // damage multiplier cap
const FACT_SPEED_PER_TICK = 1.04; // speed multiplier per tick
const FACT_VOLLEY_INTERVAL = 3.5; // s between P2 spread volleys
// |x| MIRROR (45): movement copies the player's delta (mirrored, 0.8×).
const MIRROR_TRACK = 0.8;         // displacement multiplier vs player delta
const MIRROR_SHOT_INTERVAL = 2.2; // s between line-reflection shots
const MIRROR_WINDUP = 0.45;       // s telegraph (aim line) before the shot
// % REMAINDER (50): digit-gated damage (even digits only) + reflect.
const REM_DIGIT_COUNT = 7;        // digits 0-6
const REM_REFLECT = 0.1;          // odd-digit hit reflect (P1)
const REM_REFLECT_P2 = 0.2;       // odd-digit hit reflect (P2 UNLEASHED)
const REM_DIGIT_PERIOD = 2.0;     // s per digit (P2 timer, independent of attacks)
const REM_VOLLEY_P1 = 3;          // shots in the P1 fan volley
const REM_VOLLEY_P2 = 5;          // shots in the P2 spiral
const REM_SPIRAL_STEP = 0.4;      // rad the P2 spiral rotates per volley
// lim THE CONVERGENCE (55): four cleanly avoided charges lock its next shots.
const CONVERGENCE_LOCK = 4;
// ∅ THE NULLSET (60): arena cancellation sectors are quarter-arena wedges.
const NULLSET_SECTOR_COUNT = 4;
// ^ THE POWER (65): landed contact damage ramps, with a counter-stun release valve.
const POWER_DAMAGE_CAP = 5;

export const BOSS_IDENTITIES = {
  5:  { symbol: '+', name: 'The Adder',         symbolLabel: '+ ADDER' },
  10: { symbol: '−', name: 'The Subtractor',    symbolLabel: '− SUBTRACTOR' },
  15: { symbol: '×', name: 'Multiplier Court',  symbolLabel: '× MULTIPLIER' },
  20: { symbol: '÷', name: 'The Divider',       symbolLabel: '÷ DIVIDER' },
  25: { symbol: '?', name: 'UNDEFINED',         symbolLabel: '? UNDEFINED' },
  30: { symbol: '∫', name: 'The Accumulator',   symbolLabel: '∫ ACCUMULATOR' },
  35: { symbol: 'π', name: 'The Transcendental',symbolLabel: 'π TRANSCENDENTAL' },
  40: { symbol: 'n!', name: 'The Grandfactorial', symbolLabel: 'n! GRANDFACTORIAL' },
  45: { symbol: '|x|', name: 'The Mirror',      symbolLabel: '|x| MIRROR' },
  50: { symbol: '%', name: 'The Remainder',     symbolLabel: '% REMAINDER' },
  55: { symbol: 'lim', name: 'THE CONVERGENCE', symbolLabel: 'lim THE CONVERGENCE' },
  60: { symbol: '∅', name: 'THE NULLSET',       symbolLabel: '∅ THE NULLSET' },
  65: { symbol: '^', name: 'THE POWER',         symbolLabel: '^ THE POWER' }
};

export class Boss {
  constructor(value, x, y, wave) {
    this.x = x; this.y = y;
    this.value = value;
    this.wave = wave;
    const bossWave = wave - (wave % 5) || 5;
    this.identity = BOSS_IDENTITIES[bossWave] || BOSS_IDENTITIES[5];
    // W4 BOSS GAUNTLET: boss pool ×0.8 (single-player pacing — the gauntlet
    // is five back-to-back fights with no fodder to absorb value from).
    // Folded into the practicalDPS pool at construction; normal modes keep
    // the exact baseline pool.
    const gauntletMult = (state && state.gameMode === 'gauntlet') ? 0.8 : 1;
    this.hp = Math.floor(gauntletMult * (bossWave === 25 ? UNDEFINED_HP_MULT : BOSS_HP_MULT) * practicalDPS(state.player));
    this.maxHp = this.hp;
    this.size = 60 + Math.min(value * 0.3, 40);
    this.speed = 0.4 + Math.min(value * 0.005, 0.6);
    this.damage = Math.floor((12 + 2.4 * wave) * 5);
    this.type = 'boss';
    this.font = NUMBER_FONTS[randInt(0, NUMBER_FONTS.length - 1)];
    this.angle = 0;
    this.wobble = rand(0, 100);
    this.hitFlash = 0;
    this.fractionGcd = 1;       // A3: gcd factor applied to the hp/max readout
    this.fractionFlash = 0;     // A3: gold-flash timer (s) on the phase change
    this.dead = false;
    this.dying = false;
    this.deathTimer = 0;
    this._killSoundTimeout = null;
    this.phase = 1;
    this.attackTimer = 2.0 + rand(0, 1);
    // 2026-08-07 (game-improvement): learnable attack pattern state — the
    // boss cycles a fixed sequence (readable rhythm), with distance overrides
    // and an anti-repeat rule (see the attack decision in update()).
    this.patternIndex = 0;
    this.lastWindupType = null;
    this.displayNumber = this.identity.symbol;
    this.chargeDir = 0;
    this.charging = false;
    this.chargeTimer = 0;
    this.windupTimer = 0;
    this.windupDir = 0;
    this.windupType = null;
    this.closing = false;
    this.closingTimer = 0;
    this.closingSpeed = 0;
    this.summonTimer = 0;
    this.splitTriggered = false;
    this.hazardTimer = 0;
    this.hazards = [];
    this.undefinedTimer = 0;
    this.undefinedTarget = randInt(10, 100);
    this.undefinedInvulnTimer = 0;
    this.undefinedMisses = 0;
    this.undefinedLocked = false;
    this.transitioning = false;
    this.phaseTransitionTimer = 0;
    // ── W5 identity state (initialized for every boss; inert off-identity) ──
    this.baseDamage = this.damage;
    this.factDamageMult = 1;
    // ∫ (30): persistent zones + integrate cadence
    this.accumZones = [];
    this.zoneLayTimer = ACCUM_LAY_INTERVAL;
    this.integrateTimer = ACCUM_INTEGRATE_P1;
    this.integrateTelegraph = 0;
    // π (35): expanding rings + Fibonacci-spiral hop lattice
    this.rings = [];
    this.ringTimer = PI_RING_INTERVAL;
    this.ringCount = 0;
    this.piIndex = 0;
    this.piTrio = PI_DIGITS.slice(0, 3).join('.'); // PI_DIGITS is an array of digit chars
    this.ringsPerHop = 3;
    this.ringsSinceHop = 0;
    this.hopsDone = 0;
    this.hopIndex = 0;
    this.hopTarget = null;
    this.closingWindup = 0;
    // n! (40): growth tick cadence + P2 spread volley
    this.factCount = 0;
    this.tickTimer = FACT_TICK_P1;
    this.volleyTimer = FACT_VOLLEY_INTERVAL;
    // |x| (45): mirror tracking + line-reflection shots
    this.mirrorPx = state.player ? state.player.x : 0;
    this.mirrorPy = state.player ? state.player.y : 0;
    this.mirrorWindup = 0;
    this.shotTimer = MIRROR_SHOT_INTERVAL;
    this.secondMirror = false;
    this.anchorFlash = 0;
    // % (50): remainder digit gate + P2 digit timer
    this.remainderDigit = 0;
    this.digitTimer = REM_DIGIT_PERIOD;
    this.spiralOffset = 0;
    // W8 alternate boss state (inert for W1-W7 identities).
    this.convergenceGauge = 0;
    this.convergenceLocked = false;
    this.convergenceShots = 0;
    this.nullsetSectors = [];
    this.nullsetPermanent = false;
    this.powerMultiplier = 1;
    this.powerCounterStun = 0;
    this.powerExponent = 0;
    if (bossWave === 35) this.displayNumber = this.piTrio;
    if (bossWave === 50) this.displayNumber = '0';
  }

  takeDamage(dmg, playerRef, source) {
    if (this.dead || this.dying) return false;
    playerRef = playerRef || state.player;
    const bossWave = this.wave - (this.wave % 5) || 5;
    if (bossWave === 55) {
      this.convergenceGauge = 0;
      this.convergenceLocked = false;
      this.convergenceShots = 0;
    }
    if (bossWave === 65 && source === 'counter') {
      this.powerCounterStun = 0.45;
      this.powerMultiplier = 1;
      this.powerExponent = 0;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 18, 'COUNTER-STUN', '#06a', 0.8, null, 14));
    }
    if (bossWave === 25 && this.undefinedInvulnTimer <= 0) {
      const val = Math.floor(playerRef ? playerRef.value : 0);
      if (Math.abs(val - this.undefinedTarget) > 5) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `≠ ${this.undefinedTarget}`, '#bbb', 0.3, null, 14));
        return true;
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 30, `= ${this.undefinedTarget}`, '#444', 0.5, null, 16));
      this.undefinedInvulnTimer = 1.0;
      this.undefinedMisses = 0;
      this.undefinedLocked = false;
    }
    // % REMAINDER (50): damage only lands while the displayed remainder digit
    // is EVEN. An odd digit blocks the hit and reflects a fraction back at
    // the player (the "≠" tick). Readable, RNG-free damage gating.
    if (bossWave === 65 && this.powerCounterStun <= 0) {
      const mult = Number.isFinite(this.powerMultiplier) ? this.powerMultiplier : 1;
      dmg *= mult;
    }
    if (bossWave === 50) {
      if (this.remainderDigit % 2 === 1) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `≠ ${this.remainderDigit}`, '#d44', 0.4, null, 14));
        const reflect = dmg * (this.phase === 2 ? REM_REFLECT_P2 : REM_REFLECT);
        if (playerRef && reflect > 0) playerRef.takeDamage(reflect, 'boss');
        return true;
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 30, `= ${this.remainderDigit}`, '#444', 0.5, null, 16));
    }
    this.hp -= dmg;
    if (bossWave === 65 && source !== 'counter') {
      this.powerMultiplier = Math.min(POWER_DAMAGE_CAP, (Number.isFinite(this.powerMultiplier) ? this.powerMultiplier : 1) * 1.25);
      this.powerExponent = Math.min(4, this.powerExponent + 1);
    }
    this.hitFlash = 0.1;
    state.hitstop = 0.05;
    for (let i = 0; i < 8; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-5, 5), rand(-5, 5),
        rand(3, 7), '#444', rand(0.2, 0.5)
      ));
    }
    if (this.hp <= 0) this.die(playerRef);
    return true;
  }

  die(playerRef) {
    if (this.dead || this.dying) return;
    playerRef = playerRef || state.player;
    clearTimeout(this._killSoundTimeout);

    const remainingBosses = state.enemies.filter(e => e instanceof Boss && !e.dead && !e.dying && e !== this);
    if (this.splitTriggered) {
      // Split copies vanish instantly — the death zoom is reserved for the
      // main boss's kill moment.
      this.dead = true;
      if (remainingBosses.length === 0) {
        state.bossActive = false;
        hideBossNameplate();
      }
      state.screenShake = Math.min(state.screenShake + 2, 6);
      playKill(playerRef ? playerRef.value : 0);
      for (let i = 0; i < 12; i++) {
        const a = rand(0, Math.PI * 2);
        state.particles.push(new Particle(
          this.x + rand(-8, 8), this.y + rand(-8, 8),
          Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8),
          rand(3, 8), '#444', rand(0.4, 0.8)
        ));
      }
      return;
    }

    this.dying = true;
    this.deathTimer = 0.9;

    if (remainingBosses.length === 0) {
      state.bossActive = false;
    }
    
    state.bossesDefeated = (state.bossesDefeated || 0) + 1;
    state.screenShake = 10;
    state.flashAlpha = 0.6;
    state.hitstop = 0.15;
    // NOTE: cameraZoom is NOT set here — the dying branch in update() ramps
    // it smoothly from its current value up to 2.0 over ~0.33s, so the kill
    // reads as a zoom-in instead of a hard pop. It decays back in camera.js.
    hideBossNameplate();

    const absorbed = this.value * 3;
    playerRef.value += absorbed;
    playerRef.maxHp += absorbed * 0.24;
    state.score += absorbed * 20;
    state.kills++;
    state.combo += 5;
    state.comboTimer = 3;

    hooks.emit('bossDefeat', this);
    // W4 BOSS GAUNTLET sequencing signals (Task A → E):
    //  - 'gauntletBossDefeat' fires on every gauntlet boss kill — Task E
    //    does not even need it: the normal wave-clear check then runs
    //    endWave() → 8s rest → startWave() → the next rotated boss, all in
    //    wave.js/main.js automatically (Task E's landed win trigger is the
    //    6th bossDefeat = one full 5→10→15→20→25→5 rotation cycle).
    //  - 'gauntletClear' fires when the wave-25 identity dies — the win
    //    signal the plan requires (available to Task E's epilogue if the
    //    win should land at UNDEFINED instead of the 6th defeat). NOTE:
    //    waveState is deliberately NOT mutated here — a non-'active'
    //    waveState would block the main.js wave-clear check and starve the
    //    6th boss, deadlocking Task E's count-based win.
    if (state.gameMode === 'gauntlet') {
      hooks.emit('gauntletBossDefeat', this);
      const gWave = this.wave - (this.wave % 5) || 5;
      if (gWave === 25) hooks.emit('gauntletClear', this);
    }
    state.particles.push(new NumberCascade(this.x, this.y, this.value, '#d22'));

    for (let i = 0; i < 60; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(3, 12);
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(4, 12),
        ['#222', '#444', '#666', '#888'][randInt(0, 3)],
        rand(0.8, 2.0)
      ));
    }

    const bossWave = this.wave - (this.wave % 5) || 5;
    const defLine = BOSS_DEFEAT_LINES[bossWave] || '...it returns to nothing.';
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 90, defLine, '#777', 3.0, null, 16));
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `ABSORBED! +${absorbed}`, '#111', 2.5, null, 36));
    playKill(playerRef ? playerRef.value : 0);
    this._killSoundTimeout = setTimeout(() => playKill(playerRef ? playerRef.value : 0), 150);
  }

  update(dt) {
    if (this.dead) return false;
    // 2026-08-07 (game-improvement): per-frame player velocity tracking for
    // lead aiming. Stored as _curPx/_curPy (this frame) + _prevPx/_prevPy
    // (last frame) so leadTarget() can predict where the player is heading
    // even on the FIRST volley (previously velocity was only sampled when a
    // volley fired, so the first shot always had zero lead).
    if (state.player) {
      this._prevPx = this._curPx ?? state.player.x;
      this._prevPy = this._curPy ?? state.player.y;
      this._curPx = state.player.x;
      this._curPy = state.player.y;
    }
    if (this.dying) {
      this.deathTimer -= dt;
      state.cameraZoom = Math.min(2.0, state.cameraZoom + dt * 6);
      if (this.deathTimer <= 0) {
        this.dead = true;
        clearTimeout(this._killSoundTimeout);
        return false;
      }
      return true;
    }
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.fractionFlash = Math.max(0, this.fractionFlash - dt);
    this.wobble += dt * 2;

    const player = state.player;
    if (!player) return true;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);
    const bossWave = this.wave - (this.wave % 5) || 5;
    const moveSpeed = this.speed * (this.phase === 2 ? 1.35 : 1);
    if (bossWave === 65 && this.powerCounterStun > 0) {
      this.powerCounterStun = Math.max(0, this.powerCounterStun - dt);
    }
    if (bossWave === 60 && this.hp <= this.maxHp * 0.3) this.nullsetPermanent = true;

    if (this.hp <= this.maxHp * 0.5 && this.phase === 1 && !this.transitioning && bossWave !== 15 && !this.secondMirror) {
      this.transitioning = true;
      this.phaseTransitionTimer = 1.0;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, '⚠ WARNING', '#ff4444', 1.2, null, 32));
    }
    if (this.transitioning) {
      this.phaseTransitionTimer -= dt;
      if (this.phaseTransitionTimer <= 0) {
        this.transitioning = false;
        this.phase = 2;
        // A3: the hp/max fraction simplifies ONCE at the phase change (via
        // gcd) and stays simplified; brief gold flash on the fraction text.
        this.fractionGcd = gcd(this.hp, this.maxHp);
        this.fractionFlash = 0.6;
        playBossPhaseStinger();
        state.screenShake = 15;
        state.flashAlpha = 0.8;
        state.hitstop = 0.12;
        state.floatingTexts.push(new FloatingText(W / 2, H / 2, '⚠ PHASE 2: UNLEASHED', '#ff2222', 1.5, null, 36));
        for (let i = 0; i < 40; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(
            this.x, this.y, Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
            rand(3, 8), '#ff4444', rand(0.3, 0.6)
          ));
        }
        // |x| MIRROR P2: the second mirror joins at half HP, mirrored about
        // the opposite axis (vertical line through the arena center). Pushed
        // through _spawnQueue (mid-update spawns must never touch the live
        // enemies array directly).
        if (bossWave === 45 && player) {
          const copy = new Boss(this.value, W - player.x, H - player.y, 45);
          copy.secondMirror = true;
          copy.hp = Math.floor(this.maxHp * 0.5);
          copy.maxHp = copy.hp;
          copy.speed = this.speed * 0.9;
          (state._spawnQueue ||= []).push(copy);
          state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 60, 'MIRROR ×2', '#555', 1.2, null, 24));
        }
      }
    }

    // Attack system: every attack goes through a windup (standing telegraph)
    // BEFORE any movement, so the tell always precedes the threat. A kiting
    // player (d >= 350) gets a closing burst — a sprint faster than the
    // player — followed by a real charge; the boss never idles without a
    // pending attack while the player is alive.
    if (this.windupTimer > 0) {
      this.windupTimer -= dt;
      if (this.windupTimer <= 0) {
        if (this.windupType === 'close') {
          this.windupType = null;
          this.closing = true;
          this.closingTimer = this.phase === 2 ? 1.2 : 0.9;
          this.closingSpeed = this.speed * (this.phase === 2 ? 3.5 : 3.0);
          this.closingDir = this.windupDir;
        } else if (bossWave === 50) {
          // % REMAINDER: the charge is replaced by the fan/spiral volley —
          // the windup arc is its telegraph (digit + countdown in draw()).
          this.windupType = null;
          this.fireRemainderVolley(player);
        } else {
          this.windupType = null;
          this.charging = true;
          this.chargeDir = this.windupDir;
          this.chargeTimer = (this.phase === 2 ? 0.45 : 0.35) + rand(0, 0.2);
        }
      }
    }

    if (bossWave === 35) {
      // π TRANSCENDENTAL: rings + hops + closing burst — no shared chase or
      // charge machinery (it never chases).
      this.ringsPerHop = this.phase === 2 ? 2 : 3;
      this.updatePi(dt, player);
    } else if (bossWave === 55) {
      // THE CONVERGENCE: cleanly avoided charges are counted; four locks the
      // next attack onto the player's current position until it lands.
      if (this.convergenceLocked && this.windupTimer > 0 && player) {
        this.windupDir = Math.atan2(player.y - this.y, player.x - this.x);
      }
      this.updateConvergence(dt, player);
    } else if (bossWave === 60) {
      this.updateNullset(dt, player);
    } else if (bossWave === 65) {
      this.updatePower(dt, player);
    } else if (bossWave === 45) {
      // |x| MIRROR: movement copies the player's delta; attacks are the
      // line-reflection shots. No shared chase/charge either.
      this.updateMirror(dt, player);
    } else if (this.charging) {
      const chargeSpeed = this.speed * 4 * (this.phase === 2 ? 1.15 : 1);
      this.x += Math.cos(this.chargeDir) * chargeSpeed * dt * 60;
      this.y += Math.sin(this.chargeDir) * chargeSpeed * dt * 60;
      this.chargeTimer -= dt;
      if (this.chargeTimer <= 0) this.charging = false;
    } else if (this.closing) {
      const cdx = player.x - this.x;
      const cdy = player.y - this.y;
      const cd = Math.hypot(cdx, cdy);
      if (cd > 0) {
        this.x += (cdx / cd) * this.closingSpeed * dt * 60;
        this.y += (cdy / cd) * this.closingSpeed * dt * 60;
      }
      this.closingTimer -= dt;
      if (this.closingTimer <= 0 || cd < 300) {
        this.closing = false;
        this.windupTimer = 0.35;
        this.windupDir = Math.atan2(player.y - this.y, player.x - this.x);
        this.windupType = 'charge';
      }
    } else if (this.windupTimer <= 0) {
      this.attackTimer -= dt;
      if (this.attackTimer <= 0) {
        // 2026-08-07 (game-improvement): attack SELECTION is now a learnable
        // pattern instead of a bare distance threshold with 0-1s timing
        // jitter (which read as random hits). The boss cycles a fixed
        // sequence, overridden only for fairness (never charge from across
        // the arena, never retreat while adjacent), with an anti-repeat rule
        // so the rhythm is readable and dodgeable.
        const seq = this.phase === 2
          ? ['charge', 'close', 'charge', 'charge']
          : ['close', 'charge', 'close', 'charge'];
        let choice = seq[this.patternIndex % seq.length];
        this.patternIndex++;
        // Distance overrides win over the pattern AND the anti-repeat rule —
        // fairness first: kiting players get chased, adjacent players rushed.
        let overridden = false;
        if (d > 380) { choice = 'close'; overridden = true; }
        else if (d < 180) { choice = 'charge'; overridden = true; }
        if (!overridden && choice === this.lastWindupType && seq.length > 1) {
          choice = choice === 'charge' ? 'close' : 'charge';
        }
        this.lastWindupType = choice;
        this.attackTimer = (bossWave === 25 ? 1.5 : bossWave === 50 ? 2.2 : this.phase === 2 ? 1.6 : 2.5) + rand(0, 0.4);
        this.windupTimer = 0.35;
        this.windupDir = Math.atan2(dy, dx);
        this.windupType = choice;
        state.cameraZoom = Math.max(state.cameraZoom || 0, 0.6);
        for (let i = 0; i < 10; i++) {
          state.particles.push(new Particle(
            this.x + rand(-10, 10), this.y + rand(-10, 10),
            rand(-1, 1), rand(-1, 1),
            rand(3, 8), '#666', rand(0.4, 0.8)
          ));
        }
      }
      if (d > 0) {
        this.x += (dx / d) * moveSpeed * dt * 60;
        this.y += (dy / d) * moveSpeed * dt * 60;
      }
    }

    if (bossWave === 5) {
      this.summonTimer -= dt;
      if (this.summonTimer <= 0 && state.enemies.filter(e => !e.dead).length < 12) {
        this.summonTimer = 4.0;
        const minion = new Enemy(Math.max(1, Math.floor(this.value * 0.15)), this.x + rand(-40, 40), this.y + rand(-40, 40), 'normal');
        (state._spawnQueue ||= []).push(minion);
      }
    }

    if (bossWave === 10) {
      if (d < 150 && player.value > 0 && !(player.invincible > 0)) {
        const drainAmt = 1.5 * dt;
        player.value = Math.max(0, player.value - drainAmt);
        for (let i = 0; i < 3; i++) {
          state.particles.push(new Particle(
            player.x + rand(-8, 8), player.y + rand(-8, 8),
            rand(-1, 1), rand(-1, 1),
            rand(2, 4), 'rgba(100,80,80,0.3)', rand(0.3, 0.6)
          ));
        }
      }
    }

    if (bossWave === 15 && !this.splitTriggered && this.hp <= this.maxHp * 0.5) {
      this.splitTriggered = true;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, '× ×', '#555', 1.0, null, 28));
      for (let i = 0; i < 2; i++) {
        const copy = new Boss(this.value, this.x + rand(-30, 30), this.y + rand(-30, 30), this.wave);
        copy.hp = Math.floor(this.maxHp * 0.3);
        copy.maxHp = copy.hp;
        copy.size = this.size * 0.7;
        copy.speed = this.speed * 1.3;
        copy.splitTriggered = true;
        (state._spawnQueue ||= []).push(copy);
      }
      this.hp = 0;
      this.dead = true;
      const absorbed = this.value * 3;
      if (player) {
        player.value += absorbed;
        player.maxHp += absorbed * 0.24;
      }
      state.score += absorbed * 20;
      state.kills++;
      state.combo += 5;
      state.comboTimer = 3;
      state.bossesDefeated = (state.bossesDefeated || 0) + 1;
      hooks.emit('bossDefeat', this);
      // W4 GAUNTLET: the ×-boss dies at its split — emit the gauntlet signal
      // here too so Task E's sequencing sees every gauntlet boss kill (the
      // split copies die with splitTriggered set and early-return in die(),
      // so this fires exactly once per 15-boss).
      if (state.gameMode === 'gauntlet') hooks.emit('gauntletBossDefeat', this);
      state.particles.push(new NumberCascade(this.x, this.y, this.value, '#d22'));
      state.screenShake = 10;
      state.flashAlpha = 0.6;
      state.hitstop = 0.15;
      state.cameraZoom = 2.0;
      hideBossNameplate();
      const defLine = BOSS_DEFEAT_LINES[15] || '...it returns to nothing.';
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 90, defLine, '#777', 3.0, null, 16));
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `ABSORBED! +${absorbed}`, '#111', 2.5, null, 36));
      return true;
    }

    if (bossWave === 20) {
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = 3.0;
        // 2026-08-07 (game-improvement): targeted zoning — the ÷ hazard lands
        // NEAR the player (telegraphed by the '÷ ZONE' text), cutting off the
        // escape route instead of appearing at a random arena point.
        const hx = player ? Math.max(70, Math.min(W - 70, player.x + rand(-60, 60))) : rand(80, W - 80);
        const hy = player ? Math.max(70, Math.min(H - 70, player.y + rand(-60, 60))) : rand(80, H - 80);
        this.hazards.push({ x: hx, y: hy, radius: 60, life: 4.0 });
        state.floatingTexts.push(new FloatingText(hx, hy - 20, '÷ ZONE', '#888', 0.8, null, 14));
      }
      this.hazards = this.hazards.filter(h => {
        h.life -= dt;
        if (h.life > 0 && player && Math.hypot(player.x - h.x, player.y - h.y) < h.radius) {
          player.takeDamage(this.damage * 0.3 * dt, 'boss');
        }
        return h.life > 0;
      });
    }

    if (bossWave === 25) {
      this.undefinedTimer += dt;
      if (this.undefinedTimer > 0.5) {
        this.undefinedTimer = 0;
        if (!this.undefinedLocked) {
          const v = Math.floor(player.value);
          const rangeMax = Math.max(20, Math.floor(v * 0.5 + 10));
          this.undefinedTarget = randInt(10, rangeMax);
          if (Math.abs(v - this.undefinedTarget) > 5) {
            this.undefinedMisses++;
            if (state.eventType === 'ledgerW25' && state.enemies.length + (state._spawnQueue || []).length < MAX_ENEMIES_HARD_CAP) {
              const fodder = new Enemy(1, this.x + rand(-30, 30), this.y + rand(-30, 30), 'normal');
              fodder.size *= 0.55;
              fodder.hp = Math.max(1, Math.floor(fodder.hp * 0.35));
              fodder.maxHp = fodder.hp;
              (state._spawnQueue ||= []).push(fodder);
              state._ledgerRerollTick = (state._ledgerRerollTick || -1) + 1;
            }
            if (this.undefinedMisses >= UNDEFINED_LOCK_MISSES) {
              // Softlock escape: after N unmatched rerolls, lock onto a value
              // the player can always hit — no zero-damage state may persist.
              this.undefinedLocked = true;
              this.undefinedTarget = Math.max(0, v);
              state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `LOCK: ${this.undefinedTarget}`, '#c44', 0.8, null, 14));
            }
          } else {
            this.undefinedMisses = 0;
          }
        }
      }
      this.undefinedInvulnTimer -= dt;
    }

    // ∫ ACCUMULATOR (30): lays persistent zones under its chase path and
    // INTEGRATES on a cadence — 0.5s black-fill telegraph, then ALL zones
    // detonate simultaneously (each zone detonates once and is consumed).
    if (bossWave === 30) {
      this.zoneLayTimer -= dt;
      if (this.zoneLayTimer <= 0 && this.accumZones.length < ACCUM_MAX_ZONES) {
        this.zoneLayTimer = ACCUM_LAY_INTERVAL;
        this.accumZones.push({ x: this.x, y: this.y, life: this.phase === 2 ? ACCUM_DECAY_P2 : ACCUM_DECAY_P1 });
      }
      this.accumZones = this.accumZones.filter(z => (z.life -= dt) > 0);
      if (this.integrateTelegraph > 0) {
        this.integrateTelegraph -= dt;
        if (this.integrateTelegraph <= 0) this.detonateZones(player);
      } else {
        this.integrateTimer -= dt;
        if (this.integrateTimer <= 0) {
          this.integrateTimer = this.phase === 2 ? ACCUM_INTEGRATE_P2 : ACCUM_INTEGRATE_P1;
          this.integrateTelegraph = ACCUM_TELEGRAPH;
          // Slow homing shot at the player's position BEFORE integrating —
          // it forces movement into the un-painted space.
          if (player) {
            const a = Math.atan2(player.y - this.y, player.x - this.x);
            state.projectiles.push(new EnemyProjectile(this.x, this.y, a, this.shotValue(0.5), { turnRate: ACCUM_HOMING_TURN }));
          }
        }
      }
    }

    // n! GRANDFACTORIAL (40): periodic factorialization ticks (size/damage/
    // speed grow, HP never refills) + P2 3-shot spread volley.
    if (bossWave === 40) {
      this.tickTimer -= dt;
      if (this.tickTimer <= 0) {
        this.tickTimer = this.phase === 2 ? FACT_TICK_P2 : FACT_TICK_P1;
        this.factTick();
      }
      if (this.phase === 2) {
        this.volleyTimer -= dt;
        if (this.volleyTimer <= 0) {
          this.volleyTimer = FACT_VOLLEY_INTERVAL;
          this.fireSpreadVolley(player, 3);
        }
      }
    }

    // % REMAINDER (50): P2 digits cycle on a fixed 2s timer, independent of
    // attacks (P1 advances per volley in fireRemainderVolley).
    if (bossWave === 50 && this.phase === 2) {
      this.digitTimer -= dt;
      if (this.digitTimer <= 0) {
        this.digitTimer = REM_DIGIT_PERIOD;
        this.remainderDigit = (this.remainderDigit + 1) % REM_DIGIT_COUNT;
        this.displayNumber = String(this.remainderDigit);
      }
    }

    this.x = Math.max(-60, Math.min(W + 60, this.x));
    this.y = Math.max(-60, Math.min(H + 60, this.y));

    const finalD = Math.hypot(player.x - this.x, player.y - this.y);
    if (finalD < this.size * 0.4 + player.size * 0.5) {
      if (!(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        if (bossWave === 10) {
          if (player.value > 0 && !(player.invincible > 0)) player.value = Math.max(0, player.value - this.damage * 0.5);
        } else if (bossWave === 45) {
          // |x| MIRROR contact: 0.5× damage + re-anchor — the boss snaps to
          // its mirrored position (no additional damage; the mirror geometry
          // simply resets, so contact cannot pin the player against a wall).
          player.takeDamage(this.damage * 0.5, 'boss');
          const mp = this.mirrorOf(player);
          this.x = mp.x;
          this.y = mp.y;
          this.anchorFlash = 0.3;
        } else {
          const powerMult = bossWave === 65 ? (Number.isFinite(this.powerMultiplier) ? this.powerMultiplier : 1) : 1;
          player.takeDamage(this.damage * powerMult * (this.charging ? 2 : 0.5) * (this.phase === 2 ? 1.25 : 1), 'boss');
          if (bossWave === 65) {
            this.powerMultiplier = Math.min(POWER_DAMAGE_CAP, this.powerMultiplier * 1.25);
            this.powerExponent = Math.min(4, this.powerExponent + 1);
          }
        }
      }
    }

    return true;
  }

  // W8 alternate identities. These use only dt and the existing seeded rand
  // stream; no wall-clock state is consulted by gameplay.
  updateConvergence(dt, player) {
    if (this.charging) {
      const before = Math.hypot(player.x - this.x, player.y - this.y);
      this.x += Math.cos(this.chargeDir) * this.speed * 4 * dt * 60;
      this.y += Math.sin(this.chargeDir) * this.speed * 4 * dt * 60;
      this.chargeTimer -= dt;
      if (this.chargeTimer <= 0) {
        this.charging = false;
        const after = Math.hypot(player.x - this.x, player.y - this.y);
        if (before > this.size + player.size && after > this.size + player.size) {
          this.convergenceGauge = Math.min(CONVERGENCE_LOCK, this.convergenceGauge + 1);
          if (this.convergenceGauge >= CONVERGENCE_LOCK) this.convergenceLocked = true;
        }
      }
      return;
    }
    if (this.windupTimer <= 0) {
      this.attackTimer -= dt;
      if (this.attackTimer <= 0) {
        this.attackTimer = (this.phase === 2 ? 1.4 : 2.2) + rand(0, 0.6);
        this.windupTimer = 0.35;
        this.windupDir = Math.atan2(player.y - this.y, player.x - this.x);
        this.windupType = 'charge';
      }
    }
    if (this.windupTimer > 0) {
      this.windupTimer -= dt;
      if (this.windupTimer <= 0) {
        this.charging = true;
        this.chargeTimer = 0.35;
        if (this.convergenceLocked) this.convergenceShots++;
      }
    }
    const d = Math.hypot(player.x - this.x, player.y - this.y);
    if (d > 0 && !this.charging && this.windupTimer <= 0) {
      this.x += (player.x - this.x) / d * this.speed * dt * 60;
      this.y += (player.y - this.y) / d * this.speed * dt * 60;
    }
  }

  updateNullset(dt, player) {
    const cancelled = this.nullsetPermanent ? NULLSET_SECTOR_COUNT : Math.min(NULLSET_SECTOR_COUNT, Math.floor((1 - this.hp / this.maxHp) * NULLSET_SECTOR_COUNT));
    this.nullsetSectors = Array.from({ length: cancelled }, (_, i) => i);
    const a = Math.atan2(player.y - H / 2, player.x - W / 2);
    const sector = Math.floor(((a + Math.PI) / (Math.PI * 2)) * NULLSET_SECTOR_COUNT) % NULLSET_SECTOR_COUNT;
    if (this.nullsetSectors.includes(sector) && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
      player.takeDamage(this.damage * 0.18 * dt, 'boss');
    }
    const d = Math.hypot(player.x - this.x, player.y - this.y);
    if (d > 0) { this.x += (player.x - this.x) / d * this.speed * dt * 60; this.y += (player.y - this.y) / d * this.speed * dt * 60; }
  }

  updatePower(dt, player) {
    const d = Math.hypot(player.x - this.x, player.y - this.y);
    if (this.powerCounterStun <= 0 && d > 0) { this.x += (player.x - this.x) / d * this.speed * dt * 60; this.y += (player.y - this.y) / d * this.speed * dt * 60; }
    this.attackTimer -= dt;
    if (this.attackTimer <= 0) { this.attackTimer = 2.2 + rand(0, 0.5); this.windupTimer = 0.35; this.windupDir = Math.atan2(player.y - this.y, player.x - this.x); }
  }

  // EnemyProjectile `value` that deals `this.damage * mult` on hit (the
  // projectile formula is value × 5 × getDamageMult, evaluated at hit time).
  shotValue(mult) {
    return Math.max(1, Math.round(this.damage * mult / (5 * getDamageMult())));
  }

  // ∫ ACCUMULATOR: the INTEGRATE detonation — every alive zone bursts once
  // (0.5× damage inside its radius, phaseIntangible-gated) and is consumed.
  detonateZones(player) {
    if (this.accumZones.length === 0) return;
    let playerHit = false;
    for (const z of this.accumZones) {
      if (player && !playerHit && Math.hypot(player.x - z.x, player.y - z.y) < ACCUM_ZONE_RADIUS) {
        playerHit = true;
      }
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2);
        state.particles.push(new Particle(
          z.x + Math.cos(a) * rand(0, ACCUM_ZONE_RADIUS), z.y + Math.sin(a) * rand(0, ACCUM_ZONE_RADIUS),
          Math.cos(a) * rand(2, 6), Math.sin(a) * rand(2, 6),
          rand(2, 5), '#333', rand(0.3, 0.7)
        ));
      }
    }
    if (player && playerHit && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
      player.takeDamage(this.damage * 0.5, 'boss');
    }
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, '∫!', '#333', 0.8, null, 20));
    this.accumZones = [];
  }

  // π TRANSCENDENTAL update: expanding rings (cap PI_RING_CAP), Fibonacci-
  // spiral hops, and a closing burst after PI_HOPS_PER_BURST hops. The rings
  // are arena-space objects — snapshots of positions, so mirrored rings keep
  // expanding even as the boss hops away from them.
  updatePi(dt, player) {
    for (const ring of this.rings) {
      const prevR = ring.r;
      ring.t += dt;
      ring.r += ring.speed * dt;
      if (!ring.hitPlayer && player &&
          !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        const dRing = Math.hypot(player.x - ring.x, player.y - ring.y);
        if (dRing <= ring.r && dRing > prevR - 1) {
          ring.hitPlayer = true;
          player.takeDamage(this.damage * PI_RING_DMG, 'boss');
        }
      }
    }
    this.rings = this.rings.filter(r => r.r < PI_RING_MAX_R && r.t < PI_RING_LIFE);
    this.ringTimer -= dt;
    if (this.ringTimer <= 0) {
      if (this.rings.length < PI_RING_CAP) {
        this.ringTimer = PI_RING_INTERVAL;
        this.emitPiRing();
      } else {
        this.ringTimer = 0.1; // ring slots full — retry shortly
      }
    }

    if (this.closingWindup > 0) {
      this.closingWindup -= dt;
      if (this.closingWindup <= 0) {
        this.closing = true;
        this.closingTimer = this.phase === 2 ? 1.2 : 0.9;
        this.closingSpeed = this.speed * (this.phase === 2 ? 3.5 : 3.0);
        this.closingDir = Math.atan2(player.y - this.y, player.x - this.x);
      }
    } else if (this.closing) {
      const cdx = player.x - this.x;
      const cdy = player.y - this.y;
      const cd = Math.hypot(cdx, cdy);
      if (cd > 0) {
        this.x += (cdx / cd) * (this.closingSpeed / 60) * dt * 60;
        this.y += (cdy / cd) * (this.closingSpeed / 60) * dt * 60;
      }
      this.closingTimer -= dt;
      if (this.closingTimer <= 0 || cd < 300) {
        this.closing = false;
        this.hopsDone = 0;
        this.ringsSinceHop = 0;
      }
    } else if (this.hopTarget) {
      const hdx = this.hopTarget.x - this.x;
      const hdy = this.hopTarget.y - this.y;
      const hd = Math.hypot(hdx, hdy);
      if (hd < 8) {
        this.hopTarget = null;
        this.hopsDone++;
        if (this.hopsDone >= PI_HOPS_PER_BURST) {
          this.closingWindup = 0.35;
          this.hopsDone = 0;
        }
      } else {
        this.x += (hdx / hd) * (PI_HOP_SPEED / 60) * dt * 60;
        this.y += (hdy / hd) * (PI_HOP_SPEED / 60) * dt * 60;
      }
    } else if (this.ringsSinceHop >= this.ringsPerHop) {
      this.ringsSinceHop = 0;
      this.hopTarget = this.nextHopTarget();
    }
  }

  emitPiRing() {
    const trio = PI_DIGITS.slice(this.piIndex, this.piIndex + 3);
    this.piTrio = trio;
    this.displayNumber = trio.join('.');
    const d0 = parseInt(trio[0], 10);
    const thickness = 3 + d0 * 2;
    const speed = PI_RING_SPEED * (this.phase === 2 ? 1.3 : 1);
    this.rings.push({ x: this.x, y: this.y, r: PI_RING_START, t: 0, speed, thickness, hitPlayer: false });
    this.ringsSinceHop++;
    this.ringCount++;
    this.piIndex = (this.piIndex + 1) % (PI_DIGITS.length - 3);
    if (this.phase === 2) {
      // P2 UNLEASHED: a second ring from the mirrored point across the arena.
      this.rings.push({ x: W - this.x, y: H - this.y, r: PI_RING_START, t: 0, speed, thickness, hitPlayer: false });
      this.ringsSinceHop++;
      this.ringCount++;
    }
  }

  nextHopTarget() {
    const fibR = PI_HOP_RADII[this.hopIndex % PI_HOP_RADII.length];
    const a = this.hopIndex * FIB_HOP_ANGLE;
    this.hopIndex++;
    return {
      x: clamp(W / 2 + Math.cos(a) * fibR, 60, W - 60),
      y: clamp(H / 2 + Math.sin(a) * fibR, 60, H - 60)
    };
  }

  // |x| MIRROR: the mirrored position of a point under this mirror's symmetry.
  // Main mirror = point reflection about the arena center; the P2 second
  // mirror = reflection about the vertical center line ("opposite axis").
  mirrorOf(p) {
    if (this.secondMirror) return { x: W - p.x, y: p.y };
    return { x: W - p.x, y: H - p.y };
  }

  // Anti-mirror (P2 double-prediction): both mirrors' symmetries composed —
  // point reflection then axis reflection resolves to the horizontal center
  // line reflection, so the anti-mirror of (x, y) is (x, H - y).
  antiMirrorOf(p) {
    return { x: p.x, y: H - p.y };
  }

  updateMirror(dt, player) {
    const pdx = player.x - this.mirrorPx;
    const pdy = player.y - this.mirrorPy;
    this.mirrorPx = player.x;
    this.mirrorPy = player.y;
    this.x -= pdx * MIRROR_TRACK;
    this.y -= pdy * MIRROR_TRACK;
    this.anchorFlash = Math.max(0, this.anchorFlash - dt);
    if (this.mirrorWindup > 0) {
      this.mirrorWindup -= dt;
      if (this.mirrorWindup <= 0) this.fireMirrorShot(player);
    } else {
      this.shotTimer -= dt;
      if (this.shotTimer <= 0) {
        this.shotTimer = MIRROR_SHOT_INTERVAL;
        this.mirrorWindup = MIRROR_WINDUP;
      }
    }
  }

  fireMirrorShot(player) {
    // 2026-08-07: the mirror aims at the LED of the player's reflected
    // position (mirrorOf already mirrors; the lead keeps it from being a
    // pure tracking shot that never lands).
    const lead = this.leadTarget(player);
    const base = this.phase === 2 ? this.antiMirrorOf(player) : this.mirrorOf(player);
    const target = { x: base.x + ((lead ? lead.x : player.x) - player.x), y: base.y + ((lead ? lead.y : player.y) - player.y) };
    const a = Math.atan2(target.y - this.y, target.x - this.x);
    state.projectiles.push(new EnemyProjectile(this.x, this.y, a, this.shotValue(0.5)));
  }

  // n! GRANDFACTORIAL: one factorialization tick — size ×(1+count), damage
  // ×(1+count×0.5) capped at FACT_DMG_CAP, speed ×1.04, +1 "k!" ring. HP is
  // deliberately untouched (the race is its output, not its pool).
  factTick() {
    this.factCount++;
    this.size = Math.min(FACT_MAX_SIZE, this.size * (1 + this.factCount));
    this.factDamageMult = Math.min(FACT_DMG_CAP, 1 + this.factCount * 0.5);
    this.damage = Math.floor(this.baseDamage * this.factDamageMult);
    this.speed *= FACT_SPEED_PER_TICK;
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, `n = ${this.factCount}`, '#333', 1.0, null, 20));
    for (let i = 0; i < 14; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        this.x + Math.cos(a) * this.size * 0.6, this.y + Math.sin(a) * this.size * 0.6,
        Math.cos(a) * rand(2, 5), Math.sin(a) * rand(2, 5),
        rand(3, 7), '#444', rand(0.4, 0.8)
      ));
    }
  }

  // 2026-08-07 (game-improvement): aim prediction — the boss leads its
  // volleys by the player's recent velocity so shots land where the player
  // IS GOING, not where they were. Reads as deliberate aim (dodgeable with
  // movement, punished by standing still) instead of random scatter.
  leadTarget(player, leadTime = 0.18) {
    if (!player) return null;
    // Velocity from the per-frame tracking in update() (px/s at 60fps).
    const pvx = (this._curPx ?? player.x) - (this._prevPx ?? player.x);
    const pvy = (this._curPy ?? player.y) - (this._prevPy ?? player.y);
    return {
      x: Math.max(40, Math.min(W - 40, player.x + pvx * 60 * leadTime)),
      y: Math.max(40, Math.min(H - 40, player.y + pvy * 60 * leadTime)),
    };
  }

  fireSpreadVolley(player, n) {
    if (!player) return;
    const lead = this.leadTarget(player);
    const tx = lead ? lead.x : player.x;
    const ty = lead ? lead.y : player.y;
    const baseA = Math.atan2(ty - this.y, tx - this.x);
    const spread = 0.22;
    for (let i = 0; i < n; i++) {
      state.projectiles.push(new EnemyProjectile(this.x, this.y, baseA + (i - (n - 1) / 2) * spread, this.shotValue(0.5)));
    }
  }

  // % REMAINDER: 3-shot fan volley (P1) / 5-shot rotating spiral (P2).
  // Advancing the digit is part of the attack itself (P1 cadence).
  fireRemainderVolley(player) {
    if (!player) return;
    const lead = this.leadTarget(player);
    const tx = lead ? lead.x : player.x;
    const ty = lead ? lead.y : player.y;
    const baseA = Math.atan2(ty - this.y, tx - this.x);
    if (this.phase === 2) {
      for (let i = 0; i < REM_VOLLEY_P2; i++) {
        state.projectiles.push(new EnemyProjectile(this.x, this.y, baseA + (i - (REM_VOLLEY_P2 - 1) / 2) * 0.22 + this.spiralOffset, this.shotValue(0.5)));
      }
      this.spiralOffset += REM_SPIRAL_STEP;
    } else {
      for (let i = 0; i < REM_VOLLEY_P1; i++) {
        state.projectiles.push(new EnemyProjectile(this.x, this.y, baseA + (i - 1) * 0.24, this.shotValue(0.5)));
      }
    }
    this.remainderDigit = (this.remainderDigit + 1) % REM_DIGIT_COUNT;
    this.displayNumber = String(this.remainderDigit);
  }

  draw() {
    if (this.dead) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.hitFlash > 0) ctx.globalAlpha = 0.7;
    if (this.dying) {
      const p = 1 - this.deathTimer / 0.9;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.scale(Math.max(0.2, 1 - p * 0.4), Math.max(0.2, 1 - p * 0.4));
    }

    const bossWave = this.wave - (this.wave % 5) || 5;
    const pulse = Math.sin(Date.now() * 0.003) * 0.5 + 0.5;

    if (bossWave === 5) {
      for (let i = 0; i < 3; i++) {
        const r = this.size * (0.8 + i * 0.3 + pulse * 0.1);
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + i * 0.025})`;
        ctx.lineWidth = 1.5 + i * 0.5;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (bossWave === 10) {
      ctx.strokeStyle = `rgba(0,0,0,${0.06 + pulse * 0.04})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.7, 0, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.0, Math.PI * 0.3, Math.PI * 1.8);
      ctx.stroke();
    } else if (bossWave === 15) {
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + pulse * 0.04})`;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const r = this.size * (0.8 + i * 0.25);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + pulse * 0.03})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-this.size * 0.6, 0); ctx.lineTo(this.size * 0.6, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -this.size * 0.6); ctx.lineTo(0, this.size * 0.6); ctx.stroke();
    } else if (bossWave === 20) {
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + pulse * 0.04})`;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, this.size * (0.7 + i * 0.25), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    } else if (bossWave === 25) {
      // 2026-08-07 (game-improvement): the glitch used the SEEDED rng stream
      // inside draw(), so rendered frames re-ordered sim randomness (browser
      // runs diverged from headless/test runs). Now a deterministic per-frame
      // hash of (x, y, size, frame) drives the glitch — visual-only, and the
      // sim stream stays untouched.
      const f = this.glitchFrame = ((this.glitchFrame | 0) + 1) >>> 0;
      const h1 = (Math.imul(f + Math.floor(this.x * 7 + this.y * 13 + this.size), 2654435761)) >>> 0;
      const h2 = (Math.imul(h1 ^ 0x9e3779b9, 2246822519)) >>> 0;
      const glitch = (h1 % 100) < 15 ? ((h2 % 1000) / 100) - 5 : 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.06 + pulse * 0.06})`;
      ctx.lineWidth = 1.5 + ((h2 >>> 8) % 200) / 100;
      ctx.beginPath();
      ctx.arc(glitch, glitch * 0.5, this.size * (0.7 + pulse * 0.3), 0, Math.PI * 2);
      ctx.stroke();
      const h3 = (Math.imul(h2 ^ 0x85ebca6b, 2246822519)) >>> 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + ((h3 >>> 4) % 50) / 1000})`;
      ctx.setLineDash([1 + ((h3 >>> 9) % 5), 1 + ((h3 >>> 14) % 5)]);
      ctx.beginPath();
      ctx.arc(-glitch * 0.5, glitch, this.size * (0.85 + pulse * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (bossWave === 30) {
      // ∫ ACCUMULATOR glyph: the zone field (faint fills; black fills while
      // the INTEGRATE telegraph is live; arcs fade as the zone decays).
      for (const z of this.accumZones) {
        const lifeFrac = clamp(z.life / (this.phase === 2 ? ACCUM_DECAY_P2 : ACCUM_DECAY_P1), 0, 1);
        ctx.fillStyle = `rgba(0,0,0,${this.integrateTelegraph > 0 ? 0.28 : 0.04})`;
        ctx.beginPath();
        ctx.arc(z.x - this.x, z.y - this.y, ACCUM_ZONE_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + lifeFrac * 0.08})`;
        ctx.lineWidth = 1;
        ctx.setLineDash(this.integrateTelegraph > 0 ? [] : [3, 5]);
        ctx.beginPath();
        ctx.arc(z.x - this.x, z.y - this.y, ACCUM_ZONE_RADIUS, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // U5: countdown numeral (ceil of the seconds left before detonation)
        // in each zone's center while the INTEGRATE telegraph is live.
        if (this.integrateTelegraph > 0) {
          ctx.fillStyle = '#111';
          ctx.font = `bold ${13 * (state.textScale || 1)}px "Times New Roman", serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(Math.ceil(this.integrateTelegraph)), z.x - this.x, z.y - this.y);
        }
      }
      const it = this.integrateTelegraph > 0 ? this.integrateTelegraph / ACCUM_TELEGRAPH : 0;
      if (it > 0) {
        ctx.strokeStyle = `rgba(0,0,0,${0.25 + (1 - it) * 0.3})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, this.size * 0.9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - it));
        ctx.stroke();
      }
    } else if (bossWave === 35) {
      // π TRANSCENDENTAL glyph: the live ring field (thickness from the π
      // digit table) + a marker at the next Fibonacci-spiral hop target.
      for (const ring of this.rings) {
        const fade = clamp(1 - ring.t / PI_RING_LIFE, 0, 1);
        ctx.strokeStyle = `rgba(15,15,15,${0.06 + fade * 0.12})`;
        ctx.lineWidth = ring.thickness;
        ctx.beginPath();
        ctx.arc(ring.x - this.x, ring.y - this.y, ring.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      // U5: countdown numeral (ceil of the seconds before the next ring) at
      // the spawn ring's edge — plus the mirrored spawn edge in P2.
      ctx.fillStyle = '#111';
      ctx.font = `bold ${13 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.ceil(this.ringTimer)), 0, -PI_RING_START);
      if (this.phase === 2) {
        ctx.fillText(String(Math.ceil(this.ringTimer)), W - this.x * 2, H - this.y * 2 - PI_RING_START);
      }
      if (this.hopTarget) {
        ctx.strokeStyle = 'rgba(0,0,0,0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(this.hopTarget.x - this.x, this.hopTarget.y - this.y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (bossWave === 40) {
      // n! GRANDFACTORIAL glyph: countdown ring to the next tick + one
      // "k!" ring per factorial count (growing rings show the current n).
      const tickFrac = clamp(1 - this.tickTimer / (this.phase === 2 ? FACT_TICK_P2 : FACT_TICK_P1), 0, 1);
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.85, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * tickFrac);
      ctx.stroke();
      for (let i = 0; i < this.factCount; i++) {
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + i * 0.025})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, this.size * (0.45 + i * 0.16), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#333';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`n = ${this.factCount}`, 0, -this.size - 36);
    } else if (bossWave === 45) {
      // |x| MIRROR glyph: the faint center mirror-axis crosshair (the only
      // permanent arena tell) + the aim line telegraph of the mirror shot.
      const cx = W / 2 - this.x;
      const cy = H / 2 - this.y;
      ctx.strokeStyle = `rgba(90,90,90,${0.08 + (this.anchorFlash > 0 ? 0.2 : 0)})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - 60, cy); ctx.lineTo(cx + 60, cy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy - 60); ctx.lineTo(cx, cy + 60); ctx.stroke();
      if (this.mirrorWindup > 0 && state.player) {
        const target = this.phase === 2 ? this.antiMirrorOf(state.player) : this.mirrorOf(state.player);
        const len = Math.hypot(target.x - this.x, target.y - this.y);
        const a = Math.atan2(target.y - this.y, target.x - this.x);
        const prog = 1 - this.mirrorWindup / MIRROR_WINDUP;
        ctx.strokeStyle = `rgba(255,80,80,${0.15 + prog * 0.35})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        ctx.stroke();
      }
    } else if (bossWave === 55) {
      ctx.strokeStyle = 'rgba(40,100,180,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, this.size * (1 + this.convergenceGauge * 0.18), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#246'; ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`; ctx.textAlign = 'center';
      ctx.fillText(`lim ${this.convergenceGauge}/${CONVERGENCE_LOCK}`, 0, -this.size - 34);
    } else if (bossWave === 60) {
      for (const sector of this.nullsetSectors) {
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(W / 2 - this.x, H / 2 - this.y, Math.max(W, H), sector * Math.PI / 2, (sector + 1) * Math.PI / 2); ctx.closePath(); ctx.fill();
      }
    } else if (bossWave === 65) {
      ctx.strokeStyle = 'rgba(130,30,30,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, this.size * (1 + this.powerMultiplier * 0.08), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#822'; ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`; ctx.textAlign = 'center';
      ctx.fillText(`^ ×${this.powerMultiplier.toFixed(2)}`, 0, -this.size - 34);
    } else if (bossWave === 50) {
      // % REMAINDER glyph: P2 countdown arc on the digit (dark = safe to hit,
      // red = reflect) — the digit itself is drawn via displayNumber below.
      const frac = clamp(1 - this.digitTimer / REM_DIGIT_PERIOD, 0, 1);
      ctx.strokeStyle = this.remainderDigit % 2 === 0 ? 'rgba(0,0,0,0.2)' : 'rgba(220,30,30,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.05, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
    }

    const hpW = this.size * 1.6;
    const hpH = 5;
    const hpY = -this.size - 15;
    ctx.fillStyle = '#ccc';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = bossWave === 25 ? (Math.sin(Date.now() * 0.01) > 0 ? '#555' : '#222') : '#222';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);

    // A3: hp/max fraction readout above the bar — simplifies once at the
    // P1→P2 phase change and stays simplified; brief gold flash on that
    // transition (accessibilityMode keeps the static color — text-only
    // flash counts as juice). highContrast (when declared) gets dark bold
    // ink + a brighter gold flash.
    let fracColor = '#555';
    const fracFlashing = this.fractionFlash > 0 && state.accessibilityMode !== true;
    if (typeof state.highContrast !== 'undefined' && state.highContrast) {
      fracColor = fracFlashing ? '#ffd700' : '#111';
    } else if (fracFlashing) {
      fracColor = '#d4af37';
    }
    ctx.fillStyle = fracColor;
    ctx.font = `bold ${11 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(fractionText(this.hp, this.maxHp, this.fractionGcd), 0, hpY - 8);

    const fontSize = this.size * 0.5;
    ctx.font = `bold ${fontSize * (state.textScale || 1)}px ${this.font}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const glyphColor = bossWave === 50
      ? (this.remainderDigit % 2 === 0 ? '#111' : '#d22')
      : this.hitFlash > 0 ? '#c44' : this.phase === 2 ? '#d22' : '#111';
    ctx.fillStyle = glyphColor;
    ctx.fillText(this.displayNumber, 0, 2);

    ctx.fillStyle = '#555';
    ctx.font = `${fontSize * 0.3 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(this.identity.symbolLabel, 0, this.size * 0.35);

    if (bossWave === 25 && this.undefinedInvulnTimer <= 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`? = ${this.undefinedTarget}`, 0, -this.size - 36);
    }

    if (bossWave === 20) {
      for (const h of this.hazards) {
        const hp = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + hp * 0.06})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(h.x - this.x, h.y - this.y, h.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, this.size);
    grad.addColorStop(0, 'rgba(0,0,0,0.06)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();

    if (this.phase === 2) {
      const p2 = Math.sin(Date.now() * 0.01) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(200,20,20,${0.1 + p2 * 0.2})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1.15 + p2 * 0.15), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(200,20,20,${0.06 + p2 * 0.12})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1.3 + p2 * 0.1), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.windupTimer > 0) {
      const progress = 1 - this.windupTimer / 0.35;
      const tellColor = this.phase === 2 ? '255,136,0' : '255,50,50';
      ctx.save();
      ctx.strokeStyle = `rgba(${tellColor},${0.15 + progress * 0.45})`;
      ctx.lineWidth = 3 + progress * 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1 + progress * 2.5), 0, Math.PI * 2);
      ctx.stroke();
      if (state.player) {
        const dir = this.windupDir;
        const len = this.size * (2 + progress * 2.5);
        ctx.strokeStyle = `rgba(${tellColor},${0.2 + progress * 0.4})`;
        ctx.lineWidth = 2 + progress * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(dir) * this.size, Math.sin(dir) * this.size);
        ctx.lineTo(Math.cos(dir) * len, Math.sin(dir) * len);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (this.transitioning) {
      const pulse = Math.sin(Date.now() * 0.008) * 0.3 + 0.7;
      ctx.strokeStyle = `rgba(255,0,0,${0.5 * pulse})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 2.5 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }
}
