// ACHIEVEMENTS — single source of truth for the unlockable trophy set.
// MED-2 (FlowAudit 2026-08-11): ui.js renderAchievements hand-rolled a
// 17-item copy that omitted ledgerComplete while main.js's runtime set had
// 18 — the ACHIEVEMENTS screen could never show 18/18. Both files now import
// THIS list. The `check` closures are runtime-only (read state / storage),
// so the module is safe to concatenate anywhere after state.js + enemies.js
// in build.js ORDER.
import { state } from '../js/state.js';
import { ENEMY_TYPES } from './enemies.js';

export const ACHIEVEMENTS = [
  { id: 'firstKill',   name: 'First Blood',     desc: 'Kill your first enemy',                     check: () => state.kills >= 1 },
  { id: 'value10',     name: 'Value',           desc: 'Reach absorbed value 10',                   check: () => state.player && state.player.value >= 10 },
  { id: 'value50',     name: 'Milestone',       desc: 'Reach absorbed value 50',                   check: () => state.player && state.player.value >= 50 },
  { id: 'value200',    name: 'Crowned',         desc: 'Reach absorbed value 200',                  check: () => state.player && state.player.value >= 200 },
  { id: 'wave5',       name: 'Survivor',        desc: 'Reach wave 5',                              check: () => state.wave >= 5 },
  { id: 'wave10',      name: 'Veteran',         desc: 'Reach wave 10',                             check: () => state.wave >= 10 },
  { id: 'wave15',      name: 'Overflow',        desc: 'Reach wave 15',                             check: () => state.wave >= 15 },
  { id: 'wave20',      name: 'Unstoppable',     desc: 'Reach wave 20',                             check: () => state.wave >= 20 },
  { id: 'wave25',      name: 'The Void',        desc: 'Reach wave 25',                             check: () => state.wave >= 25 },
  { id: 'bossKill',    name: 'Warden Slayer',   desc: 'Defeat a boss',                             check: () => state.bossesDefeated > 0 },
  { id: 'combo25',     name: 'Combo King',      desc: 'Reach a 25 combo streak',                   check: () => state.comboMilestones.has(25) },
  { id: 'combo50',     name: 'Masterstroke',    desc: 'Reach a 50 combo streak',                   check: () => state.comboMilestones.has(50) },
  { id: 'frag10',      name: 'Collector',       desc: 'Collect 10 Ledger Fragments',               check: () => { try { return JSON.parse(localStorage.getItem('nz_fragments') || '[]').length >= 10; } catch(e) { return false; } } },
  { id: 'fragAll',     name: 'Archivist',       desc: 'Collect all 20 Ledger Fragments',           check: () => { try { return JSON.parse(localStorage.getItem('nz_fragments') || '[]').length >= 20; } catch(e) { return false; } } },
  { id: 'charHalf',    name: 'Double Trouble',  desc: 'Reach wave 10 as ½ (Half)',                 check: () => state.selectedChar === 'h' && state.wave >= 10 },
  { id: 'charImag',    name: 'Imaginary Friend',desc: 'Reach wave 10 as i (Imaginary)',            check: () => state.selectedChar === 'i' && state.wave >= 10 },
  { id: 'charNeg',     name: 'Negative Thinking',desc: 'Reach wave 10 as −1 (Negative One)',       check: () => state.selectedChar === '-1' && state.wave >= 10 },
  // W4 (Task E): the Warden's Index — every enemy type killed at least once
  // (kills persist across runs via nz_bestiary; state.bestiary is loaded in
  // initGame and never reset). The completion fanfare fires in the bestiary
  // kill hook (playBestiaryComplete) — checkAchievements only owns the
  // roster unlock + trophy banner.
  { id: 'ledgerComplete', name: 'Ledger Complete', desc: 'Fill every entry in the Warden\'s Index (' + ENEMY_TYPES.length + ' types)', check: () => {
    const b = state.bestiary || {};
    const types = Object.keys(b);
    return types.length >= ENEMY_TYPES.length && types.every(id => b[id] && b[id].kills > 0);
  } },
];
