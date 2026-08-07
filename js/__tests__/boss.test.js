import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Boss, practicalDPS, gcd, fractionText } from '../boss.js';
import { state } from '../state.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { hooks } from '../hooks.js';
import { BOSS_ENCOUNTER_LINES, BOSS_DEFEAT_LINES } from '../../data/lore.js';

// Stateful fake ctx (same contract as draw-state.test.js): save/restore push
// a real stack so draw() save/restore balance is caught by depth assertions.
const fakeCtx = vi.hoisted(() => {
  const makeBase = () => [{ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 }];
  const ctx = {
    __stack: makeBase(),
    reset() { this.__stack = makeBase(); },
    get depth() { return this.__stack.length - 1; },
    get top() { return this.__stack[this.__stack.length - 1]; },
    get globalAlpha() { return this.top.alpha; },
    set globalAlpha(v) { this.top.alpha = v; },
    save() { this.__stack.push({ ...this.top }); },
    restore() { if (this.__stack.length > 1) this.__stack.pop(); },
    translate(x, y) { this.top.tx += x; this.top.ty += y; },
    scale(x, y) { this.top.sx *= x; this.top.sy *= y; },
    rotate() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, fillRect() {},
    moveTo() {}, lineTo() {}, setLineDash() {}, fillText() {}, strokeText() {},
    quadraticCurveTo() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return ctx;
});

vi.mock('../canvas.js', () => ({ ctx: fakeCtx, W: 1000, H: 700 }));

describe('Boss', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.wave = 5;
    state.bossActive = false;
    state.bossesDefeated = 0;
    state.kills = 0;
    state.score = 0;
    state.cameraZoom = 0;
  });

  it('resolves identity from wave', () => {
    const b5 = new Boss(100, 500, 350, 5);
    expect(b5.identity.name).toBe('The Adder');
    expect(b5.identity.symbol).toBe('+');

    const b10 = new Boss(100, 500, 350, 10);
    expect(b10.identity.name).toBe('The Subtractor');
    expect(b10.identity.symbol).toBe('−');

    const b15 = new Boss(100, 500, 350, 15);
    expect(b15.identity.name).toBe('Multiplier Court');
    expect(b15.identity.symbol).toBe('×');

    const b20 = new Boss(100, 500, 350, 20);
    expect(b20.identity.name).toBe('The Divider');
    expect(b20.identity.symbol).toBe('÷');

    const b25 = new Boss(100, 500, 350, 25);
    expect(b25.identity.name).toBe('UNDEFINED');
    expect(b25.identity.symbol).toBe('?');
  });

  it('defaults to Adder for unknown wave', () => {
    const b = new Boss(100, 500, 350, 3);
    expect(b.identity.name).toBe('The Adder');
  });

  it('scales hp from practicalDPS of the player (70s pool, no feedback)', () => {
    state.player.value = 0;
    const b0 = new Boss(50, 500, 350, 5);
    expect(b0.hp).toBe(Math.floor(25.6 * practicalDPS(state.player)));
    expect(b0.maxHp).toBe(b0.hp);

    state.player.value = 100;
    const b100 = new Boss(50, 500, 350, 5);
    expect(b100.hp).toBe(Math.floor(25.6 * practicalDPS(state.player)));
    expect(b100.hp).toBeGreaterThan(b0.hp);
  });

  it('is null-guarded: no player → fixed fallback pool, no throw', () => {
    const saved = state.player;
    state.player = null;
    const b = new Boss(50, 500, 350, 5);
    state.player = saved;
    expect(b.hp).toBe(Math.floor(25.6 * practicalDPS(null)));
    expect(b.hp).toBeGreaterThan(0);
  });

  it('wave-25 UNDEFINED uses the ~40%-uptime pool (28×)', () => {
    state.player.value = 100;
    const b25 = new Boss(50, 500, 350, 25);
    const b5 = new Boss(50, 500, 350, 5);
    expect(b25.hp).toBe(Math.floor(22.4 * practicalDPS(state.player)));
    expect(b25.hp).toBeLessThan(b5.hp);
  });

  it('has correct type and wave-based damage formula', () => {
    const b = new Boss(50, 500, 350, 5);
    expect(b.type).toBe('boss');
    expect(b.damage).toBe(Math.floor((12 + 2.4 * 5) * 5));
    const b10 = new Boss(50, 500, 350, 10);
    expect(b10.damage).toBe(Math.floor((12 + 2.4 * 10) * 5));
  });

  it('takeDamage reduces hp by the full dmg (hidden ×0.5 pool removed)', () => {
    const b = new Boss(100, 500, 350, 5);
    const before = b.hp;
    b.takeDamage(50, state.player);
    expect(b.hp).toBe(before - 50);
  });

  it('takeDamage on wave 25 is gated by the value match window', () => {
    const b = new Boss(100, 500, 350, 25);
    state.player.value = 0;
    b.undefinedInvulnTimer = 0;
    b.undefinedTarget = 100; // unreachable from value 0
    const before = b.hp;
    b.takeDamage(50, state.player);
    expect(b.hp).toBe(before); // no damage on mismatch
    b.undefinedInvulnTimer = 0;
    b.undefinedTarget = 0; // match
    b.takeDamage(50, state.player);
    expect(b.hp).toBe(before - 50);
    expect(b.undefinedInvulnTimer).toBe(1.0);
  });

  it('die runs the full death sequence, then clears bossActive and leaves play', () => {
    state.bossesDefeated = 0;
    state.bossActive = true;
    const b = new Boss(50, 500, 350, 5);
    state.enemies = [b];
    b.die(state.player);
    expect(b.dying).toBe(true);
    expect(b.dead).toBe(false); // dying animation first
    expect(state.bossActive).toBe(false);
    expect(state.bossesDefeated).toBe(1);
    expect(state.cameraZoom).toBeLessThan(2); // smooth ramp, not an instant pop

    for (let i = 0; i < 60; i++) b.update(1 / 60); // 1s > 0.9s deathTimer
    expect(b.dead).toBe(true);
    expect(state.cameraZoom).toBe(2.0); // ramped up to the cap during the kill
    expect(b.update(1 / 60)).toBe(false); // leaves play immediately
  });

  it('phase 2 (UNLEASHED) is observable and changes behavior', () => {
    const b = new Boss(50, 500, 300, 5);
    b.hp = Math.floor(b.maxHp * 0.4); // below 50%
    state.enemies = [b];
    const p = state.player;
    p.x = 900; p.y = 300; // far → closing burst engages kiting players

    b.update(1 / 60);
    expect(b.transitioning).toBe(true);
    for (let i = 0; i < 70; i++) b.update(1 / 60);
    expect(b.transitioning).toBe(false);
    expect(b.phase).toBe(2);

    // phase 2 closes on a kiting player ~17% faster (3.5× vs 3.0× speed).
    // 2026-08-07: the boss now uses a distance OVERRIDE (>380px → close);
    // teleport the player back out to kiting range so the pattern can't pick
    // 'charge' (the boss closed in to ~(549,300) during the 70-frame
    // transition, so the far-side wall is needed to exceed 380px).
    p.x = 960; p.y = 300;
    b.attackTimer = 0;
    b.windupTimer = 0;
    b.charging = false;
    b.closing = false;
    b.update(1 / 60);
    expect(b.windupType).toBe('close');
    for (let i = 0; i < 22; i++) b.update(1 / 60); // 0.35s windup
    expect(b.closing).toBe(true);
    expect(b.closingSpeed).toBeCloseTo(b.speed * 3.5, 5);
    expect(b.closingSpeed).toBeGreaterThan(b.speed * 3.0); // phase-1 closing burst
  });

  it('wave-5 summon cap counts alive enemies only (corpses ignored)', () => {
    const b = new Boss(50, 500, 300, 5);
    const corpse = new Enemy(10, b.x, b.y, 'normal');
    corpse.dead = true;
    corpse.dissolveTimer = 0.3;
    state.enemies = [b, corpse];
    b.summonTimer = 0;
    b.update(1 / 60);
    expect(state._spawnQueue.length).toBe(1); // summoned despite the corpse
  });
});

