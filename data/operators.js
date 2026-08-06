// data/operators.js — the six math-symbol weapon stances (OPERATORS).
//
// Noita-style data model: every stance is a pure data delta on the shared gun
// pipeline (katana-player.js fireChargedPistol dispatch) + the sword arc
// table. The ARRAY ORDER is the UI/stability contract — the HUD stance
// indicator (ui.js), the swap cycle (katana-player.js swapOperator) and the
// wave unlocks (wave.js) all rely on it staying stable across builds.
// getOperator(id) is the safe lookup (returns undefined for unknown ids).
//
// Fields: { id, symbol, name, desc, gunType, spellsPerCast, spreadDeg,
//           castDelayS, rechargeS, dmgMult, swordArcDeg, unlockWave,
//           weaponDesc }
//   gunType:  beam | missiles | pellets | blackhole | missile | homing
//   dmgMult:  fraction of the base pistol damage per projectile
//             (base = PISTOL_DMG + 0.3 * effectiveValue; tier ×1/×2/×4 on top)
//   rechargeS: per-shot cooldown (chaos-cooldown wrapped for the NaN char)
//   swordArcDeg: step-1/2 arc; step 3 = min(swordArcDeg + 120, 230)
//
// ── DPS CONTRACT (2026-08-06 review renormalization) ──
// Sustained single-target DPS of every damage stance must land within ±15% of
// the base pistol (14 dmg / 0.18s = 77.8 dps, ratio 1.0). The contract is
// measured as the sustained VOLLEY CEILING, normalized to one pistol shot
// (0.18s):
//     ratio = dmgMult * spellsPerCast / rechargeS * 0.18
// (divide adds its fragment factor: dmgMult * (1 + 3*0.4); root is EXCLUDED —
// it is AoE/CC utility, not a single-target damage stance).
//   add     : 1.0 × 1        / 0.18 × 0.18 = 1.00  (pistol identity)
//   multiply: 0.6 × 5        / 0.55 × 0.18 = 0.98  (homing volley)
//   subtract: 0.6 × 5        / 0.50 × 0.18 = 1.08  (spread misses ≈ 0.9)
//   divide  : 1.5 × (1+3·0.4)/ 0.60 × 0.18 = 0.99  (missile + fragments)
//   equals  : 2.5 × 1        / 0.50 × 0.18 = 0.90  (homing; parry = defense)
//   root    : EXCLUDED (AoE/CC utility well; tick 10 dmg / 0.5s per enemy)
export const OPERATORS = [
  { id: 'add',      symbol: '+', name: 'Adder',      desc: 'Precise beam, wide slash, knockback',             gunType: 'beam',      spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.18, dmgMult: 1.0,  swordArcDeg: 110, unlockWave: 1,  weaponDesc: 'Precise beam' },
  { id: 'multiply', symbol: '×', name: 'Multiplier', desc: 'Volley of homing missiles',                       gunType: 'missiles',   spellsPerCast: 5, spreadDeg: 8,   castDelayS: 0, rechargeS: 0.55, dmgMult: 0.6,  swordArcDeg: 60,  unlockWave: 3,  weaponDesc: '5 homing missiles' },
  { id: 'subtract', symbol: '−', name: 'Subtractor', desc: 'Lifedrain scatter shot',                          gunType: 'pellets',    spellsPerCast: 5, spreadDeg: 5.7, castDelayS: 0, rechargeS: 0.50, dmgMult: 0.6,  swordArcDeg: 40,  unlockWave: 6,  weaponDesc: 'Lifedrain scatter' },
  { id: 'root',     symbol: '√', name: 'Radix',      desc: 'Gravity well at the aim point',                   gunType: 'blackhole',  spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 6.0,  dmgMult: 1.0,  swordArcDeg: 50,  unlockWave: 9,  weaponDesc: 'Gravity well' },
  // ÷ Divider: dmgMult 1.5 × the base pistol (value-scaled) — a deliberate
  // deviation from the legacy flat-10 missile (superseded by the DPS
  // contract above: 1.5 × (1 + 3·0.4) / 0.6 × 0.18 = 0.99).
  { id: 'divide',   symbol: '÷', name: 'Divider',    desc: 'Explosive missile that splits',                   gunType: 'missile',    spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.60, dmgMult: 1.5,  swordArcDeg: 50,  unlockWave: 12, weaponDesc: 'Explosive split' },
  { id: 'equals',   symbol: '=', name: 'Equalizer',  desc: 'Parry window on sword, fast heavy homing bolt',   gunType: 'homing',     spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.50, dmgMult: 2.5,  swordArcDeg: 40,  unlockWave: 15, weaponDesc: 'Parry + homing bolt' },
];

export function getOperator(id) {
  return OPERATORS.find((op) => op.id === id);
}
