import { describe, it, expect, beforeEach, vi } from 'vitest';
import mainSource from '../main.js?raw';
import { BombProjectile, FloatingText } from '../effects.js';
import { Boss } from '../boss.js';
import { Camera } from '../camera.js';
import { Enemy } from '../enemy.js';
import { state } from '../state.js';
import { Player } from '../player.js';
import { initGame } from '../main.js';
import { rng } from '../utils.js';

describe('C6: BombProjectile AoE damage to enemies', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.player = new Player('0');
  });

  it('deals AoE damage to enemies within explosion radius on explode', () => {
    const b = new BombProjectile(100, 200, 5);
    const enemy = { x: 100, y: 200, size: 10, dead: false, takeDamage: vi.fn() };
    state.enemies.push(enemy);

    b.explode();

    expect(enemy.takeDamage).toHaveBeenCalled();
  });

  it('does NOT damage enemies outside explosion radius', () => {
    const b = new BombProjectile(100, 200, 5);
    const farEnemy = { x: 1000, y: 1000, size: 10, dead: false, takeDamage: vi.fn() };
    state.enemies.push(farEnemy);

    b.explode();

    expect(farEnemy.takeDamage).not.toHaveBeenCalled();
  });

  it('adds floating text for each enemy hit', () => {
    const b = new BombProjectile(100, 200, 5);
    const e1 = { x: 100, y: 200, size: 10, dead: false, takeDamage: vi.fn() };
    const e2 = { x: 110, y: 200, size: 10, dead: false, takeDamage: vi.fn() };
    state.enemies.push(e1, e2);

    const before = state.floatingTexts.length;
    b.explode();
    expect(state.floatingTexts.length - before).toBe(2);
  });
});

describe('C7: BombProjectile emoji rendering', () => {
  it('draws geometric shape instead of emoji text', () => {
    // Check that BombProjectile.draw does not call fillText with '💣'
    const src = BombProjectile.prototype.draw.toString();
    expect(src).not.toContain('💣');
  });
});

describe('Boss wave 10 value drain respects invincibility', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.player.value = 100;
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.wave = 10;
  });

  it('does not drain value when player is invincible', () => {
    const b = new Boss(50, state.player.x + 50, state.player.y, 10);
    state.player.invincible = 0.5;
    const valueBefore = state.player.value;

    b.update(0.1);

    expect(state.player.value).toBe(valueBefore);
  });

  it('drains value when player is NOT invincible', () => {
    const b = new Boss(50, state.player.x + 50, state.player.y, 10);
    state.player.invincible = 0;
    const valueBefore = state.player.value;

    b.update(0.1);

    expect(state.player.value).toBeLessThan(valueBefore);
  });
});

describe('state.perfectDodgeTimeDilation declared in state', () => {
  it('is declared in state.js with default value 0', () => {
    expect(state).toHaveProperty('perfectDodgeTimeDilation');
    expect(state.perfectDodgeTimeDilation).toBe(0);
  });
});

describe('state.hazards is dead code', () => {
  it('should not have hazards property', () => {
    // hazards is dead code - Boss has its own this.hazards
    // The state.hazards array is never referenced
    expect(state).not.toHaveProperty('hazards');
  });
});

