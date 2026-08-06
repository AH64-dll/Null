// modifiers.js — run-modifier stack helpers (Task E, Wave 0 foundation).
//
// PURPOSE
//   Read-only helpers over state.modifiers: an array of modifier objects,
//   declared in state.js (Task D) and reset to [] by main.js initGame (Task
//   E). Modifier shape:
//     { id: 'iron', hpMult: 1.5, dmgMult: 2, forcedTypes: ['tank'], bannedTypes: ['shooter'] }
//   All fields optional. Every helper is a pure function of state: no RNG,
//   no Date.now(), no mutation, order-stable (first-modifier-wins for forced
//   pools, first-seen-wins for bans). With an empty (or absent) modifier
//   list every helper returns its identity value, so seeded playthroughs are
//   byte-identical to a run with no modifiers.
//
// CONTRACT with Task B (enemy-utils.js getHpMult/getDamageMult/pickEnemyType)
//   hpMult(state) / dmgMult(state)
//     Product of every modifier's hpMult/dmgMult (only Number values count);
//     1 when the list is empty. Fold as:
//       getHpMult()    → Math.min(base * hpMult(state), cap)
//       getDamageMult()→ base * dmgMult(state)
//   spawnPoolOverride(state) returns one of:
//     null                 → identity: use the normal type pool.
//     { forced: string[] } → use EXACTLY these enemy type ids. The first
//                            modifier with a non-empty forcedTypes wins;
//                            banned lists are ignored while a forced pool
//                            exists (forced takes priority).
//     { banned: string[] } → normal pool minus these type ids. All
//                            modifiers' bannedTypes are merged, deduped, in
//                            first-seen order.
//   Suggested fold in pickEnemyType (after building the candidate `types`):
//     const ov = spawnPoolOverride(state);
//     if (ov) {
//       if (ov.forced) pool = ov.forced.map(id => ENEMY_TYPES.find(t => t.id === id)).filter(t => t && t.weight > 0);
//       else types = types.filter(id => !ov.banned.includes(id));
//     }
//   Returned arrays are fresh copies — mutating them cannot corrupt the
//   modifier list.
import { state } from './state.js';

export function hpMult(s = state) {
  let m = 1;
  for (const mod of s.modifiers || []) {
    if (typeof mod.hpMult === 'number' && Number.isFinite(mod.hpMult)) m *= mod.hpMult;
  }
  return m;
}

export function dmgMult(s = state) {
  let m = 1;
  for (const mod of s.modifiers || []) {
    if (typeof mod.dmgMult === 'number' && Number.isFinite(mod.dmgMult)) m *= mod.dmgMult;
  }
  return m;
}

export function spawnPoolOverride(s = state) {
  const mods = s.modifiers || [];
  for (const mod of mods) {
    if (Array.isArray(mod.forcedTypes) && mod.forcedTypes.length > 0) {
      return { forced: [...mod.forcedTypes] };
    }
  }
  const banned = [];
  for (const mod of mods) {
    if (!Array.isArray(mod.bannedTypes)) continue;
    for (const id of mod.bannedTypes) {
      if (!banned.includes(id)) banned.push(id);
    }
  }
  return banned.length > 0 ? { banned } : null;
}
