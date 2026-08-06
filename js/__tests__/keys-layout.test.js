import { describe, it, expect, beforeEach } from 'vitest';
import { KatanaPlayer, keyIsDown, CODE_ALIAS } from '../katana-player.js';
import { state } from '../state.js';
import '../main.js'; // registers real keydown/keyup listeners + keyBindings

function press(key, code) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true }));
}
function release(key, code) {
  document.dispatchEvent(new KeyboardEvent('keyup', { key, code, bubbles: true }));
}

describe('layout-independent input (physical WASD on any keyboard)', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.gameRunning = true;
    state.gameOver = false;
    window.keys = {};
    const p = new KatanaPlayer('0');
    state.player = p;
    p.burstCooldown = 0;
  });

  it('keydown records BOTH the letter id and the physical code id', () => {
    press('z', 'KeyW'); // AZERTY: physical W reports letter 'z'
    expect(window.keys['z']).toBe(true);
    expect(window.keys['keyw']).toBe(true);
    release('z', 'KeyW');
    expect(window.keys['keyw']).toBe(false);
  });

  it('keyIsDown accepts the physical id for a bound letter', () => {
    window.keys['keyw'] = true;
    expect(keyIsDown('w')).toBe(true);
    window.keys = {};
    expect(keyIsDown('w')).toBe(false);
  });

  it('CODE_ALIAS covers the letter keys + space + shift', () => {
    expect(CODE_ALIAS.w).toBe('keyw');
    expect(CODE_ALIAS[' ']).toBe('space');
    expect(CODE_ALIAS.shift).toEqual(['shiftleft', 'shiftright']);
  });

  it('AZERTY physical W (letter z, code KeyW) moves the player up', () => {
    const p = state.player;
    const y0 = p.y;
    press('z', 'KeyW');
    p.update(0.016);
    expect(p.y).toBeLessThan(y0);
    release('z', 'KeyW');
  });

  it('AZERTY physical A (letter q, code KeyA) moves the player left', () => {
    const p = state.player;
    const x0 = p.x;
    press('q', 'KeyA');
    p.update(0.016);
    expect(p.x).toBeLessThan(x0);
    release('q', 'KeyA');
  });

  it('QWERTY press still works exactly as before (letter w, code KeyW)', () => {
    const p = state.player;
    const y0 = p.y;
    press('w', 'KeyW');
    p.update(0.016);
    expect(p.y).toBeLessThan(y0);
    release('w', 'KeyW');
  });

  it('dash uses the physical shift position', () => {
    const p = state.player;
    const x0 = p.x;
    press('Shift', 'ShiftLeft');
    p.dash();
    p.update(0.016); // dash movement integrates in update()
    expect(p.x).not.toBe(x0);
    release('Shift', 'ShiftLeft');
  });

  it('physical Q (letter a on AZERTY) fires the special, not moveLeft', () => {
    const p = state.player;
    press('a', 'KeyQ'); // AZERTY: physical Q reports letter 'a'
    expect(p.burstWindup).toBeGreaterThan(0); // factorialBurst started
    release('a', 'KeyQ');
  });

  it('capture is cancelled by p (no stuck capture, no scrambled bindings)', () => {
    // open remap UI + click a binding button (capture starts)
    const list = document.createElement('div');
    list.id = 'key-bindings-list';
    document.body.appendChild(list);
    const btn = document.createElement('button');
    btn.className = 'key-binding-btn';
    btn.textContent = 'w';
    btn.dataset.action = 'moveUp';
    btn.dataset.idx = '0';
    list.appendChild(btn);
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // press p during capture: must CANCEL capture (previous behavior left it stuck)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP' }));
    // next keypress must reach the GAME handler (window.keys set), not be captured
    window.keys = {};
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW' }));
    expect(window.keys['w']).toBe(true);
    expect(window.keyBindings.moveUp).toContain('w'); // binding untouched
    document.body.removeChild(list);
  });
});
