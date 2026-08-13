import { state } from './state.js';
import { rand, randInt, rng } from './utils.js';
import { ENEMY_TYPES, ENEMY_UNLOCK_WAVE } from '../data/enemies.js';
import { hpMult, dmgMult, spawnPoolOverride } from './modifiers.js';

export const INFINITY_MAX_GENERATIONS = 2;
export const MAX_ENEMIES_HARD_CAP = 80;

// W2 timed-powerup drop table (enemy die roll). The three classic buffs stay
// dominant (dmg/speed/shield = 8/14 ≈ 57%); the six expansion types each get
// a modest 1/14 ≈ 7.1% share. Total timed drop chance stays 5% (enemy.js).
export const POWERUP_DROP_WEIGHTS = [
  ['dmg', 3], ['speed', 3], ['shield', 2],
  ['int', 1], ['x10', 1], ['root', 1], ['divField', 1], ['limit', 1], ['partial', 1]
];

// Rolls the timed-powerup type from the weighted table using exactly one
// seeded rng() call (gameplay RNG stays deterministic).
export function rollPowerupType() {
  const total = POWERUP_DROP_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [type, weight] of POWERUP_DROP_WEIGHTS) {
    r -= weight;
    if (r <= 0) return type;
  }
  return POWERUP_DROP_WEIGHTS[0][0];
}

export function getClass(typeId) {
  const def = ENEMY_TYPES.find(t => t.id === typeId);
  return def ? def.class : 'standard';
}

export function getHpMult() {
  // W4 ZERO PICKUPS theorem: enemies carry +10% HP while the theorem is live
  // (the trade for the suppressed pickup/powerup drops). An unset theorems
  // array means no theorem — the fold-in is byte-identical to the baseline.
  const zeroPickupMult = (state.theorems || []).includes('zeroPickups') ? 1.1 : 1;
  // Waves 1–29 keep the validated 1+0.12·wave² curve exactly (capped at 100).
  // Past wave 29 the old hard cap made endless waves FLATTEN in HP while the
  // player's value snowballs quadratically — endless got EASIER the deeper
  // you went (design audit 2026-08-11). The cap is unclamped into a gentle
  // 1.03^persisted-wave climb: wave 40 ≈ 138, wave 50 ≈ 186, wave 100 ≈ 815.
  const base = Math.min(1 + 0.12 * state.wave * state.wave, 100);
  const beyond = state.wave > 29 ? base * Math.pow(1.03, state.wave - 29) : base;
  return beyond * hpMult(state) * zeroPickupMult;
}

export function getDamageMult() {
  // Exponent 0.36 (was 0.4, balance study 2026-08-11): the study measured
  // raw pack contact at 130–290% of maxHp per hit by wave 8+ (clamp-bound),
  // with TTD under an 8-enemy pack at 0.1–0.8s. The exponent softens the
  // late-game hose: −5% at wave 1, −13% at wave 25 — early wave combat is
  // essentially unchanged, the murder curve on w10+ eases.
  return Math.pow(getHpMult(), 0.36) * dmgMult(state);
}

// W4 PRIME DIRECTIVE theorem: the pool collapses to 'prime' only — the same
// pool rule as the PRIME LOCKDOWN event. Shared helper: the event reads
// state.eventType, the theorem reads state.theorems; either forces the prime
// pool with zero rng consumed (both are pre-wave decisions, so the seeded
// stream stays byte-identical otherwise).
export function primePoolForced() {
  return state.eventType === 'primeLockdown'
    || (state.theorems || []).includes('primeDirective');
}