describe('Boss hook splice: bossDefeat', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.wave = 5;
    state.bossActive = false;
    state.bossesDefeated = 0;
    state.kills = 0;
    state.score = 0;
    state.cameraZoom = 0;
    hooks._l = {};
  });

  it('die emits bossDefeat and spawns the cascade', () => {
    const spy = vi.spyOn(hooks, 'emit');
    const b = new Boss(50, 500, 350, 5);
    b.die(state.player);
    expect(spy).toHaveBeenCalledWith('bossDefeat', b);
    spy.mockRestore();
    const cascades = state.particles.filter(p => p.constructor && p.constructor.name === 'NumberCascade');
    expect(cascades.length).toBe(1);
    expect(cascades[0].value).toBe(50);
  });

  it('bossDefeat listeners receive the boss via on()', () => {
    const listener = vi.fn();
    hooks.on('bossDefeat', listener);
    const b = new Boss(50, 500, 350, 5);
    b.die(state.player);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(b);
    hooks.off('bossDefeat', listener);
  });

  it('wave-15 split fires bossDefeat exactly once — split copies do not re-fire', () => {
    state.wave = 15;
    const b = new Boss(50, 200, 200, 15);
    state.enemies.push(b);
    state.player.value = 0;
    const spy = vi.spyOn(hooks, 'emit');
    const hpBefore = b.hp;
    b.takeDamage(hpBefore - Math.floor(b.maxHp * 0.5) + 1, state.player);
    b.update(0.1); // triggers the split

    const copies = state._spawnQueue.filter(e => e instanceof Boss && e !== b);
    expect(copies.length).toBe(2);
    expect(spy).toHaveBeenCalledWith('bossDefeat', b);

    for (const c of copies) c.takeDamage(99999, state.player);
    const defeats = spy.mock.calls.filter(c => c[0] === 'bossDefeat');
    expect(defeats.length).toBe(1);
    spy.mockRestore();
  });
});

describe('Wave 10 Subtractor drain', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('drains value only when the player is not invincible', () => {
    const b = new Boss(50, 400, 300, 10);
    const p = state.player;
    p.x = 400; p.y = 300;
    p.value = 100;
    p.invincible = 0.5;
    b.update(0.5);
    expect(p.value).toBe(100); // no drain through i-frames
    p.invincible = 0;
    b.update(0.5);
    expect(p.value).toBeLessThan(100);
  });
});

describe('Wave 20 Divider zones', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('spawns hazard zones on a 3s cadence and they damage the player inside', () => {
    const b = new Boss(50, 900, 100, 20); // far from the player spawn
    state.enemies = [b];
    const p = state.player;
    p.invincible = 0;
    b.hazardTimer = 0;
    b.update(1 / 60);
    expect(b.hazards.length).toBe(1);
    const h = b.hazards[0];
    const hpBefore = p.hp;
    p.x = h.x;
    p.y = h.y;
    p.invincible = 0; // targeted zoning can hit on the spawn frame — clear i-frames
    b.update(0.1);
    expect(p.hp).toBeLessThan(hpBefore);
  });
});


describe('2026-08-07 boss AI: pattern cycle, distance overrides, aim prediction', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.wave = 5;
    state.bossActive = false;
    window.rng = () => 0.5;
  });
  afterEach(() => { window.rng = undefined; });

  function windupChoice(b, p, x, y) {
    p.x = x; p.y = y;
    b.attackTimer = 0; b.windupTimer = 0; b.charging = false; b.closing = false;
    b.update(1 / 60);
    return b.windupType;
  }

  it('cycles close/charge in the mid band with anti-repeat (no same attack twice)', () => {
    const b = new Boss(50, 500, 300, 5);
    state.enemies = [b];
    const p = state.player;
    const choices = [];
    for (let i = 0; i < 6; i++) {
      // keep the player in the 180-380 band (mid) so the pattern decides
      p.x = 500 + 260; p.y = 300;
      const c = windupChoice(b, p, 760, 300);
      choices.push(c);
      // advance past the windup so the next decision can fire
      b.windupTimer = 0; b.charging = false; b.closing = false;
    }
    expect(choices.length).toBe(6);
    for (let i = 1; i < choices.length; i++) {
      expect(choices[i]).not.toBe(choices[i - 1]); // anti-repeat
    }
    expect(choices).toContain('close');
    expect(choices).toContain('charge');
  });

  it('distance overrides beat the pattern: far player is always chased, adjacent player always rushed', () => {
    const b = new Boss(50, 500, 300, 5);
    state.enemies = [b];
    const p = state.player;
    // far (>380): every forced decision is close, even when the pattern says charge
    const farChoices = [windupChoice(b, p, 960, 300), windupChoice(b, p, 960, 300), windupChoice(b, p, 960, 300)];
    expect(farChoices).toEqual(['close', 'close', 'close']);
    // adjacent (<180): every decision is charge
    const nearChoices = [windupChoice(b, p, 540, 300), windupChoice(b, p, 540, 300), windupChoice(b, p, 540, 300)];
    expect(nearChoices).toEqual(['charge', 'charge', 'charge']);
  });

  it('volleys lead the player: aim target is ahead of a moving player', () => {
    const b = new Boss(50, 500, 300, 40); // wave 40 → fireSpreadVolley
    state.enemies = [b];
    const p = state.player;
    // player moves diagonally (right + up) so the lead visibly changes the
    // aim ANGLE (on a straight line the lead point is hidden along the ray)
    p.x = 300; p.y = 400;
    for (let i = 0; i < 5; i++) { p.x += 200 / 60; p.y -= 200 / 60; b.update(1 / 60); }
    state.projectiles = [];
    b.fireSpreadVolley(p, 3);
    const proj = state.projectiles[1]; // center shot (proj[0] is the fan edge)
    const ang = Math.atan2(proj.vy, proj.vx);
    // direct aim (no lead) vs predicted aim (lead 0.18s at v≈200 px/s)
    const direct = Math.atan2(p.y - b.y, p.x - b.x);
    const predX = Math.max(40, Math.min(1000 - 40, p.x + 200 * 0.18));
    const predY = Math.max(40, Math.min(700 - 40, p.y - 200 * 0.18));
    const lead = Math.atan2(predY - b.y, predX - b.x);
    // the lead angle is measurably rotated off the direct line toward the
    // player's heading, and the volley uses it
    expect(ang).toBeGreaterThan(direct + 0.05);
    expect(ang).toBeCloseTo(lead, 2);
  });
});
describe('Wave 25 UNDEFINED lock escape', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('locks onto a reachable target after 3 unmatched rerolls — no zero-damage state', () => {
    const b = new Boss(50, 500, 300, 25);
    state.player.value = 0; // worst case: nothing in the default range is reachable
    b.undefinedTimer = 0.5;
    b.undefinedTarget = 100;
    for (let i = 0; i < 3; i++) {
      b.undefinedTimer = 0.49;
      b.update(1 / 60);
      b.update(1 / 60);
    }
    expect(b.undefinedLocked).toBe(true);
    expect(b.undefinedTarget).toBe(0); // always hittable

    const hpBefore = b.hp;
    b.undefinedInvulnTimer = 0;
    b.takeDamage(50, state.player);
    expect(b.hp).toBe(hpBefore - 50); // the lock guarantees damage lands
  });

  it('high-value players can always reach the reroll range (target ≤ value*0.5+10)', () => {
    const b = new Boss(50, 500, 300, 25);
    const p = state.player;
    p.value = 200;
    for (let i = 0; i < 100; i++) {
      b.undefinedLocked = false; // keep exercising the pre-lock reroll range
      b.undefinedMisses = 0;
      b.undefinedTimer = 0.49;
      b.update(1 / 60);
      b.update(1 / 60);
      expect(b.undefinedTarget).toBeGreaterThanOrEqual(10);
      expect(b.undefinedTarget).toBeLessThanOrEqual(10 + Math.floor(p.value * 0.5 + 10) + 5);
    }
  });
});

