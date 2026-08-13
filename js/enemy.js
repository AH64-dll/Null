import { ctx, W, H } from './canvas.js';
import { rand, randInt, dist, clamp, rng, effectiveValue } from './utils.js';
import { Particle, DigitGlyph, FloatingText, AbsorbParticle, BombProjectile, BlackHoleZone, NumberCascade, ChainLine, PulseRing } from './effects.js';
import { EnemyProjectile } from './enemy-projectile.js';
import { NUMBER_FONTS, ANOMALY_MODIFIERS, ENEMY_TYPES } from '../data/enemies.js';
import { BARKS, SHAKE_MAP, LEDGER_FRAGMENTS } from '../data/lore.js';
import { playHit, playKill, playBlock, playExplosion } from './audio.js';
import { state } from './state.js';
import { hooks } from './hooks.js';
import { Pickup, Powerup, LedgerFragmentPickup } from './powerups.js';
import { INFINITY_MAX_GENERATIONS, MAX_ENEMIES_HARD_CAP, getClass, getHpMult, getDamageMult, pickEnemyType, rollPowerupType } from './enemy-utils.js';
export { getHpMult };

// Explosives only arm their fuse once the player is this close (or attacks them).
const EXPLOSIVE_AGGRO = 360;

// W3 n! Factorial snowball bounds (2026-08-11, user: "the unkillable enemies
// still exist"): the ×N! value growth is unbounded — measured via the real
// spawner, a factorial left alive 15s/20s/30s reaches hp 248k/10.4M/82B
// (refilling to full every 2.5s) and is literally unkillable, and its kill
// payout would add tens of millions of maxHp to the player. The snowball
// identity stays ("kill it fast"), but two bounds keep it a threat instead
// of a softlock:
//   - FACTORIAL_VALUE_CAP: value plateaus here, so the kill payout can't
//     break the run economy (2000 ≈ a high-wave standard kill).
//   - FACTORIAL_HP_CAP: maxHp plateaus at this × the spawn maxHp, so a
//     snowballed factorial is ~4× a standard's tankiness — hard, never
//     impossible.
const FACTORIAL_VALUE_CAP = 2000;
const FACTORIAL_HP_CAP = 4;

// W8 modulus |x| (Task B): sword-family hits roll a 30% chance to reflect
// 30% of the hit back at the player. Source-gated on 'melee' since 2026-08-07
// (pistol shots no longer reflect — see the damage-time gate below). The
// ≤90px range check remains as a secondary guard. rng()-gated (seeded,
// deterministic — never Math.random).
const MODULUS_REFLECT_RANGE = 90;
const MODULUS_REFLECT_CHANCE = 0.3;
const MODULUS_REFLECT_AMOUNT = 0.3;
// W8 matrix 3×3 (Task B): the DETERMINANT window — the LAST 3 cells died
// within 0.8s of each other (burst-finish or one same-hit multi-kill).
const MATRIX_DETERMINANT_WINDOW = 0.8;
// W8 zero (Task B): the curse count a 0-kill puts on the player.
const ZERO_CURSE_COUNT = 3;
// Damage sources that are NOT the player attacking — the zero curse never
// consumes a charge and the modulus reflect never fires on them (burn DoT
// ticks would drain the whole curse in a frame; bomb friendly-fire, ∅
// canceller pulses, shield reflections and amicable mirroring are the tail of
// the same attack, not new attacks).
const NON_PLAYER_ATTACK_SOURCES = new Set(['burn', 'bomb', 'cancel', 'reflect', 'amicable', 'amicableMirror']);

export class Enemy {
  constructor(value, x, y, forcedType) {
    this.x = x; this.y = y;
    this.value = value;
    this.type = forcedType || pickEnemyType(state.wave);
    this.anomaly = null;
    this.origType = this.type;
    const def = ENEMY_TYPES.find((t) => t.id === this.type) || ENEMY_TYPES[0];
    this.hp = value * def.hpMult + def.hpFlat;
    this.speed = def.speedMin + Math.min(value * def.speedScale, def.speedCap);
    this.size = def.sizeBase + Math.min(value * def.sizeScale, def.sizeCap);
    if (this.type === 'shooter' || this.type === 'kRanged') {
      this.shootTimer = def.shootInterval + rand(0, def.shootIntervalRand);
      this.shootInterval = def.shootInterval;
      this.shootIntervalRand = def.shootIntervalRand;
      this.preferredDist = def.preferredDistMin + rand(0, def.preferredDistRange);
    } else if (this.type === 'splitter' || this.type === 'fraction') {
      this.splitThreshold = def.splitThreshold;
      // W4 DIVISION theorem: splitters/fractions divide one extra generation
      // (splitCount +1). The death splits below (splitter die / fraction
      // takeDamage / fraction die) all read this property, so the theorem
      // propagates to every split site from this single fold-in. W5
      // CONTAGION (wave ≥ 41, Task B) adds another +1 generation — the horde
      // chains harder in the band.
      this.splitCount = def.splitCount + ((state.theorems || []).includes('division') ? 1 : 0) + ((state && state.wave >= 41) ? 1 : 0);
    } else if (this.type === 'negative') {
      this.drainRadius = def.drainRadius;
      this.drainRate = def.drainRateMin + Math.min(value * def.drainRateScale, def.drainRateCap);
    } else if (this.type === 'imaginary') {
      this.phaseInterval = def.phaseInterval;
      this.phaseTimer = 0;
    } else if (this.type === 'prime') {
      this.comboRequired = def.comboRequired;
      this.comboCount = 0;
      this.vulnerableTimer = 0;
      this.primeHitBy = new Set();
      this.primeTimer = 0;
    } else if (this.type === 'exponent') {
      this.growthTimer = 0;
      this.growthInterval = def.growthInterval;
      this.growthFactor = def.growthFactor;
      this.growthCount = 0;
    } else if (this.type === 'infinity') {
      this.splitGenerations = INFINITY_MAX_GENERATIONS;
      this.generation = 0;
    } else if (this.type === 'shield') {
      const shieldPlayer = state && state.player;
      const shieldEff = shieldPlayer && typeof shieldPlayer.value === 'number' ? effectiveValue(shieldPlayer.value) : 0;
      this.shieldHp = 40 + 0.45 * shieldEff;
      this.maxShieldHp = this.shieldHp;
    } else if (this.type === 'dasher') {
      this.dashTimer = def.dashTimerMin + rand(0, def.dashTimerRand);
      this.dashWindup = 0;
      this.dashing = false;
      this.dashRange = def.dashRange;
    } else if (this.type === 'bomber') {
      this.bombTimer = def.bombTimerMin + rand(0, def.bombTimerRand);
    } else if (this.type === 'voidcaller') {
      this.voidTimer = def.voidTimerMin + rand(0, def.voidTimerRand);
    } else if (this.type === 'explosive') {
      this.fuseTimer = def.fuseTimer;
      this.origFuseTimer = def.fuseTimer;
      this.ticking = false;
      this._exploded = false;
    } else if (this.type === 'kMelee') {
      this.meleeTimer = 0;
      this.meleeCooldown = def.meleeCooldown;
    } else if (this.type === 'factorial') {
      // n! — every growthInterval (2.5s) value ×= tickCount (1→2→3→…).
      // Growth is fully deterministic (no rng): value, size, HP, speed.
      this.factorialTick = 1;
      this.factorialTimer = def.growthInterval;
      this.factTicks = 0;
      this.factRingAngle = 0;
      // Snowball cap anchor (baseMaxHp assigned after the constructor's ×3
      // pool line — see below): growth HP plateaus at FACTORIAL_HP_CAP × the
      // constructor maxHp (wave-scaled).
    } else if (this.type === 'amicable') {
      // 220/284 pair contract (Task B fills pairPartner + pairId at spawn):
      // - pairPartner: the other live member (null once griefed/dead).
      // - pairId: shared id on both members.
      // - pairWindowT: 2s mutual-hit freshness counter (reset on either hit).
      // - pairMutual: internal — both members were hit inside the mutual
      //   window; cleared when the window lapses. Drives the 1.5× reward.
      // - griefed: survivor flag after the partner dies.
      this.pairPartner = null;
      this.pairId = null;
      this.pairWindowT = 0;
      this.pairMutual = false;
      this.griefed = false;
      this.orbitRadius = 70;
      this.orbitSpeed = 1.2;
    } else if (this.type === 'lim') {
      // Converger: consecutive shots turn faster; ANY damage resets the count.
      this.limShots = 0;
      this.limTimer = def.limInterval;
      this.limShot = null;
    } else if (this.type === 'phi') {
      // Golden regen: 6%/s unhit (9%/s below half HP); any hit pauses 3s.
      this.regenTimer = 0;
      this.phiSpiralAngle = 0;
    } else if (this.type === 'pi') {
      // Ring emitter: expanding shockwave rings (enemy-local array {r,t}).
      this.ringTimer = def.ringInterval;
      this.rings = [];
      this.ringLife = def.ringLife;
      this.ringStartR = def.ringStartR;
      this.ringMaxR = def.ringMaxR;
      this.ringMaxAlive = def.ringMaxAlive;
    } else if (this.type === 'canceller') {
      // ∅: 130px death pulse cuts 30% of nearby enemies' HP into the payout.
      this.cancelPulse = 0;
      this.cancelPulseRadius = def.pulseRadius;
      this.cancelPulseCut = def.pulseCut;
    } else if (this.type === 'summation') {
      // Σ: every 5s telegraphs 1s, then absorbs the nearest non-Σ enemy.
      this.sumState = 'idle'; // 'idle' | 'windup' | 'stunned'
      this.sumTimer = def.absorbInterval;
      this.sumWindup = 0;
      this.sumStunTimer = 0;
      this.sumTarget = null;
      this.sumInterval = def.absorbInterval;
      this.sumWindupTime = def.absorbWindup;
      this.sumRange = def.absorbRange;
    } else if (this.type === 'matrix') {
      // 3×3 (Task B): ONE entity whose 9 cells are the shared HP pool cut
      // into ninths — cell k dies when the pool has lost (k+1)/9 of maxHp
      // (see _recordMatrixCellKills; the pool-boundary model — no per-cell
      // HP arrays, no hit-position math). Cell-death moments are stamped
      // with state.gameTime for the DETERMINANT window in die(). Moves
      // slower than standard homing.
      this.matrixCellKills = [];
      this.speed = (this.speed || 1) * 0.6;
    } else if (this.type === 'zero') {
      // 0 (Task B): HP 1, inert — the anti-kill decision. Drifts slowly
      // toward the player, never attacks (projectile/contact both inert).
      // Killing it curses the player (see die()).
      this._zeroDrift = true;
    } else if (this.type === 'inverse') {
      // f⁻¹ (W8): nothing to arm here — the counter-retaliation fires inside
      // takeDamage on source 'counter' (tagged by katana-player.js
      // executeCounter). Movement is standard homing (update branch).
    } else if (this.type === 'denominator') {
      // p/q (W8): the 1.5s stationary-player timer (denIdleTimer) fills while
      // the player's position is unchanged; on completion the buff applies
      // (+200% speed, +50% dmg) and one fodder spawns. baseDamage captures the
      // POST-class-fold damage below so the buff can be reverted on movement.
      this.denIdleTimer = 0;
      this.denLastPX = null;
      this.denLastPY = null;
      this.denActive = false;
      this.baseDamage = null;
    } else if (this.type === 'mirror') {
      // e (W8): its value copies the player's effective value every 6s
      // (state.gameTime boundary). HP/damage re-scale from value via the
      // constructor formula (factorial recompute pattern); speed/size are
      // constructor-time only. displayNumber is pinned to 'e' after
      // generation below.
      this.mirrorTick = Math.floor((state && state.gameTime ? state.gameTime : 0) / 6);
    } else if (this.type === 'epsilon') {
      // ε — contact pierces phaseIntangible: the FIRST deliberate phasing
      // exception (i-char dash pass-through does not protect). No state —
      // the bypass lives in the update() contact gate only.
    } else if (this.type === 'vector') {
      // î — deterministic orbit: sits exactly orbitRadius from the player
      // and rotates at a constant orbitSpeed rad/s (no rng; the initial
      // angle is the spawn→player direction, set on first update). Fires
      // shots perpendicular to the radius (tangent to the orbit). The shot
      // CADENCE honors the landed entry's shooter-style fields (Task A:
      // shootInterval + shootIntervalRand) — seeded rng, deterministic per
      // seed; the orbit itself stays rng-free.
      this.orbitRadius = def.orbitRadius || 140;
      this.orbitSpeed = def.orbitSpeed || 1.5; // rad/s — constant
      this.orbitAngle = 0;
      this.vectorOrbitInit = false;
      this.vectorShotInterval = def.vectorShotInterval || def.shootInterval || 2.5;
      this.vectorShotRand = def.shootIntervalRand || 0;
      this.vectorShotTimer = this.vectorShotInterval + rand(0, this.vectorShotRand);
    } else if (this.type === 'plotter') {
      // f(x) — deterministic sine path (x = baseX + amp·sin(k·t),
      // y = baseY + speed·t, t in seconds) + a short-lived damaging trail
      // (per-enemy cell array; cells damage via per-frame distance checks,
      // never as new enemy entities). The path ignores hitstun by design:
      // the position is a pure function of the self-timer. Field names from
      // the landed entry (Task A): plotAmplitude/plotFrequency/plotTrailLife;
      // the y-drift rides the entry's standard speed stats (×60 px/s).
      this.plotT = 0;
      this.plotBaseX = this.x;
      this.plotBaseY = this.y;
      this.plotPrevX = this.x;
      this.plotPrevY = this.y;
      this.plotAmp = def.plotAmplitude || def.plotAmp || 90;
      this.plotK = def.plotFrequency || def.plotK || 0.5;
      this.plotSpeed = (def.plotSpeed ?? this.speed) * 60; // px/s along y
      this.plotTrail = []; // {x, y, t} — t counts DOWN (cell life)
      this.plotTrailLife = def.plotTrailLife || 1.0;
      this.plotTrailRadius = def.plotTrailRadius || 9;
      this.plotTrailSpacing = def.plotTrailSpacing || 14; // px between cells
      this.plotTrailAccum = 0;
    } else if (this.type === 'tangent') {
      // Homes on the ½ clone while it lives (char 'h'), else the player.
      // Target decision is per-update — no constructor state needed.
    }
    this.maxHp = this.hp;
    this.baseSpeed = this.speed;
    this.damage = (3 + value * 1.2) * 5;
    this._class = getClass(this.type);
    if (this._class !== 'fodder') {
      const hpMult = getHpMult();
      this.hp = Math.floor(this.hp * hpMult);
      this.maxHp = this.hp;
      this.damage = Math.floor(this.damage * getDamageMult());
    }
    // p/q Denominator (W8): capture the FOLDED base damage so the +50% buff
    // can be reverted cleanly when the player starts moving again.
    if (this.type === 'denominator') this.baseDamage = this.damage;
    // W4 RECURSION theorem: the anomaly roll is forced to 'recursive' for
    // every enemy (no rng consumed — a theorem is a pre-run decision, so the
    // seeded stream stays deterministic by construction). Without the theorem
    // the roll is byte-identical to the baseline.
    const recursionTheo = (state && state.theorems && state.theorems.includes('recursion'));
    // W5 ANOMALY SURGE (Task B): wave ≥ 31 raises the anomaly roll from 10%
    // to 30% (deterministic per seed — same seeded stream, same run).
    if (this.type !== 'boss' && (recursionTheo || ((state ? state.wave : 0) >= 5 && rng() < ((state && state.wave >= 31) ? 0.30 : 0.10)))) {
      this.anomaly = recursionTheo ? 'recursive' : ANOMALY_MODIFIERS[randInt(0, ANOMALY_MODIFIERS.length - 1)];
      this.hp = Math.floor(this.hp * 1.3);
      this.maxHp = this.hp;
    }
    // Triple HP
    this.hp = Math.floor(this.hp * 3);
    this.maxHp = this.hp;
    // n! Factorial snowball anchor: the wave-scaled constructor maxHp. The
    // growth tick caps maxHp at FACTORIAL_HP_CAP × this (2026-08-11 — the
    // unbounded ×N! snowball was unkillable at 15s+ of neglect).
    if (this.type === 'factorial') this.baseMaxHp = this.maxHp;
    // W8 zero (Task B): HP is forced to 1 no matter the wave inflation, and
    // the drift is a fraction of the def speed — inert and barely mobile.
    if (this.type === 'zero') {
      this.hp = 1;
      this.maxHp = 1;
      this.speed = (this.speed || 0.4) * 0.15;
    }
    this.skillTimer = rand(3, 6);
    if (this.type === 'tank') {
      this.ledgerStacks = 0;
      this.lastHitTimer = 6;
    }
    if (this.type === 'shield') {
      this.fractureStacks = 3;
      this.maxFractureStacks = 3;
    }
    if (this.type === 'shooter') {
      this.splitFireCount = 0;
    }
    if (this.type === 'elite') {
      this.surgeCharge = 0;
      this.surgeCharging = false;
    }
    this.font = NUMBER_FONTS[randInt(0, NUMBER_FONTS.length - 1)];
    this.angle = rand(0, Math.PI * 2);
    this.wobble = rand(0, 100);
    this.hitFlash = 0;
    this.flashTimer = 0;
    this.dead = false;
    // W3 √ Root Reel stagger: the reel sets this to 0.4 and update() consumes
    // it — while > 0 the enemy is locked in place (stagger). The field was
    // planned dead ("wire the dead slowTimer field"); this is the wiring.
    this.slowTimer = 0;
    this.spawnTimer = 0.3;
    this.damageFlash = 0;
    this.subStamp = null;
    this.hitSquash = 0;
    this.dissolveTimer = 0;
    this.contactCd = 0;
    this.divisorTimer = 0;
    this.displayNumber = this.generateDisplayNumber();
    // e Mirror (W8): the codex glyph replaces the value digits — its body
    // shows 'e', and the 6s value sync is readable via the value readout.
    if (this.type === 'mirror') this.displayNumber = 'e';
  }