export function pickEnemyType(wave) {
  // PRIME LOCKDOWN event (w12+, rolled by wave.js): the pool collapses to
  // 'prime' only while the event is live. This beats both the elite roll and
  // modifier pool overrides (the event is rarer than either) and consumes no
  // rng — the normal/modifier path below stays byte-identical otherwise.
  // PRIME DIRECTIVE theorem (W4): same rule, enforced for the whole run.
  if (primePoolForced()) {
    return 'prime';
  }

  const types = ['normal'];
  if (wave >= 1) types.push('fast', 'tank', 'shooter', 'splitter', 'kMelee', 'kRanged');
  for (const [id, unlockWave] of Object.entries(ENEMY_UNLOCK_WAVE)) {
    if (wave >= unlockWave) types.push(id);
  }
  if (wave >= 5) types.push('elite');

  // Run-modifier pool override (Task E modifiers.js): a forced pool replaces
  // the candidate list entirely (exact pool, elite roll bypassed); banned
  // types are filtered from the list before the normal weighted selection.
  // Empty modifiers → spawnPoolOverride returns null → byte-identical path.
  const ov = spawnPoolOverride(state);
  if (ov) {
    if (ov.forced) {
      const forcedPool = ov.forced
        .map(id => ENEMY_TYPES.find(t => t.id === id))
        .filter(t => t && t.weight > 0);
      if (forcedPool.length > 0) {
        const total = forcedPool.reduce((s, t) => s + t.weight, 0);
        let r = rand(0, total);
        for (const t of forcedPool) {
          r -= t.weight;
          if (r <= 0) return t.id;
        }
        return forcedPool[0].id;
      }
    } else {
      for (const id of ov.banned) {
        const i = types.indexOf(id);
        if (i >= 0) types.splice(i, 1);
      }
    }
  }

  const tier = Math.floor(state.kills / 10);
  // W5 ELITE SURGE (Task B): wave ≥ 31 — the tier-based elite roll becomes
  // guaranteed (rng() < 1; always true) instead of a 50% coin flip. Pure
  // threshold math, deterministic per seed.
  if (tier > 0 && tier % 3 === 0 && state.wave >= 5 && !(ov && ov.banned && ov.banned.includes('elite')) && rng() < (state.wave >= 31 ? 1 : 0.5)) {
    return 'elite';
  }
  const pool = types
    .map(id => ENEMY_TYPES.find(t => t.id === id))
    .filter(t => t && t.weight > 0);
  // W5 CONTAGION / ZERO-SUM weight scaling (Task B): splitter/fraction ×3 at
  // wave ≥ 41 (the horde chains harder), negative/dasher ×2 at wave ≥ 51
  // (value-drain pressure up). Copied objects — ENEMY_TYPES is shared data;
  // scaling in place would leak into later runs. Pure arithmetic, no rng —
  // deterministic per seed, byte-identical below the bands.
  const bandPool = pool.map(t => {
    let w = t.weight;
    if (state.wave >= 41 && (t.id === 'splitter' || t.id === 'fraction')) w *= 3;
    if (state.wave >= 51 && (t.id === 'negative' || t.id === 'dasher')) w *= 2;
    if (state.eventType === 'goldenRatio' && t.id === 'phi') w *= 5;
    if (state.eventType === 'inverseSummer' && t.id === 'inverse') w *= 3;
    if (state.eventType === 'inverseSummer' && t.id === 'denominator') w *= 2;
    return w === t.weight ? t : { ...t, weight: w };
  });
  const total = bandPool.reduce((s, t) => s + t.weight, 0);
  let r = rand(0, total);
  for (const t of bandPool) {
    r -= t.weight;
    if (r <= 0) return t.id;
  }
  return 'normal';
}

// W6 A4 prime-factor helper (pure, deterministic, rng-free trial division).
// Returns the prime factorization of |n| as an ascending array:
//   factorize(12) → [2,2,3]; prime → [n]; 1 → [1]; 0 → [0].
// Negative inputs factor by absolute value (the sign is display-only).
// Expects an integer; the W6 consumer always passes enemy.value (≥ 0).
export function factorize(n) {
  if (n < 0) n = -n;
  if (n <= 1) return [n];
  const out = [];
  for (let d = 2; d * d <= n; d++) {
    while (n % d === 0) {
      out.push(d);
      n = Math.floor(n / d);
    }
  }
  if (n > 1) out.push(n);
  return out;
}
