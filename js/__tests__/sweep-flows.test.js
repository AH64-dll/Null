// sweep-flows.test.js — 2026-08-11 five-agent functional sweep
// (IntegrationTestWriter slice). Closes the player-visible UI/flow gaps the
// audit-fixes batch did not cover:
//   1. mode-selector buttons (gameMode + .selected + daily/weekly seed/theorem UI)
//   2. character-select open / pick / back flow
//   3. THE EXCHANGE purchases (Borrowed Zero deduct + OWNED re-render, disabled BUY)
//   4. Epitaph purchase → custom line in the death epilogue
//   5. key-bindings panel: open, rebind, persist (nz_keys_v2), reset, close
//   6. Continue Endless: mode switch, game-over hide, run advances past wave 25
//   7. 'q' Factorial Burst cooldown gate (windup → 8s cd → refire)
//   8. pickup collection effects (hp / medkit / sum / cplus / pic)
//   9. rest phase transitions + noRest theorem + wave-25 win
//  10. pause idempotence + blur-during-gameOver guard
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Stub rAF BEFORE main.js is imported so gameLoop never self-starts.
vi.hoisted(() => {
  globalThis.requestAnimationFrame = (cb) => { return 1; };
  // main.js wires these ids with safeAddListener at import time, but
  // setup.js does NOT stub them — without a DOM node the listeners never
  // install and the buttons dead-click in the suite (same class of bug the
  // pause ids had). Create them before main.js imports.
  for (const id of ['char-back-btn', 'codex-close-btn', 'achievements-close-btn']) {
    if (!document.getElementById(id)) {
      const el = document.createElement('div');
      el.id = id;
      document.body.appendChild(el);
    }
  }
});

import { initGame, update, continueEndless, weeklyKey, deriveDailyTheorems } from '../main.js';
import { KatanaPlayer } from '../katana-player.js';
import { state } from '../state.js';
import { Pickup } from '../powerups.js';
import { THEOREMS } from '../../data/theorems.js';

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

// The daily seed / display / _runSeed all route through the same local
// yyyy-mm-dd string — replicate it here so the DOM text can be compared.
function localDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Drive a wave-clear: the wave-clear check needs waveSpawnCount at the quota
// and an empty live roster (spawns would otherwise block it). The quota
// mirrors main.js update() — including the fibonacciHorde theorem override
// (FIB_SEQ has 16 entries; the daily derivation can include it).
const FIB_SEQ_16 = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987];
function forceWaveClear() {
  state.waveState = 'active';
  const fibHorde = state.theorems.includes('fibonacciHorde');
  const fibCount = FIB_SEQ_16[Math.max(0, Math.min(state.wave - 1, FIB_SEQ_16.length - 1))];
  state.waveSpawnCount = fibHorde ? fibCount : 4 + state.wave * 2;
  state.enemies = [];
  state.bossActive = false;
}