describe('Wave 15 split boss reward', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 15;
    state.kills = 0;
    state.score = 0;
    state.bossesDefeated = 0;
    state.bossActive = true;
  });

  it('grants absorb/score exactly once across the split copies', () => {
    const b = new Boss(50, 200, 200, 15);
    state.enemies.push(b);
    state.player.value = 0;

    const hpBefore = b.hp;
    b.takeDamage(hpBefore - Math.floor(b.maxHp * 0.5) + 1, state.player); // just past 50%
    b.update(0.1); // triggers the split

    const copies = state._spawnQueue.filter(e => e instanceof Boss && e !== b);
    expect(copies.length).toBe(2);
    expect(copies.every(c => c.splitTriggered)).toBe(true);
    expect(state.score).toBeGreaterThan(0); // granted once at split

    const scoreAfterSplit = state.score;
    const valueAfterSplit = state.player.value;
    for (const c of copies) c.takeDamage(99999, state.player);

    expect(state.score).toBe(scoreAfterSplit);
    expect(state.player.value).toBe(valueAfterSplit);
    expect(state.kills).toBe(1);
    expect(state.bossesDefeated).toBe(1);
  });

  it('boss movement covers the same distance at 60fps and 144fps', () => {
    state.player.x = 700;
    state.player.y = 300;
    const a = new Boss(50, 400, 300, 5);
    const b = new Boss(50, 400, 300, 5);
    for (let i = 0; i < 60; i++) a.update(1 / 60);
    for (let i = 0; i < 144; i++) b.update(1 / 144);
    expect(Math.abs(a.x - b.x)).toBeLessThan(2);
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  });
});

describe('practicalDPS ∞ factor (Task B)', () => {
  beforeEach(() => {
    state.player = new Player('0');
  });

  it('is ×1.2 for the eternalCombo (∞) character vs the baseline', () => {
    const base = practicalDPS(state.player);
    state.player.charCfg = { ...state.player.charCfg, eternalCombo: true };
    expect(practicalDPS(state.player)).toBe(base * 1.2);
  });

  it('boss HP follows the same 1.2 factor with the ∞ character', () => {
    state.player.value = 100;
    const bBase = new Boss(50, 500, 350, 5);
    state.player.charCfg = { ...state.player.charCfg, eternalCombo: true };
    const bInf = new Boss(50, 500, 350, 5);
    expect(bInf.hp).toBe(Math.floor(25.6 * practicalDPS(state.player)));
    expect(bInf.hp).toBeGreaterThan(bBase.hp);
    expect(bInf.hp / bBase.hp).toBeCloseTo(1.2, 1);
  });

  it('flag absent → baseline; null-guard unchanged', () => {
    expect(practicalDPS(null)).toBe(1000);
    const p = state.player;
    const saved = p.charCfg;
    p.charCfg = null;
    const noCfg = practicalDPS(p);
    p.charCfg = saved;
    expect(noCfg).toBe(practicalDPS(p)); // flagless charCfg behaves like none
  });
});

