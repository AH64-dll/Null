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
export const OPERATORS = [
  { id: 'add',      symbol: '+', name: 'Adder',      desc: 'Precise beam, wide slash, knockback',             gunType: 'beam',      spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.18, dmgMult: 1.0,  swordArcDeg: 110, unlockWave: 1,  weaponDesc: 'Precise beam' },
  { id: 'multiply', symbol: '×', name: 'Multiplier', desc: 'Volley of homing missiles',                       gunType: 'missiles',   spellsPerCast: 5, spreadDeg: 8,   castDelayS: 0, rechargeS: 0.55, dmgMult: 0.25, swordArcDeg: 60,  unlockWave: 3,  weaponDesc: '5 homing missiles' },
  { id: 'subtract', symbol: '−', name: 'Subtractor', desc: 'Lifedrain scatter shot',                          gunType: 'pellets',    spellsPerCast: 5, spreadDeg: 5.7, castDelayS: 0, rechargeS: 0.50, dmgMult: 0.35, swordArcDeg: 40,  unlockWave: 6,  weaponDesc: 'Lifedrain scatter' },
  { id: 'root',     symbol: '√', name: 'Radix',      desc: 'Gravity well at the aim point',                   gunType: 'blackhole',  spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 6.0,  dmgMult: 1.0,  swordArcDeg: 50,  unlockWave: 9,  weaponDesc: 'Gravity well' },
  { id: 'divide',   symbol: '÷', name: 'Divider',    desc: 'Explosive missile that splits',                   gunType: 'missile',    spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.60, dmgMult: 1.0,  swordArcDeg: 50,  unlockWave: 12, weaponDesc: 'Explosive split' },
  { id: 'equals',   symbol: '=', name: 'Equalizer',  desc: 'Parry window on sword, homing bolt',              gunType: 'homing',     spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.90, dmgMult: 1.0,  swordArcDeg: 40,  unlockWave: 15, weaponDesc: 'Parry + homing bolt' },
];

export function getOperator(id) {
  return OPERATORS.find((op) => op.id === id);
}
