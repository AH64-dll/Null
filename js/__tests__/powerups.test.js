import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Powerup, Pickup } from '../powerups.js';
import { state } from '../state.js';

vi.mock('../canvas.js', () => {
  const ctx = {
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    rotate: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
    stroke: vi.fn(), fillRect: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    setLineDash: vi.fn(), fillText: vi.fn(), strokeText: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    font: '', textAlign: 'center', textBaseline: 'middle', fillStyle: '#000',
    strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, shadowBlur: 0, shadowColor: '',
  };
  return { ctx, W: 1000, H: 700 };
});

describe('Powerup', () => {
  beforeEach(() => { window.rng = () => 0.5; });
  afterEach(() => { window.rng = undefined; });

  it('grants an 8-second buff (was 5s)', () => {
    const p = new Powerup(100, 100, 'dmg');
    expect(p.duration).toBe(8);
    expect(p.type).toBe('dmg');
  });

  it('supports all three buff types', () => {
    expect(new Powerup(0, 0, 'speed').duration).toBe(8);
    expect(new Powerup(0, 0, 'shield').duration).toBe(8);
  });

  it('decays and despawns on its 6s lifetime', () => {
    const p = new Powerup(100, 100, 'dmg');
    expect(p.alive).toBe(true);
    expect(p.life).toBe(6);
    p.update(5.9);
    expect(p.alive).toBe(true);
    p.update(0.2);
    expect(p.alive).toBe(false);
  });

  it('does not reference player state during update', () => {
    const prev = state.player;
    state.player = undefined;
    const p = new Powerup(100, 100, 'shield');
    p.update(1);
    expect(p.alive).toBe(true);
    state.player = prev;
  });
});

describe('Wave-2 powerup types', () => {
  beforeEach(() => { window.rng = () => 0.5; });
  afterEach(() => { window.rng = undefined; });

  it('supports all 6 new timed types with duration 8', () => {
    for (const t of ['int', 'x10', 'root', 'divField', 'limit', 'partial']) {
      const p = new Powerup(0, 0, t);
      expect(p.type).toBe(t);
      expect(p.duration).toBe(8);
      expect(p.alive).toBe(true);
    }
  });

  it('supports the 3 new pickup types', () => {
    for (const t of ['sum', 'cplus', 'pic']) {
      const p = new Pickup(0, 0, t);
      expect(p.type).toBe(t);
      expect(p.alive).toBe(true);
    }
  });

  it('draws the right glyph for each timed powerup type', async () => {
    const canvasMod = await import('../canvas.js');
    const icons = { int: '∫', x10: '×10', root: '√', divField: '÷', limit: 'lim', partial: '∂' };
    for (const [t, icon] of Object.entries(icons)) {
      const p = new Powerup(100, 100, t);
      p.bob = 0;
      p.draw();
      const text = canvasMod.ctx.fillText.mock.calls.at(-1);
      expect(text[0]).toBe(icon);
    }
  });

  it('draws the right glyph for each wave-2 pickup type', async () => {
    const canvasMod = await import('../canvas.js');
    const icons = { sum: '∑', cplus: '+C', pic: 'π' };
    for (const [t, icon] of Object.entries(icons)) {
      const p = new Pickup(100, 100, t);
      p.bob = 0;
      p.draw();
      const text = canvasMod.ctx.fillText.mock.calls.at(-1);
      expect(text[0]).toBe(icon);
    }
  });

  it('existing types keep their icons (dmg/speed/shield, hp/medkit)', async () => {
    const canvasMod = await import('../canvas.js');
    expect((() => { const p = new Powerup(100, 100, 'dmg'); p.bob = 0; p.draw(); return canvasMod.ctx.fillText.mock.calls.at(-1)[0]; })()).toBe('×');
    expect((() => { const p = new Powerup(100, 100, 'shield'); p.bob = 0; p.draw(); return canvasMod.ctx.fillText.mock.calls.at(-1)[0]; })()).toBe('⊡');
    expect((() => { const p = new Pickup(100, 100, 'hp'); p.bob = 0; p.draw(); return canvasMod.ctx.fillText.mock.calls.at(-1)[0]; })()).toBe('+');
  });
});
