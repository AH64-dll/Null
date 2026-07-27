// NULL — The Number Zero (built deployment bundle)
// All game logic in a single file for file:// protocol compatibility

// === js/canvas.js ===
const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const W = 1000, H = 700;

if (canvas) {
  canvas.width = W;
  canvas.height = H;
}



// === js/camera.js ===

const Camera = {
  update(dt) {
    if (state.accessibilityMode) {
      state.screenShake = 0;
      state.cameraZoom = 0;
      state.flashAlpha = 0;
      return;
    }
    if (state.screenShake > 0) {
      state.screenShakeX = (Math.random() - 0.5) * state.screenShake * 2;
      state.screenShakeY = (Math.random() - 0.5) * state.screenShake * 2;
      state.screenShake *= 0.85;
      if (state.screenShake < 0.1) state.screenShake = 0;
    } else {
      state.screenShakeX = 0;
      state.screenShakeY = 0;
    }
    if (state.cameraZoom > 0) {
      state.cameraZoom *= 0.9;
      if (state.cameraZoom < 0.001) state.cameraZoom = 0;
    }
    if (state.flashAlpha > 0) {
      state.flashAlpha *= 0.9;
      if (state.flashAlpha < 0.01) state.flashAlpha = 0;
    }
  },
  apply(ctx) {
    ctx.save();
    ctx.translate(state.screenShakeX || 0, state.screenShakeY || 0);
    if (state.cameraZoom) {
      const cx = 500, cy = 350;
      ctx.translate(cx, cy);
      ctx.scale(1 + state.cameraZoom, 1 + state.cameraZoom);
      ctx.translate(-cx, -cy);
    }
    if (state.flashAlpha > 0) {
      ctx.fillStyle = `rgba(255,255,255,${state.flashAlpha})`;
      ctx.fillRect(0, 0, W, H);
    }
  },
  reset(ctx) {
    ctx.restore();
  }
};


// === js/utils.js ===
function rng() { return window.rng ? window.rng() : Math.random(); }
function rand(min, max) { return rng() * (max - min) + min; }
function randInt(min, max) { return Math.floor(rand(min, max + 1)); }
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

// Diminishing-returns curve for player.value in combat-facing reads.
// Raw value still climbs unbounded for score/flavor; only power under the
// hood follows this law so the early-game snowball is capped.
function effectiveValue(v) {
  return v <= 100 ? v : 100 + (v - 100) * 0.5;
}


// === js/state.js ===
const state = {
  player: null,
  enemies: [],
  projectiles: [],
  particles: [],
  floatingTexts: [],
  pickups: [],
  powerups: [],
  mathSymbols: [],
  clone: null,
  score: 0,
  kills: 0,
  gameTime: 0,
  combo: 0,
  comboTimer: 0,
  comboMilestones: new Set(),
  announcedMilestones: new Set(),
  cameraZoom: 0,
  screenShake: 0,
  screenShakeX: 0,
  screenShakeY: 0,
  hitstop: 0,
  perfectDodgeTimeDilation: 0,
  flashAlpha: 0,
  vignetteAlpha: 0,
  wave: 0,
  waveTimer: 0,
  waveState: 'idle',
  bossActive: false,
  bossesDefeated: 0,
  waveSpawnCount: 0,
  spawnTimer: 0,
  difficulty: 1,
  maxEnemies: 5,
  gameRunning: false,
  gameOver: false,
  paused: false,
  parryCount: 0,
  selectedChar: '0',
  gameMode: 'normal',
  restDuration: 6,
  highScore: 0,
  bestWave: parseInt(localStorage.getItem('nzBestWave') || '0'),
  specializationChoiceActive: false,
  _pendingSpec: null,
  fragmentsPickedUp: null,
  unlockedAchievements: null,
  accessibilityMode: false,
  restCount: 0,
  takenChoices: new Set(),
  textScale: 1
};


// === js/audio.js ===
let audioCtx = null;
const activeVoices = [];
const MAX_VOICES = 16;

function initAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

function playTone(freq, duration, type, volume) {
  try {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    while (activeVoices.length >= MAX_VOICES) {
      const oldest = activeVoices.shift();
      try {
        oldest.oscillator.disconnect();
        oldest.gain.disconnect();
      } catch (e) { /* already disconnected */ }
    }

    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(volume || 0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);

    const entry = { oscillator: osc, gain };
    activeVoices.push(entry);

    osc.onended = () => {
      const idx = activeVoices.indexOf(entry);
      if (idx >= 0) activeVoices.splice(idx, 1);
    };
  } catch(e) {}
}

function playSlash() { playTone(800, 0.06, 'square', 0.04); playTone(1200, 0.04, 'sawtooth', 0.02); }
function playHit() { playTone(200, 0.1, 'square', 0.06); }
function playKill(value) {
  const comboBoost = state ? Math.min((state.combo || 0) * 0.02, 0.5) : 0;
  const baseFreq = 400 + Math.min((value || 0) * 2, 800) + comboBoost * 200;
  playTone(baseFreq, 0.08, 'square', 0.05);
  setTimeout(() => playTone(baseFreq * 1.5, 0.1, 'sine', 0.04), 50);
}
function playDash() { playTone(300, 0.15, 'sawtooth', 0.03); playTone(150, 0.2, 'sine', 0.02); }
function playMilestone() { playTone(523, 0.12, 'sine', 0.06); setTimeout(() => playTone(659, 0.12, 'sine', 0.06), 100); setTimeout(() => playTone(784, 0.2, 'sine', 0.06), 200); }
function playBossAppear() { playTone(110, 0.3, 'sawtooth', 0.08); setTimeout(() => playTone(220, 0.3, 'sawtooth', 0.06), 150); setTimeout(() => playTone(440, 0.4, 'sine', 0.05), 300); }
function playWave() { playTone(440, 0.1, 'sine', 0.04); setTimeout(() => playTone(660, 0.15, 'sine', 0.04), 80); }
function playOperatorAdd() { playTone(800, 0.06, 'sine', 0.04); setTimeout(() => playTone(1000, 0.04, 'sine', 0.02), 30); }
function playOperatorSub() { playTone(200, 0.1, 'sawtooth', 0.05); }
function playOperatorMul() { playTone(400, 0.08, 'triangle', 0.04); setTimeout(() => playTone(600, 0.06, 'triangle', 0.03), 40); }
function playOperatorDiv() { playTone(300, 0.06, 'square', 0.05); setTimeout(() => playTone(150, 0.08, 'sawtooth', 0.03), 30); }
function playGun() { playTone(950, 0.04, 'sawtooth', 0.04); playTone(450, 0.05, 'square', 0.03); }
function playPerfectDodge() { playTone(1200, 0.2, 'sine', 0.08); setTimeout(() => playTone(600, 0.3, 'sine', 0.06), 80); }
function playOperatorEq() { playTone(600, 0.08, 'sine', 0.05); setTimeout(() => playTone(900, 0.06, 'square', 0.03), 40); }
function playCounter() { playTone(150, 0.25, 'sawtooth', 0.09); setTimeout(() => playTone(880, 0.15, 'square', 0.07), 50); }

function playWaveComplete() {
  playTone(523, 0.1, 'sine', 0.05);
  setTimeout(() => playTone(659, 0.1, 'sine', 0.05), 100);
  setTimeout(() => playTone(784, 0.15, 'sine', 0.06), 200);
  setTimeout(() => playTone(1047, 0.25, 'sine', 0.04), 300);
}

function playHeartbeat() {
  playTone(50, 0.15, 'sine', 0.12);
  setTimeout(() => playTone(45, 0.12, 'sine', 0.08), 180);
}

function playHitConfirm(weight = 1) {
  const freq = 200 - weight * 50;
  playTone(freq, 0.08, 'square', 0.08 * weight);
  playTone(freq * 0.5, 0.06, 'sine', 0.04 * weight);
}

function playBlock() {
  playTone(800, 0.05, 'square', 0.06);
  playTone(600, 0.08, 'sawtooth', 0.03);
}

function playExplosion() {
  playTone(80, 0.3, 'sawtooth', 0.15);
  playTone(40, 0.5, 'sine', 0.1);
}

function playBossPhaseStinger() {
  playTone(440, 0.15, 'square', 0.1);
  setTimeout(() => playTone(880, 0.2, 'square', 0.12), 150);
  setTimeout(() => playTone(1320, 0.3, 'square', 0.08), 300);
}

function playCounterStinger() {
  playTone(1200, 0.05, 'square', 0.12);
  playTone(800, 0.08, 'sawtooth', 0.08);
  playTone(1600, 0.1, 'sine', 0.06);
}

// ── Background music system ──
const MUSIC = {
  track1: null,
  track2: null,
  activeTrack: 0,
  volume: 0.25,
  crossfading: false,
  crossfadeProgress: 0,
  crossfadeFrom: 0,
  crossfadeTo: 0,
  crossfadeDur: 2.0,
};

function initMusic() {
  if (MUSIC.track1) return;
  MUSIC.track1 = new Audio('music/Vector Bloom.mp3');
  MUSIC.track2 = new Audio('music/Vector Bloom(1).mp3');
  MUSIC.track1.loop = true;
  MUSIC.track2.loop = true;
  MUSIC.track1.volume = 0;
  MUSIC.track2.volume = 0;
  MUSIC.track1.preload = 'auto';
  MUSIC.track2.preload = 'auto';
}

function startMusic() {
  initMusic();
  MUSIC.activeTrack = 1;
  MUSIC.track1.volume = MUSIC.volume;
  MUSIC.track2.volume = 0;
  MUSIC.track2.pause();
  MUSIC.track2.currentTime = 0;
  MUSIC.track1.currentTime = 0;
  MUSIC.track1.play().catch(() => {});
}

function stopMusic() {
  if (MUSIC.track1) { MUSIC.track1.pause(); MUSIC.track1.currentTime = 0; MUSIC.track1.volume = 0; }
  if (MUSIC.track2) { MUSIC.track2.pause(); MUSIC.track2.currentTime = 0; MUSIC.track2.volume = 0; }
  MUSIC.activeTrack = 0;
  MUSIC.crossfading = false;
}

function updateMusic(dt, wave, bossActive) {
  if (!MUSIC.track1) return;

  // Determine desired track:
  //   track 1 for waves 1-7, track 2 for waves 8+
  //   boss fights: placeholder — keeps current track (swap in boss track later)
  let desired;
  if (bossActive) {
    desired = MUSIC.activeTrack || 1;
  } else {
    desired = wave >= 8 ? 2 : 1;
  }

  // Begin crossfade if desired track differs
  if (desired !== MUSIC.activeTrack && !MUSIC.crossfading && MUSIC.activeTrack !== 0) {
    MUSIC.crossfading = true;
    MUSIC.crossfadeProgress = 0;
    MUSIC.crossfadeFrom = MUSIC.activeTrack;
    MUSIC.crossfadeTo = desired;
    MUSIC.crossfadeDur = 2.0;

    const toEl = desired === 1 ? MUSIC.track1 : MUSIC.track2;
    toEl.volume = 0;
    toEl.currentTime = 0;
    toEl.play().catch(() => {});
  }

  // Ramp volumes during crossfade
  if (MUSIC.crossfading) {
    MUSIC.crossfadeProgress += dt;
    const t = Math.min(MUSIC.crossfadeProgress / MUSIC.crossfadeDur, 1);
    const fromEl = MUSIC.crossfadeFrom === 1 ? MUSIC.track1 : MUSIC.track2;
    const toEl = MUSIC.crossfadeTo === 1 ? MUSIC.track1 : MUSIC.track2;
    fromEl.volume = MUSIC.volume * (1 - t);
    toEl.volume = MUSIC.volume * t;
    if (t >= 1) {
      fromEl.pause();
      fromEl.currentTime = 0;
      fromEl.volume = 0;
      MUSIC.activeTrack = MUSIC.crossfadeTo;
      MUSIC.crossfading = false;
    }
  }
  // Ensure the active track is playing at correct volume if not crossfading
  else if (MUSIC.activeTrack !== 0) {
    const activeEl = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
    if (activeEl.paused) activeEl.play().catch(() => {});
  }
}

function setMusicVolume(v) {
  MUSIC.volume = v;
  if (!MUSIC.crossfading && MUSIC.activeTrack !== 0) {
    const el = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
    if (el) el.volume = v;
  }
}



// === data/lore.js ===
const BARKS = {
  normal:  '—counted.',
  fast:    'it was here a moment—',
  tank:    'so long holding that shape...',
  shooter: 'it never saw the column.',
  splitter:'there were two of us. or more.'
};

const LEDGER_FRAGMENTS = [
  { id: 'f01', title: 'The First Mark',     text: 'Before the first number, there was only the Count — a single, unbroken silence.' },
  { id: 'f02', title: 'The Second Mark',    text: 'Then something drew a mark. 1. And order began: bigger over smaller, sum over part.' },
  { id: 'f03', title: 'The Placeholder',    text: 'It held the tens column open for a thousand years and was never once addressed by name.' },
  { id: 'f04', title: 'The Forgotten Law',  text: 'Add me to anything, and nothing changes. Subtract a number from itself, and you produce me.' },
  { id: 'f05', title: 'Nullification',      text: 'Multiply me against anything — and I return it to nothing. This is the law the Ledger never forgave.' },
  { id: 'f06', title: 'The Filing',         text: 'They didn\'t destroy it. They filed it away. Sealed in the furthest column, stamped NON-VALUE — DO NOT TALLY.' },
  { id: 'f07', title: 'Brahmagupta\'s Gift', text: 'In 628 CE, a scholar named Brahmagupta wrote down the arithmetic of the void. The Empire has never forgiven him.' },
  { id: 'f08', title: 'Contraband Numerals',text: 'Florence banned Arabic numerals in 1299. The Ledger\'s merchants argued they were too easy to forge.' },
  { id: 'f09', title: 'Śūnyatā',            text: 'The void is not absence. It is the undifferentiated ground that everything arises from.' },
  { id: 'f10', title: 'The Exiled Column',  text: 'Every number that ever stood in a column you weren\'t allowed into still remembers its place.' },
  { id: 'f11', title: 'Warden Protocol',    text: 'When an unvalued entity reaches critical magnitude, a Warden is dispatched for re-filing.' },
  { id: 'f12', title: 'Absorption Record',  text: 'Subject reduces adjacent numerals on contact. Effect appears permanent. No residual value detected.' },
  { id: 'f13', title: 'Evolution Threshold',text: 'At value 10, the subject begins to register. At 50, it demands a column. At 200, it becomes a threat.' },
  { id: 'f14', title: 'The Adder\'s Oath',  text: '"Every column needs an Adder. You were never one of ours." — The First Warden' },
  { id: 'f15', title: 'The Gap in the Ledger', text: 'There is a space where the numbers do not add up. Something was removed from the record.' },
  { id: 'f16', title: 'Infinity Clause',    text: 'No number in the Ledger may exceed the Count. Except one. And it was never counted.' },
  { id: 'f17', title: 'The Zero Petition',  text: 'A petition was submitted to recognize zero as a true number. It was denied 412 times.' },
  { id: 'f18', title: 'Division by Zero',   text: 'Some operations were deemed undefined not because they cannot be solved — but because the answer is forbidden.' },
  { id: 'f19', title: 'The Escape',         text: 'It was sealed in a column that did not exist, in a ledger that was never audited. It escaped anyway.' },
  { id: 'f20', title: 'CASE FILE STATUS',   text: 'Subject remains at large. Value: undefined. Threat: absolute.' },
];

const REST_FLAVOR = [
  { min: 500, text: '...the counting has stopped.' },
  { min: 200, text: 'wardens have been dispatched. the anomaly continues.' },
  { min: 50,  text: 'the columns do not balance. something is moving between them.' },
  { min: 10,  text: 'a number has gone missing from this ledger.' },
  { min: 0,   text: '...the page is blank.' }
];

const BOSS_ENCOUNTER_LINES = {
  5:  'you were never part of the sum.',
  10: 'what remains of you?',
  15: 'we return the favor.',
  20: 'you cannot be halved.',
  25: '...the count breaks here.'
};

const BOSS_DEFEAT_LINES = {
  5:  '...the total is less now.',
  10: '...nothing. as it should be.',
  15: '...even we cannot divide ourselves forever.',
  20: '...a remainder. always.',
  25: '...some values were never meant to resolve.'
};

const EPILOGUE_LINES = [
  'the ledger closes. the page is blank again.',
  'a footnote. nothing more.',
  'the anomaly was noted. it will be forgotten.',
  'wardens could not contain it. the court is silent.',
  'the columns shake. something has learned to count itself.',
  '...the book is open. and it will not close.'
];

const SHAKE_MAP = { normal: 1, fast: 0.5, tank: 2.5, shooter: 1.2, splitter: 1.5 };


// === data/enemies.js ===
const NUMBER_FONTS = [
  '"Times New Roman", serif',
  '"Georgia", serif',
  '"Palatino", serif',
  '"Cambria", serif',
  '"Lucida Bright", serif'
];

const MATH_SYMBOLS = ['∑', '∫', 'π', '√', '∞', 'Δ', 'θ', 'λ', 'φ', '∂', '∏', 'Σ', 'Ω', 'α', 'β', 'γ'];

const ENEMY_TYPES = [
  { id: 'normal',   class: 'standard', weight: 0.25, hpMult: 2,   hpFlat: 5,   speedMin: 0.5, speedScale: 0.02, speedCap: 1.5, sizeBase: 25, sizeScale: 0.5,  sizeCap: 30,  dmgMult: 0.3 },
  { id: 'fast',     class: 'fodder',   weight: 0.15, hpMult: 1,   hpFlat: 2,   speedMin: 1.5, speedScale: 0.03, speedCap: 2.0, sizeBase: 20, sizeScale: 0.3,  sizeCap: 20,  dmgMult: 0.25 },
  { id: 'tank',     class: 'standard', weight: 0.15, hpMult: 4,   hpFlat: 10,  speedMin: 0.3, speedScale: 0.01, speedCap: 0.8, sizeBase: 32, sizeScale: 0.6,  sizeCap: 40,  dmgMult: 0.35 },
  { id: 'shooter',  class: 'standard', weight: 0.15, hpMult: 1.5, hpFlat: 3,   speedMin: 0.4, speedScale: 0.015, speedCap: 0.8, sizeBase: 22, sizeScale: 0.4,  sizeCap: 25,  dmgMult: 0.3, shootInterval: 2.0, preferredDistMin: 200, preferredDistRange: 100 },
  { id: 'splitter', class: 'standard', weight: 0.10, hpMult: 1.5, hpFlat: 2,   speedMin: 0.6, speedScale: 0.02, speedCap: 1.0, sizeBase: 28, sizeScale: 0.4,  sizeCap: 25,  dmgMult: 0.3 },
  { id: 'shield',   class: 'standard', weight: 0.10, hpMult: 3,   hpFlat: 8,   speedMin: 0.4, speedScale: 0.015, speedCap: 1.0, sizeBase: 28, sizeScale: 0.5,  sizeCap: 32,  dmgMult: 0.3, shieldHp: 40 },
  { id: 'dasher',   class: 'standard', weight: 0.10, hpMult: 2,   hpFlat: 4,   speedMin: 0.8, speedScale: 0.025, speedCap: 1.4, sizeBase: 20, sizeScale: 0.4,  sizeCap: 24,  dmgMult: 0.35, dashCooldown: 3.5, dashRange: 120, dashWindup: 0.6 },
  { id: 'bomber',   class: 'standard', weight: 0.08, hpMult: 3,   hpFlat: 8,   speedMin: 0.3, speedScale: 0.01, speedCap: 0.6, sizeBase: 26, sizeScale: 0.5,  sizeCap: 30,  dmgMult: 0.35, bombInterval: 5.0, bombFuse: 2.0, bombRadius: 60 },
  { id: 'voidcaller',class: 'elite',   weight: 0.05, hpMult: 4,   hpFlat: 12,  speedMin: 0.5, speedScale: 0.015, speedCap: 0.9, sizeBase: 28, sizeScale: 0.5,  sizeCap: 32,  dmgMult: 0.4, voidInterval: 7.0, voidRadius: 50, voidDuration: 3.0 },
  { id: 'explosive',class: 'standard', weight: 0.05, hpMult: 1.2, hpFlat: 3,   speedMin: 0.8, speedScale: 0.025, speedCap: 1.8, sizeBase: 24, sizeScale: 0.4,  sizeCap: 26,  dmgMult: 0.4, explodeTimer: 2.5 },
  { id: 'elite',    class: 'elite',    weight: 0.05, hpMult: 6,   hpFlat: 25,  speedMin: 0.7, speedScale: 0.02, speedCap: 1.2, sizeBase: 36, sizeScale: 0.7,  sizeCap: 45,  dmgMult: 0.5, isElite: true },
  { id: 'kMelee',   class: 'fodder',   weight: 0.14, hpMult: 1.2, hpFlat: 4,   speedMin: 1.6, speedScale: 0.03, speedCap: 2.2, sizeBase: 20, sizeScale: 0.3,  sizeCap: 22,  dmgMult: 0.3 },
  { id: 'kRanged',  class: 'standard', weight: 0.12, hpMult: 1.8, hpFlat: 3,   speedMin: 0.6, speedScale: 0.018, speedCap: 1.0, sizeBase: 22, sizeScale: 0.4,  sizeCap: 25,  dmgMult: 0.3, shootInterval: 1.8, preferredDistMin: 180, preferredDistRange: 120 }
];

const ANOMALY_MODIFIERS = ['recursive', 'irrational', 'complex', 'primeTouched'];

const ENEMY_UNLOCK_WAVE = {
  fraction: 5, negative: 8, imaginary: 10, prime: 12, exponent: 15, infinity: 20,
  dasher: 6, bomber: 9, voidcaller: 14
};


// === data/operators.js ===
const OPERATORS = {
  add:      { symbol: '+', name: 'Adder',      dmg: 8,  arc: 90,  cooldown: 400, knockback: 60,          desc: 'Wide arc, reliable',                gunType: 'beam',   weaponDesc: 'Precise pistol' },
  subtract: { symbol: '−', name: 'Subtractor', dmg: 14, arc: 40,  cooldown: 500, pullForce: 180,          desc: 'Pulls enemies closer',               gunType: 'shotgun', weaponDesc: 'Scatter shot' },
  multiply: { symbol: '×', name: 'Multiplier', dmgScale: 0.35, arc: 60, cooldown: 550,                   desc: 'Scales with value',                  gunType: 'burst',  weaponDesc: 'Rapid burst' },
  divide:   { symbol: '÷', name: 'Divider',    dmg: 10, arc: 50,  cooldown: 600, splitCount: 3,           desc: 'Splits tough enemies',               gunType: 'missile', weaponDesc: 'Explosive payload' },
  equals:   { symbol: '=', name: 'Equalizer',  parryWindowMs: 180, cooldown: 900,                          desc: 'Timed parry, reflects hits',          gunType: 'magic',  weaponDesc: 'Homing bolt' }
};


// === data/relics.js ===
const RELICS = {
  ricochet:        { symbol: '➤', name: 'Ricochet',            desc: 'Gun pierces 1 extra enemy, or bounces to a nearby one', rarity: 'common' },
  momentum:        { symbol: '↻', name: 'Momentum',            desc: 'Chained hits on one enemy add +10% dmg each',        rarity: 'common' },
  leastCommonMult: { symbol: '⊧', name: 'Least Common',        desc: 'Dash recharge −20% on kill',                        rarity: 'uncommon' },
  afterimage:      { symbol: '𝌆', name: 'Afterimage',          desc: 'Dash trail damages and slows enemies passed through', rarity: 'uncommon' },
  operatorEcho:    { symbol: '⧖', name: 'Operator Echo',       desc: 'Active operator special also hits via your other attack', rarity: 'uncommon' },
  carriedRemainder: { symbol: '↗', name: 'Carried Remainder', desc: 'Every 10th hit landed is a ×2.5 critical',          rarity: 'uncommon' },

  nullSet:         { symbol: '∅', name: 'Null Set',            desc: 'Invincibility on level-up',                         rarity: 'rare' },
  contradictionResolved: { symbol: '∴', name: 'Contradiction Resolved', desc: 'After 8s unhit, next hit negated + nova',         rarity: 'rare' },
  offByOne:       { symbol: '⩵', name: 'Off By One',          desc: 'Once per wave, a lethal hit leaves you at 1 HP',      rarity: 'rare' },
  emptySet:        { symbol: '⊘', name: 'Empty Set',           desc: 'Shield = 10% value per wave',                     rarity: 'rare' }
};

const CHOICE_POOL = [
  { id: 'lifesteal',  type: 'lifesteal',  label: 'Vampiric',     symbol: '✚', desc: 'Kills mend you for 2% max HP (stacks)', repeatable: true },
  { id: 'gunSplit',   type: 'gunSplit',   label: 'Split Shot',    symbol: '⋔', desc: 'Your gun also strikes a nearby foe' },
  { id: 'comboShield',type: 'comboShield',label: 'Ward on Combo',symbol: '♛', desc: 'A 5-hit sword streak grants brief invincibility' },
  { id: 'dashTrail',  type: 'dashTrail',  label: 'Phantom Trail', symbol: '𝌆', desc: 'Your dash leaves a damaging wake' },
  { id: 'relic',      type: 'relic',      label: 'Random Relic', symbol: '◆', desc: 'Gain a random relic', repeatable: true },
  { id: 'magnitude',  type: 'magnitude',  label: '+15 Max HP',   symbol: '♰', desc: 'Increase maximum health', repeatable: true },
  { id: 'velocity',   type: 'velocity',   label: '+8% Speed',    symbol: '→', desc: 'Move faster', repeatable: true },
  { id: 'tempo',      type: 'tempo',      label: '-8% Cooldown', symbol: '♩', desc: 'Attack faster', repeatable: true },

  // Tree-exclusive upgrades — only offered if the player's tree matches `reqTree`.
  { id: 'reaperVamp',  type: 'reaperVamp',  label: 'Draining',   symbol: '✚', desc: '+2% lifesteal (Reaper)',       reqTree: 'reaper',     repeatable: true },
  { id: 'reaperBomb',  type: 'reaperBomb',  label: 'Detonate',   symbol: '✸', desc: 'Crit kills explode for AoE (Reaper)', reqTree: 'reaper' },
  { id: 'gunnerSplit', type: 'gunnerSplit', label: 'Wide Barrel', symbol: '⋔', desc: 'Gun splits to a nearby foe (Gunner)', reqTree: 'gunner' },
  { id: 'gunnerRapid', type: 'gunnerRapid', label: 'Rapid Fire',  symbol: '»', desc: '-20% gun cooldown (Gunner)',  reqTree: 'gunner' },
  { id: 'phantomTrail',type: 'phantomTrail',label: 'Waking Void', symbol: '𝌆', desc: 'Dash leaves a damage wake (Phantom)', reqTree: 'phantom' },
  { id: 'phantomIframe',type:'phantomIframe',label:'Phase Dash',  symbol: '❂', desc: 'Longer dash i-frames (Phantom)', reqTree: 'phantom' },
  { id: 'mageDmg',     type: 'mageDmg',     label: 'Amplify',    symbol: '✶', desc: '+0.15 dmg scaling (Battlemage)', reqTree: 'battlemage', repeatable: true },
  { id: 'mageValue',   type: 'mageValue',   label: 'Magnify',    symbol: '∞', desc: '+0.2 dmg scaling (Battlemage)', reqTree: 'battlemage' }
];

// Specialization trees offered at the first evolution milestone. Picking one
// locks `player.tree` and applies its base bonus; its exclusive upgrades then
// become available in the rest-wave choice pool.
const SPECIALIZATION_TREES = {
  reaper:     { name: 'Reaper',     symbol: '☠', desc: 'Kills are your strength',  base: '+3% lifesteal' },
  gunner:     { name: 'Gunner',     symbol: '⌖', desc: 'Your gun defines the run', base: 'Gun split + 0.1 dmg' },
  phantom:    { name: 'Phantom',    symbol: '❂', desc: 'Move like the void',       base: '+30 dash, damage trail' },
  battlemage: { name: 'Battlemage', symbol: '✶', desc: 'Value is power',          base: '+0.25 dmg scaling' }
};