// ── 1. mode selector buttons ───────────────────────────────────────────────
describe('mode selector buttons (sweep #1)', () => {
  beforeEach(() => {
    localStorage.clear();
    window.rng = Math.random;
    state.gameMode = 'normal';
  });

  it('each .mode-btn sets gameMode and toggles the .selected class exclusively', () => {
    for (const mode of ['normal', 'endless', 'daily', 'gauntlet', 'weekly']) {
      const btn = document.querySelector(`.mode-btn[data-mode="${mode}"]`);
      expect(btn).toBeTruthy();
      btn.click();
      expect(state.gameMode).toBe(mode);
      expect(btn.classList.contains('selected')).toBe(true);
      document.querySelectorAll(`.mode-btn:not([data-mode="${mode}"])`).forEach(o => {
        expect(o.classList.contains('selected')).toBe(false);
      });
    }
  });

  it('DAILY shows the theorem line + seed display; the seed used by start matches', () => {
    const today = localDateString();
    document.querySelector('.mode-btn[data-mode="daily"]').click();
    expect(state.gameMode).toBe('daily');

    const line = document.getElementById('daily-theorem-line');
    expect(line.classList.contains('hidden')).toBe(false);
    expect(line.textContent).toContain('TODAY');
    // the displayed theorems are exactly the date-derived ones (by NAME)
    const derived = deriveDailyTheorems(today);
    expect(derived.length).toBe(2);
    for (const id of derived) {
      const t = THEOREMS.find(x => x.id === id);
      expect(t, `theorem ${id} known`).toBeTruthy();
      expect(line.textContent).toContain(t.name);
    }

    const seed = document.getElementById('daily-seed-display');
    expect(seed.classList.contains('hidden')).toBe(false);
    expect(seed.textContent).toBe(`Seed: ${today}`);

    // Parity with the seed START uses: the start button seeds the run from
    // dailyDateString() and initGame stamps _runSeed with it; the leaderboard
    // entry written at the win epilogue exposes that seed.
    document.getElementById('start-btn').click();
    state.wave = 25;
    forceWaveClear();
    update(1 / 60);
    const board = JSON.parse(localStorage.getItem('nz_board_daily'));
    expect(board.length).toBe(1);
    expect(board[0].seed).toBe(today);
    expect(board[0].wave).toBe(25);
  });

  it('WEEKLY shows its own seed line; non-daily/weekly modes hide the daily UI', () => {
    document.querySelector('.mode-btn[data-mode="daily"]').click();
    const line = document.getElementById('daily-theorem-line');
    const seed = document.getElementById('daily-seed-display');
    const week = document.getElementById('weekly-seed-display');
    expect(seed.classList.contains('hidden')).toBe(false);

    document.querySelector('.mode-btn[data-mode="weekly"]').click();
    expect(state.gameMode).toBe('weekly');
    expect(seed.classList.contains('hidden')).toBe(true); // daily line hidden
    expect(week.classList.contains('hidden')).toBe(false);
    expect(week.textContent).toBe(`Week: ${weeklyKey()}`);
    expect(line.classList.contains('hidden')).toBe(false);
    expect(line.textContent).toContain('THIS WEEK');

    document.querySelector('.mode-btn[data-mode="normal"]').click();
    expect(state.gameMode).toBe('normal');
    expect(seed.classList.contains('hidden')).toBe(true);
    expect(week.classList.contains('hidden')).toBe(true);
    expect(line.classList.contains('hidden')).toBe(true);
  });
});

// ── 2. character select flow ───────────────────────────────────────────────
describe('character select flow (sweep #2)', () => {
  it('choose-char-btn opens the select screen; a card click picks the char', () => {
    freshGame();
    state.bestWave = 5; // unlock '1' (wave5 gate) for the card click
    document.getElementById('choose-char-btn').click();
    const select = document.getElementById('character-select');
    expect(select.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('start-screen').classList.contains('hidden')).toBe(true);

    const card = document.querySelector('.char-card[data-char="1"]');
    expect(card).toBeTruthy();
    card.click();
    expect(state.selectedChar).toBe('1');
    // the re-render marks the picked card .selected
    expect(document.querySelector('.char-card[data-char="1"]').classList.contains('selected')).toBe(true);
    expect(document.querySelector('.char-card[data-char="0"]').classList.contains('selected')).toBe(false);
  });

  it('char-back-btn returns to the start screen', () => {
    freshGame();
    document.getElementById('choose-char-btn').click();
    document.getElementById('char-back-btn').click();
    expect(document.getElementById('character-select').classList.contains('hidden')).toBe(true);
    expect(document.getElementById('start-screen').classList.contains('hidden')).toBe(false);
  });
});

// ── 3. THE EXCHANGE purchases ──────────────────────────────────────────────
describe('THE EXCHANGE purchases (sweep #3)', () => {
  function openExchange(digits) {
    localStorage.clear();
    window.rng = Math.random;
    state.digits = digits;
    document.getElementById('exchange-btn').click();
  }

  it('buying Borrowed Zero sets the flag, deducts digits, and re-renders as OWNED', () => {
    openExchange(150);
    const buy = document.querySelector('.buy-btn[data-item="borrowedZero"]');
    expect(buy).toBeTruthy();
    expect(buy.disabled).toBe(false);
    buy.click();
    expect(localStorage.getItem('nz_borrowedZero')).toBe('1');
    expect(state.digits).toBe(0);
    // the purchase re-renders in place: no BUY button left, OWNED marker shown
    expect(document.querySelector('.buy-btn[data-item="borrowedZero"]')).toBeNull();
    expect(document.getElementById('exchange-list').textContent).toContain('OWNED');

    // a SECOND render (close + reopen) still shows OWNED — no double-charge path
    document.getElementById('exchange-close-btn').click();
    document.getElementById('exchange-btn').click();
    expect(document.querySelector('.buy-btn[data-item="borrowedZero"]')).toBeNull();
    expect(document.getElementById('exchange-list').textContent).toContain('OWNED');
    expect(state.digits).toBe(0);
  });

  it('insufficient digits disable every BUY button', () => {
    openExchange(10); // below every price (epitaph 25, pocketTheorem 100, borrowedZero 150)
    for (const item of ['borrowedZero', 'pocketTheorem', 'epitaph']) {
      const btn = document.querySelector(`.buy-btn[data-item="${item}"]`);
      expect(btn, `buy button for ${item}`).toBeTruthy();
      expect(btn.disabled, `buy button for ${item} disabled`).toBe(true);
    }
  });
});

