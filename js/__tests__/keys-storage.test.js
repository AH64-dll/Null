import { describe, it, expect, beforeEach, vi } from 'vitest';

function press(key) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key }));
}
function release(key) {
  document.dispatchEvent(new KeyboardEvent('keyup', { key }));
}

const GOOD = {
  moveUp: ['w', 'arrowup'],
  moveDown: ['s', 'arrowdown'],
  moveLeft: ['a', 'arrowleft'],
  moveRight: ['d', 'arrowright'],
  gun: ['mouse1'],
  sword: ['mouse3', 'mouse2'],
  dash: ['shift'],
  blink: [' '],
};

async function freshLoad(storage) {
  vi.resetModules();
  localStorage.clear();
  if (storage) localStorage.setItem('nz_keys_v2', JSON.stringify(storage));
  const [{ initGame }, { state }] = await Promise.all([
    import('../main.js'),
    import('../state.js'),
  ]);
  initGame();
  state.enemies = [];
  state.particles = [];
  const p = state.player;
  p.x = 500;
  p.y = 400;
  return p;
}

describe('key binding storage — WASD safety on load', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('defaults: WASD moves with no stored bindings', async () => {
    const p = await freshLoad(null);
    press('a');
    const startX = p.x;
    p.update(0.016);
    expect(p.x).toBeLessThan(startX);
    release('a');
  });

  it('empty movement array in storage does not kill the key (regression)', async () => {
    const p = await freshLoad({ ...GOOD, moveLeft: [] });
    press('a');
    const startX = p.x;
    p.update(0.016);
    expect(p.x).toBeLessThan(startX);
    release('a');
  });

  it('non-string entries in a stored movement binding fall back to defaults', async () => {
    const p = await freshLoad({ ...GOOD, moveUp: ['w', 42] });
    press('w');
    const startY = p.y;
    p.update(0.016);
    expect(p.y).toBeLessThan(startY);
    release('w');
  });

  it('corrupt JSON in storage falls back to defaults', async () => {
    localStorage.setItem('nz_keys_v2', '{oops');
    const p = await freshLoad(null);
    localStorage.setItem('nz_keys_v2', '{oops');
    press('d');
    const startX = p.x;
    p.update(0.016);
    expect(p.x).toBeGreaterThan(startX);
    release('d');
  });

  it('partial storage object still provides defaults for missing actions', async () => {
    const p = await freshLoad({ moveRight: ['d', 'arrowright'], dash: ['shift'] });
    press('w');
    const startY = p.y;
    p.update(0.016);
    expect(p.y).toBeLessThan(startY);
    release('w');
  });

  it('valid stored rebind (arrows for movement) is preserved', async () => {
    const p = await freshLoad({
      ...GOOD,
      moveLeft: ['arrowleft'],
      moveRight: ['arrowright'],
      moveUp: ['arrowup'],
      moveDown: ['arrowdown'],
    });
    press('arrowright');
    const startX = p.x;
    p.update(0.016);
    expect(p.x).toBeGreaterThan(startX);
    release('arrowright');
  });
});
