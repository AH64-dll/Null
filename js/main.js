import { ctx, W, H, DPR, flushCtxDepth } from './canvas.js';
import { rand, randInt, clamp, rng, effectiveValue } from './utils.js';
import { Particle, FloatingText, MathSymbol } from './effects.js';
// W6 VFX primitives (Task A lands in parallel): namespace import so the four
// new draw-only primitives (RunningSum/CommitFlash/WhiteoutWipe/
// PrimeFactorBurst) are safe to reference BEFORE they exist — a missing named
// import would fail at link time, a missing namespace property is just
// undefined. Every call site typeof-guards; the guards are no-ops once Task A
// lands (they were present in the tree at E implementation time).
import * as w6fx from './effects.js';

// Bundle-safe W6 VFX accessor (2026-08-06 fix): build.js strips every
// `import` line when it flattens the sources into js/game.js, so the `w6fx`
// namespace does NOT exist in the built bundle — `typeof w6fx.CommitFlash`
// then throws ReferenceError the first time the fx queue draws (the game
// loop logged 'frame error: w6fx is not defined' every frame). In the
// bundle the primitives exist as top-level functions (classic script →
// window properties), so resolve through window there; in ESM tests the
// namespace exists. `typeof w6fx` is safe on an undeclared identifier.
const W6FX = (typeof w6fx !== 'undefined') ? w6fx : window;
import { KatanaPlayer, charAbsorbMult, CODE_ALIAS } from './katana-player.js';
import { Enemy } from './enemy.js';
// W6 A4 prime-factor helper (Task C): pure factorize(enemy.value) for the
// finisher burst. Guarded at the call site (cross-task contract).
import { factorize, MAX_ENEMIES_HARD_CAP } from './enemy-utils.js';
import { Clone, LedgerFragmentPickup, Pickup, Powerup } from './powerups.js';
import { initAudio, initMusic, startMusic, stopMusic, updateMusic, playHeartbeat, suspendAudio, resumeAudio, playHurt, playPickup, playPowerup, playPowerupPickup, playDeath, playHitConfirm, playBlock, playEventStart, playEventEnd, playGauntletStart, playBestiaryComplete, getMasterVolume, setMasterVolume, playZoneDetonate, playBossTick } from './audio.js';
import { state } from './state.js';
import { hooks } from './hooks.js';
import { startWave, endWave, spawnEnemy } from './wave.js';
import { updateHUD, renderCodex, renderAchievements, renderCharacterSelect, showEpilogue, renderExchange, renderLeaderboard, updateDailyLine, resetWaveBanner } from './ui.js';
import { initHazards, updateHazards, drawHazards } from './hazards.js';
import { REST_FLAVOR } from '../data/lore.js';
import { Camera } from './camera.js';
import { drawLedgerBackground } from './ledger.js';
import { DEFAULT_KEYS, KEY_LABELS } from '../data/keys.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { computeDigits } from '../data/shop.js';
import { THEOREMS, theoremMult } from '../data/theorems.js';
// MED-2 (FlowAudit 2026-08-11): the unlockable set lives in
// data/achievements.js — ui.js's renderer once hand-rolled a 17-item copy
// (missing ledgerComplete) while this module had 18. One list, both sides.
import { ACHIEVEMENTS } from '../data/achievements.js';

// W4 (Task E): marker for setup.js's global afterEach — the run-flow reset
// (resetEpilogueFlow) must only load this module from workers that already
// import it; importing it into unrelated workers would register the kill
// hooks (W2 drops, bestiary) and change their rng-sensitive assertions.
state._mainLoaded = true;

window.keys = {};
let keyBindings = null;
try {
  const stored = JSON.parse(localStorage.getItem('nz_keys_v2'));
  keyBindings = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : null;
} catch (e) {
  keyBindings = null;
}
// Merge stored bindings over the defaults, validating each entry: a missing,
// empty, or malformed stored binding keeps the default keys, so a single
// corrupt/partial stored binding can never disable an action (e.g. an empty
// moveLeft array used to silently kill the A key). Valid rebinds are kept.
keyBindings = keyBindings || {};
const merged = {};
for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
  const storedKeys = keyBindings[action];
  const valid = Array.isArray(storedKeys) && storedKeys.length > 0 && storedKeys.every((k) => typeof k === 'string' && k.length > 0);
  merged[action] = valid ? [...storedKeys] : [...keys];
}
keyBindings = merged;
window.keyBindings = keyBindings;

// 2026-08-06 controls column: the start screen shows the LIVE bindings (the
// old static "WASD — Move" text lied after a rebind). Read-only DOM writes;
// called once at load and after every rebind/reset so the player always sees
// the keys that actually move/attack. `keyLabel` maps storage ids to display
// text (mouse buttons, special keys, arrows); plain letters are uppercased.
// Any un-mapped physical code falls back to its letter ('keyx' -> 'X') so a
// rebind never displays raw 'KEYX' in the controls column (sweep matrix
// 2026-08-11).
export function keyLabel(keys) {
  const map = { mouse1: 'LMB', mouse2: 'RMB', mouse3: 'MMB', ' ': 'SPACE', shift: 'SHIFT', tab: 'TAB', control: 'CTRL', alt: 'ALT', enter: 'ENTER', escape: 'ESC', backspace: 'BACKSPACE', keyw: 'W', keya: 'A', keys: 'S', keyd: 'D', keyq: 'Q', keyf: 'F', keyr: 'R' };
  return (keys || []).map((k) => map[k] || (k.length === 1 ? k.toUpperCase()
    : /^key.$/.test(k) ? k.slice(3).toUpperCase()
    : k.replace(/^arrow/, '').toUpperCase())).join(' / ');
}

export function refreshControlsBindings() {
  // Read the module map, not window.keyBindings: the RESET handler
  // reassigns keyBindings wholesale, and the window reference would then
  // point at the stale pre-reset object (WireAudit 2026-08-11 — the ctrl-*
  // column showed the OLD bindings right after Reset).
  const kb = keyBindings || {};
  const sets = {
    move: ['moveUp', 'moveLeft', 'moveDown', 'moveRight'],
    gun: ['gun'],
    sword: ['sword'],
    dash: ['dash'],
    blink: ['blink'],
    swap: ['swap'],
    swapBack: ['swapBack'],
    special: ['special'],
    divide: ['divide'],
    reel: ['reel'],
  };
  for (const [id, actions] of Object.entries(sets)) {
    const el = document.getElementById('ctrl-' + id);
    if (!el) continue;
    if (id === 'move') {
      // one primary key per direction (the first bound key of each action)
      const primaries = actions.map((a) => (kb[a] || [])[0]).filter(Boolean);
      el.textContent = primaries.map((k) => keyLabel([k])).join(' ');
    } else {
      el.textContent = keyLabel(actions.flatMap((a) => kb[a] || []));
    }
  }
}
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
// Only install the fallback when nothing is seeded yet: the test harness
// seeds window.rng in setup.js BEFORE any game import, and main.js must not
// clobber it (an import-time overwrite would push every test file onto
// Math.random — silently nondeterministic). The `name === 'rng'` check
// covers the browser: game.js is a CLASSIC script, so its top-level
// `function rng` declaration is itself a window property — `window.rng` is
// NEVER undefined at load, it's the bundle's own rng function. Without the
// name check the fallback never installs and every rng() call recurses into
// itself (window.rng() → rng() → window.rng() → …). The install replaces
// the shadow with the real seeded fallback, restoring the pre-seeded-RNG
// browser behavior (Math.random, or srand's stream for daily/weekly runs).
// No legit seed is named 'rng' (mulberry32 → '', Math.random → 'random',
// stubs → ''), so the check only ever catches the self-shadow.
if (!window.rng || window.rng.name === 'rng') window.rng = rngFn;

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

// ── Task D: run-flow control (module-local; Task E may mirror these onto
// state.js if the headless harness needs to read them) ──
const DEATH_SEQ_DURATION = 1.2; // seconds of slow-mo before the epilogue
const PARTICLE_CAP = 800;       // hard budget for state.particles

let _ended = false;           // world updates frozen (epilogue is up)
let _deathSeqStarted = false; // death sequence began (slow-mo + sound)
let _winDone = false;         // wave-25 win epilogue handled
let _deathSeqTimer = 0;
let _lastHp = 0;              // player hurt-feedback detectors
let _lastValue = 0;
let _lastShieldHp = 0;
let _w8LastEventWave = 0;
let _lastKillsSeen = 0;      // C1 kill-cam: kills seen as of the last update
let _lastBossesSeen = 0;     // C1 kill-cam: boss defeats seen last update

// W2 pickups (Task E): the 3 new pickup types (∑ +C π) drop from a modest
// weighted roll on every kill. The hp/value/medkit roll lives in enemy.js
// (Task B), so this branch is wired from main.js via the kill hook instead —
// it is main.js-owned code using the seeded rng() only, keeping playthroughs
// byte-identical. Collection of all 9 new types happens in the pickup filters.
const W2_PICKUP_TYPES = ['sum', 'cplus', 'pic'];
hooks.on('kill', (enemy) => {
  if (!enemy) return;
  // W3 PRIME LOCKDOWN (Task E): every kill drops nothing — the event
  // suppresses all pickup/powerup rolls (enemy.js gates its own; this W2
  // roll is gated here) and replaces them with a guaranteed bonus value
  // pickup on every 10th kill (spawned below in the event kill hook).
  // W4 ZERO PICKUPS (Task E): the theorem gates this roll too — the plan's
  // "ALL pickup+powerup drop rolls" spans the kill-hook drop as well
  // (enemy.js gates die()'s table; the W2 hook is the other drop source).
  if (state.eventType !== 'primeLockdown' && !state.theorems.includes('zeroPickups') && rng() < 0.04) {
    state.pickups.push(new Pickup(
      clamp(enemy.x + rand(-20, 20), 30, W - 30),
      clamp(enemy.y + rand(-20, 20), 30, H - 30),
      W2_PICKUP_TYPES[randInt(0, W2_PICKUP_TYPES.length - 1)]
    ));
  }
});

// ── W4 bestiary (Task E): the Warden's Index — every kill records the slain
// enemy's type. Persisted to nz_bestiary (guarded) on every kill: one small
// write, no throttle needed, and no edge case where the last kill is lost.
// state.bestiary is loaded from nz_bestiary in initGame and NEVER reset.
// "Ledger Complete" fires the completion fanfare once per session.
let _bestiaryCelebrated = false;
hooks.on('kill', (enemy) => {
  if (!enemy || !ENEMY_TYPES.some(t => t.id === enemy.type)) return;
  const rec = state.bestiary[enemy.type] || { kills: 0, firstWave: state.wave, seen: true };
  rec.kills += 1;
  if (rec.firstWave === undefined) rec.firstWave = state.wave;
  rec.seen = true;
  state.bestiary[enemy.type] = rec;
  try { localStorage.setItem('nz_bestiary', JSON.stringify(state.bestiary)); } catch (e) { /* privacy mode */ }
  if (!_bestiaryCelebrated) {
    const types = Object.values(state.bestiary);
    if (types.length >= ENEMY_TYPES.length && types.every(r => r.kills > 0)) {
      _bestiaryCelebrated = true;
      playBestiaryComplete();
    }
  }
});

// ── W4 gauntlet (Task E): while a BOSS GAUNTLET run is live, total the value
// the player absorbs from bosses (die() grants value×3 per boss — "ABSORBED!
// +X"). The win epilogue replaces the run score with that absorbed total +
// the time bonus (triggered by the 6th bossDefeat — the full 5→10→15→20→25→5
// rotation cycle that Task A's spawnBoss drives via state.gauntletIndex).
let _gauntletBossValue = 0;
let _gauntletBosses = 0;
hooks.on('bossDefeat', (boss) => {
  if (!boss) return;
  if (state.gameMode === 'gauntlet' && !state.gameOver) {
    _gauntletBossValue += (boss.value || 0) * 3;
    _gauntletBosses += 1;
    if (_gauntletBosses >= 6) triggerGauntletWin();
  }
});

// ── W3 event waves (Task E): state.eventType ('fibonacci' | 'primeLockdown'
// | 'division') is rolled and set by wave.js startWave (Task B) before the
// waveStart emit; this module owns the reward/UI wiring — banners, the
// division scoreMult, the prime-lockdown bonus drops, and the fibonacci
// cluster powerup. Everything here is rng()-only and deterministic.
const FIB_SEQ = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987];
function isFib(value) {
  return Number.isInteger(value) && value > 0 && FIB_SEQ.indexOf(value) >= 0;
}
const EVENT_BANNER_TEXT = {
  fibonacci: 'FIBONACCI WAVE',
  primeLockdown: 'PRIME LOCKDOWN',
  division: 'DIVISION EVENT',
  limit: 'LIMIT WAVE', zeroHour: 'ZERO HOUR', goldenRatio: 'GOLDEN RATIO',
  mirrorDim: 'MIRROR DIM', drift: 'TRANSCENDENTAL DRIFT',
  inverseSummer: 'INVERSE SUMMER', ledgerW25: 'THE LEDGER',
};
// Fibonacci cluster state (Task E): the {fibIdx, t} of recent fib-valued
// kills, pruned to a 3s window; a run of 3 consecutive fib indices awards a
// guaranteed powerup. Reset per event wave and per run.
// NOTE: every mechanic in the two event kill hooks is rng()-FREE — spawn
// positions are clamped to the kill site and the cluster powerup type cycles
// — so the seeded rng stream is byte-identical to a run with no events
// (nothing about the events can perturb determinism).
let _fibCluster = [];
let _fibAwardTurn = 0;
const FIB_POWERUP_TYPES = ['dmg', 'speed', 'shield'];

