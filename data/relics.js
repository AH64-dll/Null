export const RELICS = {
  ricochet:        { symbol: '➤', name: 'Ricochet',            desc: 'Gun pierces 1 extra enemy, or bounces to a nearby one', rarity: 'common' },
  momentum:        { symbol: '↻', name: 'Momentum',            desc: 'Chained hits on one enemy add +10% dmg each',        rarity: 'common' },
  leastCommonMult: { symbol: '⊧', name: 'Least Common',        desc: 'Dash recharge −20% on kill',                        rarity: 'uncommon' },
  afterimage:      { symbol: '𝌆', name: 'Afterimage',          desc: 'Dash trail damages and slows enemies passed through', rarity: 'uncommon' },
  operatorEcho:    { symbol: '⧖', name: 'Operator Echo',       desc: 'Active operator special also hits via your other attack', rarity: 'uncommon' },
  carriedRemainder: { symbol: '↗', name: 'Carried Remainder', desc: 'Every 10th hit landed is a ×2.5 critical',          rarity: 'uncommon' },

  nullSet:         { symbol: '∅', name: 'Null Set',            desc: 'Invincibility on level-up',                         rarity: 'rare' },
  contradictionResolved: { symbol: '∴', name: 'Contradiction Resolved', desc: 'After 8s unhit, next hit negated + nova',         rarity: 'rare' },
  offByOne:       { symbol: '⩵', name: 'Off By One',          desc: 'Once per wave, a lethal hit leaves you at 1 HP',      rarity: 'rare' },
  emptySet:        { symbol: '⊘', name: 'Empty Set',           desc: 'Shield = 10% value per wave',                     rarity: 'rare' }
};

export const CHOICE_POOL = [
  { id: 'lifesteal',  type: 'lifesteal',  label: 'Vampiric',     symbol: '✚', desc: 'Kills mend you for 2% max HP (stacks)', repeatable: true },
  { id: 'gunSplit',   type: 'gunSplit',   label: 'Split Shot',    symbol: '⋔', desc: 'Your gun also strikes a nearby foe' },
  { id: 'comboShield',type: 'comboShield',label: 'Ward on Combo',symbol: '♛', desc: 'A 5-hit sword streak grants brief invincibility' },
  { id: 'dashTrail',  type: 'dashTrail',  label: 'Phantom Trail', symbol: '𝌆', desc: 'Your dash leaves a damaging wake' },
  { id: 'relic',      type: 'relic',      label: 'Random Relic', symbol: '◆', desc: 'Gain a random relic', repeatable: true },
  { id: 'magnitude',  type: 'magnitude',  label: '+15 Max HP',   symbol: '♰', desc: 'Increase maximum health', repeatable: true },
  { id: 'velocity',   type: 'velocity',   label: '+8% Speed',    symbol: '→', desc: 'Move faster', repeatable: true },
  { id: 'tempo',      type: 'tempo',      label: '-8% Cooldown', symbol: '♩', desc: 'Attack faster', repeatable: true },

  // Tree-exclusive upgrades — only offered if the player's tree matches `reqTree`.
  { id: 'reaperVamp',  type: 'reaperVamp',  label: 'Draining',   symbol: '✚', desc: '+2% lifesteal (Reaper)',       reqTree: 'reaper',     repeatable: true },
  { id: 'reaperBomb',  type: 'reaperBomb',  label: 'Detonate',   symbol: '✸', desc: 'Crit kills explode for AoE (Reaper)', reqTree: 'reaper' },
  { id: 'gunnerSplit', type: 'gunnerSplit', label: 'Wide Barrel', symbol: '⋔', desc: 'Gun splits to a nearby foe (Gunner)', reqTree: 'gunner' },
  { id: 'gunnerRapid', type: 'gunnerRapid', label: 'Rapid Fire',  symbol: '»', desc: '-20% gun cooldown (Gunner)',  reqTree: 'gunner' },
  { id: 'phantomTrail',type: 'phantomTrail',label: 'Waking Void', symbol: '𝌆', desc: 'Dash leaves a damage wake (Phantom)', reqTree: 'phantom' },
  { id: 'phantomIframe',type:'phantomIframe',label:'Phase Dash',  symbol: '❂', desc: 'Longer dash i-frames (Phantom)', reqTree: 'phantom' },
  { id: 'mageDmg',     type: 'mageDmg',     label: 'Amplify',    symbol: '✶', desc: '+0.15 dmg scaling (Battlemage)', reqTree: 'battlemage', repeatable: true },
  { id: 'mageValue',   type: 'mageValue',   label: 'Magnify',    symbol: '∞', desc: '+0.2 dmg scaling (Battlemage)', reqTree: 'battlemage' }
];

// Specialization trees offered at the first evolution milestone. Picking one
// locks `player.tree` and applies its base bonus; its exclusive upgrades then
// become available in the rest-wave choice pool.
export const SPECIALIZATION_TREES = {
  reaper:     { name: 'Reaper',     symbol: '☠', desc: 'Kills are your strength',  base: '+3% lifesteal' },
  gunner:     { name: 'Gunner',     symbol: '⌖', desc: 'Your gun defines the run', base: 'Gun split + 0.1 dmg' },
  phantom:    { name: 'Phantom',    symbol: '❂', desc: 'Move like the void',       base: '+30 dash, damage trail' },
  battlemage: { name: 'Battlemage', symbol: '✶', desc: 'Value is power',          base: '+0.25 dmg scaling' }
};