describe('W4 BOSS GAUNTLET (Task A): HP pool + sequencing signals', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state._spawnQueue = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 5;
    state.bossActive = false;
    state.bossesDefeated = 0;
    state.kills = 0;
    state.score = 0;
    state.cameraZoom = 0;
    state.gameMode = 'normal';
    state.theorems = [];
    hooks._l = {};
  });
  afterEach(() => {
    state.gameMode = 'normal';
  });

  it('boss HP is ×0.8 in gauntlet mode (folded into the practicalDPS pool)', () => {
    state.gameMode = 'gauntlet';
    state.player.value = 100;
    const g5 = new Boss(50, 500, 350, 5);
    expect(g5.hp).toBe(Math.floor(0.8 * 25.6 * practicalDPS(state.player)));
    expect(g5.maxHp).toBe(g5.hp);
    const g25 = new Boss(50, 500, 350, 25);
    expect(g25.hp).toBe(Math.floor(0.8 * 22.4 * practicalDPS(state.player)));
  });

  it('normal mode keeps the exact baseline pool (×1)', () => {
    state.gameMode = 'normal';
    state.player.value = 100;
    const b5 = new Boss(50, 500, 350, 5);
    expect(b5.hp).toBe(Math.floor(25.6 * practicalDPS(state.player)));
    const b25 = new Boss(50, 500, 350, 25);
    expect(b25.hp).toBe(Math.floor(22.4 * practicalDPS(state.player)));
  });

  it('every gauntlet boss kill emits gauntletBossDefeat; the wave-25 identity also emits gauntletClear', () => {
    state.gameMode = 'gauntlet';
    state.waveState = 'active';
    const spy = vi.spyOn(hooks, 'emit');
    const b25 = new Boss(50, 500, 350, 25);
    state.enemies = [b25];
    b25.die(state.player);
    expect(spy).toHaveBeenCalledWith('gauntletBossDefeat', b25);
    expect(spy).toHaveBeenCalledWith('gauntletClear', b25);
    // waveState is untouched — the rest/next-boss chain keeps running (Task
    // E's win trigger is the 6th bossDefeat; a non-'active' waveState would
    // block the wave-clear check and starve that 6th boss).
    expect(state.waveState).toBe('active');

    spy.mockClear();
    const b5 = new Boss(50, 500, 350, 5);
    state.enemies = [b5];
    b5.die(state.player);
    expect(spy).toHaveBeenCalledWith('gauntletBossDefeat', b5);
    expect(spy).not.toHaveBeenCalledWith('gauntletClear', b5);
    spy.mockRestore();
  });

  it('normal mode emits no gauntlet signals', () => {
    state.gameMode = 'normal';
    const spy = vi.spyOn(hooks, 'emit');
    const b = new Boss(50, 500, 350, 25);
    state.enemies = [b];
    b.die(state.player);
    expect(spy).not.toHaveBeenCalledWith('gauntletBossDefeat', b);
    expect(spy).not.toHaveBeenCalledWith('gauntletClear', b);
    spy.mockRestore();
  });

  it('the gauntlet wave-15 split emits gauntletBossDefeat exactly once', () => {
    state.gameMode = 'gauntlet';
    state.wave = 15;
    const b = new Boss(50, 200, 200, 15);
    state.enemies.push(b);
    state.player.value = 0;
    const spy = vi.spyOn(hooks, 'emit');
    b.takeDamage(b.hp - Math.floor(b.maxHp * 0.5) + 1, state.player);
    b.update(0.1); // triggers the split
    const defeats = spy.mock.calls.filter((c) => c[0] === 'gauntletBossDefeat');
    expect(defeats.length).toBe(1);
    expect(spy).not.toHaveBeenCalledWith('gauntletClear', b);
    spy.mockRestore();
  });
});

describe('W5 boss identities (waves 30-50)', () => {
  const IDS = [
    [30, '∫', 'The Accumulator', 'ACCUMULATOR'],
    [35, 'π', 'The Transcendental', 'TRANSCENDENTAL'],
    [40, 'n!', 'The Grandfactorial', 'GRANDFACTORIAL'],
    [45, '|x|', 'The Mirror', 'MIRROR'],
    [50, '%', 'The Remainder', 'REMAINDER']
  ];

  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
    state._spawnQueue = [];
    state.pickups = [];
    state.wave = 5;
    state.bossActive = false;
    state.bossesDefeated = 0;
    state.kills = 0;
    state.score = 0;
    state.cameraZoom = 0;
    state.gameMode = 'normal';
    state.player.hp = 100000; // keep the headless player alive through contact
    state.player.maxHp = 100000;
  });

  it('resolves identity symbol/name/symbolLabel for every new wave key', () => {
    for (const [w, sym, name, label] of IDS) {
      const b = new Boss(100, 500, 350, w);
      expect(b.identity.symbol).toBe(sym);
      expect(b.identity.name).toBe(name);
      expect(b.identity.symbolLabel).toBe(`${sym} ${label}`);
    }
  });

  it('spawns the correct identity at each of its waves via the normal boss branch', async () => {
    const { startWave } = await import('../wave.js');
    for (const [w, sym] of IDS) {
      state.wave = w - 1;
      state.enemies = [];
      startWave();
      const boss = state.enemies.find(e => e instanceof Boss);
      expect(boss).toBeTruthy();
      expect(boss.wave).toBe(w);
      expect(boss.identity.symbol).toBe(sym);
      expect(state.bossActive).toBe(true);
      state.wave = 5; // reset for the next iteration
      state.bossActive = false;
    }
  });

  it('uses the standard 32× practicalDPS pool (gauntlet ×0.8) for all new waves', () => {
    state.player.value = 100;
    for (const [w] of IDS) {
      const b = new Boss(50, 500, 350, w);
      expect(b.hp).toBe(Math.floor(25.6 * practicalDPS(state.player)));
    }
    state.gameMode = 'gauntlet';
    const g = new Boss(50, 500, 350, 30);
    expect(g.hp).toBe(Math.floor(0.8 * 25.6 * practicalDPS(state.player)));
  });

  it('transitions P1 → P2 UNLEASHED at 50% HP for every new identity', () => {
    for (const [w] of IDS) {
      const b = new Boss(50, 500, 350, w);
      state.enemies = [b];
      b.hp = Math.floor(b.maxHp * 0.4);
      b.update(1 / 60);
      expect(b.transitioning).toBe(true);
      for (let i = 0; i < 70; i++) b.update(1 / 60);
      expect(b.transitioning).toBe(false);
      expect(b.phase).toBe(2);
    }
  });

  it('has encounter + defeat lore lines for every new wave', () => {
    for (const [w] of IDS) {
      expect(typeof BOSS_ENCOUNTER_LINES[w]).toBe('string');
      expect(BOSS_ENCOUNTER_LINES[w].length).toBeGreaterThan(0);
      expect(typeof BOSS_DEFEAT_LINES[w]).toBe('string');
      expect(BOSS_DEFEAT_LINES[w].length).toBeGreaterThan(0);
    }
  });

  it('all five identities draw with balanced save/restore + alpha (telegraph states)', () => {
    for (const [w] of IDS) {
      fakeCtx.reset();
      const b = new Boss(50, 500, 350, w);
      if (w === 30) {
        b.accumZones = [{ x: 520, y: 360, life: 6 }];
        b.integrateTelegraph = 0.3;
      }
      if (w === 35) {
        b.rings = [{ x: 520, y: 360, r: 200, t: 1, speed: 220, thickness: 9, hitPlayer: false }];
        b.hopTarget = { x: 400, y: 300 };
      }
      if (w === 40) {
        b.factCount = 2;
        b.tickTimer = 3;
      }
      if (w === 45) b.mirrorWindup = 0.2;
      if (w === 50) {
        b.remainderDigit = 3;
        b.digitTimer = 1;
      }
      b.draw();
      expect(fakeCtx.depth).toBe(0);
      expect(fakeCtx.globalAlpha).toBe(1);
    }
  });
});