// ── W6 A2 absorb running-sum (Task E): the pending absorb window. Absorb
// sites in the pickup filter accumulate {segments, timer} here (module-private
// state like _fibCluster — no state.js edits); a sword swing commits the
// window, or the ~0.8s idle timer commits it from update(). Commit spawns the
// RunningSum line (+3 +7 +12 → 22) + gold CommitFlash via Task A's primitives
// (typeof-guarded). PURE: timers + fixed math, no rng — seeded playthroughs
// are untouched. Reset in initGame (+ continueEndless).
let _pendingSum = [];
let _pendingSumT = 0;
const RUNNING_SUM_WINDOW = 0.8; // seconds of idle before an auto-commit

// R2 ROUND UP (Task E): the in-progress sword-key cashout hold — {t, angle}
// (t = seconds held without a swing) or null. Started by the keydown handler
// at combo ≥ 25 with the internal cd ready; advanced in update(); resolved to
// a cashout at 0.5s or a deferred swing if the key is released early.
// Module-private (transient input state, like _pendingSum — no state.js
// edits); reset in initGame + continueEndless.
let _roundUpHold = null;
const ROUND_UP_HOLD = 0.5; // seconds held to cash the streak
const ROUND_UP_CD = 8;     // internal cooldown after a cashout (state.roundUpCd)

function _applyRoundUpHeal() {
  const p = state.player;
  if (!p) return;
  p.hp = Math.min(p.maxHp, p.hp + 20);
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, 'ROUND UP +20 HP', '#111', 1.5, null, 28));
  state.screenShake = 3;
}


// W6 fx queue (Task E): Task A's four primitives are draw-time functions
// (x, y, t[, args]) with a caller-owned clock — records are queued at EVENT
// time, aged in update() (t += dt real seconds), rendered in draw(). Lifetimes:
// wipe 0.25 (maxT), burst 0.7, commit 0.3, sum 0.8. The queue is reset in
// initGame + continueEndless (module-private, like _pendingSum).
const _w6fx = [];
const W6FX_LIFETIME = { commit: 0.3, sum: 0.8, wipe: 0.25, burst: 0.7 };

function _addRunningSumSegment(amt) {
  if (!Number.isFinite(amt) || amt <= 0) return;
  _pendingSum.push(amt);
  _pendingSumT = RUNNING_SUM_WINDOW;
}

function _commitRunningSum() {
  if (_pendingSum.length === 0) return;
  const segments = [..._pendingSum];
  _pendingSum = [];
  _pendingSumT = 0;
  if (!state.player) return;
  // Task A contract: CommitFlash(x, y, t) gold burst + RunningSum(x, y,
  // segments, t) "+a +b +c → sum" line (t = age s; the primitive derives the
  // total from segments; both self-scale under accessibilityMode).
  _w6fx.push({ kind: 'commit', x: state.player.x, y: state.player.y, t: 0 });
  _w6fx.push({ kind: 'sum', x: state.player.x, y: state.player.y - 26, segments, t: 0 });
}

// ── W6 C2 finisher whiteout + A4 prime-factor burst (Task E listener): the
// step-3 finisher kill hook (Task C emits from katana-player.js AFTER the kill
// resolves). Spawns the white radial wipe at the kill site + a 0.12s hitstop
// freeze (SKIPPED under accessibilityMode — the wipe stays, Task A's
// WhiteoutWipe self-scales); PrimeFactorBurst shows the factorized enemy value
// in the finisher gold. Deterministic: hitstop is a plain timer and both
// primitives are Task A's rng-free draws — zero rng consumption.
const FINISHER_GOLD = '#ffd700';
hooks.on('finisherKill', ({ enemy, dmg }) => {
  if (!enemy) return;
  const x = Number.isFinite(enemy.x) ? enemy.x : 0;
  const y = Number.isFinite(enemy.y) ? enemy.y : 0;
  if (!state.accessibilityMode) {
    state.hitstop = Math.max(state.hitstop || 0, 0.12);
  }
  // Task A contract: WhiteoutWipe(x, y, t, maxT) — the wipe self-scales
  // (radius ×0.55) under accessibilityMode, so it is queued unconditionally.
  _w6fx.push({ kind: 'wipe', x, y, t: 0, maxT: 0.25 });
  // Task C contract: factorize(enemy.value ≥ 2); value < 2 → display 2.
  const v = Number.isInteger(enemy.value) && enemy.value >= 2 ? enemy.value : 2;
  if (typeof factorize === 'function') {
    _w6fx.push({ kind: 'burst', x, y, factors: factorize(v), color: FINISHER_GOLD, t: 0 });
  }
});
hooks.on('waveStart', (wave) => {
  if (!state.eventType) return;
  playEventStart();
  state.eventBanner = {
    text: EVENT_BANNER_TEXT[state.eventType] || 'EVENT WAVE',
    t: 4,
  };
  state.primeLockdownKills = 0;
  state.scoreMult = state.eventType === 'division' ? 1.5 : 1;
  _fibCluster = [];
  state.limitKills = 0;
  state.limitDamageTaken = false;
  state.zeroHourTimer = 0;
  state.zeroHourSpawned = false;
  state.eventRewarded = false;
});
hooks.on('kill', (enemy) => {
  if (!enemy) return;
  if (state.eventType === 'limit') state.limitKills++;
  if (state.eventType === 'mirrorDim' && state.gridState.length) {
    const col = Math.max(0, Math.min(7, Math.floor(enemy.x / (W / 8))));
    const row = Math.max(0, Math.min(5, Math.floor(enemy.y / (H / 6))));
    if (!state.gridState[row * 8 + col]) enemy._eventValueMult = 1.5;
  }
  if (state.eventType === 'zeroHour' && enemy.type === 'zero') {
    state.zeroHourSpawned = false;
    state.zeroHourFailed = true;
  }
  if (state.eventType === 'mirrorDim' && enemy._eventValueMult === 1.5 && state.player) {
    state.player.value += enemy.value * 0.5;
    state.score += Math.floor(enemy.value * 0.5);
  }
  // PRIME LOCKDOWN bonus: every 10th kill drops a value pickup worth the
  // killed enemy's value (the only drop that fires during the event).
  if (state.eventType === 'primeLockdown') {
    state.primeLockdownKills++;
    if (state.primeLockdownKills % 10 === 0) {
      // W5 ZERO-SUM (Task B): wave ≥ 51 — the event's bonus becomes an hp
      // drop (value has left the arena; the every-10th cadence still fires).
      const pk = new Pickup(clamp(enemy.x, 30, W - 30), clamp(enemy.y, 30, H - 30), state.wave >= 51 ? 'hp' : 'value');
      pk.value = enemy.value;
      state.pickups.push(pk);
    }
  }
  // FIBONACCI cluster: 3 consecutive fib-sequence values (n, n+1, n+2) killed
  // within 3s of each other award a guaranteed dmg/speed/shield powerup.
  // Suppressed during PRIME LOCKDOWN — the every-10th value pickup is the
  // event's only drop, so suppression stays airtight.
  const fibIdx = state.eventType === 'primeLockdown' ? -1 : FIB_SEQ.lastIndexOf(enemy.value);
  if (fibIdx >= 0) {
    const now = state.gameTime;
    _fibCluster.push({ idx: fibIdx, t: now });
    while (_fibCluster.length > 0 && now - _fibCluster[0].t > 3) _fibCluster.shift();
    const seen = [...new Set(_fibCluster.map(k => k.idx))].sort((a, b) => a - b);
    if (seen.length >= 3 && seen[1] === seen[0] + 1 && seen[2] === seen[1] + 1) {
      _fibCluster.length = 0;
      // W4 ZERO PICKUPS (Task E): the cluster award is a powerup drop — the
      // theorem suppresses it like every other drop source. The award turn is
      // NOT advanced (the skipped award is never granted).
      if (!state.theorems.includes('zeroPickups')) {
        state.powerups.push(new Powerup(
          clamp(enemy.x, 30, W - 30),
          clamp(enemy.y, 30, H - 30),
          FIB_POWERUP_TYPES[_fibAwardTurn++ % FIB_POWERUP_TYPES.length]
        ));
      }
    }
  }
});

export function checkAchievements() {
  if (!state.unlockedAchievements) {
    try {
      const stored = JSON.parse(localStorage.getItem('nz_achievements') || '[]');
      state.unlockedAchievements = Array.isArray(stored) ? stored : [];
    } catch (e) {
      state.unlockedAchievements = [];
    }
  }
  for (const a of ACHIEVEMENTS) {
    if (!state.unlockedAchievements.includes(a.id) && a.check()) {
      state.unlockedAchievements.push(a.id);
      try { localStorage.setItem('nz_achievements', JSON.stringify(state.unlockedAchievements)); } catch (e) { /* privacy mode */ }
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 30, `🏆 ${a.name}`, '#b8953a', 3.0, null, 28));
    }
  }
}

// ── W4 mode derivations + epilogue grants (Task E) ──────────────────────────
// Daily/weekly derivations are PURE string hashes — zero rng() calls at
// setup, so a given date/week always yields the same theorems/seed and the
// seeded stream is byte-identical to an unseeded build.

function strHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

// Deterministic pick of n distinct theorem ids from a hash (the same string
// always yields the same set, in the same order). No rng involved.
function pickTheorems(hash, n) {
  const ids = [];
  let h = hash;
  while (ids.length < n && ids.length < THEOREMS.length) {
    const idx = h % THEOREMS.length;
    const id = THEOREMS[idx].id;
    if (!ids.includes(id)) ids.push(id);
    h = (h * 1103515245 + 12345) >>> 0;
  }
  return ids;
}

