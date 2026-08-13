// Create canvas element needed by canvas.js
const canvas = document.createElement('canvas');
canvas.id = 'gameCanvas';
canvas.width = 1000;
canvas.height = 700;
document.body.appendChild(canvas);

// Canvas 2D ctx stub: happy-dom's getContext returns null, but W6 (Task E)
// renders its four draw-time VFX primitives (RunningSum/CommitFlash/
// WhiteoutWipe/PrimeFactorBurst) from main.js's draw() with a caller-owned
// clock — tests that verify that wiring must be able to CALL draw(). The
// Proxy returns a callable no-op stub for ANY method/read and stores writes,
// so every existing draw path (gradients, fonts, transforms…) runs without
// throwing. valueOf/toString/toPrimitive return primitives so comparisons
// like flushCtxDepth's `c.__nzDepth > 0` degrade to 0 instead of throwing.
// No test asserts on ctx state.
const _ctxStub = new Proxy(function () {}, {
  get(_t, prop) {
    if (typeof prop !== 'string') {
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === Symbol.toStringTag) return 'CanvasRenderingContext2D';
      return undefined;
    }
    if (prop in _t) return _t[prop]; // stored writes shadow the generic stub
    if (prop === 'valueOf') return () => 0;
    if (prop === 'toString') return () => '[ctx stub]';
    return _ctxStub;
  },
  set(_t, prop, v) { _t[prop] = v; return true; },
  apply() { return _ctxStub; },
});
if (!HTMLCanvasElement.prototype.getContext.call(canvas, '2d')) {
  HTMLCanvasElement.prototype.getContext = () => _ctxStub;
}

// Seed the gameplay RNG for every test file. utils.js rng() falls back to
// Math.random() when window.rng is unset, and several code paths consume rng
// (enemy anomaly rolls at wave>=5, spawn positions, drop rolls) — unseeded
// tests were nondeterministic (e.g. a fraction enemy randomly rolling the
// 'recursive' anomaly spawned an extra _spawnQueue child ~2.5% of the time).
// Tests that need a specific seed reassign window.rng themselves (playtest).
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
window.rng = mulberry32(1);

// Mock AudioContext
window.AudioContext = function() {
  const ctx = {
    state: 'running',
    suspend() { ctx.state = 'suspended'; },
    resume() { ctx.state = 'running'; },
    createOscillator: () => ({
      type: '',
      frequency: { setValueAtTime: () => {} },
      connect: () => {},
      start: () => {},
      stop: () => {},
    }),
    createGain: () => ({
      gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => {},
    }),
    destination: {},
    currentTime: 0,
  };
  window.__lastAudioCtx = ctx;
  return ctx;
};
window.webkitAudioContext = window.AudioContext;

// Mock localStorage
const store = {};
window.localStorage = {
  getItem: (key) => store[key] ?? null,
  setItem: (key, val) => { store[key] = String(val); },
  removeItem: (key) => { delete store[key]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); },
};

// UI elements needed during imports
['start-screen', 'game-over', 'choice-screen', 'accessibility-toggle', 'high-contrast-toggle'].forEach(id => {
  const el = document.createElement('div');
  el.id = id;
  el.className = 'hidden';
  document.body.appendChild(el);
});