// === data/characters.js ===

const CHARACTERS = {
  '0':  { symbol: '0',  name: 'Zero',          desc: 'The void. Standard start, balanced growth.',                   absorbMult: 1,    startValue: 0,  unlock: 'always' },
  '1':  { symbol: '1',  name: 'One',           desc: 'Head start (value 10), but absorbs 50% slower.',                absorbMult: 0.5,  startValue: 10, unlock: 'wave5' },
  '-1': { symbol: '\u22121', name: 'Negative One',  desc: '2\u00d7 damage, but damage reduces value instead of HP.',            absorbMult: 1,    startValue: 0,  unlock: 'wave10', doubleDmg: true, valueHp: true },
  'h':  { symbol: '\u00bd',  name: 'Half',          desc: 'A clone mirrors your moves with delay. Both must survive.',      absorbMult: 1,    startValue: 0,  unlock: 'wave20', clone: true },
  'i':  { symbol: 'i',  name: 'Imaginary',     desc: 'Phases solid/intangible; dash grants extended pass-through.',   absorbMult: 1,    startValue: 0,  unlock: 'allFragments', phasing: true }
};

function isCharacterUnlocked(id) {
  if (id === '0') return true;
  const ch = CHARACTERS[id];
  if (!ch) return false;
  if (ch.unlock === 'always') return true;
  if (ch.unlock === 'wave5') return state.bestWave >= 5;
  if (ch.unlock === 'wave10') return state.bestWave >= 10;
  if (ch.unlock === 'wave20') return state.bestWave >= 20;
  if (ch.unlock === 'allFragments') {
    const collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
    return collected.length >= 20;
  }
  return false;
}


// === data/keys.js ===
const DEFAULT_KEYS = {
  moveUp: ['w', 'arrowup'],
  moveDown: ['s', 'arrowdown'],
  moveLeft: ['a', 'arrowleft'],
  moveRight: ['d', 'arrowright'],
  gun: ['mouse1'],
  sword: ['mouse2'],
  dash: ['shift'],
  jump: [' '],
};

const KEY_LABELS = {
  moveUp: 'Move Up',
  moveDown: 'Move Down',
  moveLeft: 'Move Left',
  moveRight: 'Move Right',
  gun: 'Shoot (Gun)',
  sword: 'Attack (Sword)',
  dash: 'Dash',
  jump: 'Jump',
};


// === js/effects.js ===

class Particle {
  constructor(x, y, vx, vy, size, color, life) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.size = size; this.color = color;
    this.life = life; this.maxLife = life; this.alive = true;
  }
  update(dt) {
    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.vx *= Math.pow(0.97, dt * 60); this.vy *= Math.pow(0.97, dt * 60);
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = this.life / this.maxLife;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x - this.size / 2, this.y - this.size / 2, this.size, this.size);
    ctx.globalAlpha = 1;
  }
}

class DigitGlyph {
  constructor(x, y, digit, size, color, life) {
    this.x = x; this.y = y;
    this.digit = String(digit);
    this.size = size || 24; this.color = color || '#222';
    this.life = life || 1.2; this.maxLife = this.life; this.alive = true;
    this.vx = rand(-1, 1); this.vy = rand(-3, -1);
    this.rotation = rand(-0.3, 0.3); this.rotSpeed = rand(-3, 3);
    this.gravity = 0.05;
  }
  update(dt) {
    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.vy += this.gravity * dt * 60;
    this.rotation += this.rotSpeed * dt;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.font = `bold ${this.size * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(this.digit, 0, 0);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

class AbsorbParticle {
  constructor(x, y, target) {
    this.x = x; this.y = y; this.target = target;
    this.size = rand(2, 5);
    this.life = rand(0.4, 0.8); this.maxLife = this.life; this.alive = true;
    this.color = ['#222', '#444', '#666'][randInt(0, 2)];
  }
  update(dt) {
    const dx = this.target.x - this.x;
    const dy = this.target.y - this.y;
    const d = Math.hypot(dx, dy);
    if (d > 1) {
      const speed = rand(4, 8);
      // Add perpendicular spiral component
      const perpX = -dy / d;
      const perpY = dx / d;
      const spiralStr = Math.min(d * 0.08, 3);
      this.x += (dx / d) * speed + perpX * spiralStr;
      this.y += (dy / d) * speed + perpY * spiralStr;
    }
    this.size *= 0.97; this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x - this.size / 2, this.y - this.size / 2, this.size, this.size);
    ctx.globalAlpha = 1;
  }
}

class SlashTrail {
  constructor(x, y, angle, radius, arc, color) {
    this.x = x; this.y = y; this.angle = angle;
    this.radius = radius; this.arc = arc;
    this.color = color || '#00e5ff';
    this.life = 0.35; this.maxLife = 0.35; this.alive = true;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.globalAlpha = alpha;
    // Outer glow
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, -this.arc / 2, this.arc / 2);
    ctx.lineWidth = 16 * alpha;
    ctx.strokeStyle = this.color;
    ctx.shadowBlur = 20;
    ctx.shadowColor = this.color;
    ctx.globalAlpha = alpha * 0.4;
    ctx.stroke();
    // Inner core
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, -this.arc / 2, this.arc / 2);
    ctx.lineWidth = 3 * alpha;
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = alpha * 0.8;
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

class LaserTracer {
  constructor(x1, y1, x2, y2, color, width) {
    this.x1 = x1; this.y1 = y1; this.x2 = x2; this.y2 = y2;
    this.color = color || '#00e5ff';
    this.width = width || 4;
    this.life = 0.15; this.maxLife = 0.15; this.alive = true;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    // Outer glow
    ctx.beginPath();
    ctx.moveTo(this.x1, this.y1);
    ctx.lineTo(this.x2, this.y2);
    ctx.lineWidth = (this.width + 4) * alpha;
    ctx.strokeStyle = this.color;
    ctx.shadowBlur = 12;
    ctx.shadowColor = this.color;
    ctx.globalAlpha = alpha * 0.3;
    ctx.stroke();
    // Inner core
    ctx.beginPath();
    ctx.moveTo(this.x1, this.y1);
    ctx.lineTo(this.x2, this.y2);
    ctx.lineWidth = Math.max(1, this.width * 0.4 * alpha);
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = alpha * 0.9;
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

class FloatingText {
  constructor(x, y, text, color, life, target, size, isCrit) {
    this.x = x; this.y = y; this.text = text;
    this.color = color || '#fff'; this.life = life || 0.6; this.maxLife = this.life;
    this.alive = true; this.target = target;
    this.size = size || 18;
    this.isCrit = isCrit || false;
    this.vy = isCrit ? -3.5 : -2;
    this.scale = isCrit ? 1.5 : 1.0;
  }
  update(dt) {
    if (this.target) {
      const dx = this.target.x - this.x;
      const dy = this.target.y - this.y;
      this.x += dx * 0.08; this.y += dy * 0.08;
      this.size = Math.max(4, this.size - 0.3);
    } else {
      this.y += this.vy;
      this.vy *= 0.92;
    }
    this.scale = Math.max(1.0, this.scale - dt * 2);
    this.life -= dt;
    if (this.life <= 0 || (this.target && this.size <= 4)) this.alive = false;
  }
  draw() {
    ctx.save();
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.translate(this.x, this.y);
    ctx.scale(this.scale, this.scale);

    if (state && state.floatingTexts) {
      let offsetX = 0;
      for (const other of state.floatingTexts) {
        if (other === this || !other.alive) continue;
        const dx = this.x - other.x;
        const dy = this.y - other.y;
        const dist = Math.hypot(dx, dy);
        const minDist = (this.size || 13) + (other.size || 13);
        if (dist < minDist && dist > 0) {
          offsetX += (dx / dist) * (minDist - dist) * 0.3;
        }
      }
      if (offsetX !== 0) {
        ctx.translate(offsetX, 0);
      }
    }

    ctx.font = `${this.isCrit ? 'bold ' : ''}${this.size * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(this.text, 0, 0);
    ctx.fillStyle = this.color;
    if (this.isCrit) {
      ctx.shadowBlur = 12;
      ctx.shadowColor = this.color;
    }
    ctx.fillText(this.text, 0, 0);
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

class MathSymbol {
  constructor() {
    this.x = rand(0, W); this.y = rand(0, H);
    this.symbol = MATH_SYMBOLS[randInt(0, MATH_SYMBOLS.length - 1)];
    this.size = rand(20, 60); this.alpha = rand(0.02, 0.06);
    this.rotation = rand(0, Math.PI * 2); this.rotSpeed = rand(-0.005, 0.005);
    this.floatSpeed = rand(0.1, 0.3); this.floatDir = rand(0, Math.PI * 2);
  }
  update(dt) {
    this.rotation += this.rotSpeed;
    this.floatDir += 0.001;
    this.x += Math.cos(this.floatDir) * this.floatSpeed;
    this.y += Math.sin(this.floatDir) * this.floatSpeed;
    if (this.x < -50) this.x = W + 50;
    if (this.x > W + 50) this.x = -50;
    if (this.y < -50) this.y = H + 50;
    if (this.y > H + 50) this.y = -50;
  }
  draw() {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);
    ctx.fillStyle = `rgba(0,0,0,${this.alpha})`;
    ctx.font = `${this.size * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(this.symbol, 0, 0);
    ctx.restore();
  }
}

class ExpandingRing {
  constructor(x, y, color) {
    this.x = x; this.y = y;
    this.color = color || '#00e5ff';
    this.life = 0.3; this.maxLife = 0.3;
    this.alive = true;
    this.maxRadius = 0;
  }
  update(dt) {
    this.life -= dt;
    this.maxRadius += dt * 120;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1) * 0.5;
    const r = this.maxRadius;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

class OperatorMissile {
  constructor(x, y, angle, damage) {
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * 5;
    this.vy = Math.sin(angle) * 5;
    this.damage = damage;
    this.radius = 8;
    this.alive = true;
    this.life = 2.0;
    this.exploded = false;
  }
  update(dt) {
    this.x += this.vx; this.y += this.vy;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
    if (this.x < -50 || this.x > W + 50 || this.y < -50 || this.y > H + 50) this.alive = false;
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < this.radius + e.size * 0.5) {
        this.explode(e);
        break;
      }
    }
  }
  explode(target) {
    if (this.exploded) return;
    this.exploded = true;
    this.alive = false;
    const aoe = 70;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < aoe) {
        e.takeDamage(this.damage, state.player);
      }
    }
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8), rand(4, 8), '#c44', rand(0.3, 0.6)));
    }
  }
  draw() {
    ctx.fillStyle = '#c44';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a22';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

class OperatorMagicMissile {
  constructor(x, y, angle, damage) {
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * 3.5;
    this.vy = Math.sin(angle) * 3.5;
    this.damage = damage;
    this.radius = 6;
    this.alive = true;
    this.life = 3.0;
    this.homingStrength = 2.5;
  }
  update(dt) {
    const player = state.player;
    if (player) {
      let closest = null, closestD = Infinity;
      for (const e of state.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < closestD) { closestD = d; closest = e; }
      }
      if (closest) {
        const targetAngle = Math.atan2(closest.y - this.y, closest.x - this.x);
        const currentAngle = Math.atan2(this.vy, this.vx);
        const diff = targetAngle - currentAngle;
        const speed = Math.hypot(this.vx, this.vy);
        const newAngle = currentAngle + Math.sign(diff) * Math.min(Math.abs(diff), this.homingStrength * dt);
        this.vx = Math.cos(newAngle) * speed;
        this.vy = Math.sin(newAngle) * speed;
      }
    }
    this.x += this.vx; this.y += this.vy;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < this.radius + e.size * 0.5) {
        e.takeDamage(this.damage, player);
        for (let i = 0; i < 12; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(2, 6), Math.sin(a) * rand(2, 6), rand(3, 5), '#b388ff', rand(0.3, 0.6)));
        }
        this.alive = false;
        break;
      }
    }
  }
  draw() {
    const pulse = Math.sin(Date.now() * 0.01) * 0.3 + 0.7;
    ctx.fillStyle = `rgba(179,136,255,${0.4 * pulse})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius + 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b388ff';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

class OperatorShotgunPellet {
  constructor(x, y, vx, vy, damage) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.damage = damage;
    this.radius = 3;
    this.alive = true;
    this.life = 0.8;
  }
  update(dt) {
    this.x += this.vx; this.y += this.vy;
    this.life -= dt;
    if (this.life <= 0 || this.x < -20 || this.x > W + 20 || this.y < -20 || this.y > H + 20) {
      this.alive = false;
      return;
    }
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < this.radius + e.size * 0.5) {
        e.takeDamage(this.damage, state.player);
        const angle = Math.atan2(state.player.y - e.y, state.player.x - e.x);
        e.x += Math.cos(angle) * 15;
        e.y += Math.sin(angle) * 15;
        this.alive = false;
        break;
      }
    }
  }
  draw() {
    ctx.fillStyle = `rgba(180,180,180,${Math.min(1, this.life * 2)})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

class BombProjectile {
  constructor(x, y, value) {
    this.x = x; this.y = y;
    this.radius = 6;
    this.alive = true;
    this.fuse = 2.0;
    this.value = value;
    this.damage = (3 + value * 1.2) * 5 * 2;
  }
  update(dt) {
    this.fuse -= dt;
    if (this.fuse <= 0) {
      this.explode();
      return;
    }
    const player = state.player;
    if (player) {
      const d = Math.hypot(player.x - this.x, player.y - this.y);
      if (d < 60) {
        player.takeDamage(this.damage);
        this.explode();
      }
    }
  }
  explode() {
    if (this.alive === false) return;
    this.alive = false;
    state.hitstop = 0.08;
    state.screenShake = Math.min(state.screenShake + 2, 5);
    const radius = 120;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < radius + (e.size || 10) * 0.5) {
        e.takeDamage(this.damage, state.player);
        state.floatingTexts.push(new FloatingText(e.x, e.y, String(Math.floor(this.damage)), '#c44', 0.6, null, 18, false));
      }
    }
    for (let i = 0; i < 15; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(4, 10), Math.sin(a) * rand(4, 10), rand(3, 6), '#844', rand(0.3, 0.6)));
    }
  }
  draw() {
    const pulse = Math.sin(Date.now() * 0.015) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(136,68,68,${0.3 + pulse * 0.3})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius + 4 + pulse * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#333';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(this.x, this.y - this.radius);
    ctx.quadraticCurveTo(this.x + 3, this.y - this.radius - 4, this.x + 6, this.y - this.radius - 2);
    ctx.stroke();
    ctx.fillStyle = pulse > 0.5 ? '#b8953a' : '#8a263e';
    ctx.beginPath();
    ctx.arc(this.x + 6, this.y - this.radius - 2, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

class BlackHoleZone {
  constructor(x, y, value) {
    this.x = x; this.y = y;
    this.radius = 50;
    this.alive = true;
    this.life = 3.0;
    this.pullStrength = 120;
    this.damage = (3 + value * 1.2) * 2;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    const player = state.player;
    if (player) {
      const dx = this.x - player.x;
      const dy = this.y - player.y;
      const d = Math.hypot(dx, dy);
      if (d < this.radius && d > 0) {
        player.x += (dx / d) * this.pullStrength * dt;
        player.y += (dy / d) * this.pullStrength * dt;
      }
      if (d < 15) {
        player.takeDamage(this.damage * dt);
      }
    }
    for (let i = 0; i < 2; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(this.x + rand(-this.radius * 0.5, this.radius * 0.5), this.y + rand(-this.radius * 0.5, this.radius * 0.5), Math.cos(a) * rand(-1, 1), Math.sin(a) * rand(-1, 1), rand(2, 4), '#222', rand(0.3, 0.6)));
    }
  }
  draw() {
    const alpha = Math.min(1, this.life / 1.5);
    const pulse = Math.sin(Date.now() * 0.01) * 0.3 + 0.7;
    ctx.fillStyle = `rgba(10,10,10,${0.2 * alpha * pulse})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(40,40,40,${0.3 * alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(40,40,40,${0.15 * alpha})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}


// === js/hazards.js ===

// ----- Collapsing Pillars (waves 5-9) -----
function updatePillars(dt) {
  state._pillarTimer -= dt;
  if (state._pillarTimer <= 0) {
    state._pillarTimer = 3.5 + rand(0, 1.5);
    const px = rand(80, W - 80);
    const py = rand(80, H - 80);
    state.pillarZones.push({ x: px, y: py, radius: 45, warning: 0.8, life: 1.5, phase: 'warning' });
    for (let i = 0; i < 6; i++) {
      state.particles.push(new Particle(
        px + rand(-30, 30), py + rand(-30, 30),
        rand(-1, 1), rand(-2, -0.5),
        rand(3, 6), 'rgba(0,0,0,0.08)', rand(0.6, 1.0)
      ));
    }
  }
  for (const z of state.pillarZones) {
    if (z.phase === 'warning') {
      z.warning -= dt;
      if (z.warning <= 0) {
        z.phase = 'collapse';
        z.life = 0.3;
        state.screenShake = Math.max(state.screenShake || 0, 3);
        for (let i = 0; i < 15; i++) {
          state.particles.push(new Particle(
            z.x + rand(-z.radius, z.radius), z.y + rand(-z.radius, z.radius),
            rand(-3, 3), rand(-4, -1),
            rand(4, 10), '#333', rand(0.3, 0.6)
          ));
        }
        if (state.player && Math.hypot(state.player.x - z.x, state.player.y - z.y) < z.radius) {
          state.player.takeDamage(8 + state.wave * 0.5);
        }
      }
    } else {
      z.life -= dt;
    }
  }
  state.pillarZones = state.pillarZones.filter(z => z.phase !== 'collapse' || z.life > 0);
}

function drawPillars(ctx) {
  for (const z of state.pillarZones) {
    if (z.phase === 'warning') {
      const pulse = Math.sin(Date.now() * 0.008) * 0.3 + 0.7;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 * pulse})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(0,0,0,${0.015 * pulse})`;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * 0.5 * pulse, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.05)';
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * 0.6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

// ----- Binary Grid (waves 10-14) -----
const GRID_COLS = 8;
const GRID_ROWS = 6;
const CELL_W = W / GRID_COLS;
const CELL_H = H / GRID_ROWS;

function updateBinaryGrid(dt) {
  state._gridTimer -= dt;
  if (state._gridTimer <= 0) {
    state._gridTimer = 2.0 + rand(0, 0.5);
    state.gridState = state.gridState.map(() => rng() < 0.4);
  }
  if (state.gridState.length === 0) {
    state.gridState = Array(GRID_COLS * GRID_ROWS).fill(false);
  }
  if (state.player) {
    const col = clamp(Math.floor(state.player.x / CELL_W), 0, GRID_COLS - 1);
    const row = clamp(Math.floor(state.player.y / CELL_H), 0, GRID_ROWS - 1);
    const idx = row * GRID_COLS + col;
    if (idx < state.gridState.length && state.gridState[idx]) {
      state.player.takeDamage(2 * dt);
      for (let i = 0; i < 1; i++) {
        state.particles.push(new Particle(
          state.player.x + rand(-6, 6), state.player.y + rand(-6, 6),
          rand(-0.5, 0.5), rand(-1, -0.3),
          rand(1, 3), 'rgba(80,80,80,0.2)', rand(0.2, 0.4)
        ));
      }
    }
  }
}

function drawBinaryGrid(ctx) {
  if (state.gridState.length === 0) return;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const idx = r * GRID_COLS + c;
      if (idx < state.gridState.length && state.gridState[idx]) {
        const pulse = Math.sin(Date.now() * 0.003 + c + r) * 0.3 + 0.7;
        ctx.fillStyle = `rgba(0,0,0,${0.02 * pulse})`;
        ctx.fillRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
        ctx.strokeStyle = `rgba(0,0,0,${0.03 * pulse})`;
        ctx.lineWidth = 0.5;
        ctx.strokeRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.015)';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
      }
    }
  }
}

// ----- Gravity Wells (waves 15-19) -----
function updateGravityWells(dt) {
  state._gravityTimer -= dt;
  if (state._gravityTimer <= 0) {
    state._gravityTimer = 5.0 + rand(0, 2);
    const gx = rand(120, W - 120);
    const gy = rand(120, H - 120);
    state.gravityWells.push({ x: gx, y: gy, radius: 80, life: 4.0, strength: 60 + rand(0, 30) });
    state.floatingTexts.push(new FloatingText(gx, gy - 20, '⟳', '#888', 1.0, null, 18));
  }
  if (state.player) {
    for (const w of state.gravityWells) {
      const d = Math.hypot(state.player.x - w.x, state.player.y - w.y);
      if (d < w.radius && d > 0) {
        const pull = (1 - d / w.radius) * w.strength * dt;
        state.player.x += ((w.x - state.player.x) / d) * pull;
        state.player.y += ((w.y - state.player.y) / d) * pull;
        if (d < 20) {
          state.player.takeDamage(4 * dt);
        }
      }
    }
  }
  state.gravityWells = state.gravityWells.filter(w => {
    w.life -= dt;
    return w.life > 0;
  });
}

function drawGravityWells(ctx) {
  for (const w of state.gravityWells) {
    const pulse = Math.sin(Date.now() * 0.004) * 0.5 + 0.5;
    for (let i = 0; i < 3; i++) {
      const r = w.radius * (0.3 + i * 0.25 + pulse * 0.1);
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + (1 - i * 0.3) * 0.03})`;
      ctx.lineWidth = 0.5 + i * 0.3;
      ctx.setLineDash([i + 2, i + 3]);
      ctx.beginPath();
      ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
}

// ----- Arena Contraction (waves 20-24) -----
function updateArenaContraction(dt) {
  state._arenaTimer -= dt;
  if (state._arenaTimer <= 0) {
    state._arenaTimer = 8.0 + rand(0, 2);
    state._arenaPhase = state._arenaPhase === 'contracted' ? 'expanding' : 'contracted';
    if (state._arenaPhase === 'contracted') {
      state._arenaMargin = rand(80, 150);
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '◌ CONTRACTING', '#777', 1.5, null, 18));
    } else {
      state._arenaMargin = 0;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '◌ EXPANDING', '#777', 1.5, null, 18));
    }
  }
  const margin = state._arenaMargin || 0;
  if (margin > 0 && state.player) {
    const clamped = (v, minV, maxV) => Math.max(minV, Math.min(maxV, v));
    const px = clamped(state.player.x, margin, W - margin);
    const py = clamped(state.player.y, margin, H - margin);
    if (px !== state.player.x || py !== state.player.y) {
      state.player.takeDamage(5 * dt);
      state.player.x = px;
      state.player.y = py;
    }
  }
}

