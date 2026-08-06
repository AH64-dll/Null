import { describe, it, expect, beforeEach } from 'vitest';
import { Player } from '../player.js';
import { state } from '../state.js';
import '../main.js';

describe('WASD Movement', () => {
  let player;

  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    window.keys = {};
    player = new Player('0');
    state.player = player;
    player.x = 500;
  });

  it('player moves up when W is pressed', () => {
    window.keys['w'] = true;
    const startY = player.y;
    player.update(0.016);
    expect(player.y).toBeLessThan(startY);
  });

  it('player moves down when S is pressed', () => {
    window.keys['s'] = true;
    const startY = player.y;
    player.update(0.016);
    expect(player.y).toBeGreaterThan(startY);
  });

  it('player moves left when A is pressed', () => {
    window.keys['a'] = true;
    const startX = player.x;
    player.update(0.016);
    expect(player.x).toBeLessThan(startX);
  });

  it('player moves right when D is pressed', () => {
    window.keys['d'] = true;
    const startX = player.x;
    player.update(0.016);
    expect(player.x).toBeGreaterThan(startX);
  });

  it('player does not move when no keys are pressed', () => {
    const startX = player.x;
    const startY = player.y;
    player.update(0.016);
    expect(player.x).toBe(startX);
    expect(player.y).toBe(startY);
  });

  it('player moves diagonally when W+D are pressed', () => {
    window.keys['w'] = true;
    window.keys['d'] = true;
    const startX = player.x;
    const startY = player.y;
    player.update(0.016);
    expect(player.x).toBeGreaterThan(startX);
    expect(player.y).toBeLessThan(startY);
  });

  it('player stops moving when key is released mid-frame', () => {
    window.keys['d'] = true;
    player.update(0.016);
    const afterPress = player.x;
    window.keys['d'] = false;
    player.update(0.016);
    expect(player.x).toBe(afterPress);
  });

  it('keydown event sets window.keys', () => {
    const e = new KeyboardEvent('keydown', { key: 'w' });
    document.dispatchEvent(e);
    expect(window.keys['w']).toBe(true);
  });

  it('keyup event clears window.keys', () => {
    const e = new KeyboardEvent('keydown', { key: 'a' });
    document.dispatchEvent(e);
    expect(window.keys['a']).toBe(true);
    const e2 = new KeyboardEvent('keyup', { key: 'a' });
    document.dispatchEvent(e2);
    expect(window.keys['a']).toBe(false);
  });

  it('real keydown event moves the player (full browser path)', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    const startX = player.x;
    player.update(0.016);
    expect(player.x).toBeLessThan(startX);
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'a' }));
  });

  it('real WASD events move diagonally (full browser path)', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }));
    const x0 = player.x, y0 = player.y;
    player.update(0.016);
    expect(player.x).toBeGreaterThan(x0);
    expect(player.y).toBeLessThan(y0);
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'd' }));
  });
});