// yyyy-mm-dd in the PLAYER'S LOCAL calendar (QA audit 2026-08-11): the old
// UTC slice flipped the DAILY challenge at UTC midnight — 4-7pm local for
// US players — so "today's" theorems/seed changed mid-afternoon. The daily
// seed, the displayed seed, and the theorem derivation all route through
// this one function, so they can never disagree.
function dailyDateString(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
export function deriveDailyTheorems(dateStr) {
  return pickTheorems(strHash(dateStr), 2);
}

// ISO-8601 week key "yyyy-Www" (the weekly stamp + seed + derivation source).
// Local calendar (QA audit 2026-08-11): sourced from the player's local
// y/m/d like the daily date — the UTC week rolled mid-afternoon in the
// Americas. The date math runs on UTC-normalized midnight so DST shifts
// can't skew the day deltas used in the week-number ceil().
export function weeklyKey(now = new Date()) {
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}
export function deriveWeeklyTheorems(weekKeyStr) {
  return pickTheorems(strHash(weekKeyStr), 2);
}
function weeklySeed(weekKeyStr) {
  return strHash(weekKeyStr);
}

function hasPocketTheorem() {
  try {
    const flag = localStorage.getItem('nz_pocketTheorem');
    return flag === '1' || flag === 'true';
  } catch (e) { return false; }
}

// The active theorem ids for this run: daily/weekly derive from their hashes
// (overriding the persisted selection); every other mode re-reads nz_theorems
// (guarded), capped at 3 slots — 4 with the Pocket Theorem upgrade.
export function resolveTheorems() {
  const mode = state.gameMode || 'normal';
  if (mode === 'daily') return deriveDailyTheorems(dailyDateString());
  if (mode === 'weekly') return deriveWeeklyTheorems(weeklyKey());
  let stored = [];
  try {
    const parsed = JSON.parse(localStorage.getItem('nz_theorems') || '[]');
    if (Array.isArray(parsed)) stored = parsed;
  } catch (e) { stored = []; }
  const cap = hasPocketTheorem() ? 4 : 3;
  return stored.filter(id => THEOREMS.some(t => t.id === id)).slice(0, cap);
}

// The weekly score table resets each week: on the first weekly-mode initGame
// of a new ISO week, drop last week's board and re-stamp.
function enforceWeeklyStamp() {
  const week = weeklyKey();
  try {
    if (localStorage.getItem('nz_weeklyStamp') !== week) {
      localStorage.removeItem('nz_board_weekly');
      localStorage.setItem('nz_weeklyStamp', week);
    }
  } catch (e) { /* privacy mode */ }
}

let _runSeed = null; // leaderboard seed label for the current run

// Epilogue grants (death AND win): theorem score multiplier → digits → board.
// Runs BEFORE showEpilogue so the high-score write, final-score display, and
// leaderboard all snapshot the multiplied score. Pure math + guarded writes.
function grantEpilogueRewards() {  // Theorem score multiplier: ∏(1 + scoreMult) per active theorem (identity 1
  // with none active — byte-identical to a theorem-free run).
  // W5 (Task E): ENDLESS REWARD CURVE — every wave past 25 adds 2% to the
  // epilogue score, stacked MULTIPLICATIVELY with the theorem mult (identity
  // at wave ≤ 25, so normal/daily/weekly/gauntlet runs are byte-identical to
  // the pre-W5 build). Waves 26+ only exist in endless mode.
  state.score = Math.floor(state.score * theoremMult(state.theorems) * (1 + Math.max(0, state.wave - 25) * 0.02));

  // DIGITS (data/shop.js computeDigits — Task B): floor(sqrt(value)) +
  // wave*2 + bosses*5 (+25 on a wave-25+ win). Persisted guarded; the run
  // balance also accumulates on state.digits (spent in THE EXCHANGE).
  const earned = computeDigits(state, state.wave >= 25);
  state.digits = (state.digits || 0) + earned;
  state.digitsEarned = earned; // display contract for Task C's epilogue line
  try { localStorage.setItem('nz_digits', String(state.digits)); } catch (e) { /* privacy mode */ }

  // LOCAL LEADERBOARD (Filing Cabinet): nz_board_{mode} — top-10 by score,
  // newest equal-scores appended after older ones (stable sort).
  const mode = state.gameMode || 'normal';
  const key = 'nz_board_' + mode;
  let board = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(parsed)) board = parsed;
  } catch (e) { board = []; }
  board.push({
    score: state.score,
    wave: state.wave,
    kills: state.kills,
    char: state.selectedChar,
    date: new Date().toISOString().slice(0, 10),
    theorems: [...(state.theorems || [])],
    seed: _runSeed,
  });
  board.sort((a, b) => b.score - a.score);
  if (board.length > 10) board.length = 10;
  try { localStorage.setItem(key, JSON.stringify(board)); } catch (e) { /* privacy mode */ }

  // W5 (Task E): BEST ENDLESS WAVE — at the ENDLESS epilogue only (a run that
  // continued past 25 dies with gameMode 'endless'), persist when this run's
  // wave beats the stored record. Guarded: normal/daily/weekly/gauntlet runs
  // (gameMode ≠ 'endless') never touch the key; ui.js (Task D) renders it on
  // the character-select screen.
  if (state.gameMode === 'endless') {
    let bestEndless = 0;
    try {
      bestEndless = parseInt(localStorage.getItem('nzBestWaveEndless') || '0');
      if (!Number.isFinite(bestEndless)) bestEndless = 0;
    } catch (e) { bestEndless = 0; }
    if (state.wave > bestEndless) {
      try { localStorage.setItem('nzBestWaveEndless', String(state.wave)); } catch (e) { /* privacy mode */ }
    }
  }
}

// BOSS GAUNTLET win (6th boss defeated — bossDefeat hook): replace the run
// score with boss value absorbed + the time bonus, then run the win epilogue.
function triggerGauntletWin() {
  if (_winDone || state.epilogueShown || _ended) return;
  state.score = Math.floor(_gauntletBossValue + Math.max(0, 3000 - state.gameTime * 10));
  _winDone = true;
  state.epilogueShown = true;
  _ended = true;
  state.gameOver = true;
  state.flashAlpha = 0.6;
  grantEpilogueRewards();
  showEpilogue(true);
}

// W4 (Task E): test-hygiene reset for the run-flow module flags. Tests that
// drive the win/death epilogue directly (without initGame) leave the
// module-local _ended/_winDone/_deathSeqStarted set, and the next test's
// update() would early-return behind the frozen epilogue. setup.js's global
// afterEach calls this so the shared flags always start clean.
export function resetEpilogueFlow() {
  _ended = false;
  _deathSeqStarted = false;
  _winDone = false;
  _deathSeqTimer = 0;
  state.epilogueShown = false;
  state.gameOver = false;
  state.endless = false;
}

export function initGame() {
  const modeKey = 'nzHighScore_' + (state.gameMode || 'normal');
  try {
    const raw = parseInt(localStorage.getItem(modeKey) || '0');
    state.highScore = Number.isFinite(raw) ? raw : 0;
  } catch (e) {
    state.highScore = 0;
  }
  // Re-read the persisted best-wave record per run (mirrors the highScore
  // re-read above). state.bestWave otherwise holds the import-time value,
  // which makes initGame order-dependent in tests (a previous run's module
  // state leaks into a fresh run). Production behavior is unchanged: the
  // persisted record is stable within a page session.
  try {
    const rawBw = parseInt(localStorage.getItem('nzBestWave') || '0');
    state.bestWave = Number.isFinite(rawBw) ? rawBw : 0;
  } catch (e) {
    state.bestWave = 0;
  }
  state.player = new KatanaPlayer(state.selectedChar || '0');
  // Borrowed Zero (The Exchange, data/shop.js): the one-time +10 start-value
  // grant for character '0'. The ui.js purchase handler only SETS the
  // nz_borrowedZero flag — the actual grant is consumed here, on the fresh
  // KatanaPlayer each run, so the purchase stops being a no-op (QA audit
  // 2026-08-11: flag was written but never read).
  if ((state.selectedChar || '0') === '0') {
    try {
      if (localStorage.getItem('nz_borrowedZero') === '1') {
        state.player.value += 10;
      }
    } catch (e) { /* privacy mode: no purchase flag to honor */ }
  }
  state.clone = null;
  if (state.player.charCfg && state.player.charCfg.clone) {
    state.clone = new Clone(state.player);
  }
  // Per-run presentation reset (critic QACritic 2026-08-11): the wave-banner
  // gate in ui.js compares against the last displayed wave; without this, a
  // run that dies on wave N suppresses the banner for wave N on the next run.
  resetWaveBanner();
  // W4 theorems (Task B declares the keys; data/theorems.js Task A): re-read
  // the persisted selection every run (capped at 3 slots, 4 with the Pocket
  // Theorem upgrade). DAILY/WEEKLY modes override it with their deterministic
  // date/week hashes instead — never rng() at setup, so seeded playthroughs
  // are untouched. digits/bestiary are persistent and intentionally NOT reset.
  state.theorems = resolveTheorems();
  state.gauntletIndex = 0;
  // W5 (Task E): UNDEFINED BLEED is a per-run flag — reset every run so no
  // arena-shrink permanence leaks from a previous run (set at wave ≥ 80 in
  // update; consumed by hazards.js Task C + the regen gate Task D).
  state.permanentShrink = false;
  // W5 (Task B): DOUBLE BOSS pending flag — reset every run so a second-boss
  // spawn armed by a previous run's endWave can't leak into a new run.
  state.doubleBossPending = false;
  state.convergenceGauge = 0;
  state.nullsetPermanent = false;
  state.powerMultiplier = 1;
  // W7 Cast & Kit (Task E): the LMB pistol charge and the R2 ROUND UP
  // internal cooldown are per-run state — a stale charge or a spent cd must
  // never carry into a fresh run (state.player is rebuilt below, but these
  // two keys live on state).
  state.pistolCharge = 0;
  state.roundUpCd = 0;
  _bestiaryCelebrated = false;
  _gauntletBossValue = 0;
  _gauntletBosses = 0;
  // valueEqualsHp: damage routes into value instead of HP (katana-player.js
  // reads charCfg.valueHp at damage time). charCfg is the SHARED CHARACTERS
  // entry, so swap in a per-player copy — mutating the shared object would
  // leak the theorem into later runs.
  if (state.theorems.includes('valueEqualsHp') && state.player.charCfg) {
    state.player.charCfg = { ...state.player.charCfg, valueHp: true };
  }
  const mode = state.gameMode || 'normal';
  _runSeed = mode === 'daily' ? dailyDateString() : mode === 'weekly' ? weeklyKey() : null;
  if (mode === 'weekly') enforceWeeklyStamp();
  state.enemies = [];
  state.projectiles = [];
  state.particles = [];
  state.floatingTexts = [];
  state.pickups = [];
  state.powerups = [];
  state.score = 0;
  state.kills = 0;
  state.lastHitSource = null;
  state.gameTime = 0;
  state.spawnTimer = 0;
  state.difficulty = 1;
  state.maxEnemies = 5;
  state.combo = 0;
  state.comboTimer = 0;
  state.comboMilestones = new Set();
  // W5 ≠ Mismatch (Task D): the nextShotUnequal flag is per-run — a counter
  // kill arms it, the next pistol shot consumes it; reset so no armed flag
  // leaks into a fresh run.
  state.nextShotUnequal = false;
  state.wave = 0;
  state.waveTimer = 0;
  state.waveState = 'idle';
  state.bossActive = false;
  state.bossesDefeated = 0;
  state.waveSpawnCount = 0;
  state.hitstop = 0;
  state.flashAlpha = 0;
  state.screenShake = 0;
  state.screenShakeX = 0;
  state.screenShakeY = 0;
  state.cameraZoom = 0;
  state.vignetteAlpha = 0;
  state.perfectDodgeTimeDilation = 0;
  state.paused = false;
  state.restCount = 0;
  // REST duration leak fix (Tech audit 2026-08-11): endWave() sets
  // restDuration to 8 (gauntlet / double boss) or 0 (noRest theorem) but it
  // was never reset for the next run — a noRest run left the rest bar at
  // div-by-zero. Every fresh run starts with the standard 2s rest.
  state.restDuration = 2;
  state.gameOver = false;

  // Run-modifier stack (Task D declares the key in state.js; reset per run so
  // modifiers can never leak between runs or into seeded playthroughs).
  state.modifiers = [];
  // C1 kill-cam micro-zoom hold (Task D declares the key; Task C consumes it
  // in camera.js; reset here so no zoom lingers into a fresh run).
  state.zoomHold = 0;
  // W3 event waves (Task D declares the keys; Task B sets eventType at wave
  // start): reset per run so an event can never leak into the next run.
  state.eventType = null;
  state.eventBanner = { text: '', t: 0 };
  state.primeLockdownKills = 0;
  state.limitKills = 0;
  state.limitDamageTaken = false;
  state.zeroHourTimer = 0;
  state.zeroHourSpawned = false;
  state.zeroHourFailed = false;
  state._ledgerRerollTick = -1;
  state.eventRewarded = false;
  state.eventHistory = [];
  state.scoreMult = 1;
  _fibCluster = [];
  _w8LastEventWave = 0;
  // W3 fibonacci event (Task E): the award-cycle counter is per-run state —
  // a stale turn number from a previous run would shift the powerup cycle of
  // the next fibonacci wave (and with it the kill timing → the seeded stream).
  // Reset here so every run starts the FIB_POWERUP_TYPES cycle at 'dmg'.
  _fibAwardTurn = 0;
  _lastKillsSeen = state.kills;
  _lastBossesSeen = state.bossesDefeated;

  _ended = false;
  _deathSeqStarted = false;
  state.epilogueShown = false;
  state.endless = false;
  _winDone = false;
  _deathSeqTimer = 0;
  // Zero the frame-clock base so the first gameLoop dt after initGame is a
  // fresh, bounded delta instead of a near-zero residue from a previous run
  // (rawDt clamps to 0.05 in gameLoop regardless).
  lastTime = 0;
  _lastHp = state.player.hp;
  _lastValue = state.player.value;
  _lastShieldHp = state.player.shieldHp;

  try {
    const storedFrag = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
    state.fragmentsPickedUp = Array.isArray(storedFrag) ? storedFrag : [];
  } catch (e) {
    state.fragmentsPickedUp = [];
  }

  // W4 bestiary: re-load the persisted Warden's Index every run (guarded).
  // digits/digitsSpent are already live on state and persist without a load.
  try {
    const storedBestiary = JSON.parse(localStorage.getItem('nz_bestiary') || '{}');
    state.bestiary = (storedBestiary && typeof storedBestiary === 'object' && !Array.isArray(storedBestiary))
      ? storedBestiary : {};
  } catch (e) {
    state.bestiary = {};
  }

  // W4 (Task E): sync the live digits balance + lifetime spent from the
  // persisted values every run (THE EXCHANGE purchases deduct state.digits
  // and persist; the epilogue grants add — this read keeps both in sync).
  try {
    const storedDigits = parseInt(localStorage.getItem('nz_digits') || '0');
    state.digits = Number.isFinite(storedDigits) && storedDigits >= 0 ? storedDigits : 0;
  } catch (e) {
    state.digits = 0;
  }
  try {
    const storedSpent = parseInt(localStorage.getItem('nz_digitsSpent') || '0');
    state.digitsSpent = Number.isFinite(storedSpent) && storedSpent >= 0 ? storedSpent : 0;
  } catch (e) {
    state.digitsSpent = 0;
  }

  state.mathSymbols = [];
  for (let i = 0; i < 20; i++) {
    state.mathSymbols.push(new MathSymbol());
  }
  // Guarded for the element missing (headless tests / partial DOM) exactly
  // like the high-contrast read below.
  const accEl = document.getElementById('accessibility-toggle');
  state.accessibilityMode = accEl ? accEl.checked : false;
  // W6 X2 high-contrast (Task D declares the key; Task E wires the toggle):
  // re-read per run exactly like accessibilityMode above. Guarded for the
  // element missing (headless tests run before Task D's index.html lands).
  const hcToggle = document.getElementById('high-contrast-toggle');
  state.highContrast = hcToggle ? !!hcToggle.checked : false;
  // W6 A2: a fresh run starts with an empty absorb window.
  _pendingSum = [];
  _pendingSumT = 0;
  _roundUpHold = null; // R2 ROUND UP (Task E): no hold in progress
  _w6fx.length = 0; // W6 fx queue: nothing queued on a fresh run
  initHazards();
}

