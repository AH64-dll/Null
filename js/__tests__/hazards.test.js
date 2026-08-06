import { describe, it, expect, beforeEach, vi } from 'vitest';
import { initHazards, updateHazards, drawHazards } from '../hazards.js';
import { state } from '../state.js';

// Stateful fake ctx (same contract as draw-state.test.js / boss.test.js):
// save/restore push a real stack so draw() balance is caught by depth
// assertions, and fillText can be spied on for the U5 countdown digits.
const fakeCtx = vi.hoisted(() => {
  const makeBase = () => [{ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 }];
  const ctx = {
    __stack: makeBase(),
    reset() { this.__stack = makeBase(); },
    get depth() { return this.__stack.length - 1; },
    get top() { return this.__stack[this.__stack.length - 1]; },
    get globalAlpha() { return this.top.alpha; },
    set globalAlpha(v) { this.top.alpha = v; },
    save() { this.__stack.push({ ...this.top }); },
    restore() { if (this.__stack.length > 1) this.__stack.pop(); },
    translate() {}, scale() {}, rotate() {}, beginPath() {}, arc() {}, fill() {},
    stroke() {}, fillRect() {}, strokeRect() {}, moveTo() {}, lineTo() {},
    setLineDash() {}, fillText() {}, strokeText() {}, quadraticCurveTo() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return ctx;
});

vi.mock('../canvas.js', () => ({ ctx: fakeCtx, W: 1000, H: 700 }));

// mulberry32 — same family as main.js's daily-seed srand and setup.js's
// window.rng, injected the same way playtest.test.js does.
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── gravityWells theorem (Task D) ──
// Drive the REAL updateHazards dispatcher with a seeded rng over 60s of
// gravity-well waves (15-19). Wells live 4s, so counting spawn events via
// length deltas is exact. state.theorems is a Task-B-declared array — the
// "no theorem" run leaves it undefined to exercise the defensive read.
describe('gravityWells theorem', () => {
  beforeEach(() => {
    initHazards();
    state.wave = 15;
    state.gravityWells = [];
    state.floatingTexts = [];
    state.theorems = undefined;
  });

  const simSpawns = (theorems, seed) => {
    const prevRng = window.rng;
    window.rng = mulberry32(seed);
    try {
      state.theorems = theorems;
      state.gravityWells = [];
      state.floatingTexts = [];
      initHazards();
      let spawns = 0;
      for (let i = 0; i < 60 / 0.016; i++) {
        const before = state.gravityWells.length;
        updateHazards(0.016);
        spawns += Math.max(0, state.gravityWells.length - before);
      }
      return spawns;
    } finally {
      window.rng = prevRng;
      state.theorems = undefined;
    }
  };

  it('baseline: wells spawn roughly every 5-7s without the theorem (seeded)', () => {
    expect(simSpawns(undefined, 42)).toBeGreaterThanOrEqual(8);
    expect(simSpawns(undefined, 42)).toBeLessThanOrEqual(13);
  });

  it('with the theorem, wells spawn ~4x more often (1.5-2.5s interval)', () => {
    const base = simSpawns(undefined, 42);
    const fast = simSpawns(['gravityWells'], 42);
    expect(fast).toBeGreaterThanOrEqual(base * 2.5);
    expect(fast).toBeGreaterThanOrEqual(22); // 60s at ~2s avg ≈ 29 wells
  });

  it('is deterministic: same seed and theorems → identical spawn counts', () => {
    expect(simSpawns(undefined, 1337)).toBe(simSpawns(undefined, 1337));
    expect(simSpawns(['gravityWells'], 1337)).toBe(simSpawns(['gravityWells'], 1337));
  });

  it('ignores the theorem for the other hazard types (pillars stay 3.5-5s)', () => {
    const prevRng = window.rng;
    window.rng = mulberry32(42);
    try {
      state.theorems = ['gravityWells'];
      state.wave = 5; // pillars window
      state.pillarZones = [];
      state.floatingTexts = [];
      initHazards();
      let spawns = 0;
      for (let i = 0; i < 60 / 0.016; i++) {
        const before = state.pillarZones.length;
        updateHazards(0.016);
        spawns += Math.max(0, state.pillarZones.length - before);
      }
      // 60s at ~4.25s avg ≈ 14 pillars — the gravityWells interval must not leak
      expect(spawns).toBeGreaterThanOrEqual(10);
      expect(spawns).toBeLessThanOrEqual(18);
    } finally {
      window.rng = prevRng;
      state.theorems = undefined;
      state.wave = 15;
    }
  });
});

// ── U5 telegraph countdown digits (W6) ──
// Captures every fillText call with the ctx state at draw time, so the
// countdown numerals (ceil of remaining seconds) are assertable per hazard.
const captureTexts = () => {
  const texts = [];
  const spy = vi.spyOn(fakeCtx, 'fillText').mockImplementation(function () {
    texts.push({ text: arguments[0], x: arguments[1], y: arguments[2] });
  });
  return { texts, spy };
};

describe('U5 telegraph countdown digits — hazards (W6)', () => {
  beforeEach(() => {
    initHazards();
    fakeCtx.reset();
  });

  it('collapsing pillars draw ceil(warning) at the zone center while warning', () => {
    state.wave = 5;
    state.pillarZones = [
      { x: 200, y: 200, radius: 45, warning: 0.8, life: 1.5, phase: 'warning' },
      { x: 700, y: 500, radius: 45, warning: 0.001, life: 1.5, phase: 'warning' },
    ];
    const { texts, spy } = captureTexts();
    drawHazards(fakeCtx);
    spy.mockRestore();
    const digits = texts.filter(t => /^\d$/.test(t.text));
    expect(digits.length).toBe(2);
    expect(digits.every(d => d.text === '1')).toBe(true); // ceil(0.8) = ceil(0.001) = 1
    expect(digits.some(d => d.x === 200 && d.y === 200)).toBe(true);
    expect(digits.some(d => d.x === 700 && d.y === 500)).toBe(true);
  });

  it('collapsed pillars draw no numeral', () => {
    state.wave = 5;
    state.pillarZones = [
      { x: 200, y: 200, radius: 45, warning: 0, life: 0.2, phase: 'collapse' },
    ];
    const { texts, spy } = captureTexts();
    drawHazards(fakeCtx);
    spy.mockRestore();
    expect(texts.filter(t => /^\d$/.test(t.text)).length).toBe(0);
  });

  it('binary grid draws ceil(_gridTimer) at the arena center until the reroll', () => {
    state.wave = 10;
    state.gridState = Array(8 * 6).fill(false);
    const readDigit = () => {
      fakeCtx.reset();
      const { texts, spy } = captureTexts();
      drawHazards(fakeCtx);
      spy.mockRestore();
      return texts.find(t => /^\d$/.test(t.text));
    };
    state._gridTimer = 2.3;
    expect(readDigit().text).toBe('3');
    state._gridTimer = 1.4;
    expect(readDigit().text).toBe('2');
    state._gridTimer = 0.7;
    expect(readDigit().text).toBe('1');
    state._gridTimer = 0.001;
    expect(readDigit().text).toBe('1');
    const last = readDigit();
    expect(last.x).toBe(500); // W/2
    expect(last.y).toBe(350); // H/2
  });

  it('arena contraction draws ceil(_arenaTimer) at the arena center', () => {
    state.wave = 20;
    state._arenaMargin = 0;
    const readDigit = () => {
      fakeCtx.reset();
      const { texts, spy } = captureTexts();
      drawHazards(fakeCtx);
      spy.mockRestore();
      return texts.find(t => /^\d$/.test(t.text));
    };
    state._arenaTimer = 8.4;
    expect(readDigit().text).toBe('9');
    state._arenaTimer = 7.2;
    expect(readDigit().text).toBe('8');
    state._arenaTimer = 0.4;
    expect(readDigit().text).toBe('1');
    state._arenaTimer = 0;
    expect(readDigit()).toBeUndefined(); // no numeral when the timer is idle
    state._arenaTimer = 6;
    const last = readDigit();
    expect(last.x).toBe(500);
    expect(last.y).toBe(350);
  });

  it('telegraph draws with the numerals stay ctx-balanced (all systems, wave 25)', () => {
    state.wave = 25;
    state.pillarZones = [{ x: 200, y: 200, radius: 45, warning: 0.5, life: 1.5, phase: 'warning' }];
    state.gridState = Array(8 * 6).fill(true);
    state.gravityWells = [{ x: 700, y: 500, radius: 80, life: 4, strength: 60, phase: 'warning', warning: 0.7 }];
    state._arenaMargin = 120;
    state._arenaTimer = 7.5;
    fakeCtx.reset();
    drawHazards(fakeCtx);
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.globalAlpha).toBe(1);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });
  });
});
