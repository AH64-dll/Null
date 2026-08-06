// data/theorems.js — the ten pre-run mutators (THEOREMS).
//
// Each theorem is a cursed run rule with a +15% score multiplier (they stack
// multiplicatively; three toggled ≈ ×1.52). The ARRAY ORDER is the pick
// order — the UI (Task C) and the daily/weekly derivations (Task E) rely on
// it staying stable across builds.
//
// Runtime contract: the effects live enemy-side and read state.theorems
// (array of active ids, set by Task E) — an empty array means identity:
//   primeDirective → pickEnemyType forces the 'prime' pool (enemy-utils.js)
//   gravityWells   → gravity-well spawns 1.5-2.5s instead of 5-7s (hazards.js)
//   valueEqualsHp  → damage reduces value instead of HP (main.js initGame)
//   binaryWorld    → spawned enemy values snap to powers of 2 (wave.js)
//   fibonacciHorde → wave enemy counts follow the Fibonacci sequence (main.js)
//   noRest         → restDuration 0; waves chain instantly (wave.js)
//   underflow      → kills always drop a value pickup (enemy.js)
//   recursion      → every enemy carries the 'recursive' anomaly (enemy.js)
//   zeroPickups    → pickup/powerup drops suppressed; enemies +10% hp
//                    (enemy.js + enemy-utils.js getHpMult)
//   division       → splitter/fraction splitCount +1 (enemy.js)
export const THEOREMS = [
  { id: 'primeDirective', name: 'Prime Directive',   desc: 'All enemies are prime. Combo discipline is law.',        scoreMult: 0.15 },
  { id: 'gravityWells',   name: 'Gravity Wells Everywhere', desc: 'The floor opens beneath you far more often.',    scoreMult: 0.15 },
  { id: 'valueEqualsHp',  name: 'Value Equals HP',   desc: 'Damage strikes your value, not your body.',              scoreMult: 0.15 },
  { id: 'binaryWorld',    name: 'Binary World',      desc: 'All enemy values snap to powers of two.',                scoreMult: 0.15 },
  { id: 'fibonacciHorde', name: 'Fibonacci Horde',   desc: 'Waves swell in Fibonacci numbers, 1 1 2 3 5 8...',       scoreMult: 0.15 },
  { id: 'noRest',         name: 'No Rest',           desc: 'The ledger grants no breath between waves.',             scoreMult: 0.15 },
  { id: 'underflow',      name: 'Underflow',         desc: 'Kills always drop their value instead of pickups.',      scoreMult: 0.15 },
  { id: 'recursion',      name: 'Recursion',         desc: 'Every kill re-enters itself.',                           scoreMult: 0.15 },
  { id: 'zeroPickups',    name: 'Zero Pickups',      desc: 'No pickups or powerups drop. Enemies are +10% harder.',  scoreMult: 0.15 },
  { id: 'division',       name: 'Division',          desc: 'Splitters divide one extra generation.',                 scoreMult: 0.15 }
];

// Convenience lookup by id (UI, tests, Task E derivations).
export function getTheorem(id) {
  return THEOREMS.find((t) => t.id === id) || null;
}

// Stacked score multiplier: product of (1 + scoreMult) per active theorem id.
// Pure — reads only its arguments, so the epilogue can compute the run's
// final multiplier without touching state (Task E calls this at the
// high-score write; the HUD shows the active set via Task C).
export function theoremMult(ids) {
  let m = 1;
  for (const id of ids || []) {
    const t = THEOREMS.find((x) => x.id === id);
    if (t) m *= 1 + t.scoreMult;
  }
  return m;
}
