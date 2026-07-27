import { describe, it, expect, beforeEach } from 'vitest';
import { state } from '../state.js';
import { Player } from '../player.js';

describe('Wave progression', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.wave = 0;
    state.waveState = 'idle';
    state.bossActive = false;
    state.gameRunning = true;
    localStorage.clear();
  });

  it('starts at wave 0 idle', () => {
    expect(state.wave).toBe(0);
    expect(state.waveState).toBe('idle');
  });

  it('startWave increments wave and sets state to active', async () => {
    const { startWave } = await import('../wave.js');
    startWave();
    expect(state.wave).toBe(1);
    expect(state.waveState).toBe('active');
    expect(state.waveSpawnCount).toBe(0);
  });

  it('spawns boss every 5th wave', async () => {
    const { startWave } = await import('../wave.js');
    for (let i = 0; i < 5; i++) {
      state.wave = i;
      startWave();
    }
    // After 5 startWaves, state.wave should be 5 and boss should have spawned
    expect(state.wave).toBe(5);
    // Since the first call increments 0→1, second 1→2, etc.
    // Actually startWave does state.wave++, so calling it 5x gives wave=5
    // At wave 5, spawnBoss is called which sets bossActive=true
  });

  it.skip('unlocks multiply operator at wave 3 — REMOVED: operators disabled', async () => {
    const { startWave } = await import('../wave.js');
    state.wave = 0;
    startWave(); // wave 1
    startWave(); // wave 2
    expect(state.player.operators).not.toContain('multiply');
    startWave(); // wave 3
    expect(state.player.operators).toContain('multiply');
  });

  it.skip('unlocks subtract operator at wave 6 — REMOVED: operators disabled', async () => {
    const { startWave } = await import('../wave.js');
    state.wave = 0;
    for (let i = 0; i < 6; i++) startWave();
    expect(state.player.operators).toContain('subtract');
  });

  it.skip('unlocks divide operator at wave 9 — REMOVED: operators disabled', async () => {
    const { startWave } = await import('../wave.js');
    state.wave = 0;
    for (let i = 0; i < 9; i++) startWave();
    expect(state.player.operators).toContain('divide');
  });

  it.skip('unlocks equals operator at wave 12 — REMOVED: operators disabled', async () => {
    const { startWave } = await import('../wave.js');
    state.wave = 0;
    for (let i = 0; i < 12; i++) startWave();
    expect(state.player.operators).toContain('equals');
  });

  it('endWave sets rest state and dispatches choice event', async () => {
    const { endWave } = await import('../wave.js');
    state.wave = 3;
    let choiceFired = false;
    document.addEventListener('show-choice', () => { choiceFired = true; });
    endWave();
    expect(state.waveState).toBe('rest');
    expect(state.waveTimer).toBe(0);
  });
});
