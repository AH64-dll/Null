// hooks.test.js — Task E: synchronous event bus (js/hooks.js).
// The bus must stay pure (no RNG, no Date.now, no state import) so that
// spliced emits are RNG-neutral and playtest determinism holds.
import { describe, it, expect, vi } from 'vitest';
import { hooks } from '../hooks.js';
import hooksSource from '../hooks.js?raw';

function freshBus() {
  hooks._l = {};
  return hooks;
}

describe('hooks bus (Task E)', () => {
  it('on/emit: a listener receives the emitted args in order', () => {
    freshBus();
    const fn = vi.fn();
    hooks.on('kill', fn);
    hooks.emit('kill', { id: 'tank' }, 42);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ id: 'tank' }, 42);
  });

  it('multiple listeners run in subscription order', () => {
    freshBus();
    const order = [];
    hooks.on('hit', () => order.push('a'));
    hooks.on('hit', () => order.push('b'));
    hooks.on('hit', () => order.push('c'));
    hooks.emit('hit', {}, 10);
    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('off removes the exact listener; others still fire', () => {
    freshBus();
    const a = vi.fn();
    const b = vi.fn();
    hooks.on('waveStart', a);
    hooks.on('waveStart', b);
    hooks.off('waveStart', a);
    hooks.emit('waveStart', 3);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('off with a never-subscribed fn or unknown event is safe', () => {
    freshBus();
    expect(() => hooks.off('kill', vi.fn())).not.toThrow();
    expect(() => hooks.off('never-heard-of', vi.fn())).not.toThrow();
  });

  it('unknown events emit as a no-op (no listeners, no throw)', () => {
    freshBus();
    expect(() => hooks.emit('no-such-event', 1, 2, 3)).not.toThrow();
  });

  it('events are independent: emitting one never touches another', () => {
    freshBus();
    const killFn = vi.fn();
    hooks.on('kill', killFn);
    hooks.emit('bossDefeat', {});
    expect(killFn).not.toHaveBeenCalled();
    hooks.emit('kill', {});
    expect(killFn).toHaveBeenCalledTimes(1);
  });

  it('each event name documented in the header is a first-class slot', () => {
    freshBus();
    const header = hooksSource;
    for (const ev of ['kill', 'hit', 'bossDefeat', 'waveStart', 'waveClear', 'pickup']) {
      expect(header).toMatch(new RegExp(`\\b${ev}\\b`));
      const fn = vi.fn();
      hooks.on(ev, fn);
      hooks.emit(ev, { ev });
      expect(fn).toHaveBeenCalledWith({ ev });
    }
  });

  it('is synchronous: listener side effects are visible immediately after emit', () => {
    freshBus();
    let seen = 0;
    hooks.on('pickup', () => { seen++; });
    hooks.emit('pickup', {});
    expect(seen).toBe(1);
  });

  it('module is pure: no RNG, no Date.now, no state import', () => {
    const src = hooksSource;
    expect(src).not.toMatch(/Math\.random|new\s+Date\b/);
    expect(src).not.toMatch(/from\s+['"]\.\/state\.js['"]/);
  });
});
