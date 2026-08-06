// data/shop.js — THE EXCHANGE: persistent meta unlocks bought with digits.
//
// Style mirrors data/characters.js: plain data + pure helpers, no runtime
// state. `effect` is a short human-readable description of the persistence
// flag each item sets; purchase logic (ui.js Task C + main.js Task E) keys
// off `item.id` and `item.price`, and writes the guarded nz_* flag.

export const SHOP_ITEMS = [
  {
    id: 'borrowedZero',
    name: 'Borrowed Zero',
    desc: "Start runs with +10 value on character 0.",
    price: 150,
    effect: "one-time: +10 start value on character '0' (nz_borrowedZero flag)"
  },
  {
    id: 'pocketTheorem',
    name: 'Pocket Theorem',
    desc: 'Unlock a 4th theorem slot for pre-run mutators.',
    price: 100,
    effect: "unlock a 4th theorem slot (nz_pocketTheorem flag)"
  },
  {
    id: 'epitaph',
    name: 'Epitaph',
    desc: 'Set a custom game-over line shown under the epilogue.',
    price: 25,
    effect: 'custom game-over line (nz_epitaph string)'
  }
];

// computeDigits(state, won) — run currency earned at the epilogue.
//
//   digits = floor(sqrt(max(0, value))) + wave*2 + bossesDefeated*5  (+25 if won)
//
// - value source is robust: `state.player?.value` when a player exists,
//   falling back to `state.value`, then 0 (player may be null in some call
//   paths). Negative values are clamped to 0 before the sqrt.
// - `won` (boolean, default false): pass true when the run was a win at
//   wave >= 25 (main.js showEpilogue passes `state.wave >= 25`; endless
//   wins past 25 also count). Adds a flat +25 bonus.
// - Result is clamped to a minimum of 0.
// - PURE: reads state, returns a number, no side effects, no RNG.
export function computeDigits(state, won = false) {
  const value = state?.player?.value ?? state?.value ?? 0;
  const base = Math.floor(Math.sqrt(Math.max(0, value)));
  const wavePart = (state?.wave ?? 0) * 2;
  const bossPart = (state?.bossesDefeated ?? 0) * 5;
  const winBonus = won ? 25 : 0;
  return Math.max(0, base + wavePart + bossPart + winBonus);
}
