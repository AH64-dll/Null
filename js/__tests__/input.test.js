import { describe, it, expect, beforeEach } from 'vitest';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { state } from '../state.js';
import { DEFAULT_KEYS } from '../../data/keys.js';
import '../main.js';

function resetState() {
  state.player = new Player('0');
  state.player.x = 500;
  state.player.y = 350;
  state.player.swordCooldown = 0;
  state.player.attackDuration = 0;
  state.player.bufferedSword = null;
  state.enemies = [];
  state.particles = [];
  state.floatingTexts = [];
  state.gameRunning = true;
  state.gameOver = false;
  state.paused = false;
  window.keys = {};
  // Restore bindings IN PLACE (window.keyBindings is the same object main.js
  // reads — reassigning it would orphan main.js's reference). Some tests rebind
  // keys; without this the mouse tests fail when shuffled after them.
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    window.keyBindings[action] = [...keys];
  }
}

function mouseDown(button) {
  const canvas = document.getElementById('gameCanvas');
  canvas.dispatchEvent(new MouseEvent('mousedown', { button }));
}

function mouseDownAt(button, x, y) {
  const canvas = document.getElementById('gameCanvas');
  canvas.dispatchEvent(new MouseEvent('mousedown', { button, clientX: x, clientY: y, bubbles: true }));
}

describe('mouse sword input (main.js mousedown handler)', () => {
  beforeEach(resetState);

  it('right-click (button 2) fires a sword swing', () => {
    mouseDown(2);
    expect(state.player.attackDuration).toBeGreaterThan(0);
    expect(state.player.swordCooldown).toBeGreaterThan(0);
  });

  it('middle-click (button 1) fires a sword swing', () => {
    mouseDown(1);
    expect(state.player.attackDuration).toBeGreaterThan(0);
  });

  it('left-click (button 0) does not swing (gun action only)', () => {
    mouseDown(0);
    expect(state.player.attackDuration).toBe(0);
  });

  it('right-click during sword cooldown sets bufferedSword', () => {
    state.player.swordCooldown = 0.3;
    mouseDown(2);
    expect(state.player.bufferedSword).toBeTruthy();
    expect(state.player.bufferedSword.angle).toBeTypeOf('number');
  });
});

describe('keyboard sword input', () => {
  beforeEach(resetState);

  it('rebound key x fires a sword swing via handleAction', () => {
    window.keyBindings.sword = ['x'];
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    expect(state.player.attackDuration).toBeGreaterThan(0);
  });
});

describe('3-step combo through mouse input', () => {
  beforeEach(() => {
    resetState();
    // The keyboard test above mutates the shared keyBindings object — restore
    // the mouse bindings so mousedown still fires the sword.
    window.keyBindings.sword = ['mouse3', 'mouse2'];
  });

  it('mashing right-click chains steps 1→2→3 then resets', () => {
    const p = state.player;
    state.enemies = [new Enemy(100, 560, 350, 'normal')];
    // aim right (client 600,350 → angle 0): step 1 hits the front enemy
    mouseDownAt(2, 600, 350);
    p.update(0.5);
    expect(p.comboStep).toBe(2);
    // step 2 is centered on the SAME aim: keep aiming at the enemy
    mouseDownAt(2, 600, 350);
    p.update(0.5);
    expect(p.comboStep).toBe(3);
    // step 3 is the 230° finisher — still centered on the aim
    mouseDownAt(2, 600, 350);
    p.update(0.5);
    expect(p.comboStep).toBe(1);
  });
});
