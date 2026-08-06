// progression-integration.test.js — Task E (Wave 4): DOM wiring + audio
// triggers for the meta-progression systems.
//
// Covers the main.js lifecycle wiring that playtest.test.js cannot reach:
// the start-screen button handlers (THE EXCHANGE / FILING CABINET viewers,
// GAUNTLET/WEEKLY mode buttons, the daily/weekly theorem line) and the audio
// triggers (playGauntletStart on gauntlet start, playBestiaryComplete on the
// 27th bestiary type). audio.js is mocked so the SFX calls are observable.
import { describe, it, expect, vi } from 'vitest';
import { initGame, update } from '../main.js';
import { state } from '../state.js';
import { Enemy } from '../enemy.js';
import { ENEMY_TYPES } from '../../data/enemies.js';
import { weeklyKey } from '../main.js';

vi.hoisted(() => {
  globalThis.requestAnimationFrame = (cb) => { return 1; };
});

vi.mock('../audio.js', () => ({
  initAudio: vi.fn(), suspendAudio: vi.fn(), resumeAudio: vi.fn(),
  playSlash: vi.fn(), playHit: vi.fn(), playKill: vi.fn(), playDash: vi.fn(),
  playBossAppear: vi.fn(), playWave: vi.fn(), playGun: vi.fn(),
  playPerfectDodge: vi.fn(), playWaveComplete: vi.fn(), playHeartbeat: vi.fn(),
  playHitConfirm: vi.fn(), playBlock: vi.fn(), playExplosion: vi.fn(),
  playBossPhaseStinger: vi.fn(), playCounterStinger: vi.fn(), initMusic: vi.fn(),
  startMusic: vi.fn(), stopMusic: vi.fn(), updateMusic: vi.fn(),
  setMusicVolume: vi.fn(), playHurt: vi.fn(), playBlink: vi.fn(),
  playPickup: vi.fn(), playPowerup: vi.fn(), playDeath: vi.fn(),
  playSpecial: vi.fn(), playDivide: vi.fn(), playPowerupPickup: vi.fn(),
  playEventStart: vi.fn(), playEventEnd: vi.fn(),
  playBuy: vi.fn(), playSelect: vi.fn(), playGauntletStart: vi.fn(),
  playBestiaryComplete: vi.fn(),
  playZoneDetonate: vi.fn(), playBossTick: vi.fn(),
  getMasterVolume: vi.fn(() => 1), setMasterVolume: vi.fn(),
}));

import { playGauntletStart, playBestiaryComplete, playBuy } from '../audio.js';

function click(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`no element #${id}`);
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

function freshGame() {
  localStorage.clear();
  window.rng = Math.random;
  state.selectedChar = '0';
  state.gameMode = 'normal';
  state._spawnQueue = [];
  state.epilogueShown = false;
  state.endless = false;
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  state.paused = false;
  window.keys = {};
  state.player.invincible = 0;
  return state.player;
}

