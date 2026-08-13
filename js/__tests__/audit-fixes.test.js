// audit-fixes.test.js — 2026-08-11 four-agent improvement pass (QA/commercial
// audit + design audit + tech audit).
//
// Locks in the new observable contracts from the audit wave:
//   - Borrowed Zero (The Exchange purchase) actually grants +10 value to
//     character '0' at run start (was a purchased no-op — flag written, never
//     read).
//   - restDuration resets to 2 per run (a prior noRest/gauntlet wave leaked
//     its 0/8 into the next run — rest bar div-by-zero after noRest).
//   - takeDamage clamps any single hit to 50% of max HP (no one-shots from
//     full health — 2 hits to reach 0, 3rd hit kills; was 60% = 2-hit death)
//     while still killing from low HP.
//   - window blur auto-pauses a live run (players died while Alt-Tabbed).
//   - the endless spawner never exceeds MAX_ENEMIES_HARD_CAP on screen, and
//     the wave quota is unchanged by the cap.
//   - the accessibility toggles persist their choice.
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Stub rAF BEFORE main.js is imported so gameLoop never self-starts.
vi.hoisted(() => {
  globalThis.requestAnimationFrame = (cb) => { return 1; };
});

import { initGame, update } from '../main.js';
import { KatanaPlayer } from '../katana-player.js';
import { state } from '../state.js';
import { Enemy } from '../enemy.js';
import { MAX_ENEMIES_HARD_CAP } from '../enemy-utils.js';

function freshGame(char = '0') {
  localStorage.clear();
  window.rng = Math.random;
  state.selectedChar = char;
  state.gameMode = 'normal';
  initGame();
  state.gameRunning = true;
  state.paused = false;
  state.gameOver = false;
  return state.player;
}

describe('Borrowed Zero purchase actually grants (QA audit C2)', () => {
  it('grants +10 start value to character 0 when the flag is set', () => {
    localStorage.clear();
    localStorage.setItem('nz_borrowedZero', '1');
    state.selectedChar = '0';
    initGame();
    expect(state.player.value).toBe(10);
  });

  it('does not grant to characters the purchase was not made for', () => {
    localStorage.clear();
    localStorage.setItem('nz_borrowedZero', '1');
    state.selectedChar = '1'; // One's own startValue is 10 — untouched
    initGame();
    expect(state.player.value).toBe(10);
  });

  it('grants nothing without the flag (privacy mode = no purchase)', () => {
    localStorage.clear();
    state.selectedChar = '0';
    initGame();
    expect(state.player.value).toBe(0);
  });
});

describe('restDuration resets per run (tech audit #1)', () => {
  it('initGame restores the standard 2s rest after a noRest-style run', () => {
    const p = freshGame();
    state.restDuration = 0; // leaked value from a previous noRest run
    initGame();
    expect(state.restDuration).toBe(2);
  });
});

describe('takeDamage anti-one-shot clamp (design audit C1)', () => {
  it('a full-HP player survives a 9999 hit, taking exactly 50% max HP', () => {
    const p = freshGame();
    p.maxHp = 100;
    p.hp = 100;
    p.invincible = 0;
    p.dashTimer = 0;
    p.takeDamage(9999);
    expect(p.hp).toBe(50);
    expect(state.gameOver).toBe(false);
  });

  it('small hits are applied unchanged', () => {
    const p = freshGame();
    p.maxHp = 100;
    p.hp = 100;
    p.invincible = 0;
    p.dashTimer = 0;
    p.takeDamage(10);
    expect(p.hp).toBe(90);
  });

  it('a big hit from LOW hp still kills — the clamp only rescues from full', () => {
    const p = freshGame();
    p.maxHp = 100;
    p.hp = 1;
    p.invincible = 0;
    p.dashTimer = 0;
    p.takeDamage(9999);
    expect(p.hp).toBe(0);
    expect(state.gameOver).toBe(true);
  });
});

describe('auto-pause on focus loss (QA audit C1)', () => {
  it('window blur pauses a live run and shows the pause screen', () => {
    const p = freshGame();
    expect(state.paused).toBe(false);
    window.dispatchEvent(new Event('blur'));
    expect(state.paused).toBe(true);
  });

  it('blur does not pause while the run is not live', () => {
    const p = freshGame();
    state.gameRunning = false;
    window.dispatchEvent(new Event('blur'));
    expect(state.paused).toBe(false);
  });

  it('Escape resumes a blurred run through the shared pause control', () => {
    const p = freshGame();
    window.dispatchEvent(new Event('blur'));
    expect(state.paused).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(state.paused).toBe(false);
  });
});

describe('endless spawner on-screen cap (tech audit #2)', () => {
  it('never spawns past MAX_ENEMIES_HARD_CAP on screen, quota untouched', () => {
    const p = freshGame();
    state.wave = 40;
    state.waveState = 'active';
    state.spawnTimer = 0;
    state.waveSpawnCount = 0;
    state.maxEnemies = 4 + 40 * 2; // 84 — the uncapped quota at wave 40
    state.enemies = Array.from({ length: MAX_ENEMIES_HARD_CAP }, () => new Enemy(10, 0, 0, 'normal'));
    update(1 / 60, 1 / 60);
    expect(state.enemies.length).toBe(MAX_ENEMIES_HARD_CAP);
    expect(state.maxEnemies).toBe(84);
  });
});

