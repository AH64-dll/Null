import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ctx, wrapCtxDepth, flushCtxDepth } from '../canvas.js';
import { state } from '../state.js';
import { KatanaPlayer } from '../katana-player.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { Boss } from '../boss.js';
import { DEFAULT_KEYS } from '../../data/keys.js';
import { initGame, update } from '../main.js';
import '../main.js';

// Mirror of the REAL filter + _spawnQueue drain in js/main.js update().
function filterAndDrain(dt) {
  state.enemies = state.enemies.filter(e => {
    const alive = e.update(dt);
    return alive && (!e.dead || e.dissolveTimer > 0);
  });
  if (state._spawnQueue.length > 0) {
    state.enemies.push(...state._spawnQueue);
    state._spawnQueue.length = 0;
  }
}

function defaultBindings() {
  const out = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) out[action] = [...keys];
  return out;
}

describe('entity lifecycle through the real filter', () => {
  beforeEach(() => {
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
    state._spawnQueue.length = 0;
    state.combo = 0;
    state.comboMilestones = new Set();
    state.bossActive = false;
    state.gameRunning = false;
    state.gameOver = false;
    state.paused = false;
    state.aimAngle = 0;
    window.keys = {};
    const kb = window.keyBindings;
    for (const k of Object.keys(kb)) delete kb[k];
    Object.assign(kb, defaultBindings());
  });

  afterEach(() => {
    if (ctx) flushCtxDepth(ctx);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('wave-15 boss split survives the real filter + drain (no soft-lock)', () => {
    state.player = new Player('0');
    state.bossActive = true;
    state.bossesDefeated = 0;
    const boss = new Boss(50, 500, 350, 15);
    boss.hp = 200; // <= 50% of 500 -> split on next update
    state.enemies = [boss];
    state._spawnQueue.length = 0;

    filterAndDrain(0.1);

    expect(state.enemies.length).toBe(2);
    expect(state.enemies.every(e => e instanceof Boss && !e.dead)).toBe(true);
    expect(state._spawnQueue.length).toBe(0);
    // copies alive -> bossActive stays engaged, then clears once they die
    expect(state.bossActive).toBe(true);

    for (const c of state.enemies) c.takeDamage(99999, state.player);
    filterAndDrain(0.1);

    expect(state.enemies.length).toBe(0);
    expect(state.bossActive).toBe(false);
  });

  it('fodder spawned mid-update survives the real filter + drain', () => {
    state.player = new Player('0');
    const parent = new Enemy(5, 300, 300, 'normal');
    parent.skillTimer = 0.001;
    state.enemies = [parent];
    state._spawnQueue.length = 0;

    filterAndDrain(0.1);

    const fodders = state.enemies.filter(e => e.type === 'fast');
    expect(fodders.length).toBeGreaterThan(0);
  });

  it('entities pushed into _spawnQueue during filter callbacks are drained and survive', () => {
    const keepAlive = { update: () => true };
    state.enemies = [keepAlive];
    state._spawnQueue.length = 0;
    const spawned = new Enemy(1, 100, 100, 'fast');
    keepAlive.update = () => {
      state._spawnQueue.push(spawned);
      return true;
    };

    filterAndDrain(1 / 60);

    expect(state.enemies).toContain(spawned);
    expect(state._spawnQueue.length).toBe(0);
  });

  it('combo-50 AoE snapshot does not hit freshly spawned split children', () => {
    initGame();
    state.player.x = 500;
    state.player.y = 350;
    state._spawnQueue.length = 0;
    state.combo = 50;
    state.comboTimer = 3;
    state.comboMilestones = new Set();

    const splitter = new Enemy(10, 500, 350, 'splitter');
    splitter.hp = 20;
    splitter.maxHp = 20;
    state.enemies = [splitter];

    update(1 / 60);

    const children = state.enemies.filter(e => e.type === 'normal');
    expect(children.length).toBe(2);
    for (const c of children) {
      expect(c.hp).toBe(c.maxHp);
    }
  });

  it('wave-clear fires when only corpses (dissolving) remain', () => {
    state.player = new Player('0');
    state.waveState = 'active';
    state.waveSpawnCount = 10;
    state.maxEnemies = 10;
    state.bossActive = false;
    state.spawnTimer = 10;

    const corpse = new Enemy(1, 100, 100, 'fast');
    corpse.dead = true;
    corpse.dissolveTimer = 0.5;
    state.enemies = [corpse];
    state.pickups = [];

    update(1 / 60);

    expect(state.waveState).toBe('rest');
    expect(state.pickups.length).toBe(3);
    // the corpse is still mid-dissolve in the array
    expect(state.enemies.some(e => e.dead && e.dissolveTimer > 0)).toBe(true);
  });

  it('handleAction routes bound keys: sword -> swingSword, gun -> shootPistol', () => {
    const p = new KatanaPlayer('0');
    state.player = p;
    state.gameRunning = true;
    state.gameOver = false;
    state.paused = false;
    state.aimAngle = 1.234;

    const swing = vi.spyOn(p, 'swingSword');
    window.keyBindings.sword = ['x'];
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    expect(swing).toHaveBeenCalledWith(1.234);
    window.keyBindings.sword = defaultBindings().sword;

    const shoot = vi.spyOn(p, 'shootPistol');
    window.keyBindings.gun = ['g'];
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
    expect(shoot).toHaveBeenCalledWith(1.234);
    window.keyBindings.gun = defaultBindings().gun;
  });

  it('mouse input is scaled from CSS coords and updates aimAngle', () => {
    const p = new Player('0');
    p.x = 500;
    p.y = 350;
    state.player = p;
    state.gameRunning = true;
    state.gameOver = false;
    state.paused = false;

    const canvas = document.getElementById('gameCanvas');
    const rectSpy = vi.spyOn(canvas, 'getBoundingClientRect')
      .mockReturnValue({ left: 100, top: 50, width: 500, height: 350 });

    const move = new Event('mousemove');
    move.clientX = 350; move.clientY = 225;
    canvas.dispatchEvent(move);
    expect(window.mouseX).toBe(500);
    expect(window.mouseY).toBe(350);
    expect(state.aimAngle).toBe(0);

    const down = new Event('mousedown');
    down.clientX = 350; down.clientY = 137.5;
    down.button = 2;
    const pd = vi.spyOn(down, 'preventDefault');
    canvas.dispatchEvent(down);
    expect(state.aimAngle).toBeCloseTo(-Math.PI / 2, 5);
    expect(pd).toHaveBeenCalled();
    rectSpy.mockRestore();
  });

  it('window blur clears stuck keys', () => {
    window.keys = { d: true, a: true };
    window.dispatchEvent(new Event('blur'));
    expect(window.keys).toEqual({});
  });

  it('Escape cancels key capture without binding and closes the panel', () => {
    state.gameRunning = false;
    const panel = document.getElementById('key-bindings-panel');
    panel.style.display = 'none';

    document.getElementById('show-key-bindings').dispatchEvent(new Event('click'));
    expect(panel.style.display).toBe('block');

    const btn = document.querySelector('.key-binding-btn');
    expect(btn).toBeTruthy();
    const action = btn.dataset.action;
    const idx = parseInt(btn.dataset.idx);
    const original = window.keyBindings[action][idx];

    btn.dispatchEvent(new Event('click'));
    expect(btn.textContent).toBe('Press a key...');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(btn.textContent).toBe(original);
    expect(window.keyBindings[action][idx]).toBe(original);
    expect(panel.style.display).toBe('none');

    // capture is over: pressing a key no longer rebinds
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z' }));
    expect(window.keyBindings[action][idx]).toBe(original);
  });

  it('flushCtxDepth unwinds leaked save() calls back to depth 0', () => {
    const fakeCtx = { save: vi.fn(), restore: vi.fn() };
    const origRestore = fakeCtx.restore;
    wrapCtxDepth(fakeCtx);
    for (let i = 0; i < 5; i++) fakeCtx.save();
    expect(fakeCtx.__nzDepth).toBe(5);
    flushCtxDepth(fakeCtx);
    expect(fakeCtx.__nzDepth).toBe(0);
    expect(origRestore).toHaveBeenCalledTimes(5);
  });
});

describe('module-import robustness (fresh module registry)', () => {
  // Fresh main.js imports REASSIGN window.keyBindings to the new instance's
  // object, but the first instance's handlers read its module-local object —
  // window.keyBindings is the test seam for those handlers. Without restoring
  // it, later tests (any order) that mutate window.keyBindings stop reaching
  // the active handlers. Snapshot the original binding object here and restore
  // it after every fresh-import test.
  const originalKeyBindings = window.keyBindings;
  afterEach(() => {
    window.keyBindings = originalKeyBindings;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('gameLoop re-schedules rAF even when a frame throws', async () => {
    vi.resetModules();
    const frames = [];
    vi.stubGlobal('requestAnimationFrame', cb => {
      frames.push(cb);
      return frames.length;
    });

    const main = await import('../main.js');
    const freshLoop = frames[frames.length - 1]; // module-scope kick-off is the last push
    const freshState = (await import('../state.js')).state;

    main.initGame();
    freshState.gameRunning = true;

    // happy-dom's getContext('2d') returns null, so the frame's draw stage is
    // skipped in tests — throw from the update stage instead; the try/catch/
    // finally contract (loop survives, rAF rescheduled) is stage-agnostic.
    const updateSpy = vi.spyOn(freshState.player, 'update')
      .mockImplementation(() => { throw new Error('update boom'); });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const before = frames.length;
    expect(() => freshLoop(16)).not.toThrow();
    expect(frames.length).toBe(before + 1); // rescheduled from finally
    // 2026-08-06 diagnostic format: ('frame error:', <message>, <error>)
    expect(errSpy).toHaveBeenCalledWith('frame error:', 'update boom', expect.any(Error));
    updateSpy.mockRestore();
    errSpy.mockRestore();
  });

  it('main.js import survives localStorage throwing (privacy mode)', async () => {
    vi.resetModules();
    const origGetItem = window.localStorage.getItem;
    window.localStorage.getItem = () => { throw new Error('denied'); };
    vi.stubGlobal('requestAnimationFrame', () => 1);
    try {
      const main = await import('../main.js');
      expect(main).toBeTruthy();
      const freshState = (await import('../state.js')).state;
      expect(freshState.bestWave).toBe(0);
      expect(freshState.textScale).toBe(1);
      expect(window.keyBindings).toEqual(defaultBindings());
    } finally {
      window.localStorage.getItem = origGetItem;
    }
  });

  it('textScale clamps corrupt stored values', async () => {
    window.localStorage.setItem('nz_textScale', '1e999');
    vi.resetModules();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    let freshState = (await import('../state.js')).state;
    await import('../main.js');
    expect(freshState.textScale).toBe(1);

    window.localStorage.setItem('nz_textScale', '10');
    vi.resetModules();
    freshState = (await import('../state.js')).state;
    await import('../main.js');
    expect(freshState.textScale).toBe(2);

    window.localStorage.removeItem('nz_textScale');
  });
});