describe('Wave 30 ∫ Accumulator', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
    state.player.hp = 100000;
    state.player.maxHp = 100000;
  });

  it('lays a persistent passive zone under its chase path', () => {
    const b = new Boss(50, 900, 100, 30);
    state.enemies = [b];
    const p = state.player;
    p.x = 900; p.y = 100;
    b.update(1 / 60);
    expect(b.accumZones.length).toBe(0); // 1.2s lay interval
    for (let i = 0; i < 90; i++) b.update(1 / 60); // 1.5s
    expect(b.accumZones.length).toBe(1);
    expect(b.accumZones[0].x).toBeCloseTo(900, 0);
    expect(b.accumZones[0].life).toBeCloseTo(12, 0);
  });

  it('INTEGRATE: 0.5s black-fill telegraph, then all zones detonate ONCE', () => {
    const b = new Boss(50, 900, 100, 30);
    b.speed = 0; // isolate the zone mechanic — the boss must not chase mid-telegraph
    state.enemies = [b];
    const p = state.player;
    p.x = 950; p.y = 100; // inside the future zone (55px), outside contact range
    b.zoneLayTimer = 0;
    b.update(1 / 60); // zone laid under the boss
    expect(b.accumZones.length).toBe(1);
    b.integrateTimer = 0;
    b.update(1 / 60); // telegraph starts + slow homing shot fires
    expect(b.integrateTelegraph).toBeCloseTo(0.5, 3); // full telegraph this frame
    expect(b.integrateTimer).toBe(9); // cadence reset
    expect(state.projectiles.length).toBe(1); // homing shot before integrating
    expect(state.projectiles[0].turnRate).toBeGreaterThan(0);
    const hpBefore = p.hp;
    for (let i = 0; i < 31; i++) b.update(1 / 60); // > 0.5s → detonation
    expect(p.hp).toBe(hpBefore - Math.floor((12 + 2.4 * 30) * 5) * 0.5); // 0.5× dmg
    expect(b.accumZones.length).toBe(0); // consumed — zones detonate once
  });

  it('a zone decaying after 12s undetonated is removed (decay cap)', () => {
    const b = new Boss(50, 900, 100, 30);
    b.accumZones.push({ x: 900, y: 100, life: 0.1 });
    b.update(0.2);
    expect(b.accumZones.length).toBe(0);
  });

  it('P2 integrates every 6s with 8s zone decay', () => {
    const b = new Boss(50, 900, 100, 30);
    b.phase = 2;
    b.zoneLayTimer = 0;
    b.update(1 / 60);
    expect(b.accumZones[0].life).toBeCloseTo(8 - 1 / 60, 3);
    b.integrateTimer = 0;
    b.update(1 / 60);
    expect(b.integrateTimer).toBe(6);
  });

  it('is never stuck vs a kiting player: keeps laying, integrating, closing', () => {
    const b = new Boss(50, 900, 300, 30);
    state.enemies = [b];
    const p = state.player;
    p.x = 900; p.y = 300; // far on purpose — the boss must still act
    p.invincible = 0;
    for (let i = 0; i < 60 * 20; i++) b.update(1 / 60); // 20s headless
    expect(b.accumZones.length).toBeGreaterThan(0); // zones keep being painted
    expect(b.integrateTimer).toBeLessThan(9); // integrates keep cycling
    expect(state.projectiles.length).toBeGreaterThan(0); // homing shots fired
  });
});

describe('Wave 35 π Transcendental', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
    state.player.hp = 100000;
    state.player.maxHp = 100000;
  });

  it('emits an expanding ring every 2.5s and displays the next 3 digits of π', () => {
    const b = new Boss(50, 500, 350, 35);
    expect(b.displayNumber).toBe('3.1.4');
    const p = state.player;
    p.x = 900; p.y = 600; // far corner, alive
    for (let i = 0; i < 60; i++) b.update(1 / 60); // 1s — nothing yet
    expect(b.rings.length).toBe(0);
    for (let i = 0; i < 95; i++) b.update(1 / 60); // +1.58s → first ring (2.5s cadence)
    expect(b.rings.length).toBe(1);
    expect(b.rings[0].r).toBeGreaterThan(120); // already expanding at 220px/s
    expect(b.rings[0].r).toBeLessThan(200);
    expect(b.rings[0].thickness).toBe(3 + 3 * 2); // thickness from the first digit (3)
    expect(b.displayNumber).toBe('3.1.4'); // first trio is still the attack table
    for (let i = 0; i < 150; i++) b.update(1 / 60); // +2.5s → second ring
    expect(b.displayNumber).toBe('1.4.1'); // digits rolled forward
    expect(b.rings[0].thickness).toBe(3 + 1 * 2); // digit 1 → thinner ring
    expect(b.rings[0].speed).toBeCloseTo(220, 5);
  });

  it('a ring damages the player exactly once when its edge crosses them (0.4×)', () => {
    const b = new Boss(50, 500, 350, 35);
    const p = state.player;
    p.x = 625; p.y = 350; // at the ring's leading edge (r 120 → 136 after the frame)
    b.rings = [{ x: 500, y: 350, r: 120, t: 0, speed: 1000, thickness: 9, hitPlayer: false }];
    const hpBefore = p.hp;
    b.update(1 / 60); // edge crosses the player
    expect(b.rings[0].hitPlayer).toBe(true);
    expect(p.hp).toBe(hpBefore - Math.floor((12 + 2.4 * 35) * 5) * 0.4);
    b.update(1 / 60); // second frame — no double hit
    expect(p.hp).toBe(hpBefore - Math.floor((12 + 2.4 * 35) * 5) * 0.4);
  });

  it('respects phaseIntangible on ring damage', () => {
    const b = new Boss(50, 500, 350, 35);
    const p = state.player;
    p.x = 625; p.y = 350;
    p.charCfg = { phasing: true };
    p.phaseIntangible = true;
    b.rings = [{ x: 500, y: 350, r: 120, t: 0, speed: 1000, thickness: 9, hitPlayer: false }];
    const hpBefore = p.hp;
    b.update(1 / 60);
    expect(p.hp).toBe(hpBefore); // phasing through — no damage
    expect(b.rings[0].hitPlayer).toBe(false); // and the ring never registered a hit
  });

  it('caps alive rings at 6 and hops after 3 rings (then bursts)', () => {
    const b = new Boss(50, 500, 350, 35);
    state.enemies = [b];
    const p = state.player;
    p.x = 900; p.y = 600;
    let maxAlive = 0;
    for (let i = 0; i < 60 * 20; i++) {
      b.update(1 / 60);
      maxAlive = Math.max(maxAlive, b.rings.length);
    }
    expect(maxAlive).toBeLessThanOrEqual(6);
    expect(b.ringCount).toBeGreaterThanOrEqual(6);
    expect(b.hopIndex).toBeGreaterThanOrEqual(1); // Fibonacci-spiral hops happen
  });

  it('P2 emits rings from two points (mirrored), hops every 2 rings, +30% speed', () => {
    const b = new Boss(50, 500, 350, 35);
    const p = state.player;
    p.x = 900; p.y = 600;
    b.phase = 2;
    b.ringTimer = 0;
    b.update(1 / 60);
    expect(b.rings.length).toBe(2);
    expect(b.rings[1].x).toBe(1000 - b.x);
    expect(b.rings[1].y).toBe(700 - b.y);
    expect(b.rings[0].speed).toBeCloseTo(220 * 1.3, 5);
    b.rings = [];
    b.ringsSinceHop = 1;
    b.update(1 / 60);
    b.update(1 / 60);
    b.ringTimer = 0;
    b.update(1 / 60); // 2 more rings → ringsSinceHop 3 ≥ 2 → hop
    expect(b.hopTarget).toBeTruthy();
  });

  it('closes on a kiting player after its hop cycle (no stuck state)', () => {
    const b = new Boss(50, 500, 350, 35);
    state.enemies = [b];
    const p = state.player;
    p.x = 900; p.y = 600;
    let sawClosing = false;
    for (let i = 0; i < 60 * 40; i++) {
      b.update(1 / 60);
      if (b.closing || b.closingWindup > 0) sawClosing = true;
    }
    expect(sawClosing).toBe(true);
    expect(b.ringCount).toBeGreaterThan(0);
  });
});