describe('accessibility toggles persist (QA audit #10)', () => {
  it('the reduce-motion toggle change is saved under the V2 key', () => {
    const toggle = document.getElementById('accessibility-toggle');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    expect(localStorage.getItem('nz_reduceMotionV2')).toBe('1');
    expect(localStorage.getItem('nz_reduceMotion')).toBeNull(); // legacy key never written
    expect(state.accessibilityMode).toBe(true);
  });

  it('the high-contrast toggle change is saved under the V2 key', () => {
    const toggle = document.getElementById('high-contrast-toggle');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    expect(localStorage.getItem('nz_highContrastV2')).toBe('1');
    expect(localStorage.getItem('nz_highContrast')).toBeNull();
    expect(state.highContrast).toBe(true);
  });
});

// Pause flow wiring (critic QACritic 2026-08-11: the RESUME/RESTART/QUIT
// handlers had zero coverage — setup.js lacked the pause ids, so the
// handlers never installed in the suite). These defend the full loop:
// blur → pause, RESUME unpauses, RESTART RUN begins a fresh run in place,
// QUIT TO MENU tears down to the start screen with HUD hidden.
describe('pause flow: blur, RESUME, RESTART RUN, QUIT TO MENU (QA audit #4)', () => {
  beforeEach(() => {
    localStorage.clear();
    window.rng = Math.random;
    initGame();
    state.gameRunning = true;
    state.gameOver = false;
    state.paused = false;
  });

  it('window blur pauses a live run (and not a stopped one)', () => {
    window.dispatchEvent(new Event('blur'));
    expect(state.paused).toBe(true);
    const ps = document.getElementById('pause-screen');
    expect(ps.classList.contains('hidden')).toBe(false);

    state.paused = false;
    ps.classList.add('hidden');
    state.gameRunning = false;
    window.dispatchEvent(new Event('blur'));
    expect(state.paused).toBe(false);
  });

  it('RESUME unpauses and Escape pauses again', () => {
    window.dispatchEvent(new Event('blur'));
    expect(state.paused).toBe(true);
    document.getElementById('resume-btn').click();
    expect(state.paused).toBe(false);
    expect(document.getElementById('pause-screen').classList.contains('hidden')).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(state.paused).toBe(true);
  });

  it('RESTART RUN begins a fresh run in place (tracks reset, no reload)', () => {
    state.wave = 9;
    state.score = 500;
    state.kills = 42;
    state.restCount = 9;
    window.dispatchEvent(new Event('blur'));
    document.getElementById('btn-restart').click();
    expect(state.paused).toBe(false);
    expect(document.getElementById('pause-screen').classList.contains('hidden')).toBe(true);
    // pre-first-wave state: the run is fresh (update() advances it to wave 1)
    expect(state.wave).toBe(0);
    expect(state.score).toBe(0);
    expect(state.restCount).toBe(0);
    expect(state.gameRunning).toBe(true);
    expect(document.getElementById('start-screen').classList.contains('hidden')).toBe(true);
  });

  it('QUIT TO MENU tears down to the start screen with HUD hidden', () => {
    state.wave = 3;
    window.dispatchEvent(new Event('blur'));
    document.getElementById('btn-quit').click();
    expect(state.paused).toBe(false);
    expect(state.gameRunning).toBe(false);
    expect(document.getElementById('start-screen').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('hud').classList.contains('hidden')).toBe(true);
    expect(document.getElementById('pause-screen').classList.contains('hidden')).toBe(true);
  });
});

// Key-rebind second click (critic QACritic 2026-08-11): a KEYBOARD bind must
// not leave the captureDone swallow flag on the button — else the next manual
// rebind click on it is silently eaten. The mouse path still sets the flag
// (its own completion click must be swallowed).
describe('key rebind: second click starts a fresh capture (QA audit #5)', () => {
  function bindKeyNow(btn, key, code) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true }));
    void btn;
  }

  it('a keyboard bind leaves the button clickable again', () => {
    // index.html keeps the panel display:none initially; the stub defaults to
    // '' (open) so the toggle would close instead of build (mirrors ui.test
    // B8's beforeEach).
    document.getElementById('key-bindings-panel').style.display = 'none';
    document.getElementById('show-key-bindings').click();
    const btn = document.querySelector('.key-binding-btn');
    expect(btn).toBeTruthy();
    const originalText = btn.textContent;
    btn.click(); // capture starts
    expect(btn.textContent).toBe('Press a key...');
    bindKeyNow(btn, 'z', 'KeyZ');
    expect(btn.textContent).toBe('keyz');
    // the keyboard path must not leave the mouse-path swallow flag behind
    expect(btn.dataset.captureDone).toBeUndefined();
    // the second manual click must NOT be swallowed by a stale flag
    btn.click();
    expect(btn.textContent).toBe('Press a key...');
    // restore the original binding while capture is still active, then close
    if (originalText.startsWith('mouse')) {
      btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: parseInt(originalText.slice(5), 10) - 1 }));
    } else {
      const letter = originalText.replace(/^key/, '');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: letter, code: 'Key' + letter.toUpperCase(), bubbles: true }));
    }
    // restored — display format is either the canonical bindKey or the
    // uppercased label (both mean the original binding is back)
    if (originalText.startsWith('mouse')) {
      expect(['mouse1', 'M1', 'mouse2', 'M2', 'mouse3', 'M3'].includes(btn.textContent)).toBe(true);
    } else {
      expect(['keyw', 'W'].includes(btn.textContent)).toBe(true);
    }
    document.getElementById('close-keys-btn').click();
  });
});