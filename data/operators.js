export const OPERATORS = {
  add:      { symbol: '+', name: 'Adder',      dmg: 8,  arc: 90,  cooldown: 400, knockback: 60,          desc: 'Wide arc, reliable',                gunType: 'beam',   weaponDesc: 'Precise pistol' },
  subtract: { symbol: '−', name: 'Subtractor', dmg: 14, arc: 40,  cooldown: 500, pullForce: 180,          desc: 'Pulls enemies closer',               gunType: 'shotgun', weaponDesc: 'Scatter shot' },
  multiply: { symbol: '×', name: 'Multiplier', dmgScale: 0.35, arc: 60, cooldown: 550,                   desc: 'Scales with value',                  gunType: 'burst',  weaponDesc: 'Rapid burst' },
  divide:   { symbol: '÷', name: 'Divider',    dmg: 10, arc: 50,  cooldown: 600, splitCount: 3,           desc: 'Splits tough enemies',               gunType: 'missile', weaponDesc: 'Explosive payload' },
  equals:   { symbol: '=', name: 'Equalizer',  parryWindowMs: 180, cooldown: 900,                          desc: 'Timed parry, reflects hits',          gunType: 'magic',  weaponDesc: 'Homing bolt' }
};