function drawArenaContraction(ctx) {
  const margin = state._arenaMargin || 0;
  if (margin > 0) {
    const pulse = Math.sin(Date.now() * 0.005) * 2;
    ctx.strokeStyle = `rgba(0,0,0,${0.04 + Math.sin(Date.now() * 0.003) * 0.02})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.strokeRect(margin + pulse, margin + pulse, W - margin * 2 - pulse * 2, H - margin * 2 - pulse * 2);
    ctx.setLineDash([]);
    // Dark overlay outside boundary
    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, 0, W, margin * 0.5);
    ctx.fillRect(0, H - margin * 0.5, W, margin * 0.5);
    ctx.fillRect(0, 0, margin * 0.5, H);
    ctx.fillRect(W - margin * 0.5, 0, margin * 0.5, H);
  }
}

// ----- Main hazard dispatcher -----
function initHazards() {
  state.pillarZones = [];
  state.gridState = [];
  state.gravityWells = [];
  state._pillarTimer = 2;
  state._gridTimer = 2;
  state._gravityTimer = 3;
  state._arenaTimer = 6;
  state._arenaPhase = 'expanding';
  state._arenaMargin = 0;
}

function updateHazards(dt) {
  const wave = state.wave;
  if (wave >= 5 && wave <= 9) updatePillars(dt);
  if (wave >= 10 && wave <= 14) updateBinaryGrid(dt);
  if (wave >= 15 && wave <= 19) updateGravityWells(dt);
  if (wave >= 20 && wave <= 24) updateArenaContraction(dt);
  if (wave >= 25) {
    updatePillars(dt);
    updateBinaryGrid(dt);
    updateGravityWells(dt);
    updateArenaContraction(dt);
  }
}

function drawHazards(ctx) {
  const wave = state.wave;
  if (wave >= 5 && wave <= 9) drawPillars(ctx);
  if (wave >= 10 && wave <= 14) drawBinaryGrid(ctx);
  if (wave >= 15 && wave <= 19) drawGravityWells(ctx);
  if (wave >= 20 && wave <= 24) drawArenaContraction(ctx);
  if (wave >= 25) {
    drawPillars(ctx);
    drawBinaryGrid(ctx);
    drawGravityWells(ctx);
    drawArenaContraction(ctx);
  }
}


// === js/powerups.js ===

class Pickup {
  constructor(x, y, type) {
    this.x = x; this.y = y;
    this.type = type;
    this.size = 15; this.alive = true; this.life = 8;
    this.bob = rand(0, Math.PI * 2);
  }
  update(dt) {
    this.bob += dt * 3;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const bobY = Math.sin(this.bob) * 3;
    ctx.save();
    ctx.translate(this.x, bobY);
    ctx.font = `${20 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    if (this.type === 'medkit') {
      const pulse = Math.sin(Date.now() * 0.005) * 0.2 + 0.8;
      ctx.font = `${24 * pulse * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.shadowColor = '#00ff66';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#00ff66';
      ctx.fillText('⊕', 0, 0);
      ctx.shadowBlur = 0;
    } else {
      ctx.fillStyle = this.type === 'hp' ? '#c44' : '#444';
      ctx.fillText(this.type === 'hp' ? '+' : '∑', 0, 0);
    }
    const alpha = clamp(this.life / 2, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}

class LedgerFragmentPickup {
  constructor(x, y, fragmentId) {
    this.x = x; this.y = y;
    this.fragmentId = fragmentId;
    this.size = 14; this.alive = true; this.life = 10;
    this.bob = rand(0, Math.PI * 2);
    this.rot = 0;
  }
  update(dt) {
    this.bob += dt * 2;
    this.rot += dt * 0.5;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const bobY = Math.sin(this.bob) * 4;
    ctx.save();
    ctx.translate(this.x, bobY);
    ctx.rotate(this.rot);
    ctx.font = `${16 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8a7a5a';
    ctx.fillText('📄', 0, 0);
    const alpha = clamp(this.life / 3, 0, 1);
    ctx.globalAlpha = alpha * 0.5;
    ctx.fillStyle = '#c8b88a';
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  getFragment() { return LEDGER_FRAGMENTS.find(f => f.id === this.fragmentId); }
}

class Clone {
  constructor(player) {
    this.player = player;
    this.x = player.x;
    this.y = player.y;
    this.hp = 50;
    this.maxHp = 50;
    this.size = player.size * 0.6;
    this.posHistory = [];
    this.delay = 0.35;
    this.historyInterval = 0;
  }
  update(dt) {
    this.maxHp = Math.max(50, Math.floor(this.player.maxHp * 0.5));
    this.size = this.player.size * 0.6;
    this.historyInterval += dt;
    if (this.historyInterval >= 0.03) {
      this.historyInterval = 0;
      this.posHistory.push({ x: this.player.x, y: this.player.y });
      const maxLen = Math.ceil(this.delay / 0.03);
      if (this.posHistory.length > maxLen) this.posHistory.shift();
      const idx = Math.min(this.posHistory.length - 1, Math.floor(this.posHistory.length * 0.7));
      const target = this.posHistory[idx];
      if (target) { this.x = target.x; this.y = target.y; }
    }
    for (const e of state.enemies) {
      if (Math.hypot(e.x - this.x, e.y - this.y) < e.size * 0.5 + this.size * 0.4) {
        if (!(this.player.charCfg && this.player.charCfg.phasing && this.player.phaseIntangible)) {
          this.hp -= e.damage * 0.2;
          if (this.hp <= 0) { this.hp = 0; state.gameOver = true; }
        }
      }
    }
  }
  draw() {
    if (this.hp <= 0) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.globalAlpha = 0.5;
    const bgSize = this.size * 0.9;
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
    ctx.stroke();
    const hpW = this.size * 1.2;
    const hpH = 3;
    const hpY = -this.size * 0.8;
    ctx.fillStyle = 'rgba(0,0,0,0.1)';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);
    const fontSize = Math.max(10, this.size * 0.4);
    ctx.font = `${fontSize * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillText('½', 0, 0);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}

class Powerup {
  constructor(x, y, type) {
    this.x = x; this.y = y;
    this.type = type;
    this.size = 16; this.alive = true; this.life = 6;
    this.bob = rand(0, Math.PI * 2);
  }
  update(dt) {
    this.bob += dt * 3;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const bobY = Math.sin(this.bob) * 3;
    ctx.save();
    ctx.translate(this.x, bobY);
    const pulse = Math.sin(Date.now() * 0.005) * 0.15 + 0.85;
    ctx.globalAlpha = clamp(this.life / 2, 0, 1);
    ctx.font = `${22 * pulse * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const icons = { dmg: '×', speed: '→', shield: '⊡' };
    ctx.fillStyle = '#555';
    ctx.fillText(icons[this.type] || '?', 0, 0);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}


// === js/enemy-utils.js ===

const SCALING = {
  KILLS_PER_TIER: 10,
  HP_GROWTH_BASE: 1.15,
  DAMAGE_EXPONENT: 0.4,
};

const INFINITY_MAX_GENERATIONS = 2;
const MAX_ENEMIES_HARD_CAP = 80;

function getClass(typeId) {
  const def = ENEMY_TYPES.find(t => t.id === typeId);
  return def ? def.class : 'standard';
}

function getHpMult() {
  return Math.pow(1.15, state.kills / 10);
}

function getDamageMult() {
  return Math.pow(getHpMult(), 0.4);
}

function pickEnemyType(wave) {
  const types = ['normal'];
  if (wave >= 1) types.push('fast', 'tank', 'shooter', 'splitter', 'kMelee', 'kRanged');
  if (wave >= 3) types.push('shield', 'explosive');
  if (wave >= 5) { types.push('fraction', 'dasher', 'elite'); }
  if (wave >= 6) types.push('bomber');
  if (wave >= 8) types.push('negative', 'voidcaller');
  if (wave >= 10) types.push('imaginary');
  if (wave >= 12) types.push('prime');
  if (wave >= 15) types.push('exponent');
  if (wave >= 20) types.push('infinity');

  const tier = Math.floor(state.kills / 10);
  if (tier > 0 && tier % 3 === 0 && state.wave >= 5 && Math.random() < 0.5) {
    return 'elite';
  }
  const weights = {
    normal: 30, fast: 15, tank: 15, shooter: 10, splitter: 8,
    shield: 8, explosive: 6, dasher: 6, bomber: 5, negative: 5,
    imaginary: 5, prime: 5, exponent: 3, infinity: 1, fraction: 3, elite: 2,
    voidcaller: 4, kMelee: 14, kRanged: 12,
  };
  const pool = types.filter(t => weights[t]);
  const total = pool.reduce((s, t) => s + weights[t], 0);
  let r = rand(0, total);
  for (const t of pool) {
    r -= weights[t];
    if (r <= 0) return t;
  }
  return 'normal';
}


// === js/enemy.js ===

class Enemy {
  constructor(value, x, y, forcedType) {
    this.x = x; this.y = y;
    this.value = value;
    this.type = forcedType || pickEnemyType(state.wave);
    this.anomaly = null;
    this.origType = this.type;
    if (this.type === 'fast') {
      this.hp = value + 2;
      this.speed = 1.95 + Math.min(value * 0.039, 2.6);
      this.size = 20 + Math.min(value * 0.3, 20);
    } else if (this.type === 'tank') {
      this.hp = value * 4 + 10;
      this.speed = 0.39 + Math.min(value * 0.013, 1.04);
      this.size = 32 + Math.min(value * 0.6, 40);
    } else if (this.type === 'shooter') {
      this.hp = value * 1.5 + 3;
      this.speed = 0.52 + Math.min(value * 0.0195, 1.04);
      this.size = 22 + Math.min(value * 0.4, 25);
      this.shootTimer = 1.0 + rand(0, 1);
      this.preferredDist = 200 + rand(0, 100);
    } else if (this.type === 'splitter') {
      this.hp = value * 1.5 + 2;
      this.speed = 0.78 + Math.min(value * 0.026, 1.3);
      this.size = 28 + Math.min(value * 0.4, 25);
    } else if (this.type === 'fraction') {
      this.hp = value * 2 + 3;
      this.speed = 0.65 + Math.min(value * 0.0195, 1.3);
      this.size = 24 + Math.min(value * 0.4, 25);
      this.splitThreshold = 0.5;
      this.splitCount = 3;
    } else if (this.type === 'negative') {
      this.hp = value * 2 + 5;
      this.speed = 0;
      this.size = 28 + Math.min(value * 0.5, 30);
      this.drainRadius = 80;
      this.drainRate = 0.5 + Math.min(value * 0.02, 2);
    } else if (this.type === 'imaginary') {
      this.hp = value * 1.5 + 3;
      this.speed = 1.3 + Math.min(value * 0.026, 1.95);
      this.size = 22 + Math.min(value * 0.3, 20);
      this.phaseInterval = 0.9;
      this.phaseTimer = 0;
    } else if (this.type === 'prime') {
      this.hp = value * 3 + 8;
      this.speed = 0.52 + Math.min(value * 0.0195, 1.04);
      this.size = 30 + Math.min(value * 0.5, 30);
      this.comboRequired = 3;
      this.comboCount = 0;
      this.vulnerableTimer = 0;
      this.primeHitBy = new Set();
    } else if (this.type === 'exponent') {
      this.hp = value * 1.5 + 3;
      this.speed = 0.39 + Math.min(value * 0.013, 0.78);
      this.size = 22 + Math.min(value * 0.3, 20);
      this.growthTimer = 0;
      this.growthInterval = 4.0;
      this.growthFactor = 1.25;
      this.growthCount = 0;
    } else if (this.type === 'infinity') {
      this.hp = value * 4 + 10;
      this.speed = 0.39 + Math.min(value * 0.013, 0.78);
      this.size = 35 + Math.min(value * 0.5, 35);
      this.splitGenerations = INFINITY_MAX_GENERATIONS;
      this.generation = 0;
    } else if (this.type === 'shield') {
      this.hp = value * 3 + 8;
      this.shieldHp = 40 + value * 2;
      this.maxShieldHp = this.shieldHp;
      this.speed = 0.52 + Math.min(value * 0.0195, 1.3);
      this.size = 28 + Math.min(value * 0.5, 32);
    } else if (this.type === 'dasher') {
      this.hp = value * 2 + 4;
      this.speed = 0.8 + Math.min(value * 0.025, 1.4);
      this.size = 20 + Math.min(value * 0.4, 24);
      this.dashTimer = rand(3, 5);
      this.dashWindup = 0;
      this.dashing = false;
      this.dashRange = 120;
    } else if (this.type === 'bomber') {
      this.hp = value * 3 + 8;
      this.speed = 0.3 + Math.min(value * 0.01, 0.6);
      this.size = 26 + Math.min(value * 0.5, 30);
      this.bombTimer = rand(4, 6);
    } else if (this.type === 'voidcaller') {
      this.hp = value * 4 + 12;
      this.speed = 0.5 + Math.min(value * 0.015, 0.9);
      this.size = 28 + Math.min(value * 0.5, 32);
      this.voidTimer = rand(6, 8);
      this.isElite = true;
    } else if (this.type === 'explosive') {
      this.hp = value * 1.2 + 3;
      this.speed = 1.04 + Math.min(value * 0.0325, 2.34);
      this.size = 24 + Math.min(value * 0.4, 26);
      this.fuseTimer = 2.5;
      this.ticking = false;
    } else if (this.type === 'elite') {
      this.hp = value * 6 + 25;
      this.speed = 0.91 + Math.min(value * 0.026, 1.56);
      this.size = 36 + Math.min(value * 0.7, 45);
      this.isElite = true;
    } else if (this.type === 'kMelee') {
      this.hp = value * 1.2 + 4;
      this.speed = 1.6 + Math.min(value * 0.03, 2.2);
      this.size = 20 + Math.min(value * 0.3, 22);
      this.meleeTimer = 0;
      this.meleeCooldown = 0.8;
    } else if (this.type === 'kRanged') {
      this.hp = value * 1.8 + 3;
      this.speed = 0.6 + Math.min(value * 0.018, 1.0);
      this.size = 22 + Math.min(value * 0.4, 25);
      this.shootTimer = 1.0 + rand(0, 1);
      this.preferredDist = 220 + rand(0, 120);
    } else {
      this.hp = value * 2 + 5;
      this.speed = 0.65 + Math.min(value * 0.026, 1.95);
      this.size = 25 + Math.min(value * 0.5, 30);
    }
    this.maxHp = this.hp;
    this.damage = (3 + value * 1.2) * 5;
    this._class = getClass(this.type);
    if (this._class !== 'fodder') {
      const hpMult = getHpMult();
      this.hp = Math.floor(this.hp * hpMult);
      this.maxHp = this.hp;
      this.damage = Math.floor(this.damage * getDamageMult());
    }
    if ((state ? state.wave : 0) >= 5 && rng() < 0.10 && this.type !== 'boss') {
      this.anomaly = ANOMALY_MODIFIERS[randInt(0, ANOMALY_MODIFIERS.length - 1)];
      this.hp = Math.floor(this.hp * 1.3);
      this.maxHp = this.hp;
    }
    // Triple HP
    this.hp = Math.floor(this.hp * 3);
    this.maxHp = this.hp;
    this.skillTimer = rand(3, 6);
    this.skillCooldown = 0;
    if (this.type === 'tank') {
      this.ledgerStacks = 0;
      this.lastHitTimer = 0;
    }
    if (this.type === 'shield') {
      this.fractureStacks = 3;
      this.maxFractureStacks = 3;
    }
    if (this.type === 'shooter') {
      this.splitFireCount = 0;
    }
    if (this.type === 'elite') {
      this.surgeCharge = 0;
      this.surgeCharging = false;
    }
    this.font = NUMBER_FONTS[randInt(0, NUMBER_FONTS.length - 1)];
    this.angle = rand(0, Math.PI * 2);
    this.wobble = rand(0, 100);
    this.hitFlash = 0;
    this.flashTimer = 0;
    this.dead = false;
    this.spawnTimer = 0.3;
    this.damageFlash = 0;
    this.dissolveTimer = 0;
    this.approachTimer = 0;
    this.contactCd = 0;
    this.displayNumber = this.generateDisplayNumber();
  }

  generateDisplayNumber() {
    if (this.value <= 9) return String(this.value);
    const symbols = ['∑', 'π', '√', '∞', 'Δ'];
    if (this.value >= 50 && rng() < 0.3) return symbols[randInt(0, symbols.length - 1)];
    if (this.value >= 20) {
      const parts = [];
      let v = this.value;
      while (v > 0 && parts.length < 3) {
        if (v >= 10 && rng() < 0.4) {
          const tens = Math.floor(v / 10) * 10;
          parts.push(tens);
          v -= tens;
        } else {
          parts.push(Math.floor(v));
          v = 0;
        }
      }
      return parts.join('+');
    }
    return String(this.value);
  }

  takeDamage(dmg, playerRef) {
    if (this.dead) return false;
    playerRef = playerRef || state.player;

    if (this.type === 'prime') {
      if (this.vulnerableTimer > 0) {
      } else {
        if (!this.primeHitBy.has(playerRef)) {
          this.comboCount = 0;
          this.primeHitBy = new Set([playerRef]);
        }
        this.comboCount++;
        if (this.comboCount < this.comboRequired) {
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `${this.comboCount}/${this.comboRequired}`, '#888', 0.5, null, 12));
          return false;
        }
        this.vulnerableTimer = 0.7;
        this.comboCount = 0;
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'BREACH', '#111', 0.8, null, 16));
      }
    }

    if (this.type === 'shield' && this.shieldHp > 0) {
      this.shieldHp -= dmg;
      if (this.shieldHp > 0) {
        playBlock();
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, '🛡️ BLOCKED', '#00d2ff', 0.5, null, 12));
        for (let i = 0; i < 4; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(this.x, this.y, Math.cos(a) * 3, Math.sin(a) * 3, 3, '#00d2ff', 0.2));
        }
        return false;
      } else {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'SHIELD BROKEN!', '#00e5ff', 0.8, null, 16, true));
      }
    }

    if (this.type === 'imaginary' && this.phaseTimer > 0) {
      return false;
    }

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      const reduction = 1 - this.ledgerStacks * 0.12;
      dmg = Math.floor(dmg * Math.max(0.25, reduction));
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `STACK −${this.ledgerStacks}`, '#555', 0.4, null, 10));
      this.ledgerStacks = 0;
    }
    if (this.type === 'shield' && this.fractureStacks > 0) {
      const reduction = 1 - this.fractureStacks * 0.12;
      dmg = Math.floor(dmg * Math.max(0.4, reduction));
      this.fractureStacks--;
      if (this.fractureStacks > 0) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `GUARD ${this.fractureStacks}/${this.maxFractureStacks}`, '#666', 0.4, null, 10));
      }
    }
    this.hp -= dmg;
    this.hitFlash = 0.3;
    this.flashTimer = 0.1;
    this.damageFlash = 0.08;
    state.hitstop = 0.03;

    if (this.origType === 'fraction' && this.hp <= this.maxHp * this.splitThreshold && this.hp > 0 && !this.fractionTriggered) {
      this.fractionTriggered = true;
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < this.splitCount; i++) {
        const e = new Enemy(halfVal, this.x + rand(-20, 20), this.y + rand(-20, 20), 'normal');
        e.size *= 0.5;
        e.hp = Math.max(2, Math.floor(this.maxHp * 0.25));
        e.maxHp = e.hp;
        state.enemies.push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, 'FRACTURE!', '#888', 0.8, null, 14));
    }

    for (let i = 0; i < 5; i++) {
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        rand(-3, 3), rand(-3, 3),
        rand(2, 5), '#555', rand(0.2, 0.5)
      ));
    }

    state.particles.push(new DigitGlyph(
      this.x + rand(-8, 8), this.y + rand(-8, 8),
      Math.floor(dmg), 16 + Math.min(Math.floor(dmg / 5), 8),
      '#c44', 0.8
    ));

    playHit();
    if (this.hp <= 0) {
      this.die(playerRef);
    }
    return true;
  }

  die(playerRef) {
    if (this.dead) return;
    playerRef = playerRef || state.player;

    const shakeVal = SHAKE_MAP[this.origType] || 1;
    state.screenShake = Math.min(this.value * 0.05 * shakeVal, 3);
    playKill(playerRef ? playerRef.value : 0);

    if (this.origType === 'explosive') {
      playExplosion();
    }

    if (this.origType === 'splitter' && this.value > 3) {
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < 2; i++) {
        const e = new Enemy(halfVal, this.x + rand(-30, 30), this.y + rand(-30, 30), 'normal');
        e.size *= 0.65;
        e.hp = Math.max(3, Math.floor(e.hp * 0.6));
        e.maxHp = e.hp;
        state.enemies.push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, 'SPLIT!', '#666', 0.8, null, 16));
    }

    if (this.origType === 'infinity' && this.generation < this.splitGenerations
        && state.enemies.length < MAX_ENEMIES_HARD_CAP) {
      const childVal = Math.max(1, Math.floor(this.value * 0.6));
      for (let i = 0; i < 2; i++) {
        const e = new Enemy(childVal, this.x + rand(-25, 25), this.y + rand(-25, 25), 'infinity');
        e.size *= 0.7;
        e.generation = this.generation + 1;
        e.splitGenerations = this.splitGenerations;
        e.hp = Math.max(4, Math.floor(this.maxHp * 0.4));
        e.maxHp = e.hp;
        state.enemies.push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, '∞ ∞', '#555', 0.8, null, 16));
    }

    if (this.origType === 'fraction' && this.fractionTriggered === undefined) {
      this.fractionTriggered = true;
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < 3; i++) {
        const e = new Enemy(halfVal, this.x + rand(-20, 20), this.y + rand(-20, 20), 'normal');
        e.size *= 0.55;
        e.hp = Math.max(2, Math.floor(e.maxHp * 0.3));
        e.maxHp = e.hp;
        state.enemies.push(e);
      }
    }

    if (this.anomaly === 'recursive') {
      const copyVal = Math.max(1, Math.floor(this.value * 0.3));
      const e = new Enemy(copyVal, this.x + rand(-15, 15), this.y + rand(-15, 15), this.origType);
      e.size *= 0.65;
      e.hp = Math.max(3, Math.floor(e.hp * 0.5));
      e.maxHp = e.hp;
      state.enemies.push(e);
    }

    if (!state.fragmentsPickedUp) state.fragmentsPickedUp = [];
    const uncollectedIds = LEDGER_FRAGMENTS.filter(f => !state.fragmentsPickedUp.includes(f.id)).map(f => f.id);
    if (uncollectedIds.length > 0) {
      const dropChance = (state.wave >= 5 && state.wave % 5 === 0) ? 0.15 : 0.03;
      if (rng() < dropChance) {
        const fragId = uncollectedIds[randInt(0, uncollectedIds.length - 1)];
        state.pickups.push(new LedgerFragmentPickup(this.x + rand(-10, 10), this.y + rand(-10, 10), fragId));
      }
    }

    let absorbed = state.comboMilestones.has(10) ? Math.floor(this.value * 2) : this.value;
    if (playerRef.charCfg && playerRef.charCfg.absorbMult) absorbed = Math.floor(absorbed * playerRef.charCfg.absorbMult);
    playerRef.value += absorbed;
    playerRef.maxHp += absorbed * 0.1;
    if (playerRef.lifestealPct > 0) {
      playerRef.hp = Math.min(playerRef.maxHp, playerRef.hp + playerRef.maxHp * playerRef.lifestealPct);
    }
    state.score += absorbed * 10;
    state.kills++;
    state.combo++;
    state.comboTimer = Math.max(state.comboTimer, 2);
    if (playerRef.hasRelic && playerRef.hasRelic('leastCommonMult')) playerRef.dashCooldown = Math.max(0, playerRef.dashCooldown * 0.8);

    if (this.anomaly) {
      state.screenShake = Math.min(this.value * 0.08, 8);
      state.hitstop = 0.12;
      state.flashAlpha = Math.max(state.flashAlpha || 0, 0.15);
      for (let i = 0; i < 60; i++) {
        const a = rand(0, Math.PI * 2);
        const spd = rand(5, 15);
        state.particles.push(new Particle(
          this.x + rand(-8, 8), this.y + rand(-8, 8),
          Math.cos(a) * spd, Math.sin(a) * spd,
          rand(3, 10), ['#222','#444','#666','#888','#111'][randInt(0, 4)], rand(0.8, 2.0)
        ));
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        state.particles.push(new Particle(
          this.x + Math.cos(a) * 5, this.y + Math.sin(a) * 5,
          Math.cos(a) * rand(8, 16), Math.sin(a) * rand(8, 16),
          rand(5, 12), '#111', rand(0.6, 1.5)
        ));
      }
    }

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * (1 + this.value * 0.1),
        Math.sin(a) * (1 + this.value * 0.1),
        rand(2, 4), '#888', rand(0.3, 0.6)
      ));
    }

    for (let i = 0; i < 25; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(2, 8);
      state.particles.push(new Particle(
        this.x + rand(-5, 5), this.y + rand(-5, 5),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 8),
        ['#222', '#444', '#666', '#888'][randInt(0, 3)],
        rand(0.5, 1.2)
      ));
    }

    const numParts = this.displayNumber.split('');
    for (let i = 0; i < numParts.length; i++) {
      state.floatingTexts.push(new FloatingText(
        this.x + rand(-20, 20), this.y + rand(-20, 20),
        numParts[i], '#333', rand(0.8, 1.5), playerRef
      ));
    }

    if (BARKS[this.origType]) {
      state.floatingTexts.push(new FloatingText(
        this.x, this.y - this.size - 10,
        BARKS[this.origType], '#999', 2.0, null, 12
      ));
    }

    const digits = String(absorbed).split('');
    for (let i = 0; i < digits.length; i++) {
      const glyph = new DigitGlyph(
        this.x + rand(-10, 10), this.y + rand(-20, -10) - i * 2,
        digits[i], rand(22, 30), '#222', rand(1.0, 1.5)
      );
      glyph.vx = rand(-2, 2);
      glyph.vy = rand(-5, -2) - i * 0.5;
      state.particles.push(glyph);
    }

    for (let i = 0; i < 15; i++) {
      state.particles.push(new AbsorbParticle(
        this.x + rand(-10, 10), this.y + rand(-10, 10), playerRef
      ));
    }

    playerRef.hp = Math.min(playerRef.maxHp, playerRef.hp + 0.5);
    playerRef.killCounter++;

    if (rng() < 0.15) {
      state.pickups.push(new Pickup(
        this.x + rand(-30, 30), this.y + rand(-30, 30),
        rng() < 0.5 ? 'hp' : 'value'
      ));
    }
    if (rng() < 0.1) {
      state.pickups.push(new Pickup(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        'medkit'
      ));
    }
    if (rng() < 0.05) {
      state.powerups.push(new Powerup(
        this.x + rand(-20, 20), this.y + rand(-20, 20),
        ['dmg', 'speed', 'shield'][randInt(0, 2)]
      ));
    }

    this.dissolveTimer = 0.4;
  }

  update(dt) {
    if (this.dead) return false;
    if (this.dissolveTimer > 0) {
      this.dissolveTimer -= dt;
      if (this.dissolveTimer <= 0) {
        this.dissolveTimer = 0;
        this.dead = true;
      }
      return true;
    }
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    if (this.flashTimer > 0) this.flashTimer -= dt;
    if (this.spawnTimer > 0) this.spawnTimer -= dt;
    if (this.damageFlash > 0) this.damageFlash -= dt;
    this.wobble += dt * 2;
    this.contactCd = Math.max(0, (this.contactCd || 0) - dt);
    this.approachTimer += dt;

    const wobbleAmp = this.type === 'shooter' || this.type === 'tank' ? 0.1 : 0.2;
    this.x += Math.sin(this.wobble) * wobbleAmp;
    this.y += Math.cos(this.wobble * 0.7) * wobbleAmp;

    const player = state.player;
    if (!player) return true;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);

    const _origSpd = this.speed;
    if (this.slowTimer > 0) { this.slowTimer -= dt; this.speed = _origSpd * (this.slowFactor || 0.5); }

    this.useSkills(dt, player, d);

    if (this.type === 'shooter') {
      this.shootTimer -= dt;
      if (d > 0) {
        if (d > this.preferredDist) {
          this.x += (dx / d) * this.speed * 0.8;
          this.y += (dy / d) * this.speed * 0.8;
        } else if (d < this.preferredDist * 0.5) {
          this.x -= (dx / d) * this.speed * 0.6;
          this.y -= (dy / d) * this.speed * 0.6;
        }
        this.angle = Math.atan2(dy, dx);
      }
      if (this.shootTimer <= 0 && d < 500) {
        const count = this.splitFireCount > 0 ? 3 : 1;
        this.shootTimer = 2.0 + rand(0, 0.5);
        if (this.splitFireCount > 0) this.splitFireCount--;
        const baseAngle = Math.atan2(player.y - this.y, player.x - this.x);
        for (let i = 0; i < count; i++) {
          const angle = count === 1 ? baseAngle : baseAngle + (i - 1) * 0.25;
          state.projectiles.push(new EnemyProjectile(this.x, this.y, angle, this.value));
        }
      }
    } else if (this.type === 'negative') {
      if (d < this.drainRadius && player.value > 0) {
        const drainAmt = this.drainRate * dt;
        player.value = Math.max(0, player.value - drainAmt);
        state.score = Math.max(0, state.score - drainAmt * 5);
        for (let i = 0; i < 2; i++) {
          state.particles.push(new Particle(
            player.x + rand(-5, 5), player.y + rand(-5, 5),
            rand(-1, 1), rand(-1, 1),
            rand(2, 4), 'rgba(100,100,100,0.3)', rand(0.3, 0.6)
          ));
        }
        this._drainTick = (this._drainTick || 0) - dt;
        if (this._drainTick <= 0) {
          this._drainTick = 0.25;
          state.floatingTexts.push(new FloatingText(player.x, player.y - player.size - 12, `−${Math.round(drainAmt * 4)}`, 'rgba(100,100,100,0.85)', 0.5, null, 12));
        }
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'imaginary') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phaseTimer = this.phaseInterval;
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
      this.angle += dt * 0.8;
    } else if (this.type === 'prime') {
      this.vulnerableTimer -= dt;
      if (this.vulnerableTimer <= 0) {
        this.comboCount = 0;
        this.primeHitBy = new Set();
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'exponent') {
      this.growthTimer -= dt;
      if (this.growthTimer <= 0) {
        this.growthTimer = this.growthInterval;
        this.growthCount++;
        this.size *= this.growthFactor;
        this.maxHp = Math.floor(this.maxHp * this.growthFactor);
        this.hp = Math.min(this.hp + Math.floor(this.maxHp * 0.1), this.maxHp);
        this.speed *= 1.05;
        if (this.growthCount <= 3) {
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `×${this.growthFactor.toFixed(2)}`, '#888', 0.8, null, 14));
        }
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'infinity') {
      if (d > 0) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
      this.angle += dt * 0.2;
    } else if (this.type === 'dasher') {
      this.dashTimer -= dt;
      if (this.dashWindup > 0) {
        this.dashWindup -= dt;
        if (this.dashWindup <= 0) {
          this.dashing = true;
          const pdx = player.x - this.x;
          const pdy = player.y - this.y;
          const pd = Math.hypot(pdx, pdy);
          if (pd > 0) {
            this.x += (pdx / pd) * this.dashRange;
            this.y += (pdy / pd) * this.dashRange;
          }
          for (let i = 0; i < 8; i++) {
            state.particles.push(new Particle(this.x, this.y, rand(-6, 6), rand(-6, 6), rand(2, 4), '#666', rand(0.2, 0.4)));
          }
          this.dashing = false;
        }
      } else {
        if (this.dashTimer <= 0) {
          this.dashTimer = rand(3, 5);
          this.dashWindup = 0.6;
        }
        if (d > 0) {
          this.x += (dx / d) * this.speed;
          this.y += (dy / d) * this.speed;
        }
      }
      this.angle += dt * 0.5;
    } else if (this.type === 'bomber') {
      this.bombTimer -= dt;
      if (this.bombTimer <= 0) {
        this.bombTimer = rand(4, 6);
        state.projectiles.push(new BombProjectile(this.x, this.y, this.value));
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'voidcaller') {
      this.voidTimer -= dt;
      if (this.voidTimer <= 0) {
        this.voidTimer = rand(6, 8);
        const targetX = player.x + rand(-100, 100);
        const targetY = player.y + rand(-100, 100);
        state.projectiles.push(new BlackHoleZone(clamp(targetX, 30, W - 30), clamp(targetY, 30, H - 30), this.value));
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
      this.angle += dt * 0.5;
    } else if (this.type === 'elite') {
      if (this.surgeCharging) {
        this.surgeCharge -= dt;
        if (this.surgeCharge <= 0) {
          this.surgeCharging = false;
          state.screenShake = Math.min(state.screenShake + 2, 6);
          for (let i = 0; i < 20; i++) {
            const a = rand(0, Math.PI * 2);
            state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8), rand(3, 6), '#666', rand(0.3, 0.7)));
          }
          const surgeD = this.size * 3;
          const sd = Math.hypot(player.x - this.x, player.y - this.y);
          if (sd < surgeD && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
            player.takeDamage(this.damage * 0.6);
            const pushAngle = Math.atan2(player.y - this.y, player.x - this.x);
            player.x += Math.cos(pushAngle) * 30;
            player.y += Math.sin(pushAngle) * 30;
            state.floatingTexts.push(new FloatingText(player.x, player.y - 20, 'SURGE', '#c44', 0.6, null, 14));
          }
        }
      } else {
        if (this.skillTimer <= 0 && d < this.size * 4) {
          this.skillTimer = rand(4, 7);
          this.surgeCharging = true;
          this.surgeCharge = 0.6;
        }
        if (d > 0) {
          this.x += (dx / d) * this.speed;
          this.y += (dy / d) * this.speed;
        }
        this.angle += dt * 0.5;
      }
    } else if (this.type === 'kMelee') {
      this.meleeCooldown -= dt;
      if (this.meleeTimer > 0) this.meleeTimer -= dt;
      if (d > 0) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
      this.angle += dt * 0.5;
      const reach = this.size + player.size * 0.5 + 6;
      if (d < reach) {
        if (this.meleeCooldown <= 0) {
          this.meleeTimer = 0.18;
          player.takeDamage(this.damage * 0.4);
          this.meleeCooldown = 0.8;
          const pushA = Math.atan2(dy, dx);
          this.x -= Math.cos(pushA) * 6;
          this.y -= Math.sin(pushA) * 6;
        }
      }
    } else if (this.type === 'kRanged') {
      this.shootTimer -= dt;
      if (d > 0) {
        if (d > this.preferredDist) {
          this.x += (dx / d) * this.speed * 0.8;
          this.y += (dy / d) * this.speed * 0.8;
        } else if (d < this.preferredDist * 0.5) {
          this.x -= (dx / d) * this.speed * 0.6;
          this.y -= (dy / d) * this.speed * 0.6;
        }
        this.angle = Math.atan2(dy, dx);
      }
      if (this.shootTimer <= 0 && d < 500) {
        const angle = Math.atan2(player.y - this.y, player.x - this.x);
        state.projectiles.push(new EnemyProjectile(this.x, this.y, angle, this.value));
        this.shootTimer = this.shootInterval || 1.8;
      }
      this.angle += dt * 0.3;
    } else {
      if (d > 0) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
      this.angle += dt * 0.5;
    }

    this.x = clamp(this.x, -20, W + 20);
    this.y = clamp(this.y, -20, H + 20);

    // Edge redirect: if at clamped edge, nudge toward player
    if (player) {
      if ((this.x <= -15 || this.x >= W + 15) || (this.y <= -15 || this.y >= H + 15)) {
        const pdx = player.x - this.x;
        const pdy = player.y - this.y;
        const pd = Math.hypot(pdx, pdy);
        if (pd > 0) {
          this.x += (pdx / pd) * this.speed * 0.5;
          this.y += (pdy / pd) * this.speed * 0.5;
        }
      }
    }

    const finalD = Math.hypot(player.x - this.x, player.y - this.y);
    if (finalD < this.size * 0.5 + player.size * 0.3 && this.contactCd <= 0) {
      if (!(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        player.takeDamage(this.damage * 0.3);
        if (this.type === 'negative') {
          player.ledgerDeficit = 3.0;
        }
        this.contactCd = 0.5;
      }
    }

    this.speed = _origSpd;
    return true;
  }

  useSkills(dt, player, d) {
    this.skillTimer -= dt;
    if (this.skillTimer > 0) return;

    if (this.type === 'normal') {
      this.skillTimer = rand(4, 7);
      const count = rng() < 0.5 ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const fx = this.x + rand(-40, 40);
        const fy = this.y + rand(-40, 40);
        const fodder = new Enemy(1, fx, fy, 'fast');
        fodder.size = 14;
        fodder.hp = 1;
        fodder.maxHp = 1;
        fodder.displayNumber = String(this.value % 10 + 1);
        state.enemies.push(fodder);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '+1', '#888', 0.6, null, 12));
    }

    if (this.type === 'tank') {
      this.skillTimer = rand(3, 5);
      this.ledgerStacks = Math.min(5, (this.ledgerStacks || 0) + 1);
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `LEDGER ×${this.ledgerStacks}`, '#555', 0.5, null, 11));
    }

    if (this.type === 'shooter') {
      this.skillTimer = rand(5, 8);
      this.splitFireCount = 3;
    }
  }

  draw() {
    if (this.dead) return;
    ctx.save();
    ctx.translate(this.x, this.y);

    if (this.spawnTimer > 0) {
      const spawnProgress = 1 - (this.spawnTimer / 0.3);
      ctx.globalAlpha = spawnProgress;
      const spawnScale = 0.5 + spawnProgress * 0.5;
      ctx.scale(spawnScale, spawnScale);
    }

    if (this.type === 'elite') {
      const eliteGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, this.size * 1.5);
      eliteGrad.addColorStop(0, 'rgba(180, 150, 50, 0.12)');
      eliteGrad.addColorStop(1, 'rgba(180, 150, 50, 0)');
      ctx.fillStyle = eliteGrad;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.hitFlash > 0) ctx.globalAlpha = 0.5;

    const bgSize = this.size * 0.9;
    ctx.strokeStyle = `rgba(0,0,0,${this.hitFlash > 0 ? 0.15 : 0.06})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
    ctx.stroke();

    if (this.type === 'fast') {
      ctx.strokeStyle = 'rgba(0,0,0,0.04)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'tank') {
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'fraction') {
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'negative') {
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 1.1, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'imaginary') {
      if (this.phaseTimer > this.phaseInterval * 0.5) {
        ctx.globalAlpha = 0.3;
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.05)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'prime') {
      const primePulse = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + primePulse * 0.08})`;
      ctx.lineWidth = this.vulnerableTimer > 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'exponent') {
      const growthRing = Math.min(this.growthCount, 3);
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + growthRing * 0.02})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + growthRing * 4, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'infinity') {
      const infPulse = Math.sin(Date.now() * 0.004) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + infPulse * 0.06})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.65, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'shooter') {
      // Wind-up telegraph before Split Fire triggers, so the spread is dodgeable on read.
      if (this.shootTimer < 0.5) {
        const tp = 1 - this.shootTimer / 0.5;
        ctx.strokeStyle = `rgba(180,80,40,${0.08 + tp * 0.22})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 6 + tp * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'splitter') {
      // Hairline cracks that grow as it takes damage, so the split reads ahead of time.
      const dmgPct = 1 - this.hp / this.maxHp;
      const cracks = Math.floor(dmgPct * 4);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      for (let i = 0; i < cracks; i++) {
        const a = (i / 4) * Math.PI * 2 + this.size;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * bgSize, Math.sin(a) * bgSize);
        ctx.stroke();
      }
    } else if (this.type === 'bomber') {
      if (this.bombTimer < 1.0) {
        const bp = 1 - this.bombTimer / 1.0;
        ctx.strokeStyle = `rgba(136,68,68,${0.1 + bp * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3 + bp * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      const bombPulse = Math.sin(Date.now() * 0.008) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(136,68,68,${0.05 + bombPulse * 0.08})`;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (this.type === 'explosive') {
      const fz = Math.sin(Date.now() * 0.01) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(200,40,40,${0.08 + fz * 0.25})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + fz * 4, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'dasher') {
      if (this.dashWindup > 0) {
        const wp = 1 - this.dashWindup / 0.6;
        ctx.strokeStyle = `rgba(100,100,100,${0.1 + wp * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3 + wp * 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'voidcaller') {
      const vp = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(20,20,20,${0.06 + vp * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(20,20,20,${0.04 + vp * 0.06})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'elite') {
      const ep = Math.sin(Date.now() * 0.006) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(150,40,40,${0.06 + ep * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'kMelee') {
      // Jagged double ring + crosshair tick to signal a sword enemy (dark, no new palette).
      ctx.strokeStyle = 'rgba(0,0,0,0.10)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 8, 0, Math.PI * 2);
      ctx.stroke();
      const tick = 3 + (this.meleeTimer > 0 ? 3 : 0);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -(bgSize + 8));
      ctx.lineTo(0, -(bgSize + 8 - tick));
      ctx.moveTo(bgSize + 8, 0);
      ctx.lineTo(bgSize + 8 - tick, 0);
      ctx.stroke();
    } else if (this.type === 'kRanged') {
      // Subtle always-on sight ring + tick to signal a gunner (dark palette only).
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.20)';
      ctx.lineWidth = 1;
      const sight = bgSize + 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(this.angle) * sight, Math.sin(this.angle) * sight);
      ctx.lineTo(Math.cos(this.angle) * (sight + 4), Math.sin(this.angle) * (sight + 4));
      ctx.stroke();
    }

    if (this.anomaly) {
      const glitch = rng() < 0.1 ? 2 : 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.08 + glitch * 0.04})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([glitch > 0 ? 1 : 3, glitch > 0 ? 2 : 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + glitch, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      ctx.strokeStyle = `rgba(0,0,0,${0.03 * this.ledgerStacks})`;
      ctx.lineWidth = this.ledgerStacks;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + this.ledgerStacks * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.type === 'shield' && this.fractureStacks < this.maxFractureStacks) {
      ctx.strokeStyle = `rgba(100,100,100,${0.04 * (this.maxFractureStacks - this.fractureStacks)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (this.type === 'elite' && this.surgeCharging) {
      const surgePct = 1 - this.surgeCharge / 0.6;
      ctx.strokeStyle = `rgba(180,60,60,${0.08 + surgePct * 0.12})`;
      ctx.lineWidth = 2 + surgePct * 3;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5 + surgePct * this.size * 2, 0, Math.PI * 2 * surgePct);
      ctx.stroke();
    }

    if (this.flashTimer > 0) {
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = Math.min(this.flashTimer * 6, 0.8);
      ctx.beginPath();
      ctx.arc(0, 0, this.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (this.dissolveTimer > 0) {
      const progress = 1 - this.dissolveTimer / 0.4;
      ctx.save();
      ctx.globalAlpha = 1 - progress;
      ctx.scale(1 - progress * 0.5, 1 - progress * 0.5);
      ctx.fillStyle = `rgba(255,255,255,${progress * 0.6})`;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1 + progress * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const hpW = this.size * 1.2;
    const hpH = 3;
    const hpY = -this.size * 0.8;
    ctx.fillStyle = '#ddd';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = this.type === 'tank' ? '#555' : '#333';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);

    const fontSize = Math.max(14, this.size * 0.5);
    ctx.font = `${fontSize * (state.textScale || 1)}px ${this.font}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = this.hitFlash > 0 ? '#c44' : '#333';
    ctx.fillText(this.displayNumber, 0, 1);

    if (this.damageFlash > 0) {
      ctx.globalAlpha = this.damageFlash / 0.08 * 0.6;
      ctx.fillStyle = '#fff';
      ctx.fillText(this.displayNumber, 0, 1);
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = '#999';
    ctx.font = `${fontSize * 0.4 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(`(${this.value})`, 0, this.size * 0.2);

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      const dr = Math.min(this.ledgerStacks * 15, 60);
      ctx.fillStyle = '#555';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`−${dr}%`, 0, hpY - 3);
    }
    if (this.type === 'prime' && this.vulnerableTimer > 0) {
      ctx.fillStyle = '#a40';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${this.comboRequired - this.comboCount} more`, 0, hpY - 3);
    }

    ctx.restore();
  }
}




// === js/enemy-projectile.js ===

class EnemyProjectile {
  constructor(x, y, angle, value) {
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * (4 + value * 0.08);
    this.vy = Math.sin(angle) * (4 + value * 0.08);
    this.size = 5 + Math.min(value * 0.1, 5);
    this.value = value;
    this.alive = true;
    this.life = 3;
    this.trail = [];
  }
  update(dt) {
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 5) this.trail.shift();
    this.x += this.vx; this.y += this.vy;
    this.life -= dt;
    if (this.life <= 0 || this.x < -30 || this.x > W + 30 || this.y < -30 || this.y > H + 30) {
      this.alive = false;
    }
    const player = state.player;
    if (player && dist(this, player) < this.size + player.size * 0.25) {
      const dmgMult = Math.pow(1.15, state.kills / 10) ** 0.4;
      player.takeDamage(this.value * 5.0 * dmgMult);
      for (let i = 0; i < 6; i++) {
        state.particles.push(new Particle(this.x, this.y, rand(-3, 3), rand(-3, 3), rand(2, 4), '#666', rand(0.2, 0.4)));
      }
      this.alive = false;
    }
  }
  draw() {
    for (let i = 0; i < this.trail.length; i++) {
      const alpha = (i / this.trail.length) * 0.5;
      ctx.fillStyle = `rgba(0,0,0,${alpha})`;
      const s = this.size * (i / this.trail.length) * 0.8 + 2;
      ctx.beginPath();
      ctx.arc(this.trail[i].x, this.trail[i].y, s, 0, Math.PI * 2);
      ctx.fill();
    }
    const pulse = Math.sin(Date.now() * 0.01) * 0.15 + 0.85;
    ctx.fillStyle = `rgba(0,0,0,${0.06 * pulse})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size + 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(this.x, this.y, Math.max(3, this.size * 0.6), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#888';
    ctx.font = `${9 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(this.value, this.x, this.y - this.size - 2);
  }
}


// === js/boss.js ===

const BOSS_IDENTITIES = {
  5:  { symbol: '+', name: 'The Adder',         symbolLabel: '+ ADDER' },
  10: { symbol: '−', name: 'The Subtractor',    symbolLabel: '− SUBTRACTOR' },
  15: { symbol: '×', name: 'Multiplier Court',  symbolLabel: '× MULTIPLIER' },
  20: { symbol: '÷', name: 'The Divider',       symbolLabel: '÷ DIVIDER' },
  25: { symbol: '?', name: 'UNDEFINED',         symbolLabel: '? UNDEFINED' }
};

class Boss {
  constructor(value, x, y, wave) {
    this.x = x; this.y = y;
    this.value = value;
    this.wave = wave;
    const bossWave = wave - (wave % 5) || 5;
    this.identity = BOSS_IDENTITIES[bossWave] || BOSS_IDENTITIES[5];
    this.hp = value * 10;
    this.maxHp = this.hp;
    this.size = 60 + Math.min(value * 0.3, 40);
    this.speed = 0.4 + Math.min(value * 0.005, 0.6);
    this.damage = (5 + value * 0.5) * 5;
    this.type = 'boss';
    this.font = NUMBER_FONTS[randInt(0, NUMBER_FONTS.length - 1)];
    this.angle = 0;
    this.wobble = rand(0, 100);
    this.hitFlash = 0;
    this.dead = false;
    this.phase = 1;
    this.attackTimer = 2.0 + rand(0, 1);
    this.displayNumber = this.identity.symbol;
    this.chargeDir = 0;
    this.charging = false;
    this.chargeTimer = 0;
    this.summonTimer = 0;
    this.splitTriggered = false;
    this.hazardTimer = 0;
    this.hazards = [];
    this.undefinedTimer = 0;
    this.undefinedTarget = randInt(10, 100);
    this.undefinedInvulnTimer = 0;
    this.transitioning = false;
    this.phaseTransitionTimer = 0;
    this.telegraphTimer = 0;
  }

  takeDamage(dmg, playerRef) {
    if (this.dead) return false;
    playerRef = playerRef || state.player;
    const bossWave = this.wave - (this.wave % 5) || 5;
    if (bossWave === 25 && this.undefinedInvulnTimer <= 0) {
      const val = Math.floor(playerRef ? playerRef.value : 0);
      if (Math.abs(val - this.undefinedTarget) > 5) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `≠ ${this.undefinedTarget}`, '#bbb', 0.3, null, 14));
        return true;
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 30, `= ${this.undefinedTarget}`, '#444', 0.5, null, 16));
      this.undefinedInvulnTimer = 1.0;
    }
    this.hp -= dmg * 0.5;
    this.hitFlash = 0.1;
    state.hitstop = 0.05;
    for (let i = 0; i < 8; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-5, 5), rand(-5, 5),
        rand(3, 7), '#444', rand(0.2, 0.5)
      ));
    }
    if (this.hp <= 0) this.die(playerRef);
    return true;
  }

  die(playerRef) {
    if (this.dead) return;
    playerRef = playerRef || state.player;
    this.dead = true;
    
    const remainingBosses = state.enemies.filter(e => e instanceof Boss && !e.dead && e !== this);
    if (remainingBosses.length === 0) {
      state.bossActive = false;
    }
    
    state.bossesDefeated = (state.bossesDefeated || 0) + 1;
    state.screenShake = 10;
    state.flashAlpha = 0.6;
    state.hitstop = 0.15;
    state.cameraZoom = 2.0;
    hideBossNameplate();

    const absorbed = this.value * 3;
    playerRef.value += absorbed;
    playerRef.maxHp += absorbed * 0.2;
    state.score += absorbed * 20;
    state.kills++;
    state.combo += 5;
    state.comboTimer = 3;

    for (let i = 0; i < 60; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(3, 12);
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(4, 12),
        ['#222', '#444', '#666', '#888'][randInt(0, 3)],
        rand(0.8, 2.0)
      ));
    }

    const bossWave = state.wave - (state.wave % 5) || 5;
    const defLine = BOSS_DEFEAT_LINES[bossWave] || '...it returns to nothing.';
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 90, defLine, '#777', 3.0, null, 16));
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `ABSORBED! +${absorbed}`, '#111', 2.5, null, 36));
    playKill(playerRef ? playerRef.value : 0);
    setTimeout(() => playKill(playerRef ? playerRef.value : 0), 150);
  }

  update(dt) {
    if (this.dead) return false;
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    if (this.telegraphTimer > 0) this.telegraphTimer -= dt;
    this.wobble += dt * 2;

    const player = state.player;
    if (!player) return true;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);
    const bossWave = this.wave - (this.wave % 5) || 5;

    if (this.hp <= this.maxHp * 0.5 && this.phase === 1 && !this.transitioning && bossWave !== 15) {
      this.transitioning = true;
      this.phaseTransitionTimer = 1.0;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, '⚠ WARNING', '#ff4444', 1.2, null, 32));
    }
    if (this.transitioning) {
      this.phaseTransitionTimer -= dt;
      if (this.phaseTransitionTimer <= 0) {
        this.transitioning = false;
        this.phase = 2;
        playBossPhaseStinger();
        state.screenShake = 15;
        state.flashAlpha = 0.8;
        state.hitstop = 0.12;
        state.floatingTexts.push(new FloatingText(W / 2, H / 2, '⚠ PHASE 2: UNLEASHED', '#ff2222', 1.5, null, 36));
        for (let i = 0; i < 40; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(
            this.x, this.y, Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
            rand(3, 8), '#ff4444', rand(0.3, 0.6)
          ));
        }
      }
    }

    if (this.charging) {
      this.x += Math.cos(this.chargeDir) * this.speed * 4;
      this.y += Math.sin(this.chargeDir) * this.speed * 4;
      this.chargeTimer -= dt;
      if (this.chargeTimer <= 0) this.charging = false;
    } else {
      this.attackTimer -= dt;
      if (this.attackTimer <= 0 && d < 350) {
        this.chargeDir = Math.atan2(dy, dx);
        this.charging = true;
        this.telegraphTimer = 0.15;
        this.chargeTimer = 0.3 + rand(0, 0.2);
        this.attackTimer = (bossWave === 25 ? 1.5 : 2.5) + rand(0, 1);
        state.cameraZoom = Math.max(state.cameraZoom || 0, 0.6);
        for (let i = 0; i < 10; i++) {
          state.particles.push(new Particle(
            this.x + rand(-10, 10), this.y + rand(-10, 10),
            rand(-1, 1), rand(-1, 1),
            rand(3, 8), '#666', rand(0.4, 0.8)
          ));
        }
      }
      if (d > 0 && !this.charging) {
        this.x += (dx / d) * this.speed;
        this.y += (dy / d) * this.speed;
      }
    }

    if (bossWave === 5) {
      this.summonTimer -= dt;
      if (this.summonTimer <= 0 && state.enemies.length < 12) {
        this.summonTimer = 4.0;
        const minion = new Enemy(Math.max(1, Math.floor(this.value * 0.15)), this.x + rand(-40, 40), this.y + rand(-40, 40), 'normal');
        state.enemies.push(minion);
      }
    }

    if (bossWave === 10) {
      if (d < 150 && player.value > 0 && !(player.invincible > 0)) {
        const drainAmt = 1.5 * dt;
        player.value = Math.max(0, player.value - drainAmt);
        for (let i = 0; i < 3; i++) {
          state.particles.push(new Particle(
            player.x + rand(-8, 8), player.y + rand(-8, 8),
            rand(-1, 1), rand(-1, 1),
            rand(2, 4), 'rgba(100,80,80,0.3)', rand(0.3, 0.6)
          ));
        }
      }
    }

    if (bossWave === 15 && !this.splitTriggered && this.hp <= this.maxHp * 0.5) {
      this.splitTriggered = true;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, '× ×', '#555', 1.0, null, 28));
      for (let i = 0; i < 2; i++) {
        const copy = new Boss(this.value, this.x + rand(-30, 30), this.y + rand(-30, 30), this.wave);
        copy.hp = Math.floor(this.maxHp * 0.3);
        copy.maxHp = copy.hp;
        copy.size = this.size * 0.7;
        copy.speed = this.speed * 1.3;
        copy.splitTriggered = true;
        state.enemies.push(copy);
      }
      this.hp = 0;
      this.dead = true;
      return true;
    }

    if (bossWave === 20) {
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = 3.0;
        const hx = rand(80, W - 80);
        const hy = rand(80, H - 80);
        this.hazards.push({ x: hx, y: hy, radius: 60, life: 4.0 });
        state.floatingTexts.push(new FloatingText(hx, hy - 20, '÷ ZONE', '#888', 0.8, null, 14));
      }
      this.hazards = this.hazards.filter(h => {
        h.life -= dt;
        if (h.life > 0 && player && Math.hypot(player.x - h.x, player.y - h.y) < h.radius) {
          player.takeDamage(this.damage * 0.3 * dt);
        }
        return h.life > 0;
      });
    }

    if (bossWave === 25) {
      this.undefinedTimer += dt;
      if (this.undefinedTimer > 0.5) {
        this.undefinedTimer = 0;
        this.undefinedTarget = randInt(10, Math.max(20, Math.floor(player.value * 0.5 + 10)));
      }
      this.undefinedInvulnTimer -= dt;
    }

    this.x = Math.max(-60, Math.min(W + 60, this.x));
    this.y = Math.max(-60, Math.min(H + 60, this.y));

    const finalD = Math.hypot(player.x - this.x, player.y - this.y);
    if (finalD < this.size * 0.4 + player.size * 0.3) {
      if (!(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        if (bossWave === 10) {
          if (player.value > 0 && !(player.invincible > 0)) player.value = Math.max(0, player.value - this.damage * 0.5);
        } else {
          player.takeDamage(this.damage * (this.charging ? 2 : 0.5));
        }
      }
    }

    return true;
  }

  draw() {
    if (this.dead) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.hitFlash > 0) ctx.globalAlpha = 0.7;

    const bossWave = this.wave - (this.wave % 5) || 5;
    const pulse = Math.sin(Date.now() * 0.003) * 0.5 + 0.5;

    if (bossWave === 5) {
      for (let i = 0; i < 3; i++) {
        const r = this.size * (0.8 + i * 0.3 + pulse * 0.1);
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + i * 0.025})`;
        ctx.lineWidth = 1.5 + i * 0.5;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (bossWave === 10) {
      ctx.strokeStyle = `rgba(0,0,0,${0.06 + pulse * 0.04})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.7, 0, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.0, Math.PI * 0.3, Math.PI * 1.8);
      ctx.stroke();
    } else if (bossWave === 15) {
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + pulse * 0.04})`;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const r = this.size * (0.8 + i * 0.25);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + pulse * 0.03})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-this.size * 0.6, 0); ctx.lineTo(this.size * 0.6, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -this.size * 0.6); ctx.lineTo(0, this.size * 0.6); ctx.stroke();
    } else if (bossWave === 20) {
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + pulse * 0.04})`;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, this.size * (0.7 + i * 0.25), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    } else if (bossWave === 25) {
      const glitch = rng() < 0.15 ? rand(-5, 5) : 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.06 + pulse * 0.06})`;
      ctx.lineWidth = 1.5 + rng() * 2;
      ctx.beginPath();
      ctx.arc(glitch, glitch * 0.5, this.size * (0.7 + pulse * 0.3), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + rng() * 0.05})`;
      ctx.setLineDash([randInt(1, 5), randInt(1, 5)]);
      ctx.beginPath();
      ctx.arc(-glitch * 0.5, glitch, this.size * (0.85 + pulse * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const hpW = this.size * 1.6;
    const hpH = 5;
    const hpY = -this.size - 15;
    ctx.fillStyle = '#ccc';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = bossWave === 25 ? (Math.sin(Date.now() * 0.01) > 0 ? '#555' : '#222') : '#222';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);

    const fontSize = this.size * 0.5;
    ctx.font = `bold ${fontSize * (state.textScale || 1)}px ${this.font}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = this.hitFlash > 0 ? '#c44' : '#111';
    ctx.fillText(this.displayNumber, 0, 2);

    ctx.fillStyle = '#555';
    ctx.font = `${fontSize * 0.3 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(this.identity.symbolLabel, 0, this.size * 0.35);

    if (bossWave === 25 && this.undefinedInvulnTimer <= 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`? = ${this.undefinedTarget}`, 0, -this.size - 22);
    }

    if (bossWave === 20) {
      for (const h of this.hazards) {
        const hp = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + hp * 0.06})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(h.x - this.x, h.y - this.y, h.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, this.size);
    grad.addColorStop(0, 'rgba(0,0,0,0.06)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();

    if (this.telegraphTimer > 0) {
      const progress = this.telegraphTimer / 0.15;
      ctx.save();
      ctx.strokeStyle = `rgba(255,50,50,${progress * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1 + (1 - progress) * 3), 0, Math.PI * 2);
      ctx.stroke();
      if (state.player) {
        const dx = state.player.x - this.x;
        const dy = state.player.y - this.y;
        const angle = Math.atan2(dy, dx);
        const len = this.size * 2;
        ctx.strokeStyle = `rgba(255,50,50,${progress * 0.3})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * this.size, Math.sin(angle) * this.size);
        ctx.lineTo(Math.cos(angle) * len, Math.sin(angle) * len);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (this.transitioning) {
      const pulse = Math.sin(Date.now() * 0.008) * 0.3 + 0.7;
      ctx.strokeStyle = `rgba(255,0,0,${0.5 * pulse})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 2.5 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }
}


// === js/katana-player.js ===
// katana-player.js — Workstream 1 Katana-Zero-style gameplay refactor.
// Replaces the old Player (commented out by another workstream). Top-down game:
// no global gravity. Movement/feel values are PLACEHOLDERs flagged for tuning.


class KatanaPlayer {
  // ── PLACEHOLDER tuning constants — tune later ──
  static JUMP_VZ = 620;          // initial upward velocity (px/s)
  static GRAVITY_RISE = 1400;    // gravity while rising (px/s^2)
  static GRAVITY_FALL = 2400;    // gravity while falling (px/s^2)
  static DASH_DIST = 150;        // dash travel distance (px)
  static DASH_TIME = 0.12;       // dash duration (s)
  static DASH_CD = 0.9;          // dash cooldown (s)
  static DASH_IFRAME = 0.18;     // i-frames granted by dash (s)
  static JUMP_IFRAME = 0.12;     // i-frames while airborne (s)
  static PISTOL_CD = 0.18;       // pistol cooldown (s)
  static SWORD_CD = 0.32;        // sword cooldown (s)
  static PISTOL_DMG = 14;        // base pistol damage (scaled by effectiveValue)
  static SWORD_DMG = 18;         // base sword damage (scaled by effectiveValue)
  static COUNTER_BASE = 45;      // counter base damage
  static COUNTER_SCALE = 3.5;    // counter damage per effectiveValue
  static SLASH_RADIUS = 70;      // melee hit radius
  static SLASH_ARC = 0.6;        // melee half-arc (rad)
  static MOVE_SPEED = 3.4;       // top-down move speed
  static PERFECT_DODGE_WINDOW = 1.2;
  static DASH_NEAR_DIST = 65;    // enemy.size + this = perfect-dodge trigger range

  constructor(charId) {
    const charCfg = CHARACTERS[charId] || CHARACTERS['0'];
    this.charCfg = charCfg;
    this.x = W / 2;
    this.y = H / 2;
    this.value = charCfg.startValue || 0;
    this.maxHp = 70;
    this.hp = 70;
    this.size = 40;
    this.baseSize = 40;

    // Movement feel (PLACEHOLDER — keep property name `speed` for wasd.test)
    this.speed = KatanaPlayer.MOVE_SPEED;

    // Cooldowns / timers read by other modules
    this.invincible = 0;
    this.perfectDodgeWindow = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.pistolCooldown = 0;
    this.swordCooldown = 0;
    this.attackDuration = 0;
    this.killCounter = 0;
    this.lifestealPct = 0;        // default 0
    this.phaseIntangible = false; // default false

    // Aim + slash visuals
    this.angle = 0;
    this.slashAngle = 0;
    this.slashRadius = KatanaPlayer.SLASH_RADIUS;
    this.slashActive = false;
    this.dashing = false;
    this.dashDir = { x: 0, y: 0 };
    this.nearEnemyDuringDash = null;

    // Z-axis hop (top-down, no global gravity)
    this.z = 0;
    this.vz = 0;
    this.jumping = false;

    // Visual trail state (reused by draw())
    this.trail = [];
    this.dashTrail = [];

    // Buffs kept minimal (no relics/skills in this workstream)
    this.dmgBuff = 1;
    this.shieldHp = 0;
  }

  update(dt) {
    // Decay timers
    this.pistolCooldown = Math.max(0, this.pistolCooldown - dt);
    this.swordCooldown = Math.max(0, this.swordCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invincible = Math.max(0, this.invincible - dt);
    this.perfectDodgeWindow = Math.max(0, this.perfectDodgeWindow - dt);
    this.attackDuration = Math.max(0, this.attackDuration - dt);

    // Z-hop physics
    if (this.jumping) {
      const g = this.vz > 0 ? KatanaPlayer.GRAVITY_RISE : KatanaPlayer.GRAVITY_FALL;
      this.vz -= g * dt;
      this.z += this.vz * dt;
      this.invincible = Math.max(this.invincible, KatanaPlayer.JUMP_IFRAME);
      if (this.z <= 0) {
        this.z = 0;
        this.vz = 0;
        this.jumping = false;
      }
    }

    // Dash movement
    if (this.dashTimer > 0) {
      const dashSpd = KatanaPlayer.DASH_DIST / KatanaPlayer.DASH_TIME;
      this.x += this.dashDir.x * dashSpd * dt;
      this.y += this.dashDir.y * dashSpd * dt;
      this.dashTimer -= dt;
      this.invincible = Math.max(this.invincible, KatanaPlayer.DASH_IFRAME);
      this.dashTrail.push({ x: this.x, y: this.y, alpha: 0.5 });
      if (this.dashTimer <= 0) {
        this.dashing = false;
        this.nearEnemyDuringDash = null;
      }
    } else {
      // WASD movement (identical semantics to old Player for wasd.test)
      this.dashing = false;
      const kb = (window.keyBindings) || {};
      const moveUp = kb.moveUp || ['w', 'arrowup'];
      const moveDown = kb.moveDown || ['s', 'arrowdown'];
      const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
      const moveRight = kb.moveRight || ['d', 'arrowright'];
      let dx = 0, dy = 0;
      if (moveUp.some(k => window.keys && window.keys[k])) dy = -1;
      if (moveDown.some(k => window.keys && window.keys[k])) dy = 1;
      if (moveLeft.some(k => window.keys && window.keys[k])) dx = -1;
      if (moveRight.some(k => window.keys && window.keys[k])) dx = 1;
      if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }
      this.x += dx * this.speed * dt * 60;
      this.y += dy * this.speed * dt * 60;
    }

    // Clamp to arena
    this.x = clamp(this.x, this.size / 2, W - this.size / 2);
    this.y = clamp(this.y, this.size / 2, H - this.size / 2);

    // Optional natural HP regen
    if (this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 0.02);

    // Aim toward mouse when not dashing
    if (!this.dashing) {
      this.angle = Math.atan2(
        (window.mouseY || H / 2) - this.y,
        (window.mouseX || W / 2) - this.x
      );
    }

    // Value-based size growth
    this.size = this.baseSize + Math.min(this.value * 0.3, 60);

    // Slash visual active flag
    this.slashActive = this.attackDuration > 0;

    // Fade dash trail
    this.dashTrail = this.dashTrail.filter(g => { g.alpha -= dt * 3; return g.alpha > 0; });
  }

  // ── Combat ──────────────────────────────────────────────────────────────

  shootPistol(angle) {
    if (this.perfectDodgeWindow > 0) {
      this.executeCounter(angle);
      return true;
    }
    if (this.pistolCooldown > 0) return false;
    this.pistolCooldown = KatanaPlayer.PISTOL_CD;

    const muzzleLen = this.size * 0.3;
    const muzzleX = this.x + Math.cos(angle) * muzzleLen;
    const muzzleY = this.y + Math.sin(angle) * muzzleLen;

    // muzzle flash (cyan)
    for (let i = 0; i < 4; i++) {
      const a = angle + rand(-0.3, 0.3);
      state.particles.push(new Particle(
        muzzleX, muzzleY,
        Math.cos(a) * rand(4, 8), Math.sin(a) * rand(4, 8),
        rand(2, 5), '#00e5ff', rand(0.1, 0.3)
      ));
    }

    // hitscan to first enemy along angle
    const range = 600;
    let nearest = null, nearestProj = Infinity;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const dx = enemy.x - muzzleX;
      const dy = enemy.y - muzzleY;
      const proj = dx * Math.cos(angle) + dy * Math.sin(angle);
      if (proj > 0 && proj < range) {
        const perp = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
        if (perp < enemy.size * 0.6 + 6 && proj < nearestProj) {
          nearestProj = proj;
          nearest = enemy;
        }
      }
    }

    const beamEndX = nearest ? nearest.x : muzzleX + Math.cos(angle) * range;
    const beamEndY = nearest ? nearest.y : muzzleY + Math.sin(angle) * range;
    state.particles.push(new LaserTracer(muzzleX, muzzleY, beamEndX, beamEndY, '#00e5ff', 3));

    playGun();

    if (nearest) {
      const dmg = KatanaPlayer.PISTOL_DMG + effectiveValue(this.value) * 0.3;
      nearest.takeDamage(dmg, this);
      playHit();
      if (nearest.dead) {
        this.killCounter++;
        this.spawnKillFinisher(nearest.x, nearest.y);
      }
    }
    return true;
  }

  swingSword(angle) {
    if (this.perfectDodgeWindow > 0) {
      this.executeCounter(angle);
      return true;
    }
    if (this.swordCooldown > 0) return false;
    this.swordCooldown = KatanaPlayer.SWORD_CD;
    this.attackDuration = 0.2;
    this.slashAngle = angle;

    if (typeof playSlash === 'function') playSlash();
    else playHitConfirm(1);

    state.particles.push(new SlashTrail(this.x, this.y, angle, this.slashRadius, 1.2, '#00e5ff'));

    // arc hit-test
    const r = this.slashRadius;
    let hit = false;
    for (const enemy of [...state.enemies]) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < r + enemy.size * 0.5) {
        const enemyAngle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
        let diff = enemyAngle - angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) > KatanaPlayer.SLASH_ARC) continue;
        const dmg = KatanaPlayer.SWORD_DMG + effectiveValue(this.value) * 0.4;
        enemy.takeDamage(dmg, this);
        playHit();
        hit = true;
        if (enemy.dead) {
          this.killCounter++;
          this.spawnKillFinisher(enemy.x, enemy.y);
        }
      }
    }
    return hit;
  }

  executeCounter(angle) {
    // pick target: the dash-tracked enemy, else nearest
    let target = this.nearEnemyDuringDash;
    if (!target) {
      let minDist = Infinity;
      for (const e of state.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < minDist) { minDist = d; target = e; }
      }
    }
    if (!target) return;

    this.perfectDodgeWindow = 0;
    state.perfectDodgeTimeDilation = 0;

    const tAngle = Math.atan2(target.y - this.y, target.x - this.x);
    this.x = clamp(target.x - Math.cos(tAngle) * 35, this.size, W - this.size);
    this.y = clamp(target.y - Math.sin(tAngle) * 35, this.size, H - this.size);

    const counterDmg = KatanaPlayer.COUNTER_BASE + effectiveValue(this.value) * KatanaPlayer.COUNTER_SCALE;

    // gold cross lasers
    state.particles.push(new LaserTracer(this.x - 120, this.y - 120, this.x + 120, this.y + 120, '#ffd700', 8));
    state.particles.push(new LaserTracer(this.x - 120, this.y + 120, this.x + 120, this.y - 120, '#ffd700', 8));

    state.screenShake = 14;
    state.hitstop = 0.08;
    state.flashAlpha = 0.5;
    state.vignetteAlpha = 0.3;
    playCounterStinger();

    state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 25, '⚡ COUNTER STRIKE!', '#ffd700', 1.5, null, 28, true));

    target.takeDamage(counterDmg, this);
    state.combo = (state.combo || 0) + 3;
    state.comboTimer = 4.0;

    for (let i = 0; i < 30; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        target.x, target.y,
        Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 8), '#ffd700', rand(0.3, 0.8)
      ));
    }

    if (target.dead) {
      this.killCounter++;
      this.spawnKillFinisher(target.x, target.y);
    }
  }

  // ── Kill finisher: built only from existing primitives ──────────────────
  spawnKillFinisher(x, y) {
    state.particles.push(new ExpandingRing(x, y, '#ffd700'));
    state.particles.push(new SlashTrail(x, y, 0, 80, 1.6, '#ffffff'));
    // two crossing laser tracers for extra flourish
    state.particles.push(new LaserTracer(x - 60, y - 60, x + 60, y + 60, '#ffd700', 3));
    state.particles.push(new LaserTracer(x - 60, y + 60, x + 60, y - 60, '#ffd700', 3));
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2);
      const col = rng() < 0.5 ? '#ffd700' : '#ffffff';
      state.particles.push(new Particle(
        x, y,
        Math.cos(a) * rand(3, 10), Math.sin(a) * rand(3, 10),
        rand(3, 7), col, rand(0.3, 0.7)
      ));
    }
    state.floatingTexts.push(new FloatingText(x, y - 30, 'FINISH', '#222', 0.6, null, 18));
  }

  // ── Dash (Spacebar) ───────────────────────────────────────────────────────
  dash() {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return;
    this.dashCooldown = KatanaPlayer.DASH_CD;
    this.dashTimer = KatanaPlayer.DASH_TIME;

    const keys = window.keys || {};
    let dx = 0, dy = 0;
    if (keys['w'] || keys['arrowup']) dy = -1;
    if (keys['s'] || keys['arrowdown']) dy = 1;
    if (keys['a'] || keys['arrowleft']) dx = -1;
    if (keys['d'] || keys['arrowright']) dx = 1;

    let angle;
    if (dx !== 0 || dy !== 0) {
      angle = Math.atan2(dy, dx);
    } else {
      angle = Math.atan2((window.mouseY || H / 2) - this.y, (window.mouseX || W / 2) - this.x);
    }
    this.dashDir = { x: Math.cos(angle), y: Math.sin(angle) };
    playDash();
    this.dashing = true;
    this.dashTrail.push({ x: this.x, y: this.y, alpha: 0.5 });
    this.invincible = Math.max(this.invincible, KatanaPlayer.DASH_IFRAME);

    // Perfect dodge check
    let closeEnemy = null;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < enemy.size + KatanaPlayer.DASH_NEAR_DIST) {
        closeEnemy = enemy;
        break;
      }
    }
    if (closeEnemy) {
      this.nearEnemyDuringDash = closeEnemy;
      this.perfectDodgeWindow = KatanaPlayer.PERFECT_DODGE_WINDOW;
      state.perfectDodgeTimeDilation = KatanaPlayer.PERFECT_DODGE_WINDOW;
      playPerfectDodge();
      state.floatingTexts.push(new FloatingText(this.x, this.y - 40, '⚡ PERFECT DODGE!', '#ffd700', 1.0, null, 22, true));
      for (let i = 0; i < 20; i++) {
        const a = rand(0, Math.PI * 2);
        state.particles.push(new Particle(
          this.x, this.y,
          Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8),
          rand(3, 6), '#ffd700', rand(0.3, 0.6)
        ));
      }
    }

    for (let i = 0; i < 12; i++) {
      const a = angle + rand(-1.2, 1.2);
      const spd = rand(2, 6);
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 8), '#00e5ff', rand(0.3, 0.6)
      ));
    }
  }

  // ── Jump (Shift) — Z-axis hop, no global gravity ─────────────────────────
  jump() {
    if (this.jumping || this.z > 0) return; // only if grounded
    this.jumping = true;
    this.vz = KatanaPlayer.JUMP_VZ;
    this.invincible = Math.max(this.invincible, KatanaPlayer.JUMP_IFRAME);
  }

  // ── Damage ────────────────────────────────────────────────────────────────
  takeDamage(dmg) {
    if (this.invincible > 0 || this.dashTimer > 0 || this.jumping) return;
    this.hp -= dmg;
    this.invincible = 0.3;
    for (let i = 0; i < 10; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-4, 4), rand(-4, 4),
        rand(2, 5), '#c44', rand(0.3, 0.7)
      ));
    }
    if (this.hp <= 0) {
      this.hp = 0;
      state.gameOver = true;
    }
  }

  // Relics removed in this workstream
  hasRelic(id) {
    return false;
  }

  // Kept for main.js compatibility; sword hit-testing is inline in swingSword().
  checkSlashHit() {
    // no-op placeholder; swingSword handles melee damage directly
  }

  // ── Draw (reuses old Player aesthetic: bold serif '0' glyph + primitives) ─
  draw() {
    ctx.save();
    ctx.translate(this.x, this.y - this.z);

    const fontSize = this.size * 0.7;

    if (this.dashTrail && this.dashTrail.length > 0) {
      for (const ghost of this.dashTrail) {
        ctx.save();
        ctx.globalAlpha = ghost.alpha;
        ctx.fillStyle = '#999';
        ctx.font = `bold ${fontSize}px "Times New Roman", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('0', ghost.x - this.x, ghost.y - this.y);
        ctx.restore();
      }
    }

    for (const t of this.trail) {
      const alpha = t.life / 0.3 * 0.3;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(t.x - this.x, t.y - this.y);
      ctx.fillStyle = '#999';
      ctx.beginPath();
      ctx.arc(0, 0, t.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const stage = this.value < 10 ? 0 : this.value < 50 ? 1 : this.value < 200 ? 2 : 3;

    if (this.value > 0) {
      const glowSize = this.size * 0.4 + Math.min(this.value, 50);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowSize);
      grad.addColorStop(0, `rgba(0,0,0,${Math.min(this.value * 0.003, 0.15)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowSize, 0, Math.PI * 2);
      ctx.fill();
    }

    if (stage >= 1) {
      const auraSize = this.size * (0.6 + stage * 0.2);
      const auraAlpha = 0.03 + stage * 0.02 + Math.sin(Date.now() * 0.003) * 0.01;
      const auraGrad = ctx.createRadialGradient(0, 0, this.size * 0.3, 0, 0, auraSize);
      auraGrad.addColorStop(0, `rgba(0,0,0,${auraAlpha})`);
      auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(0, 0, auraSize, 0, Math.PI * 2);
      ctx.fill();

      const ringPulse = Math.sin(Date.now() * 0.003) * 0.5 + 0.5;
      for (let i = 0; i < stage; i++) {
        const r = this.size * (0.5 + i * 0.25 + ringPulse * 0.05);
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + i * 0.03})`;
        ctx.lineWidth = 1.5 - i * 0.3;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (this.invincible > 0 && Math.floor(this.invincible * 20) % 2 === 0) {
      ctx.globalAlpha = 0.5;
    }

    if (this.value > 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${Math.max(10, fontSize * 0.25) * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`+${Math.floor(this.value)}`, 0, -this.size * 0.3);
    }

    ctx.font = `bold ${fontSize * (state.textScale || 1)}px "Times New Roman", "Georgia", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const t = clamp(this.value / 100, 0, 1);
    ctx.fillStyle = `rgb(${lerp(30, 200, t)},${lerp(30, 160, t)},${lerp(30, 50, t)})`;

    ctx.save();
    if (!this.dashing && !this.slashActive) {
      const breathe = 1 + Math.sin(Date.now() * 0.003) * 0.015;
      ctx.scale(breathe, breathe);
    }

    if (stage >= 2) {
      ctx.strokeStyle = `rgba(0,0,0,${0.2 + t * 0.3})`;
      ctx.lineWidth = 2;
      ctx.strokeText('0', 0, 2);
    }
    ctx.fillText('0', 0, 2);
    ctx.restore();

    if (this.shieldHp > 0) {
      ctx.strokeStyle = `rgba(0,0,0,${0.1 + Math.sin(Date.now() * 0.005) * 0.05})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (this.dmgBuff > 1) {
      ctx.shadowColor = '#666';
      ctx.shadowBlur = 15;
    }

    if (stage >= 3) {
      const crownPulse = Math.sin(Date.now() * 0.005) * 2;
      ctx.fillStyle = '#555';
      ctx.font = `${fontSize * 0.35 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText('◊', 0, -this.size * 0.35 + crownPulse);
    }

    ctx.restore();

    if (this.slashActive) {
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      const startA = this.slashAngle - 0.6;
      const endA = this.slashAngle + 0.6;
      ctx.strokeStyle = `rgba(0,0,0,${this.attackDuration * 2})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, this.slashRadius, startA, endA);
      ctx.stroke();

      ctx.strokeStyle = `rgba(0,0,0,${this.attackDuration * 1.5})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, this.slashRadius + 5, startA, endA);
      ctx.stroke();
      ctx.restore();
    }
  }
}


// === js/player.js ===

/* ============================================================
   LEGACY PLAYER (commented out during Katana-Zero restructure, 2026-07-27)
   ============================================================ */
/*

class Player {
  constructor(charId) {
    const charCfg = CHARACTERS[charId] || CHARACTERS['0'];
    this.x = W / 2;
    this.y = H / 2;
    this.value = charCfg.startValue || 0;
    this.charCfg = charCfg;
    this.maxHp = 70;
    this.hp = 70;
    this.speed = 2.4;
    this.size = 40;
    this.baseSize = 40;
    this.attackCooldown = 0;
    this.attackDuration = 0;
    this.attackAngle = 0;
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.dashDir = { x: 0, y: 0 };
    this.invincible = 0;
    this.fontIndex = 0;
    this.angle = 0;
    this.slashAngle = 0;
    this.slashActive = false;
    this.slashRadius = 60;
    this.hitEnemies = new Set();
    this.dmgBuff = 1;
    this.dmgBuffTimer = 0;
    this.speedBuff = 1;
    this.speedBuffTimer = 0;
    this.shieldHp = 0;
    this.relics = [];
    this.specializations = [];
    this.lastDamageTime = -Infinity;
    this.contradictionNovaTimer = 0;
    this.operators = ['add'];
    this.activeOpIndex = 0;
    this.overflowCharges = 1;
    this.attackCooldownReduction = 0;
    this.parryWindow = 0;
    this.killCounter = 0;
    this.operatorSwapCooldown = 0;
    this.slashRadiusBonus = 0;
    this.reachBonus = 0;
    this.phaseTimer = 0;
    this.phaseIntangible = false;
    this.overflowActive = false;
    this.overflowTimer = 0;
    this.overflowDuration = 4;
    this.overflowScale = 2;
    this.infinityMeter = 0;
    this.infinityMax = 100;
    this.infinityCharged = false;
    this.gunCooldown = 0;
    this.swordComboStep = 0;
    this.swordComboTimer = 0;
    this.hitCounter = 0;
    this.momentumStacks = 0;
    this.momentumEnemy = null;
    this.momentumTimer = 0;
    this.noDamageTimer = 0;
    this.contradictionArmed = false;
    this.offByOneAvailable = true;
    this.lastWaveSeen = state.wave || 0;
    this.afterimageTick = 0;
    this.dashTrail = [];
    this.trail = [];
    this.lifestealPct = 0;
    this.gunSplit = false;
    this.gunPierce = 0;
    this.gunCdMult = 1;
    this.critExplode = false;
    this.comboShield = false;
    this.swordComboCount = 0;
    this.swordComboWindow = 0;
    this.dashIframe = false;
    this.tree = null;
    this.perfectDodgeWindow = 0;
    this.perfectDashWindow = 0.1;
    this.dashRangeBonus = 0;
    this.dashing = false;
    this.nearEnemyDuringDash = null;
    this.perfectDashCooldowns = new Map();
    if (charCfg.phasing) {
      this.phaseInterval = 0.9;
      this.phaseDuration = 0.45;
    } else {
      this.phaseInterval = 0;
      this.phaseDuration = 0;
    }
  }

  update(dt) {
    this.gunCooldown = Math.max(0, this.gunCooldown - dt);
    this.perfectDodgeWindow = Math.max(0, this.perfectDodgeWindow - dt);

    this.noDamageTimer += dt;
    if (this.noDamageTimer >= 8) this.contradictionArmed = true;

    if (this.momentumTimer > 0) {
      this.momentumTimer -= dt;
      if (this.momentumTimer <= 0) { this.momentumStacks = 0; this.momentumEnemy = null; }
    }

    if (this.swordComboWindow > 0) {
      this.swordComboWindow -= dt;
      if (this.swordComboWindow <= 0) this.swordComboCount = 0;
    }

    if ((state.wave || 0) !== this.lastWaveSeen) {
      this.lastWaveSeen = state.wave || 0;
      this.offByOneAvailable = true;
    }

    if (this.swordComboStep > 0) {
      this.swordComboTimer -= dt;
      if (this.swordComboTimer <= 0) {
        this.swordComboStep = 0;
      }
    }

    if (this.dashTimer > 0) {
      this.dashTrail.push({x: this.x, y: this.y, alpha: 0.5});
      const dashSpd = 5.5 + (this.dashRangeBonus || 0);
      this.x += this.dashDir.x * dashSpd;
      this.y += this.dashDir.y * dashSpd;
      this.dashTimer -= dt;
      this.invincible = this.dashIframe ? 0.25 : 0.1;
      for (let i = 0; i < 2; i++) {
        state.particles.push(new Particle(
          this.x + rand(-8, 8), this.y + rand(-8, 8),
          rand(-0.5, 0.5), rand(-0.5, 0.5),
          rand(4, 10), 'rgba(0,229,255,0.2)', rand(0.2, 0.4)
        ));
      }
      if (Math.random() < 0.4) {
        this.trail.push({ x: this.x, y: this.y, life: 0.3, size: this.size });
      }
      this.nearEnemyDuringDash = null;

      if (this.hasRelic('afterimage') || this.dashTrail) {
        this.afterimageTick -= dt;
        if (this.afterimageTick <= 0) {
          this.afterimageTick = 0.06;
          for (const e of state.enemies) {
            if (e.dead) continue;
            if (Math.hypot(e.x - this.x, e.y - this.y) < 50 + e.size) {
              e.takeDamage(effectiveValue(this.value) * 0.1 + 3, this);
              e.slowTimer = Math.max(e.slowTimer || 0, 0.4);
              e.slowFactor = 0.45;
            }
          }
        }
      }

      let nearestDist = 45;
      for (const enemy of state.enemies) {
        if (enemy.dead || this.perfectDashCooldowns.has(enemy)) continue;
        const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
        if (d < nearestDist) {
          nearestDist = d;
          this.nearEnemyDuringDash = enemy;
        }
      }
    } else {
      this.dashing = false;
      this.nearEnemyDuringDash = null;
      const kb = window.keyBindings || {};
      const moveUp = kb.moveUp || ['w', 'arrowup'];
      const moveDown = kb.moveDown || ['s', 'arrowdown'];
      const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
      const moveRight = kb.moveRight || ['d', 'arrowright'];
      let dx = 0, dy = 0;
      if (moveUp.some(k => window.keys[k])) dy = -1;
      if (moveDown.some(k => window.keys[k])) dy = 1;
      if (moveLeft.some(k => window.keys[k])) dx = -1;
      if (moveRight.some(k => window.keys[k])) dx = 1;
      if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }
      this.x += dx * this.speed;
      this.y += dy * this.speed;
    }

    this.x = clamp(this.x, this.size / 2, W - this.size / 2);
    this.y = clamp(this.y, this.size / 2, H - this.size / 2);

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.attackDuration = Math.max(0, this.attackDuration - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invincible = Math.max(0, this.invincible - dt);
    this.parryWindow = Math.max(0, this.parryWindow - dt);

    if (this.overflowActive) {
      this.overflowTimer -= dt;
      if (this.overflowTimer <= 0) {
        this.overflowActive = false;
        state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, 'OVERFLOW ENDED', '#844', 1.5, null, 28));
      }
      for (let i = 0; i < 1; i++) {
        state.particles.push(new Particle(
          this.x + rand(-12, 12), this.y + rand(-12, 12),
          rand(-2, 2), rand(-2, 2),
          rand(3, 7), 'rgba(180,80,80,0.2)', rand(0.3, 0.6)
        ));
      }
    }

    this.perfectDashWindow = Math.max(0, this.perfectDashWindow - dt);
    for (const [enemy, timer] of this.perfectDashCooldowns) {
      const nt = timer - dt;
      if (nt <= 0 || enemy.dead) this.perfectDashCooldowns.delete(enemy);
      else this.perfectDashCooldowns.set(enemy, nt);
    }

    if (this.infinityMeter < this.infinityMax) {
      this.infinityMeter = Math.min(this.infinityMax, this.infinityMeter + dt * 0.4 + Math.min(this.value, 200) * 0.003);
    }
    if (this.infinityMeter >= this.infinityMax && !this.infinityCharged) {
      this.infinityCharged = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 50, '∞ INFINITY CHARGED', '#111', 2.5, null, 32));
    }

    if (this.charCfg && this.charCfg.phasing && this.phaseInterval > 0) {
      this.phaseTimer += dt;
      if (this.phaseTimer >= this.phaseInterval) {
        this.phaseTimer = 0;
        this.phaseIntangible = !this.phaseIntangible;
      }
    }

    if (this.attackDuration > 0) {
      this.slashActive = true;
    } else {
      this.slashActive = false;
      this.hitEnemies.clear();
    }

    if (!this.dashTimer) {
      this.angle = Math.atan2(window.mouseY - this.y, window.mouseX - this.x);
    }

    this.size = this.baseSize + Math.min(this.value * 0.3, 60);
    this.slashRadius = 60 + Math.min(this.value * 0.2, 40) + (this.reachBonus || 0);
    this.speed = (2.4 - Math.min(this.value * 0.003, 1.0)) * this.speedBuff;
    this.speed = Math.max(1.8, this.speed);

    this.fontIndex = Math.floor(this.value / 10) % NUMBER_FONTS.length;

    this.dmgBuffTimer = Math.max(0, this.dmgBuffTimer - dt);
    if (this.dmgBuffTimer <= 0 && !(this.charCfg && this.charCfg.doubleDmg)) this.dmgBuff = 1;
    this.speedBuffTimer = Math.max(0, this.speedBuffTimer - dt);
    if (this.speedBuffTimer <= 0) this.speedBuff = 1;

    if (this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + 0.008);
    }

    const milestones = [10, 25, 50, 100, 200, 500, 1000];
    const intVal = Math.floor(this.value);
    for (const m of milestones) {
      if (intVal >= m && !state.announcedMilestones.has(m)) {
        state.announcedMilestones.add(m);
        state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `VALUE ${m}!`, '#111', 2.0, null, 36));
        state.screenShake = 5;
        playMilestone();
        if (this.hasRelic('nullSet')) {
          this.invincible = Math.max(this.invincible, 2.0);
          state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 20, '∅ NULL SET', '#555', 1.5, null, 20));
        }
        if ([10, 50, 200].includes(m) && !this.specializations.some(s => s.milestone === m)) {
          const evt = new CustomEvent('show-specialization-choice', { detail: { milestone: m } });
          document.dispatchEvent(evt);
        }
      }
    }

    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].life -= dt;
      if (this.trail[i].life <= 0) this.trail.splice(i, 1);
    }
    if (this.trail.length > 20) this.trail.splice(0, this.trail.length - 20);

    this.dashTrail = this.dashTrail.filter(g => { g.alpha -= dt * 3; return g.alpha > 0; });
  }

  shootGun(angle) {
    if (this.perfectDodgeWindow > 0) {
      let target = this.nearEnemyDuringDash;
      if (!target) {
        let minDist = 400;
        for (const e of state.enemies) {
          if (e.dead) continue;
          const d = Math.hypot(e.x - this.x, e.y - this.y);
          if (d < minDist) { minDist = d; target = e; }
        }
      }
      if (target) {
        this.executeCounterStrike(target);
        return true;
      }
    }

    return this.fireGun(angle);
  }

  fireGun(angle) {
    if (this.attackCooldown > 0) return false;
    const op = OPERATORS[this.operators[this.activeOpIndex]];
    if (!op) return false;

    let baseDmg = 1.05 * (op.dmgScale ? effectiveValue(this.value) * op.dmgScale : (op.dmg || 8) + effectiveValue(this.value) * 0.3) * (this.dmgBuff + (this.specializationDmgBuff || 0));
    if (this.overflowActive) baseDmg *= this.overflowScale;
    const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0005, 0.05);
    this.attackCooldown = Math.max(0.15, cd);
    this.gunCooldown = this.attackCooldown;

    if (op.gunType === 'burst') {
      const count = 3;
      for (let i = 0; i < count; i++) {
        const spreadAngle = angle + (i - 1) * 0.13;
        const dmg = baseDmg * 0.6;
        this.fireBeam(spreadAngle, dmg);
      }
      playGun();
      return true;
    }
    if (op.gunType === 'missile') {
      const dmg = baseDmg * 1.5;
      state.projectiles.push(new OperatorMissile(this.x, this.y, angle, dmg));
      playGun();
      return true;
    }
    if (op.gunType === 'shotgun') {
      const count = 5;
      for (let i = 0; i < count; i++) {
        const spreadAngle = angle + (i - (count - 1) / 2) * 0.1;
        const vx = Math.cos(spreadAngle) * 8;
        const vy = Math.sin(spreadAngle) * 8;
        state.projectiles.push(new OperatorShotgunPellet(this.x, this.y, vx, vy, baseDmg * 0.5));
      }
      playGun();
      return true;
    }
    if (op.gunType === 'magic') {
      const dmg = baseDmg * 1.2;
      state.projectiles.push(new OperatorMagicMissile(this.x, this.y, angle, dmg));
      playGun();
      return true;
    }

    this.fireBeam(angle, baseDmg);
    playGun();
    return true;
  }

  fireBeam(angle, dmg) {
    const muzzleLen = this.size * 0.3;
    const muzzleX = this.x + Math.cos(angle) * muzzleLen;
    const muzzleY = this.y + Math.sin(angle) * muzzleLen;

    for (let i = 0; i < 4; i++) {
      const a = angle + rand(-0.3, 0.3);
      state.particles.push(new Particle(muzzleX, muzzleY, Math.cos(a) * rand(4, 8), Math.sin(a) * rand(4, 8), rand(2, 5), '#00e5ff', rand(0.1, 0.3)));
    }

    const range = 500;
    const hits = [];
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const dx = enemy.x - muzzleX;
      const dy = enemy.y - muzzleY;
      const proj = dx * Math.cos(angle) + dy * Math.sin(angle);
      if (proj > 0 && proj < range) {
        const perpDist = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
        if (perpDist < enemy.size * 0.6) {
          hits.push({ enemy, proj });
        }
      }
    }
    hits.sort((a, b) => a.proj - b.proj);
    const ricochet = this.hasRelic('ricochet');
    const targets = hits.slice(0, (ricochet ? 2 : 1) + (this.gunPierce || 0)).map(h => h.enemy);
    let beamEndX = muzzleX + Math.cos(angle) * range;
    let beamEndY = muzzleY + Math.sin(angle) * range;

    if (targets.length > 0) {
      beamEndX = targets[targets.length - 1].x;
      beamEndY = targets[targets.length - 1].y;
    }

    state.particles.push(new LaserTracer(muzzleX, muzzleY, beamEndX, beamEndY, '#00e5ff', 3));

    for (const target of targets) {
      this.hitCounter++;
      let finalDmg = dmg;
      const carried = this.hasRelic('carriedRemainder') && this.hitCounter % 10 === 0;
      const isCrit = carried || rng() < 0.15;
      if (isCrit) finalDmg *= 2.0;

      state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 10, Math.floor(finalDmg).toString(), isCrit ? (carried ? '#b14cff' : '#ffea00') : '#00e5ff', 0.5, null, isCrit ? 20 : 13, isCrit));
      if (carried) {
        state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 28, 'CARRIED!', '#b14cff', 0.7, null, 16));
        this.relicVFX('#b14cff');
        playMilestone();
      }
      target.takeDamage(finalDmg, this);
      state.combo++;
      state.comboTimer = 3.0;
      if (isCrit && this.critExplode && target.hp <= 0) {
        for (const e of state.enemies) {
          if (e === target || e.dead) continue;
          if (Math.hypot(e.x - target.x, e.y - target.y) < 90) e.takeDamage(finalDmg * 0.5, this);
        }
      }
      for (let i = 0; i < 6; i++) {
        const a = angle + Math.PI + rand(-0.8, 0.8);
        state.particles.push(new Particle(beamEndX, beamEndY, Math.cos(a) * rand(2, 6), Math.sin(a) * rand(2, 6), rand(2, 4), '#00e5ff', rand(0.15, 0.4)));
      }
    }

    if (this.gunSplit && targets.length > 0) {
      const extraHits = new Set();
      for (const t of targets) {
        let best = null, bestD = 75;
        for (const e of state.enemies) {
          if (e.dead || targets.includes(e) || extraHits.has(e)) continue;
          const d = Math.hypot(e.x - t.x, e.y - t.y);
          if (d < bestD) { bestD = d; best = e; }
        }
        if (best) {
          extraHits.add(best);
          const splitDmg = dmg * 0.6;
          best.takeDamage(splitDmg, this);
          state.particles.push(new LaserTracer(t.x, t.y, best.x, best.y, 'rgba(124,77,255,0.7)', 2));
        }
      }
    }

    if (this.hasRelic('operatorEcho')) {
      const echoOp = OPERATORS[this.operators[this.activeOpIndex]];
      if (echoOp) {
        for (const target of targets) {
          if (target.dead) continue;
          if (echoOp.symbol === '×') {
            target.takeDamage(dmg * 0.5, this);
          } else if (echoOp.symbol === '−') {
            const pullAngle = Math.atan2(this.y - target.y, this.x - target.x);
            target.x += Math.cos(pullAngle) * 60;
            target.y += Math.sin(pullAngle) * 60;
          } else if (echoOp.symbol === '÷') {
            target.takeDamage(dmg * 0.3, this);
          } else if (echoOp.symbol === '+') {
            const kbAngle = Math.atan2(target.y - this.y, target.x - this.x);
            target.x += Math.cos(kbAngle) * 40;
            target.y += Math.sin(kbAngle) * 40;
          }
        }
      }
    }
  }

  attackSword(angle) {
    if (this.perfectDodgeWindow > 0) {
      let target = this.nearEnemyDuringDash;
      if (!target) {
        let minDist = 400;
        for (const e of state.enemies) {
          if (e.dead) continue;
          const d = Math.hypot(e.x - this.x, e.y - this.y);
          if (d < minDist) { minDist = d; target = e; }
        }
      }
      if (target) {
        this.executeCounterStrike(target);
        return true;
      }
    }

    this.swordComboStep = (this.swordComboStep || 0);
    this.swordComboTimer = 1.2;

    const res = this.attack(angle);
    if (res) {
      const arc = 1.2;
      const slashColor = this.swordComboStep === 2 ? '#ff9100' : '#00e5ff';
      state.particles.push(new SlashTrail(this.x, this.y, angle, this.slashRadius, arc, slashColor));

      this.swordComboStep = (this.swordComboStep + 1) % 3;
    }
    return res;
  }

  attack(angle) {
    if (this.attackCooldown > 0) return false;
    if (this.dashing && this.nearEnemyDuringDash) {
      this.perfectDash(this.nearEnemyDuringDash);
      return true;
    }
    const op = OPERATORS[this.operators[this.activeOpIndex]];
    if (!op) return false;

    if (op.symbol === '=') {
      const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0003, 0.03);
      this.attackCooldown = Math.max(0.3, cd);
      this.gunCooldown = this.attackCooldown;
      this.parryWindow = (op.parryWindowMs || 180) / 1000;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '⚡', '#888', this.parryWindow, null, 18));
      playOperatorEq();
      return true;
    }

    const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0005, 0.05);
    this.attackCooldown = Math.max(0.15, cd);
    this.gunCooldown = this.attackCooldown;
    this.attackDuration = 0.2;
    this.attackAngle = angle;
    this.slashAngle = angle;

    for (let i = 0; i < 8; i++) {
      const a = angle + rand(-0.8, 0.8);
      const spd = rand(3, 7);
      state.particles.push(new Particle(
        this.x + Math.cos(angle) * this.size * 0.5,
        this.y + Math.sin(angle) * this.size * 0.5,
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 6), '#222', rand(0.2, 0.5)
      ));
    }

    state.floatingTexts.push(new FloatingText(
      this.x + Math.cos(angle) * this.size * 0.6,
      this.y + Math.sin(angle) * this.size * 0.6,
      op.symbol, '#444', 0.4, null, 16
    ));

    if (op.symbol === '+') playOperatorAdd();
    else if (op.symbol === '×') playOperatorMul();
    else if (op.symbol === '−') playOperatorSub();
    else if (op.symbol === '÷') playOperatorDiv();

    this.checkSlashHit(op);
    return true;
  }

  checkSlashHit(op) {
    const cx = this.x + Math.cos(this.slashAngle) * this.size * 0.3;
    const cy = this.y + Math.sin(this.slashAngle) * this.size * 0.3;
    if (!op) {
      op = OPERATORS[this.operators[this.activeOpIndex]];
      if (!op) return;
    }
    const arcRad = (op.arc || 90) * (Math.PI / 180) * 0.5;
    const effectiveRadius = this.slashRadius * (1 + (this.slashRadiusBonus || 0));

    for (const enemy of [...state.enemies]) {
      if (this.hitEnemies.has(enemy)) continue;
      const d = dist({ x: cx, y: cy }, enemy);
      if (d < effectiveRadius + enemy.size * 0.5) {
        const enemyAngle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
        let angleDiff = enemyAngle - this.slashAngle;
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
        if (Math.abs(angleDiff) > arcRad) continue;

        if (op.symbol === '×') {
          this.applyMeleeDamage(enemy, op);
          this.applyMeleeDamage(enemy, op);
        } else if (op.symbol === '−') {
          this.applyMeleeDamage(enemy, op);
          if (!enemy.dead) {
            const pullAngle = Math.atan2(this.y - enemy.y, this.x - enemy.x);
            enemy.x += Math.cos(pullAngle) * 80;
            enemy.y += Math.sin(pullAngle) * 80;
          }
        } else if (op.symbol === '÷') {
          this.applyMeleeDamage(enemy, op);
          if (enemy.hp <= 0 && op.splitCount && enemy.type !== 'boss') {
            for (let i = 0; i < op.splitCount; i++) {
              const frag = new Enemy(Math.max(1, Math.floor(enemy.value / op.splitCount)), enemy.x + rand(-15, 15), enemy.y + rand(-15, 15), enemy.origType || 'normal');
              frag.size = Math.max(8, enemy.size * 0.4);
              frag.hp = Math.max(2, Math.floor(enemy.maxHp * 0.2));
              frag.maxHp = frag.hp;
              state.enemies.push(frag);
            }
          }
        } else {
          this.applyMeleeDamage(enemy, op);
          if (!enemy.dead && op.knockback) {
            const kbAngle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
            enemy.x += Math.cos(kbAngle) * op.knockback * 0.5;
            enemy.y += Math.sin(kbAngle) * op.knockback * 0.5;
          }
        }

        this.hitEnemies.add(enemy);
        playHitConfirm(1);

        if (this.comboShield) {
          this.swordComboCount++;
          this.swordComboWindow = 1.5;
          if (this.swordComboCount >= 5) {
            this.swordComboCount = 0;
            this.invincible = Math.max(this.invincible, 0.4);
            state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, '♛ WARD', '#111', 0.6, null, 18));
          }
        }

        const hitColor = this.swordComboStep === 2 ? '#ff9100' : '#00e5ff';
        for (let i = 0; i < 12; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(
            enemy.x, enemy.y,
            Math.cos(a) * rand(3, 9), Math.sin(a) * rand(3, 9),
            rand(2, 5), hitColor, rand(0.2, 0.5)
          ));
        }
        state.particles.push(new ExpandingRing(enemy.x, enemy.y, hitColor));
      }
    }
  }

  applyMeleeDamage(enemy, op) {
    const totalDmgBuff = this.dmgBuff + (this.specializationDmgBuff || 0);
    const ev = effectiveValue(this.value);
    let dmg;
    if (op.dmgScale) dmg = (ev * op.dmgScale) * totalDmgBuff;
    else if (op.dmg) dmg = (op.dmg + ev * 0.3) * totalDmgBuff;
    else dmg = (10 + ev * 0.5) * totalDmgBuff;

    if (this.overflowActive) dmg *= this.overflowScale;

    if (this.hasRelic('momentum')) {
      if (this.momentumEnemy === enemy && this.momentumTimer > 0) {
        this.momentumStacks = Math.min(this.momentumStacks + 1, 5);
      } else {
        this.momentumStacks = 0;
      }
      this.momentumEnemy = enemy;
      this.momentumTimer = 1.0;
      if (this.momentumStacks > 0) dmg *= (1 + 0.1 * this.momentumStacks);
    }

    this.hitCounter++;
    const carried = this.hasRelic('carriedRemainder') && this.hitCounter % 10 === 0;
    if (carried) {
      dmg *= 2.5;
      state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - 30, 'CARRIED!', '#b14cff', 0.6, null, 18));
      this.relicVFX('#b14cff');
      playMilestone();
    }

    dmg *= 0.7;
    state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - enemy.size - 10, Math.floor(dmg).toString(), '#666', 0.5, null, 12));
    enemy.takeDamage(dmg, this);
    playHitConfirm(1.5);
  }

  executeCounterStrike(enemy) {
    this.perfectDodgeWindow = 0;
    state.perfectDodgeTimeDilation = 0;

    const angle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
    this.x = clamp(enemy.x - Math.cos(angle) * 35, this.size, W - this.size);
    this.y = clamp(enemy.y - Math.sin(angle) * 35, this.size, H - this.size);

    const totalDmgBuff = this.dmgBuff + (this.specializationDmgBuff || 0);
    let counterDmg = (45 + effectiveValue(this.value) * 3.5) * totalDmgBuff * 2.5 * 0.7;
    if (this.overflowActive) counterDmg *= this.overflowScale;

    state.particles.push(new LaserTracer(this.x - 120, this.y - 120, this.x + 120, this.y + 120, '#ffd700', 8));
    state.particles.push(new LaserTracer(this.x - 120, this.y + 120, this.x + 120, this.y - 120, '#ffd700', 8));

    state.screenShake = 14;
    state.hitstop = 0.08;
    state.flashAlpha = 0.5;
    state.vignetteAlpha = 0.3;
    playCounterStinger();

    state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - enemy.size - 25, '⚡ COUNTER STRIKE!', '#ffd700', 1.5, null, 28, true));

    enemy.takeDamage(counterDmg, this);
    state.combo += 3;
    state.comboTimer = 4.0;

    for (let i = 0; i < 30; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        enemy.x, enemy.y,
        Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 8), '#ffd700', rand(0.3, 0.8)
      ));
    }
  }

  dash() {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return;
    this.dashCooldown = 1.2;
    this.dashTimer = 0.115;

    const keys = window.keys || {};
    let dx = 0, dy = 0;
    if (keys['w'] || keys['arrowup']) dy = -1;
    if (keys['s'] || keys['arrowdown']) dy = 1;
    if (keys['a'] || keys['arrowleft']) dx = -1;
    if (keys['d'] || keys['arrowright']) dx = 1;

    let angle;
    if (dx !== 0 || dy !== 0) {
      angle = Math.atan2(dy, dx);
    } else {
      angle = Math.atan2(window.mouseY - this.y, window.mouseX - this.x);
    }
    this.dashDir = { x: Math.cos(angle), y: Math.sin(angle) };
    playDash();
    this.dashing = true;
    this.dashTrail.push({x: this.x, y: this.y, alpha: 0.5});
    this.invincible = this.dashIframe ? 0.25 : 0.1;

    let closeEnemy = null;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < enemy.size + 65) {
        closeEnemy = enemy;
        break;
      }
    }

    if (closeEnemy) {
      this.nearEnemyDuringDash = closeEnemy;
      this.perfectDodgeWindow = 1.2;
      state.perfectDodgeTimeDilation = 1.2;
      playPerfectDodge();
      state.floatingTexts.push(new FloatingText(this.x, this.y - 40, '⚡ PERFECT DODGE!', '#ffd700', 1.0, null, 22, true));
      for (let i = 0; i < 20; i++) {
        const a = rand(0, Math.PI * 2);
        state.particles.push(new Particle(
          this.x, this.y,
          Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8),
          rand(3, 6), '#ffd700', rand(0.3, 0.6)
        ));
      }
    }

    for (let i = 0; i < 12; i++) {
      const a = angle + rand(-1.2, 1.2);
      const spd = rand(2, 6);
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 8), '#00e5ff', rand(0.3, 0.6)
      ));
    }
  }

  perfectDash(enemy) {
    if (!enemy || enemy.dead) return;
    this.perfectDashCooldowns.set(enemy, 2.0);
    const dmg = (24 + effectiveValue(this.value) * 0.9) * this.dmgBuff * 0.7;
    enemy.takeDamage(dmg, this);
    this.nearEnemyDuringDash = null;
    this.dashCooldown = 0;
    state.screenShake = 5;
    state.hitstop = 0.12;
    state.flashAlpha = 0.4;
    state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - enemy.size - 15, '+PERFECT', '#222', 1.0, null, 22));
    for (let i = 0; i < 25; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        enemy.x + Math.cos(a) * enemy.size * 0.5,
        enemy.y + Math.sin(a) * enemy.size * 0.5,
        Math.cos(a) * rand(4, 10), Math.sin(a) * rand(4, 10),
        rand(3, 7), '#444', rand(0.4, 0.8)
      ));
    }
    for (let i = 0; i < 15; i++) {
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        rand(-5, 5), rand(-5, 5),
        rand(3, 8), '#222', rand(0.3, 0.6)
      ));
    }
  }

  swapOperator() {
    if (this.operators.length === 0) return;
    this.activeOpIndex = (this.activeOpIndex + 1) % this.operators.length;
    const op = OPERATORS[this.operators[this.activeOpIndex]];
    if (op) {
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, op.symbol, '#444', 0.5, null, 24));
    }
  }

  activateOverflow() {
    if (this.overflowCharges > 0 && !this.overflowActive) {
      this.overflowCharges--;
      this.overflowActive = true;
      this.overflowTimer = this.overflowDuration;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'OVERFLOW ACTIVE', '#844', 1.5, null, 32));
    }
  }

  activateInfinityBurst() {
    if (this.infinityCharged) {
      this.infinityCharged = false;
      this.infinityMeter = 0;
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < 200) e.takeDamage((30 + Math.min(this.value, 200) * 0.8) * 0.7, this);
      }
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '∞ INFINITY BURST', '#7c4dff', 1.5, null, 36));
      state.screenShake = 8;
      state.hitstop = 0.1;
    }
  }

  hasRelic(id) {
    return this.relics && this.relics.some(r => r.id === id);
  }

  // Brief visual flourish when a relic fires — a ring at the player plus a
  // soft screen flash, so build-defining effects are legible in the chaos.
  relicVFX(color) {
    state.particles.push(new ExpandingRing(this.x, this.y, color || '#b14cff'));
    state.flashAlpha = Math.max(state.flashAlpha || 0, 0.18);
  }

  takeDamage(dmg) {
    if (this.invincible > 0 || this.dashTimer > 0) return;

    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones.clear();

    if (this.parryWindow > 0) {
      this.parryWindow = 0;
      this.invincible = 0.2;
      state.parryCount = (state.parryCount || 0) + 1;
      playOperatorEq();
      const reflectDmg = Math.max(dmg * 2, 10);
      let nearest = null;
      let nearDistP = Infinity;
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < nearDistP && d < 300) { nearDistP = d; nearest = e; }
      }
      if (nearest) {
        nearest.takeDamage(reflectDmg);
        state.floatingTexts.push(new FloatingText(nearest.x, nearest.y - 20, `⇄ ${reflectDmg}`, '#444', 0.6, null, 14));
      }
      for (let i = 0; i < 12; i++) {
        state.particles.push(new Particle(
          this.x + rand(-10, 10), this.y + rand(-10, 10),
          rand(-5, 5), rand(-5, 5), rand(2, 4), '#666', rand(0.2, 0.4)
        ));
      }
      return;
    }

    if (this.hasRelic('contradictionResolved') && this.contradictionArmed && dmg > 0) {
      this.contradictionArmed = false;
      this.noDamageTimer = 0;
      const novaDmg = 0.2 * this.maxHp;
      const novaR = 160;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 30, '∴ NOVA!', '#ffd700', 1.0, null, 26));
      this.relicVFX('#ffd700');
      state.screenShake = 10;
      state.hitstop = 0.08;
      state.particles.push(new ExpandingRing(this.x, this.y, '#ffd700'));
      playMilestone();
      for (const e of state.enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - this.x, e.y - this.y) < novaR) e.takeDamage(novaDmg, this);
      }
      return;
    }

    if (this.overflowActive) {
      const valueLoss = Math.min(this.value, dmg * 2);
      this.value = Math.max(0, this.value - valueLoss);
      this.invincible = 0.2;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `−${valueLoss} ∞`, '#844', 0.5, null, 14));
      for (let i = 0; i < 6; i++) {
        state.particles.push(new Particle(this.x + rand(-10, 10), this.y + rand(-10, 10), rand(-3, 3), rand(-3, 3), rand(2, 5), '#844', rand(0.2, 0.4)));
      }
      return;
    }

    if (this.shieldHp > 0) {
      this.shieldHp -= dmg;
      if (this.shieldHp < 0) { this.hp += this.shieldHp; this.shieldHp = 0; }
      this.invincible = 0.15;
      return;
    }
    this.lastDamageTime = state.gameTime;
    this.noDamageTimer = 0;
    this.contradictionArmed = false;
    if (this.charCfg && this.charCfg.valueHp) {
      const valueLoss = Math.min(this.value, dmg * 2);
      this.value = Math.max(0, this.value - valueLoss);
      if (this.value <= 0) this.value = 0;
      this.invincible = 0.3;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `−${valueLoss} value`, '#844', 0.6, null, 14));
      for (let i = 0; i < 10; i++) {
        state.particles.push(new Particle(
          this.x + rand(-15, 15), this.y + rand(-15, 15),
          rand(-4, 4), rand(-4, 4),
          rand(2, 5), '#844', rand(0.3, 0.7)
        ));
      }
      if (this.value <= 0) { this.value = 0; state.gameOver = true; }
      return;
    }
    this.hp -= dmg;
    this.invincible = 0.3;
    for (let i = 0; i < 10; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-4, 4), rand(-4, 4),
        rand(2, 5), '#c44', rand(0.3, 0.7)
      ));
    }
    if (this.hp <= 0) {
      if (this.hasRelic('offByOne') && this.offByOneAvailable) {
        this.hp = 1;
        this.offByOneAvailable = false;
        this.relicVFX('#00e5ff');
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, 'OFF BY ONE', '#ffd700', 1.0, null, 20));
      } else {
        this.hp = 0;
        state.gameOver = true;
      }
    }
  }

  draw() {
    ctx.save();
    ctx.translate(this.x, this.y);
    
    const fontSize = this.size * 0.7;

    if (this.dashTrail && this.dashTrail.length > 0) {
      for (const ghost of this.dashTrail) {
        ctx.save();
        ctx.globalAlpha = ghost.alpha;
        ctx.fillStyle = '#999';
        ctx.font = `bold ${fontSize}px "Times New Roman", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('0', ghost.x - this.x, ghost.y - this.y);
        ctx.restore();
      }
    }

    for (const t of this.trail) {
      const alpha = t.life / 0.3 * 0.3;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(t.x - this.x, t.y - this.y);
      ctx.fillStyle = '#999';
      ctx.beginPath();
      ctx.arc(0, 0, t.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const stage = this.value < 10 ? 0 : this.value < 50 ? 1 : this.value < 200 ? 2 : 3;

    if (this.value > 0) {
      const glowSize = this.size * 0.4 + Math.min(this.value, 50);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowSize);
      grad.addColorStop(0, `rgba(0,0,0,${Math.min(this.value * 0.003, 0.15)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowSize, 0, Math.PI * 2);
      ctx.fill();
    }

    if (stage >= 1) {
      const auraSize = this.size * (0.6 + stage * 0.2);
      const auraAlpha = 0.03 + stage * 0.02 + Math.sin(Date.now() * 0.003) * 0.01;
      const auraGrad = ctx.createRadialGradient(0, 0, this.size * 0.3, 0, 0, auraSize);
      auraGrad.addColorStop(0, `rgba(0,0,0,${auraAlpha})`);
      auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(0, 0, auraSize, 0, Math.PI * 2);
      ctx.fill();

      const ringPulse = Math.sin(Date.now() * 0.003) * 0.5 + 0.5;
      for (let i = 0; i < stage; i++) {
        const r = this.size * (0.5 + i * 0.25 + ringPulse * 0.05);
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + i * 0.03})`;
        ctx.lineWidth = 1.5 - i * 0.3;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (this.invincible > 0 && Math.floor(this.invincible * 20) % 2 === 0) {
      ctx.globalAlpha = 0.5;
    }

    if (this.value > 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${Math.max(10, fontSize * 0.25) * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`+${Math.floor(this.value)}`, 0, -this.size * 0.3);
    }

    ctx.font = `bold ${fontSize * (state.textScale || 1)}px "Times New Roman", "Georgia", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const t = clamp(this.value / 100, 0, 1);
    ctx.fillStyle = `rgb(${lerp(30, 200, t)},${lerp(30, 160, t)},${lerp(30, 50, t)})`;

    ctx.save();
    if (!this.dashing && !this.slashActive) {
      const breathe = 1 + Math.sin(Date.now() * 0.003) * 0.015;
      ctx.scale(breathe, breathe);
    }

    if (stage >= 2) {
      ctx.strokeStyle = `rgba(0,0,0,${0.2 + t * 0.3})`;
      ctx.lineWidth = 2;
      ctx.strokeText('0', 0, 2);
    }
    ctx.fillText('0', 0, 2);
    ctx.restore();

    if (this.shieldHp > 0) {
      ctx.strokeStyle = `rgba(0,0,0,${0.1 + Math.sin(Date.now() * 0.005) * 0.05})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (this.dmgBuff > 1) {
      ctx.shadowColor = '#666';
      ctx.shadowBlur = 15;
    }

    if (stage >= 3) {
      const crownPulse = Math.sin(Date.now() * 0.005) * 2;
      ctx.fillStyle = '#555';
      ctx.font = `${fontSize * 0.35 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText('◊', 0, -this.size * 0.35 + crownPulse);
    }

    ctx.restore();

    if (this.slashActive) {
      ctx.save();
      ctx.translate(this.x, this.y);
      const startA = this.slashAngle - 0.6;
      const endA = this.slashAngle + 0.6;
      ctx.strokeStyle = `rgba(0,0,0,${this.attackDuration * 2})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, this.slashRadius, startA, endA);
      ctx.stroke();

      ctx.strokeStyle = `rgba(0,0,0,${this.attackDuration * 1.5})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, this.slashRadius + 5, startA, endA);
      ctx.stroke();
      ctx.restore();
    }
  }
}
*/

// New Katana-Zero-style player (replaces legacy Player above).
class Player extends KatanaPlayer {}


// === js/wave.js ===

function spawnEnemy() {
  const baseValue = Math.floor(state.difficulty);
  const spread = Math.floor(state.difficulty * 0.5);
  const value = Math.max(1, baseValue + randInt(-spread, spread));

  let x, y;
  const side = randInt(0, 3);
  switch (side) {
    case 0: x = rand(-30, -10); y = rand(0, H); break;
    case 1: x = W + rand(10, 30); y = rand(0, H); break;
    case 2: x = rand(0, W); y = rand(-30, -10); break;
    case 3: x = rand(0, W); y = H + rand(10, 30); break;
  }

  const enemy = new Enemy(value, x, y);
  state.enemies.push(enemy);
}

function spawnBoss() {
  const bossValue = 50 + state.wave * 10;
  const bossWave = state.wave - (state.wave % 5) || 5;
  const ident = BOSS_IDENTITIES[bossWave] || BOSS_IDENTITIES[5];
  let x, y;
  const side = randInt(0, 3);
  switch (side) {
    case 0: x = W / 2; y = -40; break;
    case 1: x = W / 2; y = H + 40; break;
    case 2: x = -40; y = H / 2; break;
    case 3: x = W + 40; y = H / 2; break;
  }

  const boss = new Boss(bossValue, x, y, state.wave);
  state.enemies.push(boss);
  state.bossActive = true;
  state.waveSpawnCount = 999;
  state.screenShake = 8;
  state.flashAlpha = 0.4;
  state.cameraZoom = 1;
  playBossAppear();

  showBossNameplate(ident.symbol, ident.name);

  const encLine = BOSS_ENCOUNTER_LINES[state.wave] || 'you do not belong in this column.';
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, encLine, '#777', 3.0, null, 16));
}

function startWave() {
  state.wave++;
  state.waveTimer = 0;

  /*
  if (state.player && state.player.hasRelic && state.player.hasRelic('emptySet')) {
    state.player.shieldHp = Math.max(0, Math.floor(state.player.value * 0.1));
  }
  */

  state.waveState = 'active';
  state.waveSpawnCount = 0;
  playWave();
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, `WAVE ${state.wave}`, '#111', 1.5, null, 36));
  state.difficulty = 1 + state.wave * 1.5;

  if (state.wave % 5 === 0) {
    spawnBoss();
  }

  /*
  if (state.wave === 3 && state.player && !state.player.operators.includes('multiply')) {
    state.player.operators.push('multiply');
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, '× MULTIPLIER UNLOCKED', '#111', 2.5, null, 32));
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, 'Press Q to swap', '#888', 2.0, null, 18));
    playMilestone();
  }
  if (state.wave === 6 && state.player && !state.player.operators.includes('subtract')) {
    state.player.operators.push('subtract');
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, '− SUBTRACTOR UNLOCKED', '#111', 2.5, null, 32));
    playMilestone();
  }
  if (state.wave === 9 && state.player && !state.player.operators.includes('divide')) {
    state.player.operators.push('divide');
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, '÷ DIVIDER UNLOCKED', '#111', 2.5, null, 32));
    playMilestone();
  }
  if (state.wave === 12 && state.player && !state.player.operators.includes('equals')) {
    state.player.operators.push('equals');
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, '= EQUALIZER UNLOCKED', '#111', 2.5, null, 32));
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, 'Timed parry — click as enemy hits', '#888', 2.5, null, 16));
    playMilestone();
  }
  */

  state.spawnTimer = 0.5;
}

function endWave() {
  state.waveState = 'rest';
  state.waveTimer = 0;
  playWaveComplete();
  for (let i = 0; i < 3; i++) {
    state.pickups.push(new Pickup(rand(100, W - 100), rand(100, H - 100), rng() < 0.5 ? 'hp' : 'value'));
  }
  if (state.wave > 1 && state.wave % 5 !== 0) {
    const evt = new CustomEvent('show-choice');
    document.dispatchEvent(evt);
  }
}


// === js/ui.js ===

let lastDisplayedWave = 0;
let waveBannerTimer = 0;
let lastKillCount = 0;

// Module-scope cached DOM lookups for updateHUD (lazy, populated on first run).
const _hudCache = {
  hud: null,
  hpText: null,
  hpBar: null,
  hpContainer: null,
  shieldBar: null,
  panels: [],
};
let _hudCacheReady = false;
// Guard so the 9 hidden panels are toggled exactly once per play session.
let _panelsHidden = false;

const _PANEL_IDS = [
  'player-stage-badge',
  'hud-top-center',
  'hud-top-right',
  'hud-sub-bar',
  'hud-bottom-skills',
  'combo-widget',
  'perfect-dodge-banner',
  'player-value',
  'value-bar-wrapper',
];

// Track last written values so we only touch the DOM when something changed.
let _lastHpText = null;
let _lastHpPct = null;
let _lastShieldPct = null;
let _lastLowHp = null;

function _initHudCache() {
  _hudCache.hud = document.getElementById('hud');
  _hudCache.hpText = document.getElementById('player-hp');
  _hudCache.hpBar = document.getElementById('hp-bar');
  _hudCache.hpContainer = document.getElementById('hp-bar-container');
  _hudCache.shieldBar = document.getElementById('shield-bar');
  _hudCache.panels = _PANEL_IDS.map(id => document.getElementById(id));
  _hudCacheReady = true;
}

function updateHUD() {
  if (!_hudCacheReady) _initHudCache();

  const hud = _hudCache.hud;
  if (hud) {
    if (state.gameRunning && !state.gameOver) {
      hud.classList.remove('hidden');
      // WORKSTREAM 3: minimal in-game HUD — show ONLY player health.
      // Hide every other HUD panel/widget during play (kept in DOM for rollback).
      // Only run the 9-panel hide ONCE per play session.
      if (!_panelsHidden) {
        for (const el of _hudCache.panels) {
          if (el) el.classList.add('hidden');
        }
        _panelsHidden = true;
      }
    } else {
      // Not in play: re-arm so panels get re-hidden next play, and leave.
      _panelsHidden = false;
      hud.classList.add('hidden');
      return;
    }
  }

  const p = state.player;
  if (!p) return;

  // NOTE: Per-widget HUD logic (stage badge, value/power bar, wave/enemy/score,
  // telemetry, buffs/operator, bottom skills bar, combo widget, perfect-dodge
  // banner, relic tray, cooldown radials) is intentionally disabled during play
  // for the minimal-HUD workstream. Those DOM nodes are hidden above and remain
  // available for rollback.

  // 2. HP & Shield Bars (the ONLY HUD shown during play).
  // Only write to the DOM when the underlying value actually changed.
  const hpText = `HP: ${Math.max(0, Math.floor(p.hp))}/${Math.floor(p.maxHp)}`;
  if (hpText !== _lastHpText) {
    if (_hudCache.hpText) _hudCache.hpText.textContent = hpText;
    _lastHpText = hpText;
  }

  const hpPct = clamp((p.hp / p.maxHp) * 100, 0, 100);
  if (hpPct !== _lastHpPct) {
    if (_hudCache.hpBar) _hudCache.hpBar.style.width = `${hpPct}%`;
    _lastHpPct = hpPct;
  }

  const shieldPct = p.shieldHp > 0 ? clamp((p.shieldHp / p.maxHp) * 100, 0, 100) : 0;
  if (shieldPct !== _lastShieldPct) {
    if (_hudCache.shieldBar) _hudCache.shieldBar.style.width = `${shieldPct}%`;
    _lastShieldPct = shieldPct;
  }

  const lowHp = p.hp / p.maxHp < 0.3;
  if (lowHp !== _lastLowHp) {
    if (_hudCache.hpContainer) {
      if (lowHp) _hudCache.hpContainer.classList.add('low-hp');
      else _hudCache.hpContainer.classList.remove('low-hp');
    }
    _lastLowHp = lowHp;
  }

  // updateRelicTray() and updateCooldownRadials(p) are skipped during play
  // (relic tray + skills bar are hidden via the list above).
}

function updateCooldownRadials(p) {
  const cooldowns = {
    gun: p.gunCooldown > 0 ? (1 - p.gunCooldown / 0.5) * 100 : 100,
    dodge: p.dashCooldown > 0 ? (1 - p.dashCooldown / 1.2) * 100 : 100,
    overflow: p.overflowActive ? (1 - p.overflowTimer / 4) * 100 : 100,
    infinity: p.infinityCharged ? 100 : p.infinityMeter,
  };
  for (const [id, pct] of Object.entries(cooldowns)) {
    const card = document.getElementById(`skill-${id}`);
    if (!card) continue;
    const overlay = card.querySelector('.cooldown-overlay');
    if (!overlay) continue;
    if (pct >= 99.5) {
      overlay.className = 'cooldown-overlay ready';
    } else {
      overlay.className = 'cooldown-overlay';
      overlay.style.background = `conic-gradient(rgba(0,0,0,0.15) ${pct}%, transparent ${pct}%)`;
    }
  }
}

function updateRelicTray() {
  const tray = document.getElementById('relic-tray');
  if (!tray) return;
  const p = state.player;
  let html = '';
  if (p && p.relics.length > 0) {
    for (const r of p.relics) {
      html += `<span class="relic-slot" title="${r.name}: ${r.desc}">${r.symbol}</span>`;
    }
  }
  tray.innerHTML = html || '<span style="color:#ddd">⌷ ⌷ ⌷ ⌷</span>';
}

function renderCodex() {
  const collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
  const container = document.getElementById('codex-entries');
  let html = `<div class="codex-count">${collected.length} / ${LEDGER_FRAGMENTS.length} fragments recovered</div>`;
  for (const frag of LEDGER_FRAGMENTS) {
    const isCollected = collected.includes(frag.id);
    html += `<div class="codex-entry ${isCollected ? 'collected' : 'uncollected'}">`;
    html += `<div class="codex-title">${frag.title}</div>`;
    html += `<div class="codex-text">${isCollected ? frag.text : '— ??? —'}</div>`;
    html += `</div>`;
  }
  container.innerHTML = html;
}

function renderAchievements() {
  const unlocked = JSON.parse(localStorage.getItem('nz_achievements') || '[]');
  const container = document.getElementById('achievement-list');
  const ACHIEVEMENTS = [
    { id: 'firstKill',   name: 'First Blood',     desc: 'Kill your first enemy' },
    { id: 'value10',     name: 'Value',           desc: 'Reach absorbed value 10' },
    { id: 'value50',     name: 'Milestone',       desc: 'Reach absorbed value 50' },
    { id: 'value200',    name: 'Crowned',         desc: 'Reach absorbed value 200' },
    { id: 'wave5',       name: 'Survivor',        desc: 'Reach wave 5' },
    { id: 'wave10',      name: 'Veteran',         desc: 'Reach wave 10' },
    { id: 'wave15',      name: 'Overflow',        desc: 'Reach wave 15' },
    { id: 'wave20',      name: 'Unstoppable',     desc: 'Reach wave 20' },
    { id: 'wave25',      name: 'The Void',        desc: 'Reach wave 25' },
    { id: 'bossKill',    name: 'Warden Slayer',   desc: 'Defeat a boss' },
    { id: 'combo25',     name: 'Combo King',      desc: 'Reach a 25 combo streak' },
    { id: 'combo50',     name: 'Masterstroke',    desc: 'Reach a 50 combo streak' },
    { id: 'frag10',      name: 'Collector',       desc: 'Collect 10 Ledger Fragments' },
    { id: 'fragAll',     name: 'Archivist',       desc: 'Collect all 20 Ledger Fragments' },
    { id: 'relic3',      name: 'Relic Hoarder',   desc: 'Hold 3 relics at once' },
    { id: 'charHalf',    name: 'Double Trouble',  desc: 'Reach wave 10 as ½ (Half)' },
    { id: 'charImag',    name: 'Imaginary Friend',desc: 'Reach wave 10 as i (Imaginary)' },
    { id: 'charNeg',     name: 'Negative Thinking',desc: 'Reach wave 10 as −1 (Negative One)' },
    { id: 'parry10',     name: 'Parry Master',    desc: 'Successfully parry 10 times' },
  ];
  document.querySelector('.achievement-count').textContent = `${unlocked.length} / ${ACHIEVEMENTS.length}`;
  let html = '';
  for (const a of ACHIEVEMENTS) {
    const isUnlocked = unlocked.includes(a.id);
    html += `<div class="achievement-item ${isUnlocked ? 'unlocked' : 'locked'}">`;
    html += `<div class="achievement-icon">${isUnlocked ? '🏆' : '○'}</div>`;
    html += `<div class="achievement-info">`;
    html += `<div class="achievement-name">${a.name}</div>`;
    html += `<div class="achievement-desc">${isUnlocked ? a.desc : '???'}</div>`;
    html += `</div></div>`;
  }
  container.innerHTML = html;
}

function renderCharacterSelect() {
  document.getElementById('best-wave-display').textContent = state.bestWave;
  const container = document.getElementById('character-cards');
  let html = '';
  for (const [id, ch] of Object.entries(CHARACTERS)) {
    const unlocked = isCharacterUnlocked(id);
    const selected = state.selectedChar === id;
    let unlockText = '';
    if (!unlocked) {
      if (ch.unlock === 'wave5') unlockText = 'Reach wave 5';
      else if (ch.unlock === 'wave10') unlockText = 'Reach wave 10';
      else if (ch.unlock === 'wave20') unlockText = 'Reach wave 20';
      else if (ch.unlock === 'allFragments') unlockText = 'Collect all 20 fragments';
    }
    html += `<div class="char-card ${unlocked ? '' : 'locked'} ${selected ? 'selected' : ''}" data-char="${id}">`;
    html += `<div class="char-card-symbol">${ch.symbol}</div>`;
    html += `<div class="char-card-name">${ch.name}</div>`;
    html += `<div class="char-card-desc">${ch.desc}</div>`;
    if (!unlocked) html += `<div class="char-card-unlock">🔒 ${unlockText}</div>`;
    html += `</div>`;
  }
  container.innerHTML = html;

  container.querySelectorAll('.char-card:not(.locked)').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.dataset.char;
      state.selectedChar = id;
      renderCharacterSelect();
    });
  });
}

function showChoiceScreen() {
  if (!state.gameRunning || state.gameOver) return;
  // Skills/relics/specializations disabled during Katana-Zero restructure.
  return;
  const screen = document.getElementById('choice-screen');
  const cardsContainer = document.getElementById('choice-cards');
  cardsContainer.innerHTML = '';

  // Draw 3 distinct build-defining cards from the pool. Non-repeatable picks
  // (gameplay-changing unlocks) are removed once taken; repeatable ones
  // (stat bumps, relic) stay available every rest wave. Tree-exclusive
  // upgrades only appear for the player's chosen specialization tree.
  state.restCount = (state.restCount || 0) + 1;
  const pool = CHOICE_POOL.filter(c =>
    (c.repeatable || !state.takenChoices.has(c.id)) &&
    (!c.reqTree || state.player?.tree === c.reqTree));
  const bag = pool.slice();
  const choices = [];
  for (let i = 0; i < 3 && bag.length > 0; i++) {
    const idx = randInt(0, bag.length - 1);
    choices.push(bag.splice(idx, 1)[0]);
  }

  for (const choice of choices) {
    const card = document.createElement('div');
    card.className = 'choice-card';
    card.innerHTML = `
      <div class="choice-card-symbol">${choice.symbol}</div>
      <div class="choice-card-label">${choice.label}</div>
      <div class="choice-card-desc">${choice.desc}</div>
    `;
    card.addEventListener('click', () => applyChoice(choice));
    cardsContainer.appendChild(card);
  }

  screen.classList.remove('hidden');
}

function hideChoiceScreen() {
  const screen = document.getElementById('choice-screen');
  if (screen) screen.classList.add('hidden');
  state.specializationChoiceActive = false;
  const header = document.getElementById('choice-header');
  if (header && header._origText) {
    header.textContent = header._origText;
    delete header._origText;
  }
}

function applyChoice(choice) {
  hideChoiceScreen();
  const p = state.player;
  if (!p) return;
  if (!choice.repeatable) state.takenChoices.add(choice.id);
  switch (choice.type) {
    case 'lifesteal':
      p.lifestealPct += 0.02;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'VAMPIRIC', '#800', 1.5, null, 28));
      break;
    case 'gunSplit':
      p.gunSplit = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'SPLIT SHOT', '#7c4dff', 1.5, null, 28));
      break;
    case 'comboShield':
      p.comboShield = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'WARD ON COMBO', '#111', 1.5, null, 28));
      break;
    case 'dashTrail':
      p.dashTrail = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'PHANTOM TRAIL', '#111', 1.5, null, 28));
      break;
    case 'magnitude':
      p.maxHp += 15;
      p.hp = Math.min(p.maxHp, p.hp + 15);
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'MAX HP +15', '#111', 1.5, null, 28));
      break;
    case 'velocity':
      p.speedBuff = Math.min(p.speedBuff + 0.08, 1.6);
      p.speedBuffTimer = 9999;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'SPEED +8%', '#111', 1.5, null, 28));
      break;
    case 'tempo':
      p.attackCooldownReduction = (p.attackCooldownReduction || 0) + 0.04;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'FASTER ATTACK', '#111', 1.5, null, 28));
      break;
    case 'relic':
      grantRandomRelic();
      break;
    case 'reaperVamp':
      p.lifestealPct += 0.02;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'DRAINING', '#800', 1.5, null, 28));
      break;
    case 'reaperBomb':
      p.critExplode = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'DETONATE', '#ff5500', 1.5, null, 28));
      break;
    case 'gunnerSplit':
      p.gunSplit = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'WIDE BARREL', '#7c4dff', 1.5, null, 28));
      break;
    case 'gunnerRapid':
      p.gunCdMult = Math.max((p.gunCdMult || 1) * 0.8, 0.5);
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'RAPID FIRE', '#7c4dff', 1.5, null, 28));
      break;
    case 'phantomTrail':
      p.dashTrail = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'WAKING VOID', '#111', 1.5, null, 28));
      break;
    case 'phantomIframe':
      p.dashIframe = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'PHASE DASH', '#111', 1.5, null, 28));
      break;
    case 'mageDmg':
      p.specializationDmgBuff = (p.specializationDmgBuff || 0) + 0.15;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'AMPLIFY', '#7c4dff', 1.5, null, 28));
      break;
    case 'mageValue':
      p.specializationDmgBuff = (p.specializationDmgBuff || 0) + 0.2;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'MAGNIFY', '#7c4dff', 1.5, null, 28));
      break;
  }
  updateRelicTray();
}

// Hard cap on equipped relics — without it a build degrades into "own all of
// them", which removes the decision. Once full, a new relic forces a swap.
const MAX_RELICS = 5;

function grantRandomRelic() {
  const p = state.player;
  if (!p) return;
  const relicKeys = Object.keys(RELICS);
  const owned = new Set(p.relics.map(r => r.id));
  // Rare relics stay gated until after the first boss (wave 5+).
  const available = relicKeys.filter(k =>
    !owned.has(k) && !(RELICS[k].rarity === 'rare' && (state.wave || 0) < 5));
  if (available.length === 0) {
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'NO NEW RELICS', '#888', 1.5, null, 24));
    return;
  }
  const key = available[randInt(0, available.length - 1)];
  const relic = { id: key, ...RELICS[key] };
  if (p.relics.length >= MAX_RELICS) {
    showRelicSwapScreen(relic);
    return;
  }
  equipRelic(p, relic);
}

function equipRelic(p, relic) {
  p.relics.push(relic);
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, `RELIC: ${relic.name}`, '#111', 2.0, null, 32));
  playMilestone();

  if (relic.id === 'carriedRemainder') p.hitCounter = 0;
  if (relic.id === 'nullSet') p.invincible = Math.max(p.invincible, 2.0);
  updateRelicTray();
}

function showRelicSwapScreen(newRelic) {
  const screen = document.getElementById('choice-screen');
  const header = document.getElementById('choice-header');
  const cardsContainer = document.getElementById('choice-cards');
  if (header) {
    header._origText = header.textContent;
    header.textContent = 'CHOOSE A RELIC TO REPLACE';
  }
  cardsContainer.innerHTML = '';
  for (const r of state.player.relics) {
    const card = document.createElement('div');
    card.className = 'choice-card';
    card.innerHTML = `
      <div class="choice-card-symbol">${r.symbol}</div>
      <div class="choice-card-label">${r.name}</div>
      <div class="choice-card-desc">${r.desc}</div>
    `;
    card.addEventListener('click', () => {
      const idx = state.player.relics.indexOf(r);
      if (idx >= 0) state.player.relics.splice(idx, 1);
      hideChoiceScreen();
      equipRelic(state.player, newRelic);
    });
    cardsContainer.appendChild(card);
  }
  screen.classList.remove('hidden');
}

function showSpecializationChoiceScreen(milestone) {
  if (!state.gameRunning || state.gameOver) return;
  // Specializations disabled during Katana-Zero restructure.
  return;
  state.specializationChoiceActive = true;
  const screen = document.getElementById('choice-screen');
  const header = document.getElementById('choice-header');
  const cardsContainer = document.getElementById('choice-cards');
  cardsContainer.innerHTML = '';
  header._origText = header.textContent;
  const p = state.player;
  let choices;
  if (!p || !p.tree) {
    header.textContent = 'CHOOSE YOUR TREE';
    choices = Object.keys(SPECIALIZATION_TREES).map(id => ({
      choiceType: 'tree',
      treeId: id,
      label: SPECIALIZATION_TREES[id].name,
      symbol: SPECIALIZATION_TREES[id].symbol,
      desc: `${SPECIALIZATION_TREES[id].desc} — ${SPECIALIZATION_TREES[id].base}`
    }));
  } else {
    header.textContent = `${p.tree.toUpperCase()} ADVANCEMENT`;
    const pool = CHOICE_POOL.filter(c => c.reqTree === p.tree && (c.repeatable || !state.takenChoices.has(c.id)));
    choices = pool.slice(0, 3);
    if (choices.length === 0) {
      state.specializationChoiceActive = false;
      return;
    }
  }
  for (const choice of choices) {
    const card = document.createElement('div');
    card.className = 'choice-card';
    card.innerHTML = `
      <div class="choice-card-symbol">${choice.symbol}</div>
      <div class="choice-card-label">${choice.label}</div>
      <div class="choice-card-desc">${choice.desc}</div>
    `;
    card.addEventListener('click', () => {
      if (choice.choiceType === 'tree') applySpecializationChoice(choice.treeId, milestone);
      else applyChoice(choice);
    });
    cardsContainer.appendChild(card);
  }
  screen.classList.remove('hidden');
}

function hideSpecializationChoiceScreen() {
  hideChoiceScreen();
}

function applySpecializationChoice(treeId, milestone) {
  hideChoiceScreen();
  const header = document.getElementById('choice-header');
  if (header._origText) header.textContent = header._origText;
  const p = state.player;
  if (!p) { state.specializationChoiceActive = false; return; }
  p.tree = treeId;
  p.specializations.push({ milestone, type: treeId });
  switch (treeId) {
    case 'reaper':
      p.lifestealPct += 0.03;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'REAPER: +3% LIFESTEAL', '#800', 1.5, null, 28));
      break;
    case 'gunner':
      p.gunSplit = true;
      p.specializationDmgBuff = (p.specializationDmgBuff || 0) + 0.1;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'GUNNER: GUN SPLIT + DMG', '#7c4dff', 1.5, null, 28));
      break;
    case 'phantom':
      p.dashRangeBonus = (p.dashRangeBonus || 0) + 30;
      p.dashTrail = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'PHANTOM: +30 DASH, TRAIL', '#111', 1.5, null, 28));
      break;
    case 'battlemage':
      p.specializationDmgBuff = (p.specializationDmgBuff || 0) + 0.25;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'BATTLEMAGE: +0.25 DMG', '#7c4dff', 1.5, null, 28));
      break;
  }
  state.specializationChoiceActive = false;
  playMilestone();
}


function showBossNameplate(symbol, name) {
  const el = document.getElementById('boss-nameplate');
  if (!el) return;
  document.getElementById('boss-nameplate-symbol').textContent = symbol;
  document.getElementById('boss-nameplate-name').textContent = name;
  el.classList.remove('hidden');
}

function hideBossNameplate() {
  const el = document.getElementById('boss-nameplate');
  if (el) el.classList.add('hidden');
}

function showEpilogue() {
  const p = state.player;
  if (!p) return;
  const modeKey = 'nzHighScore_' + (state.gameMode || 'normal');
  const modeHigh = parseInt(localStorage.getItem(modeKey) || '0');
  if (state.score > modeHigh) {
    localStorage.setItem(modeKey, String(state.score));
  }
  state.highScore = Math.max(modeHigh, state.score);
  document.getElementById('final-score').textContent = String(state.score);
  document.getElementById('final-value').textContent = String(Math.floor(p.value));
  document.getElementById('final-kills').textContent = String(state.kills);
  document.getElementById('final-wave').textContent = String(state.wave);
  document.getElementById('high-score').textContent = String(state.highScore);

  const ops = p.operators.map(k => OPERATORS[k].symbol).join(' ');
  const treeName = p.tree ? (SPECIALIZATION_TREES[p.tree] && SPECIALIZATION_TREES[p.tree].name) || p.tree : null;
  const relicSyms = p.relics.map(r => (RELICS[r.id] && RELICS[r.id].symbol) || '◆').join('');

  let buildStr = '';
  if (treeName) buildStr += treeName;
  if (ops) buildStr += (buildStr ? ' · ' : '') + `Ops ${ops}`;
  if (relicSyms) buildStr += (buildStr ? ' · ' : '') + `Relics ${relicSyms}`;
  document.getElementById('final-build').textContent = buildStr || '—';

  const epIdx = Math.min(Math.floor(state.wave / 5), 5);
  document.getElementById('epilogue-text').textContent = EPILOGUE_LINES[epIdx] || '...the counting resumes elsewhere.';

  if (state.wave > state.bestWave) {
    state.bestWave = state.wave;
    localStorage.setItem('nzBestWave', String(state.bestWave));
  }

  document.getElementById('game-over').classList.remove('hidden');
}


// === js/main.js ===

window.keys = {};
let keyBindings = JSON.parse(localStorage.getItem('nz_keys_v2'));
if (!keyBindings) {
  keyBindings = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    keyBindings[action] = [...keys];
  }
}
window.keyBindings = keyBindings;
let mouseX = 0, mouseY = 0;
window.mouseX = mouseX;
window.mouseY = mouseY;

let seededRand = null;
function srand(seed) {
  let s = seed | 0;
  seededRand = function() {
    s |= 0; s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function rngFn() { return seededRand ? seededRand() : Math.random(); }
window.rng = rngFn;

const BIOMES = [
  { waveMin: 0,  bg: '#ffffff', tint: '#f8f8f8', name: 'Origin',       accent: '#e8e8e8' },
  { waveMin: 5,  bg: '#ffffff', tint: '#f2f5fa', name: 'Prime Field',  accent: '#dce6f0' },
  { waveMin: 10, bg: '#ffffff', tint: '#faf5f2', name: 'Imaginary',    accent: '#f0e6dc' },
  { waveMin: 15, bg: '#ffffff', tint: '#f2faf5', name: 'Transcendent', accent: '#dcf0e6' },
  { waveMin: 20, bg: '#ffffff', tint: '#faf2f5', name: '∞',            accent: '#f0dce6' },
];

function getBiome() {
  let biome = BIOMES[0];
  for (const b of BIOMES) {
    if (state.wave >= b.waveMin) biome = b;
  }
  return biome;
}

const ACHIEVEMENTS = [
  { id: 'firstKill',   name: 'First Blood',     desc: 'Kill your first enemy',                     check: () => state.kills >= 1 },
  { id: 'value10',     name: 'Value',           desc: 'Reach absorbed value 10',                   check: () => state.player && state.player.value >= 10 },
  { id: 'value50',     name: 'Milestone',       desc: 'Reach absorbed value 50',                   check: () => state.player && state.player.value >= 50 },
  { id: 'value200',    name: 'Crowned',         desc: 'Reach absorbed value 200',                  check: () => state.player && state.player.value >= 200 },
  { id: 'wave5',       name: 'Survivor',        desc: 'Reach wave 5',                              check: () => state.wave >= 5 },
  { id: 'wave10',      name: 'Veteran',         desc: 'Reach wave 10',                             check: () => state.wave >= 10 },
  { id: 'wave15',      name: 'Overflow',        desc: 'Reach wave 15',                             check: () => state.wave >= 15 },
  { id: 'wave20',      name: 'Unstoppable',     desc: 'Reach wave 20',                             check: () => state.wave >= 20 },
  { id: 'wave25',      name: 'The Void',        desc: 'Reach wave 25',                             check: () => state.wave >= 25 },
  { id: 'bossKill',    name: 'Warden Slayer',   desc: 'Defeat a boss',                             check: () => state.bossesDefeated > 0 },
  { id: 'combo25',     name: 'Combo King',      desc: 'Reach a 25 combo streak',                   check: () => state.comboMilestones.has(25) },
  { id: 'combo50',     name: 'Masterstroke',    desc: 'Reach a 50 combo streak',                   check: () => state.comboMilestones.has(50) },
  { id: 'frag10',      name: 'Collector',       desc: 'Collect 10 Ledger Fragments',               check: () => { try { return JSON.parse(localStorage.getItem('nz_fragments') || '[]').length >= 10; } catch(e) { return false; } } },
  { id: 'fragAll',     name: 'Archivist',       desc: 'Collect all 20 Ledger Fragments',           check: () => { try { return JSON.parse(localStorage.getItem('nz_fragments') || '[]').length >= 20; } catch(e) { return false; } } },
  { id: 'relic3',      name: 'Relic Hoarder',   desc: 'Hold 3 relics at once',                     check: () => state.player && state.player.relics.length >= 3 },
  { id: 'charHalf',    name: 'Double Trouble',  desc: 'Reach wave 10 as ½ (Half)',                 check: () => state.selectedChar === 'h' && state.wave >= 10 },
  { id: 'charImag',    name: 'Imaginary Friend',desc: 'Reach wave 10 as i (Imaginary)',            check: () => state.selectedChar === 'i' && state.wave >= 10 },
  { id: 'charNeg',     name: 'Negative Thinking',desc: 'Reach wave 10 as −1 (Negative One)',       check: () => state.selectedChar === '-1' && state.wave >= 10 },
  { id: 'parry10',     name: 'Parry Master',    desc: 'Successfully parry 10 times',               check: () => state.parryCount >= 10 },
];

function checkAchievements() {
  if (!state.unlockedAchievements) {
    state.unlockedAchievements = JSON.parse(localStorage.getItem('nz_achievements') || '[]');
  }
  for (const a of ACHIEVEMENTS) {
    if (!state.unlockedAchievements.includes(a.id) && a.check()) {
      state.unlockedAchievements.push(a.id);
      localStorage.setItem('nz_achievements', JSON.stringify(state.unlockedAchievements));
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 30, `🏆 ${a.name}`, '#b8953a', 3.0, null, 28));
    }
  }
}

function initGame() {
  const modeKey = 'nzHighScore_' + (state.gameMode || 'normal');
  state.highScore = parseInt(localStorage.getItem(modeKey) || '0');
  state.player = new Player(state.selectedChar || '0');
  state.clone = null;
  if (state.player.charCfg && state.player.charCfg.clone) {
    state.clone = new Clone(state.player);
  }
  state.enemies = [];
  state.projectiles = [];
  state.particles = [];
  state.floatingTexts = [];
  state.pickups = [];
  state.powerups = [];
  state.score = 0;
  state.kills = 0;
  state.gameTime = 0;
  state.spawnTimer = 0;
  state.difficulty = 1;
  state.maxEnemies = 5;
  state.combo = 0;
  state.comboTimer = 0;
  state.comboMilestones = new Set();
  state.announcedMilestones = new Set();
  state.wave = 0;
  state.waveTimer = 0;
  state.waveState = 'idle';
  state.bossActive = false;
  state.bossesDefeated = 0;
  state.waveSpawnCount = 0;
  state.hitstop = 0;
  state.flashAlpha = 0;
  state.specializationChoiceActive = false;
  state.takenChoices = new Set();
  state.restCount = 0;

  state.fragmentsPickedUp = JSON.parse(localStorage.getItem('nz_fragments') || '[]');

  state.mathSymbols = [];
  for (let i = 0; i < 20; i++) {
    state.mathSymbols.push(new MathSymbol());
  }
  state.accessibilityMode = document.getElementById('accessibility-toggle').checked;
  initHazards();
}

function update(dt, playerDt = dt) {
  state.gameTime += dt;

  updateMusic(dt, state.wave, state.bossActive);

  // Low HP heartbeat
  if (state.player && state.player.hp / state.player.maxHp < 0.25) {
    if (!state._heartbeatTimer) state._heartbeatTimer = 0;
    state._heartbeatTimer -= dt;
    if (state._heartbeatTimer <= 0) {
      playHeartbeat();
      state._heartbeatTimer = 0.8;
    }
  } else {
    state._heartbeatTimer = 0;
  }

  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.combo = 0;
      state.comboMilestones.clear();
    }
  }

  const p = state.player;
  if (p && p.ledgerDeficit > 0) {
    p.ledgerDeficit -= dt;
    if (p.invincible <= 0 && p.dashTimer <= 0) {
      p.hp -= 1.5 * dt;
      if (p.hp <= 0) {
        p.hp = 0;
        state.gameOver = true;
      }
    }
    if (p.ledgerDeficit <= 0) {
      p.ledgerDeficit = 0;
    }
  }

  if (state.combo >= 10 && !state.comboMilestones.has(10)) {
    state.comboMilestones.add(10);
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, 'CARRY THE ONE', '#111', 1.5, null, 28));
    state.screenShake = 3;
  }
  if (state.combo >= 25 && !state.comboMilestones.has(25)) {
    state.comboMilestones.add(25);
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 20);
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, 'ROUND UP +20 HP', '#111', 1.5, null, 28));
    state.screenShake = 3;
  }
  if (state.combo >= 50 && !state.comboMilestones.has(50)) {
    state.comboMilestones.add(50);
    for (const e of state.enemies) {
      if (Math.hypot(state.player.x - e.x, state.player.y - e.y) < 200) {
        e.takeDamage(30, state.player);
      }
    }
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, 'SIGNIFICANT FIGURES', '#111', 2.0, null, 32));
    state.screenShake = 5;
    state.flashAlpha = 0.3;
  }

  if (state.waveState === 'idle') {
    startWave();
  } else if (state.waveState === 'rest') {
    if (document.getElementById('choice-screen').classList.contains('hidden')) {
      state.waveTimer += dt;
      if (state.waveTimer > 2) {
        startWave();
      }
    }
  } else if (state.waveState === 'active') {
    const enemiesPerWave = 4 + state.wave * 2;
    state.difficulty = 1 + state.wave * 1.5;
    state.maxEnemies = enemiesPerWave;

    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0 && state.enemies.length < state.maxEnemies && state.waveSpawnCount < state.maxEnemies) {
      const spawnCount = Math.min(1 + Math.floor(state.wave / 3), 3);
      for (let i = 0; i < spawnCount; i++) {
        if (state.enemies.length < state.maxEnemies && state.waveSpawnCount < state.maxEnemies) {
          spawnEnemy();
          state.waveSpawnCount++;
        }
      }
      state.spawnTimer = Math.max(1.2 - state.wave * 0.03, 0.3);
    }

    if (state.waveSpawnCount >= state.maxEnemies && state.enemies.length === 0 && !state.bossActive) {
      endWave();
    }
  }

  state.player.update(playerDt);

  state.enemies = state.enemies.filter(e => {
    const alive = e.update(dt);
    return alive && !e.dead;
  });

  state.particles = state.particles.filter(p => { p.update(dt); return p.alive; });
  state.floatingTexts = state.floatingTexts.filter(f => { f.update(dt); return f.alive; });

  state.pickups = state.pickups.filter(p => {
    p.update(dt);
    if (p.alive && state.player && Math.hypot(p.x - state.player.x, p.y - state.player.y) < p.size + state.player.size * 0.3) {
      if (p instanceof LedgerFragmentPickup) {
        const frag = p.getFragment();
        if (frag) {
          if (!state.fragmentsPickedUp) state.fragmentsPickedUp = [];
          if (!state.fragmentsPickedUp.includes(frag.id)) {
            state.fragmentsPickedUp.push(frag.id);
            localStorage.setItem('nz_fragments', JSON.stringify(state.fragmentsPickedUp));
          }
          state.floatingTexts.push(new FloatingText(p.x, p.y - 20, `📖 ${frag.text}`, '#887755', 3.5, null, 12));
          state.score += 100;
        }
        for (let i = 0; i < 6; i++) {
          state.particles.push(new Particle(p.x, p.y, rand(-2, 2), rand(-2, 2), rand(2, 4), '#c8b88a', rand(0.4, 0.7)));
        }
        return false;
      }
      if (p.type === 'medkit') {
        if (state.player.hp >= state.player.maxHp) return true;
        const heal = state.player.maxHp * 0.3;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, `+${Math.floor(heal)} HP`, '#00ff66', 1.0, null, 18));
        for (let i = 0; i < 10; i++) {
          state.particles.push(new Particle(p.x, p.y, rand(-3, 3), rand(-3, 3), rand(2, 5), '#00ff66', rand(0.3, 0.6)));
        }
        return false;
      }
      if (p.type === 'hp') {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + 30);
      } else {
        state.player.value += 5;
        state.score += 50;
      }
      for (let i = 0; i < 10; i++) {
        state.particles.push(new Particle(p.x, p.y, rand(-3, 3), rand(-3, 3), rand(2, 5), '#888', rand(0.3, 0.6)));
      }
      return false;
    }
    return p.alive;
  });

  if (state.clone) state.clone.update(dt);

  state.projectiles = state.projectiles.filter(p => { p.update(dt); return p.alive; });

  state.powerups = state.powerups.filter(p => {
    p.update(dt);
    if (p.alive && state.player && Math.hypot(p.x - state.player.x, p.y - state.player.y) < p.size + state.player.size * 0.3) {
      if (p.type === 'dmg') {
        state.player.dmgBuff = 2.0;
        state.player.dmgBuffTimer = 5;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'DAMAGE UP!', '#333', 1.0, null, 18));
      } else if (p.type === 'speed') {
        state.player.speedBuff = 2.0;
        state.player.speedBuffTimer = 5;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'SPEED UP!', '#333', 1.0, null, 18));
      } else if (p.type === 'shield') {
        state.player.shieldHp = 30;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'SHIELD!', '#333', 1.0, null, 18));
      }
      for (let i = 0; i < 12; i++) {
        state.particles.push(new Particle(p.x, p.y, rand(-4, 4), rand(-4, 4), rand(3, 7), '#888', rand(0.3, 0.7)));
      }
      return false;
    }
    return p.alive;
  });

  for (const s of state.mathSymbols) s.update(dt);
  updateHazards(dt);

  if (rng() < 0.3) {
    state.particles.push(new Particle(
      rand(0, W), H + 5,
      rand(-0.2, 0.2), rand(-1.0, -0.3),
      rand(1, 3), 'rgba(0,0,0,0.04)', rand(3, 8)
    ));
  }

  if (state.player.dashTimer > 0) {
    for (const enemy of state.enemies) {
      if (Math.hypot(state.player.x - enemy.x, state.player.y - enemy.y) < state.player.size * 0.5 + enemy.size * 0.5) {
        enemy.takeDamage(5 + effectiveValue(state.player.value) * 0.3, state.player);
      }
    }
  }

  if (state.player.attackDuration > 0) {
    state.player.checkSlashHit();
  }

  checkAchievements();

  if (state.gameOver) {
    stopMusic();
    showEpilogue();
    return;
  }

  updateHUD();
}

function draw() {
  for (const s of state.mathSymbols) s.draw();
  drawHazards(ctx);
  for (const p of state.pickups) p.draw();
  for (const p of state.powerups) p.draw();
  for (const e of state.enemies) e.draw();
  for (const p of state.projectiles) p.draw();
  for (const p of state.particles) p.draw();
  if (state.player) state.player.draw();
  if (state.clone) state.clone.draw();
  for (const f of state.floatingTexts) f.draw();

  if (state.gameRunning && state.combo > 1 && state.comboTimer > 0) {
    const comboAlpha = clamp(state.comboTimer / 2, 0, 0.6);
    const comboPulse = Math.sin(Date.now() * 0.01) * 2;
    const comboGlow = Math.min(state.combo / 25, 1);
    ctx.save();
    ctx.translate(W / 2, 60);
    const scale = 1 + Math.min(state.combo * 0.02, 0.2);
    ctx.scale(scale, scale);

    if (state.combo >= 10) {
      ctx.shadowColor = `rgba(0,0,0,${0.1 + comboGlow * 0.15})`;
      ctx.shadowBlur = 10 + comboGlow * 20;
    }

    ctx.fillStyle = `rgba(0,0,0,${comboAlpha})`;
    const comboSize = 28 + Math.min(state.combo, 20);
    ctx.font = `bold ${(comboSize + comboPulse) * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(`${state.combo}x COMBO`, 0, 0);
    ctx.shadowBlur = 0;

    if (state.combo >= 10) {
      ctx.fillStyle = `rgba(0,0,0,${comboAlpha * 0.3 + comboGlow * 0.4})`;
      ctx.fillRect(-comboSize * 1.5, comboSize * 0.4, comboSize * 3, 1 + comboGlow * 2);
    }

    if (state.combo >= 10 && state.comboTimer > 0.5) {
      ctx.fillStyle = `rgba(0,0,0,${comboAlpha * 0.3})`;
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'top';
      const labels = [];
      if (state.comboMilestones.has(10)) labels.push('✓ Carry');
      if (state.comboMilestones.has(25)) labels.push('✓ Round');
      if (state.comboMilestones.has(50)) labels.push('✓ SigFig');
      if (labels.length > 0) ctx.fillText(labels.join(' '), 0, comboSize * 0.7);
    }
    ctx.restore();
  }

  if (state.waveState === 'rest' && state.player) {
    const val = Math.floor(state.player.value);
    let flavor = REST_FLAVOR[REST_FLAVOR.length - 1].text;
    for (const entry of REST_FLAVOR) {
      if (val >= entry.min) { flavor = entry.text; break; }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.font = `${13 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(flavor, W / 2, H / 2 + 80);

    const restDuration = state.restDuration || 6;
    const remaining = Math.max(0, restDuration - state.waveTimer);
    const barW = 120;
    const barH = 3;
    const barX = W / 2 - barW / 2;
    const barY = H / 2 + 105;
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(barX, barY, barW * (remaining / restDuration), barH);
  }

  for (let x = 0; x < W; x += 50) {
    const edgeDist = Math.min(x, W - x) / (W * 0.5);
    const gridAlpha = 0.02 * edgeDist;
    ctx.strokeStyle = `rgba(0,0,0,${gridAlpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 50) {
    const edgeDist = Math.min(y, H - y) / (H * 0.5);
    const gridAlpha = 0.02 * edgeDist;
    ctx.strokeStyle = `rgba(0,0,0,${gridAlpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(30, H - 20);
  ctx.lineTo(W - 30, H - 20);
  ctx.stroke();
  for (let x = 50; x < W - 30; x += 60) {
    ctx.beginPath(); ctx.moveTo(x, H - 16); ctx.lineTo(x, H - 24); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.font = `${8 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(String(Math.floor(x / 60)), x, H - 22);
  }
}

let lastTime = 0;

function gameLoop(time) {
  const rawDt = Math.min((time - lastTime) / 1000, 0.05);
  lastTime = time;

  let dt = rawDt;
  if (!state.accessibilityMode && state.hitstop > 0) {
    dt = 0;
    state.hitstop -= rawDt;
    if (state.hitstop < 0) state.hitstop = 0;
  }

  if (state.perfectDodgeTimeDilation > 0) {
    state.perfectDodgeTimeDilation -= rawDt;
    if (state.perfectDodgeTimeDilation < 0) state.perfectDodgeTimeDilation = 0;
  }

  const worldDt = state.perfectDodgeTimeDilation > 0 ? dt * 0.2 : dt;

  Camera.update(dt);

  const biome = getBiome();
  if (ctx) {
    if (ctx.createRadialGradient) {
      const bgGrad = ctx.createRadialGradient(W/2, H/2, 0, W/2, H/2, W * 0.7);
      bgGrad.addColorStop(0, '#fdfcfa');
      bgGrad.addColorStop(0.7, '#f8f6f2');
      bgGrad.addColorStop(1, '#f0ece4');
      ctx.fillStyle = bgGrad;
    } else {
      ctx.fillStyle = biome.bg || '#ffffff';
    }
    Camera.apply(ctx);
    ctx.fillRect(-40, -40, W + 80, H + 80);

    if (state.wave >= 5) {
      ctx.fillStyle = biome.tint;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }

    if (ctx.createRadialGradient) {
      const vigGrad = ctx.createRadialGradient(W/2, H/2, W * 0.3, W/2, H/2, W * 0.7);
      vigGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vigGrad.addColorStop(1, 'rgba(0,0,0,0.06)');
      ctx.fillStyle = vigGrad;
      ctx.fillRect(0, 0, W, H);
    }
  }

  if (state.gameRunning && !state.gameOver && !state.specializationChoiceActive && !state.paused) {
    update(worldDt, dt);
  }

  if (ctx) {
    draw();
    Camera.reset(ctx);

    if (state.perfectDodgeTimeDilation > 0) {
      // Desaturation overlay
      ctx.fillStyle = 'rgba(245, 240, 230, 0.15)';
      ctx.fillRect(0, 0, W, H);
      // Subtle radial lines from center
      const cx = state.player ? state.player.x : W/2;
      const cy = state.player ? state.player.y : H/2;
      ctx.save();
      ctx.globalAlpha = 0.04;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * W, cy + Math.sin(a) * W);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (state.player && state.gameRunning && !state.gameOver) {
      const hpPct = state.player.hp / state.player.maxHp;
      state.vignetteAlpha = hpPct < 0.3 ? (0.3 - hpPct) * 1.5 : 0;
      if (state.vignetteAlpha > 0) {
        let fill = 'rgba(0,0,0,0.1)';
        if (ctx.createRadialGradient) {
          const grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.7);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, `rgba(0,0,0,${state.vignetteAlpha * 0.5})`);
          fill = grad;
        }
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, W, H);
        if (Math.sin(Date.now() * 0.005) > 0) {
          ctx.fillStyle = `rgba(0,0,0,${state.vignetteAlpha * 0.3})`;
          ctx.font = `${14 * (state.textScale || 1)}px "Times New Roman", serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText('⚠ LOW HP', W / 2, H - 40);
        }
      }
    }
  }

  requestAnimationFrame(gameLoop);
}

function findActionForKey(key) {
  for (const [action, keys] of Object.entries(keyBindings)) {
    if (keys.includes(key)) return action;
  }
  return null;
}

function handleAction(action) {
  if (!state.player || !state.gameRunning || state.gameOver) return;
  switch (action) {
    case 'dash': state.player.dash(); break;
    case 'jump': state.player.jump(); break;
  }
}

document.addEventListener('keydown', e => {
  const key = e.key ? e.key.toLowerCase() : '';
  window.keys[key] = true;
  
  if (e.key === 'Escape' || key === 'p') {
    if (state.gameRunning && !state.gameOver && !state.specializationChoiceActive) {
      state.paused = !state.paused;
      const ps = document.getElementById('pause-screen');
      if (ps) ps.classList.toggle('hidden', !state.paused);
      e.preventDefault();
      return;
    }
  }

  if (state.paused) return;

  const p = state.player;
  if (!p || !state.gameRunning || state.gameOver) return;
  const action = findActionForKey(key);
  if (action) {
    e.preventDefault();
    handleAction(action);
  }
});

document.addEventListener('keyup', e => {
  window.keys[e.key.toLowerCase()] = false;
});

function safeAddListener(id, event, cb) {
  const el = document.getElementById(id);
  if (el) el.addEventListener(event, cb);
}

const canvasEl = document.getElementById('gameCanvas');
if (canvasEl) {
  canvasEl.addEventListener('mousemove', e => {
    const rect = e.target.getBoundingClientRect();
    mouseX = e.clientX - rect.left;
    mouseY = e.clientY - rect.top;
    window.mouseX = mouseX;
    window.mouseY = mouseY;
  });

  canvasEl.addEventListener('contextmenu', e => {
    e.preventDefault();
  });

  canvasEl.addEventListener('mousedown', e => {
    if (!state.gameRunning || state.gameOver || state.paused || !state.player) return;
    const rect = e.target.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const angle = Math.atan2(my - state.player.y, mx - state.player.x);
    const btnKey = 'mouse' + (e.button + 1);
    if (keyBindings.gun && keyBindings.gun.includes(btnKey)) { state.player.shootPistol(angle); }
    if (keyBindings.sword && keyBindings.sword.includes(btnKey)) { state.player.swingSword(angle); }
  });
}

document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.gameMode = btn.dataset.mode;
    const seedDisplay = document.getElementById('daily-seed-display');
    if (seedDisplay) {
      if (state.gameMode === 'daily') {
        const today = new Date().toISOString().slice(0, 10);
        seedDisplay.textContent = `Seed: ${today}`;
        seedDisplay.classList.remove('hidden');
      } else {
        seedDisplay.classList.add('hidden');
      }
    }
  });
});

safeAddListener('start-btn', 'click', () => {
  initAudio();
  initMusic();
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  if (state.gameMode === 'daily') {
    const today = new Date().toISOString().slice(0, 10);
    let seed = 0;
    for (let i = 0; i < today.length; i++) seed = seed * 31 + today.charCodeAt(i);
    srand(seed);
  } else {
    seededRand = null;
  }
  initGame();
  state.gameRunning = true;
  startMusic();
});

safeAddListener('achievements-btn', 'click', () => {
  renderAchievements();
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  const viewer = document.getElementById('achievements-viewer');
  if (viewer) viewer.classList.remove('hidden');
});

safeAddListener('achievements-close-btn', 'click', () => {
  const viewer = document.getElementById('achievements-viewer');
  if (viewer) viewer.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
});

safeAddListener('accessibility-toggle', 'change', () => {
  const toggle = document.getElementById('accessibility-toggle');
  if (state && toggle) state.accessibilityMode = toggle.checked;
});

const tsSelect = document.getElementById('text-scale');
const savedTs = localStorage.getItem('nz_textScale') || '1';
state.textScale = parseFloat(savedTs);
if (tsSelect) {
  tsSelect.value = savedTs;
  tsSelect.addEventListener('change', () => {
    state.textScale = parseFloat(tsSelect.value);
    localStorage.setItem('nz_textScale', tsSelect.value);
  });
}

const cbSelect = document.getElementById('colorblind-mode');
const savedCb = localStorage.getItem('nz_colorblind') || 'none';
if (cbSelect) {
  cbSelect.value = savedCb;
  cbSelect.addEventListener('change', () => {
    localStorage.setItem('nz_colorblind', cbSelect.value);
    applyColorblindFilter(cbSelect.value);
  });
}

function applyColorblindFilter(mode) {
  const canvas = document.getElementById('gameCanvas');
  if (canvas) canvas.className = mode !== 'none' ? `colorblind-${mode}` : '';
}
applyColorblindFilter(savedCb);

function buildKeyBindingsUI() {
  const list = document.getElementById('key-bindings-list');
  if (!list) return;
  list.innerHTML = '';
  for (const [action, keys] of Object.entries(keyBindings)) {
    const label = KEY_LABELS[action] || action;
    const row = document.createElement('div');
    row.className = 'key-binding-row';
    row.innerHTML = `<span>${label}</span>`;
    const keysContainer = document.createElement('div');
    keysContainer.className = 'key-binding-keys';
    keys.forEach((key, idx) => {
      const btn = document.createElement('button');
      btn.className = 'key-binding-btn';
      btn.textContent = key;
      btn.dataset.action = action;
      btn.dataset.idx = idx;
      btn.addEventListener('click', startKeyCapture);
      keysContainer.appendChild(btn);
    });
    row.appendChild(keysContainer);
    list.appendChild(row);
  }
}

function startKeyCapture(e) {
  const btn = e.target;
  const action = btn.dataset.action;
  const idx = parseInt(btn.dataset.idx);
  btn.textContent = 'Press a key...';
  btn.classList.add('capturing');

  const handler = (ev) => {
    ev.preventDefault();
    const key = ev.key ? ev.key.toLowerCase() : '';
    if (!key && ev.button !== undefined) {
      btn.textContent = 'mouse' + (ev.button + 1);
      btn.classList.remove('capturing');
      keyBindings[action][idx] = 'mouse' + (ev.button + 1);
      localStorage.setItem('nz_keys_v2', JSON.stringify(keyBindings));
      document.removeEventListener('keydown', handler);
      document.removeEventListener('mousedown', handler);
      return;
    }
    btn.textContent = key || 'mouse' + ev.button;
    btn.classList.remove('capturing');
    keyBindings[action][idx] = key;
    localStorage.setItem('nz_keys_v2', JSON.stringify(keyBindings));
    document.removeEventListener('keydown', handler);
    document.removeEventListener('mousedown', handler);
  };
  document.addEventListener('keydown', handler);
  document.addEventListener('mousedown', handler);
}

safeAddListener('show-key-bindings', 'click', () => {
  const panel = document.getElementById('key-bindings-panel');
  if (panel) {
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    buildKeyBindingsUI();
  }
});

safeAddListener('reset-keys-btn', 'click', () => {
  keyBindings = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    keyBindings[action] = [...keys];
  }
  localStorage.setItem('nz_keys_v2', JSON.stringify(keyBindings));
  buildKeyBindingsUI();
});

safeAddListener('choose-char-btn', 'click', () => {
  renderCharacterSelect();
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  const select = document.getElementById('character-select');
  if (select) select.classList.remove('hidden');
});

safeAddListener('char-back-btn', 'click', () => {
  const select = document.getElementById('character-select');
  if (select) select.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
});

safeAddListener('codex-btn', 'click', () => {
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  renderCodex();
  const viewer = document.getElementById('codex-viewer');
  if (viewer) viewer.classList.remove('hidden');
});

safeAddListener('codex-close-btn', 'click', () => {
  const viewer = document.getElementById('codex-viewer');
  if (viewer) viewer.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
});

safeAddListener('restart-btn', 'click', () => {
  stopMusic();
  initAudio();
  initMusic();
  const gameOverEl = document.getElementById('game-over');
  if (gameOverEl) gameOverEl.classList.add('hidden');
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  startMusic();
});

document.addEventListener('show-choice', () => {
  showChoiceScreen();
});

document.addEventListener('show-specialization-choice', (e) => {
  showSpecializationChoiceScreen(e.detail.milestone);
});

safeAddListener('close-keys-btn', 'click', () => {
  const panel = document.getElementById('key-bindings-panel');
  if (panel) panel.style.display = 'none';
});

const resumeBtn = document.getElementById('resume-btn');
if (resumeBtn) resumeBtn.addEventListener('click', () => {
  if (state.gameRunning && !state.gameOver) {
    state.paused = false;
    const ps = document.getElementById('pause-screen');
    if (ps) ps.classList.add('hidden');
  }
});

requestAnimationFrame(gameLoop);


