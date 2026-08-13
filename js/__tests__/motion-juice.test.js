// motion-juice.test.js — GoSlowmo (2026-08-11) regression coverage for the
// "slow motion disappeared" report.
//
// Evidence from the investigation (vs HEAD d438bd1):
//   - The motion MECHANISM is byte-identical to HEAD: gameLoop's hitstop
//     freeze, perfect-dodge dilation (worldDt ×0.2), and the death-sequence
//     dt ×0.3 are all unchanged and gated identically on
//     state.accessibilityMode.
//   - The regression is the first-generation a11y persistence added on top:
//     the current build wrote nz_reduceMotion / nz_highContrast on toggle
//     and RESTORED them at boot, so a stored reduce-motion '1' silently
//     flipped accessibilityMode ON on EVERY load — hitstop skipped, worldDt
//     full speed, death white-out zeroed. HEAD's toggle was session-only,
//     so a reload always restored juice.
//   - Fix: rename the persisted keys (nz_reduceMotionV2 /
//     nz_highContrastV2), keep the explicit checkbox as their only writer,
//     and migrate the first-generation keys at boot: reduce-motion legacy
//     '1' is DROPPED (old saves must not vendor-disable motion — the
//     reported complaint is the evidence the stale value mismatches intent),
//     while high-contrast legacy '1' is PRESERVED via rename-in-place (it
//     is not a motion effect, so nothing is vendored and a genuine contrast
//     preference is honored). The reduce-motion feature itself is untouched.
//
// These tests drive FRESH main.js module instances (vi.resetModules +
// dynamic import) because the boot restore runs at module scope and the
// gameLoop is only reachable through its captured rAF callback.

import { describe, it, expect, vi, afterEach } from 'vitest';

const ORIG_RAF = window.requestAnimationFrame;

// Capture the rAF callback main.js registers at import (gameLoop), returning
// a frame(t) function that drives one loop iteration with wall-clock t.
function installRafCapture() {
  let cb = null;
  window.requestAnimationFrame = (fn) => { cb = fn; return 0; };
  return (t) => cb(t);
}

// Fresh main.js + state instances. The caller MUST use the returned
// freshState (NOT any statically imported state — different module instance).
async function freshMain() {
  const frame = installRafCapture();
  vi.resetModules();
  await import('../main.js');
  const { state } = await import('../state.js');
  return { state, frame };
}

afterEach(() => {
  window.requestAnimationFrame = ORIG_RAF;
  try { localStorage.clear(); } catch (e) { /* privacy mode */ }
  document.getElementById('accessibility-toggle').checked = false;
  document.getElementById('high-contrast-toggle').checked = false;
});

describe('gameLoop hitstop freeze (default state has juice)', () => {
  it('freezes the world (gameTime frozen) while hitstop is live, then resumes', async () => {
    const { state, frame } = await freshMain();
    const { Player } = await import('../player.js');
    state.player = new Player('0');
    state.gameRunning = true;
    state.paused = false;
    state.gameOver = false;
    state.hitstop = 0.5;

    frame(16); // rawDt 0.016 — hitstop gate → dt = 0
    expect(state.hitstop).toBeCloseTo(0.484, 5); // decremented by rawDt
    expect(state.gameTime).toBe(0);              // world frozen

    frame(33);
    frame(50);
    expect(state.gameTime).toBe(0);              // still inside the freeze
    expect(state.hitstop).toBeGreaterThan(0);
  });

  it('reduce-motion ON: no freeze, hitstop zeroed, world runs full speed', async () => {
    const { state, frame } = await freshMain();
    const { Player } = await import('../player.js');
    state.player = new Player('0');
    state.accessibilityMode = true; // reduce-motion gate
    state.gameRunning = true;
    state.paused = false;
    state.gameOver = false;
    state.hitstop = 0.5;

    frame(16); // gate skipped; camera.update zeroes hitstop
    expect(state.hitstop).toBe(0);
    const g0 = state.gameTime;

    frame(33);
    frame(50);
    expect(state.gameTime).toBeGreaterThan(g0); // full-speed world
    expect(state.gameTime).toBeCloseTo(0.05, 3); // 0.016 + 0.017 + 0.017
  });
});

