export const OPERATORS = {
  add:      { symbol: '+', name: 'Adder',      dmg: 8,  arc: 90,  cooldown: 400, knockback: 60, desc: 'Wide arc, reliable' },
  subtract: { symbol: '−', name: 'Subtractor', dmg: 14, arc: 40,  cooldown: 500, pullForce: 180, desc: 'Pulls enemies closer' },
  multiply: { symbol: '×', name: 'Multiplier', dmgScale: 0.35, arc: 60, cooldown: 550, desc: 'Scales with value' },
  divide:   { symbol: '÷', name: 'Divider',    dmg: 10, arc: 50,  cooldown: 600, splitCount: 3, desc: 'Splits tough enemies' },
  equals:   { symbol: '=', name: 'Equalizer',  parryWindowMs: 180, cooldown: 900, desc: 'Timed parry, reflects hits' }
};