export function update(dt, playerDt = dt) {
  if (_ended) return;
  state.gameTime += dt;

  // W6 A2 running-sum idle commit (Task E): ~0.8s with no new absorb closes
  // the window and flushes the pending sum. Ticked with dt (dt*60 frames/s);
  // pure timer, no rng. The pickup filter below re-arms the window on every
  // absorb.
  if (_pendingSumT > 0) {
    _pendingSumT -= dt;
    if (_pendingSumT <= 0) {
      _pendingSumT = 0;
      _commitRunningSum();
    }
  }

  // W6 fx queue aging (Task E): t is a real-seconds age (dt convention — the
  // primitives read t, not dt*60); records are pruned at their lifetime.
  for (let i = _w6fx.length - 1; i >= 0; i--) {
    _w6fx[i].t += dt;
    if (_w6fx[i].t >= W6FX_LIFETIME[_w6fx[i].kind]) _w6fx.splice(i, 1);
  }

  // W5 (Task E): UNDEFINED BLEED setter — at wave ≥ 80 the arena-shrink cycle
  // runs permanently (state.permanentShrink, declared by Task D; consumed by
  // hazards.js Task C + the katana-player regen gate Task D). Idempotent:
  // once set it stays set for the rest of the run (initGame resets it).
  if (state.wave >= 80) state.permanentShrink = true;

  // W3 event banner decay (Task E): the canvas banner fades over its t
  // window; the draw only renders while t > 0.
  if (state.eventBanner && state.eventBanner.t > 0) state.eventBanner.t -= dt;
  if (state.eventType === 'zeroHour') {
    state.zeroHourTimer += dt;
    if (state.zeroHourTimer >= 15 && !state.zeroHourSpawned) {
      const z = new Enemy(1, W / 2, H / 2, 'zero');
      state._spawnQueue.push(z);
      state.zeroHourTimer = 0;
      state.zeroHourSpawned = true;
    }
  }
  if (state.eventType === 'drift') {
    for (const pickup of state.pickups) {
      let nearest = null, best = Infinity;
      for (const enemy of state.enemies) {
        if (enemy.dead) continue;
        const d = Math.hypot(enemy.x - pickup.x, enemy.y - pickup.y);
        if (d < best) { best = d; nearest = enemy; }
      }
      if (nearest && best > 1) {
        const step = Math.min(best, 35 * dt);
        pickup.x += (nearest.x - pickup.x) / best * step;
        pickup.y += (nearest.y - pickup.y) / best * step;
      }
    }
  }

  // W8 LIMIT gate: after five kills, wait for a damage-free convergence frame.
  if (state.eventType === 'limit' && state.limitKills >= 5 && !state.limitDamageTaken && !state.enemies.some(e => !e.dead)) {
    state.waveSpawnCount = state.maxEnemies;
  }

  // ── Death sequence (Task D): slow-mo + flash + sound, then the epilogue.
  // gameLoop keeps drawing while this runs; world updates freeze once the
  // epilogue is shown (see _ended / gameLoop gate).
  if (state.gameOver) {
    if (!_deathSeqStarted) {
      _deathSeqStarted = true;
      _deathSeqTimer = DEATH_SEQ_DURATION;
      state.flashAlpha = 0.7;
      state.hitstop = Math.max(state.hitstop || 0, 0.12);
      playDeath();
    }
    _deathSeqTimer -= dt;
    dt *= 0.3;
    playerDt = dt;
    if (_deathSeqTimer <= 0 && !state.epilogueShown) {
      state.epilogueShown = true;
      grantEpilogueRewards(); // W4: score mult → digits → leaderboard
      showEpilogue(false);
      _ended = true; // freeze the world behind the epilogue (gameLoop keeps drawing)
    }
  }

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
    const p0 = state.player;
    const limitFreeze = p0 && p0.limitBuffTimer > 0;
    if (limitFreeze) {
      // ∞ Limit powerup (Task E): the combo is frozen entirely while the
      // buff is up — no decay, so a streak can never expire mid-buff.
    } else if (p0 && p0.charCfg && p0.charCfg.eternalCombo) {
      // C3 ∞ Infinity (Task E): combo decays 3× slower and never fully
      // expires while a streak is alive (floor 0.6s, mirroring the plan).
      state.comboTimer -= dt / 3;
      if (state.combo >= 1) state.comboTimer = Math.max(state.comboTimer, 0.6);
    } else {
      state.comboTimer -= dt;
    }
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
    // R2 ROUND UP (Task E): the milestone heal is the shared path — the
    // cash-out reuses it (never double-heals: the Set guard fires this once,
    // and _applyRoundUpHeal adds exactly +20 HP when called).
    _applyRoundUpHeal();
  }
  if (state.combo >= 50 && !state.comboMilestones.has(50)) {
    state.comboMilestones.add(50);
    // W5 (Task E): reward curve — past wave 30 the combo-50 payout doubles
    // (waves keep scaling forever in endless; the flat reward would shrink
    // relative to enemy HP). Waves 31+ only exist in endless mode, so normal
    // runs keep the exact baseline reward.
    const reward = (30 + 0.5 * effectiveValue(state.player.value)) * (state.wave > 30 ? 2 : 1);
    for (const e of [...state.enemies]) {
      if (Math.hypot(state.player.x - e.x, state.player.y - e.y) < 200) {
        e.takeDamage(reward, state.player);
      }
    }
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, 'SIGNIFICANT FIGURES', '#111', 2.0, null, 32));
    state.screenShake = 5;
    state.flashAlpha = 0.3;
  }

  if (state.waveState === 'idle') {
    startWave();
  } else if (state.waveState === 'rest') {
    state.waveTimer += dt;
    // W4 (Task E): a normal-mode run ends at wave 25 — the win epilogue owns
    // the transition, so the rest phase never chains into wave 26. The noRest
    // theorem (Task A) pre-arms waveTimer past the threshold; without this
    // gate it would start wave 26 behind the win path. Endless and gauntlet
    // modes keep chaining (endless continues past 25; the gauntlet keeps its
    // fixed-wave-5 boss rotation).
    const mayChain = state.gameMode === 'endless' || state.gameMode === 'gauntlet' || state.wave < 25;
    // W5 (Task B): the DOUBLE BOSS rest is a real 8s cooldown — the standard
    // chain fires at 2s regardless of restDuration (which is otherwise just
    // the bar), so honor it only while a second boss is pending. GAUNTLET is
    // the same deal: endWave sets an 8s rest after every boss and the bar
    // draws it, but the chain fired at 2s — the advertised breather never
    // happened (SystemsAudit 2026-08-11). noRest pre-arms waveTimer past any
    // threshold, so it chains instantly here.
    const restNeeded = (state.doubleBossPending || state.gameMode === 'gauntlet')
      ? Math.max(2, state.restDuration) : 2;
    if (state.waveTimer > restNeeded && mayChain) {
      startWave();
    }
  } else if (state.waveState === 'active') {
    // W4 fibonacciHorde (Task E): wave enemy counts follow the Fibonacci
    // sequence (1,1,2,3,5,8…) instead of 4+2×wave — wave n carries the n-th
    // Fibonacci number (wave 1 → 1, wave 2 → 1, wave 3 → 2, wave 4 → 3…),
    // i.e. FIB_SEQ[n-1], clamped at the 17th entry (987) for later waves.
    const fibHorde = state.theorems.includes('fibonacciHorde');
    const fibCount = FIB_SEQ[Math.max(0, Math.min(state.wave - 1, FIB_SEQ.length - 1))];
    const enemiesPerWave = fibHorde ? fibCount : 4 + state.wave * 2;
    // Endless spawner cap (Tech audit 2026-08-11): the raw 4+2×wave count
    // grew past MAX_ENEMIES_HARD_CAP (80) around wave 38 and kept climbing
    // to ~204 at wave 100, letting on-screen enemies exceed the cap every
    // other spawn path (splits, summons, amicable partners) respects. The
    // WAVE QUOTA (waveSpawnCount → wave-clear condition) is untouched, but
    // the on-screen gate below never lets more than the hard cap live at
    // once — pacing (spawn rate, clear time) is preserved either way.
    state.difficulty = 1 + state.wave * 1.5;
    state.maxEnemies = enemiesPerWave;

    const onScreenCap = Math.min(state.maxEnemies, MAX_ENEMIES_HARD_CAP);
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0 && state.enemies.length < onScreenCap && state.waveSpawnCount < state.maxEnemies) {
      const spawnCount = Math.min(1 + Math.floor(state.wave / 3), 3);
      for (let i = 0; i < spawnCount; i++) {
        if (state.enemies.length < onScreenCap && state.waveSpawnCount < state.maxEnemies) {
          spawnEnemy();
          state.waveSpawnCount++;
        }
      }
      state.spawnTimer = Math.max(1.2 - state.wave * 0.03, 0.3);
    }
  }

  state.player.update(playerDt);

  // ── W4 SQUARE charge (Task E): the LMB charge accumulates in real time
  // while mouse1 is held (window.keys — the mousedown/mouseup pair owns the
  // lifecycle). Caps at 1.0s = full charge. If the button is somehow not
  // held (release outside the canvas, blur cleared window.keys), the charge
  // CANCELS — no shot, the mouseup path simply never fires. Dash does NOT
  // cancel the charge (conflict #1 resolution: dashing away is allowed; the
  // release still fires). Pure timer, no rng.
  if (state.player.pistolCharging) {
    if (window.keys && window.keys['mouse1']) {
      state.pistolCharge = Math.min(state.pistolCharge + dt, 1.0);
    } else {
      state.player.pistolCharging = false;
      state.pistolCharge = 0;
    }
  }

  // ── W6 X3 AUTO-FIRE / hold-sword (Task E): while any sword binding is HELD
  // (window.keys — keyboard keydown/keyup track keys, mousedown/mouseup track
  // mouse buttons, blur clears all), keep swinging at the player's natural
  // cadence. The swing itself gates the rate: swingSword sets a 0.5s
  // STEP_LOCK/SWORD_CD (katana-player.js:445), so a held key can NEVER fire
  // faster than tap-tap — auto-fire only adds the swings a real player would
  // have tapped. Guards mirror handleAction (gameRunning/gameOver/paused):
  //   - swordCooldown > 0 → skip (calling swingSword on cooldown would spam-
  //     reset the bufferedSword {angle, at} — auto-fire must not buffer).
  //   - perfectDodgeWindow > 0 → skip: swingSword's special path
  //     (katana-player.js:424-426) executes a COUNTER on ANY sword input
  //     during the window, not just q/f — an unguarded auto-fire would
  //     teleport-slash automatically after every perfect dodge. Manual taps
  //     still counter (keydown/mousedown paths are untouched).
  if (state.gameRunning && !state.gameOver && !state.paused) {
    // R2 ROUND UP (Task E): an in-progress sword-key cashout hold resolves
    // here. Release before 0.5s → the deferred tap fires (the swing behaves
    // exactly like a quick tap); 0.5s reached with the key still held → cash
    // the streak: shared 25-milestone heal + 200px burst + 8s internal cd.
    // Auto-fire is suppressed while the hold is pending (gate below).
    if (_roundUpHold) {
      _roundUpHold.t += dt;
      const stillHeld = (keyBindings.sword || []).some(k => window.keys && window.keys[k] && !k.startsWith('mouse'));
      if (!stillHeld) {
        _commitRunningSum(); // a sword swing commits the pending absorb window
        state.player.swingSword(_roundUpHold.angle);
        _roundUpHold = null;
      } else if (_roundUpHold.t >= ROUND_UP_HOLD) {
        _applyRoundUpHeal(); // same path as the combo-25 milestone — never double-heals
        state.player.roundUpCashout(); // 200px burst 40+0.3eff at the player
        state.roundUpCd = ROUND_UP_CD;
        _roundUpHold = null;
      }
    }
    // R2 (Task E): the internal cooldown decays in real time (dt), so a
    // fresh cashout window opens exactly 8s after the last one.
    if (state.roundUpCd > 0) state.roundUpCd -= dt;
    const heldSword = (keyBindings.sword || []).some(k => window.keys && window.keys[k]);
    if (heldSword && !state.player.pistolCharging && !_roundUpHold
        && state.player.swordCooldown <= 0 && state.player.perfectDodgeWindow <= 0) {
      _commitRunningSum(); // a sword swing commits the pending absorb window
      state.player.swingSword(state.aimAngle);
    }
  }

  state.enemies = state.enemies.filter(e => {
    // W5 boss SFX wiring (Task A is audio-neutral; delegated the call sites to
    // Task E): ∫ ACCUMULATOR's INTEGRATE detonation and n! GRANDFACTORIAL's
    // factorialize tick are boss-internal transitions — observe them here,
    // pure and RNG-free (read-only state comparisons, deterministic).
    const integTelegraphBefore = e.integrateTelegraph;
    const factCountBefore = e.factCount;
    const alive = e.update(dt);
    if (e.type === 'boss' && integTelegraphBefore > 0 && e.integrateTelegraph <= 0) playZoneDetonate();
    if (e.type === 'boss' && e.factCount > factCountBefore) playBossTick();
    return alive && (!e.dead || e.dissolveTimer > 0);
  });
  if (state._spawnQueue.length > 0) {
    state.enemies.push(...state._spawnQueue);
    state._spawnQueue.length = 0;
  }

  // ── Wave-clear check (Task D): runs AFTER the spawn-queue drain so split /
  // minion children spawned by the last kill are counted before the wave
  // ends (previously they straggled into the next wave).
  if (state.waveState === 'active' && state.waveSpawnCount >= state.maxEnemies
      && !state.enemies.some(e => !e.dead && !(state.eventType === 'zeroHour' && e.type === 'zero'))
      && !state.bossActive) {
    const clearedWave = state.wave;
    // W3/W8 event-wave teardown: resolve rewards before clearing the event
    // state. ZERO HOUR pays only when its restraint condition was respected.
    if (state.eventType === 'zeroHour' && state.zeroHourSpawned && !state.zeroHourFailed && !state.eventRewarded) {
      state.eventRewarded = true;
      for (let i = 0; i < 3; i++) {
        state.pickups.push(new Pickup(360 + i * 140, 350, i === 0 ? 'value' : 'hp'));
      }
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 70, 'ZERO HOUR CLEARED · RESTRAINT REWARDED', '#555', 1.8, null, 18));
    }
    if (state.eventType === 'zeroHour') {
      state.enemies = state.enemies.filter(e => e.type !== 'zero');
    }
    // Close the stinger and clear every event key the moment the wave clears.
    if (state.eventType) playEventEnd();
    state.eventType = null;
    state.eventBanner = { text: '', t: 0 };
    state.scoreMult = 1;
    state.primeLockdownKills = 0;
    state.limitKills = 0;
    state.limitDamageTaken = false;
    state.zeroHourTimer = 0;
    state.zeroHourSpawned = false;
    state.zeroHourFailed = false;
    state._ledgerRerollTick = -1;
    state.eventRewarded = false;
    _fibCluster = [];
    endWave();
    // Wave-25 win: normal flow ends with the epilogue; endless flow (gameMode
    // === 'endless', set by the mode selector or Continue Endless) keeps going
    // so the run can reach 26+ unbroken, and the BOSS GAUNTLET has its own
    // win (6th boss defeated — triggerGauntletWin), so its wave-25 clear
    // (boss #5) must not end the run here. state.epilogueShown guards against
    // a death epilogue and a win epilogue colliding in the same frame.
    if (clearedWave === 25 && !_winDone && !state.epilogueShown && state.gameMode !== 'endless' && state.gameMode !== 'gauntlet') {
      _winDone = true;
      state.epilogueShown = true;
      _ended = true;
      state.gameOver = true;
      state.flashAlpha = 0.6;
      grantEpilogueRewards(); // W4: score mult → digits → leaderboard
      showEpilogue(true);
    }
  }

  state.particles = state.particles.filter(p => { p.update(dt); return p.alive; });
  if (state.particles.length > PARTICLE_CAP) {
    // Hard cap: cull ambient dust first, then the oldest particles.
    state.particles = state.particles.filter(p => !p.ambient);
    if (state.particles.length > PARTICLE_CAP) {
      state.particles = state.particles.slice(-PARTICLE_CAP);
    }
  }
  state.floatingTexts = state.floatingTexts.filter(f => { f.update(dt); return f.alive; });
  if (state.floatingTexts.length > PARTICLE_CAP) {
    // 2026-08-07 (game-improvement): hard cap mirroring PARTICLE_CAP — the
    // root black-hole stance can push dozens of floating texts per frame.
    state.floatingTexts = state.floatingTexts.slice(-PARTICLE_CAP);
  }

  state.pickups = state.pickups.filter(p => {
    p.update(dt);
    if (p.alive && state.player && Math.hypot(p.x - state.player.x, p.y - state.player.y) < p.size + state.player.size * 0.3) {
      if (p instanceof LedgerFragmentPickup) {
        const frag = p.getFragment();
        if (frag) {
          if (!state.fragmentsPickedUp) state.fragmentsPickedUp = [];
          if (!state.fragmentsPickedUp.includes(frag.id)) {
            state.fragmentsPickedUp.push(frag.id);
            try { localStorage.setItem('nz_fragments', JSON.stringify(state.fragmentsPickedUp)); } catch (e) { /* privacy mode */ }
          }
          state.floatingTexts.push(new FloatingText(p.x, p.y - 20, `📖 ${frag.text}`, '#887755', 3.5, null, 12));
          state.score += 100;
        }
        playPickup();
        for (let i = 0; i < 6; i++) {
          state.particles.push(new Particle(p.x, p.y, rand(-2, 2), rand(-2, 2), rand(2, 4), '#c8b88a', rand(0.4, 0.7)));
        }
        hooks.emit('pickup', p);
        return false;
      }
      if (p.type === 'medkit') {
        if (state.player.hp >= state.player.maxHp) return true;
        const heal = state.player.maxHp * 0.3;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, `+${Math.floor(heal)} HP`, '#00ff66', 1.0, null, 18));
        playPickup();
        for (let i = 0; i < 10; i++) {
          state.particles.push(new Particle(p.x, p.y, rand(-3, 3), rand(-3, 3), rand(2, 5), '#00ff66', rand(0.3, 0.6)));
        }
        hooks.emit('pickup', p);
        return false;
      }
      if (p.type === 'hp') {
        const heal = Math.max(30, state.player.maxHp * 0.15);
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, `+${Math.floor(heal)} HP`, '#00cc88', 1.0, null, 18));
      } else if (p.type === 'sum') {
        // W2 ∑ Summation (Task E): +10 value up front, then vacuum every
        // loose 'value' pickup on the field (add its value, mark it dead).
        // W7 NaN absorb chaos (Task C hook, integration by Task E): every
        // absorb scales through charAbsorbMult — identity for non-NaN chars,
        // a seeded rng() chaos roll for 0̸. The RunningSum segments scale the
        // same way so the committed total always equals the absorbed total.
        state.player.value += charAbsorbMult(10);
        _addRunningSumSegment(charAbsorbMult(10)); // W6 A2: +10 segment
        for (const other of [...state.pickups]) {
          if (other === p || other.type !== 'value') continue;
          state.player.value += charAbsorbMult(5);
          _addRunningSumSegment(charAbsorbMult(5)); // W6 A2: +5 per vacuumed pickup
          other.alive = false;
        }
        state.score += 50;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, '∑ SUMMATION +10', '#b8953a', 1.0, null, 18));
      } else if (p.type === 'cplus') {
        // W2 +C Constant of Integration (Task E): +20 max HP and a heal.
        state.player.maxHp += 20;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + 20);
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, '+C +20 MAX HP', '#00cc88', 1.0, null, 18));
      } else if (p.type === 'pic') {
        // W2 π Circumference (Task E): 8s of 360° combo steps.
        state.player.piBuffTimer = 8;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'π CIRCUMFERENCE!', '#333', 1.0, null, 18));
      } else {
        // W3 PRIME LOCKDOWN bonus pickups carry their worth on pk.value
        // (spawned in the kill hook); plain drops fall back to +5. Scaled by
        // charAbsorbMult (W7 NaN chaos, Task C hook / Task E integration).
        const absorbed = charAbsorbMult(p.value || 5);
        state.player.value += absorbed;
        _addRunningSumSegment(absorbed); // W6 A2: absorb segment
        state.score += 50;
      }
      playPickup();
      if (p.type === 'sum' || p.type === 'cplus' || p.type === 'pic') playPowerupPickup();
      for (let i = 0; i < 10; i++) {
        state.particles.push(new Particle(p.x, p.y, rand(-3, 3), rand(-3, 3), rand(2, 5), '#888', rand(0.3, 0.6)));
      }
      hooks.emit('pickup', p);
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
        state.player.dmgBuffTimer = p.duration || 5;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'DAMAGE UP!', '#333', 1.0, null, 18));
      } else if (p.type === 'speed') {
        state.player.speedBuff = 2.0;
        state.player.speedBuffTimer = p.duration || 5;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'SPEED UP!', '#333', 1.0, null, 18));
      } else if (p.type === 'shield') {
        state.player.shieldHp = 50;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'SHIELD!', '#333', 1.0, null, 18));
      } else if (p.type === 'int') {
        state.player.integralBuffTimer = 8;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, '∫ INTEGRAL!', '#333', 1.0, null, 18));
      } else if (p.type === 'x10') {
        state.player.x10BuffTimer = 8;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, '×10 MULTIPLY!', '#333', 1.0, null, 18));
      } else if (p.type === 'root') {
        state.player.rootBuffTimer = 8;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, '√ ROOT!', '#333', 1.0, null, 18));
      } else if (p.type === 'divField') {
        state.player.divFieldTimer = 8;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, '÷ DIVIDE FIELD!', '#333', 1.0, null, 18));
      } else if (p.type === 'limit') {
        state.player.limitBuffTimer = 8;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, '∞ LIMIT!', '#333', 1.0, null, 18));
      } else if (p.type === 'partial') {
        state.player.partialHits = 3;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, '∂ PARTIAL!', '#333', 1.0, null, 18));
      }
      playPowerup();
      if (['int', 'x10', 'root', 'divField', 'limit', 'partial'].includes(p.type)) playPowerupPickup();
      for (let i = 0; i < 12; i++) {
        state.particles.push(new Particle(p.x, p.y, rand(-4, 4), rand(-4, 4), rand(3, 7), '#888', rand(0.3, 0.7)));
      }
      return false;
    }
    return p.alive;
  });

  for (const s of state.mathSymbols) s.update(dt);
  updateHazards(dt);

  // Ambient dust (2026-08-07): was rng()<0.3 + 6 rand() draws per frame —
  // a continuous drain on the SEEDED sim stream that also made a run's
  // outcome depend on how many frames it rendered (60 vs 120 Hz). Now a
  // deterministic hash of (gameTime, index) picks the ~30% of frames that
  // spawn dust and the dust's parameters — visual-only, zero rng consumed.
  {
    const dustFrame = Math.floor(state.gameTime * 60);
    if (((dustFrame * 2654435761) >>> 0) % 100 < 30) {
      const k = (dustFrame * 40503) >>> 0;
      const dust = new Particle(
        (k % 1000) / 1000 * W, H + 5,
        (((k >>> 7) % 41) / 100) - 0.2, -0.3 - (((k >>> 13) % 70) / 100),
        1 + ((k >>> 3) % 3), 'rgba(0,0,0,0.04)', 3 + ((k >>> 11) % 6)
      );
      dust.ambient = true; // lowest culling priority (see PARTICLE_CAP)
      state.particles.push(dust);
    }
  }

  if (state.player.dashTimer > 0) {
    const player = state.player;
    if (!player.dashHitSet) player.dashHitSet = new Set();
    for (const enemy of [...state.enemies]) {
      if (enemy.dead || player.dashHitSet.has(enemy)) continue;
      if (Math.hypot(player.x - enemy.x, player.y - enemy.y) < player.size * 0.5 + enemy.size * 0.5) {
        player.dashHitSet.add(enemy);
        // Task E: mirror Task A's shared _damageMult() (∞/F!/×10/√/÷-field/∂)
        // at the dash-contact site — the 4th damage site alongside pistol,
        // sword, and counter. The per-enemy buffs (√ root counter, ÷ field
        // distance) need the concrete enemy.
        const dmg = (5 + effectiveValue(player.value) * 0.3) * player._damageMult(enemy);
        enemy.takeDamage(dmg, player);
        playHitConfirm(Math.min(dmg / 60, 1));
        if (player.dashHitSet.size === 1) state.hitstop = 0.03;
      }
    }
  }

  // ── C1 kill-cam (Task E): 3+ kills in the same frame — or any boss defeat —
  // pops the micro-zoom hold. Tracked via kills/bossesDefeated deltas so the
  // count is exact no matter which system landed the kills this frame (Task C
  // consumes state.zoomHold in camera.js).
  const killsThisFrame = state.kills - _lastKillsSeen;
  const bossesThisFrame = state.bossesDefeated - _lastBossesSeen;
  _lastKillsSeen = state.kills;
  _lastBossesSeen = state.bossesDefeated;
  if (killsThisFrame >= 3 || bossesThisFrame > 0) state.zoomHold = 0.12;

  // ── Hurt feedback (Task D): player damage is applied inside other modules,
  // so detect HP/value/shield loss here and play the matching SFX.
  if (state.player && !state.gameOver) {
    const hp = state.player;
    if (hp.hp > 0 && hp.hp < _lastHp) {
      playHurt();
      if (state.eventType === 'limit') state.limitDamageTaken = true;
    }
    if (hp.value < _lastValue) playHurt();
    if (hp.shieldHp < _lastShieldHp) playBlock();
    _lastHp = hp.hp;
    _lastValue = hp.value;
    _lastShieldHp = hp.shieldHp;
  }

  checkAchievements();

  updateHUD();
}