['hud', 'player-info', 'hp-bar-container', 'hp-bar', 'value-bar-container', 'value-bar',
 'buff-indicators', 'operator-indicator', 'relic-tray',
 'player-value', 'wave-display', 'enemy-count', 'player-hp', 'score',
 'final-score', 'final-value', 'final-kills', 'final-wave',
 'hud-enemies-left',
 'high-score', 'epilogue-text', 'choice-header', 'choice-cards', 'best-wave-display',
 'character-cards', 'codex-entries', 'achievement-list',
 'daily-seed-display', 'achievements-viewer', 'character-select',
 'codex-viewer',
  'boss-nameplate', 'boss-nameplate-symbol', 'boss-nameplate-name',
  'boss-hp-container', 'boss-hp-bar',
  'key-bindings-panel', 'key-bindings-list', 'show-key-bindings',
  'close-keys-btn', 'reset-keys-btn',
  'hud-wave', 'hud-score', 'hud-kills',
  'volume-slider', 'continue-btn', 'restart-btn',
  // Pause screen (QA audit 2026-08-11): RESUME / RESTART RUN / QUIT TO MENU
  // wire through safeAddListener at main.js import time — the ids must exist
  // in the test DOM so the handlers install (critic QACritic 2026-08-11).
  'pause-screen', 'resume-btn', 'btn-restart', 'btn-quit',
  'start-btn', 'choose-char-btn', 'codex-btn', 'achievements-btn',
  // W4 (Task E): THE EXCHANGE / FILING CABINET / theorems / bestiary / epilogue
  'exchange-viewer', 'exchange-digits', 'exchange-list', 'exchange-close-btn',
  'exchange-btn', 'leaderboard-viewer', 'leaderboard-table', 'leaderboard-close-btn',
  'leaderboard-btn', 'daily-theorem-line', 'weekly-seed-display',
  'theorem-panel', 'theorem-slot-display', 'theorem-cards', 'bestiary-entries',
  'epilogue-digits', 'epilogue-epitaph'
].forEach(id => {
  const el = document.createElement('div');
  el.id = id;
  document.body.appendChild(el);
});

// Mode buttons (W4 Task E): main.js binds document.querySelectorAll('.mode-btn')
// at import time — they must exist before any test imports main.js so the
// GAUNTLET/WEEKLY/DAILY selection wiring is live.
['normal', 'endless', 'daily', 'gauntlet', 'weekly'].forEach(mode => {
  const btn = document.createElement('button');
  btn.className = 'mode-btn';
  btn.dataset.mode = mode;
  document.body.appendChild(btn);
});

document.querySelector('.achievement-count') || (() => {
  const el = document.createElement('div');
  el.className = 'achievement-count';
  document.body.appendChild(el);
})();

// W4 (Task E): global test hygiene — theorem state must never leak between
// tests. Several theorem tests (Task A's enemy/wave/enemy-utils suites) set
// state.theorems and rely on their neighbors resetting it; in shuffled order
// a leaked theorem (e.g. zeroPickups' +10% HP, division's +1 split, noRest's
// restDuration 0) silently corrupts unrelated assertions. The game itself
// always resolves theorems from persistence/mode at initGame, so a reset
// after every test is the correct contract.
import { afterEach } from 'vitest';
import { state } from '../state.js';
afterEach(async () => {
  state.theorems = [];
  state.modifiers = [];
  state.eventType = null;
  state.eventHistory = [];
  state.scoreMult = 1;
  state.restDuration = 2;
  state.gameMode = 'normal';
  state.wave = 0;
  state.waveState = 'idle';
  state.bossActive = false;
  // Entity arrays: a prior test's _spawnQueue drains into state.enemies on
  // the next update — a wave-clear/win check would then see live enemies and
  // block. Reset to the state.js defaults so every test starts clean.
  state.enemies = [];
  state._spawnQueue = [];
  state.pickups = [];
  state.powerups = [];
  state.projectiles = [];
  state.particles = [];
  state.floatingTexts = [];
  state.spawnTimer = 0;
  state.waveTimer = 0;
  state.waveSpawnCount = 0;
  // Win/death epilogue tests leave the module-level run-flow flags set
  // (main.js resetEpilogueFlow); without this, the next update() early-returns.
  // Only loaded in workers that already import main.js (state._mainLoaded
  // marker) — importing it elsewhere would register main.js's kill hooks and
  // change rng-sensitive assertions in unrelated modules' tests.
  if (state._mainLoaded) {
    const { resetEpilogueFlow } = await import('../main.js');
    resetEpilogueFlow();
  }
});
