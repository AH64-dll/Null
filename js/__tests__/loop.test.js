import { describe, it, expect } from 'vitest';
import { state } from '../state.js';
import { initGame, update, checkAchievements } from '../main.js';
import { showEpilogue } from '../ui.js';
import { Player } from '../player.js';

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
    expect(document.getElementById('final-build').textContent).toBe('—');
  });
});