describe('Wave 40 n! Grandfactorial', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
    state.player.hp = 100000;
    state.player.maxHp = 100000;
  });

  it('factorializes every 9s: size ×(1+count), damage ×(1+count×0.5), speed ×1.04, HP unchanged', () => {
    const b = new Boss(50, 900, 100, 40);
    state.enemies = [b];
    const hp0 = b.hp;
    const baseDmg = b.baseDamage;
    const initSpeed = b.speed;
    const initSize = b.size;
    for (let i = 0; i < 9 * 60 + 5; i++) b.update(1 / 60);
    expect(b.factCount).toBe(1);
    expect(b.size).toBe(initSize * 2);
    expect(b.damage).toBe(Math.floor(baseDmg * 1.5));
    expect(b.speed).toBeCloseTo(initSpeed * 1.04, 5);
    expect(b.hp).toBe(hp0); // the race is its output, not its pool
  });

  it('ticks cap at size 240 and damage ×4', () => {
    const b = new Boss(50, 900, 100, 40);
    state.enemies = [b];
    for (let i = 0; i < 5 * 9 * 60 + 10; i++) b.update(1 / 60); // 5 ticks
    expect(b.factCount).toBe(5);
    expect(b.size).toBeLessThanOrEqual(240);
    expect(b.damage).toBe(Math.floor(b.baseDamage * 3.5)); // (1 + 5×0.5) capped ×4
  });

  it('P2 ticks every 6s and fires a 3-shot spread volley', () => {
    const b = new Boss(50, 900, 100, 40);
    state.enemies = [b];
    b.phase = 2;
    b.tickTimer = 0;
    b.update(1 / 60);
    expect(b.tickTimer).toBe(6);
    b.volleyTimer = 0;
    b.update(1 / 60);
    expect(state.projectiles.length).toBe(3);
  });

  it('is never stuck vs a kiting player: ticks keep coming + charge/closing cycles', () => {
    const b = new Boss(50, 500, 350, 40);
    state.enemies = [b];
    const p = state.player;
    p.x = 900; p.y = 300;
    let sawAttack = false;
    for (let i = 0; i < 60 * 30; i++) {
      b.update(1 / 60);
      if (b.charging || b.closing) sawAttack = true;
    }
    expect(sawAttack).toBe(true);
    expect(b.factCount).toBe(3); // 30s / 9s
  });
});

describe('Wave 45 |x| Mirror', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
    state._spawnQueue = [];
    state.player.hp = 100000;
    state.player.maxHp = 100000;
  });

  it('moves by mirroring the player delta about the arena center at 0.8×', () => {
    const b = new Boss(50, 500, 350, 45);
    const p = state.player;
    p.x = 500; p.y = 350;
    b.mirrorPx = 500; b.mirrorPy = 350;
    p.x += 100; p.y += 50;
    b.update(1 / 60);
    expect(b.x).toBeCloseTo(500 - 100 * 0.8, 5);
    expect(b.y).toBeCloseTo(350 - 50 * 0.8, 5);
  });

  it('fires a line-reflection shot aimed at your MIRRORED position', () => {
    const b = new Boss(50, 500, 350, 45);
    const p = state.player;
    p.x = 700; p.y = 200;
    b.shotTimer = 0;
    b.update(1 / 60);
    expect(b.mirrorWindup).toBeCloseTo(0.45, 3); // telegraph first
    for (let i = 0; i < 30; i++) b.update(1 / 60);
    expect(state.projectiles.length).toBe(1);
    const shot = state.projectiles[0];
    const expected = Math.atan2((700 - 200) - b.y, (1000 - 700) - b.x); // mirrored (300,500)
    expect(Math.atan2(shot.vy, shot.vx)).toBeCloseTo(expected, 5);
  });

  it('P2 spawns a second mirror at half HP on the opposite axis', () => {
    const b = new Boss(50, 500, 350, 45);
    state.enemies = [b];
    b.hp = Math.floor(b.maxHp * 0.4);
    b.update(1 / 60);
    for (let i = 0; i < 70; i++) b.update(1 / 60); // transition completes
    expect(b.phase).toBe(2);
    const copy = state._spawnQueue.filter(e => e instanceof Boss && e !== b);
    expect(copy.length).toBe(1);
    expect(copy[0].secondMirror).toBe(true);
    expect(copy[0].hp).toBe(Math.floor(b.maxHp * 0.5));
    expect(copy[0].maxHp).toBe(copy[0].hp);
    // the second mirror never transitions again (no mirror-of-mirror)
    copy[0].hp = copy[0].maxHp * 0.4;
    copy[0].update(1 / 60);
    expect(copy[0].phase).toBe(1);
  });

  it('P2 shots aim at your ANTI-mirror (double-prediction)', () => {
    const b = new Boss(50, 500, 350, 45);
    const p = state.player;
    p.x = 700; p.y = 200;
    b.phase = 2;
    b.shotTimer = 0;
    b.update(1 / 60);
    for (let i = 0; i < 30; i++) b.update(1 / 60);
    const shot = state.projectiles[0];
    const expected = Math.atan2((700 - 200) - b.y, 700 - b.x); // anti-mirror (700,500)
    expect(Math.atan2(shot.vy, shot.vx)).toBeCloseTo(expected, 5);
  });

  it('contact deals 0.5× damage and re-anchors the mirror', () => {
    const b = new Boss(50, 400, 250, 45);
    const p = state.player;
    p.x = 400; p.y = 250;
    b.mirrorPx = 400; b.mirrorPy = 250;
    const hpBefore = p.hp;
    b.update(1 / 60);
    expect(p.hp).toBe(hpBefore - Math.floor((12 + 2.4 * 45) * 5) * 0.5);
    expect(b.x).toBe(1000 - 400); // snapped to the mirrored position
    expect(b.y).toBe(700 - 250);
  });

  it('is never stuck vs a kiting player: keeps firing mirror shots', () => {
    const b = new Boss(50, 500, 350, 45);
    state.enemies = [b];
    const p = state.player;
    p.x = 900; p.y = 300;
    b.mirrorPx = 900; b.mirrorPy = 300;
    for (let i = 0; i < 60 * 12; i++) b.update(1 / 60); // 12s → ~4 shots
    expect(state.projectiles.length).toBeGreaterThanOrEqual(3);
  });
});

