export const NUMBER_FONTS = [
  '"Times New Roman", serif',
  '"Georgia", serif',
  '"Palatino", serif',
  '"Cambria", serif',
  '"Lucida Bright", serif'
];

export const MATH_SYMBOLS = ['∑', '∫', 'π', '√', '∞', 'Δ', 'θ', 'λ', 'φ', '∂', '∏', 'Σ', 'Ω', 'α', 'β', 'γ'];

export const ENEMY_TYPES = [
  { id: 'normal',   class: 'standard', weight: 0.25, hpMult: 2,   hpFlat: 5,   speedMin: 0.5, speedScale: 0.02, speedCap: 1.5, sizeBase: 25, sizeScale: 0.5,  sizeCap: 30,  dmgMult: 0.3 },
  { id: 'fast',     class: 'fodder',   weight: 0.15, hpMult: 1,   hpFlat: 2,   speedMin: 1.5, speedScale: 0.03, speedCap: 2.0, sizeBase: 20, sizeScale: 0.3,  sizeCap: 20,  dmgMult: 0.25 },
  { id: 'tank',     class: 'standard', weight: 0.15, hpMult: 4,   hpFlat: 10,  speedMin: 0.3, speedScale: 0.01, speedCap: 0.8, sizeBase: 32, sizeScale: 0.6,  sizeCap: 40,  dmgMult: 0.35 },
  { id: 'shooter',  class: 'standard', weight: 0.15, hpMult: 1.5, hpFlat: 3,   speedMin: 0.4, speedScale: 0.015, speedCap: 0.8, sizeBase: 22, sizeScale: 0.4,  sizeCap: 25,  dmgMult: 0.3, shootInterval: 2.0, preferredDistMin: 200, preferredDistRange: 100 },
  { id: 'splitter', class: 'standard', weight: 0.10, hpMult: 1.5, hpFlat: 2,   speedMin: 0.6, speedScale: 0.02, speedCap: 1.0, sizeBase: 28, sizeScale: 0.4,  sizeCap: 25,  dmgMult: 0.3 },
  { id: 'shield',   class: 'standard', weight: 0.10, hpMult: 3,   hpFlat: 8,   speedMin: 0.4, speedScale: 0.015, speedCap: 1.0, sizeBase: 28, sizeScale: 0.5,  sizeCap: 32,  dmgMult: 0.3, shieldHp: 40 },
  { id: 'dasher',   class: 'standard', weight: 0.10, hpMult: 2,   hpFlat: 4,   speedMin: 0.8, speedScale: 0.025, speedCap: 1.4, sizeBase: 20, sizeScale: 0.4,  sizeCap: 24,  dmgMult: 0.35, dashCooldown: 3.5, dashRange: 120, dashWindup: 0.6 },
  { id: 'bomber',   class: 'standard', weight: 0.08, hpMult: 3,   hpFlat: 8,   speedMin: 0.3, speedScale: 0.01, speedCap: 0.6, sizeBase: 26, sizeScale: 0.5,  sizeCap: 30,  dmgMult: 0.35, bombInterval: 5.0, bombFuse: 2.0, bombRadius: 60 },
  { id: 'voidcaller',class: 'elite',   weight: 0.05, hpMult: 4,   hpFlat: 12,  speedMin: 0.5, speedScale: 0.015, speedCap: 0.9, sizeBase: 28, sizeScale: 0.5,  sizeCap: 32,  dmgMult: 0.4, voidInterval: 7.0, voidRadius: 50, voidDuration: 3.0 },
  { id: 'explosive',class: 'standard', weight: 0.05, hpMult: 1.2, hpFlat: 3,   speedMin: 0.8, speedScale: 0.025, speedCap: 1.8, sizeBase: 24, sizeScale: 0.4,  sizeCap: 26,  dmgMult: 0.4, explodeTimer: 2.5 },
  { id: 'elite',    class: 'elite',    weight: 0.05, hpMult: 6,   hpFlat: 25,  speedMin: 0.7, speedScale: 0.02, speedCap: 1.2, sizeBase: 36, sizeScale: 0.7,  sizeCap: 45,  dmgMult: 0.5, isElite: true },
  { id: 'kMelee',   class: 'fodder',   weight: 0.14, hpMult: 1.2, hpFlat: 4,   speedMin: 1.6, speedScale: 0.03, speedCap: 2.2, sizeBase: 20, sizeScale: 0.3,  sizeCap: 22,  dmgMult: 0.3 },
  { id: 'kRanged',  class: 'standard', weight: 0.12, hpMult: 1.8, hpFlat: 3,   speedMin: 0.6, speedScale: 0.018, speedCap: 1.0, sizeBase: 22, sizeScale: 0.4,  sizeCap: 25,  dmgMult: 0.3, shootInterval: 1.8, preferredDistMin: 180, preferredDistRange: 120 }
];

export const ANOMALY_MODIFIERS = ['recursive', 'irrational', 'complex', 'primeTouched'];

export const ENEMY_UNLOCK_WAVE = {
  fraction: 5, negative: 8, imaginary: 10, prime: 12, exponent: 15, infinity: 20,
  dasher: 6, bomber: 9, voidcaller: 14
};