describe('perfect-dodge dilation (default state has juice)', () => {
  it('slows the world to ~0.2x while dilation is live', async () => {
    const { state, frame } = await freshMain();
    const { Player } = await import('../player.js');
    state.player = new Player('0');
    state.gameRunning = true;
    state.paused = false;
    state.gameOver = false;
    state.perfectDodgeTimeDilation = 0.4;

    // rawDt clamps at 0.05, so drive ≤50ms steps: 0.016 + 3×0.05 wall
    frame(16);
    frame(66);
    frame(116);
    frame(166); // dilation left 0.234, still > 0

    // gameTime advanced at worldDt = dt × 0.2 = 0.016×0.2 + 3×0.05×0.2
    expect(state.gameTime).toBeCloseTo(0.0332, 4);
    expect(state.perfectDodgeTimeDilation).toBeCloseTo(0.234, 3);
  });

  it('reduce-motion ON: dilation field decays but the world runs full speed', async () => {
    const { state, frame } = await freshMain();
    const { Player } = await import('../player.js');
    state.player = new Player('0');
    state.accessibilityMode = true;
    state.gameRunning = true;
    state.paused = false;
    state.gameOver = false;
    state.perfectDodgeTimeDilation = 0.4;

    frame(16);
    frame(66);
    frame(116);
    frame(166);

    // worldDt = dt (no slow-mo under reduce-motion): 0.016 + 3×0.05 = 0.166
    expect(state.gameTime).toBeCloseTo(0.166, 3);
  });
});

describe('death sequence slow-mo (dt × 0.3)', () => {
  it('scales world dt to 0.3x while gameTime keeps its own clock', async () => {
    const { state, frame } = await freshMain();
    const mod = await import('../main.js');
    const { Player } = await import('../player.js');
    state.player = new Player('0'); // update() steps the player every frame
    state.gameRunning = true;
    state.gameOver = true; // death sequence active
    state.combo = 5;
    state.comboTimer = 1.0;

    mod.update(1 / 60); // frame 1: death seq inits (timer 1.2, flash 0.7, hitstop 0.12)
    mod.update(1 / 60);
    mod.update(1 / 60);

    // gameTime ticks at the FULL passed dt (top of update, before dt *= 0.3)
    expect(state.gameTime).toBeCloseTo(0.05, 5);
    // world-clock consumers get 0.3x: 3 × (1/60 × 0.3) = 0.015
    expect(state.comboTimer).toBeCloseTo(0.985, 5);
    // death juice present: white-out flash + freeze are queued
    expect(state.flashAlpha).toBeCloseTo(0.7, 5);
  });
});

describe('a11y persistence migration (legacy keys must not vendor-disable motion)', () => {
  it('legacy nz_reduceMotion=1 is dropped at boot (old save must not vendor-disable motion); legacy nz_highContrast=1 is preserved via rename-in-place', async () => {
    localStorage.setItem('nz_reduceMotion', '1');
    localStorage.setItem('nz_highContrast', '1');

    const { state } = await freshMain(); // module scope = boot

    expect(state.accessibilityMode).toBe(false); // juice restored — complaint fixed
    expect(localStorage.getItem('nz_reduceMotion')).toBeNull(); // legacy dropped
    expect(localStorage.getItem('nz_reduceMotionV2')).toBeNull(); // no write from migration
    expect(document.getElementById('accessibility-toggle').checked).toBe(false);
    expect(state.highContrast).toBe(true); // genuine contrast preference carried into the V2 key
    expect(localStorage.getItem('nz_highContrast')).toBeNull();
    expect(localStorage.getItem('nz_highContrastV2')).toBe('1');
    expect(document.getElementById('high-contrast-toggle').checked).toBe(true);
  });

  it('the V2 keys still restore at boot (explicit enable persists — feature preserved)', async () => {
    localStorage.setItem('nz_reduceMotionV2', '1');
    localStorage.setItem('nz_highContrastV2', '1');

    const { state } = await freshMain();

    expect(state.accessibilityMode).toBe(true);
    expect(state.highContrast).toBe(true);
    expect(document.getElementById('accessibility-toggle').checked).toBe(true);
    expect(document.getElementById('high-contrast-toggle').checked).toBe(true);
  });

  it('toggle → V2 key → fresh boot round-trips the choice', async () => {
    const { state } = await freshMain();
    const toggle = document.getElementById('accessibility-toggle');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));

    expect(state.accessibilityMode).toBe(true);
    expect(localStorage.getItem('nz_reduceMotionV2')).toBe('1');
    expect(localStorage.getItem('nz_reduceMotion')).toBeNull();

    // second boot (fresh module instance) restores from the V2 key
    vi.resetModules();
    await import('../main.js');
    const { state: secondBoot } = await import('../state.js');
    expect(secondBoot.accessibilityMode).toBe(true);
    expect(document.getElementById('accessibility-toggle').checked).toBe(true);
  });
});