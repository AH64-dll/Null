import { describe, it, expect } from 'vitest';
import { state } from '../state.js';
import { initGame, update, checkAchievements } from '../main.js';
import { showEpilogue } from '../ui.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';

describe('game loop stability', () => {
  it('update() runs 120 frames without throwing (frame-1 crash)', () => {
    initGame();
    expect(() => {
      for (let i = 0; i < 120; i++) update(1 / 60);
    }).not.toThrow();
  });

  it('checkAchievements() never throws even mid-run', () => {
    initGame();
    state.player = new Player('0');
    state.kills = 10;
    expect(() => checkAchievements()).not.toThrow();
  });

  it('showEpilogue() does not throw and shows the game-over screen', () => {
    initGame();
    state.gameOver = true;
    state.score = 100;
    expect(() => showEpilogue()).not.toThrow();
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('final-score').textContent).toBe('100');
  });

  it('player death: death sequence runs, then the epilogue freezes the world', () => {
    initGame();
    document.getElementById('game-over').classList.add('hidden');
    const enemy = new Enemy(5, 300, 300, 'normal');
    state.enemies = [enemy];
    state.player.hp = 0;
    state.player.maxHp = 100;
    state.gameOver = true;

    update(1 / 60);
    // still inside the slow-mo sequence — epilogue not shown yet
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(true);

    update(2.0); // exceeds the 1.2s death sequence
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);
    expect(state.gameOver).toBe(true);

    // world is frozen behind the epilogue: no more enemy movement
    const x = enemy.x;
    const y = enemy.y;
    update(1 / 60);
    expect(enemy.x).toBe(x);
    expect(enemy.y).toBe(y);
  });

  it('restart button resets the run and hides the epilogue', () => {
    initGame();
    state.player.hp = 0;
    state.gameOver = true;
    update(2.0);
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);

    document.getElementById('restart-btn').dispatchEvent(new Event('click'));

    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(true);
    expect(state.gameOver).toBe(false);
    expect(state.enemies).toEqual([]);
    expect(state.player.hp).toBeGreaterThan(0);
    expect(() => update(1 / 60)).not.toThrow();
  });

  it('wave-25 win epilogue offers Continue Endless, which resumes the run', () => {
    initGame();
    state.gameMode = 'normal';
    state.wave = 25;
    state.waveState = 'active';
    state.waveSpawnCount = 99;
    state.maxEnemies = 99;
    state.bossActive = false;
    state.enemies = [];
    state.pickups = [];

    update(1 / 60);

    expect(state.gameOver).toBe(true);
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);
    // win epilogue -> continue button visible (hidden on death epilogues)
    expect(document.getElementById('continue-btn').classList.contains('hidden')).toBe(false);

    document.getElementById('continue-btn').dispatchEvent(new Event('click'));

    expect(state.gameMode).toBe('endless');
    expect(state.gameOver).toBe(false);
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(true);
    expect(() => update(1 / 60)).not.toThrow();
    // the run keeps going (rest state counts down toward wave 26)
    expect(state.waveState).toBe('rest');
    expect(state.waveTimer).toBeGreaterThan(0);
  });
});
