import { state } from '../js/state.js';

export const CHARACTERS = {
  '0':  { symbol: '0',  name: 'Zero',          desc: 'The void. Standard start, balanced growth.',                   absorbMult: 1,    startValue: 0,  unlock: 'always' },
  '1':  { symbol: '1',  name: 'One',           desc: 'Head start (value 10), but absorbs 50% slower.',                absorbMult: 0.5,  startValue: 10, unlock: 'wave5' },
  '-1': { symbol: '\u22121', name: 'Negative One',  desc: '2\u00d7 damage, but damage reduces value instead of HP.',            absorbMult: 1,    startValue: 0,  unlock: 'wave10', doubleDmg: true, valueHp: true },
  'h':  { symbol: '\u00bd',  name: 'Half',          desc: 'A clone mirrors your moves with delay. Both must survive.',      absorbMult: 1,    startValue: 0,  unlock: 'wave20', clone: true },
  'i':  { symbol: 'i',  name: 'Imaginary',     desc: 'Phases solid/intangible; dash grants extended pass-through.',   absorbMult: 1,    startValue: 0,  unlock: 'allFragments', phasing: true },
  'inf': { symbol: '\u221e', name: 'Infinity',       desc: 'Combo never fully decays; damage scales 1% per combo (cap 50).', absorbMult: 0.9,  startValue: 0,  unlock: 'wave25', eternalCombo: true, maxHp: 80 },
  'fact': { symbol: 'F!', name: 'Factorial',     desc: 'Kills stack 1!/2!/3!/4! (1\u00d7/2\u00d7/6\u00d7/24\u00d7 damage); stacks reset on hurt or 2s idle.', absorbMult: 1.1, startValue: 0,  unlock: 'wave20', factorial: true },
  // Wave 7 roster (Task A owns these entries; B/C mechanics gate on the flags below)
  'root': { symbol: '\u221a2', name: 'Radical',    desc: 'Hits on the SAME enemy ramp \u00d71.414 each (cap \u00d74); any other target or 0.8s idle resets. Base \u00d70.75.', absorbMult: 1,    startValue: 0,  unlock: 'wave10', rootRamp: true },
  'pi':   { symbol: '\u03c0', name: 'Pi',          desc: 'A rotating circumference arc (2 rev/s) deals 10+0.15eff per enemy swept; sword \u00d70.85 with 20% step-lock.', absorbMult: 0.6,  startValue: 0,  unlock: 'wave15', piWheel: true },
  'intg': { symbol: '\u2124', name: 'Integers',    desc: 'Every 3rd hit on an enemy bursts a 110px AoE (0.25\u00d7 maxHp, cap 60+0.4eff); base \u00d70.9.', absorbMult: 1,    startValue: 0,  unlock: 'wave15', intgMod3: true },
  'euler': { symbol: 'e', name: 'Euler',          desc: 'Value compounds ~1.718%/s (e/100); absorbs 40% slower.', absorbMult: 0.6, startValue: 0,  unlock: 'wave15', compound: true },
  'phi':  { symbol: '\u03c6', name: 'Phi',        desc: 'Heals 38.2% of damage dealt; 137.5\u00b0 golden-angle sword arcs. 70 max HP.', absorbMult: 1, startValue: 0, unlock: 'wave20', maxHp: 70, lifestealPct: 0.382, goldenArc: true },
  'nan':  { symbol: '0\u0338', name: 'NaN',       desc: 'Chaos: damage \u00d7rng(0.4\u20131.8), absorb \u00d7rng(0.5\u20131.5), cooldowns \u00d7rng(0.7\u20131.3).', absorbMult: 1,    startValue: 0,  unlock: 'wave20', chaos: true }
};

export function isCharacterUnlocked(id) {
  if (id === '0') return true;
  const ch = CHARACTERS[id];
  if (!ch) return false;
  if (ch.unlock === 'always') return true;
  if (ch.unlock === 'wave5') return state.bestWave >= 5;
  if (ch.unlock === 'wave10') return state.bestWave >= 10;
  if (ch.unlock === 'wave15') return state.bestWave >= 15;
  if (ch.unlock === 'wave20') return state.bestWave >= 20;
  if (ch.unlock === 'wave25') return state.bestWave >= 25;
  if (ch.unlock === 'allFragments') {
    let collected = [];
    try {
      collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
    } catch (e) { /* privacy mode / corrupt data: fall back to empty */ }
    return collected.length >= 20;
  }
  return false;
}
