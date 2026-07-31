import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Boss } from '../boss.js';
import { state } from '../state.js';
import { Player } from '../player.js';
import { showBossNameplate, hideBossNameplate, updateHUD } from '../ui.js';
import '../main.js';

function fireClick(el) {
  el.dispatchEvent(new Event('click'));
}

describe('B8: boss nameplate lifecycle', () => {
  beforeEach(() => {
    state.enemies = [];
    state.player = new Player('0');
    state.bossActive = true;
    document.getElementById('boss-nameplate').classList.add('hidden');
  });

  it('hideBossNameplate keeps the plate while a boss copy is alive', () => {
    const boss = new Boss(50, 100, 100, 15);
    const copy = new Boss(50, 300, 300, 15);
    state.enemies.push(boss, copy);
    showBossNameplate('×', 'Multiplier Court');

    boss.dead = true;
    hideBossNameplate();
    expect(document.getElementById('boss-nameplate').classList.contains('hidden')).toBe(false);

    copy.dead = true;
    hideBossNameplate();
    expect(document.getElementById('boss-nameplate').classList.contains('hidden')).toBe(true);
  });

  it('Boss.die() no longer hides the plate while a split copy lives', () => {
    const boss = new Boss(50, 100, 100, 15);
    boss.hp = 50;
    boss.maxHp = 100;
    const copy = new Boss(50, 300, 300, 15);
    copy.hp = 40;
    copy.maxHp = 40;
    state.enemies.push(boss, copy);
    showBossNameplate('×', 'Multiplier Court');

    boss.die();
    expect(document.getElementById('boss-nameplate').classList.contains('hidden')).toBe(false);

    copy.die();
    expect(document.getElementById('boss-nameplate').classList.contains('hidden')).toBe(true);
  });
});

describe('B8: boss HP bar wiring', () => {
  beforeEach(() => {
    state.enemies = [];
    state.player = new Player('0');
    state.gameRunning = true;
    state.gameOver = false;
    document.getElementById('boss-hp-container').classList.add('hidden');
  });

  it('shows the container and fills the bar to the live boss hp %', () => {
    const boss = new Boss(50, 100, 100, 5);
    boss.hp = 25;
    boss.maxHp = 100;
    state.enemies.push(boss);

    updateHUD();

    expect(document.getElementById('boss-hp-container').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('boss-hp-bar').style.width).toBe('25%');
  });

  it('hides the container when no boss is alive', () => {
    updateHUD();
    expect(document.getElementById('boss-hp-container').classList.contains('hidden')).toBe(true);
  });

  it('tracks the surviving copy after a split boss dies', () => {
    const boss = new Boss(50, 100, 100, 15);
    boss.hp = 50;
    boss.maxHp = 100;
    const copy = new Boss(50, 300, 300, 15);
    copy.hp = 40;
    copy.maxHp = 40;
    state.enemies.push(boss, copy);

    boss.die();
    updateHUD();
    expect(document.getElementById('boss-hp-container').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('boss-hp-bar').style.width).toBe('100%');

    copy.die();
    updateHUD();
    expect(document.getElementById('boss-hp-container').classList.contains('hidden')).toBe(true);
  });
});

describe('B8: key-capture listener leak', () => {
  let panel;

  beforeEach(() => {
    panel = document.getElementById('key-bindings-panel');
    panel.style.display = 'none';
  });

  it('registers at most one document keydown listener and cleans up on close', () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const adds = () => addSpy.mock.calls.filter(c => c[0] === 'keydown').length;
    const removes = () => removeSpy.mock.calls.filter(c => c[0] === 'keydown').length;

    fireClick(document.getElementById('show-key-bindings'));
    const btns = document.querySelectorAll('.key-binding-btn');
    expect(btns.length).toBeGreaterThan(0);

    fireClick(btns[0]);
    expect(adds()).toBe(1);

    fireClick(btns[1]);
    expect(adds()).toBe(1);

    fireClick(document.getElementById('close-keys-btn'));
    expect(removes()).toBe(1);
    expect(adds() - removes()).toBe(0);

    fireClick(document.getElementById('show-key-bindings'));
    const btns2 = document.querySelectorAll('.key-binding-btn');
    fireClick(btns2[0]);
    expect(adds()).toBe(2);
    fireClick(document.getElementById('close-keys-btn'));
    expect(adds() - removes()).toBe(0);
  });

  it('removes its listeners after a key is captured', () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const adds = () => addSpy.mock.calls.filter(c => c[0] === 'keydown').length;
    const removes = () => removeSpy.mock.calls.filter(c => c[0] === 'keydown').length;

    fireClick(document.getElementById('show-key-bindings'));
    const btns = document.querySelectorAll('.key-binding-btn');
    fireClick(btns[0]);
    expect(adds()).toBe(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    expect(removes()).toBe(1);
    expect(adds() - removes()).toBe(0);
  });
});

describe('Dodge slow-mo: grayscale world pass', () => {
  it('wraps the world draw with a grayscale filter set/reset in gameLoop', () => {
    const src = readFileSync(`${process.cwd()}/js/main.js`, 'utf8');
    const grayscaleIdx = src.indexOf("ctx.filter = 'grayscale(1)'");
    const drawIdx = src.indexOf('    draw();');
    const noneIdx = src.indexOf("ctx.filter = 'none'");
    const flashIdx = src.indexOf('rgba(255,255,255,${state.flashAlpha})');

    expect(grayscaleIdx).toBeGreaterThan(-1);
    expect(grayscaleIdx).toBeLessThan(drawIdx);
    expect(drawIdx).toBeLessThan(noneIdx);
    expect(noneIdx).toBeLessThan(flashIdx);
  });

  it('gameLoop applies grayscale while dilation is active and restores the filter after the world pass', async () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const originalRaf = window.requestAnimationFrame;
    const filterHistory = [];
    let filterVal = 'none';
    const fakeCtx = {
      get filter() { return filterVal; },
      set filter(v) { filterVal = v; filterHistory.push(v); },
      fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
      font: '', textAlign: 'left', textBaseline: 'alphabetic',
      shadowBlur: 0, shadowColor: '', setLineDash() {},
      save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
      beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
      fillRect() {}, arc() {}, closePath() {}, fill() {},
      fillText() {}, strokeText() {},
      createRadialGradient() { return { addColorStop() {} }; },
    };
    let rafCallback = null;
    try {
      window.requestAnimationFrame = (cb) => { rafCallback = cb; return 0; };
      HTMLCanvasElement.prototype.getContext = () => fakeCtx;

      vi.resetModules();
      await import('../main.js');
      const { state: freshState } = await import('../state.js');
      expect(rafCallback).toBeTypeOf('function');

      freshState.perfectDodgeTimeDilation = 0.4;
      rafCallback(16);

      expect(fakeCtx.filter).toBe('none');
      expect(filterHistory[0]).toBe('grayscale(1)');
      expect(filterHistory[filterHistory.length - 1]).toBe('none');
    } finally {
      window.requestAnimationFrame = originalRaf;
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });
});