describe('Wave 50 % Remainder', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
    state.player.hp = 100000;
    state.player.maxHp = 100000;
  });

  it('odd digits block damage and reflect 10% back; even digits pass', () => {
    const b = new Boss(50, 500, 350, 50);
    const p = state.player;
    b.remainderDigit = 1;
    const hpBefore = b.hp;
    b.takeDamage(50, state.player);
    expect(b.hp).toBe(hpBefore); // blocked
    expect(p.hp).toBe(100000 - 5); // 10% reflected
    b.remainderDigit = 2;
    b.takeDamage(50, state.player);
    expect(b.hp).toBe(hpBefore - 50); // even digit → damage lands
  });

  it('P2 reflects 20% and cycles the digit on a 2s timer independent of attacks', () => {
    const b = new Boss(50, 500, 350, 50);
    const p = state.player;
    b.phase = 2;
    b.remainderDigit = 1;
    const hpBefore = b.hp;
    b.takeDamage(50, state.player);
    expect(b.hp).toBe(hpBefore);
    expect(p.hp).toBe(100000 - 10); // 20% in P2
    for (let i = 0; i < 2 * 60 + 5; i++) b.update(1 / 60);
    expect(b.remainderDigit).toBe(2); // timer-driven advance
  });

  it('fires a 3-shot fan volley per attack (P1) and advances the digit', () => {
    const b = new Boss(50, 500, 350, 50);
    const p = state.player;
    p.x = 600; p.y = 300;
    expect(b.remainderDigit).toBe(0);
    b.attackTimer = 0;
    b.update(1 / 60);
    for (let i = 0; i < 22; i++) b.update(1 / 60); // windup completes
    expect(state.projectiles.length).toBe(3);
    expect(b.remainderDigit).toBe(1);
    expect(b.displayNumber).toBe('1');
  });

  it('P2 fires a 5-shot rotating spiral', () => {
    const b = new Boss(50, 500, 350, 50);
    const p = state.player;
    p.x = 600; p.y = 300;
    b.phase = 2;
    b.attackTimer = 0;
    b.update(1 / 60);
    for (let i = 0; i < 22; i++) b.update(1 / 60);
    expect(state.projectiles.length).toBe(5);
    expect(b.spiralOffset).toBeCloseTo(0.4, 5);
  });

  it('is never stuck vs a kiting player: closing bursts + volleys keep coming', () => {
    const b = new Boss(50, 500, 350, 50);
    state.enemies = [b];
    const p = state.player;
    p.x = 950; p.y = 650; // far corner — stays past the 350px closing threshold
    let sawClosing = false;
    for (let i = 0; i < 60 * 15; i++) {
      b.update(1 / 60);
      if (b.closing) sawClosing = true;
    }
    expect(sawClosing).toBe(true);
    expect(state.projectiles.length).toBeGreaterThan(0);
  });
});

// ── A3 boss long-division fraction + U5 telegraph countdown digits (W6) ──
// Captures every fillText call with the ctx state at draw time, so digit
// text, position, and color are all assertable against the stateful fakeCtx.
const captureTexts = () => {
  const texts = [];
  const spy = vi.spyOn(fakeCtx, 'fillText').mockImplementation(function () {
    texts.push({ text: arguments[0], x: arguments[1], y: arguments[2], fillStyle: this.fillStyle });
  });
  return { texts, spy };
};

