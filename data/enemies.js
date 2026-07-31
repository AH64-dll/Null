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
  { id: 'elite',      class: 'elite',    weight: 0.05, hpMult: 6,   hpFlat: 25, speedMin: 0.91, speedScale: 0.026,  speedCap: 1.56, sizeBase: 36, sizeScale: 0.7,  sizeCap: 45, dmgMult: 0.5 },
  { id: 'kMelee',     class: 'fodder',   weight: 0.14, hpMult: 1.2, hpFlat: 4,  speedMin: 1.6,  speedScale: 0.03,   speedCap: 2.2,  sizeBase: 20, sizeScale: 0.3,  sizeCap: 22, dmgMult: 0.3, meleeCooldown: 0.8 },
  { id: 'kRanged',    class: 'standard', weight: 0.12, hpMult: 1.8, hpFlat: 3,  speedMin: 0.6,  speedScale: 0.018,  speedCap: 1.0,  sizeBase: 22, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, shootInterval: 1.0, shootIntervalRand: 1.0, preferredDistMin: 220, preferredDistRange: 120 }
];

export const ANOMALY_MODIFIERS = ['recursive', 'irrational', 'complex', 'primeTouched'];

// Wave at which each enemy type first becomes spawnable (read by pickEnemyType).
export const ENEMY_UNLOCK_WAVE = {
  shield: 3, explosive: 3,
  fraction: 5, dasher: 5, negative: 8, bomber: 6, imaginary: 10,
  prime: 12, voidcaller: 8, exponent: 15, infinity: 20
};
