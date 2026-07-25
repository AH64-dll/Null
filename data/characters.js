import { state } from '../js/state.js';

export const CHARACTERS = {
  '0':  { symbol: '0',  name: 'Zero',          desc: 'The void. Standard start, balanced growth.',                   absorbMult: 1,    startValue: 0,  unlock: 'always' },
  '1':  { symbol: '1',  name: 'One',           desc: 'Head start (value 10), but absorbs 50% slower.',                absorbMult: 0.5,  startValue: 10, unlock: 'wave5' },
  '-1': { symbol: '\u22121', name: 'Negative One',  desc: '2\u00d7 damage, but damage reduces value instead of HP.',            absorbMult: 1,    startValue: 0,  unlock: 'wave10', doubleDmg: true, valueHp: true },
  'h':  { symbol: '\u00bd',  name: 'Half',          desc: 'A clone mirrors your moves with delay. Both must survive.',      absorbMult: 1,    startValue: 0,  unlock: 'wave20', clone: true },
  'i':  { symbol: 'i',  name: 'Imaginary',     desc: 'Phases solid/intangible; dash grants extended pass-through.',   absorbMult: 1,    startValue: 0,  unlock: 'allFragments', phasing: true }
};

export function isCharacterUnlocked(id) {
  if (id === '0') return true;
  const ch = CHARACTERS[id];
  if (!ch) return false;
  if (ch.unlock === 'always') return true;
  if (ch.unlock === 'wave5') return state.bestWave >= 5;
  if (ch.unlock === 'wave10') return state.bestWave >= 10;
  if (ch.unlock === 'wave20') return state.bestWave >= 20;
  if (ch.unlock === 'allFragments') {
    const collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
    return collected.length >= 20;
  }
  return false;
}