describe('B8: Camera FX decay is frame-rate independent', () => {
  beforeEach(() => {
    state.accessibilityMode = false;
    state.screenShake = 0;
    state.screenShakeX = 0;
    state.screenShakeY = 0;
    state.cameraZoom = 0;
    state.flashAlpha = 0;
  });

  it('decays shake/zoom/flash identically at 60fps and 144fps', () => {
    state.screenShake = 5;
    state.cameraZoom = 2;
    state.flashAlpha = 0.6;
    for (let i = 0; i < 60; i++) Camera.update(1 / 60);
    const slow = { shake: state.screenShake, zoom: state.cameraZoom, flash: state.flashAlpha };

    state.screenShake = 5;
    state.cameraZoom = 2;
    state.flashAlpha = 0.6;
    for (let i = 0; i < 144; i++) Camera.update(1 / 144);

    expect(Math.abs(slow.zoom - state.cameraZoom)).toBeLessThan(0.001);
    expect(Math.abs(slow.flash - state.flashAlpha)).toBeLessThan(0.001);
    expect(Math.abs(slow.shake - state.screenShake)).toBeLessThan(0.001);
  });

  it('accessibility mode leaves no screen-shake offset leak', () => {
    state.accessibilityMode = true;
    state.screenShake = 8;
    state.screenShakeX = 25;
    state.screenShakeY = -25;

    Camera.update(1 / 60);

    expect(state.screenShakeX).toBe(0);
    expect(state.screenShakeY).toBe(0);
    expect(state.screenShake).toBe(0);
    expect(state.cameraZoom).toBe(0);
  });
});

describe('B8: flash renders above the background (screen pass)', () => {
  beforeEach(() => {
    state.accessibilityMode = false;
    state.screenShake = 0;
    state.screenShakeX = 0;
    state.screenShakeY = 0;
    state.cameraZoom = 0;
    state.flashAlpha = 0;
  });

  it('Camera.apply no longer paints the full-screen flash fill', () => {
    state.flashAlpha = 0.5;
    const calls = [];
    const fakeCtx = {
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      fillRect: (...args) => calls.push(args),
      fillStyle: '',
    };

    Camera.apply(fakeCtx);

    expect(calls).toHaveLength(0);
  });

  it('main.js paints the flash in the screen pass after Camera.reset', () => {
    const src = mainSource;
    const resetIdx = src.indexOf('Camera.reset(ctx)');
    const flashFill = 'rgba(255,255,255,${state.flashAlpha})';
    const flashIdx = src.indexOf(flashFill);
    const screenUIIdx = src.indexOf('drawScreenUI();');

    expect(resetIdx).toBeGreaterThan(-1);
    expect(flashIdx).toBeGreaterThan(resetIdx);
    expect(screenUIIdx).toBeGreaterThan(flashIdx);
  });
});

describe('Dodge slow-mo: CRT overlay, no canvas filter', () => {
  it('removes the cream tint and radial web lines from the screen pass', () => {
    const src = mainSource;
    expect(src).not.toContain('rgba(245, 240, 230');
    expect(src).not.toContain('i < 24');
  });

  it('never applies a canvas filter during dilation — the tint+scanline overlay is the slow-mo pass', () => {
    const src = mainSource;
    // 2026-08-11 perf fix: the full-canvas ctx.filter grayscale pass measured
    // 18–22× per-frame cost (312ms @DPR1, ~1.4s @DPR2 in software
    // rendering). Contract: NO ctx.filter anywhere in the loop; the designed
    // CRT tint + scanlines (≈0.5ms) carry the bullet-time look.
    expect(src.indexOf('ctx.filter =')).toBe(-1);
    const gateIdx = src.indexOf('state.perfectDodgeTimeDilation > 0');
    const scanlineIdx = src.indexOf('ctx.fillRect(0, y, W, 2)');
    expect(gateIdx).toBeGreaterThan(-1);
    expect(scanlineIdx).toBeGreaterThan(gateIdx);
  });

  it('keeps a CRT scanline + blue-tint fallback in the screen pass', () => {
    const src = mainSource;
    const blueIdx = src.indexOf('rgba(80, 140, 255, 0.06)');
    const scanlineIdx = src.indexOf('rgba(0, 0, 0, 0.12)');
    const screenUIIdx = src.indexOf('drawScreenUI();');
    expect(blueIdx).toBeGreaterThan(screenUIIdx);
    expect(scanlineIdx).toBeGreaterThan(blueIdx);
    expect(src).toContain('ctx.fillRect(0, y, W, 2)');
  });
});