describe('A3 boss fraction HP (W6)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state._spawnQueue = [];
    state.accessibilityMode = false;
    fakeCtx.reset();
  });
  afterEach(() => {
    state.accessibilityMode = false;
    delete state.highContrast;
  });

  it('gcd is order-independent, handles 0, and reduces 200/500 → 2/5', () => {
    expect(gcd(200, 500)).toBe(100);
    expect(gcd(500, 200)).toBe(100);
    expect(gcd(0, 500)).toBe(500); // gcd(0, max) = max — no divide-by-zero
    expect(gcd(179, 500)).toBe(1);
    expect(gcd(123.7, 500)).toBe(1); // floor before reducing
  });

  it('fractionText renders hp/max with the gcd factor, floored', () => {
    expect(fractionText(200, 500, 100)).toBe('2/5');
    expect(fractionText(500, 200, 100)).toBe('5/2'); // hp/max order, gcd 100
    expect(fractionText(200, 500, 1)).toBe('200/500'); // unreduced pre-phase
    expect(fractionText(0, 500, 1)).toBe('0/500'); // hp 0 — never a 0/0
    expect(fractionText(0, 500, 500)).toBe('0/1');
    expect(fractionText(123.7, 500, 1)).toBe('123/500'); // floor for display
    expect(fractionText(150, 500, 100)).toBe('1/5'); // stays simplified
  });

  it('draws the hp/max fraction readout above the HP bar', () => {
    const b = new Boss(50, 500, 350, 5);
    b.hp = 200;
    b.maxHp = 500;
    const { texts, spy } = captureTexts();
    b.draw();
    spy.mockRestore();
    const frac = texts.find(t => t.text === '200/500');
    expect(frac).toBeTruthy();
    expect(frac.y).toBe(-b.size - 15 - 8); // 8px above the bar top
  });

  it('simplifies ONCE at the P1→P2 phase change (200/500 → 2/5) and stays', () => {
    const b = new Boss(50, 500, 350, 5);
    b.hp = 200;
    b.maxHp = 500;
    state.enemies = [b];
    const p = state.player;
    p.x = 900; p.y = 300; // out of contact range — isolate the transition
    b.update(1 / 60);
    expect(b.transitioning).toBe(true);
    for (let i = 0; i < 70 && b.phase !== 2; i++) b.update(1 / 60);
    expect(b.phase).toBe(2);
    expect(b.fractionGcd).toBe(100); // gcd(200, 500)
    expect(b.fractionFlash).toBe(0.6); // gold flash timer set at the transition
    fakeCtx.reset();
    const { texts, spy } = captureTexts();
    b.draw();
    spy.mockRestore();
    expect(texts.some(t => t.text === '2/5')).toBe(true);
    // the fraction STAYS simplified as hp drops (same fixed gcd factor)
    b.hp = 150;
    fakeCtx.reset();
    const { texts: t2, spy: s2 } = captureTexts();
    b.draw();
    s2.mockRestore();
    expect(t2.some(t => t.text === '1/5')).toBe(true);
    expect(t2.some(t => t.text === '150/500')).toBe(false);
  });

  it('the gold flash decays with dt and never reappears', () => {
    const b = new Boss(50, 500, 350, 5);
    b.hp = 200;
    b.maxHp = 500;
    state.enemies = [b];
    state.player.x = 900;
    state.player.y = 300;
    for (let i = 0; i < 70 && b.phase !== 2; i++) b.update(1 / 60);
    expect(b.fractionFlash).toBe(0.6);
    b.update(1 / 60);
    expect(b.fractionFlash).toBeCloseTo(0.6 - 1 / 60, 5);
    for (let i = 0; i < 40; i++) b.update(1 / 60); // +0.67s
    expect(b.fractionFlash).toBe(0);
    fakeCtx.reset();
    const { texts, spy } = captureTexts();
    b.draw();
    spy.mockRestore();
    expect(texts.some(t => t.text === '2/5')).toBe(true); // fraction still shown
  });

  it('flash text is gold only while the timer runs; accessibilityMode keeps static color', () => {
    const b = new Boss(50, 500, 350, 5);
    b.hp = 200;
    b.maxHp = 500;
    const readColor = () => {
      fakeCtx.reset();
      let color = null;
      const spy = vi.spyOn(fakeCtx, 'fillText').mockImplementation(function () {
        if (arguments[0] === '200/500') color = this.fillStyle;
      });
      b.draw();
      spy.mockRestore();
      return color;
    };
    expect(readColor()).toBe('#555');
    b.fractionFlash = 0.4;
    expect(readColor()).toBe('#d4af37'); // gold while flashing
    b.fractionFlash = 0;
    expect(readColor()).toBe('#555');
    b.fractionFlash = 0.4;
    state.accessibilityMode = true; // flash is juice — gated
    expect(readColor()).toBe('#555');
    b.fractionFlash = 0;
  });

  it('reads state.highContrast when present, degrades gracefully when absent', () => {
    const b = new Boss(50, 500, 350, 5);
    b.hp = 200;
    b.maxHp = 500;
    const readColor = () => {
      fakeCtx.reset();
      let color = null;
      const spy = vi.spyOn(fakeCtx, 'fillText').mockImplementation(function () {
        if (arguments[0] === '200/500') color = this.fillStyle;
      });
      b.draw();
      spy.mockRestore();
      return color;
    };
    expect(readColor()).toBe('#555'); // key absent → default gray
    state.highContrast = true;
    expect(readColor()).toBe('#111'); // high contrast → dark bold ink
    b.fractionFlash = 0.4;
    expect(readColor()).toBe('#ffd700'); // brighter gold flash in HC
    b.fractionFlash = 0;
  });

  it('w25 UNDEFINED: fraction works with the big pool; gcd 1 keeps n/max', () => {
    const b = new Boss(50, 500, 350, 25);
    b.hp = 179;
    b.maxHp = 500; // gcd(179, 500) = 1 → cannot simplify
    state.enemies = [b];
    state.player.x = 900;
    state.player.y = 300;
    for (let i = 0; i < 70 && b.phase !== 2; i++) b.update(1 / 60);
    expect(b.phase).toBe(2);
    expect(b.fractionGcd).toBe(1);
    fakeCtx.reset();
    const { texts, spy } = captureTexts();
    b.draw();
    spy.mockRestore();
    expect(texts.some(t => t.text === '179/500')).toBe(true); // n/max stays
    expect(texts.some(t => t.text === '0/500')).toBe(false);
  });

  it('hp 0 renders as 0/max with no divide-by-zero', () => {
    const b = new Boss(50, 500, 350, 5);
    b.hp = 0;
    b.maxHp = 500;
    fakeCtx.reset();
    const { texts, spy } = captureTexts();
    b.draw();
    spy.mockRestore();
    expect(texts.some(t => t.text === '0/500')).toBe(true);
  });
});

describe('U5 telegraph countdown digits — boss (W6)', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state._spawnQueue = [];
    fakeCtx.reset();
  });

  it('∫ zones draw ceil(remaining) in every zone center while the telegraph is live', () => {
    const b = new Boss(50, 500, 350, 30);
    b.accumZones = [{ x: 520, y: 360, life: 6 }, { x: 700, y: 400, life: 6 }];
    b.integrateTelegraph = 0.35;
    fakeCtx.reset();
    const { texts, spy } = captureTexts();
    b.draw();
    spy.mockRestore();
    const digits = texts.filter(t => /^\d$/.test(t.text));
    expect(digits.length).toBe(2);
    expect(digits.every(d => d.text === '1')).toBe(true); // ceil(0.35) = 1
    expect(digits.some(d => d.x === 20 && d.y === 10)).toBe(true);
    expect(digits.some(d => d.x === 200 && d.y === 50)).toBe(true);
  });

  it('∫ zones draw no numeral once the telegraph ends', () => {
    const b = new Boss(50, 500, 350, 30);
    b.accumZones = [{ x: 520, y: 360, life: 6 }];
    b.integrateTelegraph = 0;
    fakeCtx.reset();
    const { texts, spy } = captureTexts();
    b.draw();
    spy.mockRestore();
    expect(texts.filter(t => /^\d$/.test(t.text)).length).toBe(0);
  });

  it('π ring spawn numeral is ceil(remaining) at the spawn ring edge', () => {
    const b = new Boss(50, 500, 350, 35);
    const readDigit = () => {
      fakeCtx.reset();
      const { texts, spy } = captureTexts();
      b.draw();
      spy.mockRestore();
      return texts.find(t => /^\d$/.test(t.text) && t.x === 0 && t.y === -120);
    };
    b.ringTimer = 2.1;
    expect(readDigit().text).toBe('3');
    b.ringTimer = 1.9;
    expect(readDigit().text).toBe('2');
    b.ringTimer = 0.4;
    expect(readDigit().text).toBe('1');
    b.ringTimer = 0;
    expect(readDigit().text).toBe('0');
  });

  it('π P2 draws the numeral at the mirrored spawn edge too', () => {
    const b = new Boss(50, 600, 300, 35);
    b.phase = 2;
    b.ringTimer = 2.1;
    fakeCtx.reset();
    const { texts, spy } = captureTexts();
    b.draw();
    spy.mockRestore();
    // mirror point = (1000-600, 700-300) = (400, 400) → local (−200, 100);
    // spawn edge = 120px above it → (−200, −20).
    expect(texts.some(t => t.text === '3' && t.x === -200 && t.y === -20)).toBe(true);
    expect(texts.some(t => t.text === '3' && t.x === 0 && t.y === -120)).toBe(true);
  });
});