// ── 4. Epitaph purchase → death-epilogue line ──────────────────────────────
describe('Epitaph purchase + epilogue line (sweep #4)', () => {
  it('buying the Epitaph grants the default line and the death epilogue shows it', () => {
    const p = freshGame();
    state.digits = 25;
    document.getElementById('exchange-btn').click();
    document.querySelector('.buy-btn[data-item="epitaph"]').click();
    const line = localStorage.getItem('nz_epitaph');
    expect(line).toBe('you were filed. the case remains open.');
    expect(state.digits).toBe(0);

    // close the shop, then die → the case file carries the custom line
    document.getElementById('exchange-close-btn').click();
    state.gameOver = true;
    p.hp = 0;
    update(1.21); // one call spans the 1.2s death sequence
    expect(state.epilogueShown).toBe(true);
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);
    const epi = document.getElementById('epilogue-epitaph');
    expect(epi.classList.contains('hidden')).toBe(false);
    expect(epi.textContent).toBe(line);
  });
});

// ── 5. key bindings panel ──────────────────────────────────────────────────
describe('key bindings panel (sweep #5)', () => {
  beforeEach(() => {
    localStorage.clear();
    window.rng = Math.random;
    // main.js refreshes the #ctrl-* readouts at rebind/reset time; the ids
    // are not in setup.js — create them so the reset path has targets.
    for (const id of ['ctrl-move', 'ctrl-special']) {
      if (!document.getElementById(id)) {
        const el = document.createElement('div');
        el.id = id;
        document.body.appendChild(el);
      }
    }
    // index.html keeps the panel display:none initially; the stub defaults to
    // '' (open) so the toggle would close instead of build (mirrors audit-fixes).
    document.getElementById('key-bindings-panel').style.display = 'none';
  });

  it('open → keyboard rebind persists → reset restores defaults + ctrl text → close', () => {
    document.getElementById('show-key-bindings').click();
    const panel = document.getElementById('key-bindings-panel');
    expect(panel.style.display).toBe('block');
    const buttons = document.querySelectorAll('.key-binding-btn');
    expect(buttons.length).toBeGreaterThan(0);

    // keyboard rebind: 'z' onto special
    const special = document.querySelector('.key-binding-btn[data-action="special"]');
    expect(special.textContent).toBe('Q');
    special.click();
    expect(special.textContent).toBe('Press a key...');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', bubbles: true }));
    expect(special.textContent).toBe('keyz');
    const saved = JSON.parse(localStorage.getItem('nz_keys_v2'));
    expect(saved.special[0]).toBe('keyz');

    // reset restores the DEFAULT bindings and the live ctrl-* readouts
    document.getElementById('reset-keys-btn').click();
    const after = JSON.parse(localStorage.getItem('nz_keys_v2'));
    expect(after.special).toEqual(['q']);
    expect(after.moveUp).toEqual(['w', 'arrowup']);
    expect(document.getElementById('ctrl-special').textContent).toBe('Q');
    expect(document.getElementById('ctrl-move').textContent).toBe('W A S D');

    // close hides the panel
    document.getElementById('close-keys-btn').click();
    expect(panel.style.display).toBe('none');
  });
});

