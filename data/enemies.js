export const NUMBER_FONTS = [
  '"Times New Roman", serif',
  '"Georgia", serif',
  '"Palatino", serif',
  '"Cambria", serif',
  '"Lucida Bright", serif'
];

export const MATH_SYMBOLS = ['∑', '∫', 'π', '√', '∞', 'Δ', 'θ', 'λ', 'φ', '∂', '∏', 'Σ', 'Ω', 'α', 'β', 'γ'];

// Per-type stat formulas used by the Enemy constructor:
//   hp   = value * hpMult + hpFlat
//   speed = speedMin + min(value * speedScale, speedCap)
//   size = sizeBase + min(value * sizeScale, sizeCap)
// Type-specific extras (shootInterval, dashTimerMin, …) are read by the
// constructor directly from each entry.
export const ENEMY_TYPES = [
  { id: 'normal',     class: 'standard', weight: 0.25, hpMult: 2,   hpFlat: 5,  speedMin: 0.65, speedScale: 0.026,  speedCap: 1.95, sizeBase: 25, sizeScale: 0.5,  sizeCap: 30, dmgMult: 0.3 },
  { id: 'fast',       class: 'fodder',   weight: 0.15, hpMult: 1,   hpFlat: 2,  speedMin: 1.95, speedScale: 0.039,  speedCap: 2.6,  sizeBase: 20, sizeScale: 0.3,  sizeCap: 20, dmgMult: 0.25 },
  { id: 'tank',       class: 'standard', weight: 0.15, hpMult: 4,   hpFlat: 10, speedMin: 0.39, speedScale: 0.013,  speedCap: 1.04, sizeBase: 32, sizeScale: 0.6,  sizeCap: 40, dmgMult: 0.35 },
  { id: 'shooter',    class: 'standard', weight: 0.10, hpMult: 1.5, hpFlat: 3,  speedMin: 0.52, speedScale: 0.0195, speedCap: 1.04, sizeBase: 22, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, shootInterval: 1.0, shootIntervalRand: 1.0, preferredDistMin: 200, preferredDistRange: 100 },
  { id: 'splitter',   class: 'standard', weight: 0.08, hpMult: 1.5, hpFlat: 2,  speedMin: 0.78, speedScale: 0.026,  speedCap: 1.3,  sizeBase: 28, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, splitThreshold: 0.5, splitCount: 3 },
  { id: 'fraction',   class: 'standard', weight: 0.03, hpMult: 2,   hpFlat: 3,  speedMin: 0.65, speedScale: 0.0195, speedCap: 1.3,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, splitThreshold: 0.5, splitCount: 3 },
  { id: 'negative',   class: 'standard', weight: 0.05, hpMult: 2,   hpFlat: 5,  speedMin: 0,    speedScale: 0,       speedCap: 0,    sizeBase: 28, sizeScale: 0.5,  sizeCap: 30, dmgMult: 0.3, drainRadius: 80, drainRateMin: 0.5, drainRateScale: 0.02, drainRateCap: 2 },
  { id: 'imaginary',  class: 'standard', weight: 0.05, hpMult: 1.5, hpFlat: 3,  speedMin: 1.3,  speedScale: 0.026,  speedCap: 1.95, sizeBase: 22, sizeScale: 0.3,  sizeCap: 20, dmgMult: 0.3, phaseInterval: 0.9 },
  { id: 'prime',      class: 'standard', weight: 0.05, hpMult: 3,   hpFlat: 8,  speedMin: 0.52, speedScale: 0.0195, speedCap: 1.04, sizeBase: 30, sizeScale: 0.5,  sizeCap: 30, dmgMult: 0.35, comboRequired: 3 },
  { id: 'exponent',   class: 'standard', weight: 0.03, hpMult: 1.5, hpFlat: 3,  speedMin: 0.39, speedScale: 0.013,  speedCap: 0.78, sizeBase: 22, sizeScale: 0.3,  sizeCap: 20, dmgMult: 0.3, growthInterval: 4.0, growthFactor: 1.25 },
  { id: 'infinity',   class: 'standard', weight: 0.01, hpMult: 4,   hpFlat: 10, speedMin: 0.39, speedScale: 0.013,  speedCap: 0.78, sizeBase: 35, sizeScale: 0.5,  sizeCap: 35, dmgMult: 0.35 },
  { id: 'shield',     class: 'standard', weight: 0.10, hpMult: 3,   hpFlat: 8,  speedMin: 0.52, speedScale: 0.0195, speedCap: 1.3,  sizeBase: 28, sizeScale: 0.5,  sizeCap: 32, dmgMult: 0.3, shieldHpMin: 40, shieldHpScale: 2 },
  { id: 'dasher',     class: 'standard', weight: 0.10, hpMult: 2,   hpFlat: 4,  speedMin: 0.8,  speedScale: 0.025,  speedCap: 1.4,  sizeBase: 20, sizeScale: 0.4,  sizeCap: 24, dmgMult: 0.35, dashTimerMin: 3, dashTimerRand: 2, dashRange: 120 },
  { id: 'bomber',     class: 'standard', weight: 0.08, hpMult: 3,   hpFlat: 8,  speedMin: 0.3,  speedScale: 0.01,   speedCap: 0.6,  sizeBase: 26, sizeScale: 0.5,  sizeCap: 30, dmgMult: 0.35, bombTimerMin: 4, bombTimerRand: 2 },
  { id: 'voidcaller', class: 'elite',    weight: 0.05, hpMult: 4,   hpFlat: 12, speedMin: 0.5,  speedScale: 0.015,  speedCap: 0.9,  sizeBase: 28, sizeScale: 0.5,  sizeCap: 32, dmgMult: 0.4, voidTimerMin: 6, voidTimerRand: 2 },
  { id: 'explosive',  class: 'standard', weight: 0.05, hpMult: 1.2, hpFlat: 3,  speedMin: 1.04, speedScale: 0.0325, speedCap: 2.34, sizeBase: 24, sizeScale: 0.4,  sizeCap: 26, dmgMult: 0.4, fuseTimer: 2.5 },
  { id: 'elite',      class: 'elite',    weight: 0.05, hpMult: 8,   hpFlat: 25, speedMin: 0.91, speedScale: 0.026,  speedCap: 1.56, sizeBase: 36, sizeScale: 0.7,  sizeCap: 45, dmgMult: 0.5 },
  { id: 'kMelee',     class: 'fodder',   weight: 0.14, hpMult: 1.2, hpFlat: 4,  speedMin: 1.6,  speedScale: 0.03,   speedCap: 2.2,  sizeBase: 20, sizeScale: 0.3,  sizeCap: 22, dmgMult: 0.3, meleeCooldown: 0.8 },
  { id: 'kRanged',    class: 'standard', weight: 0.12, hpMult: 1.8, hpFlat: 3,  speedMin: 0.6,  speedScale: 0.018,  speedCap: 1.0,  sizeBase: 22, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, shootInterval: 1.0, shootIntervalRand: 1.0, preferredDistMin: 220, preferredDistRange: 120 },
  // ---- W3 expansion (Task A): 8 new types ----
  // n! Factorial — value ×= tick every 2.5s (1→2→3→…), HP refills, grows.
  { id: 'factorial',  class: 'standard', weight: 0.3, hpMult: 1.4, hpFlat: 5,  speedMin: 0.35, speedScale: 0.01,   speedCap: 0.7,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3, growthInterval: 2.5 },
  // Amicable pair 220/284 — mirrored orbit, half-mirrored damage, grief.
  { id: 'amicable',   class: 'standard', weight: 0.28, hpMult: 2.5, hpFlat: 6,  speedMin: 0.6,  speedScale: 0.02,   speedCap: 1.2,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3 },
  // √ Radix — per-hit damage shaped to max(1, floor(√dmg)); weak contact.
  { id: 'radix',      class: 'standard', weight: 0.26, hpMult: 1.6, hpFlat: 5,  speedMin: 0.5,  speedScale: 0.015,  speedCap: 1.0,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 26, dmgMult: 0.3 },
  // lim Converger — homing shots that converge; any damage resets.
  { id: 'lim',        class: 'standard', weight: 0.22, hpMult: 1.8, hpFlat: 5,  speedMin: 0.7,  speedScale: 0.02,   speedCap: 1.3,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3, limInterval: 2.2 },
  // φ Phi — regens while unhit; any hit pauses regen 3s.
  { id: 'phi',        class: 'standard', weight: 0.18, hpMult: 3,   hpFlat: 8,  speedMin: 0.4,  speedScale: 0.012,  speedCap: 0.8,  sizeBase: 26, sizeScale: 0.45, sizeCap: 30, dmgMult: 0.3 },
  // π Ring-Emitter — expanding shockwave rings, up to 3 alive.
  { id: 'pi',         class: 'standard', weight: 0.18, hpMult: 1.2, hpFlat: 4,  speedMin: 0.4,  speedScale: 0.012,  speedCap: 0.8,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3, ringInterval: 3.0, ringTelegraph: 0.4, ringLife: 2.3, ringStartR: 40, ringMaxR: 500, ringMaxAlive: 3 },
  // ∅ Canceller — death pulse cuts 30% HP from nearby enemies into payout.
  { id: 'canceller',  class: 'standard', weight: 0.24, hpMult: 1.5, hpFlat: 3,  speedMin: 0.5,  speedScale: 0.015,  speedCap: 1.0,  sizeBase: 26, sizeScale: 0.4,  sizeCap: 30, dmgMult: 0.3, pulseRadius: 130, pulseCut: 0.3 },
  // Σ Summation — every 5s absorbs the nearest non-Σ enemy; interruptible.
  { id: 'summation',  class: 'standard', weight: 0.22, hpMult: 2,   hpFlat: 4,  speedMin: 0.45, speedScale: 0.013,  speedCap: 0.9,  sizeBase: 26, sizeScale: 0.45, sizeCap: 32, dmgMult: 0.3, absorbInterval: 5.0, absorbWindup: 1.0, absorbRange: 300 },
  // ---- W8 tier-2 expansion (Task A): 10 new types ----
  // f⁻¹ Inverse — a perfect-dodge COUNTER landing on it fires a 1.5× shockwave
  // back at the player (takeDamage source 'counter'); the counter still kills.
  { id: 'inverse',    class: 'standard', weight: 0.28, hpMult: 2,   hpFlat: 5,  speedMin: 0.55, speedScale: 0.018,  speedCap: 1.1,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3 },
  // p/q Denominator — the player standing still 1.5s → +200% speed, +50% dmg,
  // and one fodder spawn; moving clears the buff.
  { id: 'denominator',class: 'standard', weight: 0.26, hpMult: 2,   hpFlat: 5,  speedMin: 0.5,  speedScale: 0.016,  speedCap: 1.0,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3 },
  // e Mirror — every 6s (state.gameTime boundary) its value copies the
  // player's effective value; HP/damage re-scale from value.
  { id: 'mirror',     class: 'standard', weight: 0.16, hpMult: 2,   hpFlat: 6,  speedMin: 0.5,  speedScale: 0.016,  speedCap: 1.0,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3 },
  // |x| Modulus — 30% melee reflect within 90px (Task B branch).
  { id: 'modulus',    class: 'standard', weight: 0.16, hpMult: 2,   hpFlat: 5,  speedMin: 0.5,  speedScale: 0.016,  speedCap: 1.0,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3, reflectChance: 0.3, reflectRadius: 90 },
  // 3×3 Matrix — one entity, 9 shared-HP hitboxes; 3+ cells in 0.8s → ×3 (Task B).
  { id: 'matrix',     class: 'standard', weight: 0.14, hpMult: 2.5, hpFlat: 8,  speedMin: 0.4,  speedScale: 0.013,  speedCap: 0.8,  sizeBase: 36, sizeScale: 0.5,  sizeCap: 45, dmgMult: 0.3, matrixCells: 9, determinantWindow: 0.8 },
  // 0 Zero — HP 1, inert; killing it curses your next 3 attacks −50% (Task B).
  { id: 'zero',       class: 'fodder',   weight: 0.12, hpMult: 0.1, hpFlat: 1,  speedMin: 0,    speedScale: 0,       speedCap: 0,    sizeBase: 18, sizeScale: 0.2,  sizeCap: 18, dmgMult: 0.1, curseCount: 3, curseMult: 0.5 },
  // ε Epsilon — contact pierces phaseIntangible (first deliberate phasing
  // exception, Task C branch).
  { id: 'epsilon',    class: 'standard', weight: 0.18, hpMult: 1.2, hpFlat: 3,  speedMin: 0.78, speedScale: 0.026,  speedCap: 1.56, sizeBase: 20, sizeScale: 0.3,  sizeCap: 22, dmgMult: 0.3, piercePhase: true },
  // î Vector — orbits the player at 140px, fires tangential shots (Task C).
  { id: 'vector',     class: 'standard', weight: 0.18, hpMult: 1.6, hpFlat: 4,  speedMin: 0.5,  speedScale: 0.016,  speedCap: 1.0,  sizeBase: 22, sizeScale: 0.35, sizeCap: 24, dmgMult: 0.3, orbitRadius: 140, shootInterval: 1.6, shootIntervalRand: 0.8 },
  // f(x) Plotter — sine-path movement + mobile hazard trail (Task C).
  { id: 'plotter',    class: 'standard', weight: 0.14, hpMult: 1.8, hpFlat: 5,  speedMin: 0.45, speedScale: 0.015,  speedCap: 0.9,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 26, dmgMult: 0.3, plotAmplitude: 90, plotFrequency: 1.4, plotTrailLife: 2.5 },
  // Tangent — homes on Half's clone (escort pressure); falls back to the
  // player when no clone is alive (Task C).
  { id: 'tangent',    class: 'standard', weight: 0.12, hpMult: 1.6, hpFlat: 4,  speedMin: 0.78, speedScale: 0.026,  speedCap: 1.56, sizeBase: 22, sizeScale: 0.35, sizeCap: 24, dmgMult: 0.3 }
];

export const ANOMALY_MODIFIERS = ['recursive', 'irrational', 'complex', 'primeTouched'];

// Wave at which each enemy type first becomes spawnable (read by pickEnemyType).
export const ENEMY_UNLOCK_WAVE = {
  shield: 3, explosive: 3,
  fraction: 5, dasher: 5, negative: 8, bomber: 6, imaginary: 10,
  prime: 12, voidcaller: 8, exponent: 15, infinity: 20,
  // W3 expansion (Task A)
  factorial: 13, amicable: 14, radix: 14, lim: 15, phi: 15,
  pi: 16, canceller: 16, summation: 17,
  // W8 tier-2 expansion (Task A) — spread across the 10-50 band
  inverse: 12, denominator: 14, mirror: 16, modulus: 18, matrix: 20,
  zero: 22, epsilon: 26, vector: 30, plotter: 36, tangent: 42
};