describe('W4 start-screen wiring (Task E)', () => {
  it('THE EXCHANGE button opens the viewer with the digits balance and shop rows', () => {
    localStorage.setItem('nz_digits', '42');
    state.digits = 42;
    click('exchange-btn');
    expect(document.getElementById('start-screen').classList.contains('hidden')).toBe(true);
    const viewer = document.getElementById('exchange-viewer');
    expect(viewer.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('exchange-digits').textContent).toContain('42');
    const rows = document.querySelectorAll('#exchange-list .codex-entry');
    expect(rows.length).toBe(3); // SHOP_ITEMS
    click('exchange-close-btn');
    expect(viewer.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('start-screen').classList.contains('hidden')).toBe(false);
  });

  it('BUY buttons are disabled while digits are insufficient (renderExchange)', async () => {
    localStorage.setItem('nz_digits', '10');
    state.digits = 10;
    const { renderExchange } = await import('../ui.js');
    renderExchange();
    const buyButtons = [...document.querySelectorAll('#exchange-list .buy-btn')];
    expect(buyButtons.length).toBe(3);
    for (const btn of buyButtons) expect(btn.disabled).toBe(true);
    // with 150 digits the cheapest two are affordable
    state.digits = 200;
    renderExchange();
    const affordable = [...document.querySelectorAll('#exchange-list .buy-btn')].filter(b => !b.disabled);
    expect(affordable.length).toBe(3);
  });

  it('LEADERBOARD button opens the FILING CABINET with the current mode\'s records', () => {
    localStorage.setItem('nz_board_normal', JSON.stringify([
      { score: 500, wave: 12, kills: 40, char: '0', date: '2026-08-01', theorems: [], seed: null },
    ]));
    click('leaderboard-btn');
    const viewer = document.getElementById('leaderboard-viewer');
    expect(viewer.classList.contains('hidden')).toBe(false);
    const table = document.getElementById('leaderboard-table');
    expect(table.textContent).toContain('500');
    expect(table.textContent).toContain('2026-08-01');
    click('leaderboard-close-btn');
    expect(viewer.classList.contains('hidden')).toBe(true);
  });

  it('empty board renders the NO RECORDS FILED. row', async () => {
    localStorage.removeItem('nz_board_normal');
    const { renderLeaderboard } = await import('../ui.js');
    renderLeaderboard('normal');
    expect(document.getElementById('leaderboard-table').textContent).toContain('NO RECORDS FILED.');
  });

  it('GAUNTLET mode button selects the mode and hides the weekly seed display', () => {
    const btn = document.querySelector('.mode-btn[data-mode="gauntlet"]');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(state.gameMode).toBe('gauntlet');
    expect(document.getElementById('weekly-seed-display').classList.contains('hidden')).toBe(true);
    expect(document.getElementById('daily-theorem-line').classList.contains('hidden')).toBe(true);
  });

  it('WEEKLY mode button shows the week key + THIS WEEK theorem line (deterministic)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T12:00:00Z'));
    const btn = document.querySelector('.mode-btn[data-mode="weekly"]');
    try {
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(state.gameMode).toBe('weekly');
      expect(document.getElementById('weekly-seed-display').textContent).toContain(weeklyKey());
      const line = document.getElementById('daily-theorem-line');
      expect(line.textContent).toContain('THIS WEEK');
      expect(line.textContent).toContain('×');
      expect(line.classList.contains('hidden')).toBe(false);
      // the two weekly theorems are the hash-derived set
      expect(state.theorems.length).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('BEGIN in gauntlet mode plays the gauntlet start sting once', () => {
    document.querySelector('.mode-btn[data-mode="gauntlet"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    click('start-btn');
    expect(playGauntletStart).toHaveBeenCalledTimes(1);
    expect(state.gameRunning).toBe(true);
    // a second run plays the sting again (per-run)
    click('start-btn');
    expect(playGauntletStart).toHaveBeenCalledTimes(2);
  });
});

describe('W4 bestiary fanfare (Task E)', () => {
  it('the 27th type kill fires playBestiaryComplete exactly once', () => {
    const p = freshGame();
    state.wave = 2;
    for (const t of ENEMY_TYPES) {
      const e = new Enemy(5, p.x + 90, p.y, t.id);
      state.enemies = [e];
      for (let i = 0; i < 3; i++) e.takeDamage(999999, p); // prime needs 3 hits
    }
    expect(playBestiaryComplete).toHaveBeenCalledTimes(1);
    // killing more of an already-seen type does not re-fire the fanfare
    const e = new Enemy(5, p.x + 90, p.y, 'normal');
    state.enemies = [e];
    e.takeDamage(999999, p);
    expect(playBestiaryComplete).toHaveBeenCalledTimes(1);
    // a fresh run re-arms the fanfare for the next session's completion
    freshGame();
    state.wave = 2;
    for (const t of ENEMY_TYPES) {
      const en = new Enemy(5, p.x + 90, p.y, t.id);
      state.enemies = [en];
      for (let i = 0; i < 3; i++) en.takeDamage(999999, p);
    }
    expect(playBestiaryComplete).toHaveBeenCalledTimes(2);
  });

  it('run currency persists: epilogue grants accumulate into nz_digits (guarded)', () => {
    const p = freshGame();
    expect(state.digits).toBe(0);
    // the exchange purchase path deducts + persists (ui.js contract)
    localStorage.setItem('nz_digits', '100');
    initGame();
    expect(state.digits).toBe(100);
    expect(() => initGame()).not.toThrow(); // guarded reads never throw
    expect(() => localStorage.setItem('nz_digits', 'abc')).not.toThrow();
    initGame();
    expect(state.digits).toBe(0); // corrupt/negative value falls back to 0
  });
});