describe('B8: FloatingText layout slots are assigned at spawn and stable', () => {
  it('assigns bounded horizontal slots to overlapping spawns and never re-shuffles them', () => {
    state.floatingTexts = [];
    const a = new FloatingText(100, 100, 'A', '#fff', 1.0, null, 18);
    state.floatingTexts.push(a);
    const b = new FloatingText(100, 100, 'B', '#fff', 1.0, null, 18);
    state.floatingTexts.push(b);

    expect(a._offsetX).toBe(0);
    expect(b._offsetX).not.toBe(0);
    expect(Math.abs(a._offsetX)).toBeLessThanOrEqual(40);
    expect(Math.abs(b._offsetX)).toBeLessThanOrEqual(40);
    expect(Math.abs(a._offsetX - b._offsetX)).toBeGreaterThanOrEqual(8);

    const drawSrc = FloatingText.prototype.draw.toString();
    expect(drawSrc).toContain('this._offsetX');
    expect(drawSrc).not.toContain('floatingTexts');

    const bOffset = b._offsetX;
    for (let i = 0; i < 30; i++) {
      a.update(1 / 60);
      b.update(1 / 60);
    }
    expect(a._offsetX).toBe(0);
    expect(b._offsetX).toBe(bOffset);
  });
});

describe('B8: initGame resets all camera FX', () => {
  it('clears shake, zoom, vignette, dilation, and pause on restart', () => {
    state.screenShake = 12;
    state.screenShakeX = 33;
    state.screenShakeY = -22;
    state.cameraZoom = 2;
    state.vignetteAlpha = 0.5;
    state.perfectDodgeTimeDilation = 0.4;
    state.flashAlpha = 0.7;
    state.paused = true;

    initGame();

    expect(state.screenShake).toBe(0);
    expect(state.screenShakeX).toBe(0);
    expect(state.screenShakeY).toBe(0);
    expect(state.cameraZoom).toBe(0);
    expect(state.vignetteAlpha).toBe(0);
    expect(state.perfectDodgeTimeDilation).toBe(0);
    expect(state.flashAlpha).toBe(0);
    expect(state.paused).toBe(false);
  });
});

describe('B3: explosive enemy AoE detonation', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state.player = new Player('0');
    state.screenShake = 0;
  });

  it('explode() deals AoE damage to the player in range and kills the enemy', () => {
    const e = new Enemy(5, 400, 350, 'explosive');
    state.player.hp = 70;
    e.explode();
    expect(state.player.hp).toBeLessThan(70);
    expect(e.dead).toBe(true);
  });

  it('does not damage the player outside the 160px radius', () => {
    const e = new Enemy(5, 100, 100, 'explosive');
    state.player.hp = 70;
    e.explode();
    expect(state.player.hp).toBe(70);
  });
});

describe('W5 runtime fix: classic-script window.rng self-shadow (infinite recursion)', () => {
  // game.js is a CLASSIC script — its top-level `function rng` declaration is
  // itself a window property, so at load `window.rng` IS the bundle's rng
  // function. The main.js:66 fallback guard was `if (!window.rng)` which
  // never fired (the shadow is truthy), so every rng() call recursed
  // (window.rng() → rng() → … → "too much recursion"). Fixed with a name
  // check on the guard + a self-reference backstop inside rng().
  it('rng() falls back to Math.random when window.rng is the rng function itself (no recursion)', () => {
    const orig = window.rng;
    try {
      window.rng = rng; // classic-script shadow simulation
      const v = rng();
      expect(typeof v).toBe('number');
      expect(Number.isFinite(v)).toBe(true);
    } finally {
      window.rng = orig;
    }
  });

  it('main.js installs the real fallback when window.rng is the rng shadow at load', async () => {
    const orig = window.rng;
    try {
      window.rng = rng; // the shadow exists BEFORE the module graph loads
      vi.resetModules();
      await import('../main.js');
      expect(window.rng).not.toBe(rng);
      expect(window.rng.name).not.toBe('rng');
      expect(typeof window.rng()).toBe('number');
    } finally {
      vi.resetModules();
      window.rng = orig;
    }
  });
});