export function draw() {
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

  // W6 fx queue (Task E): running-sum line, commit flash, finisher wipe +
  // prime burst — draw-time primitives aged in update(). Render above the
  // world but below the HUD grid.
  for (const f of _w6fx) {
    if (f.kind === 'commit' && typeof W6FX.CommitFlash === 'function') {
      W6FX.CommitFlash(f.x, f.y, f.t);
    } else if (f.kind === 'sum' && typeof W6FX.RunningSum === 'function') {
      W6FX.RunningSum(f.x, f.y, f.segments, f.t);
    } else if (f.kind === 'wipe' && typeof W6FX.WhiteoutWipe === 'function') {
      W6FX.WhiteoutWipe(f.x, f.y, f.t, f.maxT);
    } else if (f.kind === 'burst' && typeof W6FX.PrimeFactorBurst === 'function') {
      W6FX.PrimeFactorBurst(f.x, f.y, f.factors, f.color, f.t);
    }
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

function drawScreenUI() {
  if (state.gameRunning && state.combo > 1 && state.comboTimer > 0) {
    const comboAlpha = clamp(state.comboTimer / 2, 0, 0.6);
    const comboPulse = Math.sin(Date.now() * 0.01) * 0.5;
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

    // Task D (E4): combo-scaled perfect-dodge window — thin progress bar
    // under the counter showing remaining perfectDodgeWindow / 2.2s cap.
    if (state.player && state.player.perfectDodgeWindow > 0) {
      const windowFrac = clamp(state.player.perfectDodgeWindow / 2.2, 0, 1);
      const barW = comboSize * 2;
      const barY = comboSize + 14; // clears text + milestone labels at every combo
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(-barW / 2, barY, barW, 3);
      ctx.fillStyle = `rgba(0,0,0,${0.45 + comboAlpha * 0.3})`;
      ctx.fillRect(-barW / 2, barY, barW * windowFrac, 3);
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

    const restDuration = state.restDuration;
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
}

let lastTime = 0;
// Cached gradient objects (Task D): created once per ctx, reused every frame.
// The parchment base gradient moved into js/ledger.js (drawLedgerBackground
// owns its own module-level cache); only the vignette and low-HP gradients
// remain here.
let _vigGrad = null;
const _lowHpGrads = new Map();

// Last frame-crash diagnostic (2026-08-06): { msg, st, t } — shown on
// the canvas for `t` seconds after the most recent caught frame error.
let _frameError = null;
// ?debug=1 (2026-08-11): the FRAME ERROR overlay only renders with the
// debug query param, so crash telemetry stays available to developers
// without leaking raw diagnostics into the shipped game (art audit).
const _debugOverlay = typeof location !== 'undefined'
  ? /[?&]debug=1/.test(location.search || '')
  : false;

function gameLoop(time) {
  try {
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

    // Perfect-dodge slow-mo is motion effects — skipped under reduce-motion
    // (W6 juice audit, Task D): world runs at full speed when accessibilityMode.
    const worldDt = (!state.accessibilityMode && state.perfectDodgeTimeDilation > 0) ? dt * 0.2 : dt;

    Camera.update(dt);

    const biome = getBiome();
    if (ctx) {
      // Stark Ledger paper layer (js/ledger.js): parchment gradient, ruled
      // lines, column margin, binding line, and watermark stamp. Drawn after
      // Camera.apply so the paper moves with the shake, then the vignette
      // and low-HP gradients below.
      // HiDPI (2026-08-11): anchor every draw this frame to the DPR-scaled
      // base transform (the backing store is W·DPR × H·DPR). Camera.save/
      // restore and the screen-space passes (flash, screen UI, frame error)
      // all inherit it, so logical W×H coordinates still land on physical
      // pixels with no other code changes.
      if (DPR && DPR !== 1) ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      Camera.apply(ctx);
      drawLedgerBackground(ctx, biome, state.wave);

      if (!_vigGrad && ctx.createRadialGradient) {
        _vigGrad = ctx.createRadialGradient(W/2, H/2, W * 0.3, W/2, H/2, W * 0.7);
        _vigGrad.addColorStop(0, 'rgba(0,0,0,0)');
        _vigGrad.addColorStop(1, 'rgba(0,0,0,0.06)');
      }
      ctx.fillStyle = _vigGrad || 'rgba(0,0,0,0)';
      ctx.fillRect(0, 0, W, H);
    }

    if (state.gameRunning && !state.paused && !_ended) {
      update(worldDt, dt);
    }

    if (ctx) {
      draw();
      Camera.reset(ctx);

      if (state.flashAlpha > 0) {
        ctx.fillStyle = `rgba(255,255,255,${state.flashAlpha})`;
        ctx.fillRect(0, 0, W, H);
      }

      drawScreenUI();

      // Frame-error diagnostic overlay (2026-08-06): red serif text with the
      // exception message + first stack line, self-clearing after 3s clean.
      // Gated behind ?debug=1 (2026-08-11) — the art audit flagged the raw
      // diagnostic leaking into the shipped first impression.
      if (_debugOverlay && _frameError && _frameError.t > 0 && ctx) {
        _frameError.t -= rawDt;
        ctx.save();
        ctx.fillStyle = 'rgba(120,10,10,0.85)';
        ctx.font = 'bold 13px "Times New Roman", serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('FRAME ERROR: ' + _frameError.msg, 12, 12);
        if (_frameError.st) ctx.fillText(_frameError.st.slice(0, 110), 12, 30);
        ctx.restore();
      }

      if (!state.accessibilityMode && state.perfectDodgeTimeDilation > 0) {
        // Slow-mo overlay (2026-08-11 perf fix): a full-canvas grayscale
        // filter pass measured 18–22× per-frame cost (312ms @DPR1,
        // ~1.4s @DPR2 in software rendering) — the "lag when things slow
        // down" report. The designed CRT tint + scanlines cost ~0.5ms and
        // keep the bullet-time read.
        ctx.fillStyle = 'rgba(80, 140, 255, 0.06)';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
        for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 2);
      }

      if (state.player && state.gameRunning && !state.gameOver) {
        const hpPct = state.player.hp / state.player.maxHp;
        state.vignetteAlpha = hpPct < 0.3 ? (0.3 - hpPct) * 1.5 : 0;
        if (state.vignetteAlpha > 0) {
          let fill = 'rgba(0,0,0,0.1)';
          if (ctx.createRadialGradient) {
            // Bucketed cache keyed on rounded alpha so the gradient object is
            // reused across frames instead of reallocated (Task D).
            const alphaKey = Math.round(state.vignetteAlpha * 50);
            let grad = _lowHpGrads.get(alphaKey);
            if (!grad) {
              grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.7);
              grad.addColorStop(0, 'rgba(0,0,0,0)');
              grad.addColorStop(1, `rgba(0,0,0,${state.vignetteAlpha * 0.5})`);
              _lowHpGrads.set(alphaKey, grad);
            }
            fill = grad;
          }
          ctx.fillStyle = fill;
          ctx.fillRect(0, 0, W, H);
          // Blink is skipped under reduce-motion: the ⚠ text stays steady.
          if (state.accessibilityMode || Math.sin(Date.now() * 0.005) > 0) {
            ctx.fillStyle = `rgba(0,0,0,${state.vignetteAlpha * 0.3})`;
            ctx.font = `${14 * (state.textScale || 1)}px "Times New Roman", serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText('⚠ LOW HP', W / 2, H - 40);
          }
        }
      }
    }
  } catch (e) {
    // 2026-08-06 diagnostic: log the MESSAGE first (it scrolls above the
    // stack in devtools) and surface it on the canvas for 3s after the last
    // error, so a frame crash is visible in-game without opening the console.
    const msg = (e && e.message) ? String(e.message) : String(e);
    console.error('frame error:', msg, e);
    const st = (e && e.stack) ? String(e.stack).split('\n').slice(0, 2).join(' | ') : '';
    _frameError = { msg, st, t: 3 };
    if (ctx) {
      try {
        ctx.globalAlpha = 1;
      } catch (e2) {
        // ignore defensive reset failures
      }
    }
  } finally {
    if (ctx) {
      try {
        flushCtxDepth(ctx);
      } catch (e) {
        // belt-and-braces: never let a depth-flush failure kill the frame loop
      }
    }
    requestAnimationFrame(gameLoop);
  }
}

function findActionForKey(key) {
  // Pass 1: physical-position (e.code) match. CODE_ALIAS maps each binding
  // letter to its physical id ('w' -> 'keyw'), so a layout-independent press
  // (e.g. AZERTY physical W -> e.key 'z', e.code 'KeyW') resolves to the
  // action bound to the key POSITION. Exact-letter collisions (AZERTY
  // physical Q reports the letter 'a', which is bound to moveLeft) are
  // resolved in favor of the physical position.
  for (const [action, keys] of Object.entries(keyBindings)) {
    for (const k of keys) {
      const al = CODE_ALIAS[k];
      const code = window.__lastKeyCode;
      if (al === code || (Array.isArray(al) && al.includes(code))) return action;
    }
  }
  // Pass 2: exact letter id (arrows, mouse buttons, unaliased keys).
  for (const [action, keys] of Object.entries(keyBindings)) {
    if (keys.includes(key)) return action;
  }
  return null;
}

function handleAction(action) {
  if (!state.player || !state.gameRunning || state.gameOver) return;
  switch (action) {
    case 'dash': state.player.dash(); break;
    // SPACE blink teleport (2026-08-06: replaces the removed Z-hop jump).
    // SFX (playBlink) fires inside KatanaPlayer.blink() so the buffered path
    // (update() executes a queued blink at action end) sounds identical to a
    // direct press.
    case 'blink': state.player.blink(state.aimAngle); break;
    case 'sword':
      // R2 ROUND UP (Task E, conflict #2): at combo ≥ 25 with the internal
      // cd ready, a sword-key press-and-hold CHARGES the cashout — no swing
      // fires yet (auto-fire is suppressed while the hold is pending; the
      // keydown repeats can't restart it). Below 25 combo, or on cd, the
      // press behaves exactly as before: an immediate swing.
      if (state.combo >= 25 && state.roundUpCd <= 0 && !_roundUpHold) {
        _roundUpHold = { t: 0, angle: state.aimAngle };
        return;
      }
      _commitRunningSum(); // W6 A2: a sword swing commits the absorb window
      state.player.swingSword(state.aimAngle);
      break;
    case 'gun': state.player.shootPistol(state.aimAngle); break;
    case 'special': state.player.factorialBurst(); break;
    case 'divide': state.player.divideShot(state.aimAngle); break;
    case 'reel': state.player.rootReel(); break;
    case 'swap': state.player.swapOperator(1); break;
    case 'swapBack': state.player.swapOperator(-1); break;
  }
}

// Shared pause control — Escape/P, the pause-screen RESUME button, the
// RESTART/QUIT buttons, window blur, and the visibility handler ALL route
// through here so state.paused, audio suspension, and the pause-screen
// element can never desync (QA audit 2026-08-11: blur only cleared keys, so
// players died while Alt-Tabbed; the visibility handler also pauses now).
function setPaused(paused) {
  if (!state.gameRunning || state.gameOver) {
    state.paused = false;
    return;
  }
  state.paused = !!paused;
  if (state.paused) suspendAudio(); else resumeAudio();
  const ps = document.getElementById('pause-screen');
  if (ps) ps.classList.toggle('hidden', !state.paused);
}

document.addEventListener('keydown', e => {
  const key = e.key ? e.key.toLowerCase() : '';
  window.keys[key] = true;
  // Physical-position id (e.code) too — layout-independent input: on AZERTY
  // the physical W reports e.key 'z' but e.code 'KeyW', so both ids are
  // recorded and keyIsDown()/findActionForKey accept either.
  const code = e.code ? e.code.toLowerCase() : '';
  if (code) window.keys[code] = true;
  
  if (e.key === 'Escape' || key === 'p') {
    if (state.gameRunning && !state.gameOver) {
      setPaused(!state.paused);
      e.preventDefault();
      return;
    }
  }

  if (state.paused) return;

  const p = state.player;
  if (!p || !state.gameRunning || state.gameOver) return;
  window.__lastKeyCode = e.code ? e.code.toLowerCase() : '';
  const action = findActionForKey(key);
  if (action) {
    e.preventDefault();
    handleAction(action);
  }
});

document.addEventListener('keyup', e => {
  window.keys[e.key.toLowerCase()] = false;
  const code = e.code ? e.code.toLowerCase() : '';
  if (code) window.keys[code] = false;
});

// Losing window focus can leave keys stuck down — clear on blur. Auto-pause
// too: without it the player stands still in a live wave while the tab is
// backgrounded and dies silently (QA audit 2026-08-11).
window.addEventListener('blur', () => {
  window.keys = {};
  setPaused(true);
});

function safeAddListener(id, event, cb) {
  const el = document.getElementById(id);
  if (el) el.addEventListener(event, cb);
}

const canvasEl = document.getElementById('gameCanvas');
if (canvasEl) {
  canvasEl.addEventListener('mousemove', e => {
    const rect = e.target.getBoundingClientRect();
    mouseX = (e.clientX - rect.left) * (W / (rect.width || W));
    mouseY = (e.clientY - rect.top) * (H / (rect.height || H));
    window.mouseX = mouseX;
    window.mouseY = mouseY;
    if (state.player) state.aimAngle = Math.atan2(mouseY - state.player.y, mouseX - state.player.x);
  });

  canvasEl.addEventListener('contextmenu', e => {
    e.preventDefault();
  });

  canvasEl.addEventListener('mousedown', e => {
    if (e.button >= 1) e.preventDefault();
    // W6 X3 (Task E): track mouse buttons as held keys in window.keys,
    // mirroring the keyboard keydown tracking — auto-fire reads them, and the
    // button stays "held" until the matching mouseup. Set BEFORE the game
    // gates so an unpause with the button still down resumes auto-fire.
    window.keys['mouse' + (e.button + 1)] = true;
    if (!state.gameRunning || state.gameOver || state.paused || !state.player) return;
    const rect = e.target.getBoundingClientRect();
    const mx = (e.clientX - rect.left) * (W / (rect.width || W));
    const my = (e.clientY - rect.top) * (H / (rect.height || H));
    state.aimAngle = Math.atan2(my - state.player.y, mx - state.player.x);
    const angle = state.aimAngle;
    const btnKey = 'mouse' + (e.button + 1);
    if (btnKey === 'mouse1') {
      // W4 SQUARE (Task E, conflict #1): LMB hold = pistol CHARGE — the
      // auto-fire swing moved to the held SWORD KEY. The charge starts here
      // unconditionally on LMB (the gun's default binding; a quick tap
      // < 0.3s still fires tier-1 on release via the mouseup path). Dash
      // does NOT cancel it (dash-cancel disabled per spec).
      state.player.pistolCharging = true;
      state.pistolCharge = 0;
    } else if (keyBindings.gun && keyBindings.gun.includes(btnKey)) {
      state.player.shootPistol(angle);
    }
    if (keyBindings.sword && keyBindings.sword.includes(btnKey)) {
      _commitRunningSum(); // W6 A2: a sword swing commits the absorb window
      state.player.swingSword(angle);
    }
  });
}

// W6 X3 (Task E): mouse-button release clears the held state (mirror of the
// keyboard keyup handler). Window-level so a release outside the canvas can
// never leave a button stuck held; the existing blur handler clears all.
window.addEventListener('mouseup', e => {
  const btnKey = 'mouse' + (e.button + 1);
  if (btnKey in window.keys) window.keys[btnKey] = false;
  // W4 SQUARE (Task E): releasing a held LMB fires the charged shot — one
  // hitscan at the accumulated tier (katana-player.js fireChargedPistol).
  // Gated like mousedown so a release during pause/game-over never fires;
  // the charge is lost in that case. Pure input path, no rng here.
  if (btnKey === 'mouse1' && state.player && state.player.pistolCharging) {
    state.player.pistolCharging = false;
    const chargeSec = state.pistolCharge;
    state.pistolCharge = 0;
    if (state.gameRunning && !state.gameOver && !state.paused) {
      state.player.fireChargedPistol(state.aimAngle, chargeSec);
    }
  }
});

document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.gameMode = btn.dataset.mode;
    updateSeedDisplays();
    // W4 (Task E): the theorem line/selector must always mirror the mode —
    // daily/weekly derive deterministic theorems, every other mode re-reads
    // the persisted selection. Resolving unconditionally stops phantom
    // daily-derived cards lingering in state.theorems after switching back
    // to normal (MED-3, FlowAudit 2026-08-11).
    state.theorems = resolveTheorems();
    updateDailyLine();
  });
});

// MED-5 (FlowAudit 2026-08-11): the DAILY/WEEKLY seed displays were only
// refreshed in the mode-btn handler, so a run begun after a local-midnight
// rollover (or after QUIT TO MENU) used today's seed while the screen still
// showed yesterday's. Called on mode clicks, run start, and quit.
function updateSeedDisplays() {
  const seedDisplay = document.getElementById('daily-seed-display');
  const weekDisplay = document.getElementById('weekly-seed-display');
  if (seedDisplay) {
    if (state.gameMode === 'daily') {
      seedDisplay.textContent = `Seed: ${dailyDateString()}`;
      seedDisplay.classList.remove('hidden');
    } else {
      seedDisplay.classList.add('hidden');
    }
  }
  if (weekDisplay) {
    if (state.gameMode === 'weekly') {
      // W4 (Task E): the weekly run is seeded by its ISO week — same week,
      // same seed + theorems for every player.
      weekDisplay.textContent = `Week: ${weeklyKey()}`;
      weekDisplay.classList.remove('hidden');
    } else {
      weekDisplay.classList.add('hidden');
    }
  }
}

safeAddListener('start-btn', 'click', () => {
  // A key-capture session left in flight would keep its document listeners
  // and rebind the FIRST keypress of the live run (WireAudit 2026-08-11).
  // Close the panel and drop the capture before the run begins.
  stopKeyCapture();
  const kbp = document.getElementById('key-bindings-panel');
  if (kbp) kbp.style.display = 'none';
  initAudio();
  initMusic();
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  if (state.gameMode === 'daily') {
    // MED-4 (FlowAudit 2026-08-11): deriveDailyTheorems hashes the date
    // string with strHash (per-step |0 truncation); the start-btn loop used
    // an untruncated hash, so the RNG stream and the theorem derivation were
    // two different functions of the same string. strHash() unifies them —
    // the seeded stream and the derived theorems can never disagree.
    srand(strHash(dailyDateString()));
  } else if (state.gameMode === 'weekly') {
    // W4 (Task E): the weekly seed is the pure ISO-week hash — same week,
    // same seed, same theorems (resolveTheorems derives them in initGame).
    srand(weeklySeed(weeklyKey()));
  } else {
    seededRand = null;
  }
  // W4 (Task E): the BOSS GAUNTLET mode-start sting plays once per run start.
  if (state.gameMode === 'gauntlet') playGauntletStart();
  initGame();
  state.gameRunning = true;
  startMusic();
  updateDailyLine(); // start screen line reflects the run's resolved theorems
  updateSeedDisplays(); // MED-5: a midnight rollover must not show yesterday's seed
});

// ── W4: THE EXCHANGE + FILING CABINET viewers (Task E wiring; renderers are
// Task C's) ──
safeAddListener('exchange-btn', 'click', () => {
  renderExchange();
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  const viewer = document.getElementById('exchange-viewer');
  if (viewer) viewer.classList.remove('hidden');
});

safeAddListener('exchange-close-btn', 'click', () => {
  const viewer = document.getElementById('exchange-viewer');
  if (viewer) viewer.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
});

safeAddListener('leaderboard-btn', 'click', () => {
  renderLeaderboard(state.gameMode || 'normal');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  const viewer = document.getElementById('leaderboard-viewer');
  if (viewer) viewer.classList.remove('hidden');
});

safeAddListener('leaderboard-close-btn', 'click', () => {
  const viewer = document.getElementById('leaderboard-viewer');
  if (viewer) viewer.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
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

// A11y persistence keys (GoSlowmo 2026-08-11): the first persistence build
// wrote nz_reduceMotion / nz_highContrast and RESTORED them at boot — a
// stored reduce-motion '1' from that era silently vendor-disables ALL motion
// juice (hitstop freeze, perfect-dodge dilation, death white-out, camera
// shake/zoom, blink telegraph, particle bursts) on every load, whereas the
// session-only HEAD game always restored juice on reload. That read-as-stuck
// toggle IS the "slow motion disappeared" regression. The keys are RENAMED:
// only the explicit checkbox writes the V2 keys, boot restores from the V2
// keys, and the first-generation keys are migrated at boot (see
// migrateA11yLegacyKeys). The reduce-motion FEATURE itself is untouched:
// toggling it still gates everything and now persists under the V2 key.
const A11Y_REDUCE_MOTION_KEY = 'nz_reduceMotionV2';
const A11Y_HIGH_CONTRAST_KEY = 'nz_highContrastV2';

// First-generation a11y key migration (GoSlowmo 2026-08-11). The old keys
// can only have been written by this build's persistence draft (they exist
// in no commit), but each is handled on its own merits:
//   - nz_reduceMotion is DROPPED: the acceptance for this fix is that old
//     saves must not vendor-disable motion, and the reported complaint
//     ("slow motion disappeared") is itself the evidence that the stale '1'
//     mismatches the user's current intent. A genuine need is one click
//     away and then persists under the V2 key — nothing here removes the
//     accessibility feature.
//   - nz_highContrast is PRESERVED by renaming in place: high contrast is
//     NOT a motion effect (nothing here vendor-disables juice) and there is
//     no complaint against it, so a legacy '1' is treated as a genuine
//     preference and carried into the V2 key.
// Idempotent: safe to run on every boot.
function migrateA11yLegacyKeys(storage = null) {
  const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!s) return;
  try { s.removeItem('nz_reduceMotion'); } catch (e) { /* privacy mode */ }
  try {
    if (s.getItem('nz_highContrast') === '1') s.setItem(A11Y_HIGH_CONTRAST_KEY, '1');
    s.removeItem('nz_highContrast');
  } catch (e) { /* privacy mode */ }
}

safeAddListener('accessibility-toggle', 'change', () => {
  const toggle = document.getElementById('accessibility-toggle');
  if (state && toggle) state.accessibilityMode = toggle.checked;
  try { localStorage.setItem(A11Y_REDUCE_MOTION_KEY, toggle && toggle.checked ? '1' : '0'); } catch (e) { /* privacy mode */ }
});

// W6 X2 high-contrast (Task D declares the key): the toggle mirrors
// accessibility-toggle — a DOM change writes state.highContrast live (the
// draw code in ui/boss/hazards/effects reads it per frame). Guarded for the
// element missing (Task D's index.html lands in parallel). Both toggles now
// persist (QA audit 2026-08-11: the a11y settings were session-only).
safeAddListener('high-contrast-toggle', 'change', () => {
  const toggle = document.getElementById('high-contrast-toggle');
  if (state && toggle) state.highContrast = toggle.checked;
  try { localStorage.setItem(A11Y_HIGH_CONTRAST_KEY, toggle && toggle.checked ? '1' : '0'); } catch (e) { /* privacy mode */ }
});

// Boot-time restore of the persisted a11y toggles (see above) + the
// first-generation key migration. Restoring means reduce-motion STAYS
// honored across reloads once the user explicitly enables it — the checkbox
// remains the single writer of the V2 keys.
migrateA11yLegacyKeys();
const _savedReduce = (() => { try { return localStorage.getItem(A11Y_REDUCE_MOTION_KEY); } catch (e) { return null; } })();
const _savedHc = (() => { try { return localStorage.getItem(A11Y_HIGH_CONTRAST_KEY); } catch (e) { return null; } })();
if (_savedReduce === '1') {
  state.accessibilityMode = true;
  const rmToggle = document.getElementById('accessibility-toggle');
  if (rmToggle) rmToggle.checked = true;
}
if (_savedHc === '1') {
  state.highContrast = true;
  const hcToggle = document.getElementById('high-contrast-toggle');
  if (hcToggle) hcToggle.checked = true;
}

// HIGH-1 (FlowAudit 2026-08-11): THE EXCHANGE read state.digits, which was
// only synced from nz_digits inside initGame — a fresh page load with a saved
// balance showed DIGITS: 0 and disabled every BUY button until a run began.
// Sync at boot with the same guarded pattern initGame uses.
try {
  const bootDigits = parseInt(localStorage.getItem('nz_digits') || '0');
  state.digits = Number.isFinite(bootDigits) && bootDigits >= 0 ? bootDigits : 0;
} catch (e) { /* privacy mode: stay at the default 0 */ }
try {
  const bootSpent = parseInt(localStorage.getItem('nz_digitsSpent') || '0');
  state.digitsSpent = Number.isFinite(bootSpent) && bootSpent >= 0 ? bootSpent : 0;
} catch (e) { /* privacy mode */ }

const tsSelect = document.getElementById('text-scale');
let savedTs = '1';
try { savedTs = localStorage.getItem('nz_textScale') || '1'; } catch (e) { /* privacy mode */ }
const rawTextScale = parseFloat(savedTs);
state.textScale = Number.isFinite(rawTextScale) ? Math.min(2, Math.max(0.8, rawTextScale)) : 1;
try { document.documentElement.style.setProperty('--hud-scale', String(state.textScale)); } catch (e) { /* noop */ }
if (tsSelect) {
  // LOW-1 (FlowAudit 2026-08-11): a persisted nz_textScale outside the
  // declared options (e.g. hand-edited 0.9) applied to state but rendered a
  // BLANK select. Snap to the nearest declared option instead.
  const TSCALE_OPTIONS = ['1', '1.25', '1.5'];
  const rawTs = String(state.textScale);
  tsSelect.value = TSCALE_OPTIONS.includes(rawTs)
    ? rawTs
    : TSCALE_OPTIONS.reduce((best, o) =>
        Math.abs(parseFloat(o) - state.textScale) < Math.abs(parseFloat(best) - state.textScale) ? o : best,
        TSCALE_OPTIONS[0]);
  tsSelect.addEventListener('change', () => {
    const parsed = parseFloat(tsSelect.value);
    state.textScale = Number.isFinite(parsed) ? Math.min(2, Math.max(0.8, parsed)) : 1;
    tsSelect.value = String(state.textScale);
    // 2026-08-07 (game-improvement): mirror textScale onto the DOM HUD (CSS
    // custom property consumed by #hud font-size calc() rules).
    try { document.documentElement.style.setProperty('--hud-scale', String(state.textScale)); } catch (e) { /* noop */ }
    try { localStorage.setItem('nz_textScale', tsSelect.value); } catch (e) { /* privacy mode */ }
  });
}

// Master volume slider (Task D): persists under 'nz_volume', applied to SFX
// through the master gain and scaled into the music tracks.
const volSlider = document.getElementById('volume-slider');
if (volSlider) {
  volSlider.value = String(Math.round(getMasterVolume() * 100));
  volSlider.addEventListener('input', () => {
    setMasterVolume(Number(volSlider.value) / 100);
  });
}

const cbSelect = document.getElementById('colorblind-mode');
let savedCb = 'none';
try { savedCb = localStorage.getItem('nz_colorblind') || 'none'; } catch (e) { /* privacy mode */ }
if (cbSelect) {
  cbSelect.value = savedCb;
  cbSelect.addEventListener('change', () => {
    try { localStorage.setItem('nz_colorblind', cbSelect.value); } catch (e) { /* privacy mode */ }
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
      btn.textContent = keyLabel([key]) || key;
      btn.dataset.action = action;
      btn.dataset.idx = idx;
      btn.addEventListener('click', startKeyCapture);
      keysContainer.appendChild(btn);
    });
    row.appendChild(keysContainer);
    list.appendChild(row);
  }
}

let captureHandlers = null;
let captureBtn = null; // the button currently being rebound (mouse-target gate)

function stopKeyCapture() {
  if (!captureHandlers) return;
  document.removeEventListener('keydown', captureHandlers);
  document.removeEventListener('mousedown', captureHandlers);
  captureHandlers = null;
  // LOW-2 (FlowAudit 2026-08-11): the mouse-bind click-swallow flag could
  // stick when the completing mouseup landed off the button — the NEXT
  // genuine rebind click was then silently consumed. Clear it here so every
  // capture session ends clean.
  if (captureBtn) delete captureBtn.dataset.captureDone;
  captureBtn = null;
}

function saveKeyBindings() {
  try {
    localStorage.setItem('nz_keys_v2', JSON.stringify(keyBindings));
  } catch (e) {
    /* privacy mode / storage full: bindings stay live for the session */
  }
}

function startKeyCapture(e) {
  // At most ONE capture session at a time (B8 regression: clicking a second
  // button while one capture is in flight must not register a second
  // document listener — the active button keeps the focus).
  if (captureHandlers) return;
  const btn = e.target;
  const action = btn.dataset.action;
  const idx = parseInt(btn.dataset.idx);
  // A prior capture session just bound THIS button via its own click: the
  // mouseup that completes the gesture fires a click that would otherwise
  // immediately re-open capture on the same button (QA audit 2026-08-11).
  if (btn.dataset.captureDone === '1') {
    delete btn.dataset.captureDone;
    return;
  }
  btn.textContent = 'Press a key...';
  btn.classList.add('capturing');

  const handler = (ev) => {
    ev.preventDefault();
    const key = ev.key ? ev.key.toLowerCase() : '';

    if (key === 'escape') {
      btn.textContent = keyBindings[action][idx];
      btn.classList.remove('capturing');
      stopKeyCapture();
      const panel = document.getElementById('key-bindings-panel');
      if (panel) panel.style.display = 'none';
      return;
    }
    if (key === 'p') {
      // 2026-08-06 fix: previously this returned WITHOUT stopKeyCapture, so
      // capture stayed stuck and the next keypress was silently rebound
      // (scrambling bindings, e.g. W bound to 'swap'). Now it cancels.
      console.warn('The pause key "p" cannot be rebound; capture cancelled.');
      btn.textContent = keyBindings[action][idx];
      btn.classList.remove('capturing');
      stopKeyCapture();
      return;
    }
    // Mouse clicks anywhere ELSE must not bind — a stray click on Close,
    // Reset, or any other row used to capture a 'mouseN' binding (or get
    // rejected as a duplicate, cancelling capture). Only a press ON the
    // capturing button itself binds a mouse button (QA audit 2026-08-11).
    if (ev.type === 'mousedown' && ev.target !== btn) return;

    // Store the PHYSICAL position id for letter keys ('KeyW' -> 'keyw') so a
    // rebind works on any keyboard layout; mouse buttons keep 'mouseN'.
    const code = ev.code ? ev.code.toLowerCase() : '';
    const bindKey = (code && code.startsWith('key')) ? code : (key || (ev.button !== undefined ? 'mouse' + (ev.button + 1) : ''));
    if (!bindKey) return;
    const duplicate = Object.entries(keyBindings).some(([a, ks]) => a !== action && ks.includes(bindKey));
    if (duplicate && !bindKey.startsWith('mouse')) {
      // Keyboard keys stay exclusive — two actions on one physical key would
      // make keyIsDown()/findActionForKey() ambiguous. Mouse buttons, by
      // contrast, STEAL the button from the old action below (QA audit
      // 2026-08-11: the blanket duplicate rejection meant mouse1/2/3 — the
      // gun/sword defaults — could never be rebound to anything).
      console.warn(`Key "${bindKey}" is already bound to another action; keeping the original binding.`);
      btn.textContent = keyBindings[action][idx];
      btn.classList.remove('capturing');
      stopKeyCapture();
      return;
    }
    if (bindKey.startsWith('mouse')) {
      // Steal the button from every other action so no runtime ambiguity:
      // mousedown dispatches per-action by keyBindings membership.
      for (const [a, ks] of Object.entries(keyBindings)) {
        if (a !== action) {
          const i = ks.indexOf(bindKey);
          if (i >= 0) ks.splice(i, 1);
        }
      }
    }
    btn.textContent = bindKey;
    btn.classList.remove('capturing');
    keyBindings[action][idx] = bindKey;
    saveKeyBindings();
    // The start-screen controls column must mirror the live map (WireAudit
    // 2026-08-11: it stayed stale after any rebind).
    refreshControlsBindings();
    // Only the MOUSE path needs the click-swallow flag: the mouseup that
    // completes the gesture fires a click that would otherwise re-open
    // capture on the just-bound button. A keyboard bind produces no follow-up
    // click, so setting the flag there would swallow the NEXT manual rebind
    // click with no feedback (critic QACritic 2026-08-11).
    if (ev.type === 'mousedown') btn.dataset.captureDone = '1';
    stopKeyCapture();
  };
  captureHandlers = handler;
  captureBtn = btn;
  document.addEventListener('keydown', handler);
  document.addEventListener('mousedown', handler);
}

safeAddListener('show-key-bindings', 'click', () => {
  const panel = document.getElementById('key-bindings-panel');
  if (panel) {
    if (panel.style.display === 'none') {
      panel.style.display = 'block';
      buildKeyBindingsUI();
    } else {
      stopKeyCapture();
      panel.style.display = 'none';
    }
  }
});

safeAddListener('reset-keys-btn', 'click', () => {
  // Cancel any in-flight capture first — a pending capture would otherwise
  // keep its document listeners and rebind a stale (action, idx) target
  // (QA audit 2026-08-11).
  stopKeyCapture();
  keyBindings = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    keyBindings[action] = [...keys];
  }
  saveKeyBindings();
  buildKeyBindingsUI();
  refreshControlsBindings();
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

refreshControlsBindings();

export function continueEndless() {
  const gameOverEl = document.getElementById('game-over');
  if (gameOverEl) gameOverEl.classList.add('hidden');
  // Continuing past wave 25 opts the run into endless mode (score/high-score
  // now persist under the endless key; normal flow stays a 25-wave campaign).
  state.gameMode = 'endless';
  state.endless = true;
  state.gameOver = false;
  state.paused = false;
  _ended = false;
  _deathSeqStarted = false;
  state.epilogueShown = false;
  _winDone = false;
  state.waveTimer = 0;
  // W3: a run can end mid-event (death on an event wave); clear every event
  // key so the next startWave starts from a clean slate.
  state.eventType = null;
  state.eventBanner = { text: '', t: 0 };
  state.scoreMult = 1;
  state.primeLockdownKills = 0;
  state.limitKills = 0;
  state.limitDamageTaken = false;
  state.zeroHourTimer = 0;
  state.zeroHourSpawned = false;
  state.zeroHourFailed = false;
  state._ledgerRerollTick = -1;
  state.eventRewarded = false;
  state.eventHistory = [];
  _fibCluster = [];
  _pendingSum = []; // W6 A2: the continuation starts a fresh absorb window
  _w6fx.length = 0; // W6 fx queue: no lingering wipe/burst/sum on continue
  resumeAudio();
}

safeAddListener('continue-btn', 'click', continueEndless);

safeAddListener('restart-btn', 'click', () => {
  const gameOverEl = document.getElementById('game-over');
  if (gameOverEl) gameOverEl.classList.add('hidden');
  const hudEl = document.getElementById('hud');
  if (hudEl) hudEl.classList.remove('hidden');
  startFreshRun();
});

safeAddListener('close-keys-btn', 'click', () => {
  stopKeyCapture();
  const panel = document.getElementById('key-bindings-panel');
  if (panel) panel.style.display = 'none';
});

const resumeBtn = document.getElementById('resume-btn');
if (resumeBtn) resumeBtn.addEventListener('click', () => {
  setPaused(false);
});

// ── Pause menu: RESTART RUN / QUIT TO MENU (2026-08-11) ──
// The buttons previously hard-reloaded the page (ui.js IIFE, removed — both
// were location.reload()). Now main.js owns the run flow: RESTART RUN mirrors
// the game-over BEGIN AGAIN path (fresh run, music restarted), QUIT TO MENU
// tears the run down and returns to the title screen without a reload.
function startFreshRun() {
  stopMusic();
  initAudio();
  initMusic();
  // LOW-4 (FlowAudit 2026-08-11): RESTART RUN from the pause screen skipped
  // the gauntlet mode-start sting that BEGIN plays — a fresh gauntlet run
  // started silently. Same order as the start-btn handler.
  if (state.gameMode === 'gauntlet') playGauntletStart();
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  state.paused = false;
  startMusic();
}

safeAddListener('btn-restart', 'click', () => {
  const ps = document.getElementById('pause-screen');
  if (ps) ps.classList.add('hidden');
  startFreshRun();
});

safeAddListener('btn-quit', 'click', () => {
  stopMusic();
  // Endless-mode leak (SystemsAudit 2026-08-11): continueEndless flips
  // state.gameMode to 'endless' for the continued run. Quitting to the menu
  // must restore the mode the START SCREEN actually presents — otherwise the
  // next BEGIN silently runs endless while the UI says normal. initGame reads
  // gameMode for the high-score key, so restore BEFORE it.
  const selModeBtn = document.querySelector('.mode-btn.selected');
  if (selModeBtn && selModeBtn.dataset.mode) state.gameMode = selModeBtn.dataset.mode;
  initGame();
  state.gameRunning = false;
  state.paused = false;
  const ps = document.getElementById('pause-screen');
  if (ps) ps.classList.add('hidden');
  const hud = document.getElementById('hud');
  if (hud) hud.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
  renderCharacterSelect(); // refresh best-wave / unlock / fragment state
  updateDailyLine();
  updateSeedDisplays(); // MED-5: quit re-presents the menu — the seed displays too
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    suspendAudio();
    setPaused(true);
  } else if (!state.paused) {
    resumeAudio();
  }
});

requestAnimationFrame(gameLoop);
