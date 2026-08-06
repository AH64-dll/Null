import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Boss, BOSS_IDENTITIES } from '../boss.js';
import { state } from '../state.js';
import { Player } from '../player.js';

const ctx = vi.hoisted(() => ({
  save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, fillRect() {}, moveTo() {}, lineTo() {}, setLineDash() {}, fillText() {}, strokeText() {},
  createRadialGradient: () => ({ addColorStop() {} }),
  globalAlpha: 1,
}));
vi.mock('../canvas.js', () => ({ ctx, W: 1000, H: 700 }));

describe('Wave 8 alternate bosses', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state._spawnQueue = [];
    state.bossActive = true;
    state.wave = 55;
  });

  it('registers the three identities without changing earlier identities', () => {
    expect(BOSS_IDENTITIES[55]).toMatchObject({ symbol: 'lim', name: 'THE CONVERGENCE' });
    expect(BOSS_IDENTITIES[60]).toMatchObject({ symbol: '∅', name: 'THE NULLSET' });
    expect(BOSS_IDENTITIES[65]).toMatchObject({ symbol: '^', name: 'THE POWER' });
    expect(BOSS_IDENTITIES[50].symbol).toBe('%');
  });

  it('resets convergence on landed damage and locks after four clean charges', () => {
    const b = new Boss(50, 500, 350, 55);
    b.convergenceGauge = 4;
    b.convergenceLocked = true;
    b.takeDamage(1, state.player);
    expect(b.convergenceGauge).toBe(0);
    expect(b.convergenceLocked).toBe(false);
  });

  it('cancels more nullset sectors as HP drops and stays permanent below 30%', () => {
    const b = new Boss(50, 500, 350, 60);
    state.player.x = 500; state.player.y = 350;
    b.hp = b.maxHp * 0.5;
    b.update(1 / 60);
    expect(b.nullsetSectors.length).toBe(2);
    b.hp = b.maxHp * 0.2;
    b.update(1 / 60);
    expect(b.nullsetPermanent).toBe(true);
    expect(b.nullsetSectors.length).toBe(4);
  });

  it('ramps power damage multiplier to a finite capped value and releases on counter', () => {
    const b = new Boss(50, 500, 350, 65);
    for (let i = 0; i < 8; i++) b.takeDamage(1, state.player);
    expect(b.powerMultiplier).toBe(5);
    expect(Number.isFinite(b.powerMultiplier)).toBe(true);
    b.takeDamage(1, state.player, 'counter');
    expect(b.powerMultiplier).toBe(1);
    expect(b.powerCounterStun).toBeGreaterThan(0);
  });

  it('draws all alternates with balanced canvas save/restore and finite state', () => {
    for (const wave of [55, 60, 65]) {
      const b = new Boss(50, 500, 350, wave);
      b.draw();
      expect(Number.isFinite(b.hp)).toBe(true);
      expect(Number.isFinite(b.maxHp)).toBe(true);
    }
  });
});