// ── 6. Continue Endless ────────────────────────────────────────────────────
describe('Continue Endless (sweep #6)', () => {
  it('switches to endless, hides game-over, and the run advances past wave 25', () => {
    const p = freshGame();
    // reach the wave-25 win: clear wave 25 in normal mode
    state.wave = 25;
    forceWaveClear();
    update(1 / 60);
    expect(state.gameOver).toBe(true);
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('continue-btn').classList.contains('hidden')).toBe(false);

    continueEndless();
    expect(state.gameMode).toBe('endless');
    expect(state.endless).toBe(true);
    expect(state.gameOver).toBe(false);
    expect(state.paused).toBe(false);
    expect(state.epilogueShown).toBe(false);
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(true);

    // the rest phase chains into wave 26 and the run keeps going
    expect(state.wave).toBe(25);
    expect(state.waveState).toBe('rest');
    update(2.1); // restNeeded = 2s
    expect(state.wave).toBe(26);
    expect(state.waveState).toBe('active');
    expect(state.gameOver).toBe(false);
    expect(p.hp).toBeGreaterThan(0);
  });
});

// ── 7. 'q' Factorial Burst cooldown gate ───────────────────────────────────
describe("skill availability: 'q' Factorial Burst (sweep #7)", () => {
  function pressQ() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true }));
  }

  it('starts the windup, blocks a second activation, then fires on an 8s cooldown', () => {
    const p = freshGame();
    expect(p.burstCooldown).toBe(0);
    expect(p.burstWindup).toBe(0);

    pressQ(); // handleAction('special') → factorialBurst()
    expect(p.burstWindup).toBe(0.35); // windup armed (cooldown still 0)
    expect(p.burstCooldown).toBe(0);

    pressQ(); // blocked: a windup in progress must not re-arm
    expect(p.burstWindup).toBe(0.35);
    expect(p.burstCooldown).toBe(0);

    // the windup elapses → the burst FIRES and the 8s cooldown starts
    update(0.36);
    expect(p.burstWindup).toBe(0);
    expect(p.burstCooldown).toBe(8);

    pressQ(); // blocked by the cooldown gate
    expect(p.burstCooldown).toBe(8);
    expect(p.burstWindup).toBe(0);

    // cooldown decays with real dt; once elapsed the skill fires again
    state.waveState = 'rest'; // keep the long update quiet (no spawns)
    state.waveTimer = 0;
    update(8);
    expect(p.burstCooldown).toBe(0);

    pressQ();
    expect(p.burstWindup).toBe(0.35); // fires again
  });
});

// ── 8. pickup collection effects ───────────────────────────────────────────
describe('pickup collection effects (sweep #8)', () => {
  function dropAndTick(type, value) {
    const p = freshGame();
    const pk = new Pickup(p.x, p.y, type);
    if (value !== undefined) pk.value = value;
    state.pickups = [pk];
    update(1 / 60);
    return { p, pk };
  }

  it('hp pickup heals max(30, 15% maxHp)', () => {
    const p = freshGame();
    p.hp = 50;
    state.pickups = [new Pickup(p.x, p.y, 'hp')];
    update(1 / 60);
    const heal = Math.max(30, p.maxHp * 0.15);
    // natural regen (flat + maxHp-scaled term) also ticks this frame
    const regen = (KatanaPlayer.REGEN + p.maxHp * KatanaPlayer.REGEN_SLOPE) * (1 / 60) * 60;
    expect(p.hp).toBeCloseTo(50 + heal + regen, 5);
    expect(state.pickups).toHaveLength(0);
  });

  it('medkit heals 30% max HP (and is NOT consumed at full HP)', () => {
    const p = freshGame();
    p.hp = 50;
    state.pickups = [new Pickup(p.x, p.y, 'medkit')];
    update(1 / 60);
    const regen = (KatanaPlayer.REGEN + p.maxHp * KatanaPlayer.REGEN_SLOPE) * (1 / 60) * 60;
    expect(p.hp).toBeCloseTo(50 + p.maxHp * 0.3 + regen, 5);
    expect(state.pickups).toHaveLength(0);

    // full HP → medkit stays on the field
    p.hp = p.maxHp;
    const pk = new Pickup(p.x, p.y, 'medkit');
    state.pickups = [pk];
    update(1 / 60);
    expect(state.pickups).toHaveLength(1);
    expect(pk.alive).toBe(true);
  });

  it('sum pickup grants +10 value and vacuums loose value pickups (+5 each)', () => {
    const p = freshGame();
    p.value = 0;
    state.pickups = [
      new Pickup(p.x, p.y, 'sum'),
      new Pickup(p.x, p.y, 'value'),
      new Pickup(p.x, p.y, 'value'),
    ];
    update(1 / 60);
    expect(p.value).toBe(10 + 5 + 5);
    expect(state.pickups).toHaveLength(0);
    // the sum pickup itself awards +50; vacuumed pickups grant value, not score
    expect(state.score).toBe(50);
  });

  it('cplus pickup adds +20 max HP and heals 20', () => {
    const p = freshGame();
    const maxBefore = p.maxHp;
    p.hp = 50;
    state.pickups = [new Pickup(p.x, p.y, 'cplus')];
    update(1 / 60);
    // the regen tick runs BEFORE pickup collection → slope uses maxBefore
    const regen = (KatanaPlayer.REGEN + maxBefore * KatanaPlayer.REGEN_SLOPE) * (1 / 60) * 60;
    expect(p.maxHp).toBe(maxBefore + 20);
    expect(p.hp).toBeCloseTo(50 + 20 + regen, 5);
  });

  it('pic pickup arms the 8s π circumference buff', () => {
    const { p } = dropAndTick('pic');
    expect(p.piBuffTimer).toBe(8);
  });
});

