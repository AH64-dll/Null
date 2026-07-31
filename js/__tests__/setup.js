// Create canvas element needed by canvas.js
const canvas = document.createElement('canvas');
canvas.id = 'gameCanvas';
canvas.width = 1000;
canvas.height = 700;
document.body.appendChild(canvas);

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
['start-screen', 'game-over', 'choice-screen', 'accessibility-toggle'].forEach(id => {
  const el = document.createElement('div');
  el.id = id;
  el.className = 'hidden';
  document.body.appendChild(el);
});

['hud', 'player-info', 'hp-bar-container', 'hp-bar', 'value-bar-container', 'value-bar',
 'buff-indicators', 'operator-indicator', 'relic-tray',
 'player-value', 'wave-display', 'enemy-count', 'player-hp', 'score',
 'final-score', 'final-value', 'final-kills', 'final-wave', 'final-build',
 'high-score', 'epilogue-text', 'choice-header', 'choice-cards', 'best-wave-display',
 'character-cards', 'codex-entries', 'achievement-list',
 'daily-seed-display', 'achievements-viewer', 'character-select',
 'codex-viewer',
 'boss-nameplate', 'boss-nameplate-symbol', 'boss-nameplate-name',
 'boss-hp-container', 'boss-hp-bar',
 'key-bindings-panel', 'key-bindings-list', 'show-key-bindings',
 'close-keys-btn', 'reset-keys-btn'
].forEach(id => {
  const el = document.createElement('div');
  el.id = id;
  document.body.appendChild(el);
});
document.querySelector('.achievement-count') || (() => {
  const el = document.createElement('div');
  el.className = 'achievement-count';
  document.body.appendChild(el);
})();