  generateDisplayNumber() {
    if (this.value <= 9) return String(this.value);
    const symbols = ['∑', 'π', '√', '∞', 'Δ'];
    if (this.value >= 50 && rng() < 0.3) return symbols[randInt(0, symbols.length - 1)];
    if (this.value >= 20) {
      const parts = [];
      let v = this.value;
      while (v > 0 && parts.length < 3) {
        if (v >= 10 && rng() < 0.4) {
          const tens = Math.floor(v / 10) * 10;
          parts.push(tens);
          v -= tens;
        } else {
          parts.push(Math.floor(v));
          v = 0;
        }
      }
      return parts.join('+');
    }
    return String(this.value);
  }

  // ignoreShield (W5 ≠ Mismatch, Task D): optional 4th param, default false
  // so every existing caller is unchanged. true = the hit bypasses the shield
  // HP pool AND the imaginary mid-phase intangibility below — the only two
  // layers that gate on it.
  takeDamage(dmg, playerRef, source, ignoreShield) {
    if (this.dead || this.dissolveTimer > 0) return false;
    playerRef = playerRef || state.player;

    // Bomb friendly-fire guard (Task C flag): consume the flag so the very
    // next non-bomb hit is never mistaken for a bomb, and route the damage
    // through the 'bomb' source so fraction split chains and prime combo
    // advance are suppressed for this hit (and its death, if it kills).
    if (this.hitByBomb) {
      this.hitByBomb = false;
      source = 'bomb';
    }

    // W3 per-type takeDamage hooks. Documented placement: immediately after
    // the bomb-source routing and BEFORE the divisor bonus and every
    // mitigation layer (prime/shield/ledger/fracture) below.
    //  - radix (√): per-hit shaping of the RAW incoming hit:
    //    max(1, floor(√dmg)) — one big hit is wasted, many small hits win.
    //  - lim (→0): ANY damage resets the convergence counter.
    //  - phi (φ): any hit pauses the regen for 3s.
    //  - summation (Σ): damage during the absorb telegraph cancels it and
    //    stuns the Σ for 1s (windup-interrupt mechanic).
    // W8 zero curse (Task B): killing a 0 curses the player's next 3 landed
    // attacks at −50% damage. Consumed here per hit, at the raw-damage stage
    // (the halved hit then flows through every mitigation layer below).
    // NON_PLAYER_ATTACK_SOURCES never consume a charge — a burn DoT tick is
    // not an attack (and would drain the whole curse in one frame).
    // Cleansing rule: the curse wears off after 3 cursed attacks resolve
    // (each landed player attack consumes one charge; shield-blocked and
    // prime-combo hits count as resolved). The 0 CLEANSED pop fires when the
    // last charge resolves. No timer, no rng — a pure count.
    if (playerRef && playerRef.zeroCurse > 0 && !NON_PLAYER_ATTACK_SOURCES.has(source)) {
      dmg = Math.floor(dmg * 0.5);
      playerRef.zeroCurse--;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '0 CURSE −1', '#555', 0.6, null, 11));
      if (playerRef.zeroCurse <= 0) {
        state.floatingTexts.push(new FloatingText(
          playerRef.x || this.x, (playerRef.y || this.y) - (playerRef.size || 20) - 12,
          '0 CLEANSED', '#777', 1.0, null, 12
        ));
      }
    }
    // W8 modulus |x| (Task B): melee detection. Finding: takeDamage has NO
    // source distinction between sword swings and pistol shots — both call
    // with an undefined source (katana-player.js _applySwingHit:754 vs
    // fireChargedPistol:646; the pistol's only extra arg is the W7
    // ignoreShield 4th param, not a source flag). So melee is gated by
    // proximity to the player (≤ 90px — the modulus's "within 90px" design
    // range; the sword's reach is 120, so edge-of-reach swings do not
    // reflect, and point-blank pistol shots do — documented approximation).
    // rng() < 0.3 per melee hit; the roll happens at damage time on this
    // enemy (no per-enemy state to reset).
    if (this.type === 'modulus') {
      // 2026-08-07 (game-improvement): reflect is now SOURCE-gated — only
      // sword-family hits (source === 'melee') can reflect. The old
      // proximity approximation let point-blank pistol shots reflect ~30%
      // of a ×4 charge back at the player (a one-shot at wave 18+). The
      // distance check is kept as a secondary guard for non-player melee
      // (e.g. a reflected bullet counting as melee would still need range).
      const attacker = playerRef;
      if (attacker && typeof attacker.x === 'number' && typeof attacker.y === 'number'
          && source === 'melee'
          && Math.hypot(this.x - attacker.x, this.y - attacker.y) <= MODULUS_REFLECT_RANGE
          && !NON_PLAYER_ATTACK_SOURCES.has(source)
          && rng() < MODULUS_REFLECT_CHANCE) {
        attacker.takeDamage(dmg * MODULUS_REFLECT_AMOUNT);
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'REFLECT', '#c44', 0.6, null, 13));
      }
    }
    if (this.type === 'radix') {
      // W3 √ Radix: per-hit shaping — max(1, floor(√dmg)): one big hit is
      // wasted, many small hits win. Kill-time scaling bug (2026-08-11, user:
      // "the unkillable enemy glitch is back"): the sqrt compression is fixed
      // while maxHp scales linearly — measured via the real spawner, a radix
      // at wave 14/18/22/26 needs 169/263/389/541 taps to die (1623hp / 3 per
      // tap), and 6008 taps at value 2000. Real hits (≥10) now floor at
      // maxHp×0.06: a radix dies in ≤17 hits at EVERY scale, the identity
      // holds (√ still compresses big hits below the floor — small-hit spam
      // is the efficient counter), and micro-hits (<10) keep the raw √ shape.
      if (dmg >= 10) {
        dmg = Math.max(Math.floor(Math.sqrt(dmg)), Math.floor(this.maxHp * 0.06));
      } else {
        dmg = Math.max(1, Math.floor(Math.sqrt(dmg)));
      }
    }
    if (this.type === 'lim') {
      this.limShots = 0;
    }
    if (this.type === 'phi') {
      this.regenTimer = 3;
    }
    if (this.type === 'summation' && this.sumState === 'windup') {
      this.sumState = 'stunned';
      this.sumStunTimer = 1;
      this.sumTarget = null;
      this.sumTimer = this.sumInterval;
    }

    // W2 Divide & Conquer: a DivideGlyph hit marks the enemy (divisorTimer =
    // 4, set by Task C), and every hit lands 1.35× while it lasts. Applied
    // after the bomb-source routing so a divide-flagged bomb hit still gets
    // the bonus, but before the shield/ledger reductions so those layers are
    // burned through faster too.
    if (this.divisorTimer > 0) {
      dmg = Math.floor(dmg * 1.35);
    }

    if (this.type === 'explosive' && !this.ticking) {
      this.ticking = true;
    }

    if (this.type === 'prime') {
      if (this.vulnerableTimer > 0) {
      } else if (source === 'bomb' || source === 'burn') {
        // Bombs and burn DoT deal damage but must never advance the prime
        // combo (Task C bomb guard + W2 ∫ burn suppression).
      } else {
        if (!this.primeHitBy.has(playerRef)) {
          this.comboCount = 0;
          this.primeHitBy = new Set([playerRef]);
        }
        this.comboCount++;
        if (this.comboCount < this.comboRequired) {
          this.primeTimer = 1;
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `${this.comboCount}/${this.comboRequired}`, '#888', 0.5, null, 12));
          return false;
        }
        this.vulnerableTimer = 0.7;
        this.comboCount = 0;
        this.primeTimer = 1;
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'BREACH', '#111', 0.8, null, 16));
      }
    }

    if (this.type === 'shield' && !ignoreShield && this.shieldHp > 0) {
      this.shieldHp -= dmg;
      if (this.shieldHp > 0) {
        playBlock();
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, '🛡️ BLOCKED', '#00d2ff', 0.5, null, 12));
        for (let i = 0; i < 4; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(this.x, this.y, Math.cos(a) * 3, Math.sin(a) * 3, 3, '#00d2ff', 0.2));
        }
        return false;
      } else {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'SHIELD BROKEN!', '#00e5ff', 0.8, null, 16, true));
      }
    }

    if (this.type === 'imaginary' && !ignoreShield && this.phaseTimer > this.phaseInterval * 0.5) {
      return false;
    }

    // Amicable pair damage law (W3): each hit deals half to the target and
    // mirrors half of that at 50% to the partner (75% total across the pair)
    // — unless the partner was itself hit within the last 2s (pairWindowT),
    // in which case BOTH take full damage. Mirrored damage re-enters
    // takeDamage with _inMirror set so it never mirrors again, and the 2s
    // freshness window on both members resets on either being hit.
    if (this.type === 'amicable' && !this._inMirror) {
      const partner = this.pairPartner;
      if (partner && !partner.dead && !this.griefed && !partner.griefed) {
        const mutual = partner.pairWindowT > 0;
        this.pairWindowT = 2;
        partner.pairWindowT = 2;
        if (mutual) {
          // Both members hit inside the 2s window: full damage to both, and
          // the mutual state is recorded for the 1.5× reward.
          this.pairMutual = true;
          partner.pairMutual = true;
          partner._inMirror = true;
          partner.takeDamage(dmg, playerRef, 'amicable');
          partner._inMirror = false;
        } else {
          dmg = dmg * 0.5;
          partner._inMirror = true;
          partner.takeDamage(dmg * 0.5, playerRef, 'amicableMirror');
          partner._inMirror = false;
        }
      } else {
        // Griefed or partnerless: full damage, no mirror.
        this.pairWindowT = 2;
      }
    }

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      const reduction = 1 - this.ledgerStacks * 0.12;
      dmg = Math.floor(dmg * Math.max(0.25, reduction));
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `STACK −${this.ledgerStacks}`, '#555', 0.4, null, 10));
      this.ledgerStacks = 0;
    }
    if (this.type === 'shield' && this.fractureStacks > 0) {
      const reduction = 1 - this.fractureStacks * 0.12;
      dmg = Math.floor(dmg * Math.max(0.4, reduction));
      this.fractureStacks--;
      if (this.fractureStacks > 0) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `GUARD ${this.fractureStacks}/${this.maxFractureStacks}`, '#666', 0.4, null, 10));
      }
    }
    this.hp -= dmg;
    if (this.type === 'matrix') this._recordMatrixCellKills();
    this.hitFlash = 0.15;
    this.flashTimer = 0.1;
    this.damageFlash = 0.08;
    this.subStamp = { text: (this.type === 'radix' ? '√−' : '−') + Math.floor(dmg), t: 0.25 };
    this.hitSquash = 0.1;
    state.hitstop = Math.max(state.hitstop || 0, 0.03);

    // W8 INVERSE (Task A): f⁻¹ counter-retaliation — when a perfect-dodge
    // COUNTER lands on it (source 'counter', tagged by katana-player.js
    // executeCounter), it fires a 1.5×-the-counter-damage shockwave back at
    // the player. Placed here, AFTER every mitigation layer above (shield /
    // imaginary phase / prime / ledger / fracture), so a hit that never
    // landed never retaliates. Exactly one retaliation per counter: the
    // counter calls takeDamage with source 'counter' once per execution (the
    // ∂ partial second hit keeps its default source), and the counter STILL
    // kills it — retaliation is a consequence, not a negation. Fully
    // deterministic: no rng.
    if (this.type === 'inverse' && source === 'counter' && playerRef && typeof playerRef.takeDamage === 'function') {
      playerRef.takeDamage(dmg * 1.5);
      state.particles.push(new PulseRing(playerRef.x, playerRef.y, Math.max(80, this.size * 4), '#a44', 0));
      state.floatingTexts.push(new FloatingText(playerRef.x, playerRef.y - playerRef.size - 20, 'f⁻¹ ×1.5', '#a44', 0.9, null, 14));
    }

    if (this.origType === 'fraction' && this.hp <= this.maxHp * this.splitThreshold && this.hp > 0 && !this.fractionTriggered && source !== 'bomb' && source !== 'burn') {
      this.fractionTriggered = true;
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < this.splitCount; i++) {
        const e = new Enemy(halfVal, this.x + rand(-20, 20), this.y + rand(-20, 20), 'normal');
        e.size *= 0.5;
        e.hp = Math.max(2, Math.floor(this.maxHp * 0.25));
        e.maxHp = e.hp;
        (state._spawnQueue ||= []).push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, 'FRACTURE!', '#888', 0.8, null, 14));
    }

    for (let i = 0; i < 5; i++) {
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        rand(-3, 3), rand(-3, 3),
        rand(2, 5), '#555', rand(0.2, 0.5)
      ));
    }

    state.particles.push(new DigitGlyph(
      this.x + rand(-8, 8), this.y + rand(-8, 8),
      Math.floor(dmg), 16 + Math.min(Math.floor(dmg / 5), 8),
      '#c44', 0.8
    ));

    playHit();
    hooks.emit('hit', this, dmg);
    if (this.hp <= 0) {
      this.die(playerRef, source);
    }
    return true;
  }

  // W8 matrix 3×3 (Task B) — pool-boundary cell model: the 9 cells are the
  // shared HP pool cut into ninths. cell k (0-indexed, drawn top-left →
  // bottom-right) dies when the pool has lost (k+1)/9 of maxHp, so one big
  // hit can kill several cells at once. Each death is stamped with
  // state.gameTime; die() reads the last-3 stamp span for DETERMINANT.
  // The +1e-9 epsilon guards float division drift (maxHp - (maxHp - cellHp)
  // is exact per Sterbenz, but k·cellHp products are rounded).
  _recordMatrixCellKills() {
    if (!Array.isArray(this.matrixCellKills)) this.matrixCellKills = [];
    const cellHp = this.maxHp / 9;
    const dead = Math.min(9, Math.floor(((this.maxHp - this.hp) / cellHp) + 1e-9));
    while (this.matrixCellKills.length < dead) {
      this.matrixCellKills.push(state.gameTime || 0);
    }
  }

  die(playerRef, source) {
    if (this.dead) return;
    this.dead = true;
    playerRef = playerRef || state.player;

    // W8 zero (Task B): killing a 0 curses the PLAYER's next 3 attacks at
    // −50% (count consumed in takeDamage — see the hook above). The curse is
    // the anti-kill cost: the 0 itself is HP 1, inert, and pays a normal
    // value — you CAN kill it, you just shouldn't. Visible via floating
    // cues: applied here on the player (0 CURSED), consumed per hit
    // (0 CURSE −1), cleansed at 0 (0 CLEANSED). Draw-time, no rng.
    if (this.origType === 'zero' && playerRef) {
      playerRef.zeroCurse = ZERO_CURSE_COUNT;
      state.floatingTexts.push(new FloatingText(
        playerRef.x || this.x,
        (playerRef.y || this.y) - (playerRef.size || 20) - 15,
        '0 CURSED · next 3 attacks −50%', '#555', 1.5, null, 13
      ));
    }

    // W8 matrix 3×3 (Task B): DETERMINANT — the last 3 cells died within the
    // 0.8s window (stamps are in kill order, so kills[n-1] − kills[n-3] is
    // the span of the final three). A killing blow that finishes 3+ cells at
    // once is trivially inside the window — the burst-combo economy rewards
    // finishing the matrix with a burst, never a slow chip.
    this._matrixDeterminant = false;
    if (this.origType === 'matrix') {
      const kills = this.matrixCellKills || [];
      const n = kills.length;
      this._matrixDeterminant = n >= 3 && kills[n - 1] - kills[n - 3] <= MATRIX_DETERMINANT_WINDOW;
      if (this._matrixDeterminant) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'DETERMINANT', '#d4a017', 1.2, null, 20));
      }
    }

    const shakeVal = SHAKE_MAP[this.origType] || 1;
    state.screenShake = Math.min(this.value * 0.05 * shakeVal, 3);
    playKill(playerRef ? playerRef.value : 0);

    // Amicable GRIEF (W3): if the partner is still alive it heals to 100%,
    // gains +50% speed and +50% damage permanently, and is un-linked.
    if (this.origType === 'amicable' && this.pairPartner) {
      const partner = this.pairPartner;
      if (!partner.dead && !partner.griefed) {
        partner.griefed = true;
        partner.pairPartner = null;
        partner.pairWindowT = 0;
        partner.hp = partner.maxHp;
        partner.speed = partner.baseSpeed * 1.5;
        partner.damage = Math.floor(partner.damage * 1.5);
        state.floatingTexts.push(new FloatingText(partner.x, partner.y - partner.size - 15, '284 MOURNS', '#a55', 1.2, null, 14));
      }
    }

    if (this.origType === 'explosive') {
      this.explode();
    }

    if (this.origType === 'splitter' && this.value > 3) {
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      // splitCount − 1 children (2 baseline, 3 under the DIVISION theorem —
      // the +1 fold-in lives in the constructor).
      for (let i = 0; i < this.splitCount - 1; i++) {
        const e = new Enemy(halfVal, this.x + rand(-30, 30), this.y + rand(-30, 30), 'normal');
        e.size *= 0.65;
        e.hp = Math.max(3, Math.floor(e.hp * 0.6));
        e.maxHp = e.hp;
        (state._spawnQueue ||= []).push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, 'SPLIT!', '#666', 0.8, null, 16));
    }

    if (this.origType === 'infinity' && this.generation < this.splitGenerations
        && state.enemies.length < MAX_ENEMIES_HARD_CAP) {
      const childVal = Math.max(1, Math.floor(this.value * 0.6));
      for (let i = 0; i < 2; i++) {
        const e = new Enemy(childVal, this.x + rand(-25, 25), this.y + rand(-25, 25), 'infinity');
        e.size *= 0.7;
        e.generation = this.generation + 1;
        e.splitGenerations = this.splitGenerations;
        e.hp = Math.max(4, Math.floor(this.maxHp * 0.4));
        e.maxHp = e.hp;
        (state._spawnQueue ||= []).push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, '∞ ∞', '#555', 0.8, null, 16));
    }

    if (this.origType === 'fraction' && this.fractionTriggered === undefined && source !== 'bomb' && source !== 'burn') {
      this.fractionTriggered = true;
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < this.splitCount; i++) {
        const e = new Enemy(halfVal, this.x + rand(-20, 20), this.y + rand(-20, 20), 'normal');
        e.size *= 0.55;
        e.hp = Math.max(2, Math.floor(e.maxHp * 0.3));
        e.maxHp = e.hp;
        (state._spawnQueue ||= []).push(e);
      }
    }

    // ∅ Canceller death pulse (W3): a 130px pulse cuts 30% of the current HP
    // from every live enemy inside (snapshot for the AoE, 0 player damage)
    // and converts the cut into value via each target's own value/maxHp
    // ratio, added to this payout. Pulse-killed enemies pay their own death
    // rewards normally (intended double-dip). The expanding pulse visual is
    // drawn in draw() via this.cancelPulse.
    if (this.origType === 'canceller') {
      this.cancelPulse = 0.3;
      let cancelValue = 0;
      for (const e of [...state.enemies]) {
        if (e === this || e.dead) continue;
        if (Math.hypot(e.x - this.x, e.y - this.y) > this.cancelPulseRadius) continue;
        const cut = Math.max(1, Math.floor(e.hp * this.cancelPulseCut));
        if (cut <= 0) continue;
        e.hp -= cut;
        cancelValue += Math.floor(cut * (e.value / e.maxHp));
        if (e.hp <= 0) {
          e.die(playerRef, 'cancel');
        }
      }
      this._cancelValue = cancelValue;
    }

    if (this.anomaly === 'recursive' && this.value > 1) {
      // Recursion bottoms out at value 1 (2026-08-11, user: "the number-one
      // enemy does not die — it splits into another number one"). The copy
      // formula max(1, floor(value × 0.3)) has a FIXED POINT at value 1:
      // with the Recursion theorem active every enemy carries the anomaly,
      // so a value-1 kill spawned another value-1 forever — measured chain:
      // 64 → 19 → 5 → 1 → 1 → 1 → … (22 value-1 members in 25 generations,
      // unbounded). No copy below value 1: the chain descends to the
      // terminal "1" (the natural base case) and the kill actually lands.
      const copyVal = Math.max(1, Math.floor(this.value * 0.3));
      const e = new Enemy(copyVal, this.x + rand(-15, 15), this.y + rand(-15, 15), this.origType);
      e.size *= 0.65;
      e.hp = Math.max(3, Math.floor(e.hp * 0.5));
      e.maxHp = e.hp;
      (state._spawnQueue ||= []).push(e);
    }

    if (!state.fragmentsPickedUp) state.fragmentsPickedUp = [];
    const uncollectedIds = LEDGER_FRAGMENTS.filter(f => !state.fragmentsPickedUp.includes(f.id)).map(f => f.id);
    if (uncollectedIds.length > 0) {
      const dropChance = (state.wave >= 5 && state.wave % 5 === 0) ? 0.15 : 0.03;
      if (rng() < dropChance) {
        const fragId = uncollectedIds[randInt(0, uncollectedIds.length - 1)];
        state.pickups.push(new LedgerFragmentPickup(this.x + rand(-10, 10), this.y + rand(-10, 10), fragId));
      }
    }

    let absorbed = state.comboMilestones.has(10) ? Math.floor(this.value * 2) : this.value;
    if (playerRef.charCfg && playerRef.charCfg.absorbMult) absorbed = Math.floor(absorbed * playerRef.charCfg.absorbMult);
    // W2 ÷: an enemy dying while Divide & Conquer is active pays out 1.25× —
    // the bonus lands on the absorb (value/maxHp) and the score line alike.
    if (this.divisorTimer > 0) absorbed = Math.floor(absorbed * 1.25);
    // W3 per-type reward modifiers (Task A):
    //  - radix (√): 0.8× value
    //  - phi (φ) / pi (π): 1.2× value
    //  - amicable (220/284): 1.5× each if killed inside the 2s mutual window,
    //    0.5× if the pair was broken (grief kill)
    if (this.origType === 'radix') absorbed = Math.floor(absorbed * 0.8);
    if (this.origType === 'phi' || this.origType === 'pi') absorbed = Math.floor(absorbed * 1.2);
    if (this.origType === 'amicable') {
      if (this.pairMutual) {
        // Killed inside the mutual 2s window (both members hit together):
        // 1.5× each — checked BEFORE grief, so a near-simultaneous double
        // kill still pays out the mutual bonus on both members.
        absorbed = Math.floor(absorbed * 1.5);
      } else if (this.griefed) {
        // The pair was broken: the survivor pays 0.5×.
        absorbed = Math.floor(absorbed * 0.5);
      }
    }
    // ∅ Canceller (W3): 30% of each canceled enemy's hp-value joins the payout.
    if (this._cancelValue) absorbed = Math.floor(absorbed + this._cancelValue);
    // W8 matrix (Task B): the DETERMINANT burst-combo pays ×3 on the death
    // value (flag computed at the top of die()).
    if (this._matrixDeterminant) absorbed = Math.floor(absorbed * 3);
    playerRef.value += absorbed;
    playerRef.maxHp += absorbed * 0.12;
    if (playerRef.lifestealPct > 0) {
      playerRef.hp = Math.min(playerRef.maxHp, playerRef.hp + playerRef.maxHp * playerRef.lifestealPct);
    }
    // W3 Task E contract: score grants honor state.scoreMult (1.5× during
    // DIVISION EVENT) — enemy.js reads it here at its only score grant site.
    state.score += Math.floor(absorbed * 10 * (state.scoreMult || 1));
    state.kills++;
    state.combo++;
    state.comboTimer = Math.max(state.comboTimer, 2);

    hooks.emit('kill', this);
    state.particles.push(new NumberCascade(this.x, this.y, this.value, '#e44'));

    if (this.anomaly) {
      // Bounded anomaly kill feedback: no full-screen flash, 50ms hitstop tick,
      // shake capped at 4, and a compact dark burst (was 68 particles).
      state.screenShake = Math.min(this.value * 0.08, 4);
      state.hitstop = Math.max(state.hitstop || 0, 0.05);
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2);
        const spd = rand(5, 15);
        state.particles.push(new Particle(
          this.x + rand(-8, 8), this.y + rand(-8, 8),
          Math.cos(a) * spd, Math.sin(a) * spd,
          rand(3, 10), ['#222','#444','#666','#888','#111'][randInt(0, 4)], rand(0.8, 2.0)
        ));
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        state.particles.push(new Particle(
          this.x + Math.cos(a) * 5, this.y + Math.sin(a) * 5,
          Math.cos(a) * rand(8, 16), Math.sin(a) * rand(8, 16),
          rand(5, 12), '#111', rand(0.6, 1.5)
        ));
      }
    }

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * (1 + this.value * 0.1),
        Math.sin(a) * (1 + this.value * 0.1),
        rand(2, 4), '#888', rand(0.3, 0.6)
      ));
    }

    for (let i = 0; i < 8; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(2, 8);
      state.particles.push(new Particle(
        this.x + rand(-5, 5), this.y + rand(-5, 5),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 8),
        ['#222', '#444', '#666', '#888'][randInt(0, 3)],
        rand(0.5, 1.2)
      ));
    }

    const numParts = this.displayNumber.split('');
    for (let i = 0; i < numParts.length; i++) {
      state.floatingTexts.push(new FloatingText(
        this.x + rand(-20, 20), this.y + rand(-20, 20),
        numParts[i], '#333', rand(0.8, 1.5), playerRef
      ));
    }

    if (BARKS[this.origType]) {
      state.floatingTexts.push(new FloatingText(
        this.x, this.y - this.size - 10,
        BARKS[this.origType], '#999', 2.0, null, 12
      ));
    }

    // Only the two most significant absorbed digits (a couple of glyphs is
    // enough to read the absorb — was one glyph per digit, up to 6).
    const digits = String(absorbed).split('').slice(0, 2);
    for (let i = 0; i < digits.length; i++) {
      const glyph = new DigitGlyph(
        this.x + rand(-10, 10), this.y + rand(-20, -10) - i * 2,
        digits[i], rand(22, 30), '#222', rand(1.0, 1.5)
      );
      glyph.vx = rand(-2, 2);
      glyph.vy = rand(-5, -2) - i * 0.5;
      state.particles.push(glyph);
    }

    for (let i = 0; i < 4; i++) {
      state.particles.push(new AbsorbParticle(
        this.x + rand(-10, 10), this.y + rand(-10, 10), playerRef
      ));
    }

    playerRef.hp = Math.min(playerRef.maxHp, playerRef.hp + 0.5);
    playerRef.killCounter++;

    // W4 theorems: ZERO PICKUPS gates every pickup/powerup drop roll below;
    // UNDERFLOW replaces the whole roll table with a guaranteed value pickup
    // worth exactly what the kill granted (absorbed). An empty theorems array
    // keeps the seeded roll sequence byte-identical. (The ledger-fragment
    // drop above is lore, not a pickup — it is unaffected by both theorems.)
    const underflowTheo = (state.theorems || []).includes('underflow');
    const zeroPickupsTheo = (state.theorems || []).includes('zeroPickups');
    if (underflowTheo) {
      const pk = new Pickup(this.x + rand(-30, 30), this.y + rand(-30, 30), 'value');
      pk.value = absorbed;
      state.pickups.push(pk);
    } else if (state.eventType !== 'primeLockdown' && !zeroPickupsTheo) {
      if (rng() < 0.15) {
        // W5 ZERO-SUM (Task B): wave ≥ 51 — the value branch is dead; the
        // kill drop becomes an hp pickup (value leaves the arena — matches
        // the endWave gate in wave.js). The underflow theorem above is
        // deliberately untouched: an active player choice, not a drop roll.
        const dropType = state.wave >= 51 ? 'hp' : (rng() < 0.5 ? 'hp' : 'value');
        state.pickups.push(new Pickup(
          this.x + rand(-30, 30), this.y + rand(-30, 30),
          dropType
        ));
      }
      if (rng() < 0.1) {
        state.pickups.push(new Pickup(
          this.x + rand(-10, 10), this.y + rand(-10, 10),
          'medkit'
        ));
      }
      if (rng() < 0.05) {
        state.powerups.push(new Powerup(
          this.x + rand(-20, 20), this.y + rand(-20, 20),
          rollPowerupType()
        ));
      }
    }

    this.dissolveTimer = 0.4;
  }

  explode() {
    if (this._exploded) return;
    this._exploded = true;
    this.dead = true;
    this.dissolveTimer = 0;
    playExplosion();
    const range = 160;
    const player = state.player;
    if (player && Math.hypot(player.x - this.x, player.y - this.y) < range + player.size * 0.5) {
      player.takeDamage(this.damage * 2, this.type);
    }
    state.screenShake = Math.min(state.screenShake + 4, 8);
    state.flashAlpha = Math.max(state.flashAlpha || 0, 0.2);
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 7), '#c44', rand(0.3, 0.7)
      ));
    }
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'DETONATE', '#c44', 0.8, null, 16));
  }

  update(dt) {
    if (this.dead && this.dissolveTimer <= 0) return false;
    if (this.dissolveTimer > 0) {
      this.dissolveTimer -= dt;
      if (this.dissolveTimer <= 0) this.dissolveTimer = 0;
      if (this.cancelPulse > 0) this.cancelPulse -= dt;
      return true;
    }
    const canMove = this.hitFlash <= 0 && this.slowTimer <= 0;
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    // W3 √ Root Reel stagger (slowTimer): the reel sets it to 0.4; consumed
    // here — while > 0 the enemy is movement-locked (canMove false above),
    // matching the hitFlash stagger pattern.
    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
    }
    if (this.flashTimer > 0) this.flashTimer -= dt;
    if (this.spawnTimer > 0) this.spawnTimer -= dt;
    if (this.damageFlash > 0) this.damageFlash -= dt;
    if (this.subStamp) {
      this.subStamp.t -= dt;
      if (this.subStamp.t <= 0) this.subStamp = null;
    }
    if (this.hitSquash > 0) {
      this.hitSquash -= dt;
      if (this.hitSquash <= 0) this.hitSquash = 0;
    }
    this.wobble += dt * 2;
    this.contactCd = Math.max(0, (this.contactCd || 0) - dt);
    if (this.divisorTimer > 0) {
      this.divisorTimer -= dt;
      if (this.divisorTimer <= 0) this.divisorTimer = 0;
    }
    if (this.type === 'tank') {
      this.lastHitTimer -= dt;
      if (this.lastHitTimer <= 0) {
        this.lastHitTimer = 6;
        if (this.ledgerStacks > 0) this.ledgerStacks--;
      }
    }

    const wobbleAmp = this.type === 'shooter' || this.type === 'tank' ? 0.1 : 0.2;
    if (canMove) {
      this.x += Math.sin(this.wobble) * wobbleAmp * dt * 60;
      this.y += Math.cos(this.wobble * 0.7) * wobbleAmp * dt * 60;
    }

    const player = state.player;
    if (!player) return true;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);

    this.useSkills(dt, player, d);

    if (this.type === 'shooter') {
      this.shootTimer -= dt;
      if (d > 0) {
        if (d > this.preferredDist) {
          if (canMove) {
            this.x += (dx / d) * this.speed * 0.8 * dt * 60;
            this.y += (dy / d) * this.speed * 0.8 * dt * 60;
          }
        } else if (d < this.preferredDist * 0.5) {
          if (canMove) {
            this.x -= (dx / d) * this.speed * 0.6 * dt * 60;
            this.y -= (dy / d) * this.speed * 0.6 * dt * 60;
          }
        }
        this.angle = Math.atan2(dy, dx);
      }
      if (this.shootTimer <= 0 && d < 500) {
        const count = this.splitFireCount > 0 ? 3 : 1;
        this.shootTimer = 2.0 + rand(0, 0.5);
        if (this.splitFireCount > 0) this.splitFireCount--;
        const baseAngle = Math.atan2(player.y - this.y, player.x - this.x);
        for (let i = 0; i < count; i++) {
          const angle = count === 1 ? baseAngle : baseAngle + (i - 1) * 0.25;
          state.projectiles.push(new EnemyProjectile(this.x, this.y, angle, this.value));
        }
      }
    } else if (this.type === 'negative') {
      if (d < this.drainRadius && player.value > 0 && !(player.invincible > 0)) {
        const drainAmt = this.drainRate * dt;
        player.value = Math.max(0, player.value - drainAmt);
        state.score = Math.max(0, state.score - drainAmt * 5);
        for (let i = 0; i < 2; i++) {
          state.particles.push(new Particle(
            player.x + rand(-5, 5), player.y + rand(-5, 5),
            rand(-1, 1), rand(-1, 1),
            rand(2, 4), 'rgba(100,100,100,0.3)', rand(0.3, 0.6)
          ));
        }
        this._drainTick = (this._drainTick || 0) - dt;
        if (this._drainTick <= 0) {
          this._drainTick = 0.25;
          state.floatingTexts.push(new FloatingText(player.x, player.y - player.size - 12, `−${Math.round(drainAmt * 4)}`, 'rgba(100,100,100,0.85)', 0.5, null, 12));
        }
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'imaginary') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phaseTimer = this.phaseInterval;
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.8;
    } else if (this.type === 'prime') {
      this.vulnerableTimer -= dt;
      this.primeTimer -= dt;
      if (this.primeTimer <= 0) {
        this.comboCount = 0;
        this.primeHitBy = new Set();
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'exponent') {
      this.growthTimer -= dt;
      if (this.growthTimer <= 0) {
        this.growthTimer = this.growthInterval;
        this.growthCount++;
        this.size *= this.growthFactor;
        this.maxHp = Math.floor(this.maxHp * this.growthFactor);
        this.hp = Math.min(this.hp + Math.floor(this.maxHp * 0.1), this.maxHp);
        this.speed *= 1.05;
        if (this.growthCount <= 3) {
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `×${this.growthFactor.toFixed(2)}`, '#888', 0.8, null, 14));
        }
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'infinity') {
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.2;
    } else if (this.type === 'dasher') {
      this.dashTimer -= dt;
      if (this.dashWindup > 0) {
        this.dashWindup -= dt;
        if (this.dashWindup <= 0) {
          this.dashing = true;
          this.dashSpeed = this.dashRange / 0.15;
          const pdx = player.x - this.x;
          const pdy = player.y - this.y;
          const pd = Math.hypot(pdx, pdy);
          if (pd > 0) {
            this.dashTargetX = this.x + (pdx / pd) * this.dashRange;
            this.dashTargetY = this.y + (pdy / pd) * this.dashRange;
          } else {
            this.dashTargetX = this.x;
            this.dashTargetY = this.y;
          }
          for (let i = 0; i < 8; i++) {
            state.particles.push(new Particle(this.x, this.y, rand(-6, 6), rand(-6, 6), rand(2, 4), '#666', rand(0.2, 0.4)));
          }
        }
      } else if (this.dashing) {
        const ddx = this.dashTargetX - this.x;
        const ddy = this.dashTargetY - this.y;
        const dd = Math.hypot(ddx, ddy);
        const step = this.dashSpeed * dt * 60;
        if (dd <= step) {
          if (canMove) {
            this.x = this.dashTargetX;
            this.y = this.dashTargetY;
            this.dashing = false;
            this.dashTimer = rand(3, 5);
          }
        } else {
          if (canMove) {
            this.x += (ddx / dd) * step;
            this.y += (ddy / dd) * step;
          }
        }
        this.angle += dt * 0.5;
      } else {
        if (this.dashTimer <= 0) {
          this.dashTimer = rand(3, 5);
          this.dashWindup = 0.6;
        }
        if (d > 0 && canMove) {
          this.x += (dx / d) * this.speed * dt * 60;
          this.y += (dy / d) * this.speed * dt * 60;
        }
      }
    } else if (this.type === 'factorial') {
      // n! growth clock: every 2.5s value ×= tickCount (1→2→3→…), size
      // ×1.15, speed ×1.03 (cap 1.6× base), and HP refills to a maxHp
      // recomputed from the new value via the constructor formula. Fully
      // deterministic — growth consumes no rng.
      this.factorialTimer -= dt;
      this.factRingAngle += dt * 2;
      if (this.factorialTimer <= 0) {
        this.factorialTimer = 2.5;
        this.factTicks++;
        // Value plateaus at FACTORIAL_VALUE_CAP (the ×1,×2,×3,×4 pin holds
        // below it) and maxHp plateaus at FACTORIAL_HP_CAP × the spawn
        // maxHp — see the constants above for the unkillable-snowball fix.
        this.value = Math.min(this.value * this.factorialTick, FACTORIAL_VALUE_CAP);
        this.factorialTick++;
        this.size *= 1.15;
        this.speed = Math.min(this.speed * 1.03, this.baseSpeed * 1.6);
        const fdef = ENEMY_TYPES.find((t) => t.id === 'factorial');
        let nhp = this.value * fdef.hpMult + fdef.hpFlat;
        if (this._class !== 'fodder') {
          nhp = Math.floor(nhp * getHpMult());
          if (this.anomaly) nhp = Math.floor(nhp * 1.3);
        }
        this.maxHp = Math.min(Math.floor(nhp * 3), this.baseMaxHp * FACTORIAL_HP_CAP);
        this.hp = this.maxHp;
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `${this.factTicks}!`, '#888', 0.8, null, 14));
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'amicable') {
      // Mirrored orbit homing: both members circle their shared midpoint at
      // 70px (180° phase-shifted by construction) while the midpoint homes
      // toward the player. Exactly one member (_pairLead, assigned when the
      // link is normalized) applies the pair motion per frame so the pair
      // never double-steps; the other only advances its own timers/contact.
      this.pairWindowT = Math.max(0, this.pairWindowT - dt);
      if (this.pairWindowT <= 0) this.pairMutual = false;
      const partner = this.pairPartner;
      if (partner && !partner.dead && !this.griefed && !partner.griefed) {
        if (partner.pairPartner !== this) {
          partner.pairPartner = this; // self-heal link
          this._pairLead = true;
          partner._pairLead = false;
        } else if (!this._pairLead && !partner._pairLead) {
          this._pairLead = true;
        }
        const lead = this._pairLead;
        if (lead && canMove) {
          const midX = (this.x + partner.x) / 2;
          const midY = (this.y + partner.y) / 2;
          let tX = midX, tY = midY;
          if (d > 0) {
            tX += (dx / d) * this.speed * dt * 60;
            tY += (dy / d) * this.speed * dt * 60;
          }
          // The orbit offset is measured from the ORIGINAL midpoint (the
          // homing is a pure translation of the pair) and rotated by ω·dt,
          // then renormalized to the orbit radius — so the rotation rate is
          // exactly orbitSpeed rad/s and homing never skews the angle.
          const ox = partner.x - midX;
          const oy = partner.y - midY;
          const c = Math.cos(this.orbitSpeed * dt);
          const s = Math.sin(this.orbitSpeed * dt);
          const rx = ox * c - oy * s;
          const ry = ox * s + oy * c;
          const rd = Math.hypot(rx, ry) || 1;
          const nx = (rx / rd) * this.orbitRadius;
          const ny = (ry / rd) * this.orbitRadius;
          this.x = tX - nx;
          this.y = tY - ny;
          partner.x = tX + nx;
          partner.y = tY + ny;
        }
      } else {
        // Griefed or partnerless: standard homing at (possibly boosted) speed.
        if (d > 0 && canMove) {
          this.x += (dx / d) * this.speed * dt * 60;
          this.y += (dy / d) * this.speed * dt * 60;
        }
        this.angle += dt * 0.5;
      }
    } else if (this.type === 'lim') {
      // Converger: fires a homing EnemyProjectile every 2.2s (max 1 alive —
      // the timer only counts down while no shot is flying). Each consecutive
      // shot turns 35% faster; after 5 shots the 6th is a guaranteed lock-on
      // (turnRate 25 + reticle, Task C contract). ANY damage resets the
      // convergence (takeDamage hook).
      if (this.limShot && (!state.projectiles.includes(this.limShot) || !this.limShot.alive)) {
        this.limShot = null;
      }
      if (!this.limShot) this.limTimer -= dt;
      if (this.limTimer <= 0 && !this.limShot && d < 600) {
        const angle = Math.atan2(dy, dx);
        const guaranteed = this.limShots >= 5;
        const turnRate = guaranteed ? 25 : 1.5 * Math.pow(1.35, this.limShots);
        this.limShot = new EnemyProjectile(this.x, this.y, angle, this.value, { turnRate, guaranteed });
        state.projectiles.push(this.limShot);
        this.limShots++;
        this.limTimer = 2.2;
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else if (this.type === 'phi') {
      // Golden regen: 6%/s while unhit, 9%/s below half HP; any hit pauses
      // the regen for 3s (regenTimer). The spiral telegraph rotates only
      // while regenerating.
      this.regenTimer = Math.max(0, this.regenTimer - dt);
      if (this.regenTimer <= 0) {
        const low = this.hp < this.maxHp * 0.5;
        const rate = (low ? 0.09 : 0.06) * dt;
        if (this.hp < this.maxHp) {
          this.hp = Math.min(this.maxHp, this.hp + this.maxHp * rate);
        }
        this.phiSpiralAngle += dt * 2.5;
      }
      const speed = this.hp < this.maxHp * 0.5 ? this.speed * 1.15 : this.speed;
      if (d > 0 && canMove) {
        this.x += (dx / d) * speed * dt * 60;
        this.y += (dy / d) * speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'pi') {
      // Ring emitter: expanding shockwave rings (40→500px over 2.3s), max 3
      // alive. A ring damages the player once when its leading edge crosses
      // them (0.5× damage, phaseIntangible respected); rings pass through
      // enemies and each other. 0.4s telegraph before each emission.
      for (const ring of this.rings) {
        const prevR = ring.r;
        ring.t += dt;
        ring.r = this.ringStartR + (ring.t / this.ringLife) * (this.ringMaxR - this.ringStartR);
        if (!ring.hitPlayer && player &&
            !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
          const dRing = Math.hypot(player.x - this.x, player.y - this.y);
          if (dRing <= ring.r && dRing > prevR - 1) {
            ring.hitPlayer = true;
            player.takeDamage(this.damage * 0.5, this.type);
          }
        }
      }
      this.rings = this.rings.filter((r) => r.t < this.ringLife);
      this.ringTimer -= dt;
      if (this.ringTimer <= 0) {
        if (this.rings.length < this.ringMaxAlive) {
          this.rings.push({ r: this.ringStartR, t: 0, hitPlayer: false });
          this.ringTimer = 3.0;
        } else {
          this.ringTimer = 0.1; // ring slots full — retry shortly
        }
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'canceller') {
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'summation') {
      // Σ Merger: every 5s a 1.0s telegraph (glyph + dashed chain), then the
      // nearest non-Σ enemy within 300px is absorbed (dies silently; the Σ
      // gains its value + HP, +0.5× its size, +5% speed cap 1.5× base).
      // Damage during the telegraph — or the target dying — cancels and
      // stuns the Σ for 1s. No target in range: pull the player 40px + fire
      // a 3-shot fan.
      if (this.sumState === 'stunned') {
        this.sumStunTimer -= dt;
        if (this.sumStunTimer <= 0) this.sumState = 'idle';
      } else if (this.sumState === 'windup') {
        this.sumWindup -= dt;
        if (this.sumTarget && (this.sumTarget.dead || !state.enemies.includes(this.sumTarget))) {
          this.sumState = 'stunned';
          this.sumStunTimer = 1;
          this.sumTarget = null;
          this.sumTimer = this.sumInterval;
        } else if (this.sumWindup <= 0) {
          const target = this.sumTarget;
          if (target && !target.dead) {
            target.dead = true;
            target.dissolveTimer = 0.4;
            this.value += target.value;
            this.maxHp += target.hp;
            this.hp += target.hp;
            this.size += target.size * 0.5;
            this.speed = Math.min(this.speed * 1.05, this.baseSpeed * 1.5);
            state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `Σ ${target.value}`, '#888', 0.9, null, 14));
          }
          this.sumTarget = null;
          this.sumState = 'idle';
          this.sumTimer = this.sumInterval;
        }
      } else {
        this.sumTimer -= dt;
        if (this.sumTimer <= 0) {
          let best = null;
          let bestD = this.sumRange;
          for (const e of state.enemies) {
            if (e === this || e.dead) continue;
            if (e.type === 'summation') continue;
            const dd = Math.hypot(e.x - this.x, e.y - this.y);
            if (dd < bestD) { bestD = dd; best = e; }
          }
          if (best) {
            this.sumState = 'windup';
            this.sumWindup = this.sumWindupTime;
            this.sumTarget = best;
          } else {
            // No target: pull the player 40px (skipped while i-phasing) and
            // fire a 3-projectile fan.
            if (player && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
              const pd = Math.hypot(player.x - this.x, player.y - this.y);
              if (pd > 1) {
                player.x += ((this.x - player.x) / pd) * 40;
                player.y += ((this.y - player.y) / pd) * 40;
              }
            }
            const baseA = Math.atan2(dy, dx);
            for (let i = -1; i <= 1; i++) {
              state.projectiles.push(new EnemyProjectile(this.x, this.y, baseA + i * 0.25, this.value));
            }
            this.sumTimer = this.sumInterval;
          }
        }
      }
      if (this.sumState !== 'stunned' && d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'inverse') {
      // f⁻¹ (W8): standard homing — the counter-retaliation lives in
      // takeDamage (source 'counter'). Deterministic: no rng.
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'denominator') {
      // p/q (W8): the 1.5s stationary-player timer fills while the player's
      // position is unchanged; on completion the enemy gains +200% speed and
      // +50% damage and spawns ONE fodder (via _spawnQueue) — once per
      // activation. ANY player movement clears the buff and restarts the
      // timer, so re-idling can activate it again. Fully deterministic: no
      // rng beyond the fodder spawn itself. The idle accumulation runs
      // BEFORE the movement check so the movement frame ends at 0.
      if (player) {
        if (!this.denActive) this.denIdleTimer += dt;
        if (this.denLastPX !== player.x || this.denLastPY !== player.y) {
          this.denLastPX = player.x;
          this.denLastPY = player.y;
          this.denIdleTimer = 0;
          if (this.denActive) {
            this.denActive = false;
            this.speed = this.baseSpeed;
            this.damage = this.baseDamage;
          }
        }
        if (!this.denActive && this.denIdleTimer >= 1.5) {
          this.denIdleTimer = 0;
          this.denActive = true;
          this.speed = this.baseSpeed * 3;
          this.damage = Math.floor(this.baseDamage * 1.5);
          const fodder = new Enemy(1, this.x + rand(-30, 30), this.y + rand(-30, 30), 'fast');
          fodder.size = 14;
          fodder.hp = 1;
          fodder.maxHp = 1;
          fodder.displayNumber = String(this.value % 10 + 1);
          (state._spawnQueue ||= []).push(fodder);
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'p/q ↑', '#888', 0.8, null, 14));
        }
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'mirror') {
      // e (W8): the economy bites back — every 6s (state.gameTime boundary,
      // fully deterministic) its value becomes the player's effective value
      // and its HP/damage re-scale from value via the constructor formula
      // (the factorial recompute pattern: class hpMult fold, anomaly fold,
      // then the ×3 triple-HP pool). Speed/size stay constructor-time.
      if (player) {
        const mtick = Math.floor(state.gameTime / 6);
        if (mtick !== this.mirrorTick) {
          this.mirrorTick = mtick;
          const mdef = ENEMY_TYPES.find((t) => t.id === 'mirror');
          this.value = Math.floor(effectiveValue(player.value));
          let nhp = this.value * mdef.hpMult + mdef.hpFlat;
          if (this._class !== 'fodder') {
            nhp = Math.floor(nhp * getHpMult());
            if (this.anomaly) nhp = Math.floor(nhp * 1.3);
          }
          this.maxHp = Math.floor(nhp * 3);
          this.hp = this.maxHp;
          this.damage = Math.floor((3 + this.value * 1.2) * 5 * (this._class !== 'fodder' ? getDamageMult() : 1));
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `e = ${this.value}`, '#888', 0.8, null, 14));
        }
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'bomber') {
      this.bombTimer -= dt;
      if (this.bombTimer <= 0) {
        this.bombTimer = rand(4, 6);
        state.projectiles.push(new BombProjectile(this.x, this.y, this.value));
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'voidcaller') {
      this.voidTimer -= dt;
      if (this.voidTimer <= 0) {
        this.voidTimer = rand(6, 8);
        const targetX = player.x + rand(-100, 100);
        const targetY = player.y + rand(-100, 100);
        state.projectiles.push(new BlackHoleZone(clamp(targetX, 30, W - 30), clamp(targetY, 30, H - 30), this.value));
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else if (this.type === 'elite') {
      if (this.surgeCharging) {
        this.surgeCharge -= dt;
        if (this.surgeCharge <= 0) {
          this.surgeCharging = false;
          state.screenShake = Math.min(state.screenShake + 2, 6);
          for (let i = 0; i < 20; i++) {
            const a = rand(0, Math.PI * 2);
            state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8), rand(3, 6), '#666', rand(0.3, 0.7)));
          }
          const surgeD = this.size * 3;
          const sd = Math.hypot(player.x - this.x, player.y - this.y);
          if (sd < surgeD && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
            player.takeDamage(this.damage * 0.6, this.type);
            const pushAngle = Math.atan2(player.y - this.y, player.x - this.x);
            player.x += Math.cos(pushAngle) * 30;
            player.y += Math.sin(pushAngle) * 30;
            state.floatingTexts.push(new FloatingText(player.x, player.y - 20, 'SURGE', '#c44', 0.6, null, 14));
          }
        }
      } else {
        if (this.skillTimer <= 0 && d < this.size * 4) {
          this.skillTimer = rand(4, 7);
          this.surgeCharging = true;
          this.surgeCharge = 0.6;
        }
        if (d > 0) {
          this.x += (dx / d) * this.speed * dt * 60;
          this.y += (dy / d) * this.speed * dt * 60;
        }
        this.angle += dt * 0.5;
      }
    } else if (this.type === 'kMelee') {
      this.meleeCooldown -= dt;
      if (this.meleeTimer > 0) this.meleeTimer -= dt;
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
      const reach = this.size + player.size * 0.5 + 6;
      if (d < reach) {
        if (this.meleeCooldown <= 0) {
          this.meleeTimer = 0.18;
          player.takeDamage(this.damage * 0.4, this.type);
          this.meleeCooldown = 0.8;
          const pushA = Math.atan2(dy, dx);
          this.x -= Math.cos(pushA) * 6;
          this.y -= Math.sin(pushA) * 6;
        }
      }
    } else if (this.type === 'kRanged') {
      this.shootTimer -= dt;
      if (d > 0) {
        if (d > this.preferredDist) {
          if (canMove) {
            this.x += (dx / d) * this.speed * 0.8 * dt * 60;
            this.y += (dy / d) * this.speed * 0.8 * dt * 60;
          }
        } else if (d < this.preferredDist * 0.5) {
          if (canMove) {
            this.x -= (dx / d) * this.speed * 0.6 * dt * 60;
            this.y -= (dy / d) * this.speed * 0.6 * dt * 60;
          }
        }
        this.angle = Math.atan2(dy, dx);
      }
      if (this.shootTimer <= 0 && d < 500) {
        const angle = Math.atan2(player.y - this.y, player.x - this.x);
        state.projectiles.push(new EnemyProjectile(this.x, this.y, angle, this.value));
        this.shootTimer = (this.shootInterval || 1.0) + rand(0, this.shootIntervalRand || 1.0);
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'explosive') {
      if (this.ticking) {
        this.fuseTimer -= dt;
        if (this.fuseTimer <= 0) {
          this.explode();
          return true;
        }
      } else if (d < EXPLOSIVE_AGGRO) {
        this.ticking = true;
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else if (this.type === 'vector') {
      // î orbit: position is a pure function of the player + orbitAngle, so
      // the radius stays exactly 140px even while the player moves (the
      // anti-stationary geometry). Constant angular speed — no rng.
      if (!this.vectorOrbitInit) {
        this.vectorOrbitInit = true;
        this.orbitAngle = Math.atan2(this.y - player.y, this.x - player.x);
      }
      this.orbitAngle += this.orbitSpeed * dt;
      this.x = player.x + Math.cos(this.orbitAngle) * this.orbitRadius;
      this.y = player.y + Math.sin(this.orbitAngle) * this.orbitRadius;
      // Tangential shots: perpendicular to the radius — the orbit tangent is
      // (cos(a+π/2), sin(a+π/2)) = (−sin a, cos a), i.e. the direction of
      // motion. Fixed interval, fully deterministic.
      this.vectorShotTimer -= dt;
      if (this.vectorShotTimer <= 0) {
        this.vectorShotTimer = this.vectorShotInterval + rand(0, this.vectorShotRand);
        state.projectiles.push(new EnemyProjectile(this.x, this.y, this.orbitAngle + Math.PI / 2, this.value));
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'plotter') {
      // f(x) sine path: x = baseX + amp·sin(k·t), y = baseY + speed·t. Fully
      // deterministic (self-timer, no rng, no hitstun gating — the position
      // is a pure function of time).
      this.plotT += dt;
      this.x = this.plotBaseX + this.plotAmp * Math.sin(this.plotK * this.plotT);
      this.y = this.plotBaseY + this.plotSpeed * this.plotT;
      const moved = Math.hypot(this.x - this.plotPrevX, this.y - this.plotPrevY);
      this.plotPrevX = this.x;
      this.plotPrevY = this.y;
      // Trail: one cell per trailSpacing px travelled; cells live ~1s.
      this.plotTrailAccum += moved;
      while (this.plotTrailAccum >= this.plotTrailSpacing) {
        this.plotTrailAccum -= this.plotTrailSpacing;
        this.plotTrail.push({ x: this.x, y: this.y, t: this.plotTrailLife });
      }
      for (const cell of this.plotTrail) cell.t -= dt;
      this.plotTrail = this.plotTrail.filter((c) => c.t > 0);
      // Trail damage: a per-frame distance check against the player (NOT new
      // enemy entities — the trail never touches state.enemies/_spawnQueue).
      // Phase gate respected: epsilon is the ONLY phasing exception.
      if (player && this.contactCd <= 0 &&
          !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        for (const cell of this.plotTrail) {
          if (Math.hypot(player.x - cell.x, player.y - cell.y) < this.plotTrailRadius + player.size * 0.5) {
            player.takeDamage(this.damage * 0.2, this.type);
            this.contactCd = 0.5;
            break;
          }
        }
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'tangent') {
      // Slow homing (same pattern as the standard homing branches): toward
      // the ½ clone while char 'h' and the clone is alive, else the player.
      // The clone lives on state.clone (Clone instance with x/y/hp).
      const clone = state.clone;
      let tx = player.x, ty = player.y;
      if (state.selectedChar === 'h' && clone && clone.hp > 0) {
        tx = clone.x;
        ty = clone.y;
      }
      const tdx = tx - this.x;
      const tdy = ty - this.y;
      const td = Math.hypot(tdx, tdy);
      if (td > 0 && canMove) {
        this.x += (tdx / td) * this.speed * dt * 60;
        this.y += (tdy / td) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else {
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    }

    // W8 Task C: vector (orbit) and plotter (sine path) set their position
    // absolutely from their movement law — clamping would break the
    // radius/path invariant for a frame, so they skip it.
    if (this.type !== 'vector' && this.type !== 'plotter') {
      this.x = clamp(this.x, -20, W + 20);
      this.y = clamp(this.y, -20, H + 20);
    }

    // Edge redirect: if at clamped edge, nudge toward player. vector/plotter
    // skip it — their positions are movement-law owned.
    if (player) {
      if ((this.x <= -15 || this.x >= W + 15) || (this.y <= -15 || this.y >= H + 15)) {
        const pdx = player.x - this.x;
        const pdy = player.y - this.y;
        const pd = Math.hypot(pdx, pdy);
        if (pd > 0 && canMove && this.type !== 'vector' && this.type !== 'plotter') {
          this.x += (pdx / pd) * this.speed * 0.5 * dt * 60;
          this.y += (pdy / pd) * this.speed * 0.5 * dt * 60;
        }
      }
    }

    const finalD = Math.hypot(player.x - this.x, player.y - this.y);
    // W8 zero (Task B): contact is inert — the 0 drifts through you harmlessly.
    if (finalD < this.size * 0.5 + player.size * 0.5 && this.contactCd <= 0 && this.type !== 'zero') {
      // W8 ε EPSILON (Task C): the FIRST deliberate phasing exception — its
      // contact pierces phaseIntangible, so i-char phasing/phase-dash
      // pass-through does NOT protect from it. Every other enemy keeps
      // respecting the gate (the phaseGate check is untouched for them).
      const phaseGate = !(player.charCfg && player.charCfg.phasing && player.phaseIntangible);
      if (phaseGate || this.type === 'epsilon') {
        // Radix (√) contact deals 0.25× (per-hit shaping already weakens
        // incoming damage; its own touch is also dampened).
        player.takeDamage(this.damage * (this.type === 'radix' ? 0.25 : 0.3), this.type);
        if (this.type === 'negative') {
          player.ledgerDeficit = 3.0;
        }
        this.contactCd = 0.5;
      }
    }

    return true;
  }

  useSkills(dt, player, d) {
    this.skillTimer -= dt;
    if (this.skillTimer > 0) return;

    if (this.type === 'normal') {
      this.skillTimer = rand(4, 7);
      if (state.enemies.length < MAX_ENEMIES_HARD_CAP) {
        const count = rng() < 0.5 ? 1 : 2;
        for (let i = 0; i < count; i++) {
          const fx = this.x + rand(-40, 40);
          const fy = this.y + rand(-40, 40);
          const fodder = new Enemy(1, fx, fy, 'fast');
          fodder.size = 14;
          fodder.hp = 1;
          fodder.maxHp = 1;
          fodder.displayNumber = String(this.value % 10 + 1);
          (state._spawnQueue ||= []).push(fodder);
        }
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '+1', '#888', 0.6, null, 12));
      }
    }

    if (this.type === 'tank') {
      this.skillTimer = rand(3, 5);
      this.ledgerStacks = Math.min(5, (this.ledgerStacks || 0) + 1);
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `LEDGER ×${this.ledgerStacks}`, '#555', 0.5, null, 11));
    }

    if (this.type === 'shooter') {
      this.skillTimer = rand(5, 8);
      this.splitFireCount = 3;
    }
  }

  draw() {
    if (this.dead && this.dissolveTimer <= 0) return;
    ctx.save();

    // Amicable tether (W3): faint dashed line to the live partner; brightens
    // with the 2s mutual-hit window freshness. World-space (pre-translate).
    if (this.type === 'amicable' && this.pairPartner && !this.pairPartner.dead &&
        !this.griefed && !this.pairPartner.griefed) {
      const windowFresh = Math.min(this.pairWindowT, this.pairPartner.pairWindowT);
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + 0.12 * (windowFresh / 2)})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(this.pairPartner.x, this.pairPartner.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Σ absorb telegraph (W3): dashed chain to the windup target (Task C
    // ChainLine primitive). World-space (pre-translate).
    if (this.type === 'summation' && this.sumState === 'windup' && this.sumTarget && !this.sumTarget.dead) {
      const t = 1 - this.sumWindup / this.sumWindupTime;
      ChainLine(this.x, this.y, this.sumTarget.x, this.sumTarget.y, '#00e5ff', t);
    }

    // W8 f(x) PLOTTER trail (Task C): fading world-space cells — the mobile
    // hazard trail (damage lives in update(); draw-only here). Alpha follows
    // the ~1s cell life. Balanced: own save/restore.
    if (this.type === 'plotter' && this.plotTrail.length > 0) {
      ctx.save();
      for (const cell of this.plotTrail) {
        const fade = cell.t / this.plotTrailLife;
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + 0.15 * fade})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cell.x, cell.y, this.plotTrailRadius * (0.6 + 0.4 * fade), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.translate(this.x, this.y);

    if (this.spawnTimer > 0) {
      const spawnProgress = 1 - (this.spawnTimer / 0.3);
      ctx.globalAlpha = spawnProgress;
      const spawnScale = 0.5 + spawnProgress * 0.5;
      ctx.scale(spawnScale, spawnScale);
    }

    if (this.type === 'elite') {
      // 2026-08-07 (game-improvement): cached gradient — the old code
      // allocated a radial gradient per elite per frame (dozens/frame in
      // elite waves). Rebuilt only when size changes.
      if (!this._eliteGrad || this._eliteGradSize !== this.size) {
        this._eliteGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, this.size * 1.5);
        this._eliteGrad.addColorStop(0, 'rgba(180, 150, 50, 0.12)');
        this._eliteGrad.addColorStop(1, 'rgba(180, 150, 50, 0)');
        this._eliteGradSize = this.size;
      }
      const eliteGrad = this._eliteGrad;
      ctx.fillStyle = eliteGrad;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.hitFlash > 0) ctx.globalAlpha = 0.5;

    const bgSize = this.size * 0.9;
    ctx.strokeStyle = `rgba(0,0,0,${this.hitFlash > 0 ? 0.15 : 0.06})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
    ctx.stroke();

    if (this.type === 'fast') {
      ctx.strokeStyle = 'rgba(0,0,0,0.04)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'tank') {
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'fraction') {
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'negative') {
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 1.1, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'imaginary') {
      if (this.phaseTimer > this.phaseInterval * 0.5) {
        ctx.globalAlpha = 0.3;
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.05)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'prime') {
      const primePulse = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + primePulse * 0.08})`;
      ctx.lineWidth = this.vulnerableTimer > 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'exponent') {
      const growthRing = Math.min(this.growthCount, 3);
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + growthRing * 0.02})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + growthRing * 4, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'infinity') {
      const infPulse = Math.sin(Date.now() * 0.004) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + infPulse * 0.06})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.65, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'shooter') {
      // Wind-up telegraph before Split Fire triggers, so the spread is dodgeable on read.
      if (this.shootTimer < 0.5) {
        const tp = 1 - this.shootTimer / 0.5;
        ctx.strokeStyle = `rgba(180,80,40,${0.08 + tp * 0.22})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 6 + tp * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'splitter') {
      // Hairline cracks that grow as it takes damage, so the split reads ahead of time.
      const dmgPct = 1 - this.hp / this.maxHp;
      const cracks = Math.floor(dmgPct * 4);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      for (let i = 0; i < cracks; i++) {
        const a = (i / 4) * Math.PI * 2 + this.size;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * bgSize, Math.sin(a) * bgSize);
        ctx.stroke();
      }
    } else if (this.type === 'bomber') {
      if (this.bombTimer < 1.0) {
        const bp = 1 - this.bombTimer / 1.0;
        ctx.strokeStyle = `rgba(136,68,68,${0.1 + bp * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3 + bp * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      const bombPulse = Math.sin(Date.now() * 0.008) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(136,68,68,${0.05 + bombPulse * 0.08})`;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (this.type === 'explosive') {
      const fz = Math.sin(Date.now() * 0.01) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(200,40,40,${0.08 + fz * 0.25})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + fz * 4, 0, Math.PI * 2);
      ctx.stroke();
      if (this.ticking) {
        const fusePct = Math.max(0, this.fuseTimer / (this.origFuseTimer || 2.5));
        ctx.strokeStyle = `rgba(220,60,60,${0.2 + fusePct * 0.3})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 7, -Math.PI / 2, -Math.PI / 2 + fusePct * Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'dasher') {
      if (this.dashWindup > 0) {
        const wp = 1 - this.dashWindup / 0.6;
        ctx.strokeStyle = `rgba(100,100,100,${0.1 + wp * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3 + wp * 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'voidcaller') {
      const vp = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(20,20,20,${0.06 + vp * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(20,20,20,${0.04 + vp * 0.06})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'elite') {
      const ep = Math.sin(Date.now() * 0.006) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(150,40,40,${0.06 + ep * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'kMelee') {
      // Jagged double ring + crosshair tick to signal a sword enemy (dark, no new palette).
      ctx.strokeStyle = 'rgba(0,0,0,0.10)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 8, 0, Math.PI * 2);
      ctx.stroke();
      const tick = 3 + (this.meleeTimer > 0 ? 3 : 0);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -(bgSize + 8));
      ctx.lineTo(0, -(bgSize + 8 - tick));
      ctx.moveTo(bgSize + 8, 0);
      ctx.lineTo(bgSize + 8 - tick, 0);
      ctx.stroke();
    } else if (this.type === 'kRanged') {
      // Subtle always-on sight ring + tick to signal a gunner (dark palette only).
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.20)';
      ctx.lineWidth = 1;
      const sight = bgSize + 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(this.angle) * sight, Math.sin(this.angle) * sight);
      ctx.lineTo(Math.cos(this.angle) * (sight + 4), Math.sin(this.angle) * (sight + 4));
      ctx.stroke();
    } else if (this.type === 'factorial') {
      // Rotating "k!" telegraph ring — the current tick count rides the ring.
      const k = Math.min(this.factorialTick, 9);
      const a = this.factRingAngle;
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 6, a, a + Math.PI * 1.4);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${k}!`, 0, -(bgSize + 7));
      // The factorial ring wraps twice once it has ticked 4+ times.
      if (this.factTicks >= 4) {
        ctx.strokeStyle = 'rgba(0,0,0,0.05)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 10, a * 1.3, a * 1.3 + Math.PI * 1.6);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (this.type === 'amicable') {
      // 2s mutual-window freshness ring: a countdown arc on each member.
      if (this.pairWindowT > 0) {
        const wp = this.pairWindowT / 2;
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + wp * 0.15})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3, -Math.PI / 2, -Math.PI / 2 + wp * Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'radix') {
      // Permanent √ ring: dashed circle with a gap + tick — reads as a root.
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, 0.2, Math.PI * 2 + 0.2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(0,0,0,0.2)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bgSize + 7, 0);
      ctx.lineTo(bgSize + 3, -4);
      ctx.moveTo(bgSize + 7, 0);
      ctx.lineTo(bgSize + 3, 4);
      ctx.stroke();
    } else if (this.type === 'lim') {
      // ε convergence counter next to the glyph — ε → 0 as shots converge.
      const rem = Math.max(0, 5 - this.limShots);
      ctx.fillStyle = `rgba(0,0,0,${rem === 0 ? 0.55 : 0.3})`;
      ctx.font = `${9 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText(`ε${rem}`, bgSize * 0.8, -this.size * 0.3);
    } else if (this.type === 'phi') {
      // Golden spiral telegraph: rotates while regenerating, stops + dims
      // during the 3s hit pause.
      const regen = this.regenTimer <= 0;
      const pulse = Math.sin(this.phiSpiralAngle * 1.7) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${regen ? 0.05 + pulse * 0.09 : 0.03})`;
      ctx.lineWidth = 1.5;
      const a0 = this.phiSpiralAngle;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, a0, a0 + Math.PI * 0.9);
      ctx.arc(0, 0, bgSize + 7, a0 + Math.PI, a0 + Math.PI * 1.5);
      ctx.stroke();
    } else if (this.type === 'pi') {
      // Emission telegraph: pulsing full ring + countdown arc while arming.
      if (this.ringTimer < 0.4) {
        const tp = 1 - this.ringTimer / 0.4;
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + tp * 0.14})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 4 + tp * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(0,0,0,${0.1 + tp * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 6, -Math.PI / 2, -Math.PI / 2 + tp * Math.PI * 2);
        ctx.stroke();
      }
      // Live rings: dashed expanding circles that fade with age.
      for (const ring of this.rings) {
        const fade = 1 - ring.t / this.ringLife;
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + 0.1 * fade})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, ring.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (this.type === 'canceller') {
      // Constant ∅ ring at the pulse radius.
      const cp = Math.sin(Date.now() * 0.004) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + cp * 0.05})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, this.cancelPulseRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Death pulse visual (0.3s): expanding ring via the shared primitive.
      if (this.cancelPulse > 0) {
        PulseRing(0, 0, this.cancelPulseRadius, '#444', 1 - this.cancelPulse / 0.3);
      }
    } else if (this.type === 'summation') {
      // Windup: pulsing ∑ glyph + bright ring. Stunned: broken dashed ring.
      if (this.sumState === 'windup') {
        const wp = 1 - this.sumWindup / this.sumWindupTime;
        const pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.02);
        ctx.strokeStyle = `rgba(0,0,0,${0.08 + wp * 0.12})`;
        ctx.lineWidth = 2 + wp * 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 4 + wp * 5, 0, Math.PI * 2 * wp);
        ctx.stroke();
        ctx.fillStyle = `rgba(0,0,0,${0.25 + 0.15 * pulse})`;
        ctx.font = `${Math.max(10, this.size * 0.35) * (state.textScale || 1)}px "Times New Roman", serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText('∑', 0, -this.size * 0.9);
      } else if (this.sumState === 'stunned') {
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (this.type === 'matrix') {
      // 3×3 grid body: nine cells over the shared pool — dead cells (killed
      // by pool loss, top-left first) go dark. Static geometry: no pulse,
      // no rng, reduce-motion safe by construction.
      const cw = this.size * 0.4;
      const gap = 2;
      const off = cw + gap;
      const cellsDead = this.matrixCellKills ? this.matrixCellKills.length : 0;
      for (let i = 0; i < 9; i++) {
        const cx = -off + (i % 3) * off;
        const cy = -off + Math.floor(i / 3) * off;
        ctx.fillStyle = i < cellsDead ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.06)';
        ctx.fillRect(cx - cw / 2, cy - cw / 2, cw, cw);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - cw / 2, cy - cw / 2, cw, cw);
      }
    } else if (this.type === 'modulus') {
      // |x| absolute-value bars: a vertical pair flanking the glyph.
      const m = bgSize + 6;
      ctx.strokeStyle = 'rgba(0,0,0,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-m, -bgSize * 0.9);
      ctx.lineTo(-m, bgSize * 0.9);
      ctx.moveTo(m, -bgSize * 0.9);
      ctx.lineTo(m, bgSize * 0.9);
      ctx.stroke();
    } else if (this.type === 'zero') {
      // 0: a faint open ring — reads as an empty, harmless glyph.
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'inverse') {
      // f⁻¹ (W8): dashed inverse ring + superscript label. Static — no
      // Date.now pulse — so it is accessibility-neutral under reduce-motion.
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText('f⁻¹', bgSize * 0.8, -this.size * 0.3);
    } else if (this.type === 'denominator') {
      // p/q (W8): bright full ring while buffed; otherwise a 1.5s idle-fill
      // arc telegraph that completes exactly as the buff triggers.
      if (this.denActive) {
        ctx.strokeStyle = 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (this.denIdleTimer > 0) {
        const fp = Math.min(1, this.denIdleTimer / 1.5);
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 4, -Math.PI / 2, -Math.PI / 2 + fp * Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'mirror') {
      // e (W8): double mirror ring — solid inner, dashed outer.
      ctx.strokeStyle = 'rgba(0,0,0,0.1)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.05)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'epsilon') {
      // ε: tight dashed double ring — the barrier that ignores i-dash
      // pass-through. Static (no pulse; accessibility-safe).
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 7, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'vector') {
      // î: faint orbit circle at orbitRadius + a tick along the current
      // tangential shot direction. The circle's alpha breathes slowly unless
      // accessibilityMode (reduce-motion) is on.
      const pulse = state.accessibilityMode ? 0 : 0.02 * Math.sin(this.orbitAngle * 2);
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + pulse})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, this.orbitRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 2;
      const ta = this.orbitAngle + Math.PI / 2;
      const tr = bgSize + 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ta) * tr, Math.sin(ta) * tr);
      ctx.lineTo(Math.cos(ta) * (tr + 6), Math.sin(ta) * (tr + 6));
      ctx.stroke();
    } else if (this.type === 'tangent') {
      // Arrow tick toward the live homing target (½ clone if char 'h' and
      // alive, else the player) — reads the escort pressure at a glance.
      const clone = state.clone;
      let tx = 0, ty = 0;
      if (state.selectedChar === 'h' && clone && clone.hp > 0) {
        tx = clone.x - this.x;
        ty = clone.y - this.y;
      } else if (state.player) {
        tx = state.player.x - this.x;
        ty = state.player.y - this.y;
      }
      const td = Math.hypot(tx, ty) || 1;
      const ux = tx / td, uy = ty / td;
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ux * (bgSize + 3), uy * (bgSize + 3));
      ctx.lineTo(ux * (bgSize + 10), uy * (bgSize + 10));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ux * (bgSize + 10), uy * (bgSize + 10));
      ctx.lineTo(ux * (bgSize + 10) - uy * 5, uy * (bgSize + 10) + ux * 5);
      ctx.moveTo(ux * (bgSize + 10), uy * (bgSize + 10));
      ctx.lineTo(ux * (bgSize + 10) + uy * 5, uy * (bgSize + 10) - ux * 5);
      ctx.stroke();
    } else if (this.type === 'plotter') {
      // f(x): a tiny formula tag rides the glyph (static; accessibility-safe).
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText('f(x)', 0, -this.size * 0.7);
    }

    if (this.anomaly) {
      // Draw-only anomaly accent: derive it from stable enemy state rather
      // than consuming the gameplay RNG (or the ambient Math.random stream).
      const glitch = (Math.abs(Math.floor(this.x + this.y + this.value)) % 10 === 0) ? 2 : 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.08 + glitch * 0.04})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([glitch > 0 ? 1 : 3, glitch > 0 ? 2 : 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + glitch, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      ctx.strokeStyle = `rgba(0,0,0,${0.03 * this.ledgerStacks})`;
      ctx.lineWidth = this.ledgerStacks;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + this.ledgerStacks * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.type === 'shield' && this.fractureStacks < this.maxFractureStacks) {
      ctx.strokeStyle = `rgba(100,100,100,${0.04 * (this.maxFractureStacks - this.fractureStacks)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (this.type === 'elite' && this.surgeCharging) {
      const surgePct = 1 - this.surgeCharge / 0.6;
      ctx.strokeStyle = `rgba(180,60,60,${0.08 + surgePct * 0.12})`;
      ctx.lineWidth = 2 + surgePct * 3;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5 + surgePct * this.size * 2, 0, Math.PI * 2 * surgePct);
      ctx.stroke();
    }

    if (this.flashTimer > 0) {
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = Math.min(this.flashTimer * 6, 0.8);
      ctx.beginPath();
      ctx.arc(0, 0, this.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (this.dissolveTimer > 0) {
      const progress = 1 - this.dissolveTimer / 0.4;
      ctx.save();
      ctx.globalAlpha = 1 - progress;
      ctx.scale(1 - progress * 0.5, 1 - progress * 0.5);
      ctx.fillStyle = `rgba(255,255,255,${progress * 0.6})`;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1 + progress * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.restore();
      return;
    }

    const hpW = this.size * 1.2;
    const hpH = 3;
    const hpY = -this.size * 0.8;
    ctx.fillStyle = '#ddd';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = this.type === 'tank' ? '#555' : '#333';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);

    const fontSize = Math.max(14, this.size * 0.5);
    ctx.save();
    if (this.hitSquash > 0) {
      ctx.scale(1, 0.85 + 0.15 * (1 - this.hitSquash / 0.1));
    }
    ctx.font = `${fontSize * (state.textScale || 1)}px ${this.font}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = this.hitFlash > 0 ? '#c44' : '#333';
    ctx.fillText(this.displayNumber, 0, 1);

    if (this.damageFlash > 0) {
      ctx.globalAlpha = this.damageFlash / 0.08 * 0.6;
      ctx.fillStyle = '#fff';
      ctx.fillText(this.displayNumber, 0, 1);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    ctx.fillStyle = '#999';
    ctx.font = `${fontSize * 0.4 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(`(${this.value})`, 0, this.size * 0.2);

    if (this.subStamp && this.subStamp.t > 0) {
      ctx.save();
      ctx.fillStyle = '#c44';
      ctx.font = `${fontSize * 0.35 * (state.textScale || 1)}px ${this.font}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.subStamp.text, this.size * 0.75, 1);
      ctx.restore();
    }

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      const dr = Math.min(this.ledgerStacks * 15, 60);
      ctx.fillStyle = '#555';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`−${dr}%`, 0, hpY - 3);
    }
    if (this.type === 'prime' && this.vulnerableTimer > 0) {
      ctx.fillStyle = '#a40';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${this.comboRequired - this.comboCount} more`, 0, hpY - 3);
    }

    ctx.restore();
  }
}