// ── 9. rest phase + noRest theorem ─────────────────────────────────────────
describe('rest phase (sweep #9)', () => {
  it('a cleared wave enters the rest state and chains into the next wave', () => {
    freshGame();
    state.wave = 1;
    forceWaveClear();
    update(1 / 60);
    expect(state.waveState).toBe('rest');
    expect(state.waveTimer).toBe(0);
    // the standard 2s rest then chains into wave 2
    update(2.1);
    expect(state.wave).toBe(2);
    expect(state.waveState).toBe('active');
  });

  it('with noRest the rest duration collapses to 0 yet the wave-25 win still fires', () => {
    const p = freshGame();
    state.theorems = ['noRest'];
    state.wave = 25;
    forceWaveClear();
    update(1 / 60);
    // endWave with noRest: rest bar reads 0 and the timer is pre-armed
    expect(state.restDuration).toBe(0);
    expect(state.waveTimer).toBeGreaterThan(2);
    // the win epilogue still fires in the same frame (normal mode ends at 25)
    expect(state.gameOver).toBe(true);
    expect(state.epilogueShown).toBe(true);
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);
  });

  it('restCount increments when a wave clears into the rest phase', () => {
    freshGame();
    state.wave = 1;
    state.restCount = 0;
    forceWaveClear();
    update(1 / 60);
    expect(state.waveState).toBe('rest');
    expect(state.restCount).toBe(1);
  });
});

// ── 10. pause idempotence ──────────────────────────────────────────────────
describe('pause idempotence + gameOver blur guard (sweep #10)', () => {
  it('setPaused(true) twice stays paused and never double-hides the screen', () => {
    freshGame();
    window.dispatchEvent(new Event('blur')); // blur → setPaused(true)
    expect(state.paused).toBe(true);
    const ps = document.getElementById('pause-screen');
    expect(ps.classList.contains('hidden')).toBe(false);
    window.dispatchEvent(new Event('blur'));
    expect(state.paused).toBe(true);
    expect(ps.classList.contains('hidden')).toBe(false);
  });

  it('blur during gameOver does NOT pause (the run is over)', () => {
    freshGame();
    state.gameOver = true;
    // index.html starts the pause screen hidden; a blurred game-over must
    // leave it hidden (setPaused early-returns without touching it)
    const ps = document.getElementById('pause-screen');
    ps.classList.add('hidden');
    window.dispatchEvent(new Event('blur'));
    expect(state.paused).toBe(false);
    expect(ps.classList.contains('hidden')).toBe(true);
  });

  it('QUIT TO MENU restores the mode the start screen shows (endless-leak fix)', () => {
    // SystemsAudit 2026-08-11: continueEndless flips state.gameMode to
    // 'endless'; without a restore on quit, the next BEGIN silently ran
    // endless while the UI still showed NORMAL selected.
    freshGame();
    state.gameMode = 'endless';   // what continueEndless leaves behind
    state.endless = true;
    state.gameRunning = true;
    // the start screen always has one selected mode (normal pre-selected);
    // setup.js stubs mode buttons without the class — model reality.
    document.querySelector('.mode-btn[data-mode="normal"]').classList.add('selected');
    const ps = document.getElementById('pause-screen');
    ps.classList.remove('hidden');
    document.getElementById('btn-quit').click();
    expect(state.gameMode).toBe('normal'); // the selected mode button's mode
    expect(state.paused).toBe(false);
    expect(document.getElementById('start-screen').classList.contains('hidden')).toBe(false);
  });
});
