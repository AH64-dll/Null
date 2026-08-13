// NULL — The Number Zero (built deployment bundle)
// All game logic in a single file for file:// protocol compatibility

// === js/canvas.js ===
const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const W = 1000, H = 700;

// HiDPI backing store (QA audit 2026-08-11): the canvas was a fixed 1000×700
// bitmap stretched to the display, so it rendered soft on 1.5×/2× screens.
// Scale the backing store by the device pixel ratio (capped at 2 — the game
// is paper-flat; beyond 2× is imperceptible and only burns fill rate).
// main.js sets the DPR-scaled base transform every frame. In test
// environments devicePixelRatio is undefined → DPR 1 → byte-identical.
const DPR = (typeof window !== 'undefined' && window.devicePixelRatio)
  ? Math.min(window.devicePixelRatio, 2)
  : 1;

if (canvas) {
  canvas.width = W * DPR;
  canvas.height = H * DPR;
}

// Track save/restore balance so a leaked save anywhere can never accumulate
// across frames. restore() on an empty stack is a spec no-op — safe to call.
function wrapCtxDepth(c) {
  if (!c || c.__nzDepth !== undefined) return;
  c.__nzDepth = 0;
  if (typeof c.save === 'function') {
    const origSave = c.save;
    c.save = function() {
      c.__nzDepth = (c.__nzDepth || 0) + 1;
      return origSave.call(c);
    };
  }
  if (typeof c.restore === 'function') {
    const origRestore = c.restore;
    c.restore = function() {
      if (c.__nzDepth > 0) c.__nzDepth--;
      return origRestore.call(c);
    };
  }
}

if (ctx) wrapCtxDepth(ctx);

function flushCtxDepth(c) {
  if (!c || !c.__nzDepth) return;
  let guard = 0;
  while (c.__nzDepth > 0 && guard++ < 100) {
    try {
      if (typeof c.restore !== 'function') {
        c.__nzDepth = 0;
        break;
      }
      c.restore();
    } catch (e) {
      c.__nzDepth = 0;
      break;
    }
  }
}



// === js/camera.js ===

// Directional kick offsets (gun recoil, sword hits, dash start). Module-local:
// not part of state.js, decay fast, and never exceed a few px.
let kickX = 0;
let kickY = 0;

// Deterministic shake phase (2026-08-11): screen shake used Math.random for
// its per-frame offsets, which silently broke seeded-run determinism ("never
// add rng to gameplay paths" — the canary guard in qa-regression.test.js).
// Two incommensurate sines sampled from a module-local clock give the same
// jittery feel with byte-identical seeded runs.
let shakeTime = 0;

const Camera = {
  // Push the camera in `angle` direction by `amount` px (decays over ~0.1s).
  kick(amount, angle = 0) {
    kickX += Math.cos(angle) * amount;
    kickY += Math.sin(angle) * amount;
  },
  update(dt) {
    if (state.accessibilityMode) {
      state.screenShake = 0;
      state.screenShakeX = 0;
      state.screenShakeY = 0;
      state.cameraZoom = 0;
      state.flashAlpha = 0;
      state.zoomHold = 0;
      // hitstop: main.js only decrements it when the freeze applies (which
      // accessibilityMode disables), so a set value would linger forever and
      // permanently block the natural HP regen (katana-player.js reads
      // state.hitstop <= 0). Zero it here — the game update that follows may
      // re-set it, but apply()/reset() below re-zero what reaches the draw.
      state.hitstop = 0;
      kickX = 0;
      kickY = 0;
      return;
    }
    if (state.screenShake > 0) {
      shakeTime += dt;
      // pseudo-noise: two incommensurate sinusoids per axis — (0.5a+0.5b)
      // spans [-1,1], so × shake reproduces the old uniform random envelope
      // [-shake, +shake] (the first draft kept a *2 from the old formula and
      // rendered up to 2× stronger than documented — critic QACritic
      // 2026-08-11).
      const a1 = Math.sin(shakeTime * 47.3), a2 = Math.sin(shakeTime * 31.7 + 1.3);
      const b1 = Math.cos(shakeTime * 41.9), b2 = Math.cos(shakeTime * 27.3 + 0.7);
      state.screenShakeX = (a1 * 0.5 + a2 * 0.5) * state.screenShake;
      state.screenShakeY = (b1 * 0.5 + b2 * 0.5) * state.screenShake;
      state.screenShake *= Math.pow(0.85, dt * 60);
      if (state.screenShake < 0.1) state.screenShake = 0;
    } else {
      state.screenShakeX = 0;
      state.screenShakeY = 0;
    }
    kickX *= Math.pow(0.75, dt * 60);
    kickY *= Math.pow(0.75, dt * 60);
    if (Math.abs(kickX) < 0.05) kickX = 0;
    if (Math.abs(kickY) < 0.05) kickY = 0;
    if (state.cameraZoom > 0) {
      state.cameraZoom *= Math.pow(0.9, dt * 60);
      if (state.cameraZoom < 0.001) state.cameraZoom = 0;
    }
    // C1 kill-cam micro-zoom: while the hold (declared in state.js, set by
    // main.js on multi-kills) is active, keep the zoom floored at 0.18; when
    // it expires the normal decay above resumes.
    const zoomHold = state.zoomHold || 0;
    if (zoomHold > 0) {
      state.cameraZoom = Math.max(state.cameraZoom, 0.18);
      state.zoomHold = zoomHold - dt;
    }
    if (state.flashAlpha > 0) {
      state.flashAlpha *= Math.pow(0.9, dt * 60);
      if (state.flashAlpha < 0.01) state.flashAlpha = 0;
    }
  },
  apply(ctx) {
    if (state.accessibilityMode) {
      // Camera.update() zeroed these before the game update ran — but the
      // update itself re-kicks / re-zooms (sword hits, boss windups, death
      // zooms), so re-zero what the draw would otherwise translate/scale by.
      // save() keeps the paired save/restore contract with reset().
      state.screenShakeX = 0;
      state.screenShakeY = 0;
      state.cameraZoom = 0;
      kickX = 0;
      kickY = 0;
      ctx.save();
      return;
    }
    ctx.save();
    ctx.translate((state.screenShakeX || 0) + kickX, (state.screenShakeY || 0) + kickY);
    if (state.cameraZoom) {
      const cx = 500, cy = 350;
      ctx.translate(cx, cy);
      ctx.scale(1 + state.cameraZoom, 1 + state.cameraZoom);
      ctx.translate(-cx, -cy);
    }
  },
  reset(ctx) {
    // The screen-pass white flash (main.js) reads state.flashAlpha after the
    // world draw — the game update re-set it post-zero, so clamp it here too
    // (flashAlpha is a motion-reduction target, not a gameplay input).
    if (state.accessibilityMode) state.flashAlpha = 0;
    ctx.restore();
  }
};


// === js/ledger.js ===
// ledger.js — the Stark Ledger paper layer.
//
// Draws the full backdrop behind the game world: the warm parchment radial
// gradient, a faint regional biome tint (wave 5+), ruled accounting lines,
// a left "debit" column margin rule, a thin binding line, and a large,
// slightly-tilted watermark stamp.
//
// PURE presentation layer:
//   - No rng() / Math.random — the stamp and rules are fixed geometry, so a
//     seeded playthrough is byte-identical with or without this module.
//   - No animation — nothing to slow down or skip under reduce-motion.
//   - No state mutation — reads state.wave only for the biome wash.
//   - Every ctx mutation is wrapped in save()/restore() pairs so the
//     draw-state test discipline (balanced depth + globalAlpha) holds.
//
// The parchment gradient is cached module-side (the old _bgGrad cache in
// main.js moved here; main.js keeps its own vignette + low-HP gradients).
//
// PERF (2026-08-11): the full backdrop — radial gradient fill over the whole
// canvas, 25 ruled strokes, margin/binding rules and the watermark text — was
// repainted EVERY frame. At DPR 1–2 that is the single most expensive
// fixed-cost draw in the frame. It is static (geometric + one wave-5 wash
// gate), so it is now prerendered once into an offscreen canvas and blitted
// with one drawImage per frame. The cache invalidates only when the backing
// store resizes, the biome changes (wave 5 wash), or the first draw happens
// on a fresh ctx. Determinism untouched: pure presentation, no rng.


// Ruled-line cadence: every 28 px, like a real accounting ledger sheet.
const LEDGER_LINE_SPACING = 28;
// Left column margin rule — the "debit / credit" divider of the ledger.
const LEDGER_MARGIN_X = 64;
// Watermark stamp: the Ledger's standing rejection of zero, set at the
// bottom of the Continuum (see the lore in NULL_Redesign_Bible.md §2).
const LEDGER_STAMP_TEXT = 'NON-VALUE — DO NOT TALLY';
const LEDGER_STAMP_ALPHA = 0.045;
const LEDGER_STAMP_ROTATION = -0.14; // radians — a slight tilt

let _bgGrad = null;
let _bgGradKey = null;

function bgGradient(ctx, key) {
  if ((!_bgGrad || _bgGradKey !== key) && ctx && typeof ctx.createRadialGradient === 'function') {
    _bgGrad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.7);
    _bgGrad.addColorStop(0, '#fdfcfa');
    _bgGrad.addColorStop(0.7, '#f8f6f2');
    _bgGrad.addColorStop(1, '#f0ece4');
    _bgGradKey = key;
  }
  return _bgGrad;
}

// Paints the backdrop into any 2D context in WORLD coordinates (the
// -40px overscan margin included, so camera shake never reveals a hard
// edge). Balanced save/restore — depth + globalAlpha untouched.
function paintBackdrop(ctx, biome, wave, key) {
  ctx.save();

  // Parchment base, drawn with an overscan margin so camera shake never
  // reveals a hard edge.
  ctx.fillStyle = bgGradient(ctx, key) || (biome && biome.bg) || '#ffffff';
  ctx.fillRect(-40, -40, W + 80, H + 80);

  // Faint regional tint once the Prime Field opens — mirrors the old
  // biome wash (alpha 0.12) exactly, now layered inside the ledger draw.
  if (wave >= 5 && biome && biome.tint) {
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = biome.tint;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  // Ruled ledger lines: faint horizontal rules across the full height.
  ctx.strokeStyle = 'rgba(30, 25, 20, 0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = LEDGER_LINE_SPACING; y < H; y += LEDGER_LINE_SPACING) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // Column margin rule (the "debit" divider).
  ctx.strokeStyle = 'rgba(30, 25, 20, 0.08)';
  ctx.beginPath();
  ctx.moveTo(LEDGER_MARGIN_X, 0);
  ctx.lineTo(LEDGER_MARGIN_X, H);
  ctx.stroke();

  // Thin binding line at the far left edge.
  ctx.strokeStyle = 'rgba(30, 25, 20, 0.12)';
  ctx.beginPath();
  ctx.moveTo(6, 0);
  ctx.lineTo(6, H);
  ctx.stroke();

  // Watermark stamp: oversized, tilted, nearly invisible — the ledger's
  // own seal pressed into the page you are a footnote of.
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(LEDGER_STAMP_ROTATION);
  ctx.globalAlpha = LEDGER_STAMP_ALPHA;
  ctx.fillStyle = '#1e1914';
  ctx.font = 'bold 64px "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(LEDGER_STAMP_TEXT, 0, 0);
  ctx.restore();

  ctx.restore();
}

let _backdropCache = null;

// Draw the complete paper backdrop. `biome` is the active biome descriptor
// ({ bg, tint, name, accent } from main.js getBiome) used for the base fill
// fallback and the faint regional tint wash; `wave` gates the wash (wave 5+).
function drawLedgerBackground(ctx, biome, wave) {
  if (!ctx) return;

  // Cache the static backdrop in an offscreen canvas sized to the live
  // backing store (DPR-aware). Rebuild only when the store resizes, the
  // biome/wash gate changes, or the first draw lands on a fresh context.
  const backing = ctx.canvas;
  const bw = (backing && backing.width) || 0;
  const bh = (backing && backing.height) || 0;
  const scale = (bw && bh) ? Math.min(bw / W, bh / H) : 0;
  const key = `${bw}x${bh}|${(biome && biome.name) || ''}|${wave >= 5 ? 1 : 0}`;
  const canCache = scale > 0
    && typeof document !== 'undefined' && typeof document.createElement === 'function';

  if (!canCache || !_backdropCache || _backdropCache.key !== key) {
    if (!canCache) {
      paintBackdrop(ctx, biome, wave, key);
      return;
    }
    const off = document.createElement('canvas');
    off.width = Math.round((W + 80) * scale);
    off.height = Math.round((H + 80) * scale);
    const octx = off.getContext('2d');
    if (!octx) {
      paintBackdrop(ctx, biome, wave, key);
      return;
    }
    // Paint in world coordinates: cache pixel (x+40)·scale ↔ world x.
    octx.save();
    octx.setTransform(scale, 0, 0, scale, 40 * scale, 40 * scale);
    paintBackdrop(octx, biome, wave, key);
    octx.restore();
    _backdropCache = { key, canvas: off };
  }

  ctx.drawImage(_backdropCache.canvas, -40, -40, W + 80, H + 80);
}


// === js/utils.js ===
// The `window.rng !== rng` guard is the recursion backstop: game.js is a
// classic script, so top-level declarations become window properties and
// `window.rng` can BE this function (main.js:66's install guard replaces it,
// but if anything ever re-points window.rng at this function, calling it
// must not recurse forever — fall back to Math.random instead).
function rng() { return window.rng && window.rng !== rng ? window.rng() : Math.random(); }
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
// state.js — the single mutable game state.
//
// CONTRACT
// - Every property read/written by live game code is declared here, so new
//   code can rely on a stable initial shape (no surprise `undefined` reads).
// - Properties prefixed `_` are internal timers/markers for hazard systems;
//   treat them as private.
// - Do NOT remove a property until all live references are gone — search
//   `js/` for `state.<prop>` first.
// - `restDuration` is 2 seconds: the rest bar and the wave transition both
//   use this exact value (see wave.test.js "rest lasts exactly restDuration").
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
  // lastHitSource: 2026-08-07 — what killed the player (enemy type / boss / hazard / projectile label). Death epilogue reads it.
  lastHitSource: null,
  gameTime: 0,
  combo: 0,
  comboTimer: 0,
  comboMilestones: new Set(),
  // nextShotUnequal: W5 ≠ Mismatch — true → the next fired pistol shot calls
  // enemy takeDamage with ignoreShield=true (bypasses the shield HP pool and
  // the imaginary mid-phase intangibility). SET to true by katana-player.js
  // when a perfect-dodge COUNTER kills an enemy; CONSUMED (reset to false)
  // when the next pistol shot actually fires (hit or miss). Reset in initGame
  // (main.js, Task D) so no flag leaks into a fresh run.
  nextShotUnequal: false,
  // ---- W8 tier-2 enemies (Task B) ----
  // zeroCurse: PLAYER key (lives on state.player, not the state object) —
  // cursed-attack count after killing a 0 (ZERO, HP 1, inert). Each landed
  // player attack resolves one charge at −50% damage; the curse wears off
  // when the count hits 0 (the documented cleansing rule). SET to 3 by
  // enemy.js die() on a 0-kill; CONSUMED by enemy.js takeDamage (burn DoT /
  // bomb / cancel / reflect / amicable-mirror sources never consume); RESET
  // to 0 in initGame (main.js) and on player death — a stale curse must
  // never leak into a fresh run.
  zeroCurse: 0,
  // ---- W7 Cast & Kit (Task E) ----
  // pistolCharge: W4 SQUARE charged-pistol seconds accumulated — 0 = not
  // charging (LMB released or never pressed); 1.0 = full charge (capped).
  // SET by main.js (mousedown starts the charge, mouseup fires the shot via
  // katana-player.js fireChargedPistol, the update loop accumulates while
  // mouse1 is held); READ by katana-player.js (charge tiers + move-speed
  // ×0.85) and the main.js auto-fire gate (state.player.pistolCharging).
  // Reset to 0 in initGame (Task E).
  pistolCharge: 0,
  // roundUpCd: R2 ROUND UP internal cooldown in seconds — 0 = ready. SET to
  // 8 by main.js at cash-out; decays with dt in update() (Task E) so the
  // 8s window is real time, never Date.now. Reset to 0 in initGame (Task E).
  roundUpCd: 0,
  // modifiers: run-modifier stack — array of {id, hpMult?, dmgMult?,
  // forcedTypes?, bannedTypes?}. Read by js/modifiers.js (helpers) and folded
  // into enemy-utils.js (Task B); reset to [] in initGame (Task E, main.js).
  // Empty array = default behavior (byte-identical to no modifiers).
  modifiers: [],
  // zoomHold: kill-cam micro-zoom hold in seconds — set by main.js kill
  // tally (Task E), consumed by camera.js (Task C); reset to 0 in initGame.
  zoomHold: 0,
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
  // epilogueShown: set to true the first time the game-over epilogue is
  // presented this run (death or wave-25 win). Guards against the epilogue
  // being shown twice when both paths fire in the same frame, and lets the
  // restart handler reset it for a fresh run.
  epilogueShown: false,
  // endless: true = keep playing past wave 25 after the wave-25 epilogue
  // ("Continue Endless" choice). OFF by default: normal flow ends at the
  // wave-25 win screen. Waves 26+ keep scaling via the normal spawner.
  endless: false,
  paused: false,
  selectedChar: '0',
  gameMode: 'normal',
  restDuration: 2,
  highScore: 0,
  bestWave: (() => { try { return parseInt(localStorage.getItem('nzBestWave') || '0'); } catch (e) { return 0; } })(),
  fragmentsPickedUp: null,
  unlockedAchievements: null,
  // accessibilityMode: REDUCE-MOTION gate (W6 juice-budget audit) — true →
  // camera.js zeroes shake/zoom/flash/zoomHold/hitstop/kicks every frame,
  // main.js skips the hitstop freeze, effects.js scales NumberCascade counts
  // to 40%. SET by main.js (Task E) from the accessibility-toggle checkbox;
  // RESET to false in initGame (Task E). Any draw/gameplay juice that should
  // not run under reduce-motion reads this key. SEPARATE from highContrast.
  accessibilityMode: false,
  restCount: 0,
  textScale: 1,
  aimAngle: 0,
  // ---- W3 event waves (fibonacci / primeLockdown / division) ----
  // eventType: active event-wave type — 'fibonacci' | 'primeLockdown' |
  // 'division' | null. SET by wave.js (Task B) at wave start; CLEARED to
  // null by main.js (Task E) on wave clear and in initGame. null = none.
  eventType: null,
  // eventBanner: event-wave banner {text, t} — t counts down in seconds.
  // ui.js (Task D) renders + fades it in the DOM (opacity 1 until t < 0.5);
  // main.js (Task E) sets {text, t} on wave start, decrements t per frame,
  // and clears to {text:'', t:0} on wave clear / initGame.
  eventBanner: { text: '', t: 0 },
  // primeLockdownKills: kills tallied during a PRIME LOCKDOWN event wave —
  // main.js (Task E) increments it and spends it on the ×10 bonus pickups;
  // reset to 0 on wave clear / initGame.
  primeLockdownKills: 0,
  // W8 event counters/timers, reset by initGame and at each wave start.
  limitKills: 0,
  limitDamageTaken: false,
  zeroHourTimer: 0,
  zeroHourSpawned: false,
  zeroHourFailed: false,
  _ledgerRerollTick: -1,
  eventRewarded: false,
  // eventHistory: event ids rolled during this run, used only for the
  // deterministic endless-mode legacy-event fairness gate.
  eventHistory: [],
  // scoreMult: score multiplier during event waves (1.5 during DIVISION
  // EVENT) — set by main.js (Task E); enemy.js (Task A) multiplies its score
  // grants by (state.scoreMult || 1). Reset to 1 on wave clear / initGame.
  scoreMult: 1,
  // _spawnQueue: internal — entities spawned mid-frame by combat callbacks
  // (death splits, minion summons) land here and are drained once per frame
  // right after the enemies filter in main.js. Not part of the public contract.
  _spawnQueue: [],
  // ---- hazard systems (js/hazards.js) ----
  _pillarTimer: 0,
  pillarZones: [],
  _gridTimer: 0,
  gridState: [],
  _gravityTimer: 0,
  gravityWells: [],
  _arenaTimer: 0,
  _arenaPhase: 'expanding',
  _arenaMargin: 0,
  // ---- low-HP heartbeat (js/main.js) ----
  _heartbeatTimer: 0,
  // ---- W4 meta-progression (digits / theorems / bestiary / gauntlet) ----
  // digits: run currency earned at the epilogue via computeDigits
  // (data/shop.js) and spent in THE EXCHANGE (ui.js, Task C). This is the
  // live session balance — persisted to nz_digits (guarded) by main.js
  // (Task E). NEVER reset in initGame (persistent across runs).
  digits: 0,
  // digitsSpent: lifetime digits spent in THE EXCHANGE (powers the
  // "total earned" stat; nz_digitsSpent). Session copy of the persisted
  // total; never reset.
  digitsSpent: 0,
  // digitsEarned: digits granted at the most recent epilogue (computed by
  // computeDigits in data/shop.js). WRITTEN by main.js grantEpilogueRewards;
  // READ by ui.js game-over screen (falls back to state.digits while
  // null = no grant happened yet this session — a 0 default would collide
  // with a legitimately-granted 0). Transient display value (HIGH-2,
  // FlowAudit 2026-08-11: cross-module read never declared).
  digitsEarned: null,
  // theorems: active theorem ids for the CURRENT run — array of ids from
  // data/theorems.js (max 3, or 4 with the Pocket Theorem upgrade). SET by
  // main.js (Task E: reads nz_theorems; daily/weekly derive deterministically
  // from date/week hashes — RNG-neutral); READ by enemy-side effects
  // (enemy.js/enemy-utils.js, Task A) and hazard overrides (hazards.js,
  // Task D). Reset to [] in initGame.
  theorems: [],
  // bestiary: the Warden's Index codex — { [typeId]: { kills, firstWave,
  // seen } }. WRITTEN per-kill by main.js (Task E kill hook, guarded
  // nz_bestiary write); RENDERED by ui.js (Task C). Never reset between runs.
  bestiary: {},
  // gauntletIndex: BOSS GAUNTLET rotation index (0-5) — wave.js (Task A)
  // cycles BOSS_IDENTITIES by this index and increments it on each boss
  // death; reset to 0 in initGame (Task E). Unused outside gauntlet mode.
  gauntletIndex: 0,
  // ---- W5 boss & endless keys ----
  // permanentShrink: UNDEFINED BLEED (wave ≥ 80) — true once the arena-shrink
  // cycle runs permanently instead of in bands. SET to true by main.js
  // (Task E) at wave ≥ 80 (once); RESET to false in initGame (Task E). READ
  // by js/hazards.js (Task C: keeps the shrink cycling) and by the HP regen
  // gate in katana-player.js (Task D: regen disabled while true).
  permanentShrink: false,
  // doubleBossPending: W5 DOUBLE BOSS — endless waves 30/40/50/60/70… spawn
  // a second boss after the first dies. SET by endWave (wave.js, Task B) the
  // moment the first boss clears (pure wave math, no rng); CONSUMED by
  // startWave (same file) which spawns the second boss at the top of the
  // following wave (wave-clear waits on bossActive, so the fight is
  // sequential, not simultaneous). RESET to false in initGame (Task E).
  doubleBossPending: false,
  // W8 alternate boss keys: per-boss mechanics, reset by initGame.
  convergenceGauge: 0,
  nullsetPermanent: false,
  powerMultiplier: 1,
  // ---- W6 accessibility keys ----
  // highContrast: X2 HIGH-CONTRAST — true → draw code uses thicker outlines /
  // brighter colors. SET by main.js (Task E) from the high-contrast-toggle
  // checkbox; RESET to false in initGame (Task E). READ by boss.js /
  // hazards.js / effects.js (cross-file reads) and ui.js (Task D). SEPARATE
  // from accessibilityMode — a player may enable either, both, or neither.
  highContrast: false,
  // ---- W4/W5 persistence-only keys (NO runtime state here — documented for
  // the localStorage contract; every read/write is try/catch guarded by
  // Task E for privacy mode) ----
  // nz_digits / nz_digitsSpent: persisted digits balance + lifetime spent.
  // nz_theorems: persisted active theorem ids (array; capped 3 or 4 with
  // nz_pocketTheorem).
  // nz_bestiary: persisted bestiary record { typeId: { kills, firstWave,
  // seen } }.
  // nzBestWaveEndless: persisted best ENDLESS wave — WRITTEN by main.js
  // (Task E) at the endless epilogue when wave > stored; READ by ui.js
  // (Task D) on the character-select screen. Same no-underscore convention
  // as the classic nzBestWave key.
  // nz_board_{mode}: local leaderboard — top-10 array of { score, wave,
  // kills, char, date, theorems, seed } per mode (normal/endless/daily/
  // gauntlet/weekly); per-mode high scores (nzHighScore_gauntlet/weekly)
  // are handled automatically by the existing modeKey pattern.
  // nz_epitaph: custom game-over line (string).
  // nz_pocketTheorem: '1' when the 4th theorem slot is purchased.
  // nz_borrowedZero: '1' when Borrowed Zero (+10 start value on char '0')
  // is purchased.
  // nz_weeklyStamp: ISO-week string of the current weekly challenge (score
  // table resets visually each week).
  // nz_dailyBestWave / nz_dailyLastWave: daily-challenge best/last wave.
};


// === js/hooks.js ===
// hooks.js — synchronous event bus (Task E, Wave 0 foundation).
//
// PURPOSE
//   A minimal, pure, synchronous pub/sub for gameplay events. Systems that
//   want to react to events (audio staircases, camera FX, UI, analytics)
//   subscribe with on(); gameplay code emits with emit(). Emitting into an
//   event with no listeners is a no-op, so emit calls are safe anywhere.
//
// CONTRACT
//   - Synchronous: listeners run immediately, in subscription order, on the
//     frame that emits. No scheduling, no queueing, no async.
//   - Pure: no RNG, no Date.now(), no state import. Emitting never changes
//     simulation results, so seeded playthroughs stay deterministic.
//   - Listener exceptions propagate to the emitter (nothing is swallowed).
//   - off() only removes the exact function reference (identity match).
//   - Subscribing the same fn twice registers it twice (two emits per event);
//     call off() with the same reference to remove one registration.
//
// EVENTS (splice points: Task B enemy.js/boss.js/wave.js, Task E main.js)
//   kill(enemy)      — an Enemy died (enemy.js die()).
//   hit(enemy, dmg)  — an Enemy took damage (enemy.js takeDamage).
//   bossDefeat(boss) — a Boss was defeated (boss.js die()).
//   waveStart(wave)  — a wave began (wave.js startWave).
//   waveClear(wave)  — a wave was cleared (wave.js endWave / wave clear path).
//   pickup(pickup)   — a Pickup was collected (main.js pickup filter).
//   finisherKill({ enemy, dmg }) — an Enemy was killed by the katana step-3
//                     finisher swing (katana-player.js kill block). W6 Task C.
//
// USAGE
//   import { hooks } from './hooks.js';
//   hooks.on('kill', e => { /* ... */ });
//   hooks.emit('kill', e);
const hooks = {
  _l: {},
  on(event, fn) { (this._l[event] ||= []).push(fn); },
  off(event, fn) { const a = this._l[event]; if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
  emit(event, ...args) { for (const fn of this._l[event] || []) fn(...args); },
};


// === js/modifiers.js ===
// modifiers.js — run-modifier stack helpers (Task E, Wave 0 foundation).
//
// PURPOSE
//   Read-only helpers over state.modifiers: an array of modifier objects,
//   declared in state.js (Task D) and reset to [] by main.js initGame (Task
//   E). Modifier shape:
//     { id: 'iron', hpMult: 1.5, dmgMult: 2, forcedTypes: ['tank'], bannedTypes: ['shooter'] }
//   All fields optional. Every helper is a pure function of state: no RNG,
//   no Date.now(), no mutation, order-stable (first-modifier-wins for forced
//   pools, first-seen-wins for bans). With an empty (or absent) modifier
//   list every helper returns its identity value, so seeded playthroughs are
//   byte-identical to a run with no modifiers.
//
// CONTRACT with Task B (enemy-utils.js getHpMult/getDamageMult/pickEnemyType)
//   hpMult(state) / dmgMult(state)
//     Product of every modifier's hpMult/dmgMult (only Number values count);
//     1 when the list is empty. Fold as:
//       getHpMult()    → Math.min(base * hpMult(state), cap)
//       getDamageMult()→ base * dmgMult(state)
//   spawnPoolOverride(state) returns one of:
//     null                 → identity: use the normal type pool.
//     { forced: string[] } → use EXACTLY these enemy type ids. The first
//                            modifier with a non-empty forcedTypes wins;
//                            banned lists are ignored while a forced pool
//                            exists (forced takes priority).
//     { banned: string[] } → normal pool minus these type ids. All
//                            modifiers' bannedTypes are merged, deduped, in
//                            first-seen order.
//   Suggested fold in pickEnemyType (after building the candidate `types`):
//     const ov = spawnPoolOverride(state);
//     if (ov) {
//       if (ov.forced) pool = ov.forced.map(id => ENEMY_TYPES.find(t => t.id === id)).filter(t => t && t.weight > 0);
//       else types = types.filter(id => !ov.banned.includes(id));
//     }
//   Returned arrays are fresh copies — mutating them cannot corrupt the
//   modifier list.

function hpMult(s = state) {
  let m = 1;
  for (const mod of s.modifiers || []) {
    if (typeof mod.hpMult === 'number' && Number.isFinite(mod.hpMult)) m *= mod.hpMult;
  }
  return m;
}

function dmgMult(s = state) {
  let m = 1;
  for (const mod of s.modifiers || []) {
    if (typeof mod.dmgMult === 'number' && Number.isFinite(mod.dmgMult)) m *= mod.dmgMult;
  }
  return m;
}

function spawnPoolOverride(s = state) {
  const mods = s.modifiers || [];
  for (const mod of mods) {
    if (Array.isArray(mod.forcedTypes) && mod.forcedTypes.length > 0) {
      return { forced: [...mod.forcedTypes] };
    }
  }
  const banned = [];
  for (const mod of mods) {
    if (!Array.isArray(mod.bannedTypes)) continue;
    for (const id of mod.bannedTypes) {
      if (!banned.includes(id)) banned.push(id);
    }
  }
  return banned.length > 0 ? { banned } : null;
}


// === js/audio.js ===
let audioCtx = null;
let masterGain = null;
let audioSuspended = false;
const activeVoices = [];
const MAX_VOICES = 16;

// Master volume (0..1), persisted under 'nz_volume'. Applies to all SFX
// (through masterGain) and scales the music tracks. Loaded lazily + guarded
// so privacy-mode localStorage never crashes the start path.
let masterVolume = 1;
let _volumeLoaded = false;

function getMasterVolume() {
  if (!_volumeLoaded) {
    _volumeLoaded = true;
    try {
      const v = parseFloat(localStorage.getItem('nz_volume'));
      if (Number.isFinite(v)) masterVolume = Math.max(0, Math.min(1, v));
    } catch (e) { /* privacy mode */ }
  }
  return masterVolume;
}

function setMasterVolume(v) {
  masterVolume = Math.max(0, Math.min(1, v));
  try { localStorage.setItem('nz_volume', String(masterVolume)); } catch (e) { /* noop */ }
  if (masterGain) masterGain.gain.value = masterVolume;
  if (MUSIC.track1 && !MUSIC.crossfading && MUSIC.activeTrack !== 0) {
    const el = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
    if (el) el.volume = musicGain();
  }
}

function musicGain() {
  return MUSIC.volume * masterVolume;
}

function initAudio() {
  getMasterVolume();
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx && audioCtx.createGain) {
        masterGain = audioCtx.createGain();
        masterGain.gain.value = masterVolume;
        if (audioCtx.destination) masterGain.connect(audioCtx.destination);
      }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    audioSuspended = false;
  } catch (e) {
    audioCtx = null;
    masterGain = null;
    audioSuspended = true;
  }
}

function suspendAudio() {
  audioSuspended = true;
  try {
    if (audioCtx && audioCtx.state === 'running') audioCtx.suspend();
  } catch (e) { /* noop */ }
  try {
    if (MUSIC.track1) MUSIC.track1.pause();
    if (MUSIC.track2) MUSIC.track2.pause();
  } catch (e) { /* noop */ }
}

function resumeAudio() {
  audioSuspended = false;
  try {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* noop */ }
  try {
    if (MUSIC.activeTrack !== 0) {
      const el = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
      if (el) el.play().catch(() => {});
    }
  } catch (e) { /* noop */ }
}

function playTone(freq, duration, type, volume) {
  try {
    if (audioSuspended) return;
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();

    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(volume || 0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(masterGain || audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
    registerVoice(osc, gain);
  } catch(e) {}
}

// Register a voice with the shared pool: evicts the oldest voice at capacity
// and removes the entry from the pool when the oscillator ends.
function registerVoice(osc, gain) {
  while (activeVoices.length >= MAX_VOICES) {
    const oldest = activeVoices.shift();
    try {
      oldest.oscillator.disconnect();
      oldest.gain.disconnect();
    } catch (e) { /* already disconnected */ }
  }
  const entry = { oscillator: osc, gain };
  activeVoices.push(entry);
  osc.onended = () => {
    const idx = activeVoices.indexOf(entry);
    if (idx >= 0) activeVoices.splice(idx, 1);
  };
}

function playSlash() { playTone(800, 0.06, 'square', 0.04); playTone(1200, 0.04, 'sawtooth', 0.02); }
function playHit() { playTone(200, 0.1, 'square', 0.06); }
function playKill(value) {
  const combo = state ? (state.combo || 0) : 0;
  const comboBoost = Math.min(combo * 0.02, 0.5);
  const baseFreq = 400 + Math.min((value || 0) * 2, 800) + comboBoost * 200;
  // S2 combo staircase: pitch climbs a whole step (2 semitones) per 5 combo,
  // applied multiplicatively so the existing value/comboBoost character is
  // preserved (combo 0 is byte-identical to the old formula).
  const semitone = Math.floor(combo / 5) * 2;
  const freq = baseFreq * Math.pow(2, semitone / 12);
  playTone(freq, 0.08, 'square', 0.05);
  setTimeout(() => playTone(freq * 1.5, 0.1, 'sine', 0.04), 50);
  // Milestone fanfare. playKill fires BEFORE the caller's state.combo++ (enemy
  // die → playKill, then combo++), so the milestone check uses combo + 1 — the
  // streak this kill produces. The sounded-set re-arms when the streak resets.
  if (state) celebrateComboMilestone(combo + 1);
  // Combo about to expire: a kill that barely saved the streak gets the wobble.
  if (state && state.combo > 0 && state.comboTimer < 0.25) playWobble();
}

// ── S2 combo milestones (10 / 25 / 50): 3-note C4-E4-G4 arpeggio, ~0.3s,
// scheduled like playWaveComplete. Sounds once per streak; the streak reset
// (state.combo back to 0) re-arms it. Does NOT touch state.comboMilestones —
// main.js owns the milestone rewards and would skip them if audio marked the
// set first.
const COMBO_MILESTONES = [10, 25, 50];
const _comboMilestonesSounded = new Set();
function celebrateComboMilestone(combo) {
  if ((state.combo || 0) === 0) _comboMilestonesSounded.clear();
  for (const m of COMBO_MILESTONES) {
    if (combo >= m && !_comboMilestonesSounded.has(m)) {
      _comboMilestonesSounded.add(m);
      playTone(261.63, 0.1, 'sine', 0.07);                 // C4
      setTimeout(() => playTone(329.63, 0.1, 'sine', 0.07), 100); // E4
      setTimeout(() => playTone(392.0, 0.15, 'sine', 0.07), 200); // G4
      break;
    }
  }
}

// Descending 150Hz wobble: carrier sweeps 150→90Hz over 0.2s while a second
// sine oscillator AMs the gain at 2Hz (peak ~0.04). Silent while suspended.
function playWobble() {
  try {
    if (audioSuspended) return;
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    initAudio();
    const now = audioCtx.currentTime;
    const carrier = audioCtx.createOscillator();
    const carrierGain = audioCtx.createGain();
    const am = audioCtx.createOscillator();
    const amGain = audioCtx.createGain();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(150, now);
    if (typeof carrier.frequency.exponentialRampToValueAtTime === 'function') {
      carrier.frequency.exponentialRampToValueAtTime(90, now + 0.2);
    } else {
      carrier.frequency.setValueAtTime(90, now + 0.2);
    }
    carrierGain.gain.setValueAtTime(0.02, now);
    carrierGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    am.type = 'sine';
    am.frequency.setValueAtTime(2, now);
    amGain.gain.setValueAtTime(0.02, now);
    carrier.connect(carrierGain);
    am.connect(amGain);
    amGain.connect(carrierGain.gain);
    carrierGain.connect(masterGain || audioCtx.destination);
    carrier.start(now);
    am.start(now);
    carrier.stop(now + 0.2);
    am.stop(now + 0.2);
    registerVoice(carrier, carrierGain);
    registerVoice(am, amGain);
  } catch (e) {}
}

function playDash() { playTone(300, 0.15, 'sawtooth', 0.03); playTone(150, 0.2, 'sine', 0.02); }
function playBossAppear() { playTone(110, 0.3, 'sawtooth', 0.08); setTimeout(() => playTone(220, 0.3, 'sawtooth', 0.06), 150); setTimeout(() => playTone(440, 0.4, 'sine', 0.05), 300); }
function playWave() { playTone(440, 0.1, 'sine', 0.04); setTimeout(() => playTone(660, 0.15, 'sine', 0.04), 80); }
function playGun() { playTone(950, 0.04, 'sawtooth', 0.04); playTone(450, 0.05, 'square', 0.03); }
function playPerfectDodge() { playTone(1200, 0.2, 'sine', 0.08); setTimeout(() => playTone(600, 0.3, 'sine', 0.06), 80); }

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

// ── Task D: missing SFX (hurt / blink / pickup / powerup / death) ──
function playHurt() {
  playTone(150, 0.12, 'sawtooth', 0.1);
  playTone(95, 0.18, 'square', 0.06);
}
function playBlink() {
  // quick whoosh: two descending tones — the second is delayed ~80ms so the
  // arrival lands after the cast telegraph (same playTone style as playJump).
  playTone(700, 0.08, 'sine', 0.04);
  setTimeout(() => playTone(350, 0.06, 'sine', 0.03), 80);
}
function playPickup() {
  playTone(660, 0.06, 'sine', 0.05);
  setTimeout(() => playTone(880, 0.09, 'sine', 0.04), 60);
}
function playPowerup() {
  playTone(523, 0.08, 'sine', 0.06);
  setTimeout(() => playTone(659, 0.08, 'sine', 0.06), 80);
  setTimeout(() => playTone(784, 0.12, 'sine', 0.06), 160);
}
function playDeath() {
  playTone(220, 0.25, 'sawtooth', 0.12);
  setTimeout(() => playTone(110, 0.5, 'sine', 0.12), 150);
  setTimeout(() => playTone(55, 0.8, 'sine', 0.1), 350);
}

// ── W2 expansion SFX (Task D) ──
// Single-oscillator frequency sweep with the same pooled/suspended/master-
// volume handling as playTone: early-return while suspended, resume a
// suspended context, route through masterGain, register with the voice pool.
// Falls back to a flat `to` tone when the context lacks
// exponentialRampToValueAtTime (test mocks) instead of crashing.
function playSweep(from, to, duration, type, volume) {
  try {
    if (audioSuspended) return;
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    initAudio();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(from, now);
    if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
      osc.frequency.exponentialRampToValueAtTime(to, now + duration);
    } else {
      osc.frequency.setValueAtTime(to, now + duration);
    }
    gain.gain.setValueAtTime(volume || 0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(masterGain || audioCtx.destination);
    osc.start();
    osc.stop(now + duration);
    registerVoice(osc, gain);
  } catch (e) { /* noop */ }
}

// W1 "!" Factorial Burst: windup rising sweep (~0.3s, matching the 0.35s
// windup). The burst impact itself reuses playExplosion() at fire time — no
// dedicated burst tone, so the explosion reads as the payoff. Silent while
// audio is suspended.
function playSpecial() {
  playSweep(120, 440, 0.3, 'sawtooth', 0.05);
}

// W2 "÷" Divide & Conquer throw: short descending blip.

// ── 2026-08-07 (game-improvement): per-stance signature SFX ──────────────
// Each operator stance now has its own fire tone instead of the shared
// playGun, so the six stances READ as six different weapons.

// ADD (+) — beam: crisp single report, bright fundamental.
function playStanceAdd() { playTone(880, 0.05, 'square', 0.045); playTone(1320, 0.03, 'sine', 0.03); }

// MULTIPLY (×) — 5-missile volley: quick rising chirp (volley feel).
function playStanceMultiply() { playTone(700, 0.04, 'sawtooth', 0.035); playTone(1050, 0.06, 'sine', 0.03); }

// SUBTRACT (−) — lifedrain pellets: hollow, slightly descending.
function playStanceSubtract() { playTone(520, 0.07, 'triangle', 0.04); playTone(390, 0.09, 'sine', 0.03); }

// ROOT (√) — black hole: deep low thump + long dark swell.
function playStanceRoot() { playTone(140, 0.22, 'sine', 0.06); playTone(70, 0.35, 'triangle', 0.04); }

// EQUALS (=) — parry bolt: bright ring, slightly delayed shimmer.
function playStanceEquals() { playTone(980, 0.06, 'square', 0.04); setTimeout(() => playTone(1470, 0.08, 'sine', 0.025), 60); }

function playDivide() {
  playSweep(600, 240, 0.1, 'sine', 0.05);
}

// Generic pickup tone for the 9 expansion powerups (distinct from
// playPickup's 2-note value pickup and playPowerup's 3-note buff arpeggio).
function playPowerupPickup() {
  playTone(660, 0.06, 'triangle', 0.05);
  setTimeout(() => playTone(990, 0.1, 'triangle', 0.045), 60);
}

// ── W3 event-wave stingers (Task D) ──
// playEventStart: rising fanfare when an event wave begins — a G3→G5 sweep
// with a G4→D6 echo 150ms later (~0.45s total, deliberately brighter than the
// W2 playSpecial windup). Built on playSweep, so it inherits the voice-pool /
// suspend / master-volume handling of every other SFX.
function playEventStart() {
  playSweep(196, 784, 0.4, 'sine', 0.05);
  setTimeout(() => playSweep(392, 1175, 0.3, 'sine', 0.05), 150);
}

// playEventEnd: soft closing tone when the event wave clears — a gentle
// A4→E4 pair, quiet and short so it reads as closure, not fanfare.
function playEventEnd() {
  playTone(440, 0.25, 'sine', 0.04);
  setTimeout(() => playTone(330, 0.3, 'sine', 0.03), 120);
}

// ── W4 meta-system SFX (Task D) ──
// playBuy: purchase confirm for the Exchange — a pleasant D5→A5 two-tone on
// triangle waves (distinct from playPickup's 660→880 and playPowerupPickup's
// 660→990 pairings so purchases read as a different event).
function playBuy() {
  playTone(587, 0.09, 'triangle', 0.07);
  setTimeout(() => playTone(880, 0.12, 'triangle', 0.06), 90);
}

// playSelect: theorem-slot toggle — a single short, dry square tick.
function playSelect() {
  playTone(1000, 0.03, 'square', 0.035);
}

// playGauntletStart: mode-start sting for the Boss Gauntlet — a tense
// two-step rising sawtooth sweep (150→300, then 300→600 130ms later),
// deliberately darker and faster than playSpecial's single windup sweep.
function playGauntletStart() {
  playSweep(150, 300, 0.15, 'sawtooth', 0.05);
  setTimeout(() => playSweep(300, 600, 0.2, 'sawtooth', 0.05), 130);
}

// playBestiaryComplete: completion fanfare for the fully-filled Warden's
// Index — a bright 5-note C5-E5-G5-C6-E6 arpeggio (one note past
// playWaveComplete, with a longer top note so it reads as a bigger payoff).
function playBestiaryComplete() {
  playTone(523, 0.12, 'sine', 0.06);
  setTimeout(() => playTone(659, 0.12, 'sine', 0.06), 80);
  setTimeout(() => playTone(784, 0.12, 'sine', 0.06), 160);
  setTimeout(() => playTone(1047, 0.18, 'sine', 0.06), 240);
  setTimeout(() => playTone(1319, 0.3, 'sine', 0.05), 320);
}

// ── W5 boss SFX (Task D) ──
// playZoneDetonate: ∫ ACCUMULATOR's integrate boom — a low, short thump
// (70Hz sine + 45Hz square layer, ~0.25s) that reads as a mass detonation of
// all accumulated zones, distinct from playExplosion's longer rumbling tail.
// Call at the moment the zones detonate (boss.js Task A).
function playZoneDetonate() {
  playTone(70, 0.25, 'sine', 0.14);
  playTone(45, 0.2, 'square', 0.08);
}

// playBossTick: n! GRANDFACTORIAL's growth tick — a short rising blip
// (400→700Hz sine over 0.08s, via playSweep) that reads as a counter
// increment, not a hit. Call on each factorialize tick (boss.js Task A).
function playBossTick() {
  playSweep(400, 700, 0.08, 'sine', 0.05);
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
  MUSIC.track2 = new Audio('music/Vector Bloom B.mp3');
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
  MUSIC.track1.volume = musicGain();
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

  // Desired track:
  //   track 1 for waves 1-7 outside boss fights,
  //   track 2 for waves 8+ AND for any boss fight (boss music crossfade).
  let desired;
  if (bossActive) {
    desired = 2;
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
    if (!toEl) { MUSIC.crossfading = false; return; }
    try {
      toEl.volume = 0;
      toEl.currentTime = 0;
      const pr = toEl.play();
      if (pr && typeof pr.catch === 'function') pr.catch(() => {});
    } catch (e) {
      // sync-throw-safe: some browsers throw NotAllowedError synchronously
      // from play(); a crossfade must never take the game loop down.
      MUSIC.crossfading = false;
    }
  }

  // Ramp volumes during crossfade
  if (MUSIC.crossfading) {
    MUSIC.crossfadeProgress += dt;
    const t = Math.min(MUSIC.crossfadeProgress / MUSIC.crossfadeDur, 1);
    const fromEl = MUSIC.crossfadeFrom === 1 ? MUSIC.track1 : MUSIC.track2;
    const toEl = MUSIC.crossfadeTo === 1 ? MUSIC.track1 : MUSIC.track2;
    if (!fromEl || !toEl) { MUSIC.crossfading = false; return; }
    fromEl.volume = musicGain() * (1 - t);
    toEl.volume = musicGain() * t;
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
    if (activeEl && activeEl.paused) {
      try {
        const pr = activeEl.play();
        if (pr && typeof pr.catch === 'function') pr.catch(() => {});
      } catch (e) { /* sync-throw-safe */ }
    }
  }
}

function setMusicVolume(v) {
  MUSIC.volume = Math.max(0, Math.min(1, v));
  if (!MUSIC.crossfading && MUSIC.activeTrack !== 0) {
    const el = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
    if (el) el.volume = musicGain();
  }
}

// Test-facing readout of the internal music state (used by audio.test.js to
// assert real crossfade behavior instead of no-throw smokes).
function getMusicDebug() {
  return {
    activeTrack: MUSIC.activeTrack,
    crossfading: MUSIC.crossfading,
    track1Volume: MUSIC.track1 ? MUSIC.track1.volume : null,
    track2Volume: MUSIC.track2 ? MUSIC.track2.volume : null,
  };
}

// Test-support reset (mirrors getMusicDebug): audio.test.js re-runs in shuffled
// order, and initMusic() guards on MUSIC.track1 — stale module state between
// tests made the music tests order-dependent. Never called in production.
function resetMusic() {
  MUSIC.track1 = null;
  MUSIC.track2 = null;
  MUSIC.activeTrack = 0;
  MUSIC.volume = 0.25;
  MUSIC.crossfading = false;
  MUSIC.crossfadeProgress = 0;
  MUSIC.crossfadeFrom = 0;
  MUSIC.crossfadeTo = 0;
}



// === data/lore.js ===
const BARKS = {
  normal:  '—counted.',
  fast:    'it was here a moment—',
  tank:    'so long holding that shape...',
  shooter: 'it never saw the column.',
  splitter:'there were two of us. or more.',
  factorial: 'it grows by its own hand.',
  amicable:  'the other one knows.',
  radix:     'the root holds.',
  lim:       'closer. closer.',
  phi:       'it will not stay wounded.',
  pi:        'the ring remembers itself.',
  canceller: 'nothing, on purpose.',
  summation: 'all of it, at once.',
  // W8 tier-2 expansion (Task A)
  inverse:    'a counter is an invitation.',
  denominator:'it waits for you to stop.',
  mirror:     'you were always its value.',
  modulus:    'touch it and it touches back.',
  matrix:     'nine of me, one of you.',
  zero:       'do not. do not. do not.',
  epsilon:    'it slips through everything.',
  vector:     'it turns around you.',
  plotter:    'it graphs where you have been.',
  tangent:    'it follows the other you.'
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
  25: '...the count breaks here.',
  30: 'it keeps what it touches. watch where it has been.',
  35: 'the digits never end. neither do i.',
  40: 'i multiply myself. hurry, while i am small.',
  45: 'you are not where you think you are.',
  50: 'every division leaves a remainder.',
  55: 'approach is not arrival.',
  60: 'there is nowhere left to stand.',
  65: 'every hit makes the next one worse.'
};

const BOSS_DEFEAT_LINES = {
  5:  '...the total is less now.',
  10: '...nothing. as it should be.',
  15: '...even we cannot divide ourselves forever.',
  20: '...a remainder. always.',
  25: '...some values were never meant to resolve.',
  30: '...the sum is finally closed.',
  35: '...a finite approximation.',
  40: '...it stopped multiplying.',
  45: '...the reflection holds no one.',
  50: '...nothing left over.',
  55: '...the limit was never a wall.',
  60: '...absence is complete.',
  65: '...power folds back on itself.'
};

const EPILOGUE_LINES = [
  'the ledger closes. the page is blank again.',
  'a footnote. nothing more.',
  'the anomaly was noted. it will be forgotten.',
  'wardens could not contain it. the court is silent.',
  'the columns shake. something has learned to count itself.',
  '...the book is open. and it will not close.'
];

const SHAKE_MAP = {
  normal: 1, fast: 0.5, tank: 2.5, shooter: 1.2, splitter: 1.5,
  fraction: 1.25, negative: 1.25, imaginary: 1.25, prime: 2.5,
  exponent: 1.5, infinity: 2.5, shield: 1.25, dasher: 1.5,
  bomber: 2, voidcaller: 1.5, explosive: 2, elite: 1.5,
  kMelee: 1.5, kRanged: 1.25,
  // W3 expansion (Task A)
  factorial: 1.5, amicable: 1.25, radix: 1.25, lim: 1.5,
  phi: 1.5, pi: 1.5, canceller: 1.75, summation: 2,
  // W8 tier-2 expansion (Task A)
  inverse: 1.5, denominator: 1.25, mirror: 1.5, modulus: 1.5,
  matrix: 2, zero: 1, epsilon: 1.25, vector: 1.25, plotter: 1.5,
  tangent: 1.5
};


// === data/enemies.js ===
const NUMBER_FONTS = [
  '"Times New Roman", serif',
  '"Georgia", serif',
  '"Palatino", serif',
  '"Cambria", serif',
  '"Lucida Bright", serif'
];

const MATH_SYMBOLS = ['∑', '∫', 'π', '√', '∞', 'Δ', 'θ', 'λ', 'φ', '∂', '∏', 'Σ', 'Ω', 'α', 'β', 'γ'];

// Per-type stat formulas used by the Enemy constructor:
//   hp   = value * hpMult + hpFlat
//   speed = speedMin + min(value * speedScale, speedCap)
//   size = sizeBase + min(value * sizeScale, sizeCap)
// Type-specific extras (shootInterval, dashTimerMin, …) are read by the
// constructor directly from each entry.
const ENEMY_TYPES = [
  { id: 'normal',     class: 'standard', weight: 0.25, hpMult: 2,   hpFlat: 5,  speedMin: 0.65, speedScale: 0.026,  speedCap: 1.95, sizeBase: 25, sizeScale: 0.5,  sizeCap: 30, dmgMult: 0.3 },
  { id: 'fast',       class: 'fodder',   weight: 0.15, hpMult: 1,   hpFlat: 2,  speedMin: 1.95, speedScale: 0.039,  speedCap: 2.6,  sizeBase: 20, sizeScale: 0.3,  sizeCap: 20, dmgMult: 0.25 },
  { id: 'tank',       class: 'standard', weight: 0.15, hpMult: 4,   hpFlat: 10, speedMin: 0.39, speedScale: 0.013,  speedCap: 1.04, sizeBase: 32, sizeScale: 0.6,  sizeCap: 40, dmgMult: 0.35 },
  { id: 'shooter',    class: 'standard', weight: 0.10, hpMult: 1.5, hpFlat: 3,  speedMin: 0.52, speedScale: 0.0195, speedCap: 1.04, sizeBase: 22, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, shootInterval: 1.0, shootIntervalRand: 1.0, preferredDistMin: 200, preferredDistRange: 100 },
  { id: 'splitter',   class: 'standard', weight: 0.08, hpMult: 1.5, hpFlat: 2,  speedMin: 0.78, speedScale: 0.026,  speedCap: 1.3,  sizeBase: 28, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, splitThreshold: 0.5, splitCount: 3 },
  { id: 'fraction',   class: 'standard', weight: 0.03, hpMult: 2,   hpFlat: 3,  speedMin: 0.65, speedScale: 0.0195, speedCap: 1.3,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, splitThreshold: 0.5, splitCount: 3 },
  { id: 'negative',   class: 'standard', weight: 0.05, hpMult: 2,   hpFlat: 5,  speedMin: 0,    speedScale: 0,       speedCap: 0,    sizeBase: 28, sizeScale: 0.5,  sizeCap: 30, dmgMult: 0.3, drainRadius: 80, drainRateMin: 0.5, drainRateScale: 0.02, drainRateCap: 2 },
  { id: 'imaginary',  class: 'standard', weight: 0.05, hpMult: 1.5, hpFlat: 3,  speedMin: 1.3,  speedScale: 0.026,  speedCap: 1.95, sizeBase: 22, sizeScale: 0.3,  sizeCap: 20, dmgMult: 0.3, phaseInterval: 0.9 },
  { id: 'prime',      class: 'standard', weight: 0.05, hpMult: 3,   hpFlat: 8,  speedMin: 0.52, speedScale: 0.0195, speedCap: 1.04, sizeBase: 30, sizeScale: 0.5,  sizeCap: 30, dmgMult: 0.35, comboRequired: 3 },
  { id: 'exponent',   class: 'standard', weight: 0.03, hpMult: 1.5, hpFlat: 3,  speedMin: 0.39, speedScale: 0.013,  speedCap: 0.78, sizeBase: 22, sizeScale: 0.3,  sizeCap: 20, dmgMult: 0.3, growthInterval: 4.0, growthFactor: 1.25 },
  { id: 'infinity',   class: 'standard', weight: 0.01, hpMult: 4,   hpFlat: 10, speedMin: 0.39, speedScale: 0.013,  speedCap: 0.78, sizeBase: 35, sizeScale: 0.5,  sizeCap: 35, dmgMult: 0.35 },
  { id: 'shield',     class: 'standard', weight: 0.10, hpMult: 3,   hpFlat: 8,  speedMin: 0.52, speedScale: 0.0195, speedCap: 1.3,  sizeBase: 28, sizeScale: 0.5,  sizeCap: 32, dmgMult: 0.3, shieldHpMin: 40, shieldHpScale: 2 },
  { id: 'dasher',     class: 'standard', weight: 0.10, hpMult: 2,   hpFlat: 4,  speedMin: 0.8,  speedScale: 0.025,  speedCap: 1.4,  sizeBase: 20, sizeScale: 0.4,  sizeCap: 24, dmgMult: 0.35, dashTimerMin: 3, dashTimerRand: 2, dashRange: 120 },
  { id: 'bomber',     class: 'standard', weight: 0.08, hpMult: 3,   hpFlat: 8,  speedMin: 0.3,  speedScale: 0.01,   speedCap: 0.6,  sizeBase: 26, sizeScale: 0.5,  sizeCap: 30, dmgMult: 0.35, bombTimerMin: 4, bombTimerRand: 2 },
  { id: 'voidcaller', class: 'elite',    weight: 0.05, hpMult: 4,   hpFlat: 12, speedMin: 0.5,  speedScale: 0.015,  speedCap: 0.9,  sizeBase: 28, sizeScale: 0.5,  sizeCap: 32, dmgMult: 0.4, voidTimerMin: 6, voidTimerRand: 2 },
  { id: 'explosive',  class: 'standard', weight: 0.05, hpMult: 1.2, hpFlat: 3,  speedMin: 1.04, speedScale: 0.0325, speedCap: 2.34, sizeBase: 24, sizeScale: 0.4,  sizeCap: 26, dmgMult: 0.4, fuseTimer: 2.5 },
  { id: 'elite',      class: 'elite',    weight: 0.05, hpMult: 8,   hpFlat: 25, speedMin: 0.91, speedScale: 0.026,  speedCap: 1.56, sizeBase: 36, sizeScale: 0.7,  sizeCap: 45, dmgMult: 0.5 },
  { id: 'kMelee',     class: 'fodder',   weight: 0.14, hpMult: 1.2, hpFlat: 4,  speedMin: 1.6,  speedScale: 0.03,   speedCap: 2.2,  sizeBase: 20, sizeScale: 0.3,  sizeCap: 22, dmgMult: 0.3, meleeCooldown: 0.8 },
  { id: 'kRanged',    class: 'standard', weight: 0.12, hpMult: 1.8, hpFlat: 3,  speedMin: 0.6,  speedScale: 0.018,  speedCap: 1.0,  sizeBase: 22, sizeScale: 0.4,  sizeCap: 25, dmgMult: 0.3, shootInterval: 1.0, shootIntervalRand: 1.0, preferredDistMin: 220, preferredDistRange: 120 },
  // ---- W3 expansion (Task A): 8 new types ----
  // n! Factorial — value ×= tick every 2.5s (1→2→3→…), HP refills, grows.
  { id: 'factorial',  class: 'standard', weight: 0.3, hpMult: 1.4, hpFlat: 5,  speedMin: 0.35, speedScale: 0.01,   speedCap: 0.7,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3, growthInterval: 2.5 },
  // Amicable pair 220/284 — mirrored orbit, half-mirrored damage, grief.
  { id: 'amicable',   class: 'standard', weight: 0.28, hpMult: 2.5, hpFlat: 6,  speedMin: 0.6,  speedScale: 0.02,   speedCap: 1.2,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3 },
  // √ Radix — per-hit damage shaped to max(1, floor(√dmg)); weak contact.
  { id: 'radix',      class: 'standard', weight: 0.26, hpMult: 1.6, hpFlat: 5,  speedMin: 0.5,  speedScale: 0.015,  speedCap: 1.0,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 26, dmgMult: 0.3 },
  // lim Converger — homing shots that converge; any damage resets.
  { id: 'lim',        class: 'standard', weight: 0.22, hpMult: 1.8, hpFlat: 5,  speedMin: 0.7,  speedScale: 0.02,   speedCap: 1.3,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3, limInterval: 2.2 },
  // φ Phi — regens while unhit; any hit pauses regen 3s.
  { id: 'phi',        class: 'standard', weight: 0.18, hpMult: 3,   hpFlat: 8,  speedMin: 0.4,  speedScale: 0.012,  speedCap: 0.8,  sizeBase: 26, sizeScale: 0.45, sizeCap: 30, dmgMult: 0.3 },
  // π Ring-Emitter — expanding shockwave rings, up to 3 alive.
  { id: 'pi',         class: 'standard', weight: 0.18, hpMult: 1.2, hpFlat: 4,  speedMin: 0.4,  speedScale: 0.012,  speedCap: 0.8,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3, ringInterval: 3.0, ringTelegraph: 0.4, ringLife: 2.3, ringStartR: 40, ringMaxR: 500, ringMaxAlive: 3 },
  // ∅ Canceller — death pulse cuts 30% HP from nearby enemies into payout.
  { id: 'canceller',  class: 'standard', weight: 0.24, hpMult: 1.5, hpFlat: 3,  speedMin: 0.5,  speedScale: 0.015,  speedCap: 1.0,  sizeBase: 26, sizeScale: 0.4,  sizeCap: 30, dmgMult: 0.3, pulseRadius: 130, pulseCut: 0.3 },
  // Σ Summation — every 5s absorbs the nearest non-Σ enemy; interruptible.
  { id: 'summation',  class: 'standard', weight: 0.22, hpMult: 2,   hpFlat: 4,  speedMin: 0.45, speedScale: 0.013,  speedCap: 0.9,  sizeBase: 26, sizeScale: 0.45, sizeCap: 32, dmgMult: 0.3, absorbInterval: 5.0, absorbWindup: 1.0, absorbRange: 300 },
  // ---- W8 tier-2 expansion (Task A): 10 new types ----
  // f⁻¹ Inverse — a perfect-dodge COUNTER landing on it fires a 1.5× shockwave
  // back at the player (takeDamage source 'counter'); the counter still kills.
  { id: 'inverse',    class: 'standard', weight: 0.28, hpMult: 2,   hpFlat: 5,  speedMin: 0.55, speedScale: 0.018,  speedCap: 1.1,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3 },
  // p/q Denominator — the player standing still 1.5s → +200% speed, +50% dmg,
  // and one fodder spawn; moving clears the buff.
  { id: 'denominator',class: 'standard', weight: 0.26, hpMult: 2,   hpFlat: 5,  speedMin: 0.5,  speedScale: 0.016,  speedCap: 1.0,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3 },
  // e Mirror — every 6s (state.gameTime boundary) its value copies the
  // player's effective value; HP/damage re-scale from value.
  { id: 'mirror',     class: 'standard', weight: 0.16, hpMult: 2,   hpFlat: 6,  speedMin: 0.5,  speedScale: 0.016,  speedCap: 1.0,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3 },
  // |x| Modulus — 30% melee reflect within 90px (Task B branch).
  { id: 'modulus',    class: 'standard', weight: 0.16, hpMult: 2,   hpFlat: 5,  speedMin: 0.5,  speedScale: 0.016,  speedCap: 1.0,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 28, dmgMult: 0.3, reflectChance: 0.3, reflectRadius: 90 },
  // 3×3 Matrix — one entity, 9 shared-HP hitboxes; 3+ cells in 0.8s → ×3 (Task B).
  { id: 'matrix',     class: 'standard', weight: 0.14, hpMult: 2.5, hpFlat: 8,  speedMin: 0.4,  speedScale: 0.013,  speedCap: 0.8,  sizeBase: 36, sizeScale: 0.5,  sizeCap: 45, dmgMult: 0.3, matrixCells: 9, determinantWindow: 0.8 },
  // 0 Zero — HP 1, inert; killing it curses your next 3 attacks −50% (Task B).
  { id: 'zero',       class: 'fodder',   weight: 0.12, hpMult: 0.1, hpFlat: 1,  speedMin: 0,    speedScale: 0,       speedCap: 0,    sizeBase: 18, sizeScale: 0.2,  sizeCap: 18, dmgMult: 0.1, curseCount: 3, curseMult: 0.5 },
  // ε Epsilon — contact pierces phaseIntangible (first deliberate phasing
  // exception, Task C branch).
  { id: 'epsilon',    class: 'standard', weight: 0.18, hpMult: 1.2, hpFlat: 3,  speedMin: 0.78, speedScale: 0.026,  speedCap: 1.56, sizeBase: 20, sizeScale: 0.3,  sizeCap: 22, dmgMult: 0.3, piercePhase: true },
  // î Vector — orbits the player at 140px, fires tangential shots (Task C).
  { id: 'vector',     class: 'standard', weight: 0.18, hpMult: 1.6, hpFlat: 4,  speedMin: 0.5,  speedScale: 0.016,  speedCap: 1.0,  sizeBase: 22, sizeScale: 0.35, sizeCap: 24, dmgMult: 0.3, orbitRadius: 140, shootInterval: 1.6, shootIntervalRand: 0.8 },
  // f(x) Plotter — sine-path movement + mobile hazard trail (Task C).
  { id: 'plotter',    class: 'standard', weight: 0.14, hpMult: 1.8, hpFlat: 5,  speedMin: 0.45, speedScale: 0.015,  speedCap: 0.9,  sizeBase: 24, sizeScale: 0.4,  sizeCap: 26, dmgMult: 0.3, plotAmplitude: 90, plotFrequency: 1.4, plotTrailLife: 2.5 },
  // Tangent — homes on Half's clone (escort pressure); falls back to the
  // player when no clone is alive (Task C).
  { id: 'tangent',    class: 'standard', weight: 0.12, hpMult: 1.6, hpFlat: 4,  speedMin: 0.78, speedScale: 0.026,  speedCap: 1.56, sizeBase: 22, sizeScale: 0.35, sizeCap: 24, dmgMult: 0.3 }
];

const ANOMALY_MODIFIERS = ['recursive', 'irrational', 'complex', 'primeTouched'];

// Wave at which each enemy type first becomes spawnable (read by pickEnemyType).
const ENEMY_UNLOCK_WAVE = {
  shield: 3, explosive: 3,
  fraction: 5, dasher: 5, negative: 8, bomber: 6, imaginary: 10,
  prime: 12, voidcaller: 8, exponent: 15, infinity: 20,
  // W3 expansion (Task A)
  factorial: 13, amicable: 14, radix: 14, lim: 15, phi: 15,
  pi: 16, canceller: 16, summation: 17,
  // W8 tier-2 expansion (Task A) — spread across the 10-50 band
  inverse: 12, denominator: 14, mirror: 16, modulus: 18, matrix: 20,
  zero: 22, epsilon: 26, vector: 30, plotter: 36, tangent: 42
};


// === data/characters.js ===

const CHARACTERS = {
  '0':  { symbol: '0',  name: 'Zero',          desc: 'The void. Standard start, balanced growth.',                   absorbMult: 1,    startValue: 0,  unlock: 'always' },
  '1':  { symbol: '1',  name: 'One',           desc: 'Head start (value 10), but absorbs 50% slower.',                absorbMult: 0.5,  startValue: 10, unlock: 'wave5' },
  '-1': { symbol: '\u22121', name: 'Negative One',  desc: '2\u00d7 damage, but damage reduces value instead of HP.',            absorbMult: 1,    startValue: 0,  unlock: 'wave10', doubleDmg: true, valueHp: true },
  'h':  { symbol: '\u00bd',  name: 'Half',          desc: 'A clone mirrors your moves with delay. Both must survive.',      absorbMult: 1,    startValue: 0,  unlock: 'wave20', clone: true },
  'i':  { symbol: 'i',  name: 'Imaginary',     desc: 'Phases solid/intangible; dash grants extended pass-through.',   absorbMult: 1,    startValue: 0,  unlock: 'allFragments', phasing: true },
  'inf': { symbol: '\u221e', name: 'Infinity',       desc: 'Combo never fully decays; damage scales 1% per combo (cap 50).', absorbMult: 0.9,  startValue: 0,  unlock: 'wave25', eternalCombo: true, maxHp: 80 },
  'fact': { symbol: 'F!', name: 'Factorial',     desc: 'Kills stack 1!/2!/3!/4! (1\u00d7/2\u00d7/6\u00d7/24\u00d7 damage); stacks reset on hurt or 2s idle.', absorbMult: 1.1, startValue: 0,  unlock: 'wave20', factorial: true },
  // Wave 7 roster (Task A owns these entries; B/C mechanics gate on the flags below)
  'root': { symbol: '\u221a2', name: 'Radical',    desc: 'Hits on the SAME enemy ramp \u00d71.414 each (cap \u00d74); any other target or 0.8s idle resets. Base \u00d70.75.', absorbMult: 1,    startValue: 0,  unlock: 'wave10', rootRamp: true },
  'pi':   { symbol: '\u03c0', name: 'Pi',          desc: 'A rotating circumference arc (2 rev/s) deals 10+0.15eff per enemy swept; sword \u00d70.85 with 20% step-lock.', absorbMult: 0.6,  startValue: 0,  unlock: 'wave15', piWheel: true },
  'intg': { symbol: '\u2124', name: 'Integers',    desc: 'Every 3rd hit on an enemy bursts a 110px AoE (0.25\u00d7 maxHp, cap 60+0.4eff); base \u00d70.9.', absorbMult: 1,    startValue: 0,  unlock: 'wave15', intgMod3: true },
  'euler': { symbol: 'e', name: 'Euler',          desc: 'Value compounds ~1.718%/s (e/100); absorbs 40% slower.', absorbMult: 0.6, startValue: 0,  unlock: 'wave15', compound: true },
  'phi':  { symbol: '\u03c6', name: 'Phi',        desc: 'Heals 38.2% of damage dealt; 137.5\u00b0 golden-angle sword arcs. 70 max HP.', absorbMult: 1, startValue: 0, unlock: 'wave20', maxHp: 70, lifestealPct: 0.382, goldenArc: true },
  'nan':  { symbol: '0\u0338', name: 'NaN',       desc: 'Chaos: damage \u00d7rng(0.4\u20131.8), absorb \u00d7rng(0.5\u20131.5), cooldowns \u00d7rng(0.7\u20131.3).', absorbMult: 1,    startValue: 0,  unlock: 'wave20', chaos: true }
};

function isCharacterUnlocked(id) {
  if (id === '0') return true;
  const ch = CHARACTERS[id];
  if (!ch) return false;
  if (ch.unlock === 'always') return true;
  if (ch.unlock === 'wave5') return state.bestWave >= 5;
  if (ch.unlock === 'wave10') return state.bestWave >= 10;
  if (ch.unlock === 'wave15') return state.bestWave >= 15;
  if (ch.unlock === 'wave20') return state.bestWave >= 20;
  if (ch.unlock === 'wave25') return state.bestWave >= 25;
  if (ch.unlock === 'allFragments') {
    let collected = [];
    try {
      collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
    } catch (e) { /* privacy mode / corrupt data: fall back to empty */ }
    return collected.length >= 20;
  }
  return false;
}


// === data/operators.js ===
// data/operators.js — the six math-symbol weapon stances (OPERATORS).
//
// Noita-style data model: every stance is a pure data delta on the shared gun
// pipeline (katana-player.js fireChargedPistol dispatch) + the sword arc
// table. The ARRAY ORDER is the UI/stability contract — the HUD stance
// indicator (ui.js), the swap cycle (katana-player.js swapOperator) and the
// wave unlocks (wave.js) all rely on it staying stable across builds.
// getOperator(id) is the safe lookup (returns undefined for unknown ids).
//
// Fields: { id, symbol, name, desc, gunType, spellsPerCast, spreadDeg,
//           castDelayS, rechargeS, dmgMult, swordArcDeg, unlockWave,
//           weaponDesc }
//   gunType:  beam | missiles | pellets | blackhole | missile | homing
//   dmgMult:  fraction of the base pistol damage per projectile
//             (base = PISTOL_DMG + 0.3 * effectiveValue; tier ×1/×2/×4 on top)
//   rechargeS: per-shot cooldown (chaos-cooldown wrapped for the NaN char)
//   swordArcDeg: step-1/2 arc; step 3 = min(swordArcDeg + 120, 230)
//
// ── DPS CONTRACT (2026-08-06 review renormalization) ──
// Sustained single-target DPS of every damage stance must land within ±15% of
// the base pistol (14 dmg / 0.18s = 77.8 dps, ratio 1.0). The contract is
// measured as the sustained VOLLEY CEILING, normalized to one pistol shot
// (0.18s):
//     ratio = dmgMult * spellsPerCast / rechargeS * 0.18
// (divide adds its fragment factor: dmgMult * (1 + 3*0.4); root is EXCLUDED —
// it is AoE/CC utility, not a single-target damage stance).
//   add     : 1.0 × 1        / 0.18 × 0.18 = 1.00  (pistol identity)
//   multiply: 0.6 × 5        / 0.55 × 0.18 = 0.98  (homing volley)
//   subtract: 0.6 × 5        / 0.50 × 0.18 = 1.08  (spread misses ≈ 0.9)
//   divide  : 1.5 × (1+3·0.4)/ 0.60 × 0.18 = 0.99  (missile + fragments)
//   equals  : 2.5 × 1        / 0.50 × 0.18 = 0.90  (homing; parry = defense)
//   root    : EXCLUDED (AoE/CC utility well; tick 10 dmg / 0.5s per enemy)
const OPERATORS = [
  { id: 'add',      symbol: '+', name: 'Adder',      desc: 'Precise beam, wide slash, knockback',             gunType: 'beam',      spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.18, dmgMult: 1.0,  swordArcDeg: 110, unlockWave: 1,  weaponDesc: 'Precise beam' },
  { id: 'multiply', symbol: '×', name: 'Multiplier', desc: 'Volley of homing missiles',                       gunType: 'missiles',   spellsPerCast: 5, spreadDeg: 8,   castDelayS: 0, rechargeS: 0.55, dmgMult: 0.6,  swordArcDeg: 60,  unlockWave: 3,  weaponDesc: '5 homing missiles' },
  { id: 'subtract', symbol: '−', name: 'Subtractor', desc: 'Lifedrain scatter shot',                          gunType: 'pellets',    spellsPerCast: 5, spreadDeg: 5.7, castDelayS: 0, rechargeS: 0.50, dmgMult: 0.6,  swordArcDeg: 40,  unlockWave: 6,  weaponDesc: 'Lifedrain scatter' },
  { id: 'root',     symbol: '√', name: 'Radix',      desc: 'Gravity well at the aim point',                   gunType: 'blackhole',  spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 6.0,  dmgMult: 1.0,  swordArcDeg: 50,  unlockWave: 9,  weaponDesc: 'Gravity well' },
  // ÷ Divider: dmgMult 1.5 × the base pistol (value-scaled) — a deliberate
  // deviation from the legacy flat-10 missile (superseded by the DPS
  // contract above: 1.5 × (1 + 3·0.4) / 0.6 × 0.18 = 0.99).
  { id: 'divide',   symbol: '÷', name: 'Divider',    desc: 'Explosive missile that splits',                   gunType: 'missile',    spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.60, dmgMult: 1.5,  swordArcDeg: 50,  unlockWave: 12, weaponDesc: 'Explosive split' },
  { id: 'equals',   symbol: '=', name: 'Equalizer',  desc: 'Parry window on sword, fast heavy homing bolt',   gunType: 'homing',     spellsPerCast: 1, spreadDeg: 0,   castDelayS: 0, rechargeS: 0.50, dmgMult: 2.5,  swordArcDeg: 40,  unlockWave: 15, weaponDesc: 'Parry + homing bolt' },
];

function getOperator(id) {
  return OPERATORS.find((op) => op.id === id);
}


// === data/keys.js ===
const DEFAULT_KEYS = {
  moveUp: ['w', 'arrowup'],
  moveDown: ['s', 'arrowdown'],
  moveLeft: ['a', 'arrowleft'],
  moveRight: ['d', 'arrowright'],
  gun: ['mouse1'],
  sword: ['mouse3', 'mouse2'],
  dash: ['shift'],
  blink: [' '],
  special: ['q'],
  divide: ['f'],
  reel: ['r'],
  swap: ['tab'],
  swapBack: ['e'],
};

const KEY_LABELS = {
  moveUp: 'Move Up',
  moveDown: 'Move Down',
  moveLeft: 'Move Left',
  moveRight: 'Move Right',
  gun: 'Shoot (Gun)',
  sword: 'Attack (Sword)',
  dash: 'Dash',
  blink: 'Blink (Teleport)',
  special: 'Special (! Burst)',
  divide: 'Divide (\u00f7 Shot)',
  reel: 'Reel (\u221a Pull)',
  swap: 'Swap Stance (Operator)',
  swapBack: 'Swap Stance Back',
};


// === data/shop.js ===
// data/shop.js — THE EXCHANGE: persistent meta unlocks bought with digits.
//
// Style mirrors data/characters.js: plain data + pure helpers, no runtime
// state. `effect` is a short human-readable description of the persistence
// flag each item sets; purchase logic (ui.js Task C + main.js Task E) keys
// off `item.id` and `item.price`, and writes the guarded nz_* flag.

const SHOP_ITEMS = [
  {
    id: 'borrowedZero',
    name: 'Borrowed Zero',
    desc: "Start runs with +10 value on character 0.",
    price: 150,
    effect: "one-time: +10 start value on character '0' (nz_borrowedZero flag)"
  },
  {
    id: 'pocketTheorem',
    name: 'Pocket Theorem',
    desc: 'Unlock a 4th theorem slot for pre-run mutators.',
    price: 100,
    effect: "unlock a 4th theorem slot (nz_pocketTheorem flag)"
  },
  {
    id: 'epitaph',
    name: 'Epitaph',
    desc: 'Set a custom game-over line shown under the epilogue.',
    price: 25,
    effect: 'custom game-over line (nz_epitaph string)'
  }
];

// computeDigits(state, won) — run currency earned at the epilogue.
//
//   digits = floor(sqrt(max(0, value))) + wave*2 + bossesDefeated*5  (+25 if won)
//
// - value source is robust: `state.player?.value` when a player exists,
//   falling back to `state.value`, then 0 (player may be null in some call
//   paths). Negative values are clamped to 0 before the sqrt.
// - `won` (boolean, default false): pass true when the run was a win at
//   wave >= 25 (main.js showEpilogue passes `state.wave >= 25`; endless
//   wins past 25 also count). Adds a flat +25 bonus.
// - Result is clamped to a minimum of 0.
// - PURE: reads state, returns a number, no side effects, no RNG.
function computeDigits(state, won = false) {
  const value = state?.player?.value ?? state?.value ?? 0;
  const base = Math.floor(Math.sqrt(Math.max(0, value)));
  const wavePart = (state?.wave ?? 0) * 2;
  const bossPart = (state?.bossesDefeated ?? 0) * 5;
  const winBonus = won ? 25 : 0;
  return Math.max(0, base + wavePart + bossPart + winBonus);
}


// === data/theorems.js ===
// data/theorems.js — the ten pre-run mutators (THEOREMS).
//
// Each theorem is a cursed run rule with a +15% score multiplier (they stack
// multiplicatively; three toggled ≈ ×1.52). The ARRAY ORDER is the pick
// order — the UI (Task C) and the daily/weekly derivations (Task E) rely on
// it staying stable across builds.
//
// Runtime contract: the effects live enemy-side and read state.theorems
// (array of active ids, set by Task E) — an empty array means identity:
//   primeDirective → pickEnemyType forces the 'prime' pool (enemy-utils.js)
//   gravityWells   → gravity-well spawns 1.5-2.5s instead of 5-7s (hazards.js)
//   valueEqualsHp  → damage reduces value instead of HP (main.js initGame)
//   binaryWorld    → spawned enemy values snap to powers of 2 (wave.js)
//   fibonacciHorde → wave enemy counts follow the Fibonacci sequence (main.js)
//   noRest         → restDuration 0; waves chain instantly (wave.js)
//   underflow      → kills always drop a value pickup (enemy.js)
//   recursion      → every enemy carries the 'recursive' anomaly (enemy.js)
//   zeroPickups    → pickup/powerup drops suppressed; enemies +10% hp
//                    (enemy.js + enemy-utils.js getHpMult)
//   division       → splitter/fraction splitCount +1 (enemy.js)
const THEOREMS = [
  { id: 'primeDirective', name: 'Prime Directive',   desc: 'All enemies are prime. Combo discipline is law.',        scoreMult: 0.15 },
  { id: 'gravityWells',   name: 'Gravity Wells Everywhere', desc: 'The floor opens beneath you far more often.',    scoreMult: 0.15 },
  { id: 'valueEqualsHp',  name: 'Value Equals HP',   desc: 'Damage strikes your value, not your body.',              scoreMult: 0.15 },
  { id: 'binaryWorld',    name: 'Binary World',      desc: 'All enemy values snap to powers of two.',                scoreMult: 0.15 },
  { id: 'fibonacciHorde', name: 'Fibonacci Horde',   desc: 'Waves swell in Fibonacci numbers, 1 1 2 3 5 8...',       scoreMult: 0.15 },
  { id: 'noRest',         name: 'No Rest',           desc: 'The ledger grants no breath between waves.',             scoreMult: 0.15 },
  { id: 'underflow',      name: 'Underflow',         desc: 'Kills always drop their value instead of pickups.',      scoreMult: 0.15 },
  { id: 'recursion',      name: 'Recursion',         desc: 'Every kill re-enters itself.',                           scoreMult: 0.15 },
  { id: 'zeroPickups',    name: 'Zero Pickups',      desc: 'No pickups or powerups drop. Enemies are +10% harder.',  scoreMult: 0.15 },
  { id: 'division',       name: 'Division',          desc: 'Splitters divide one extra generation.',                 scoreMult: 0.15 }
];

// Convenience lookup by id (UI, tests, Task E derivations).
function getTheorem(id) {
  return THEOREMS.find((t) => t.id === id) || null;
}

// Stacked score multiplier: product of (1 + scoreMult) per active theorem id.
// Pure — reads only its arguments, so the epilogue can compute the run's
// final multiplier without touching state (Task E calls this at the
// high-score write; the HUD shows the active set via Task C).
function theoremMult(ids) {
  let m = 1;
  for (const id of ids || []) {
    const t = THEOREMS.find((x) => x.id === id);
    if (t) m *= 1 + t.scoreMult;
  }
  return m;
}


// === data/achievements.js ===
// ACHIEVEMENTS — single source of truth for the unlockable trophy set.
// MED-2 (FlowAudit 2026-08-11): ui.js renderAchievements hand-rolled a
// 17-item copy that omitted ledgerComplete while main.js's runtime set had
// 18 — the ACHIEVEMENTS screen could never show 18/18. Both files now import
// THIS list. The `check` closures are runtime-only (read state / storage),
// so the module is safe to concatenate anywhere after state.js + enemies.js
// in build.js ORDER.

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
  { id: 'charHalf',    name: 'Double Trouble',  desc: 'Reach wave 10 as ½ (Half)',                 check: () => state.selectedChar === 'h' && state.wave >= 10 },
  { id: 'charImag',    name: 'Imaginary Friend',desc: 'Reach wave 10 as i (Imaginary)',            check: () => state.selectedChar === 'i' && state.wave >= 10 },
  { id: 'charNeg',     name: 'Negative Thinking',desc: 'Reach wave 10 as −1 (Negative One)',       check: () => state.selectedChar === '-1' && state.wave >= 10 },
  // W4 (Task E): the Warden's Index — every enemy type killed at least once
  // (kills persist across runs via nz_bestiary; state.bestiary is loaded in
  // initGame and never reset). The completion fanfare fires in the bestiary
  // kill hook (playBestiaryComplete) — checkAchievements only owns the
  // roster unlock + trophy banner.
  { id: 'ledgerComplete', name: 'Ledger Complete', desc: 'Fill every entry in the Warden\'s Index (' + ENEMY_TYPES.length + ' types)', check: () => {
    const b = state.bestiary || {};
    const types = Object.keys(b);
    return types.length >= ENEMY_TYPES.length && types.every(id => b[id] && b[id].kills > 0);
  } },
];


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

// Hard budget mirror of main.js's PARTICLE_CAP (keep in sync). Named differently
// clips its glyph count against the live particle array so kill bursts can
// never blow the pool past the cap.
const PARTICLE_CAP_MIRROR = 800;

class NumberCascade {
  // P1 kill cascade: `count` DigitGlyph-style number glyphs burst from the
  // kill point, each showing the full value. The FIRST glyph is largest and
  // holds position for 0.06s before releasing. Consumed by Task B on kill.
  constructor(x, y, value, color) {
    this.x = x; this.y = y;
    this.value = value;
    this.color = color || '#222';
    this.alive = true;
    let count = clamp(Math.floor(value / 8), 3, 14);
    if (state.accessibilityMode) count = Math.max(1, Math.floor(count * 0.4));
    const budget = Math.max(0, PARTICLE_CAP_MIRROR - state.particles.length);
    count = Math.max(1, Math.min(count, budget));
    this.glyphs = [];
    for (let i = 0; i < count; i++) {
      const isFirst = i === 0;
      const vy = isFirst ? -1 : -rand(2, 6);
      const vx = (rng() < 0.5 ? -1 : 1) * rand(0.5, 2);
      const life = rand(0.5, 0.9);
      this.glyphs.push({
        x, y,
        vx, vy,
        size: 24 * (isFirst ? 1.3 : rand(0.6, 1.3)),
        rotation: rand(-0.3, 0.3),
        rotSpeed: rand(-0.3, 0.3),
        gravity: 0.02,
        life, maxLife: life,
        hold: isFirst ? 0.06 : 0,
      });
    }
  }
  update(dt) {
    let any = false;
    for (const g of this.glyphs) {
      if (g.life <= 0) continue;
      any = true;
      if (g.hold > 0) {
        g.hold -= dt;
      } else {
        g.x += g.vx * dt * 60;
        g.y += g.vy * dt * 60;
        g.vy += g.gravity * dt * 60;
        g.size *= Math.pow(0.95, dt * 60);
        g.rotation += g.rotSpeed * dt;
      }
      g.life -= dt;
    }
    if (!any) this.alive = false;
  }
  draw(ctxOverride) {
    const g = ctxOverride || ctx;
    for (const glyph of this.glyphs) {
      const alpha = clamp(glyph.life / glyph.maxLife, 0, 1);
      g.save();
      g.translate(glyph.x, glyph.y);
      g.rotate(glyph.rotation);
      g.globalAlpha = alpha;
      g.fillStyle = this.color;
      g.font = `bold ${glyph.size * (state.textScale || 1)}px "Times New Roman", serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(this.value), 0, 0);
      g.restore();
      g.globalAlpha = 1;
    }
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
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    const dx = this.target.x - this.x;
    const dy = this.target.y - this.y;
    const d = Math.hypot(dx, dy);
    if (d > 1) {
      const speed = rand(4, 8);
      // Add perpendicular spiral component
      const perpX = -dy / d;
      const perpY = dx / d;
      const spiralStr = Math.min(d * 0.08, 3);
      this.x += ((dx / d) * speed + perpX * spiralStr) * dt * 60;
      this.y += ((dy / d) * speed + perpY * spiralStr) * dt * 60;
    }
    this.size *= 0.97;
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
  // Animated sweep: the crescent traces its arc (center `angle`, sweep `arc`)
  // from one edge to the other over `duration`, fading out. `opts.reverse`
  // mirrors the sweep around the arc center (used for the step-2 whip-back:
  // the trail starts at the far edge and sweeps back down).
  constructor(x, y, angle, radius, arc, color, duration, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.radius = radius;
    this.arc = arc;
    this.color = color || '#d4a017';
    this.life = duration || 0.35;
    this.maxLife = this.life;
    this.alive = true;
    this.reverse = !!opts.reverse;
    this.startAngle = this.reverse ? angle + arc / 2 : angle - arc / 2;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const progress = clamp(1 - this.life / this.maxLife, 0, 1);
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    const endAngle = this.reverse
      ? this.startAngle - this.arc * progress
      : this.startAngle + this.arc * progress;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.globalAlpha = alpha;
    // Outer glow
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, this.startAngle, endAngle);
    ctx.lineWidth = 14 * alpha + 2;
    ctx.strokeStyle = this.color;
    ctx.shadowBlur = 18;
    ctx.shadowColor = this.color;
    ctx.globalAlpha = alpha * 0.35;
    ctx.stroke();
    // Inner core
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, this.startAngle, endAngle);
    ctx.lineWidth = 3 * alpha;
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = alpha * 0.8;
    ctx.shadowBlur = 0;
    ctx.stroke();
    // Blade tip riding the sweep
    if (progress > 0.02) {
      const tx = Math.cos(endAngle) * this.radius;
      const ty = Math.sin(endAngle) * this.radius;
      ctx.beginPath();
      ctx.arc(tx, ty, 2.5 + 4 * alpha, 0, Math.PI * 2);
      ctx.fillStyle = this.color;
      ctx.globalAlpha = alpha;
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

class HitSpark {
  // Damage-scaled impact burst: bigger, brighter, faster with more damage.
  constructor(x, y, dmg, color, scale) {
    this.x = x; this.y = y;
    this.color = color || '#d4a017';
    this.scale = scale || 1;
    this.life = 0.25; this.maxLife = 0.25; this.alive = true;
    const size = (5 + Math.min(dmg, 60) * 0.12) * this.scale;
    const count = Math.min(6 + Math.floor(dmg / 10), 10);
    const speed = (50 + Math.min(dmg * 2.5, 140)) * this.scale;
    this.parts = [];
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(0.5, 1) * speed;
      this.parts.push({
        x, y,
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        sz: rand(1.5, size),
        c: rng() < 0.5 ? this.color : '#fff',
      });
    }
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    for (const p of this.parts) {
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      p.vx *= Math.pow(0.94, dt * 60);
      p.vy *= Math.pow(0.94, dt * 60);
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const p of this.parts) {
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x - p.sz / 2, p.y - p.sz / 2, p.sz, p.sz);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

class LaserTracer {
  constructor(x1, y1, x2, y2, color, width) {
    this.x1 = x1; this.y1 = y1; this.x2 = x2; this.y2 = y2;
    this.color = color || '#d4a017';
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
    this._slot = 0;
    this._offsetX = 0;
    if (state && state.floatingTexts) {
      const SLOT_STAGGER = 12;
      const MAX_SLOTS = 6;
      const CLUSTER_RADIUS = 40;
      // Only the most recent texts matter for staggering — scan the tail so
      // slot assignment stays O(1) even with hundreds of live texts.
      const recent = state.floatingTexts.length > 24 ? state.floatingTexts.slice(-24) : state.floatingTexts;
      const taken = new Set();
      for (const other of recent) {
        if (!other.alive || typeof other._slot !== 'number') continue;
        if (Math.abs(other.x - x) > CLUSTER_RADIUS || Math.abs(other.y - y) > CLUSTER_RADIUS) continue;
        taken.add(other._slot);
      }
      let slot = 0;
      while (taken.has(slot) && slot < MAX_SLOTS - 1) slot++;
      this._slot = slot;
      const side = slot % 2 === 0 ? 1 : -1;
      this._offsetX = side * ((slot + 1) >> 1) * SLOT_STAGGER;
    }
  }
  update(dt) {
    if (this.target) {
      // Bounded pull toward the target: ~60px/s constant drift instead of the
      // old 8%-of-remaining-distance-per-frame exponential, which streaked
      // texts across the whole screen. Text now fades near the corpse.
      const dx = this.target.x - this.x;
      const dy = this.target.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d > 1) {
        const pull = Math.min(60 * dt, d);
        this.x += (dx / d) * pull;
        this.y += (dy / d) * pull;
      }
      this.size = Math.max(4, this.size - 0.15 * dt * 60);
    } else {
      this.y += this.vy * dt * 60;
      this.vy *= Math.pow(0.92, dt * 60);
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

    if (this._offsetX !== 0) {
      ctx.translate(this._offsetX, 0);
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
    this.rotation += this.rotSpeed * dt * 60;
    this.floatDir += 0.001 * dt * 60;
    this.x += Math.cos(this.floatDir) * this.floatSpeed * dt * 60;
    this.y += Math.sin(this.floatDir) * this.floatSpeed * dt * 60;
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
    this.color = color || '#d4a017';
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

class BurstRing {
  // W1 factorial-burst visual: a single ring expanding out to `radius` plus
  // four factorial-value digit glyphs flung outward. Construction is fully
  // deterministic (no rng) so playtest seeds stay stable. Task A spawns it
  // with `new BurstRing(x, y, radius)` where radius = the burst AoE.
  constructor(x, y, radius) {
    this.x = x; this.y = y;
    this.radius = radius || 120;
    this.life = 0.45; this.maxLife = 0.45;
    this.alive = true;
    this.glyphs = [1, 2, 6, 24].map((v, i) => {
      const a = (i / 4) * Math.PI * 2;
      return { a, d: 0.45 + (i % 2) * 0.2, text: String(v), size: 14 + i * 2 };
    });
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw(ctxOverride) {
    const g = ctxOverride || ctx;
    const t = clamp(1 - this.life / this.maxLife, 0, 1);
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    const r = this.radius * (0.15 + 0.85 * t);
    g.save();
    g.globalAlpha = alpha * 0.45;
    g.strokeStyle = '#d4a017';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(this.x, this.y, r, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = alpha * 0.8;
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(this.x, this.y, r * 0.9, 0, Math.PI * 2);
    g.stroke();
    for (const gl of this.glyphs) {
      const gx = this.x + Math.cos(gl.a) * this.radius * gl.d * t;
      const gy = this.y + Math.sin(gl.a) * this.radius * gl.d * t;
      g.globalAlpha = alpha;
      g.fillStyle = '#222';
      g.font = `bold ${gl.size * (state.textScale || 1)}px "Times New Roman", serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(gl.text, gx, gy);
    }
    g.restore();
    g.globalAlpha = 1;
  }
}

class DivideGlyph {
  // W2 ÷ Divide & Conquer: player projectile thrown by Task A's divideShot.
  // Flies at 500px/s along `angle` (dt-normalized `* dt * 60`), lives until
  // 400px traveled OR the first enemy hit (dist < enemy.size*0.5 + 6).
  // On hit it marks the enemy with divisorTimer = 4 — consumed by Task B's
  // takeDamage (×1.35) and die() (×1.25 value). Single hit: despawns after
  // marking one enemy, so the debuff can never be re-applied by this shot.
  constructor(x, y, angle) {
    this.x = x; this.y = y;
    this.angle = angle;
    this.vx = Math.cos(angle) * (500 / 60);
    this.vy = Math.sin(angle) * (500 / 60);
    this.traveled = 0;
    this.alive = true;
  }
  update(dt) {
    if (!this.alive) return;
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.traveled += 500 * dt;
    if (this.traveled >= 400) {
      this.alive = false;
      return;
    }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (dist(this, e) < (e.size || 10) * 0.5 + 6) {
        e.divisorTimer = 4;
        if (state.floatingTexts) {
          state.floatingTexts.push(new FloatingText(e.x, e.y - 16, '÷', '#d4a017', 0.5, null, 15));
        }
        for (let i = 0; i < 6; i++) {
          state.particles.push(new Particle(this.x, this.y, rand(-4, 4), rand(-4, 4), rand(2, 5), i % 2 === 0 ? '#d4a017' : '#222', rand(0.2, 0.4)));
        }
        this.alive = false;
        return;
      }
    }
  }
  draw(ctxOverride) {
    const g = ctxOverride || ctx;
    const alpha = clamp(Math.min(this.traveled / 40, (400 - this.traveled) / 30), 0, 1);
    g.save();
    g.globalAlpha = alpha;
    g.translate(this.x, this.y);
    g.font = `bold ${22 * (state.textScale || 1)}px "Times New Roman", serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#222';
    g.fillText('÷', 0, 0);
    g.strokeStyle = '#d4a017';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(0, 0, 15, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    g.globalAlpha = 1;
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
        // i-phasing: pass through bomb contact — no damage, no forced detonation
        if (!(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
          player.takeDamage(this.damage);
        }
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
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < radius + (e.size || 10) * 0.5) {
        // Friendly-fire guard: bombs keep damaging enemies but must NOT feed
        // fraction split chains or prime combo counters. Enemy-side code
        // (Task B) reads + clears e.hitByBomb inside takeDamage.
        e.hitByBomb = true;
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
    // i-phasing: pull and drain both skip while phaseIntangible
    const intangible = player && player.charCfg && player.charCfg.phasing && player.phaseIntangible;
    if (player && !intangible) {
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

// === W3 shared telegraph primitives (Task C) ===
// Draw-only, stateless helpers: no update() needed, no rng. The caller owns
// the timer and passes `t` = dt-decayed progress 0..1 (0 = just started,
// 1 = done). Both fade out as t → 1 and always leave the ctx fully restored
// (draw-balanced).

// ChainLine: dashed fading chain — Σ Merger absorb telegraph (Task A). The
// dashes crawl from (x1,y1) toward (x2,y2) as t advances.
function ChainLine(x1, y1, x2, y2, color, t) {
  const alpha = clamp(1 - t, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color || '#00e5ff';
  ctx.lineWidth = 2.5 * alpha + 1;
  ctx.setLineDash([8, 6]);
  ctx.lineDashOffset = -t * 32;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.restore();
  ctx.globalAlpha = 1;
}

// PulseRing: expanding fading ring — ∅ Canceller death pulse / π shockwave
// (Task A). Radius grows 15%→100% of `r` while alpha fades to 0.
function PulseRing(x, y, r, color, t) {
  const alpha = clamp(1 - t, 0, 1);
  const radius = Math.max(1, r * (0.15 + 0.85 * clamp(t, 0, 1)));
  ctx.save();
  ctx.globalAlpha = alpha * 0.6;
  ctx.strokeStyle = color || '#00e5ff';
  ctx.lineWidth = 2.5 * alpha + 1;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ZoneRing: ∫ Accumulator's "area under the curve" zone visual — a filled
// region with a stroked boundary (the passive no-damage zone the boss lays
// under its chase path). t = caller-owned 0..1 progress, same convention as
// ChainLine/PulseRing: fill + stroke fade out as t → 1. Task A drives zone
// decay with t = age/12 (or age/8 in P2); for the integrate telegraph
// ("zones fill with black") pass a dark color and t = 1 − telegraphProgress
// so the fill brightens as the detonation completes.
function ZoneRing(x, y, r, color, t) {
  const alpha = clamp(1 - t, 0, 1);
  const radius = Math.max(1, r);
  ctx.save();
  ctx.globalAlpha = alpha * 0.28;
  ctx.fillStyle = color || '#00e5ff';
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = alpha * 0.55;
  ctx.strokeStyle = color || '#00e5ff';
  ctx.lineWidth = 2 * alpha + 1;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// MirrorAxis: |x| Mirror's permanent arena tell — a faint full-length dashed
// axis line through (x, y) at `angle` plus a short perpendicular crosshair
// at the pivot. Fades with t (0 = full, 1 = gone) and cleans up its dash
// state. Task A calls it every frame with t = 0 while the axis is active.
function MirrorAxis(x, y, angle, t) {
  const alpha = clamp(1 - t, 0, 1);
  const L = Math.hypot(W, H); // long enough to cross the full arena
  const dx = Math.cos(angle) * L;
  const dy = Math.sin(angle) * L;
  ctx.save();
  ctx.globalAlpha = alpha * 0.3;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 10]);
  ctx.lineDashOffset = -t * 40;
  ctx.beginPath();
  ctx.moveTo(x - dx, y - dy);
  ctx.lineTo(x + dx, y + dy);
  ctx.stroke();
  // Pivot crosshair: two short ticks straddling the axis.
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.globalAlpha = alpha * 0.55;
  ctx.lineWidth = 1.5;
  const px = Math.cos(angle + Math.PI / 2) * 12;
  const py = Math.sin(angle + Math.PI / 2) * 12;
  ctx.beginPath();
  ctx.moveTo(x - px, y - py);
  ctx.lineTo(x + px, y + py);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - dx * 0.06, y - dy * 0.06);
  ctx.lineTo(x + dx * 0.06, y + dy * 0.06);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// === W6 draw-only VFX primitives (Task A) ===
// Pure draw functions of their t/state args: RNG-free (index math only —
// never Math.random/rng/rand), draw-balanced at ANY t (save/restore +
// globalAlpha reset wrap every path, including t < 0 and t > maxT), and
// accessibility-scaled. Callers own the timers and pass t in seconds; the
// functions clamp internally so out-of-range t degrades to an invisible,
// still-balanced draw.

const W6_GOLD = '#d4a017';

// RunningSum: A2 absorb running-sum line. Renders `+3 +7 +12 → 22` centered
// at (x, y) — `segments` = the values absorbed so far in the commit window
// (Task E owns the accumulation; this function is a pure draw of the list),
// `t` = age in seconds (caller-owned clock). Fully visible until ~0.55s,
// fades out by 0.8s. Text style mirrors FloatingText (black stroke + fill,
// Times New Roman, respects state.textScale). Empty segment list = no-op.
// No accessibility scaling: a static text line carries no motion juice.
function RunningSum(x, y, segments, t) {
  const alpha = clamp((0.8 - t) / 0.25, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (alpha > 0 && segments && segments.length > 0) {
    const total = segments.reduce((a, b) => a + b, 0);
    const text = `${segments.map(s => `+${s}`).join(' ')} → ${total}`;
    const size = 17 * (state.textScale || 1);
    ctx.translate(x, y);
    ctx.font = `bold ${size}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = W6_GOLD;
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// CommitFlash: A2 gold commit-flash burst — particles thrown along fixed
// arcs (index math, NO rng): 12 particles at 30° steps around (x, y), the
// radial distance growing with `t` (age s, ~0.3s life), plus a collapsing
// center disc. accessibilityMode: count ×0.4 with a floor of 4; angles
// stay evenly spaced at the reduced count.
function CommitFlash(x, y, t) {
  const alpha = clamp((0.3 - t) / 0.25, 0, 1); // full for 0.05s, fade to 0.3s
  const p = clamp(t / 0.3, 0, 1); // 0..1 expansion progress
  const count = state.accessibilityMode ? Math.max(4, Math.floor(12 * 0.4)) : 12;
  const radius = 48 * p;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = W6_GOLD;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const px = x + Math.cos(a) * radius;
    const py = y + Math.sin(a) * radius;
    const sz = Math.max(1, 5 - 3.5 * p);
    ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
  }
  const centerSize = Math.max(1, 9 * (1 - p));
  ctx.globalAlpha = alpha * 0.7;
  ctx.beginPath();
  ctx.arc(x, y, centerSize, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// WhiteoutWipe: C2 finisher whiteout — an expanding filled white circle
// from the kill point (x, y) with a radially fading edge (solid center →
// transparent rim via radial gradient). t = age s, maxT = wipe duration
// (default 0.25s); radius = progress(t/maxT) × 260, alpha reaches full by
// 1/3 progress so the whiteout slams in fast. accessibilityMode: radius
// ×0.55 (a thinner wipe — less full-screen flash; the fade timing is
// unchanged so the finisher beat still lands).
function WhiteoutWipe(x, y, t, maxT) {
  const T = maxT || 0.25;
  const progress = clamp(t / T, 0, 1);
  const radius = Math.max(1, 260 * progress * (state.accessibilityMode ? 0.55 : 1));
  const alpha = clamp(progress * 3, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (alpha > 0) {
    const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.75, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// PrimeFactorBurst: A4 finisher burst. `factors` = factorize() output
// (Task C, enemy-utils.js: [2,2,3] for 12, [n] for prime n, [1] for 1).
// Composite (factors.length > 1): renders `12 = 2·2·3` as a
// FloatingText-style line rising from (x, y), fading over ~0.7s. Prime
// (length === 1): a bounded digit shower — 6 glyphs of the value on fixed
// index-math arcs (NO rng), count ×0.4 (floor 1) under accessibilityMode.
// Empty factors = no-op. `color` = finisher tint, default gold.
function PrimeFactorBurst(x, y, factors, color, t) {
  const LIFE = 0.7;
  const alpha = clamp((LIFE - t) / 0.2, 0, 1); // full until 0.5s, fade by 0.7s
  const c = color || W6_GOLD;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (alpha > 0 && factors && factors.length > 1) {
    const n = factors.reduce((a, b) => a * b, 1);
    const text = `${n} = ${factors.join('·')}`;
    const size = 18 * (state.textScale || 1);
    const rise = 40 * clamp(t, 0, LIFE);
    ctx.translate(x, y - rise);
    ctx.font = `bold ${size}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = c;
    ctx.fillText(text, 0, 0);
  } else if (alpha > 0 && factors && factors.length === 1) {
    const digit = String(factors[0]);
    const speeds = [70, 110, 90, 130, 80, 120]; // fixed index-math spread, no rng
    const count = state.accessibilityMode ? Math.max(1, Math.floor(6 * 0.4)) : 6;
    const rise = 8 * clamp(t, 0, LIFE);
    for (let i = 0; i < count; i++) {
      const a = Math.PI / 2 + (i / count) * Math.PI * 2;
      const dist = speeds[i % speeds.length] * clamp(t, 0, LIFE);
      const gx = x + Math.cos(a) * dist;
      const gy = y + Math.sin(a) * dist - rise;
      const size = Math.max(7, 15 - 8 * clamp(t / LIFE, 0, 1)) * (state.textScale || 1);
      ctx.font = `bold ${size}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      ctx.strokeText(digit, gx, gy);
      ctx.fillStyle = c;
      ctx.fillText(digit, gx, gy);
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ReelTether: W3 √ Root Reel tether (Task D) — a brief dashed √-line from
// the pulled enemy's pre-pull position (x1,y1) to its reeled position
// (x2,y2) 60px in front of the player, with a √ glyph at the midpoint.
// `t` = age in seconds (~0.3s life; caller owns the clock). RNG-free (index
// math only) and draw-balanced at ANY t (save/restore + globalAlpha reset
// wrap every path — out-of-range t degrades to an invisible draw). The √
// green matches the character-select tint for the Radical family.
function ReelTether(x1, y1, x2, y2, t) {
  const alpha = clamp((0.3 - t) / 0.25, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (alpha > 0) {
    ctx.strokeStyle = '#3f9d4a';
    ctx.lineWidth = 2.5 * alpha + 1;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -t * 30;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const size = 17 * (state.textScale || 1);
    ctx.font = `bold ${size}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText('√', mx, my);
    ctx.fillStyle = '#3f9d4a';
    ctx.fillText('√', mx, my);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}


// === js/operator-projectiles.js ===
// operator-projectiles.js — player-owned projectile classes for the OPERATORS
// stance system (2026-08-06 Wave B2). Each class follows DivideGlyph's
// contract (constructor/update/draw/alive; driven by the state.projectiles
// loop in main.js). ALL of them are friendly: they damage state.enemies via
// enemy.takeDamage(dmg, state.player) with DivideGlyph's hit logic
// (dist < enemy.size*0.5 + proj.size) and handle enemy.dead the way the beam
// does (kill counter + finisher). No unseeded randomness in update — rng()
// draws are seed-deterministic; draw() may use Date.now for pulses.


// Shared homing steer (multiply missiles + equals bolts): acquire the nearest
// live enemy, then rotate the velocity vector toward it at `turnRate` rad/s
// (240°/s = 4.18879). Deterministic — no rng. Returns the target (or null).
// Exported for katana-player.js (the = stance parry reflect aims its bolt at
// the nearest enemy at reflect time).
function opNearestEnemy(x, y) {
  let best = null;
  let bestD = Infinity;
  for (const e of state.enemies) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function opSteerToward(proj, target, turnRate, dt) {
  let cur = Math.atan2(proj.vy, proj.vx);
  const desired = Math.atan2(target.y - proj.y, target.x - proj.x);
  let diff = desired - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const maxTurn = turnRate * dt;
  cur += clamp(diff, -maxTurn, maxTurn);
  const spd = Math.hypot(proj.vx, proj.vy);
  proj.vx = Math.cos(cur) * spd;
  proj.vy = Math.sin(cur) * spd;
}

// Per-enemy damage chain shared by every operator projectile — mirrors the
// beam path in fireChargedPistol: _damageMult per enemy hit (char buffs /
// chaos hold), lifesteal, ℤ mod-3 counter, ∫ burn queue, ∂ partial second hit
// (once per volley), and the kill counter + finisher on enemy death.
function opDamageEnemy(enemy, dmg, source, volley) {
  const player = state.player;
  const landed = enemy.takeDamage(dmg, player, source, volley ? volley.ignoreShield : undefined);
  if (landed === false) return false;
  if (player) {
    player._healLifesteal(dmg);
    player._trackIntgHit(enemy);
    player._queueBurn(enemy, dmg);
    if (volley && !volley.partialApplied && player.partialHits > 0) {
      enemy.takeDamage(dmg * 0.5, player);
      player.partialHits--;
      volley.partialApplied = true;
    }
    if (enemy.dead) {
      player.killCounter++;
      player.spawnKillFinisher(enemy.x, enemy.y);
    }
  }
  return true;
}

// ÷/× missile: divide fires ONE non-homing missile that explodes on the first
// enemy hit and splits into 3 OperatorFragments (0.4× dmg); multiply fires
// `spellsPerCast` homing missiles (acquire after 0.15s, steer 240°/s, life
// 1.5s) that never split. Speed 420px/s; divide life 1.2s or 600px traveled.
class OperatorMissile {
  constructor(x, y, angle, dmg, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.speed = 420;
    this.vx = Math.cos(angle) * (this.speed / 60);
    this.vy = Math.sin(angle) * (this.speed / 60);
    this.dmg = dmg;
    this.size = 7;
    this.alive = true;
    this.life = opts.life != null ? opts.life : 1.2;
    this.maxLife = this.life;
    this.maxTravel = opts.maxTravel || 0; // 0 = unlimited
    this.traveled = 0;
    this.age = 0;
    this.homing = !!opts.homing;
    this.split = opts.split !== false;   // divide splits; multiply does not
    this.symbol = opts.symbol || '÷';
    this.target = null;
    this.volley = opts.volley || null;   // shared { partialApplied, ignoreShield }
    this.ignoreShield = opts.ignoreShield || false;
  }
  update(dt) {
    if (!this.alive) return;
    this.age += dt;
    if (this.homing) {
      if (this.age >= 0.15 && (!this.target || this.target.dead)) {
        this.target = opNearestEnemy(this.x, this.y);
      }
      if (this.target && !this.target.dead) {
        opSteerToward(this, this.target, 4.18879, dt);
      }
    }
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.traveled += this.speed * dt;
    this.life -= dt;
    if (this.life <= 0 || (this.maxTravel > 0 && this.traveled >= this.maxTravel)) {
      this.alive = false;
      return;
    }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < (e.size || 10) * 0.5 + this.size) {
        const mult = state.player ? state.player._damageMult(e) : 1;
        if (opDamageEnemy(e, this.dmg * mult, undefined, this.volley)) {
          this._explode();
        }
        this.alive = false;
        return;
      }
    }
  }
  _explode() {
    // Particle burst + ExpandingRing (visual only; the direct hit dealt the
    // damage). Deterministic burst — fixed 45° fan, no rng.
    const dir = Math.atan2(this.vy, this.vx);
    for (let i = 0; i < 8; i++) {
      const a = dir + (i - 3.5) * 0.35;
      state.particles.push(new Particle(
        this.x, this.y, Math.cos(a) * 5, Math.sin(a) * 5, 3,
        i % 2 === 0 ? '#d4a017' : '#222', 0.3
      ));
    }
    state.particles.push(new ExpandingRing(this.x, this.y, '#d4a017'));
    if (this.split) {
      // 3 fragments at fixed ±0.5 rad offsets around the flight direction.
      for (let i = 0; i < 3; i++) {
        const a = dir + (i - 1) * 0.5;
        state.projectiles.push(new OperatorFragment(
          this.x, this.y, a, this.dmg * 0.4
        ));
      }
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(this.x, this.y);
    ctx.font = `bold ${18 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#222';
    ctx.fillText(this.symbol, 0, 0);
    ctx.strokeStyle = '#d4a017';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// ÷ split fragment / divide sword-kill fragment: small fast-fading projectile,
// 240px/s, life 0.5s, 0.4× the parent's damage. Damage on hit like every
// other operator projectile.
class OperatorFragment {
  constructor(x, y, angle, dmg, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.speed = 240;
    this.vx = Math.cos(angle) * (this.speed / 60);
    this.vy = Math.sin(angle) * (this.speed / 60);
    this.dmg = dmg;
    this.size = 4;
    this.alive = true;
    this.life = 0.5;
    this.maxLife = this.life;
  }
  update(dt) {
    if (!this.alive) return;
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < (e.size || 10) * 0.5 + this.size) {
        const mult = state.player ? state.player._damageMult(e) : 1;
        opDamageEnemy(e, this.dmg * mult);
        this.alive = false;
        return;
      }
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#d4a017';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// − lifedrain pellet: 560px/s, life 0.6s. On hit: damage + heal the player 1
// HP, capped at 3 per volley (the counter lives on the player —
// subtractDrainThisVolley — and is reset by the volley fire in
// fireChargedPistol). Small ink particle on hit (deterministic).
class OperatorPellet {
  constructor(x, y, angle, dmg, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.speed = 560;
    this.vx = Math.cos(angle) * (this.speed / 60);
    this.vy = Math.sin(angle) * (this.speed / 60);
    this.dmg = dmg;
    this.size = 4;
    this.alive = true;
    this.life = 0.6;
    this.maxLife = this.life;
    this.volley = opts.volley || null;
    this.ignoreShield = opts.ignoreShield || false;
  }
  update(dt) {
    if (!this.alive) return;
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < (e.size || 10) * 0.5 + this.size) {
        const player = state.player;
        const mult = player ? player._damageMult(e) : 1;
        if (opDamageEnemy(e, this.dmg * mult, undefined, this.volley)) {
          // Lifedrain: +1 HP per pellet, capped at 3 per volley.
          if (player && player.subtractDrainThisVolley < 3 && player.hp < player.maxHp) {
            player.hp = Math.min(player.maxHp, player.hp + 1);
            player.subtractDrainThisVolley++;
          }
          // Small ink particle on hit (fixed offset, no rng).
          state.particles.push(new Particle(this.x, this.y, -Math.cos(this.angle) * 2, -Math.sin(this.angle) * 2, 3, '#222', 0.25));
        }
        this.alive = false;
        return;
      }
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size + 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// √ black hole: spawns at the true aim point (window.mouseX/Y when available,
// else 320px along the aim ray; clamped to the arena by the caller). Radius
// 180px, life 4s, ticks 10 dmg / 0.5s to enemies inside, and ACCELERATES them
// toward the center: per-enemy velocity accumulation at 1200 px/s² (capped at
// 500 px/s), integrated per frame — so the pull reads as a real suction over
// the well's life. Deterministic — no rng (the per-enemy velocity Map is pure
// sim state). Draw language follows BlackHoleZone (dark fill + dashed ring +
// Date.now pulse, draw-only).
class OperatorBlackHole {
  constructor(x, y) {
    this.x = x; this.y = y;
    this.radius = 180;
    this.alive = true;
    this.life = 4.0;
    this.tickTimer = 0;
    this.tickDmg = 10;
    // Per-enemy pull velocities (px/s): enemy → { vx, vy }. Accumulated while
    // the enemy stays inside the radius, dropped when it leaves or dies.
    this.pullV = new Map();
    // Creation visual: ExpandingRing + a deterministic 6-particle ring (no
    // rng — fixed hexagon offsets).
    state.particles.push(new ExpandingRing(this.x, this.y, '#222'));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      state.particles.push(new Particle(
        this.x + Math.cos(a) * 12, this.y + Math.sin(a) * 12,
        Math.cos(a) * 2.5, Math.sin(a) * 2.5, 3, '#222', 0.4
      ));
    }
  }
  update(dt) {
    if (!this.alive) return;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    // Pull: velocity accumulation per enemy — accelerate toward the center at
    // 1200 px/s², cap the speed at 500 px/s, then integrate (x += v·dt). An
    // enemy 150px out crosses the center in ~0.6s, so the suction actually
    // reads in play. Enemies that leave the radius (knockback, spawn drift)
    // or die are dropped from the velocity map; dead-map cleanup happens in
    // the same pass. Deterministic — no rng.
    const ACCEL = 1200;   // px/s²
    const MAXV = 500;     // px/s
    for (const e of [...state.enemies]) {
      if (e.dead) { this.pullV.delete(e); continue; }
      const dx = this.x - e.x;
      const dy = this.y - e.y;
      const d = Math.hypot(dx, dy);
      const reach = this.radius + (e.size || 10) * 0.5;
      if (d >= reach || d <= 0.001) {
        this.pullV.delete(e);
        continue;
      }
      const v = this.pullV.get(e) || { vx: 0, vy: 0 };
      v.vx += (dx / d) * ACCEL * dt;
      v.vy += (dy / d) * ACCEL * dt;
      const spd = Math.hypot(v.vx, v.vy);
      if (spd > MAXV) {
        v.vx = (v.vx / spd) * MAXV;
        v.vy = (v.vy / spd) * MAXV;
      }
      this.pullV.set(e, v);
      e.x += v.vx * dt;
      e.y += v.vy * dt;
    }
    // Damage ticks: 10 dmg per 0.5s to every enemy inside. The 1e-9 epsilon
    // absorbs frame-quantization error (60 × 1/60 accumulates to 0.99999… in
    // floating point, which would otherwise drop the 1.0s tick).
    this.tickTimer += dt;
    while (this.tickTimer >= 0.5 - 1e-9) {
      this.tickTimer -= 0.5;
      for (const e of [...state.enemies]) {
        if (e.dead) continue;
        if (Math.hypot(e.x - this.x, e.y - this.y) < this.radius + (e.size || 10) * 0.5) {
          const mult = state.player ? state.player._damageMult(e) : 1;
          opDamageEnemy(e, this.tickDmg * mult);
        }
      }
    }
  }
  draw() {
    const alpha = Math.min(1, this.life / 1.5);
    const pulse = Math.sin(Date.now() * 0.01) * 0.3 + 0.7;
    ctx.save();
    ctx.globalAlpha = 0.2 * alpha * pulse;
    ctx.fillStyle = 'rgba(10,10,10,1)';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.3 * alpha;
    ctx.strokeStyle = 'rgba(40,40,40,1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.15 * alpha;
    ctx.strokeStyle = 'rgba(40,40,40,1)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// = homing bolt (equals): 460px/s, life 1.5s; after 0.15s acquires the nearest
// enemy and steers at 240°/s (4.18879 rad/s). Also used as the parry reflect
// projectile (spawned aimed at the nearest enemy at reflect time).
class OperatorHomingBolt {
  constructor(x, y, angle, dmg, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.speed = 460;
    this.vx = Math.cos(angle) * (this.speed / 60);
    this.vy = Math.sin(angle) * (this.speed / 60);
    this.dmg = dmg;
    this.size = 6;
    this.alive = true;
    this.life = opts.life != null ? opts.life : 1.5;
    this.maxLife = this.life;
    this.age = 0;
    this.target = null;
    this.volley = opts.volley || null;
    this.ignoreShield = opts.ignoreShield || false;
  }
  update(dt) {
    if (!this.alive) return;
    this.age += dt;
    if (this.age >= 0.15 && (!this.target || this.target.dead)) {
      this.target = opNearestEnemy(this.x, this.y);
    }
    if (this.target && !this.target.dead) {
      opSteerToward(this, this.target, 4.18879, dt);
    }
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < (e.size || 10) * 0.5 + this.size) {
        const mult = state.player ? state.player._damageMult(e) : 1;
        opDamageEnemy(e, this.dmg * mult, undefined, this.volley);
        this.alive = false;
        return;
      }
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(this.x, this.y);
    ctx.font = `bold ${16 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#222';
    ctx.fillText('=', 0, 0);
    ctx.strokeStyle = '#d4a017';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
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
          state.player.takeDamage(8 + state.wave * 0.5, 'pillar');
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
      // Task D: readable telegraph — pulsing dashed ring, growing fill and a
      // countdown arc that closes as the collapse approaches.
      const progress = clamp(1 - z.warning / 0.8, 0, 1);
      const pulse = Math.sin(Date.now() * 0.008) * 0.3 + 0.7;
      ctx.strokeStyle = `rgba(0,0,0,${0.22 * pulse})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(0,0,0,${0.03 + progress * 0.07})`;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * 0.5 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
      // U5: countdown numeral (ceil of the seconds left in the warning) in
      // the zone center — augments the fill, never replaces it.
      ctx.fillStyle = '#222';
      ctx.font = `bold ${15 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.ceil(z.warning)), z.x, z.y);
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
      state.player.takeDamage(2 * dt, 'binaryGrid');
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
        // Task D: kill cells were practically invisible at 0.02 alpha — bump
        // to a readable pulsing fill so the grid reads as danger before it
        // deals damage.
        const pulse = Math.sin(Date.now() * 0.003 + c + r) * 0.3 + 0.7;
        ctx.fillStyle = `rgba(0,0,0,${0.1 * pulse})`;
        ctx.fillRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
        ctx.strokeStyle = `rgba(0,0,0,${0.18 * pulse})`;
        ctx.lineWidth = 1;
        ctx.strokeRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.015)';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
      }
    }
  }
  // U5: countdown numeral (ceil of the seconds until the grid rerolls) at
  // the arena center — tells the player how long the current layout lasts.
  const gridRemain = state._gridTimer || 0;
  if (gridRemain > 0) {
    ctx.fillStyle = '#222';
    ctx.font = `bold ${16 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.ceil(gridRemain)), W / 2, H / 2);
  }
}

// ----- Gravity Wells (waves 15-19) -----
const GRAVITY_WELL_WARNING = 1.0; // seconds of telegraph before pull/damage

function updateGravityWells(dt) {
  state._gravityTimer -= dt;
  if (state._gravityTimer <= 0) {
    // gravityWells theorem: wells spawn every 1.5-2.5s instead of 5-7s.
    // state.theorems is Task-B-declared (undefined until then — treat as
    // empty); still rand()-driven so seeded runs stay deterministic.
    const fast = (state.theorems || []).includes('gravityWells');
    state._gravityTimer = fast ? 1.5 + rand(0, 1) : 5.0 + rand(0, 2);
    const gx = rand(120, W - 120);
    const gy = rand(120, H - 120);
    state.gravityWells.push({
      x: gx, y: gy, radius: 80, life: 4.0, strength: 60 + rand(0, 30),
      phase: 'warning', warning: GRAVITY_WELL_WARNING
    });
    state.floatingTexts.push(new FloatingText(gx, gy - 20, '⟳', '#888', 1.0, null, 18));
  }
  if (state.player) {
    for (const w of state.gravityWells) {
      // Task D: visible warning phase before the well activates — no pull and
      // no damage while the telegraph ring is up.
      if (w.phase === 'warning') {
        w.warning -= dt;
        if (w.warning <= 0) w.phase = 'active';
        continue;
      }
      const d = Math.hypot(state.player.x - w.x, state.player.y - w.y);
      if (d < w.radius && d > 0) {
        const pull = (1 - d / w.radius) * w.strength * dt;
        state.player.x += ((w.x - state.player.x) / d) * pull;
        state.player.y += ((w.y - state.player.y) / d) * pull;
        if (d < 20) {
          state.player.takeDamage(4 * dt, 'shardField');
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
    if (w.phase === 'warning') {
      // Task D: warning telegraph — bold dashed ring + countdown arc.
      const progress = clamp(1 - w.warning / GRAVITY_WELL_WARNING, 0, 1);
      ctx.strokeStyle = `rgba(0,0,0,${0.25 + pulse * 0.1})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius * (0.7 + progress * 0.3), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(0,0,0,${0.03 + progress * 0.05})`;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
      continue;
    }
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

// ----- Arena Contraction (waves 20-24, permanent as UNDEFINED BLEED ≥ 80) -----
function updateArenaContraction(dt) {
  state._arenaTimer -= dt;
  if (state._arenaTimer <= 0) {
    state._arenaTimer = 8.0 + rand(0, 2);
    if (state.permanentShrink === true) {
      // UNDEFINED BLEED (wave ≥ 80): the arena never expands back — each
      // timer cycle re-contracts with a fresh margin, forever. state key
      // declared by Task D, set by Task E at wave 80.
      state._arenaPhase = 'contracted';
      state._arenaMargin = rand(80, 150);
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '◌ CONTRACTING', '#777', 1.5, null, 18));
    } else {
      state._arenaPhase = state._arenaPhase === 'contracted' ? 'expanding' : 'contracted';
      if (state._arenaPhase === 'contracted') {
        state._arenaMargin = rand(80, 150);
        state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '◌ CONTRACTING', '#777', 1.5, null, 18));
      } else {
        state._arenaMargin = 0;
        state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '◌ EXPANDING', '#777', 1.5, null, 18));
      }
    }
  }
  const margin = state._arenaMargin || 0;
  // accessibilityMode: the boundary stays visible as a telegraph, but it
  // never shoves or chips the player (same mitigation as camera shake/zoom).
  if (margin > 0 && state.player && state.accessibilityMode !== true) {
    const clamped = (v, minV, maxV) => Math.max(minV, Math.min(maxV, v));
    const px = clamped(state.player.x, margin, W - margin);
    const py = clamped(state.player.y, margin, H - margin);
    if (px !== state.player.x || py !== state.player.y) {
      state.player.takeDamage(5 * dt, 'arena');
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
  // U5: countdown numeral (ceil of the seconds until the next contract/
  // expand flip) at the arena center — the shrink telegraph as a digit.
  const arenaRemain = state._arenaTimer || 0;
  if (arenaRemain > 0) {
    ctx.fillStyle = '#444';
    ctx.font = `bold ${20 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.ceil(arenaRemain)), W / 2, H / 2);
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
  // UNDEFINED BLEED: permanentShrink (Task D key, set at wave ≥ 80 by Task E)
  // keeps the arena-contraction cycle running regardless of the banded wave
  // windows — it is no longer banded.
  const bleeding = state.permanentShrink === true;
  if (wave >= 5 && wave <= 9) updatePillars(dt);
  if (wave >= 10 && wave <= 14) updateBinaryGrid(dt);
  if (wave >= 15 && wave <= 19) updateGravityWells(dt);
  if (wave >= 20 && wave <= 24) updateArenaContraction(dt);
  if (wave >= 25) {
    updatePillars(dt);
    updateBinaryGrid(dt);
    updateGravityWells(dt);
    updateArenaContraction(dt);
  } else if (bleeding) {
    updateArenaContraction(dt);
  }
}

function drawHazards(ctx) {
  const wave = state.wave;
  const bleeding = state.permanentShrink === true;
  if (wave >= 5 && wave <= 9) drawPillars(ctx);
  if (wave >= 10 && wave <= 14) drawBinaryGrid(ctx);
  if (wave >= 15 && wave <= 19) drawGravityWells(ctx);
  if (wave >= 20 && wave <= 24) drawArenaContraction(ctx);
  if (wave >= 25) {
    drawPillars(ctx);
    drawBinaryGrid(ctx);
    drawGravityWells(ctx);
    drawArenaContraction(ctx);
  } else if (bleeding) {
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
    ctx.translate(this.x, this.y + bobY);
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
      const pickIcons = { hp: '+', sum: '\u2211', cplus: '+C', pic: '\u03c0' };
      ctx.fillStyle = this.type === 'hp' ? '#c44' : '#444';
      ctx.fillText(pickIcons[this.type] || '\u2211', 0, 0);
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
    ctx.translate(this.x, this.y + bobY);
    ctx.rotate(this.rot);
    ctx.font = `${16 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // Ledger page glyph (2026-08-11): the 📄 emoji leaked into the
    // monochrome ledger world; replaced with a drawn paper sheet — body,
    // folded corner, and two ledger lines. Deterministic cosmetics.
    ctx.fillStyle = '#8a7a5a';
    const ps = 11 * (state.textScale || 1);
    ctx.beginPath();
    // paper body — moveTo/lineTo only: ctx.rect is missing from several
    // test-probe ctx mocks, and this path needs nothing rect() adds.
    ctx.moveTo(-ps * 0.55, -ps * 0.7);
    ctx.lineTo(ps * 0.55, -ps * 0.7);
    ctx.lineTo(ps * 0.55, ps * 0.7);
    ctx.lineTo(-ps * 0.55, ps * 0.7);
    ctx.fill(); // fill() implicitly closes the subpath — no closePath() call
    // folded top-right corner reads as a lighter triangle
    ctx.beginPath();
    ctx.moveTo(ps * 0.55, -ps * 0.7);
    ctx.lineTo(ps * 0.55, -ps * 0.2);
    ctx.lineTo(ps * 0.15, -ps * 0.7);
    ctx.fillStyle = '#f5f2ec';
    ctx.fill();
    // ledger lines
    ctx.strokeStyle = '#6b5f45';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-ps * 0.35, -ps * 0.15);
    ctx.lineTo(ps * 0.3, -ps * 0.15);
    ctx.moveTo(-ps * 0.35, ps * 0.15);
    ctx.lineTo(ps * 0.3, ps * 0.15);
    ctx.stroke();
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
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < e.size * 0.5 + this.size * 0.4) {
        if (!(this.player.charCfg && this.player.charCfg.phasing && this.player.phaseIntangible)) {
          if (this.contactCd > 0) continue;
          this.contactCd = 0.5;
          this.hp -= e.damage * 0.2;
          if (this.hp <= 0) { this.hp = 0; state.gameOver = true; }
        }
      }
    }
    this.contactCd = Math.max(0, (this.contactCd || 0) - dt);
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
    this.duration = 8;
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
    ctx.translate(this.x, this.y + bobY);
    const pulse = Math.sin(Date.now() * 0.005) * 0.15 + 0.85;
    ctx.globalAlpha = clamp(this.life / 2, 0, 1);
    ctx.font = `${22 * pulse * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const icons = {
      dmg: '\u00d7', speed: '\u2192', shield: '\u22a1',
      int: '\u222b', x10: '\u00d710', root: '\u221a', divField: '\u00f7',
      limit: 'lim', partial: '\u2202',
    };
    ctx.fillStyle = '#555';
    ctx.fillText(icons[this.type] || '?', 0, 0);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}


// === js/enemy-utils.js ===

const INFINITY_MAX_GENERATIONS = 2;
const MAX_ENEMIES_HARD_CAP = 80;

// W2 timed-powerup drop table (enemy die roll). The three classic buffs stay
// dominant (dmg/speed/shield = 8/14 ≈ 57%); the six expansion types each get
// a modest 1/14 ≈ 7.1% share. Total timed drop chance stays 5% (enemy.js).
const POWERUP_DROP_WEIGHTS = [
  ['dmg', 3], ['speed', 3], ['shield', 2],
  ['int', 1], ['x10', 1], ['root', 1], ['divField', 1], ['limit', 1], ['partial', 1]
];

// Rolls the timed-powerup type from the weighted table using exactly one
// seeded rng() call (gameplay RNG stays deterministic).
function rollPowerupType() {
  const total = POWERUP_DROP_WEIGHTS.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [type, weight] of POWERUP_DROP_WEIGHTS) {
    r -= weight;
    if (r <= 0) return type;
  }
  return POWERUP_DROP_WEIGHTS[0][0];
}

function getClass(typeId) {
  const def = ENEMY_TYPES.find(t => t.id === typeId);
  return def ? def.class : 'standard';
}

function getHpMult() {
  // W4 ZERO PICKUPS theorem: enemies carry +10% HP while the theorem is live
  // (the trade for the suppressed pickup/powerup drops). An unset theorems
  // array means no theorem — the fold-in is byte-identical to the baseline.
  const zeroPickupMult = (state.theorems || []).includes('zeroPickups') ? 1.1 : 1;
  // Waves 1–29 keep the validated 1+0.12·wave² curve exactly (capped at 100).
  // Past wave 29 the old hard cap made endless waves FLATTEN in HP while the
  // player's value snowballs quadratically — endless got EASIER the deeper
  // you went (design audit 2026-08-11). The cap is unclamped into a gentle
  // 1.03^persisted-wave climb: wave 40 ≈ 138, wave 50 ≈ 186, wave 100 ≈ 815.
  const base = Math.min(1 + 0.12 * state.wave * state.wave, 100);
  const beyond = state.wave > 29 ? base * Math.pow(1.03, state.wave - 29) : base;
  return beyond * hpMult(state) * zeroPickupMult;
}

function getDamageMult() {
  // Exponent 0.36 (was 0.4, balance study 2026-08-11): the study measured
  // raw pack contact at 130–290% of maxHp per hit by wave 8+ (clamp-bound),
  // with TTD under an 8-enemy pack at 0.1–0.8s. The exponent softens the
  // late-game hose: −5% at wave 1, −13% at wave 25 — early wave combat is
  // essentially unchanged, the murder curve on w10+ eases.
  return Math.pow(getHpMult(), 0.36) * dmgMult(state);
}

// W4 PRIME DIRECTIVE theorem: the pool collapses to 'prime' only — the same
// pool rule as the PRIME LOCKDOWN event. Shared helper: the event reads
// state.eventType, the theorem reads state.theorems; either forces the prime
// pool with zero rng consumed (both are pre-wave decisions, so the seeded
// stream stays byte-identical otherwise).
function primePoolForced() {
  return state.eventType === 'primeLockdown'
    || (state.theorems || []).includes('primeDirective');
}

function pickEnemyType(wave) {
  // PRIME LOCKDOWN event (w12+, rolled by wave.js): the pool collapses to
  // 'prime' only while the event is live. This beats both the elite roll and
  // modifier pool overrides (the event is rarer than either) and consumes no
  // rng — the normal/modifier path below stays byte-identical otherwise.
  // PRIME DIRECTIVE theorem (W4): same rule, enforced for the whole run.
  if (primePoolForced()) {
    return 'prime';
  }

  const types = ['normal'];
  if (wave >= 1) types.push('fast', 'tank', 'shooter', 'splitter', 'kMelee', 'kRanged');
  for (const [id, unlockWave] of Object.entries(ENEMY_UNLOCK_WAVE)) {
    if (wave >= unlockWave) types.push(id);
  }
  if (wave >= 5) types.push('elite');

  // Run-modifier pool override (Task E modifiers.js): a forced pool replaces
  // the candidate list entirely (exact pool, elite roll bypassed); banned
  // types are filtered from the list before the normal weighted selection.
  // Empty modifiers → spawnPoolOverride returns null → byte-identical path.
  const ov = spawnPoolOverride(state);
  if (ov) {
    if (ov.forced) {
      const forcedPool = ov.forced
        .map(id => ENEMY_TYPES.find(t => t.id === id))
        .filter(t => t && t.weight > 0);
      if (forcedPool.length > 0) {
        const total = forcedPool.reduce((s, t) => s + t.weight, 0);
        let r = rand(0, total);
        for (const t of forcedPool) {
          r -= t.weight;
          if (r <= 0) return t.id;
        }
        return forcedPool[0].id;
      }
    } else {
      for (const id of ov.banned) {
        const i = types.indexOf(id);
        if (i >= 0) types.splice(i, 1);
      }
    }
  }

  const tier = Math.floor(state.kills / 10);
  // W5 ELITE SURGE (Task B): wave ≥ 31 — the tier-based elite roll becomes
  // guaranteed (rng() < 1; always true) instead of a 50% coin flip. Pure
  // threshold math, deterministic per seed.
  if (tier > 0 && tier % 3 === 0 && state.wave >= 5 && !(ov && ov.banned && ov.banned.includes('elite')) && rng() < (state.wave >= 31 ? 1 : 0.5)) {
    return 'elite';
  }
  const pool = types
    .map(id => ENEMY_TYPES.find(t => t.id === id))
    .filter(t => t && t.weight > 0);
  // W5 CONTAGION / ZERO-SUM weight scaling (Task B): splitter/fraction ×3 at
  // wave ≥ 41 (the horde chains harder), negative/dasher ×2 at wave ≥ 51
  // (value-drain pressure up). Copied objects — ENEMY_TYPES is shared data;
  // scaling in place would leak into later runs. Pure arithmetic, no rng —
  // deterministic per seed, byte-identical below the bands.
  const bandPool = pool.map(t => {
    let w = t.weight;
    if (state.wave >= 41 && (t.id === 'splitter' || t.id === 'fraction')) w *= 3;
    if (state.wave >= 51 && (t.id === 'negative' || t.id === 'dasher')) w *= 2;
    if (state.eventType === 'goldenRatio' && t.id === 'phi') w *= 5;
    if (state.eventType === 'inverseSummer' && t.id === 'inverse') w *= 3;
    if (state.eventType === 'inverseSummer' && t.id === 'denominator') w *= 2;
    return w === t.weight ? t : { ...t, weight: w };
  });
  const total = bandPool.reduce((s, t) => s + t.weight, 0);
  let r = rand(0, total);
  for (const t of bandPool) {
    r -= t.weight;
    if (r <= 0) return t.id;
  }
  return 'normal';
}

// W6 A4 prime-factor helper (pure, deterministic, rng-free trial division).
// Returns the prime factorization of |n| as an ascending array:
//   factorize(12) → [2,2,3]; prime → [n]; 1 → [1]; 0 → [0].
// Negative inputs factor by absolute value (the sign is display-only).
// Expects an integer; the W6 consumer always passes enemy.value (≥ 0).
function factorize(n) {
  if (n < 0) n = -n;
  if (n <= 1) return [n];
  const out = [];
  for (let d = 2; d * d <= n; d++) {
    while (n % d === 0) {
      out.push(d);
      n = Math.floor(n / d);
    }
  }
  if (n > 1) out.push(n);
  return out;
}


// === js/enemy.js ===

// Explosives only arm their fuse once the player is this close (or attacks them).
const EXPLOSIVE_AGGRO = 360;

// W3 n! Factorial snowball bounds (2026-08-11, user: "the unkillable enemies
// still exist"): the ×N! value growth is unbounded — measured via the real
// spawner, a factorial left alive 15s/20s/30s reaches hp 248k/10.4M/82B
// (refilling to full every 2.5s) and is literally unkillable, and its kill
// payout would add tens of millions of maxHp to the player. The snowball
// identity stays ("kill it fast"), but two bounds keep it a threat instead
// of a softlock:
//   - FACTORIAL_VALUE_CAP: value plateaus here, so the kill payout can't
//     break the run economy (2000 ≈ a high-wave standard kill).
//   - FACTORIAL_HP_CAP: maxHp plateaus at this × the spawn maxHp, so a
//     snowballed factorial is ~4× a standard's tankiness — hard, never
//     impossible.
const FACTORIAL_VALUE_CAP = 2000;
const FACTORIAL_HP_CAP = 4;

// W8 modulus |x| (Task B): sword-family hits roll a 30% chance to reflect
// 30% of the hit back at the player. Source-gated on 'melee' since 2026-08-07
// (pistol shots no longer reflect — see the damage-time gate below). The
// ≤90px range check remains as a secondary guard. rng()-gated (seeded,
// deterministic — never Math.random).
const MODULUS_REFLECT_RANGE = 90;
const MODULUS_REFLECT_CHANCE = 0.3;
const MODULUS_REFLECT_AMOUNT = 0.3;
// W8 matrix 3×3 (Task B): the DETERMINANT window — the LAST 3 cells died
// within 0.8s of each other (burst-finish or one same-hit multi-kill).
const MATRIX_DETERMINANT_WINDOW = 0.8;
// W8 zero (Task B): the curse count a 0-kill puts on the player.
const ZERO_CURSE_COUNT = 3;
// Damage sources that are NOT the player attacking — the zero curse never
// consumes a charge and the modulus reflect never fires on them (burn DoT
// ticks would drain the whole curse in a frame; bomb friendly-fire, ∅
// canceller pulses, shield reflections and amicable mirroring are the tail of
// the same attack, not new attacks).
const NON_PLAYER_ATTACK_SOURCES = new Set(['burn', 'bomb', 'cancel', 'reflect', 'amicable', 'amicableMirror']);

class Enemy {
  constructor(value, x, y, forcedType) {
    this.x = x; this.y = y;
    this.value = value;
    this.type = forcedType || pickEnemyType(state.wave);
    this.anomaly = null;
    this.origType = this.type;
    const def = ENEMY_TYPES.find((t) => t.id === this.type) || ENEMY_TYPES[0];
    this.hp = value * def.hpMult + def.hpFlat;
    this.speed = def.speedMin + Math.min(value * def.speedScale, def.speedCap);
    this.size = def.sizeBase + Math.min(value * def.sizeScale, def.sizeCap);
    if (this.type === 'shooter' || this.type === 'kRanged') {
      this.shootTimer = def.shootInterval + rand(0, def.shootIntervalRand);
      this.shootInterval = def.shootInterval;
      this.shootIntervalRand = def.shootIntervalRand;
      this.preferredDist = def.preferredDistMin + rand(0, def.preferredDistRange);
    } else if (this.type === 'splitter' || this.type === 'fraction') {
      this.splitThreshold = def.splitThreshold;
      // W4 DIVISION theorem: splitters/fractions divide one extra generation
      // (splitCount +1). The death splits below (splitter die / fraction
      // takeDamage / fraction die) all read this property, so the theorem
      // propagates to every split site from this single fold-in. W5
      // CONTAGION (wave ≥ 41, Task B) adds another +1 generation — the horde
      // chains harder in the band.
      this.splitCount = def.splitCount + ((state.theorems || []).includes('division') ? 1 : 0) + ((state && state.wave >= 41) ? 1 : 0);
    } else if (this.type === 'negative') {
      this.drainRadius = def.drainRadius;
      this.drainRate = def.drainRateMin + Math.min(value * def.drainRateScale, def.drainRateCap);
    } else if (this.type === 'imaginary') {
      this.phaseInterval = def.phaseInterval;
      this.phaseTimer = 0;
    } else if (this.type === 'prime') {
      this.comboRequired = def.comboRequired;
      this.comboCount = 0;
      this.vulnerableTimer = 0;
      this.primeHitBy = new Set();
      this.primeTimer = 0;
    } else if (this.type === 'exponent') {
      this.growthTimer = 0;
      this.growthInterval = def.growthInterval;
      this.growthFactor = def.growthFactor;
      this.growthCount = 0;
    } else if (this.type === 'infinity') {
      this.splitGenerations = INFINITY_MAX_GENERATIONS;
      this.generation = 0;
    } else if (this.type === 'shield') {
      const shieldPlayer = state && state.player;
      const shieldEff = shieldPlayer && typeof shieldPlayer.value === 'number' ? effectiveValue(shieldPlayer.value) : 0;
      this.shieldHp = 40 + 0.45 * shieldEff;
      this.maxShieldHp = this.shieldHp;
    } else if (this.type === 'dasher') {
      this.dashTimer = def.dashTimerMin + rand(0, def.dashTimerRand);
      this.dashWindup = 0;
      this.dashing = false;
      this.dashRange = def.dashRange;
    } else if (this.type === 'bomber') {
      this.bombTimer = def.bombTimerMin + rand(0, def.bombTimerRand);
    } else if (this.type === 'voidcaller') {
      this.voidTimer = def.voidTimerMin + rand(0, def.voidTimerRand);
    } else if (this.type === 'explosive') {
      this.fuseTimer = def.fuseTimer;
      this.origFuseTimer = def.fuseTimer;
      this.ticking = false;
      this._exploded = false;
    } else if (this.type === 'kMelee') {
      this.meleeTimer = 0;
      this.meleeCooldown = def.meleeCooldown;
    } else if (this.type === 'factorial') {
      // n! — every growthInterval (2.5s) value ×= tickCount (1→2→3→…).
      // Growth is fully deterministic (no rng): value, size, HP, speed.
      this.factorialTick = 1;
      this.factorialTimer = def.growthInterval;
      this.factTicks = 0;
      this.factRingAngle = 0;
      // Snowball cap anchor (baseMaxHp assigned after the constructor's ×3
      // pool line — see below): growth HP plateaus at FACTORIAL_HP_CAP × the
      // constructor maxHp (wave-scaled).
    } else if (this.type === 'amicable') {
      // 220/284 pair contract (Task B fills pairPartner + pairId at spawn):
      // - pairPartner: the other live member (null once griefed/dead).
      // - pairId: shared id on both members.
      // - pairWindowT: 2s mutual-hit freshness counter (reset on either hit).
      // - pairMutual: internal — both members were hit inside the mutual
      //   window; cleared when the window lapses. Drives the 1.5× reward.
      // - griefed: survivor flag after the partner dies.
      this.pairPartner = null;
      this.pairId = null;
      this.pairWindowT = 0;
      this.pairMutual = false;
      this.griefed = false;
      this.orbitRadius = 70;
      this.orbitSpeed = 1.2;
    } else if (this.type === 'lim') {
      // Converger: consecutive shots turn faster; ANY damage resets the count.
      this.limShots = 0;
      this.limTimer = def.limInterval;
      this.limShot = null;
    } else if (this.type === 'phi') {
      // Golden regen: 6%/s unhit (9%/s below half HP); any hit pauses 3s.
      this.regenTimer = 0;
      this.phiSpiralAngle = 0;
    } else if (this.type === 'pi') {
      // Ring emitter: expanding shockwave rings (enemy-local array {r,t}).
      this.ringTimer = def.ringInterval;
      this.rings = [];
      this.ringLife = def.ringLife;
      this.ringStartR = def.ringStartR;
      this.ringMaxR = def.ringMaxR;
      this.ringMaxAlive = def.ringMaxAlive;
    } else if (this.type === 'canceller') {
      // ∅: 130px death pulse cuts 30% of nearby enemies' HP into the payout.
      this.cancelPulse = 0;
      this.cancelPulseRadius = def.pulseRadius;
      this.cancelPulseCut = def.pulseCut;
    } else if (this.type === 'summation') {
      // Σ: every 5s telegraphs 1s, then absorbs the nearest non-Σ enemy.
      this.sumState = 'idle'; // 'idle' | 'windup' | 'stunned'
      this.sumTimer = def.absorbInterval;
      this.sumWindup = 0;
      this.sumStunTimer = 0;
      this.sumTarget = null;
      this.sumInterval = def.absorbInterval;
      this.sumWindupTime = def.absorbWindup;
      this.sumRange = def.absorbRange;
    } else if (this.type === 'matrix') {
      // 3×3 (Task B): ONE entity whose 9 cells are the shared HP pool cut
      // into ninths — cell k dies when the pool has lost (k+1)/9 of maxHp
      // (see _recordMatrixCellKills; the pool-boundary model — no per-cell
      // HP arrays, no hit-position math). Cell-death moments are stamped
      // with state.gameTime for the DETERMINANT window in die(). Moves
      // slower than standard homing.
      this.matrixCellKills = [];
      this.speed = (this.speed || 1) * 0.6;
    } else if (this.type === 'zero') {
      // 0 (Task B): HP 1, inert — the anti-kill decision. Drifts slowly
      // toward the player, never attacks (projectile/contact both inert).
      // Killing it curses the player (see die()).
      this._zeroDrift = true;
    } else if (this.type === 'inverse') {
      // f⁻¹ (W8): nothing to arm here — the counter-retaliation fires inside
      // takeDamage on source 'counter' (tagged by katana-player.js
      // executeCounter). Movement is standard homing (update branch).
    } else if (this.type === 'denominator') {
      // p/q (W8): the 1.5s stationary-player timer (denIdleTimer) fills while
      // the player's position is unchanged; on completion the buff applies
      // (+200% speed, +50% dmg) and one fodder spawns. baseDamage captures the
      // POST-class-fold damage below so the buff can be reverted on movement.
      this.denIdleTimer = 0;
      this.denLastPX = null;
      this.denLastPY = null;
      this.denActive = false;
      this.baseDamage = null;
    } else if (this.type === 'mirror') {
      // e (W8): its value copies the player's effective value every 6s
      // (state.gameTime boundary). HP/damage re-scale from value via the
      // constructor formula (factorial recompute pattern); speed/size are
      // constructor-time only. displayNumber is pinned to 'e' after
      // generation below.
      this.mirrorTick = Math.floor((state && state.gameTime ? state.gameTime : 0) / 6);
    } else if (this.type === 'epsilon') {
      // ε — contact pierces phaseIntangible: the FIRST deliberate phasing
      // exception (i-char dash pass-through does not protect). No state —
      // the bypass lives in the update() contact gate only.
    } else if (this.type === 'vector') {
      // î — deterministic orbit: sits exactly orbitRadius from the player
      // and rotates at a constant orbitSpeed rad/s (no rng; the initial
      // angle is the spawn→player direction, set on first update). Fires
      // shots perpendicular to the radius (tangent to the orbit). The shot
      // CADENCE honors the landed entry's shooter-style fields (Task A:
      // shootInterval + shootIntervalRand) — seeded rng, deterministic per
      // seed; the orbit itself stays rng-free.
      this.orbitRadius = def.orbitRadius || 140;
      this.orbitSpeed = def.orbitSpeed || 1.5; // rad/s — constant
      this.orbitAngle = 0;
      this.vectorOrbitInit = false;
      this.vectorShotInterval = def.vectorShotInterval || def.shootInterval || 2.5;
      this.vectorShotRand = def.shootIntervalRand || 0;
      this.vectorShotTimer = this.vectorShotInterval + rand(0, this.vectorShotRand);
    } else if (this.type === 'plotter') {
      // f(x) — deterministic sine path (x = baseX + amp·sin(k·t),
      // y = baseY + speed·t, t in seconds) + a short-lived damaging trail
      // (per-enemy cell array; cells damage via per-frame distance checks,
      // never as new enemy entities). The path ignores hitstun by design:
      // the position is a pure function of the self-timer. Field names from
      // the landed entry (Task A): plotAmplitude/plotFrequency/plotTrailLife;
      // the y-drift rides the entry's standard speed stats (×60 px/s).
      this.plotT = 0;
      this.plotBaseX = this.x;
      this.plotBaseY = this.y;
      this.plotPrevX = this.x;
      this.plotPrevY = this.y;
      this.plotAmp = def.plotAmplitude || def.plotAmp || 90;
      this.plotK = def.plotFrequency || def.plotK || 0.5;
      this.plotSpeed = (def.plotSpeed ?? this.speed) * 60; // px/s along y
      this.plotTrail = []; // {x, y, t} — t counts DOWN (cell life)
      this.plotTrailLife = def.plotTrailLife || 1.0;
      this.plotTrailRadius = def.plotTrailRadius || 9;
      this.plotTrailSpacing = def.plotTrailSpacing || 14; // px between cells
      this.plotTrailAccum = 0;
    } else if (this.type === 'tangent') {
      // Homes on the ½ clone while it lives (char 'h'), else the player.
      // Target decision is per-update — no constructor state needed.
    }
    this.maxHp = this.hp;
    this.baseSpeed = this.speed;
    this.damage = (3 + value * 1.2) * 5;
    this._class = getClass(this.type);
    if (this._class !== 'fodder') {
      const hpMult = getHpMult();
      this.hp = Math.floor(this.hp * hpMult);
      this.maxHp = this.hp;
      this.damage = Math.floor(this.damage * getDamageMult());
    }
    // p/q Denominator (W8): capture the FOLDED base damage so the +50% buff
    // can be reverted cleanly when the player starts moving again.
    if (this.type === 'denominator') this.baseDamage = this.damage;
    // W4 RECURSION theorem: the anomaly roll is forced to 'recursive' for
    // every enemy (no rng consumed — a theorem is a pre-run decision, so the
    // seeded stream stays deterministic by construction). Without the theorem
    // the roll is byte-identical to the baseline.
    const recursionTheo = (state && state.theorems && state.theorems.includes('recursion'));
    // W5 ANOMALY SURGE (Task B): wave ≥ 31 raises the anomaly roll from 10%
    // to 30% (deterministic per seed — same seeded stream, same run).
    if (this.type !== 'boss' && (recursionTheo || ((state ? state.wave : 0) >= 5 && rng() < ((state && state.wave >= 31) ? 0.30 : 0.10)))) {
      this.anomaly = recursionTheo ? 'recursive' : ANOMALY_MODIFIERS[randInt(0, ANOMALY_MODIFIERS.length - 1)];
      this.hp = Math.floor(this.hp * 1.3);
      this.maxHp = this.hp;
    }
    // Triple HP
    this.hp = Math.floor(this.hp * 3);
    this.maxHp = this.hp;
    // n! Factorial snowball anchor: the wave-scaled constructor maxHp. The
    // growth tick caps maxHp at FACTORIAL_HP_CAP × this (2026-08-11 — the
    // unbounded ×N! snowball was unkillable at 15s+ of neglect).
    if (this.type === 'factorial') this.baseMaxHp = this.maxHp;
    // W8 zero (Task B): HP is forced to 1 no matter the wave inflation, and
    // the drift is a fraction of the def speed — inert and barely mobile.
    if (this.type === 'zero') {
      this.hp = 1;
      this.maxHp = 1;
      this.speed = (this.speed || 0.4) * 0.15;
    }
    this.skillTimer = rand(3, 6);
    if (this.type === 'tank') {
      this.ledgerStacks = 0;
      this.lastHitTimer = 6;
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
    // W3 √ Root Reel stagger: the reel sets this to 0.4 and update() consumes
    // it — while > 0 the enemy is locked in place (stagger). The field was
    // planned dead ("wire the dead slowTimer field"); this is the wiring.
    this.slowTimer = 0;
    this.spawnTimer = 0.3;
    this.damageFlash = 0;
    this.subStamp = null;
    this.hitSquash = 0;
    this.dissolveTimer = 0;
    this.contactCd = 0;
    this.divisorTimer = 0;
    this.displayNumber = this.generateDisplayNumber();
    // e Mirror (W8): the codex glyph replaces the value digits — its body
    // shows 'e', and the 6s value sync is readable via the value readout.
    if (this.type === 'mirror') this.displayNumber = 'e';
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

  // ignoreShield (W5 ≠ Mismatch, Task D): optional 4th param, default false
  // so every existing caller is unchanged. true = the hit bypasses the shield
  // HP pool AND the imaginary mid-phase intangibility below — the only two
  // layers that gate on it.
  takeDamage(dmg, playerRef, source, ignoreShield) {
    if (this.dead || this.dissolveTimer > 0) return false;
    playerRef = playerRef || state.player;

    // Bomb friendly-fire guard (Task C flag): consume the flag so the very
    // next non-bomb hit is never mistaken for a bomb, and route the damage
    // through the 'bomb' source so fraction split chains and prime combo
    // advance are suppressed for this hit (and its death, if it kills).
    if (this.hitByBomb) {
      this.hitByBomb = false;
      source = 'bomb';
    }

    // W3 per-type takeDamage hooks. Documented placement: immediately after
    // the bomb-source routing and BEFORE the divisor bonus and every
    // mitigation layer (prime/shield/ledger/fracture) below.
    //  - radix (√): per-hit shaping of the RAW incoming hit:
    //    max(1, floor(√dmg)) — one big hit is wasted, many small hits win.
    //  - lim (→0): ANY damage resets the convergence counter.
    //  - phi (φ): any hit pauses the regen for 3s.
    //  - summation (Σ): damage during the absorb telegraph cancels it and
    //    stuns the Σ for 1s (windup-interrupt mechanic).
    // W8 zero curse (Task B): killing a 0 curses the player's next 3 landed
    // attacks at −50% damage. Consumed here per hit, at the raw-damage stage
    // (the halved hit then flows through every mitigation layer below).
    // NON_PLAYER_ATTACK_SOURCES never consume a charge — a burn DoT tick is
    // not an attack (and would drain the whole curse in one frame).
    // Cleansing rule: the curse wears off after 3 cursed attacks resolve
    // (each landed player attack consumes one charge; shield-blocked and
    // prime-combo hits count as resolved). The 0 CLEANSED pop fires when the
    // last charge resolves. No timer, no rng — a pure count.
    if (playerRef && playerRef.zeroCurse > 0 && !NON_PLAYER_ATTACK_SOURCES.has(source)) {
      dmg = Math.floor(dmg * 0.5);
      playerRef.zeroCurse--;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '0 CURSE −1', '#555', 0.6, null, 11));
      if (playerRef.zeroCurse <= 0) {
        state.floatingTexts.push(new FloatingText(
          playerRef.x || this.x, (playerRef.y || this.y) - (playerRef.size || 20) - 12,
          '0 CLEANSED', '#777', 1.0, null, 12
        ));
      }
    }
    // W8 modulus |x| (Task B): melee detection. Finding: takeDamage has NO
    // source distinction between sword swings and pistol shots — both call
    // with an undefined source (katana-player.js _applySwingHit:754 vs
    // fireChargedPistol:646; the pistol's only extra arg is the W7
    // ignoreShield 4th param, not a source flag). So melee is gated by
    // proximity to the player (≤ 90px — the modulus's "within 90px" design
    // range; the sword's reach is 120, so edge-of-reach swings do not
    // reflect, and point-blank pistol shots do — documented approximation).
    // rng() < 0.3 per melee hit; the roll happens at damage time on this
    // enemy (no per-enemy state to reset).
    if (this.type === 'modulus') {
      // 2026-08-07 (game-improvement): reflect is now SOURCE-gated — only
      // sword-family hits (source === 'melee') can reflect. The old
      // proximity approximation let point-blank pistol shots reflect ~30%
      // of a ×4 charge back at the player (a one-shot at wave 18+). The
      // distance check is kept as a secondary guard for non-player melee
      // (e.g. a reflected bullet counting as melee would still need range).
      const attacker = playerRef;
      if (attacker && typeof attacker.x === 'number' && typeof attacker.y === 'number'
          && source === 'melee'
          && Math.hypot(this.x - attacker.x, this.y - attacker.y) <= MODULUS_REFLECT_RANGE
          && !NON_PLAYER_ATTACK_SOURCES.has(source)
          && rng() < MODULUS_REFLECT_CHANCE) {
        attacker.takeDamage(dmg * MODULUS_REFLECT_AMOUNT);
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'REFLECT', '#c44', 0.6, null, 13));
      }
    }
    if (this.type === 'radix') {
      // W3 √ Radix: per-hit shaping — max(1, floor(√dmg)): one big hit is
      // wasted, many small hits win. Kill-time scaling bug (2026-08-11, user:
      // "the unkillable enemy glitch is back"): the sqrt compression is fixed
      // while maxHp scales linearly — measured via the real spawner, a radix
      // at wave 14/18/22/26 needs 169/263/389/541 taps to die (1623hp / 3 per
      // tap), and 6008 taps at value 2000. Real hits (≥10) now floor at
      // maxHp×0.06: a radix dies in ≤17 hits at EVERY scale, the identity
      // holds (√ still compresses big hits below the floor — small-hit spam
      // is the efficient counter), and micro-hits (<10) keep the raw √ shape.
      if (dmg >= 10) {
        dmg = Math.max(Math.floor(Math.sqrt(dmg)), Math.floor(this.maxHp * 0.06));
      } else {
        dmg = Math.max(1, Math.floor(Math.sqrt(dmg)));
      }
    }
    if (this.type === 'lim') {
      this.limShots = 0;
    }
    if (this.type === 'phi') {
      this.regenTimer = 3;
    }
    if (this.type === 'summation' && this.sumState === 'windup') {
      this.sumState = 'stunned';
      this.sumStunTimer = 1;
      this.sumTarget = null;
      this.sumTimer = this.sumInterval;
    }

    // W2 Divide & Conquer: a DivideGlyph hit marks the enemy (divisorTimer =
    // 4, set by Task C), and every hit lands 1.35× while it lasts. Applied
    // after the bomb-source routing so a divide-flagged bomb hit still gets
    // the bonus, but before the shield/ledger reductions so those layers are
    // burned through faster too.
    if (this.divisorTimer > 0) {
      dmg = Math.floor(dmg * 1.35);
    }

    if (this.type === 'explosive' && !this.ticking) {
      this.ticking = true;
    }

    if (this.type === 'prime') {
      if (this.vulnerableTimer > 0) {
      } else if (source === 'bomb' || source === 'burn') {
        // Bombs and burn DoT deal damage but must never advance the prime
        // combo (Task C bomb guard + W2 ∫ burn suppression).
      } else {
        if (!this.primeHitBy.has(playerRef)) {
          this.comboCount = 0;
          this.primeHitBy = new Set([playerRef]);
        }
        this.comboCount++;
        if (this.comboCount < this.comboRequired) {
          this.primeTimer = 1;
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `${this.comboCount}/${this.comboRequired}`, '#888', 0.5, null, 12));
          return false;
        }
        this.vulnerableTimer = 0.7;
        this.comboCount = 0;
        this.primeTimer = 1;
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'BREACH', '#111', 0.8, null, 16));
      }
    }

    if (this.type === 'shield' && !ignoreShield && this.shieldHp > 0) {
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

    if (this.type === 'imaginary' && !ignoreShield && this.phaseTimer > this.phaseInterval * 0.5) {
      return false;
    }

    // Amicable pair damage law (W3): each hit deals half to the target and
    // mirrors half of that at 50% to the partner (75% total across the pair)
    // — unless the partner was itself hit within the last 2s (pairWindowT),
    // in which case BOTH take full damage. Mirrored damage re-enters
    // takeDamage with _inMirror set so it never mirrors again, and the 2s
    // freshness window on both members resets on either being hit.
    if (this.type === 'amicable' && !this._inMirror) {
      const partner = this.pairPartner;
      if (partner && !partner.dead && !this.griefed && !partner.griefed) {
        const mutual = partner.pairWindowT > 0;
        this.pairWindowT = 2;
        partner.pairWindowT = 2;
        if (mutual) {
          // Both members hit inside the 2s window: full damage to both, and
          // the mutual state is recorded for the 1.5× reward.
          this.pairMutual = true;
          partner.pairMutual = true;
          partner._inMirror = true;
          partner.takeDamage(dmg, playerRef, 'amicable');
          partner._inMirror = false;
        } else {
          dmg = dmg * 0.5;
          partner._inMirror = true;
          partner.takeDamage(dmg * 0.5, playerRef, 'amicableMirror');
          partner._inMirror = false;
        }
      } else {
        // Griefed or partnerless: full damage, no mirror.
        this.pairWindowT = 2;
      }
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
    if (this.type === 'matrix') this._recordMatrixCellKills();
    this.hitFlash = 0.15;
    this.flashTimer = 0.1;
    this.damageFlash = 0.08;
    this.subStamp = { text: (this.type === 'radix' ? '√−' : '−') + Math.floor(dmg), t: 0.25 };
    this.hitSquash = 0.1;
    state.hitstop = Math.max(state.hitstop || 0, 0.03);

    // W8 INVERSE (Task A): f⁻¹ counter-retaliation — when a perfect-dodge
    // COUNTER lands on it (source 'counter', tagged by katana-player.js
    // executeCounter), it fires a 1.5×-the-counter-damage shockwave back at
    // the player. Placed here, AFTER every mitigation layer above (shield /
    // imaginary phase / prime / ledger / fracture), so a hit that never
    // landed never retaliates. Exactly one retaliation per counter: the
    // counter calls takeDamage with source 'counter' once per execution (the
    // ∂ partial second hit keeps its default source), and the counter STILL
    // kills it — retaliation is a consequence, not a negation. Fully
    // deterministic: no rng.
    if (this.type === 'inverse' && source === 'counter' && playerRef && typeof playerRef.takeDamage === 'function') {
      playerRef.takeDamage(dmg * 1.5);
      state.particles.push(new PulseRing(playerRef.x, playerRef.y, Math.max(80, this.size * 4), '#a44', 0));
      state.floatingTexts.push(new FloatingText(playerRef.x, playerRef.y - playerRef.size - 20, 'f⁻¹ ×1.5', '#a44', 0.9, null, 14));
    }

    if (this.origType === 'fraction' && this.hp <= this.maxHp * this.splitThreshold && this.hp > 0 && !this.fractionTriggered && source !== 'bomb' && source !== 'burn') {
      this.fractionTriggered = true;
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < this.splitCount; i++) {
        const e = new Enemy(halfVal, this.x + rand(-20, 20), this.y + rand(-20, 20), 'normal');
        e.size *= 0.5;
        e.hp = Math.max(2, Math.floor(this.maxHp * 0.25));
        e.maxHp = e.hp;
        (state._spawnQueue ||= []).push(e);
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
    hooks.emit('hit', this, dmg);
    if (this.hp <= 0) {
      this.die(playerRef, source);
    }
    return true;
  }

  // W8 matrix 3×3 (Task B) — pool-boundary cell model: the 9 cells are the
  // shared HP pool cut into ninths. cell k (0-indexed, drawn top-left →
  // bottom-right) dies when the pool has lost (k+1)/9 of maxHp, so one big
  // hit can kill several cells at once. Each death is stamped with
  // state.gameTime; die() reads the last-3 stamp span for DETERMINANT.
  // The +1e-9 epsilon guards float division drift (maxHp - (maxHp - cellHp)
  // is exact per Sterbenz, but k·cellHp products are rounded).
  _recordMatrixCellKills() {
    if (!Array.isArray(this.matrixCellKills)) this.matrixCellKills = [];
    const cellHp = this.maxHp / 9;
    const dead = Math.min(9, Math.floor(((this.maxHp - this.hp) / cellHp) + 1e-9));
    while (this.matrixCellKills.length < dead) {
      this.matrixCellKills.push(state.gameTime || 0);
    }
  }

  die(playerRef, source) {
    if (this.dead) return;
    this.dead = true;
    playerRef = playerRef || state.player;

    // W8 zero (Task B): killing a 0 curses the PLAYER's next 3 attacks at
    // −50% (count consumed in takeDamage — see the hook above). The curse is
    // the anti-kill cost: the 0 itself is HP 1, inert, and pays a normal
    // value — you CAN kill it, you just shouldn't. Visible via floating
    // cues: applied here on the player (0 CURSED), consumed per hit
    // (0 CURSE −1), cleansed at 0 (0 CLEANSED). Draw-time, no rng.
    if (this.origType === 'zero' && playerRef) {
      playerRef.zeroCurse = ZERO_CURSE_COUNT;
      state.floatingTexts.push(new FloatingText(
        playerRef.x || this.x,
        (playerRef.y || this.y) - (playerRef.size || 20) - 15,
        '0 CURSED · next 3 attacks −50%', '#555', 1.5, null, 13
      ));
    }

    // W8 matrix 3×3 (Task B): DETERMINANT — the last 3 cells died within the
    // 0.8s window (stamps are in kill order, so kills[n-1] − kills[n-3] is
    // the span of the final three). A killing blow that finishes 3+ cells at
    // once is trivially inside the window — the burst-combo economy rewards
    // finishing the matrix with a burst, never a slow chip.
    this._matrixDeterminant = false;
    if (this.origType === 'matrix') {
      const kills = this.matrixCellKills || [];
      const n = kills.length;
      this._matrixDeterminant = n >= 3 && kills[n - 1] - kills[n - 3] <= MATRIX_DETERMINANT_WINDOW;
      if (this._matrixDeterminant) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'DETERMINANT', '#d4a017', 1.2, null, 20));
      }
    }

    const shakeVal = SHAKE_MAP[this.origType] || 1;
    state.screenShake = Math.min(this.value * 0.05 * shakeVal, 3);
    playKill(playerRef ? playerRef.value : 0);

    // Amicable GRIEF (W3): if the partner is still alive it heals to 100%,
    // gains +50% speed and +50% damage permanently, and is un-linked.
    if (this.origType === 'amicable' && this.pairPartner) {
      const partner = this.pairPartner;
      if (!partner.dead && !partner.griefed) {
        partner.griefed = true;
        partner.pairPartner = null;
        partner.pairWindowT = 0;
        partner.hp = partner.maxHp;
        partner.speed = partner.baseSpeed * 1.5;
        partner.damage = Math.floor(partner.damage * 1.5);
        state.floatingTexts.push(new FloatingText(partner.x, partner.y - partner.size - 15, '284 MOURNS', '#a55', 1.2, null, 14));
      }
    }

    if (this.origType === 'explosive') {
      this.explode();
    }

    if (this.origType === 'splitter' && this.value > 3) {
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      // splitCount − 1 children (2 baseline, 3 under the DIVISION theorem —
      // the +1 fold-in lives in the constructor).
      for (let i = 0; i < this.splitCount - 1; i++) {
        const e = new Enemy(halfVal, this.x + rand(-30, 30), this.y + rand(-30, 30), 'normal');
        e.size *= 0.65;
        e.hp = Math.max(3, Math.floor(e.hp * 0.6));
        e.maxHp = e.hp;
        (state._spawnQueue ||= []).push(e);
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
        (state._spawnQueue ||= []).push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, '∞ ∞', '#555', 0.8, null, 16));
    }

    if (this.origType === 'fraction' && this.fractionTriggered === undefined && source !== 'bomb' && source !== 'burn') {
      this.fractionTriggered = true;
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < this.splitCount; i++) {
        const e = new Enemy(halfVal, this.x + rand(-20, 20), this.y + rand(-20, 20), 'normal');
        e.size *= 0.55;
        e.hp = Math.max(2, Math.floor(e.maxHp * 0.3));
        e.maxHp = e.hp;
        (state._spawnQueue ||= []).push(e);
      }
    }

    // ∅ Canceller death pulse (W3): a 130px pulse cuts 30% of the current HP
    // from every live enemy inside (snapshot for the AoE, 0 player damage)
    // and converts the cut into value via each target's own value/maxHp
    // ratio, added to this payout. Pulse-killed enemies pay their own death
    // rewards normally (intended double-dip). The expanding pulse visual is
    // drawn in draw() via this.cancelPulse.
    if (this.origType === 'canceller') {
      this.cancelPulse = 0.3;
      let cancelValue = 0;
      for (const e of [...state.enemies]) {
        if (e === this || e.dead) continue;
        if (Math.hypot(e.x - this.x, e.y - this.y) > this.cancelPulseRadius) continue;
        const cut = Math.max(1, Math.floor(e.hp * this.cancelPulseCut));
        if (cut <= 0) continue;
        e.hp -= cut;
        cancelValue += Math.floor(cut * (e.value / e.maxHp));
        if (e.hp <= 0) {
          e.die(playerRef, 'cancel');
        }
      }
      this._cancelValue = cancelValue;
    }

    if (this.anomaly === 'recursive' && this.value > 1) {
      // Recursion bottoms out at value 1 (2026-08-11, user: "the number-one
      // enemy does not die — it splits into another number one"). The copy
      // formula max(1, floor(value × 0.3)) has a FIXED POINT at value 1:
      // with the Recursion theorem active every enemy carries the anomaly,
      // so a value-1 kill spawned another value-1 forever — measured chain:
      // 64 → 19 → 5 → 1 → 1 → 1 → … (22 value-1 members in 25 generations,
      // unbounded). No copy below value 1: the chain descends to the
      // terminal "1" (the natural base case) and the kill actually lands.
      const copyVal = Math.max(1, Math.floor(this.value * 0.3));
      const e = new Enemy(copyVal, this.x + rand(-15, 15), this.y + rand(-15, 15), this.origType);
      e.size *= 0.65;
      e.hp = Math.max(3, Math.floor(e.hp * 0.5));
      e.maxHp = e.hp;
      (state._spawnQueue ||= []).push(e);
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
    // W2 ÷: an enemy dying while Divide & Conquer is active pays out 1.25× —
    // the bonus lands on the absorb (value/maxHp) and the score line alike.
    if (this.divisorTimer > 0) absorbed = Math.floor(absorbed * 1.25);
    // W3 per-type reward modifiers (Task A):
    //  - radix (√): 0.8× value
    //  - phi (φ) / pi (π): 1.2× value
    //  - amicable (220/284): 1.5× each if killed inside the 2s mutual window,
    //    0.5× if the pair was broken (grief kill)
    if (this.origType === 'radix') absorbed = Math.floor(absorbed * 0.8);
    if (this.origType === 'phi' || this.origType === 'pi') absorbed = Math.floor(absorbed * 1.2);
    if (this.origType === 'amicable') {
      if (this.pairMutual) {
        // Killed inside the mutual 2s window (both members hit together):
        // 1.5× each — checked BEFORE grief, so a near-simultaneous double
        // kill still pays out the mutual bonus on both members.
        absorbed = Math.floor(absorbed * 1.5);
      } else if (this.griefed) {
        // The pair was broken: the survivor pays 0.5×.
        absorbed = Math.floor(absorbed * 0.5);
      }
    }
    // ∅ Canceller (W3): 30% of each canceled enemy's hp-value joins the payout.
    if (this._cancelValue) absorbed = Math.floor(absorbed + this._cancelValue);
    // W8 matrix (Task B): the DETERMINANT burst-combo pays ×3 on the death
    // value (flag computed at the top of die()).
    if (this._matrixDeterminant) absorbed = Math.floor(absorbed * 3);
    playerRef.value += absorbed;
    playerRef.maxHp += absorbed * 0.12;
    if (playerRef.lifestealPct > 0) {
      playerRef.hp = Math.min(playerRef.maxHp, playerRef.hp + playerRef.maxHp * playerRef.lifestealPct);
    }
    // W3 Task E contract: score grants honor state.scoreMult (1.5× during
    // DIVISION EVENT) — enemy.js reads it here at its only score grant site.
    state.score += Math.floor(absorbed * 10 * (state.scoreMult || 1));
    state.kills++;
    state.combo++;
    state.comboTimer = Math.max(state.comboTimer, 2);

    hooks.emit('kill', this);
    state.particles.push(new NumberCascade(this.x, this.y, this.value, '#e44'));

    if (this.anomaly) {
      // Bounded anomaly kill feedback: no full-screen flash, 50ms hitstop tick,
      // shake capped at 4, and a compact dark burst (was 68 particles).
      state.screenShake = Math.min(this.value * 0.08, 4);
      state.hitstop = Math.max(state.hitstop || 0, 0.05);
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2);
        const spd = rand(5, 15);
        state.particles.push(new Particle(
          this.x + rand(-8, 8), this.y + rand(-8, 8),
          Math.cos(a) * spd, Math.sin(a) * spd,
          rand(3, 10), ['#222','#444','#666','#888','#111'][randInt(0, 4)], rand(0.8, 2.0)
        ));
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        state.particles.push(new Particle(
          this.x + Math.cos(a) * 5, this.y + Math.sin(a) * 5,
          Math.cos(a) * rand(8, 16), Math.sin(a) * rand(8, 16),
          rand(5, 12), '#111', rand(0.6, 1.5)
        ));
      }
    }

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * (1 + this.value * 0.1),
        Math.sin(a) * (1 + this.value * 0.1),
        rand(2, 4), '#888', rand(0.3, 0.6)
      ));
    }

    for (let i = 0; i < 8; i++) {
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

    // Only the two most significant absorbed digits (a couple of glyphs is
    // enough to read the absorb — was one glyph per digit, up to 6).
    const digits = String(absorbed).split('').slice(0, 2);
    for (let i = 0; i < digits.length; i++) {
      const glyph = new DigitGlyph(
        this.x + rand(-10, 10), this.y + rand(-20, -10) - i * 2,
        digits[i], rand(22, 30), '#222', rand(1.0, 1.5)
      );
      glyph.vx = rand(-2, 2);
      glyph.vy = rand(-5, -2) - i * 0.5;
      state.particles.push(glyph);
    }

    for (let i = 0; i < 4; i++) {
      state.particles.push(new AbsorbParticle(
        this.x + rand(-10, 10), this.y + rand(-10, 10), playerRef
      ));
    }

    playerRef.hp = Math.min(playerRef.maxHp, playerRef.hp + 0.5);
    playerRef.killCounter++;

    // W4 theorems: ZERO PICKUPS gates every pickup/powerup drop roll below;
    // UNDERFLOW replaces the whole roll table with a guaranteed value pickup
    // worth exactly what the kill granted (absorbed). An empty theorems array
    // keeps the seeded roll sequence byte-identical. (The ledger-fragment
    // drop above is lore, not a pickup — it is unaffected by both theorems.)
    const underflowTheo = (state.theorems || []).includes('underflow');
    const zeroPickupsTheo = (state.theorems || []).includes('zeroPickups');
    if (underflowTheo) {
      const pk = new Pickup(this.x + rand(-30, 30), this.y + rand(-30, 30), 'value');
      pk.value = absorbed;
      state.pickups.push(pk);
    } else if (state.eventType !== 'primeLockdown' && !zeroPickupsTheo) {
      if (rng() < 0.15) {
        // W5 ZERO-SUM (Task B): wave ≥ 51 — the value branch is dead; the
        // kill drop becomes an hp pickup (value leaves the arena — matches
        // the endWave gate in wave.js). The underflow theorem above is
        // deliberately untouched: an active player choice, not a drop roll.
        const dropType = state.wave >= 51 ? 'hp' : (rng() < 0.5 ? 'hp' : 'value');
        state.pickups.push(new Pickup(
          this.x + rand(-30, 30), this.y + rand(-30, 30),
          dropType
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
          rollPowerupType()
        ));
      }
    }

    this.dissolveTimer = 0.4;
  }

  explode() {
    if (this._exploded) return;
    this._exploded = true;
    this.dead = true;
    this.dissolveTimer = 0;
    playExplosion();
    const range = 160;
    const player = state.player;
    if (player && Math.hypot(player.x - this.x, player.y - this.y) < range + player.size * 0.5) {
      player.takeDamage(this.damage * 2, this.type);
    }
    state.screenShake = Math.min(state.screenShake + 4, 8);
    state.flashAlpha = Math.max(state.flashAlpha || 0, 0.2);
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 7), '#c44', rand(0.3, 0.7)
      ));
    }
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'DETONATE', '#c44', 0.8, null, 16));
  }

  update(dt) {
    if (this.dead && this.dissolveTimer <= 0) return false;
    if (this.dissolveTimer > 0) {
      this.dissolveTimer -= dt;
      if (this.dissolveTimer <= 0) this.dissolveTimer = 0;
      if (this.cancelPulse > 0) this.cancelPulse -= dt;
      return true;
    }
    const canMove = this.hitFlash <= 0 && this.slowTimer <= 0;
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    // W3 √ Root Reel stagger (slowTimer): the reel sets it to 0.4; consumed
    // here — while > 0 the enemy is movement-locked (canMove false above),
    // matching the hitFlash stagger pattern.
    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
    }
    if (this.flashTimer > 0) this.flashTimer -= dt;
    if (this.spawnTimer > 0) this.spawnTimer -= dt;
    if (this.damageFlash > 0) this.damageFlash -= dt;
    if (this.subStamp) {
      this.subStamp.t -= dt;
      if (this.subStamp.t <= 0) this.subStamp = null;
    }
    if (this.hitSquash > 0) {
      this.hitSquash -= dt;
      if (this.hitSquash <= 0) this.hitSquash = 0;
    }
    this.wobble += dt * 2;
    this.contactCd = Math.max(0, (this.contactCd || 0) - dt);
    if (this.divisorTimer > 0) {
      this.divisorTimer -= dt;
      if (this.divisorTimer <= 0) this.divisorTimer = 0;
    }
    if (this.type === 'tank') {
      this.lastHitTimer -= dt;
      if (this.lastHitTimer <= 0) {
        this.lastHitTimer = 6;
        if (this.ledgerStacks > 0) this.ledgerStacks--;
      }
    }

    const wobbleAmp = this.type === 'shooter' || this.type === 'tank' ? 0.1 : 0.2;
    if (canMove) {
      this.x += Math.sin(this.wobble) * wobbleAmp * dt * 60;
      this.y += Math.cos(this.wobble * 0.7) * wobbleAmp * dt * 60;
    }

    const player = state.player;
    if (!player) return true;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);

    this.useSkills(dt, player, d);

    if (this.type === 'shooter') {
      this.shootTimer -= dt;
      if (d > 0) {
        if (d > this.preferredDist) {
          if (canMove) {
            this.x += (dx / d) * this.speed * 0.8 * dt * 60;
            this.y += (dy / d) * this.speed * 0.8 * dt * 60;
          }
        } else if (d < this.preferredDist * 0.5) {
          if (canMove) {
            this.x -= (dx / d) * this.speed * 0.6 * dt * 60;
            this.y -= (dy / d) * this.speed * 0.6 * dt * 60;
          }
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
      if (d < this.drainRadius && player.value > 0 && !(player.invincible > 0)) {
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
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.8;
    } else if (this.type === 'prime') {
      this.vulnerableTimer -= dt;
      this.primeTimer -= dt;
      if (this.primeTimer <= 0) {
        this.comboCount = 0;
        this.primeHitBy = new Set();
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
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
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'infinity') {
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.2;
    } else if (this.type === 'dasher') {
      this.dashTimer -= dt;
      if (this.dashWindup > 0) {
        this.dashWindup -= dt;
        if (this.dashWindup <= 0) {
          this.dashing = true;
          this.dashSpeed = this.dashRange / 0.15;
          const pdx = player.x - this.x;
          const pdy = player.y - this.y;
          const pd = Math.hypot(pdx, pdy);
          if (pd > 0) {
            this.dashTargetX = this.x + (pdx / pd) * this.dashRange;
            this.dashTargetY = this.y + (pdy / pd) * this.dashRange;
          } else {
            this.dashTargetX = this.x;
            this.dashTargetY = this.y;
          }
          for (let i = 0; i < 8; i++) {
            state.particles.push(new Particle(this.x, this.y, rand(-6, 6), rand(-6, 6), rand(2, 4), '#666', rand(0.2, 0.4)));
          }
        }
      } else if (this.dashing) {
        const ddx = this.dashTargetX - this.x;
        const ddy = this.dashTargetY - this.y;
        const dd = Math.hypot(ddx, ddy);
        const step = this.dashSpeed * dt * 60;
        if (dd <= step) {
          if (canMove) {
            this.x = this.dashTargetX;
            this.y = this.dashTargetY;
            this.dashing = false;
            this.dashTimer = rand(3, 5);
          }
        } else {
          if (canMove) {
            this.x += (ddx / dd) * step;
            this.y += (ddy / dd) * step;
          }
        }
        this.angle += dt * 0.5;
      } else {
        if (this.dashTimer <= 0) {
          this.dashTimer = rand(3, 5);
          this.dashWindup = 0.6;
        }
        if (d > 0 && canMove) {
          this.x += (dx / d) * this.speed * dt * 60;
          this.y += (dy / d) * this.speed * dt * 60;
        }
      }
    } else if (this.type === 'factorial') {
      // n! growth clock: every 2.5s value ×= tickCount (1→2→3→…), size
      // ×1.15, speed ×1.03 (cap 1.6× base), and HP refills to a maxHp
      // recomputed from the new value via the constructor formula. Fully
      // deterministic — growth consumes no rng.
      this.factorialTimer -= dt;
      this.factRingAngle += dt * 2;
      if (this.factorialTimer <= 0) {
        this.factorialTimer = 2.5;
        this.factTicks++;
        // Value plateaus at FACTORIAL_VALUE_CAP (the ×1,×2,×3,×4 pin holds
        // below it) and maxHp plateaus at FACTORIAL_HP_CAP × the spawn
        // maxHp — see the constants above for the unkillable-snowball fix.
        this.value = Math.min(this.value * this.factorialTick, FACTORIAL_VALUE_CAP);
        this.factorialTick++;
        this.size *= 1.15;
        this.speed = Math.min(this.speed * 1.03, this.baseSpeed * 1.6);
        const fdef = ENEMY_TYPES.find((t) => t.id === 'factorial');
        let nhp = this.value * fdef.hpMult + fdef.hpFlat;
        if (this._class !== 'fodder') {
          nhp = Math.floor(nhp * getHpMult());
          if (this.anomaly) nhp = Math.floor(nhp * 1.3);
        }
        this.maxHp = Math.min(Math.floor(nhp * 3), this.baseMaxHp * FACTORIAL_HP_CAP);
        this.hp = this.maxHp;
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `${this.factTicks}!`, '#888', 0.8, null, 14));
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'amicable') {
      // Mirrored orbit homing: both members circle their shared midpoint at
      // 70px (180° phase-shifted by construction) while the midpoint homes
      // toward the player. Exactly one member (_pairLead, assigned when the
      // link is normalized) applies the pair motion per frame so the pair
      // never double-steps; the other only advances its own timers/contact.
      this.pairWindowT = Math.max(0, this.pairWindowT - dt);
      if (this.pairWindowT <= 0) this.pairMutual = false;
      const partner = this.pairPartner;
      if (partner && !partner.dead && !this.griefed && !partner.griefed) {
        if (partner.pairPartner !== this) {
          partner.pairPartner = this; // self-heal link
          this._pairLead = true;
          partner._pairLead = false;
        } else if (!this._pairLead && !partner._pairLead) {
          this._pairLead = true;
        }
        const lead = this._pairLead;
        if (lead && canMove) {
          const midX = (this.x + partner.x) / 2;
          const midY = (this.y + partner.y) / 2;
          let tX = midX, tY = midY;
          if (d > 0) {
            tX += (dx / d) * this.speed * dt * 60;
            tY += (dy / d) * this.speed * dt * 60;
          }
          // The orbit offset is measured from the ORIGINAL midpoint (the
          // homing is a pure translation of the pair) and rotated by ω·dt,
          // then renormalized to the orbit radius — so the rotation rate is
          // exactly orbitSpeed rad/s and homing never skews the angle.
          const ox = partner.x - midX;
          const oy = partner.y - midY;
          const c = Math.cos(this.orbitSpeed * dt);
          const s = Math.sin(this.orbitSpeed * dt);
          const rx = ox * c - oy * s;
          const ry = ox * s + oy * c;
          const rd = Math.hypot(rx, ry) || 1;
          const nx = (rx / rd) * this.orbitRadius;
          const ny = (ry / rd) * this.orbitRadius;
          this.x = tX - nx;
          this.y = tY - ny;
          partner.x = tX + nx;
          partner.y = tY + ny;
        }
      } else {
        // Griefed or partnerless: standard homing at (possibly boosted) speed.
        if (d > 0 && canMove) {
          this.x += (dx / d) * this.speed * dt * 60;
          this.y += (dy / d) * this.speed * dt * 60;
        }
        this.angle += dt * 0.5;
      }
    } else if (this.type === 'lim') {
      // Converger: fires a homing EnemyProjectile every 2.2s (max 1 alive —
      // the timer only counts down while no shot is flying). Each consecutive
      // shot turns 35% faster; after 5 shots the 6th is a guaranteed lock-on
      // (turnRate 25 + reticle, Task C contract). ANY damage resets the
      // convergence (takeDamage hook).
      if (this.limShot && (!state.projectiles.includes(this.limShot) || !this.limShot.alive)) {
        this.limShot = null;
      }
      if (!this.limShot) this.limTimer -= dt;
      if (this.limTimer <= 0 && !this.limShot && d < 600) {
        const angle = Math.atan2(dy, dx);
        const guaranteed = this.limShots >= 5;
        const turnRate = guaranteed ? 25 : 1.5 * Math.pow(1.35, this.limShots);
        this.limShot = new EnemyProjectile(this.x, this.y, angle, this.value, { turnRate, guaranteed });
        state.projectiles.push(this.limShot);
        this.limShots++;
        this.limTimer = 2.2;
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else if (this.type === 'phi') {
      // Golden regen: 6%/s while unhit, 9%/s below half HP; any hit pauses
      // the regen for 3s (regenTimer). The spiral telegraph rotates only
      // while regenerating.
      this.regenTimer = Math.max(0, this.regenTimer - dt);
      if (this.regenTimer <= 0) {
        const low = this.hp < this.maxHp * 0.5;
        const rate = (low ? 0.09 : 0.06) * dt;
        if (this.hp < this.maxHp) {
          this.hp = Math.min(this.maxHp, this.hp + this.maxHp * rate);
        }
        this.phiSpiralAngle += dt * 2.5;
      }
      const speed = this.hp < this.maxHp * 0.5 ? this.speed * 1.15 : this.speed;
      if (d > 0 && canMove) {
        this.x += (dx / d) * speed * dt * 60;
        this.y += (dy / d) * speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'pi') {
      // Ring emitter: expanding shockwave rings (40→500px over 2.3s), max 3
      // alive. A ring damages the player once when its leading edge crosses
      // them (0.5× damage, phaseIntangible respected); rings pass through
      // enemies and each other. 0.4s telegraph before each emission.
      for (const ring of this.rings) {
        const prevR = ring.r;
        ring.t += dt;
        ring.r = this.ringStartR + (ring.t / this.ringLife) * (this.ringMaxR - this.ringStartR);
        if (!ring.hitPlayer && player &&
            !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
          const dRing = Math.hypot(player.x - this.x, player.y - this.y);
          if (dRing <= ring.r && dRing > prevR - 1) {
            ring.hitPlayer = true;
            player.takeDamage(this.damage * 0.5, this.type);
          }
        }
      }
      this.rings = this.rings.filter((r) => r.t < this.ringLife);
      this.ringTimer -= dt;
      if (this.ringTimer <= 0) {
        if (this.rings.length < this.ringMaxAlive) {
          this.rings.push({ r: this.ringStartR, t: 0, hitPlayer: false });
          this.ringTimer = 3.0;
        } else {
          this.ringTimer = 0.1; // ring slots full — retry shortly
        }
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'canceller') {
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'summation') {
      // Σ Merger: every 5s a 1.0s telegraph (glyph + dashed chain), then the
      // nearest non-Σ enemy within 300px is absorbed (dies silently; the Σ
      // gains its value + HP, +0.5× its size, +5% speed cap 1.5× base).
      // Damage during the telegraph — or the target dying — cancels and
      // stuns the Σ for 1s. No target in range: pull the player 40px + fire
      // a 3-shot fan.
      if (this.sumState === 'stunned') {
        this.sumStunTimer -= dt;
        if (this.sumStunTimer <= 0) this.sumState = 'idle';
      } else if (this.sumState === 'windup') {
        this.sumWindup -= dt;
        if (this.sumTarget && (this.sumTarget.dead || !state.enemies.includes(this.sumTarget))) {
          this.sumState = 'stunned';
          this.sumStunTimer = 1;
          this.sumTarget = null;
          this.sumTimer = this.sumInterval;
        } else if (this.sumWindup <= 0) {
          const target = this.sumTarget;
          if (target && !target.dead) {
            target.dead = true;
            target.dissolveTimer = 0.4;
            this.value += target.value;
            this.maxHp += target.hp;
            this.hp += target.hp;
            this.size += target.size * 0.5;
            this.speed = Math.min(this.speed * 1.05, this.baseSpeed * 1.5);
            state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `Σ ${target.value}`, '#888', 0.9, null, 14));
          }
          this.sumTarget = null;
          this.sumState = 'idle';
          this.sumTimer = this.sumInterval;
        }
      } else {
        this.sumTimer -= dt;
        if (this.sumTimer <= 0) {
          let best = null;
          let bestD = this.sumRange;
          for (const e of state.enemies) {
            if (e === this || e.dead) continue;
            if (e.type === 'summation') continue;
            const dd = Math.hypot(e.x - this.x, e.y - this.y);
            if (dd < bestD) { bestD = dd; best = e; }
          }
          if (best) {
            this.sumState = 'windup';
            this.sumWindup = this.sumWindupTime;
            this.sumTarget = best;
          } else {
            // No target: pull the player 40px (skipped while i-phasing) and
            // fire a 3-projectile fan.
            if (player && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
              const pd = Math.hypot(player.x - this.x, player.y - this.y);
              if (pd > 1) {
                player.x += ((this.x - player.x) / pd) * 40;
                player.y += ((this.y - player.y) / pd) * 40;
              }
            }
            const baseA = Math.atan2(dy, dx);
            for (let i = -1; i <= 1; i++) {
              state.projectiles.push(new EnemyProjectile(this.x, this.y, baseA + i * 0.25, this.value));
            }
            this.sumTimer = this.sumInterval;
          }
        }
      }
      if (this.sumState !== 'stunned' && d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'inverse') {
      // f⁻¹ (W8): standard homing — the counter-retaliation lives in
      // takeDamage (source 'counter'). Deterministic: no rng.
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'denominator') {
      // p/q (W8): the 1.5s stationary-player timer fills while the player's
      // position is unchanged; on completion the enemy gains +200% speed and
      // +50% damage and spawns ONE fodder (via _spawnQueue) — once per
      // activation. ANY player movement clears the buff and restarts the
      // timer, so re-idling can activate it again. Fully deterministic: no
      // rng beyond the fodder spawn itself. The idle accumulation runs
      // BEFORE the movement check so the movement frame ends at 0.
      if (player) {
        if (!this.denActive) this.denIdleTimer += dt;
        if (this.denLastPX !== player.x || this.denLastPY !== player.y) {
          this.denLastPX = player.x;
          this.denLastPY = player.y;
          this.denIdleTimer = 0;
          if (this.denActive) {
            this.denActive = false;
            this.speed = this.baseSpeed;
            this.damage = this.baseDamage;
          }
        }
        if (!this.denActive && this.denIdleTimer >= 1.5) {
          this.denIdleTimer = 0;
          this.denActive = true;
          this.speed = this.baseSpeed * 3;
          this.damage = Math.floor(this.baseDamage * 1.5);
          const fodder = new Enemy(1, this.x + rand(-30, 30), this.y + rand(-30, 30), 'fast');
          fodder.size = 14;
          fodder.hp = 1;
          fodder.maxHp = 1;
          fodder.displayNumber = String(this.value % 10 + 1);
          (state._spawnQueue ||= []).push(fodder);
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'p/q ↑', '#888', 0.8, null, 14));
        }
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'mirror') {
      // e (W8): the economy bites back — every 6s (state.gameTime boundary,
      // fully deterministic) its value becomes the player's effective value
      // and its HP/damage re-scale from value via the constructor formula
      // (the factorial recompute pattern: class hpMult fold, anomaly fold,
      // then the ×3 triple-HP pool). Speed/size stay constructor-time.
      if (player) {
        const mtick = Math.floor(state.gameTime / 6);
        if (mtick !== this.mirrorTick) {
          this.mirrorTick = mtick;
          const mdef = ENEMY_TYPES.find((t) => t.id === 'mirror');
          this.value = Math.floor(effectiveValue(player.value));
          let nhp = this.value * mdef.hpMult + mdef.hpFlat;
          if (this._class !== 'fodder') {
            nhp = Math.floor(nhp * getHpMult());
            if (this.anomaly) nhp = Math.floor(nhp * 1.3);
          }
          this.maxHp = Math.floor(nhp * 3);
          this.hp = this.maxHp;
          this.damage = Math.floor((3 + this.value * 1.2) * 5 * (this._class !== 'fodder' ? getDamageMult() : 1));
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `e = ${this.value}`, '#888', 0.8, null, 14));
        }
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'bomber') {
      this.bombTimer -= dt;
      if (this.bombTimer <= 0) {
        this.bombTimer = rand(4, 6);
        state.projectiles.push(new BombProjectile(this.x, this.y, this.value));
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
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
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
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
            player.takeDamage(this.damage * 0.6, this.type);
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
          this.x += (dx / d) * this.speed * dt * 60;
          this.y += (dy / d) * this.speed * dt * 60;
        }
        this.angle += dt * 0.5;
      }
    } else if (this.type === 'kMelee') {
      this.meleeCooldown -= dt;
      if (this.meleeTimer > 0) this.meleeTimer -= dt;
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
      const reach = this.size + player.size * 0.5 + 6;
      if (d < reach) {
        if (this.meleeCooldown <= 0) {
          this.meleeTimer = 0.18;
          player.takeDamage(this.damage * 0.4, this.type);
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
          if (canMove) {
            this.x += (dx / d) * this.speed * 0.8 * dt * 60;
            this.y += (dy / d) * this.speed * 0.8 * dt * 60;
          }
        } else if (d < this.preferredDist * 0.5) {
          if (canMove) {
            this.x -= (dx / d) * this.speed * 0.6 * dt * 60;
            this.y -= (dy / d) * this.speed * 0.6 * dt * 60;
          }
        }
        this.angle = Math.atan2(dy, dx);
      }
      if (this.shootTimer <= 0 && d < 500) {
        const angle = Math.atan2(player.y - this.y, player.x - this.x);
        state.projectiles.push(new EnemyProjectile(this.x, this.y, angle, this.value));
        this.shootTimer = (this.shootInterval || 1.0) + rand(0, this.shootIntervalRand || 1.0);
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'explosive') {
      if (this.ticking) {
        this.fuseTimer -= dt;
        if (this.fuseTimer <= 0) {
          this.explode();
          return true;
        }
      } else if (d < EXPLOSIVE_AGGRO) {
        this.ticking = true;
      }
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else if (this.type === 'vector') {
      // î orbit: position is a pure function of the player + orbitAngle, so
      // the radius stays exactly 140px even while the player moves (the
      // anti-stationary geometry). Constant angular speed — no rng.
      if (!this.vectorOrbitInit) {
        this.vectorOrbitInit = true;
        this.orbitAngle = Math.atan2(this.y - player.y, this.x - player.x);
      }
      this.orbitAngle += this.orbitSpeed * dt;
      this.x = player.x + Math.cos(this.orbitAngle) * this.orbitRadius;
      this.y = player.y + Math.sin(this.orbitAngle) * this.orbitRadius;
      // Tangential shots: perpendicular to the radius — the orbit tangent is
      // (cos(a+π/2), sin(a+π/2)) = (−sin a, cos a), i.e. the direction of
      // motion. Fixed interval, fully deterministic.
      this.vectorShotTimer -= dt;
      if (this.vectorShotTimer <= 0) {
        this.vectorShotTimer = this.vectorShotInterval + rand(0, this.vectorShotRand);
        state.projectiles.push(new EnemyProjectile(this.x, this.y, this.orbitAngle + Math.PI / 2, this.value));
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'plotter') {
      // f(x) sine path: x = baseX + amp·sin(k·t), y = baseY + speed·t. Fully
      // deterministic (self-timer, no rng, no hitstun gating — the position
      // is a pure function of time).
      this.plotT += dt;
      this.x = this.plotBaseX + this.plotAmp * Math.sin(this.plotK * this.plotT);
      this.y = this.plotBaseY + this.plotSpeed * this.plotT;
      const moved = Math.hypot(this.x - this.plotPrevX, this.y - this.plotPrevY);
      this.plotPrevX = this.x;
      this.plotPrevY = this.y;
      // Trail: one cell per trailSpacing px travelled; cells live ~1s.
      this.plotTrailAccum += moved;
      while (this.plotTrailAccum >= this.plotTrailSpacing) {
        this.plotTrailAccum -= this.plotTrailSpacing;
        this.plotTrail.push({ x: this.x, y: this.y, t: this.plotTrailLife });
      }
      for (const cell of this.plotTrail) cell.t -= dt;
      this.plotTrail = this.plotTrail.filter((c) => c.t > 0);
      // Trail damage: a per-frame distance check against the player (NOT new
      // enemy entities — the trail never touches state.enemies/_spawnQueue).
      // Phase gate respected: epsilon is the ONLY phasing exception.
      if (player && this.contactCd <= 0 &&
          !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        for (const cell of this.plotTrail) {
          if (Math.hypot(player.x - cell.x, player.y - cell.y) < this.plotTrailRadius + player.size * 0.5) {
            player.takeDamage(this.damage * 0.2, this.type);
            this.contactCd = 0.5;
            break;
          }
        }
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'tangent') {
      // Slow homing (same pattern as the standard homing branches): toward
      // the ½ clone while char 'h' and the clone is alive, else the player.
      // The clone lives on state.clone (Clone instance with x/y/hp).
      const clone = state.clone;
      let tx = player.x, ty = player.y;
      if (state.selectedChar === 'h' && clone && clone.hp > 0) {
        tx = clone.x;
        ty = clone.y;
      }
      const tdx = tx - this.x;
      const tdy = ty - this.y;
      const td = Math.hypot(tdx, tdy);
      if (td > 0 && canMove) {
        this.x += (tdx / td) * this.speed * dt * 60;
        this.y += (tdy / td) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else {
      if (d > 0 && canMove) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    }

    // W8 Task C: vector (orbit) and plotter (sine path) set their position
    // absolutely from their movement law — clamping would break the
    // radius/path invariant for a frame, so they skip it.
    if (this.type !== 'vector' && this.type !== 'plotter') {
      this.x = clamp(this.x, -20, W + 20);
      this.y = clamp(this.y, -20, H + 20);
    }

    // Edge redirect: if at clamped edge, nudge toward player. vector/plotter
    // skip it — their positions are movement-law owned.
    if (player) {
      if ((this.x <= -15 || this.x >= W + 15) || (this.y <= -15 || this.y >= H + 15)) {
        const pdx = player.x - this.x;
        const pdy = player.y - this.y;
        const pd = Math.hypot(pdx, pdy);
        if (pd > 0 && canMove && this.type !== 'vector' && this.type !== 'plotter') {
          this.x += (pdx / pd) * this.speed * 0.5 * dt * 60;
          this.y += (pdy / pd) * this.speed * 0.5 * dt * 60;
        }
      }
    }

    const finalD = Math.hypot(player.x - this.x, player.y - this.y);
    // W8 zero (Task B): contact is inert — the 0 drifts through you harmlessly.
    if (finalD < this.size * 0.5 + player.size * 0.5 && this.contactCd <= 0 && this.type !== 'zero') {
      // W8 ε EPSILON (Task C): the FIRST deliberate phasing exception — its
      // contact pierces phaseIntangible, so i-char phasing/phase-dash
      // pass-through does NOT protect from it. Every other enemy keeps
      // respecting the gate (the phaseGate check is untouched for them).
      const phaseGate = !(player.charCfg && player.charCfg.phasing && player.phaseIntangible);
      if (phaseGate || this.type === 'epsilon') {
        // Radix (√) contact deals 0.25× (per-hit shaping already weakens
        // incoming damage; its own touch is also dampened).
        player.takeDamage(this.damage * (this.type === 'radix' ? 0.25 : 0.3), this.type);
        if (this.type === 'negative') {
          player.ledgerDeficit = 3.0;
        }
        this.contactCd = 0.5;
      }
    }

    return true;
  }

  useSkills(dt, player, d) {
    this.skillTimer -= dt;
    if (this.skillTimer > 0) return;

    if (this.type === 'normal') {
      this.skillTimer = rand(4, 7);
      if (state.enemies.length < MAX_ENEMIES_HARD_CAP) {
        const count = rng() < 0.5 ? 1 : 2;
        for (let i = 0; i < count; i++) {
          const fx = this.x + rand(-40, 40);
          const fy = this.y + rand(-40, 40);
          const fodder = new Enemy(1, fx, fy, 'fast');
          fodder.size = 14;
          fodder.hp = 1;
          fodder.maxHp = 1;
          fodder.displayNumber = String(this.value % 10 + 1);
          (state._spawnQueue ||= []).push(fodder);
        }
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '+1', '#888', 0.6, null, 12));
      }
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
    if (this.dead && this.dissolveTimer <= 0) return;
    ctx.save();

    // Amicable tether (W3): faint dashed line to the live partner; brightens
    // with the 2s mutual-hit window freshness. World-space (pre-translate).
    if (this.type === 'amicable' && this.pairPartner && !this.pairPartner.dead &&
        !this.griefed && !this.pairPartner.griefed) {
      const windowFresh = Math.min(this.pairWindowT, this.pairPartner.pairWindowT);
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + 0.12 * (windowFresh / 2)})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(this.pairPartner.x, this.pairPartner.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Σ absorb telegraph (W3): dashed chain to the windup target (Task C
    // ChainLine primitive). World-space (pre-translate).
    if (this.type === 'summation' && this.sumState === 'windup' && this.sumTarget && !this.sumTarget.dead) {
      const t = 1 - this.sumWindup / this.sumWindupTime;
      ChainLine(this.x, this.y, this.sumTarget.x, this.sumTarget.y, '#00e5ff', t);
    }

    // W8 f(x) PLOTTER trail (Task C): fading world-space cells — the mobile
    // hazard trail (damage lives in update(); draw-only here). Alpha follows
    // the ~1s cell life. Balanced: own save/restore.
    if (this.type === 'plotter' && this.plotTrail.length > 0) {
      ctx.save();
      for (const cell of this.plotTrail) {
        const fade = cell.t / this.plotTrailLife;
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + 0.15 * fade})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cell.x, cell.y, this.plotTrailRadius * (0.6 + 0.4 * fade), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.translate(this.x, this.y);

    if (this.spawnTimer > 0) {
      const spawnProgress = 1 - (this.spawnTimer / 0.3);
      ctx.globalAlpha = spawnProgress;
      const spawnScale = 0.5 + spawnProgress * 0.5;
      ctx.scale(spawnScale, spawnScale);
    }

    if (this.type === 'elite') {
      // 2026-08-07 (game-improvement): cached gradient — the old code
      // allocated a radial gradient per elite per frame (dozens/frame in
      // elite waves). Rebuilt only when size changes.
      if (!this._eliteGrad || this._eliteGradSize !== this.size) {
        this._eliteGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, this.size * 1.5);
        this._eliteGrad.addColorStop(0, 'rgba(180, 150, 50, 0.12)');
        this._eliteGrad.addColorStop(1, 'rgba(180, 150, 50, 0)');
        this._eliteGradSize = this.size;
      }
      const eliteGrad = this._eliteGrad;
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
      if (this.ticking) {
        const fusePct = Math.max(0, this.fuseTimer / (this.origFuseTimer || 2.5));
        ctx.strokeStyle = `rgba(220,60,60,${0.2 + fusePct * 0.3})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 7, -Math.PI / 2, -Math.PI / 2 + fusePct * Math.PI * 2);
        ctx.stroke();
      }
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
    } else if (this.type === 'factorial') {
      // Rotating "k!" telegraph ring — the current tick count rides the ring.
      const k = Math.min(this.factorialTick, 9);
      const a = this.factRingAngle;
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 6, a, a + Math.PI * 1.4);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${k}!`, 0, -(bgSize + 7));
      // The factorial ring wraps twice once it has ticked 4+ times.
      if (this.factTicks >= 4) {
        ctx.strokeStyle = 'rgba(0,0,0,0.05)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 10, a * 1.3, a * 1.3 + Math.PI * 1.6);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (this.type === 'amicable') {
      // 2s mutual-window freshness ring: a countdown arc on each member.
      if (this.pairWindowT > 0) {
        const wp = this.pairWindowT / 2;
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + wp * 0.15})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3, -Math.PI / 2, -Math.PI / 2 + wp * Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'radix') {
      // Permanent √ ring: dashed circle with a gap + tick — reads as a root.
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, 0.2, Math.PI * 2 + 0.2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(0,0,0,0.2)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bgSize + 7, 0);
      ctx.lineTo(bgSize + 3, -4);
      ctx.moveTo(bgSize + 7, 0);
      ctx.lineTo(bgSize + 3, 4);
      ctx.stroke();
    } else if (this.type === 'lim') {
      // ε convergence counter next to the glyph — ε → 0 as shots converge.
      const rem = Math.max(0, 5 - this.limShots);
      ctx.fillStyle = `rgba(0,0,0,${rem === 0 ? 0.55 : 0.3})`;
      ctx.font = `${9 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText(`ε${rem}`, bgSize * 0.8, -this.size * 0.3);
    } else if (this.type === 'phi') {
      // Golden spiral telegraph: rotates while regenerating, stops + dims
      // during the 3s hit pause.
      const regen = this.regenTimer <= 0;
      const pulse = Math.sin(this.phiSpiralAngle * 1.7) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${regen ? 0.05 + pulse * 0.09 : 0.03})`;
      ctx.lineWidth = 1.5;
      const a0 = this.phiSpiralAngle;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, a0, a0 + Math.PI * 0.9);
      ctx.arc(0, 0, bgSize + 7, a0 + Math.PI, a0 + Math.PI * 1.5);
      ctx.stroke();
    } else if (this.type === 'pi') {
      // Emission telegraph: pulsing full ring + countdown arc while arming.
      if (this.ringTimer < 0.4) {
        const tp = 1 - this.ringTimer / 0.4;
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + tp * 0.14})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 4 + tp * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(0,0,0,${0.1 + tp * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 6, -Math.PI / 2, -Math.PI / 2 + tp * Math.PI * 2);
        ctx.stroke();
      }
      // Live rings: dashed expanding circles that fade with age.
      for (const ring of this.rings) {
        const fade = 1 - ring.t / this.ringLife;
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + 0.1 * fade})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, ring.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (this.type === 'canceller') {
      // Constant ∅ ring at the pulse radius.
      const cp = Math.sin(Date.now() * 0.004) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + cp * 0.05})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, this.cancelPulseRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Death pulse visual (0.3s): expanding ring via the shared primitive.
      if (this.cancelPulse > 0) {
        PulseRing(0, 0, this.cancelPulseRadius, '#444', 1 - this.cancelPulse / 0.3);
      }
    } else if (this.type === 'summation') {
      // Windup: pulsing ∑ glyph + bright ring. Stunned: broken dashed ring.
      if (this.sumState === 'windup') {
        const wp = 1 - this.sumWindup / this.sumWindupTime;
        const pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.02);
        ctx.strokeStyle = `rgba(0,0,0,${0.08 + wp * 0.12})`;
        ctx.lineWidth = 2 + wp * 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 4 + wp * 5, 0, Math.PI * 2 * wp);
        ctx.stroke();
        ctx.fillStyle = `rgba(0,0,0,${0.25 + 0.15 * pulse})`;
        ctx.font = `${Math.max(10, this.size * 0.35) * (state.textScale || 1)}px "Times New Roman", serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText('∑', 0, -this.size * 0.9);
      } else if (this.sumState === 'stunned') {
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (this.type === 'matrix') {
      // 3×3 grid body: nine cells over the shared pool — dead cells (killed
      // by pool loss, top-left first) go dark. Static geometry: no pulse,
      // no rng, reduce-motion safe by construction.
      const cw = this.size * 0.4;
      const gap = 2;
      const off = cw + gap;
      const cellsDead = this.matrixCellKills ? this.matrixCellKills.length : 0;
      for (let i = 0; i < 9; i++) {
        const cx = -off + (i % 3) * off;
        const cy = -off + Math.floor(i / 3) * off;
        ctx.fillStyle = i < cellsDead ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.06)';
        ctx.fillRect(cx - cw / 2, cy - cw / 2, cw, cw);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - cw / 2, cy - cw / 2, cw, cw);
      }
    } else if (this.type === 'modulus') {
      // |x| absolute-value bars: a vertical pair flanking the glyph.
      const m = bgSize + 6;
      ctx.strokeStyle = 'rgba(0,0,0,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-m, -bgSize * 0.9);
      ctx.lineTo(-m, bgSize * 0.9);
      ctx.moveTo(m, -bgSize * 0.9);
      ctx.lineTo(m, bgSize * 0.9);
      ctx.stroke();
    } else if (this.type === 'zero') {
      // 0: a faint open ring — reads as an empty, harmless glyph.
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'inverse') {
      // f⁻¹ (W8): dashed inverse ring + superscript label. Static — no
      // Date.now pulse — so it is accessibility-neutral under reduce-motion.
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText('f⁻¹', bgSize * 0.8, -this.size * 0.3);
    } else if (this.type === 'denominator') {
      // p/q (W8): bright full ring while buffed; otherwise a 1.5s idle-fill
      // arc telegraph that completes exactly as the buff triggers.
      if (this.denActive) {
        ctx.strokeStyle = 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (this.denIdleTimer > 0) {
        const fp = Math.min(1, this.denIdleTimer / 1.5);
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 4, -Math.PI / 2, -Math.PI / 2 + fp * Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'mirror') {
      // e (W8): double mirror ring — solid inner, dashed outer.
      ctx.strokeStyle = 'rgba(0,0,0,0.1)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.05)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'epsilon') {
      // ε: tight dashed double ring — the barrier that ignores i-dash
      // pass-through. Static (no pulse; accessibility-safe).
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 7, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'vector') {
      // î: faint orbit circle at orbitRadius + a tick along the current
      // tangential shot direction. The circle's alpha breathes slowly unless
      // accessibilityMode (reduce-motion) is on.
      const pulse = state.accessibilityMode ? 0 : 0.02 * Math.sin(this.orbitAngle * 2);
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + pulse})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, this.orbitRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 2;
      const ta = this.orbitAngle + Math.PI / 2;
      const tr = bgSize + 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ta) * tr, Math.sin(ta) * tr);
      ctx.lineTo(Math.cos(ta) * (tr + 6), Math.sin(ta) * (tr + 6));
      ctx.stroke();
    } else if (this.type === 'tangent') {
      // Arrow tick toward the live homing target (½ clone if char 'h' and
      // alive, else the player) — reads the escort pressure at a glance.
      const clone = state.clone;
      let tx = 0, ty = 0;
      if (state.selectedChar === 'h' && clone && clone.hp > 0) {
        tx = clone.x - this.x;
        ty = clone.y - this.y;
      } else if (state.player) {
        tx = state.player.x - this.x;
        ty = state.player.y - this.y;
      }
      const td = Math.hypot(tx, ty) || 1;
      const ux = tx / td, uy = ty / td;
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ux * (bgSize + 3), uy * (bgSize + 3));
      ctx.lineTo(ux * (bgSize + 10), uy * (bgSize + 10));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ux * (bgSize + 10), uy * (bgSize + 10));
      ctx.lineTo(ux * (bgSize + 10) - uy * 5, uy * (bgSize + 10) + ux * 5);
      ctx.moveTo(ux * (bgSize + 10), uy * (bgSize + 10));
      ctx.lineTo(ux * (bgSize + 10) + uy * 5, uy * (bgSize + 10) - ux * 5);
      ctx.stroke();
    } else if (this.type === 'plotter') {
      // f(x): a tiny formula tag rides the glyph (static; accessibility-safe).
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText('f(x)', 0, -this.size * 0.7);
    }

    if (this.anomaly) {
      // Draw-only anomaly accent: derive it from stable enemy state rather
      // than consuming the gameplay RNG (or the ambient Math.random stream).
      const glitch = (Math.abs(Math.floor(this.x + this.y + this.value)) % 10 === 0) ? 2 : 0;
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
      ctx.globalAlpha = 1;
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
    ctx.save();
    if (this.hitSquash > 0) {
      ctx.scale(1, 0.85 + 0.15 * (1 - this.hitSquash / 0.1));
    }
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
    ctx.restore();

    ctx.fillStyle = '#999';
    ctx.font = `${fontSize * 0.4 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(`(${this.value})`, 0, this.size * 0.2);

    if (this.subStamp && this.subStamp.t > 0) {
      ctx.save();
      ctx.fillStyle = '#c44';
      ctx.font = `${fontSize * 0.35 * (state.textScale || 1)}px ${this.font}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.subStamp.text, this.size * 0.75, 1);
      ctx.restore();
    }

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
  // W3 lim Converger homing (contract with Task A): the optional 5th arg is
  // `opts = { turnRate, guaranteed }` — `new EnemyProjectile(x, y, angle,
  // value, { turnRate: 1.5, guaranteed: false })`. Backward-compatible: all
  // existing 4-arg call sites get turnRate 0 and behave exactly as before.
  constructor(x, y, angle, value, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * (4 + value * 0.08);
    this.vy = Math.sin(angle) * (4 + value * 0.08);
    this.size = 5 + Math.min(value * 0.1, 5);
    this.value = value;
    this.alive = true;
    this.life = 3;
    this.trail = [];
    // Homing: turnRate is rad/s toward the player; `guaranteed: true` forces
    // the lock-on rate 25 (rad/s) and paints a 0.5s target reticle on the
    // player (reticleT). Internally stored as rad/s — update() converts.
    this.turnRate = opts.guaranteed ? 25 : (opts.turnRate || 0);
    this.guaranteed = !!opts.guaranteed;
    this.reticleT = this.guaranteed ? 0.5 : 0;
    // E2/E3: reflect and graze flags (falsy until set). reflectTarget is the
    // enemy a reflected shot homes into — EnemyProjectile never keeps a
    // shooter ref, so it is re-acquired as the nearest live enemy.
    this.reflected = false;
    this.grazed = false;
    this.reflectTarget = null;
    this.damage = 0;
  }
  // Nearest live enemy within maxDist, else null. Read-only scan of
  // state.enemies — no mutation, safe mid-frame.
  _acquireReflectTarget(maxDist) {
    let best = null;
    let bestD = maxDist;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const d = dist(this, e);
      if (d < bestD) { bestD = d; best = e; }
    }
    this.reflectTarget = best;
    if (!best) this.alive = false;
  }
  update(dt) {
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 5) this.trail.shift();

    // W3 homing: rotate velocity toward the player at `turnRate` rad/s,
    // dt-normalized. turnRate is rad/s → (turnRate / 60) rad/frame at the
    // codebase's 60fps reference → `* dt * 60` keeps it frame-rate
    // independent (net effect: turnRate * dt radians per frame). Reflected
    // shots never steer back at the player — their own flight takes over.
    if (this.turnRate > 0 && !this.reflected) {
      const player = state.player;
      if (player) {
        let cur = Math.atan2(this.vy, this.vx);
        const desired = Math.atan2(player.y - this.y, player.x - this.x);
        let diff = desired - cur;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = (this.turnRate / 60) * dt * 60;
        cur += clamp(diff, -maxTurn, maxTurn);
        const spd = Math.hypot(this.vx, this.vy);
        this.vx = Math.cos(cur) * spd;
        this.vy = Math.sin(cur) * spd;
      }
    }

    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.reticleT > 0) this.reticleT = Math.max(0, this.reticleT - dt);
    if (this.life <= 0 || this.x < -30 || this.x > W + 30 || this.y < -30 || this.y > H + 30) {
      this.alive = false;
    }
    if (!this.alive) return;
    const player = state.player;

    // E2: counter reflection — a projectile caught inside the perfect-dodge
    // window is flipped back at an enemy and becomes harmless to the player.
    // Budget (3/window, Task A) caps how many shots a single dash can bounce.
    if (!this.reflected && player && player.perfectDodgeWindow > 0 &&
        player.nearEnemyDuringDash && (player.reflectionBudget || 0) > 0 &&
        dist(this, player) < 90) {
      this.reflected = true;
      this.vx = -this.vx; this.vy = -this.vy;
      this.damage = this.value * 2;
      player.reflectionBudget -= 1;
      this._steerDelay = 1 / 60; // fly one frame along the exact flipped vector
      this._acquireReflectTarget(300);
      if (state.floatingTexts) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - 14, '÷', '#00e5ff', 0.5, null, 14));
      }
    }

    // E3: dash-through graze refund — skimming a bullet mid-dash shaves the
    // dash cooldown (once per projectile).
    if (!this.grazed && player && player.dashTimer > 0 && dist(this, player) < 60) {
      this.grazed = true;
      player.dashCooldown = Math.max(0, player.dashCooldown - 0.45);
      if (state.floatingTexts) {
        state.floatingTexts.push(new FloatingText(this.x, this.y + 14, '√', '#9a9a9a', 0.4, null, 11));
      }
    }

    // Reflected shots home into their target (or fizzle if it dies); they
    // never damage the player — the collision check below is gated.
    if (this.reflected) {
      const t = this.reflectTarget;
      if (t && !t.dead) {
        const dx = t.x - this.x;
        const dy = t.y - this.y;
        const d = Math.hypot(dx, dy);
        const hitDist = this.size + (t.size || 10) * 0.5;
        if (d < hitDist + 2) {
          t.takeDamage(this.damage, player, 'reflect');
          for (let i = 0; i < 5; i++) {
            state.particles.push(new Particle(this.x, this.y, rand(-3, 3), rand(-3, 3), rand(2, 4), '#666', rand(0.2, 0.4)));
          }
          this.alive = false;
        } else if (this._steerDelay > 0) {
          this._steerDelay -= dt;
        } else {
          const spd = Math.hypot(this.vx, this.vy);
          this.vx += (dx / d) * 140 * dt * 60;
          this.vy += (dy / d) * 140 * dt * 60;
          const ns = Math.hypot(this.vx, this.vy);
          if (ns > 0 && spd > 0) { this.vx *= spd / ns; this.vy *= spd / ns; }
        }
      } else {
        this._acquireReflectTarget(300);
      }
      return;
    }

    if (player && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible) &&
        dist(this, player) < this.size + player.size * 0.5) {
      player.takeDamage(this.value * 5.0 * getDamageMult(), 'bolt');
      for (let i = 0; i < 6; i++) {
        state.particles.push(new Particle(this.x, this.y, rand(-3, 3), rand(-3, 3), rand(2, 4), '#666', rand(0.2, 0.4)));
      }
      this.alive = false;
    }
  }
  draw() {
    for (let i = 0; i < this.trail.length; i++) {
      // E2 (Task E): reflected shots tint their trail cyan (draw-time only —
      // the reflected flag is set by update(), never rng-dependent here).
      const alpha = (i / this.trail.length) * 0.5;
      ctx.fillStyle = this.reflected ? `rgba(0,229,255,${alpha * 0.8})` : `rgba(0,0,0,${alpha})`;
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
    // E2 (Task E): reflected shots glow cyan so the bounce reads at a glance;
    // regular shots keep the black core.
    ctx.fillStyle = this.reflected ? '#00e5ff' : '#222';
    ctx.beginPath();
    ctx.arc(this.x, this.y, Math.max(3, this.size * 0.6), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#888';
    ctx.font = `${9 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(this.value, this.x, this.y - this.size - 2);

    // W3: guaranteed lim shots paint a 0.5s target reticle on the player —
    // red circle + crosshair, tracked at the player's live position. Fades
    // and shrinks as reticleT expires. The 0.005 gate kills the sub-frame
    // float remainder (alpha < 1% there) so the reticle cleanly vanishes.
    if (this.guaranteed && this.reticleT > 0.005) {
      const p = state.player;
      if (p) {
        const alpha = clamp(this.reticleT / 0.5, 0, 1);
        const r = 14 + (1 - alpha) * 6;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ff4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x - r - 5, p.y); ctx.lineTo(p.x + r + 5, p.y);
        ctx.moveTo(p.x, p.y - r - 5); ctx.lineTo(p.x, p.y + r + 5);
        ctx.stroke();
        ctx.restore();
        ctx.globalAlpha = 1;
      }
    }
  }
}


// === js/boss.js ===


// Practical sustained DPS the player brings to a boss fight (pure function,
// Agent 4 spec): pistol at its 0.18s cadence + sword at 0.5s, with counter
// and dash contributing at 0.3 weight (they're situational, not continuous).
// Null-guarded: tests construct Boss without state.player.
//
// C3 ∞ (eternalCombo) gets a flat ×1.2: its damage mult `1 + min(combo,50)*
// 0.01` is up 100% of the fight (a boss fight is one long combo — the decay
// floor keeps it ≥ 1× at all times), so it is a sustained damage change that
// belongs in practicalDPS. F!/W1/W2 are deliberately NOT folded in:
//   - F! factorial is a burst multiplier [1,2,6,24] on factStack that resets
//     on damage taken and after 2s without a kill — its uptime is play-
//     dependent and conditional, not sustained.
//   - W1 "!" Burst is a single 300px AoE on an 8s cooldown with a value
//     cost — a burst tool, not part of the continuous rotation.
//   - W2 ÷ Divide & Conquer is a 6s-CD debuff projectile with on-hit uptime
//     that varies with accuracy and spread — conditional, not sustained.
function practicalDPS(p) {
  if (!p || typeof p.value !== 'number') return 1000;
  const eff = effectiveValue(p.value);
  let dps = (14 + 0.3 * eff) / 0.18
          + (14 + 0.2 * eff) / 0.5
          + (45 + 0.75 * eff) / 0.9 * 0.3
          + (5 + 0.3 * eff) / 0.9 * 0.3;
  if (p.charCfg && p.charCfg.eternalCombo) dps *= 1.2;
  return dps;
}

// Boss pool budget: 56s of practical DPS (2026-08-07: cut 20% from 70s so
// boss fights feel snappier). Agent 4 specified 16·practicalDPS with
// takeDamage halving incoming damage (a hidden ×2 pool). That ×0.5 is
// removed (plan), so the ×2 is folded into the formula: 25.6·practicalDPS is
// exactly the same effective pool as 12.8·practicalDPS + halving.
const BOSS_HP_MULT = 25.6;
// UNDEFINED (w25) is damage-gated by the value match (~1s free window per
// ~2.5s cycle → ~40% uptime), so its pool is scaled to still land a ~56s
// fight (2026-08-07: same 20% cut): 56s × 0.4 ≈ 22.4×practicalDPS.
const UNDEFINED_HP_MULT = 22.4;
// Consecutive value-mismatched rerolls before UNDEFINED locks onto the
// player's value (the softlock escape — no zero-damage state may persist).
const UNDEFINED_LOCK_MISSES = 3;

// A3 BOSS LONG-DIVISION FRACTION: hp/max readout above the HP bar that
// simplifies via gcd ONCE at the P1→P2 phase change and stays simplified for
// the rest of the fight (the phase-change gcd becomes a fixed scale factor).
// Pure + rng-free; gcd(0, max) = max per the Euclidean definition, so hp 0
// renders "0/max" (never a divide-by-zero).
function gcd(a, b) {
  a = Math.max(0, Math.floor(a));
  b = Math.max(0, Math.floor(b));
  while (b !== 0) { const t = a % b; a = b; b = t; }
  return a;
}

// fractionText(hp, max, factor): "hp/max" reduced by the fixed phase-change
// gcd factor (1 = unreduced). Floor for display; hp clamped at 0; the
// denominator is always ≥ 1, so hp = 0 can never divide by zero.
function fractionText(hp, max, factor) {
  const g = factor > 0 ? factor : 1;
  return `${Math.max(0, Math.floor(hp / g))}/${Math.max(1, Math.floor(max / g))}`;
}

// ── W5 identities (waves 30-50) — per-identity tuning constants ──────────
// ∫ ACCUMULATOR (30): persistent chase-path zones detonating on INTEGRATE.
const ACCUM_ZONE_RADIUS = 55;
const ACCUM_LAY_INTERVAL = 1.2;   // s between zones laid under the chase path
const ACCUM_INTEGRATE_P1 = 9;     // s between integrates (P1)
const ACCUM_INTEGRATE_P2 = 6;     // s between integrates (P2 UNLEASHED)
const ACCUM_DECAY_P1 = 12;        // s a zone survives undetonated (P1)
const ACCUM_DECAY_P2 = 8;         // s a zone survives undetonated (P2)
const ACCUM_TELEGRAPH = 0.5;      // s of "zones fill black" before detonation
const ACCUM_MAX_ZONES = 24;       // arena-paint cap (bounds the memory)
const ACCUM_HOMING_TURN = 0.6;    // rad/s homing on the pre-integrate shot
// π TRANSCENDENTAL (35): expanding rings + Fibonacci-spiral hops. The boss
// draws the next 3 digits of π as its attack table (thickness / cadence).
const PI_DIGITS = '31415926535897932384626433832795028841971693993751'.split('');
const PI_RING_INTERVAL = 2.5;     // s between ring emissions
const PI_RING_START = 120;        // px starting radius (ring expands outward)
const PI_RING_MAX_R = 620;        // px radius that covers the full arena
const PI_RING_SPEED = 220;        // px/s expansion (×1.3 in P2)
const PI_RING_LIFE = 3;           // s a ring persists
const PI_RING_CAP = 6;            // max alive rings
const PI_RING_DMG = 0.4;          // damage multiplier per ring crossing
const PI_HOP_RADII = [55, 90, 145, 235, 380, 615]; // fib-ish spiral radii
const PI_HOP_SPEED = 620;         // px/s hop travel
const PI_HOPS_PER_BURST = 3;      // hops, then a closing burst at the player
// golden angle (137.5°): the Fibonacci-spiral lattice step between hops
const FIB_HOP_ANGLE = Math.PI * 2 * (1 - 1 / 1.618033988749895);
// n! GRANDFACTORIAL (40): periodic self-growth ("factorialization") ticks.
const FACT_TICK_P1 = 9;           // s between growth ticks (P1)
const FACT_TICK_P2 = 6;           // s between growth ticks (P2 UNLEASHED)
const FACT_MAX_SIZE = 240;        // px hard cap — never fills the arena
const FACT_DMG_CAP = 4;           // damage multiplier cap
const FACT_SPEED_PER_TICK = 1.04; // speed multiplier per tick
const FACT_VOLLEY_INTERVAL = 3.5; // s between P2 spread volleys
// |x| MIRROR (45): movement copies the player's delta (mirrored, 0.8×).
const MIRROR_TRACK = 0.8;         // displacement multiplier vs player delta
const MIRROR_SHOT_INTERVAL = 2.2; // s between line-reflection shots
const MIRROR_WINDUP = 0.45;       // s telegraph (aim line) before the shot
// % REMAINDER (50): digit-gated damage (even digits only) + reflect.
const REM_DIGIT_COUNT = 7;        // digits 0-6
const REM_REFLECT = 0.1;          // odd-digit hit reflect (P1)
const REM_REFLECT_P2 = 0.2;       // odd-digit hit reflect (P2 UNLEASHED)
const REM_DIGIT_PERIOD = 2.0;     // s per digit (P2 timer, independent of attacks)
const REM_VOLLEY_P1 = 3;          // shots in the P1 fan volley
const REM_VOLLEY_P2 = 5;          // shots in the P2 spiral
const REM_SPIRAL_STEP = 0.4;      // rad the P2 spiral rotates per volley
// lim THE CONVERGENCE (55): four cleanly avoided charges lock its next shots.
const CONVERGENCE_LOCK = 4;
// ∅ THE NULLSET (60): arena cancellation sectors are quarter-arena wedges.
const NULLSET_SECTOR_COUNT = 4;
// ^ THE POWER (65): landed contact damage ramps, with a counter-stun release valve.
const POWER_DAMAGE_CAP = 5;

const BOSS_IDENTITIES = {
  5:  { symbol: '+', name: 'The Adder',         symbolLabel: '+ ADDER' },
  10: { symbol: '−', name: 'The Subtractor',    symbolLabel: '− SUBTRACTOR' },
  15: { symbol: '×', name: 'Multiplier Court',  symbolLabel: '× MULTIPLIER' },
  20: { symbol: '÷', name: 'The Divider',       symbolLabel: '÷ DIVIDER' },
  25: { symbol: '?', name: 'UNDEFINED',         symbolLabel: '? UNDEFINED' },
  30: { symbol: '∫', name: 'The Accumulator',   symbolLabel: '∫ ACCUMULATOR' },
  35: { symbol: 'π', name: 'The Transcendental',symbolLabel: 'π TRANSCENDENTAL' },
  40: { symbol: 'n!', name: 'The Grandfactorial', symbolLabel: 'n! GRANDFACTORIAL' },
  45: { symbol: '|x|', name: 'The Mirror',      symbolLabel: '|x| MIRROR' },
  50: { symbol: '%', name: 'The Remainder',     symbolLabel: '% REMAINDER' },
  55: { symbol: 'lim', name: 'THE CONVERGENCE', symbolLabel: 'lim THE CONVERGENCE' },
  60: { symbol: '∅', name: 'THE NULLSET',       symbolLabel: '∅ THE NULLSET' },
  65: { symbol: '^', name: 'THE POWER',         symbolLabel: '^ THE POWER' }
};

class Boss {
  constructor(value, x, y, wave) {
    this.x = x; this.y = y;
    this.value = value;
    this.wave = wave;
    const bossWave = wave - (wave % 5) || 5;
    this.identity = BOSS_IDENTITIES[bossWave] || BOSS_IDENTITIES[5];
    // W4 BOSS GAUNTLET: boss pool ×0.8 (single-player pacing — the gauntlet
    // is five back-to-back fights with no fodder to absorb value from).
    // Folded into the practicalDPS pool at construction; normal modes keep
    // the exact baseline pool.
    const gauntletMult = (state && state.gameMode === 'gauntlet') ? 0.8 : 1;
    this.hp = Math.floor(gauntletMult * (bossWave === 25 ? UNDEFINED_HP_MULT : BOSS_HP_MULT) * practicalDPS(state.player));
    this.maxHp = this.hp;
    this.size = 60 + Math.min(value * 0.3, 40);
    this.speed = 0.4 + Math.min(value * 0.005, 0.6);
    this.damage = Math.floor((12 + 2.4 * wave) * 5);
    this.type = 'boss';
    this.font = NUMBER_FONTS[randInt(0, NUMBER_FONTS.length - 1)];
    this.angle = 0;
    this.wobble = rand(0, 100);
    this.hitFlash = 0;
    this.fractionGcd = 1;       // A3: gcd factor applied to the hp/max readout
    this.fractionFlash = 0;     // A3: gold-flash timer (s) on the phase change
    this.dead = false;
    this.dying = false;
    this.deathTimer = 0;
    this._killSoundTimeout = null;
    this.phase = 1;
    this.attackTimer = 2.0 + rand(0, 1);
    // 2026-08-07 (game-improvement): learnable attack pattern state — the
    // boss cycles a fixed sequence (readable rhythm), with distance overrides
    // and an anti-repeat rule (see the attack decision in update()).
    this.patternIndex = 0;
    this.lastWindupType = null;
    this.displayNumber = this.identity.symbol;
    this.chargeDir = 0;
    this.charging = false;
    this.chargeTimer = 0;
    this.windupTimer = 0;
    this.windupDir = 0;
    this.windupType = null;
    this.closing = false;
    this.closingTimer = 0;
    this.closingSpeed = 0;
    this.summonTimer = 0;
    this.splitTriggered = false;
    this.hazardTimer = 0;
    this.hazards = [];
    this.undefinedTimer = 0;
    this.undefinedTarget = randInt(10, 100);
    this.undefinedInvulnTimer = 0;
    this.undefinedMisses = 0;
    this.undefinedLocked = false;
    this.transitioning = false;
    this.phaseTransitionTimer = 0;
    // ── W5 identity state (initialized for every boss; inert off-identity) ──
    this.baseDamage = this.damage;
    this.factDamageMult = 1;
    // ∫ (30): persistent zones + integrate cadence
    this.accumZones = [];
    this.zoneLayTimer = ACCUM_LAY_INTERVAL;
    this.integrateTimer = ACCUM_INTEGRATE_P1;
    this.integrateTelegraph = 0;
    // π (35): expanding rings + Fibonacci-spiral hop lattice
    this.rings = [];
    this.ringTimer = PI_RING_INTERVAL;
    this.ringCount = 0;
    this.piIndex = 0;
    this.piTrio = PI_DIGITS.slice(0, 3).join('.'); // PI_DIGITS is an array of digit chars
    this.ringsPerHop = 3;
    this.ringsSinceHop = 0;
    this.hopsDone = 0;
    this.hopIndex = 0;
    this.hopTarget = null;
    this.closingWindup = 0;
    // n! (40): growth tick cadence + P2 spread volley
    this.factCount = 0;
    this.tickTimer = FACT_TICK_P1;
    this.volleyTimer = FACT_VOLLEY_INTERVAL;
    // |x| (45): mirror tracking + line-reflection shots
    this.mirrorPx = state.player ? state.player.x : 0;
    this.mirrorPy = state.player ? state.player.y : 0;
    this.mirrorWindup = 0;
    this.shotTimer = MIRROR_SHOT_INTERVAL;
    this.secondMirror = false;
    this.anchorFlash = 0;
    // % (50): remainder digit gate + P2 digit timer
    this.remainderDigit = 0;
    this.digitTimer = REM_DIGIT_PERIOD;
    this.spiralOffset = 0;
    // W8 alternate boss state (inert for W1-W7 identities).
    this.convergenceGauge = 0;
    this.convergenceLocked = false;
    this.convergenceShots = 0;
    this.nullsetSectors = [];
    this.nullsetPermanent = false;
    this.powerMultiplier = 1;
    this.powerCounterStun = 0;
    this.powerExponent = 0;
    if (bossWave === 35) this.displayNumber = this.piTrio;
    if (bossWave === 50) this.displayNumber = '0';
  }

  takeDamage(dmg, playerRef, source) {
    if (this.dead || this.dying) return false;
    playerRef = playerRef || state.player;
    const bossWave = this.wave - (this.wave % 5) || 5;
    if (bossWave === 55) {
      this.convergenceGauge = 0;
      this.convergenceLocked = false;
      this.convergenceShots = 0;
    }
    if (bossWave === 65 && source === 'counter') {
      this.powerCounterStun = 0.45;
      this.powerMultiplier = 1;
      this.powerExponent = 0;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 18, 'COUNTER-STUN', '#06a', 0.8, null, 14));
    }
    if (bossWave === 25 && this.undefinedInvulnTimer <= 0) {
      const val = Math.floor(playerRef ? playerRef.value : 0);
      if (Math.abs(val - this.undefinedTarget) > 5) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `≠ ${this.undefinedTarget}`, '#bbb', 0.3, null, 14));
        return true;
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 30, `= ${this.undefinedTarget}`, '#444', 0.5, null, 16));
      this.undefinedInvulnTimer = 1.0;
      this.undefinedMisses = 0;
      this.undefinedLocked = false;
    }
    // % REMAINDER (50): damage only lands while the displayed remainder digit
    // is EVEN. An odd digit blocks the hit and reflects a fraction back at
    // the player (the "≠" tick). Readable, RNG-free damage gating.
    if (bossWave === 65 && this.powerCounterStun <= 0) {
      const mult = Number.isFinite(this.powerMultiplier) ? this.powerMultiplier : 1;
      dmg *= mult;
    }
    if (bossWave === 50) {
      if (this.remainderDigit % 2 === 1) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `≠ ${this.remainderDigit}`, '#d44', 0.4, null, 14));
        const reflect = dmg * (this.phase === 2 ? REM_REFLECT_P2 : REM_REFLECT);
        if (playerRef && reflect > 0) playerRef.takeDamage(reflect, 'boss');
        return true;
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 30, `= ${this.remainderDigit}`, '#444', 0.5, null, 16));
    }
    this.hp -= dmg;
    if (bossWave === 65 && source !== 'counter') {
      this.powerMultiplier = Math.min(POWER_DAMAGE_CAP, (Number.isFinite(this.powerMultiplier) ? this.powerMultiplier : 1) * 1.25);
      this.powerExponent = Math.min(4, this.powerExponent + 1);
    }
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
    if (this.dead || this.dying) return;
    playerRef = playerRef || state.player;
    clearTimeout(this._killSoundTimeout);

    const remainingBosses = state.enemies.filter(e => e instanceof Boss && !e.dead && !e.dying && e !== this);
    if (this.splitTriggered) {
      // Split copies vanish instantly — the death zoom is reserved for the
      // main boss's kill moment.
      this.dead = true;
      if (remainingBosses.length === 0) {
        state.bossActive = false;
        hideBossNameplate();
      }
      state.screenShake = Math.min(state.screenShake + 2, 6);
      playKill(playerRef ? playerRef.value : 0);
      for (let i = 0; i < 12; i++) {
        const a = rand(0, Math.PI * 2);
        state.particles.push(new Particle(
          this.x + rand(-8, 8), this.y + rand(-8, 8),
          Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8),
          rand(3, 8), '#444', rand(0.4, 0.8)
        ));
      }
      return;
    }

    this.dying = true;
    this.deathTimer = 0.9;

    if (remainingBosses.length === 0) {
      state.bossActive = false;
    }
    
    state.bossesDefeated = (state.bossesDefeated || 0) + 1;
    state.screenShake = 10;
    state.flashAlpha = 0.6;
    state.hitstop = 0.15;
    // NOTE: cameraZoom is NOT set here — the dying branch in update() ramps
    // it smoothly from its current value up to 2.0 over ~0.33s, so the kill
    // reads as a zoom-in instead of a hard pop. It decays back in camera.js.
    hideBossNameplate();

    const absorbed = this.value * 3;
    playerRef.value += absorbed;
    playerRef.maxHp += absorbed * 0.24;
    state.score += absorbed * 20;
    state.kills++;
    state.combo += 5;
    state.comboTimer = 3;

    hooks.emit('bossDefeat', this);
    // W4 BOSS GAUNTLET sequencing signals (Task A → E):
    //  - 'gauntletBossDefeat' fires on every gauntlet boss kill — Task E
    //    does not even need it: the normal wave-clear check then runs
    //    endWave() → 8s rest → startWave() → the next rotated boss, all in
    //    wave.js/main.js automatically (Task E's landed win trigger is the
    //    6th bossDefeat = one full 5→10→15→20→25→5 rotation cycle).
    //  - 'gauntletClear' fires when the wave-25 identity dies — the win
    //    signal the plan requires (available to Task E's epilogue if the
    //    win should land at UNDEFINED instead of the 6th defeat). NOTE:
    //    waveState is deliberately NOT mutated here — a non-'active'
    //    waveState would block the main.js wave-clear check and starve the
    //    6th boss, deadlocking Task E's count-based win.
    if (state.gameMode === 'gauntlet') {
      hooks.emit('gauntletBossDefeat', this);
      const gWave = this.wave - (this.wave % 5) || 5;
      if (gWave === 25) hooks.emit('gauntletClear', this);
    }
    state.particles.push(new NumberCascade(this.x, this.y, this.value, '#d22'));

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

    const bossWave = this.wave - (this.wave % 5) || 5;
    const defLine = BOSS_DEFEAT_LINES[bossWave] || '...it returns to nothing.';
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 90, defLine, '#777', 3.0, null, 16));
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `ABSORBED! +${absorbed}`, '#111', 2.5, null, 36));
    playKill(playerRef ? playerRef.value : 0);
    this._killSoundTimeout = setTimeout(() => playKill(playerRef ? playerRef.value : 0), 150);
  }

  update(dt) {
    if (this.dead) return false;
    // 2026-08-07 (game-improvement): per-frame player velocity tracking for
    // lead aiming. Stored as _curPx/_curPy (this frame) + _prevPx/_prevPy
    // (last frame) so leadTarget() can predict where the player is heading
    // even on the FIRST volley (previously velocity was only sampled when a
    // volley fired, so the first shot always had zero lead).
    if (state.player) {
      this._prevPx = this._curPx ?? state.player.x;
      this._prevPy = this._curPy ?? state.player.y;
      this._curPx = state.player.x;
      this._curPy = state.player.y;
    }
    if (this.dying) {
      this.deathTimer -= dt;
      state.cameraZoom = Math.min(2.0, state.cameraZoom + dt * 6);
      if (this.deathTimer <= 0) {
        this.dead = true;
        clearTimeout(this._killSoundTimeout);
        return false;
      }
      return true;
    }
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.fractionFlash = Math.max(0, this.fractionFlash - dt);
    this.wobble += dt * 2;

    const player = state.player;
    if (!player) return true;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);
    const bossWave = this.wave - (this.wave % 5) || 5;
    const moveSpeed = this.speed * (this.phase === 2 ? 1.35 : 1);
    if (bossWave === 65 && this.powerCounterStun > 0) {
      this.powerCounterStun = Math.max(0, this.powerCounterStun - dt);
    }
    if (bossWave === 60 && this.hp <= this.maxHp * 0.3) this.nullsetPermanent = true;

    if (this.hp <= this.maxHp * 0.5 && this.phase === 1 && !this.transitioning && bossWave !== 15 && !this.secondMirror) {
      this.transitioning = true;
      this.phaseTransitionTimer = 1.0;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, '⚠ WARNING', '#ff4444', 1.2, null, 32));
    }
    if (this.transitioning) {
      this.phaseTransitionTimer -= dt;
      if (this.phaseTransitionTimer <= 0) {
        this.transitioning = false;
        this.phase = 2;
        // A3: the hp/max fraction simplifies ONCE at the phase change (via
        // gcd) and stays simplified; brief gold flash on the fraction text.
        this.fractionGcd = gcd(this.hp, this.maxHp);
        this.fractionFlash = 0.6;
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
        // |x| MIRROR P2: the second mirror joins at half HP, mirrored about
        // the opposite axis (vertical line through the arena center). Pushed
        // through _spawnQueue (mid-update spawns must never touch the live
        // enemies array directly).
        if (bossWave === 45 && player) {
          const copy = new Boss(this.value, W - player.x, H - player.y, 45);
          copy.secondMirror = true;
          copy.hp = Math.floor(this.maxHp * 0.5);
          copy.maxHp = copy.hp;
          copy.speed = this.speed * 0.9;
          (state._spawnQueue ||= []).push(copy);
          state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 60, 'MIRROR ×2', '#555', 1.2, null, 24));
        }
      }
    }

    // Attack system: every attack goes through a windup (standing telegraph)
    // BEFORE any movement, so the tell always precedes the threat. A kiting
    // player (d >= 350) gets a closing burst — a sprint faster than the
    // player — followed by a real charge; the boss never idles without a
    // pending attack while the player is alive.
    if (this.windupTimer > 0) {
      this.windupTimer -= dt;
      if (this.windupTimer <= 0) {
        if (this.windupType === 'close') {
          this.windupType = null;
          this.closing = true;
          this.closingTimer = this.phase === 2 ? 1.2 : 0.9;
          this.closingSpeed = this.speed * (this.phase === 2 ? 3.5 : 3.0);
          this.closingDir = this.windupDir;
        } else if (bossWave === 50) {
          // % REMAINDER: the charge is replaced by the fan/spiral volley —
          // the windup arc is its telegraph (digit + countdown in draw()).
          this.windupType = null;
          this.fireRemainderVolley(player);
        } else {
          this.windupType = null;
          this.charging = true;
          this.chargeDir = this.windupDir;
          this.chargeTimer = (this.phase === 2 ? 0.45 : 0.35) + rand(0, 0.2);
        }
      }
    }

    if (bossWave === 35) {
      // π TRANSCENDENTAL: rings + hops + closing burst — no shared chase or
      // charge machinery (it never chases).
      this.ringsPerHop = this.phase === 2 ? 2 : 3;
      this.updatePi(dt, player);
    } else if (bossWave === 55) {
      // THE CONVERGENCE: cleanly avoided charges are counted; four locks the
      // next attack onto the player's current position until it lands.
      if (this.convergenceLocked && this.windupTimer > 0 && player) {
        this.windupDir = Math.atan2(player.y - this.y, player.x - this.x);
      }
      this.updateConvergence(dt, player);
    } else if (bossWave === 60) {
      this.updateNullset(dt, player);
    } else if (bossWave === 65) {
      this.updatePower(dt, player);
    } else if (bossWave === 45) {
      // |x| MIRROR: movement copies the player's delta; attacks are the
      // line-reflection shots. No shared chase/charge either.
      this.updateMirror(dt, player);
    } else if (this.charging) {
      const chargeSpeed = this.speed * 4 * (this.phase === 2 ? 1.15 : 1);
      this.x += Math.cos(this.chargeDir) * chargeSpeed * dt * 60;
      this.y += Math.sin(this.chargeDir) * chargeSpeed * dt * 60;
      this.chargeTimer -= dt;
      if (this.chargeTimer <= 0) this.charging = false;
    } else if (this.closing) {
      const cdx = player.x - this.x;
      const cdy = player.y - this.y;
      const cd = Math.hypot(cdx, cdy);
      if (cd > 0) {
        this.x += (cdx / cd) * this.closingSpeed * dt * 60;
        this.y += (cdy / cd) * this.closingSpeed * dt * 60;
      }
      this.closingTimer -= dt;
      if (this.closingTimer <= 0 || cd < 300) {
        this.closing = false;
        this.windupTimer = 0.35;
        this.windupDir = Math.atan2(player.y - this.y, player.x - this.x);
        this.windupType = 'charge';
      }
    } else if (this.windupTimer <= 0) {
      this.attackTimer -= dt;
      if (this.attackTimer <= 0) {
        // 2026-08-07 (game-improvement): attack SELECTION is now a learnable
        // pattern instead of a bare distance threshold with 0-1s timing
        // jitter (which read as random hits). The boss cycles a fixed
        // sequence, overridden only for fairness (never charge from across
        // the arena, never retreat while adjacent), with an anti-repeat rule
        // so the rhythm is readable and dodgeable.
        const seq = this.phase === 2
          ? ['charge', 'close', 'charge', 'charge']
          : ['close', 'charge', 'close', 'charge'];
        let choice = seq[this.patternIndex % seq.length];
        this.patternIndex++;
        // Distance overrides win over the pattern AND the anti-repeat rule —
        // fairness first: kiting players get chased, adjacent players rushed.
        let overridden = false;
        if (d > 380) { choice = 'close'; overridden = true; }
        else if (d < 180) { choice = 'charge'; overridden = true; }
        if (!overridden && choice === this.lastWindupType && seq.length > 1) {
          choice = choice === 'charge' ? 'close' : 'charge';
        }
        this.lastWindupType = choice;
        this.attackTimer = (bossWave === 25 ? 1.5 : bossWave === 50 ? 2.2 : this.phase === 2 ? 1.6 : 2.5) + rand(0, 0.4);
        this.windupTimer = 0.35;
        this.windupDir = Math.atan2(dy, dx);
        this.windupType = choice;
        state.cameraZoom = Math.max(state.cameraZoom || 0, 0.6);
        for (let i = 0; i < 10; i++) {
          state.particles.push(new Particle(
            this.x + rand(-10, 10), this.y + rand(-10, 10),
            rand(-1, 1), rand(-1, 1),
            rand(3, 8), '#666', rand(0.4, 0.8)
          ));
        }
      }
      if (d > 0) {
        this.x += (dx / d) * moveSpeed * dt * 60;
        this.y += (dy / d) * moveSpeed * dt * 60;
      }
    }

    if (bossWave === 5) {
      this.summonTimer -= dt;
      if (this.summonTimer <= 0 && state.enemies.filter(e => !e.dead).length < 12) {
        this.summonTimer = 4.0;
        const minion = new Enemy(Math.max(1, Math.floor(this.value * 0.15)), this.x + rand(-40, 40), this.y + rand(-40, 40), 'normal');
        (state._spawnQueue ||= []).push(minion);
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
        (state._spawnQueue ||= []).push(copy);
      }
      this.hp = 0;
      this.dead = true;
      const absorbed = this.value * 3;
      if (player) {
        player.value += absorbed;
        player.maxHp += absorbed * 0.24;
      }
      state.score += absorbed * 20;
      state.kills++;
      state.combo += 5;
      state.comboTimer = 3;
      state.bossesDefeated = (state.bossesDefeated || 0) + 1;
      hooks.emit('bossDefeat', this);
      // W4 GAUNTLET: the ×-boss dies at its split — emit the gauntlet signal
      // here too so Task E's sequencing sees every gauntlet boss kill (the
      // split copies die with splitTriggered set and early-return in die(),
      // so this fires exactly once per 15-boss).
      if (state.gameMode === 'gauntlet') hooks.emit('gauntletBossDefeat', this);
      state.particles.push(new NumberCascade(this.x, this.y, this.value, '#d22'));
      state.screenShake = 10;
      state.flashAlpha = 0.6;
      state.hitstop = 0.15;
      state.cameraZoom = 2.0;
      hideBossNameplate();
      const defLine = BOSS_DEFEAT_LINES[15] || '...it returns to nothing.';
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 90, defLine, '#777', 3.0, null, 16));
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `ABSORBED! +${absorbed}`, '#111', 2.5, null, 36));
      return true;
    }

    if (bossWave === 20) {
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = 3.0;
        // 2026-08-07 (game-improvement): targeted zoning — the ÷ hazard lands
        // NEAR the player (telegraphed by the '÷ ZONE' text), cutting off the
        // escape route instead of appearing at a random arena point.
        const hx = player ? Math.max(70, Math.min(W - 70, player.x + rand(-60, 60))) : rand(80, W - 80);
        const hy = player ? Math.max(70, Math.min(H - 70, player.y + rand(-60, 60))) : rand(80, H - 80);
        this.hazards.push({ x: hx, y: hy, radius: 60, life: 4.0 });
        state.floatingTexts.push(new FloatingText(hx, hy - 20, '÷ ZONE', '#888', 0.8, null, 14));
      }
      this.hazards = this.hazards.filter(h => {
        h.life -= dt;
        if (h.life > 0 && player && Math.hypot(player.x - h.x, player.y - h.y) < h.radius) {
          player.takeDamage(this.damage * 0.3 * dt, 'boss');
        }
        return h.life > 0;
      });
    }

    if (bossWave === 25) {
      this.undefinedTimer += dt;
      if (this.undefinedTimer > 0.5) {
        this.undefinedTimer = 0;
        if (!this.undefinedLocked) {
          const v = Math.floor(player.value);
          const rangeMax = Math.max(20, Math.floor(v * 0.5 + 10));
          this.undefinedTarget = randInt(10, rangeMax);
          if (Math.abs(v - this.undefinedTarget) > 5) {
            this.undefinedMisses++;
            if (state.eventType === 'ledgerW25' && state.enemies.length + (state._spawnQueue || []).length < MAX_ENEMIES_HARD_CAP) {
              const fodder = new Enemy(1, this.x + rand(-30, 30), this.y + rand(-30, 30), 'normal');
              fodder.size *= 0.55;
              fodder.hp = Math.max(1, Math.floor(fodder.hp * 0.35));
              fodder.maxHp = fodder.hp;
              (state._spawnQueue ||= []).push(fodder);
              state._ledgerRerollTick = (state._ledgerRerollTick || -1) + 1;
            }
            if (this.undefinedMisses >= UNDEFINED_LOCK_MISSES) {
              // Softlock escape: after N unmatched rerolls, lock onto a value
              // the player can always hit — no zero-damage state may persist.
              this.undefinedLocked = true;
              this.undefinedTarget = Math.max(0, v);
              state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `LOCK: ${this.undefinedTarget}`, '#c44', 0.8, null, 14));
            }
          } else {
            this.undefinedMisses = 0;
          }
        }
      }
      this.undefinedInvulnTimer -= dt;
    }

    // ∫ ACCUMULATOR (30): lays persistent zones under its chase path and
    // INTEGRATES on a cadence — 0.5s black-fill telegraph, then ALL zones
    // detonate simultaneously (each zone detonates once and is consumed).
    if (bossWave === 30) {
      this.zoneLayTimer -= dt;
      if (this.zoneLayTimer <= 0 && this.accumZones.length < ACCUM_MAX_ZONES) {
        this.zoneLayTimer = ACCUM_LAY_INTERVAL;
        this.accumZones.push({ x: this.x, y: this.y, life: this.phase === 2 ? ACCUM_DECAY_P2 : ACCUM_DECAY_P1 });
      }
      this.accumZones = this.accumZones.filter(z => (z.life -= dt) > 0);
      if (this.integrateTelegraph > 0) {
        this.integrateTelegraph -= dt;
        if (this.integrateTelegraph <= 0) this.detonateZones(player);
      } else {
        this.integrateTimer -= dt;
        if (this.integrateTimer <= 0) {
          this.integrateTimer = this.phase === 2 ? ACCUM_INTEGRATE_P2 : ACCUM_INTEGRATE_P1;
          this.integrateTelegraph = ACCUM_TELEGRAPH;
          // Slow homing shot at the player's position BEFORE integrating —
          // it forces movement into the un-painted space.
          if (player) {
            const a = Math.atan2(player.y - this.y, player.x - this.x);
            state.projectiles.push(new EnemyProjectile(this.x, this.y, a, this.shotValue(0.5), { turnRate: ACCUM_HOMING_TURN }));
          }
        }
      }
    }

    // n! GRANDFACTORIAL (40): periodic factorialization ticks (size/damage/
    // speed grow, HP never refills) + P2 3-shot spread volley.
    if (bossWave === 40) {
      this.tickTimer -= dt;
      if (this.tickTimer <= 0) {
        this.tickTimer = this.phase === 2 ? FACT_TICK_P2 : FACT_TICK_P1;
        this.factTick();
      }
      if (this.phase === 2) {
        this.volleyTimer -= dt;
        if (this.volleyTimer <= 0) {
          this.volleyTimer = FACT_VOLLEY_INTERVAL;
          this.fireSpreadVolley(player, 3);
        }
      }
    }

    // % REMAINDER (50): P2 digits cycle on a fixed 2s timer, independent of
    // attacks (P1 advances per volley in fireRemainderVolley).
    if (bossWave === 50 && this.phase === 2) {
      this.digitTimer -= dt;
      if (this.digitTimer <= 0) {
        this.digitTimer = REM_DIGIT_PERIOD;
        this.remainderDigit = (this.remainderDigit + 1) % REM_DIGIT_COUNT;
        this.displayNumber = String(this.remainderDigit);
      }
    }

    this.x = Math.max(-60, Math.min(W + 60, this.x));
    this.y = Math.max(-60, Math.min(H + 60, this.y));

    const finalD = Math.hypot(player.x - this.x, player.y - this.y);
    if (finalD < this.size * 0.4 + player.size * 0.5) {
      if (!(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        if (bossWave === 10) {
          if (player.value > 0 && !(player.invincible > 0)) player.value = Math.max(0, player.value - this.damage * 0.5);
        } else if (bossWave === 45) {
          // |x| MIRROR contact: 0.5× damage + re-anchor — the boss snaps to
          // its mirrored position (no additional damage; the mirror geometry
          // simply resets, so contact cannot pin the player against a wall).
          player.takeDamage(this.damage * 0.5, 'boss');
          const mp = this.mirrorOf(player);
          this.x = mp.x;
          this.y = mp.y;
          this.anchorFlash = 0.3;
        } else {
          const powerMult = bossWave === 65 ? (Number.isFinite(this.powerMultiplier) ? this.powerMultiplier : 1) : 1;
          player.takeDamage(this.damage * powerMult * (this.charging ? 2 : 0.5) * (this.phase === 2 ? 1.25 : 1), 'boss');
          if (bossWave === 65) {
            this.powerMultiplier = Math.min(POWER_DAMAGE_CAP, this.powerMultiplier * 1.25);
            this.powerExponent = Math.min(4, this.powerExponent + 1);
          }
        }
      }
    }

    return true;
  }

  // W8 alternate identities. These use only dt and the existing seeded rand
  // stream; no wall-clock state is consulted by gameplay.
  updateConvergence(dt, player) {
    if (this.charging) {
      const before = Math.hypot(player.x - this.x, player.y - this.y);
      this.x += Math.cos(this.chargeDir) * this.speed * 4 * dt * 60;
      this.y += Math.sin(this.chargeDir) * this.speed * 4 * dt * 60;
      this.chargeTimer -= dt;
      if (this.chargeTimer <= 0) {
        this.charging = false;
        const after = Math.hypot(player.x - this.x, player.y - this.y);
        if (before > this.size + player.size && after > this.size + player.size) {
          this.convergenceGauge = Math.min(CONVERGENCE_LOCK, this.convergenceGauge + 1);
          if (this.convergenceGauge >= CONVERGENCE_LOCK) this.convergenceLocked = true;
        }
      }
      return;
    }
    if (this.windupTimer <= 0) {
      this.attackTimer -= dt;
      if (this.attackTimer <= 0) {
        this.attackTimer = (this.phase === 2 ? 1.4 : 2.2) + rand(0, 0.6);
        this.windupTimer = 0.35;
        this.windupDir = Math.atan2(player.y - this.y, player.x - this.x);
        this.windupType = 'charge';
      }
    }
    if (this.windupTimer > 0) {
      this.windupTimer -= dt;
      if (this.windupTimer <= 0) {
        this.charging = true;
        this.chargeTimer = 0.35;
        if (this.convergenceLocked) this.convergenceShots++;
      }
    }
    const d = Math.hypot(player.x - this.x, player.y - this.y);
    if (d > 0 && !this.charging && this.windupTimer <= 0) {
      this.x += (player.x - this.x) / d * this.speed * dt * 60;
      this.y += (player.y - this.y) / d * this.speed * dt * 60;
    }
  }

  updateNullset(dt, player) {
    const cancelled = this.nullsetPermanent ? NULLSET_SECTOR_COUNT : Math.min(NULLSET_SECTOR_COUNT, Math.floor((1 - this.hp / this.maxHp) * NULLSET_SECTOR_COUNT));
    this.nullsetSectors = Array.from({ length: cancelled }, (_, i) => i);
    const a = Math.atan2(player.y - H / 2, player.x - W / 2);
    const sector = Math.floor(((a + Math.PI) / (Math.PI * 2)) * NULLSET_SECTOR_COUNT) % NULLSET_SECTOR_COUNT;
    if (this.nullsetSectors.includes(sector) && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
      player.takeDamage(this.damage * 0.18 * dt, 'boss');
    }
    const d = Math.hypot(player.x - this.x, player.y - this.y);
    if (d > 0) { this.x += (player.x - this.x) / d * this.speed * dt * 60; this.y += (player.y - this.y) / d * this.speed * dt * 60; }
  }

  updatePower(dt, player) {
    const d = Math.hypot(player.x - this.x, player.y - this.y);
    if (this.powerCounterStun <= 0 && d > 0) { this.x += (player.x - this.x) / d * this.speed * dt * 60; this.y += (player.y - this.y) / d * this.speed * dt * 60; }
    this.attackTimer -= dt;
    if (this.attackTimer <= 0) { this.attackTimer = 2.2 + rand(0, 0.5); this.windupTimer = 0.35; this.windupDir = Math.atan2(player.y - this.y, player.x - this.x); }
  }

  // EnemyProjectile `value` that deals `this.damage * mult` on hit (the
  // projectile formula is value × 5 × getDamageMult, evaluated at hit time).
  shotValue(mult) {
    return Math.max(1, Math.round(this.damage * mult / (5 * getDamageMult())));
  }

  // ∫ ACCUMULATOR: the INTEGRATE detonation — every alive zone bursts once
  // (0.5× damage inside its radius, phaseIntangible-gated) and is consumed.
  detonateZones(player) {
    if (this.accumZones.length === 0) return;
    let playerHit = false;
    for (const z of this.accumZones) {
      if (player && !playerHit && Math.hypot(player.x - z.x, player.y - z.y) < ACCUM_ZONE_RADIUS) {
        playerHit = true;
      }
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2);
        state.particles.push(new Particle(
          z.x + Math.cos(a) * rand(0, ACCUM_ZONE_RADIUS), z.y + Math.sin(a) * rand(0, ACCUM_ZONE_RADIUS),
          Math.cos(a) * rand(2, 6), Math.sin(a) * rand(2, 6),
          rand(2, 5), '#333', rand(0.3, 0.7)
        ));
      }
    }
    if (player && playerHit && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
      player.takeDamage(this.damage * 0.5, 'boss');
    }
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, '∫!', '#333', 0.8, null, 20));
    this.accumZones = [];
  }

  // π TRANSCENDENTAL update: expanding rings (cap PI_RING_CAP), Fibonacci-
  // spiral hops, and a closing burst after PI_HOPS_PER_BURST hops. The rings
  // are arena-space objects — snapshots of positions, so mirrored rings keep
  // expanding even as the boss hops away from them.
  updatePi(dt, player) {
    for (const ring of this.rings) {
      const prevR = ring.r;
      ring.t += dt;
      ring.r += ring.speed * dt;
      if (!ring.hitPlayer && player &&
          !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        const dRing = Math.hypot(player.x - ring.x, player.y - ring.y);
        if (dRing <= ring.r && dRing > prevR - 1) {
          ring.hitPlayer = true;
          player.takeDamage(this.damage * PI_RING_DMG, 'boss');
        }
      }
    }
    this.rings = this.rings.filter(r => r.r < PI_RING_MAX_R && r.t < PI_RING_LIFE);
    this.ringTimer -= dt;
    if (this.ringTimer <= 0) {
      if (this.rings.length < PI_RING_CAP) {
        this.ringTimer = PI_RING_INTERVAL;
        this.emitPiRing();
      } else {
        this.ringTimer = 0.1; // ring slots full — retry shortly
      }
    }

    if (this.closingWindup > 0) {
      this.closingWindup -= dt;
      if (this.closingWindup <= 0) {
        this.closing = true;
        this.closingTimer = this.phase === 2 ? 1.2 : 0.9;
        this.closingSpeed = this.speed * (this.phase === 2 ? 3.5 : 3.0);
        this.closingDir = Math.atan2(player.y - this.y, player.x - this.x);
      }
    } else if (this.closing) {
      const cdx = player.x - this.x;
      const cdy = player.y - this.y;
      const cd = Math.hypot(cdx, cdy);
      if (cd > 0) {
        this.x += (cdx / cd) * (this.closingSpeed / 60) * dt * 60;
        this.y += (cdy / cd) * (this.closingSpeed / 60) * dt * 60;
      }
      this.closingTimer -= dt;
      if (this.closingTimer <= 0 || cd < 300) {
        this.closing = false;
        this.hopsDone = 0;
        this.ringsSinceHop = 0;
      }
    } else if (this.hopTarget) {
      const hdx = this.hopTarget.x - this.x;
      const hdy = this.hopTarget.y - this.y;
      const hd = Math.hypot(hdx, hdy);
      if (hd < 8) {
        this.hopTarget = null;
        this.hopsDone++;
        if (this.hopsDone >= PI_HOPS_PER_BURST) {
          this.closingWindup = 0.35;
          this.hopsDone = 0;
        }
      } else {
        this.x += (hdx / hd) * (PI_HOP_SPEED / 60) * dt * 60;
        this.y += (hdy / hd) * (PI_HOP_SPEED / 60) * dt * 60;
      }
    } else if (this.ringsSinceHop >= this.ringsPerHop) {
      this.ringsSinceHop = 0;
      this.hopTarget = this.nextHopTarget();
    }
  }

  emitPiRing() {
    const trio = PI_DIGITS.slice(this.piIndex, this.piIndex + 3);
    this.piTrio = trio;
    this.displayNumber = trio.join('.');
    const d0 = parseInt(trio[0], 10);
    const thickness = 3 + d0 * 2;
    const speed = PI_RING_SPEED * (this.phase === 2 ? 1.3 : 1);
    this.rings.push({ x: this.x, y: this.y, r: PI_RING_START, t: 0, speed, thickness, hitPlayer: false });
    this.ringsSinceHop++;
    this.ringCount++;
    this.piIndex = (this.piIndex + 1) % (PI_DIGITS.length - 3);
    if (this.phase === 2) {
      // P2 UNLEASHED: a second ring from the mirrored point across the arena.
      this.rings.push({ x: W - this.x, y: H - this.y, r: PI_RING_START, t: 0, speed, thickness, hitPlayer: false });
      this.ringsSinceHop++;
      this.ringCount++;
    }
  }

  nextHopTarget() {
    const fibR = PI_HOP_RADII[this.hopIndex % PI_HOP_RADII.length];
    const a = this.hopIndex * FIB_HOP_ANGLE;
    this.hopIndex++;
    return {
      x: clamp(W / 2 + Math.cos(a) * fibR, 60, W - 60),
      y: clamp(H / 2 + Math.sin(a) * fibR, 60, H - 60)
    };
  }

  // |x| MIRROR: the mirrored position of a point under this mirror's symmetry.
  // Main mirror = point reflection about the arena center; the P2 second
  // mirror = reflection about the vertical center line ("opposite axis").
  mirrorOf(p) {
    if (this.secondMirror) return { x: W - p.x, y: p.y };
    return { x: W - p.x, y: H - p.y };
  }

  // Anti-mirror (P2 double-prediction): both mirrors' symmetries composed —
  // point reflection then axis reflection resolves to the horizontal center
  // line reflection, so the anti-mirror of (x, y) is (x, H - y).
  antiMirrorOf(p) {
    return { x: p.x, y: H - p.y };
  }

  updateMirror(dt, player) {
    const pdx = player.x - this.mirrorPx;
    const pdy = player.y - this.mirrorPy;
    this.mirrorPx = player.x;
    this.mirrorPy = player.y;
    this.x -= pdx * MIRROR_TRACK;
    this.y -= pdy * MIRROR_TRACK;
    this.anchorFlash = Math.max(0, this.anchorFlash - dt);
    if (this.mirrorWindup > 0) {
      this.mirrorWindup -= dt;
      if (this.mirrorWindup <= 0) this.fireMirrorShot(player);
    } else {
      this.shotTimer -= dt;
      if (this.shotTimer <= 0) {
        this.shotTimer = MIRROR_SHOT_INTERVAL;
        this.mirrorWindup = MIRROR_WINDUP;
      }
    }
  }

  fireMirrorShot(player) {
    // 2026-08-07: the mirror aims at the LED of the player's reflected
    // position (mirrorOf already mirrors; the lead keeps it from being a
    // pure tracking shot that never lands).
    const lead = this.leadTarget(player);
    const base = this.phase === 2 ? this.antiMirrorOf(player) : this.mirrorOf(player);
    const target = { x: base.x + ((lead ? lead.x : player.x) - player.x), y: base.y + ((lead ? lead.y : player.y) - player.y) };
    const a = Math.atan2(target.y - this.y, target.x - this.x);
    state.projectiles.push(new EnemyProjectile(this.x, this.y, a, this.shotValue(0.5)));
  }

  // n! GRANDFACTORIAL: one factorialization tick — size ×(1+count), damage
  // ×(1+count×0.5) capped at FACT_DMG_CAP, speed ×1.04, +1 "k!" ring. HP is
  // deliberately untouched (the race is its output, not its pool).
  factTick() {
    this.factCount++;
    this.size = Math.min(FACT_MAX_SIZE, this.size * (1 + this.factCount));
    this.factDamageMult = Math.min(FACT_DMG_CAP, 1 + this.factCount * 0.5);
    this.damage = Math.floor(this.baseDamage * this.factDamageMult);
    this.speed *= FACT_SPEED_PER_TICK;
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, `n = ${this.factCount}`, '#333', 1.0, null, 20));
    for (let i = 0; i < 14; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        this.x + Math.cos(a) * this.size * 0.6, this.y + Math.sin(a) * this.size * 0.6,
        Math.cos(a) * rand(2, 5), Math.sin(a) * rand(2, 5),
        rand(3, 7), '#444', rand(0.4, 0.8)
      ));
    }
  }

  // 2026-08-07 (game-improvement): aim prediction — the boss leads its
  // volleys by the player's recent velocity so shots land where the player
  // IS GOING, not where they were. Reads as deliberate aim (dodgeable with
  // movement, punished by standing still) instead of random scatter.
  leadTarget(player, leadTime = 0.18) {
    if (!player) return null;
    // Velocity from the per-frame tracking in update() (px/s at 60fps).
    const pvx = (this._curPx ?? player.x) - (this._prevPx ?? player.x);
    const pvy = (this._curPy ?? player.y) - (this._prevPy ?? player.y);
    return {
      x: Math.max(40, Math.min(W - 40, player.x + pvx * 60 * leadTime)),
      y: Math.max(40, Math.min(H - 40, player.y + pvy * 60 * leadTime)),
    };
  }

  fireSpreadVolley(player, n) {
    if (!player) return;
    const lead = this.leadTarget(player);
    const tx = lead ? lead.x : player.x;
    const ty = lead ? lead.y : player.y;
    const baseA = Math.atan2(ty - this.y, tx - this.x);
    const spread = 0.22;
    for (let i = 0; i < n; i++) {
      state.projectiles.push(new EnemyProjectile(this.x, this.y, baseA + (i - (n - 1) / 2) * spread, this.shotValue(0.5)));
    }
  }

  // % REMAINDER: 3-shot fan volley (P1) / 5-shot rotating spiral (P2).
  // Advancing the digit is part of the attack itself (P1 cadence).
  fireRemainderVolley(player) {
    if (!player) return;
    const lead = this.leadTarget(player);
    const tx = lead ? lead.x : player.x;
    const ty = lead ? lead.y : player.y;
    const baseA = Math.atan2(ty - this.y, tx - this.x);
    if (this.phase === 2) {
      for (let i = 0; i < REM_VOLLEY_P2; i++) {
        state.projectiles.push(new EnemyProjectile(this.x, this.y, baseA + (i - (REM_VOLLEY_P2 - 1) / 2) * 0.22 + this.spiralOffset, this.shotValue(0.5)));
      }
      this.spiralOffset += REM_SPIRAL_STEP;
    } else {
      for (let i = 0; i < REM_VOLLEY_P1; i++) {
        state.projectiles.push(new EnemyProjectile(this.x, this.y, baseA + (i - 1) * 0.24, this.shotValue(0.5)));
      }
    }
    this.remainderDigit = (this.remainderDigit + 1) % REM_DIGIT_COUNT;
    this.displayNumber = String(this.remainderDigit);
  }

  draw() {
    if (this.dead) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.hitFlash > 0) ctx.globalAlpha = 0.7;
    if (this.dying) {
      const p = 1 - this.deathTimer / 0.9;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.scale(Math.max(0.2, 1 - p * 0.4), Math.max(0.2, 1 - p * 0.4));
    }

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
      // 2026-08-07 (game-improvement): the glitch used the SEEDED rng stream
      // inside draw(), so rendered frames re-ordered sim randomness (browser
      // runs diverged from headless/test runs). Now a deterministic per-frame
      // hash of (x, y, size, frame) drives the glitch — visual-only, and the
      // sim stream stays untouched.
      const f = this.glitchFrame = ((this.glitchFrame | 0) + 1) >>> 0;
      const h1 = (Math.imul(f + Math.floor(this.x * 7 + this.y * 13 + this.size), 2654435761)) >>> 0;
      const h2 = (Math.imul(h1 ^ 0x9e3779b9, 2246822519)) >>> 0;
      const glitch = (h1 % 100) < 15 ? ((h2 % 1000) / 100) - 5 : 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.06 + pulse * 0.06})`;
      ctx.lineWidth = 1.5 + ((h2 >>> 8) % 200) / 100;
      ctx.beginPath();
      ctx.arc(glitch, glitch * 0.5, this.size * (0.7 + pulse * 0.3), 0, Math.PI * 2);
      ctx.stroke();
      const h3 = (Math.imul(h2 ^ 0x85ebca6b, 2246822519)) >>> 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + ((h3 >>> 4) % 50) / 1000})`;
      ctx.setLineDash([1 + ((h3 >>> 9) % 5), 1 + ((h3 >>> 14) % 5)]);
      ctx.beginPath();
      ctx.arc(-glitch * 0.5, glitch, this.size * (0.85 + pulse * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (bossWave === 30) {
      // ∫ ACCUMULATOR glyph: the zone field (faint fills; black fills while
      // the INTEGRATE telegraph is live; arcs fade as the zone decays).
      for (const z of this.accumZones) {
        const lifeFrac = clamp(z.life / (this.phase === 2 ? ACCUM_DECAY_P2 : ACCUM_DECAY_P1), 0, 1);
        ctx.fillStyle = `rgba(0,0,0,${this.integrateTelegraph > 0 ? 0.28 : 0.04})`;
        ctx.beginPath();
        ctx.arc(z.x - this.x, z.y - this.y, ACCUM_ZONE_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + lifeFrac * 0.08})`;
        ctx.lineWidth = 1;
        ctx.setLineDash(this.integrateTelegraph > 0 ? [] : [3, 5]);
        ctx.beginPath();
        ctx.arc(z.x - this.x, z.y - this.y, ACCUM_ZONE_RADIUS, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // U5: countdown numeral (ceil of the seconds left before detonation)
        // in each zone's center while the INTEGRATE telegraph is live.
        if (this.integrateTelegraph > 0) {
          ctx.fillStyle = '#111';
          ctx.font = `bold ${13 * (state.textScale || 1)}px "Times New Roman", serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(Math.ceil(this.integrateTelegraph)), z.x - this.x, z.y - this.y);
        }
      }
      const it = this.integrateTelegraph > 0 ? this.integrateTelegraph / ACCUM_TELEGRAPH : 0;
      if (it > 0) {
        ctx.strokeStyle = `rgba(0,0,0,${0.25 + (1 - it) * 0.3})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, this.size * 0.9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - it));
        ctx.stroke();
      }
    } else if (bossWave === 35) {
      // π TRANSCENDENTAL glyph: the live ring field (thickness from the π
      // digit table) + a marker at the next Fibonacci-spiral hop target.
      for (const ring of this.rings) {
        const fade = clamp(1 - ring.t / PI_RING_LIFE, 0, 1);
        ctx.strokeStyle = `rgba(15,15,15,${0.06 + fade * 0.12})`;
        ctx.lineWidth = ring.thickness;
        ctx.beginPath();
        ctx.arc(ring.x - this.x, ring.y - this.y, ring.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      // U5: countdown numeral (ceil of the seconds before the next ring) at
      // the spawn ring's edge — plus the mirrored spawn edge in P2.
      ctx.fillStyle = '#111';
      ctx.font = `bold ${13 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.ceil(this.ringTimer)), 0, -PI_RING_START);
      if (this.phase === 2) {
        ctx.fillText(String(Math.ceil(this.ringTimer)), W - this.x * 2, H - this.y * 2 - PI_RING_START);
      }
      if (this.hopTarget) {
        ctx.strokeStyle = 'rgba(0,0,0,0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(this.hopTarget.x - this.x, this.hopTarget.y - this.y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (bossWave === 40) {
      // n! GRANDFACTORIAL glyph: countdown ring to the next tick + one
      // "k!" ring per factorial count (growing rings show the current n).
      const tickFrac = clamp(1 - this.tickTimer / (this.phase === 2 ? FACT_TICK_P2 : FACT_TICK_P1), 0, 1);
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.85, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * tickFrac);
      ctx.stroke();
      for (let i = 0; i < this.factCount; i++) {
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + i * 0.025})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, this.size * (0.45 + i * 0.16), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#333';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`n = ${this.factCount}`, 0, -this.size - 36);
    } else if (bossWave === 45) {
      // |x| MIRROR glyph: the faint center mirror-axis crosshair (the only
      // permanent arena tell) + the aim line telegraph of the mirror shot.
      const cx = W / 2 - this.x;
      const cy = H / 2 - this.y;
      ctx.strokeStyle = `rgba(90,90,90,${0.08 + (this.anchorFlash > 0 ? 0.2 : 0)})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - 60, cy); ctx.lineTo(cx + 60, cy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy - 60); ctx.lineTo(cx, cy + 60); ctx.stroke();
      if (this.mirrorWindup > 0 && state.player) {
        const target = this.phase === 2 ? this.antiMirrorOf(state.player) : this.mirrorOf(state.player);
        const len = Math.hypot(target.x - this.x, target.y - this.y);
        const a = Math.atan2(target.y - this.y, target.x - this.x);
        const prog = 1 - this.mirrorWindup / MIRROR_WINDUP;
        ctx.strokeStyle = `rgba(255,80,80,${0.15 + prog * 0.35})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        ctx.stroke();
      }
    } else if (bossWave === 55) {
      ctx.strokeStyle = 'rgba(40,100,180,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, this.size * (1 + this.convergenceGauge * 0.18), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#246'; ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`; ctx.textAlign = 'center';
      ctx.fillText(`lim ${this.convergenceGauge}/${CONVERGENCE_LOCK}`, 0, -this.size - 34);
    } else if (bossWave === 60) {
      for (const sector of this.nullsetSectors) {
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(W / 2 - this.x, H / 2 - this.y, Math.max(W, H), sector * Math.PI / 2, (sector + 1) * Math.PI / 2); ctx.closePath(); ctx.fill();
      }
    } else if (bossWave === 65) {
      ctx.strokeStyle = 'rgba(130,30,30,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, this.size * (1 + this.powerMultiplier * 0.08), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#822'; ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`; ctx.textAlign = 'center';
      ctx.fillText(`^ ×${this.powerMultiplier.toFixed(2)}`, 0, -this.size - 34);
    } else if (bossWave === 50) {
      // % REMAINDER glyph: P2 countdown arc on the digit (dark = safe to hit,
      // red = reflect) — the digit itself is drawn via displayNumber below.
      const frac = clamp(1 - this.digitTimer / REM_DIGIT_PERIOD, 0, 1);
      ctx.strokeStyle = this.remainderDigit % 2 === 0 ? 'rgba(0,0,0,0.2)' : 'rgba(220,30,30,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.05, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
    }

    const hpW = this.size * 1.6;
    const hpH = 5;
    const hpY = -this.size - 15;
    ctx.fillStyle = '#ccc';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = bossWave === 25 ? (Math.sin(Date.now() * 0.01) > 0 ? '#555' : '#222') : '#222';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);

    // A3: hp/max fraction readout above the bar — simplifies once at the
    // P1→P2 phase change and stays simplified; brief gold flash on that
    // transition (accessibilityMode keeps the static color — text-only
    // flash counts as juice). highContrast (when declared) gets dark bold
    // ink + a brighter gold flash.
    let fracColor = '#555';
    const fracFlashing = this.fractionFlash > 0 && state.accessibilityMode !== true;
    if (typeof state.highContrast !== 'undefined' && state.highContrast) {
      fracColor = fracFlashing ? '#ffd700' : '#111';
    } else if (fracFlashing) {
      fracColor = '#d4af37';
    }
    ctx.fillStyle = fracColor;
    ctx.font = `bold ${11 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(fractionText(this.hp, this.maxHp, this.fractionGcd), 0, hpY - 8);

    const fontSize = this.size * 0.5;
    ctx.font = `bold ${fontSize * (state.textScale || 1)}px ${this.font}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const glyphColor = bossWave === 50
      ? (this.remainderDigit % 2 === 0 ? '#111' : '#d22')
      : this.hitFlash > 0 ? '#c44' : this.phase === 2 ? '#d22' : '#111';
    ctx.fillStyle = glyphColor;
    ctx.fillText(this.displayNumber, 0, 2);

    ctx.fillStyle = '#555';
    ctx.font = `${fontSize * 0.3 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(this.identity.symbolLabel, 0, this.size * 0.35);

    if (bossWave === 25 && this.undefinedInvulnTimer <= 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`? = ${this.undefinedTarget}`, 0, -this.size - 36);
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

    if (this.phase === 2) {
      const p2 = Math.sin(Date.now() * 0.01) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(200,20,20,${0.1 + p2 * 0.2})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1.15 + p2 * 0.15), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(200,20,20,${0.06 + p2 * 0.12})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1.3 + p2 * 0.1), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.windupTimer > 0) {
      const progress = 1 - this.windupTimer / 0.35;
      const tellColor = this.phase === 2 ? '255,136,0' : '255,50,50';
      ctx.save();
      ctx.strokeStyle = `rgba(${tellColor},${0.15 + progress * 0.45})`;
      ctx.lineWidth = 3 + progress * 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1 + progress * 2.5), 0, Math.PI * 2);
      ctx.stroke();
      if (state.player) {
        const dir = this.windupDir;
        const len = this.size * (2 + progress * 2.5);
        ctx.strokeStyle = `rgba(${tellColor},${0.2 + progress * 0.4})`;
        ctx.lineWidth = 2 + progress * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(dir) * this.size, Math.sin(dir) * this.size);
        ctx.lineTo(Math.cos(dir) * len, Math.sin(dir) * len);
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


// ── Layout-independent input (2026-08-06 WASD fix) ─────────────────────────
// e.key reports the LETTER (layout-dependent: on AZERTY the physical W key
// reports 'z', so letter-based bindings silently die). e.code reports the
// PHYSICAL key position ('KeyW', 'Space', 'ShiftLeft'...) which is identical
// on every layout. main.js keydown/keyup record BOTH ids in window.keys;
// keyIsDown(k) accepts either, and findActionForKey uses CODE_ALIAS to match
// actions by physical position first. Exported for main.js + tests.
const CODE_ALIAS = {
  w: 'keyw', a: 'keya', s: 'keys', d: 'keyd',
  q: 'keyq', f: 'keyf', r: 'keyr', e: 'keye', tab: 'tab',
  ' ': 'space', shift: ['shiftleft', 'shiftright'],
};

function keyIsDown(k) {
  if (!window.keys) return false;
  if (window.keys[k]) return true;
  const al = CODE_ALIAS[k];
  if (!al) return false;
  return (Array.isArray(al) ? al : [al]).some((c) => !!window.keys[c]);
}
window.keyIsDown = keyIsDown;

// 0̸ NaN absorb chaos hook — W7 Task C contract (Task E wires the 1-line call
// at the main.js absorb site; C does NOT edit main.js):
//   charAbsorbMult(value) → selectedChar 'nan': value × rng(0.5, 1.5)  (mean 1.0)
//                          → any other char:       value (identity, no rng drawn)
// rng() ONLY — seed-deterministic (the W7 determinism canary). Unseeded
// randomness is forbidden here: this hook is a sim multiplier, not draw-time
// flavor.
function charAbsorbMult(value) {
  if (state.selectedChar === 'nan') return value * rand(0.5, 1.5);
  return value;
}

class KatanaPlayer {
  // ── PLACEHOLDER tuning constants — tune later ──
  // 2026-08-06 BLINK (SPACE) — replaces the removed Z-hop jump. Short-range
  // teleport: instant reposition toward the held movement direction (else the
  // aim), clamped to the arena. FAIL-FAST: if the raw destination lands
  // outside the arena, the blink still executes CLAMPED to the edge but the
  // cooldown is only the 0.5s fail penalty — punishing careless wall blinks
  // without blocking them entirely. No damage, no counter, no perfect-dodge
  // interaction: pure movement. i-frames are the 0.22s blink window; the
  // 0.10s cast is VISUAL ONLY (afterimage at origin + arrival flash) — the
  // teleport itself is instant at call time, so the player is never
  // stationary/vulnerable mid-cast. Fully deterministic: no rng, no Date.now.
  static BLINK_RANGE = 230;      // teleport distance (px)
  static BLINK_CD = 2.2;         // cooldown after a successful blink (s)
  static BLINK_FAIL_CD = 0.5;    // cooldown after an out-of-bounds (clamped) blink (s)
  static BLINK_IFRAME = 0.22;    // i-frames granted by a blink (s)
  static BLINK_CAST = 0.10;      // visual cast/telegraph duration (s); teleport is instant
  static DASH_DIST = 150;        // dash travel distance (px)
  static DASH_TIME = 0.12;       // dash duration (s)
  static DASH_CD = 0.9;          // dash cooldown (s)
  static DASH_IFRAME = 0.18;     // i-frames granted by dash (s)
  static PISTOL_CD = 0.18;       // pistol cooldown (s)
  // 3-step sword combo. Step lock cadence keeps single-target DPS within ±20%
  // of the old 360° swing (28/s): see Task C report DPS table.
  static SWORD_CD = 0.5;         // cooldown (s) after the step-3 finisher
  static STEP_LOCK = 0.5;        // cooldown (s) between steps 1→2, 2→3
  static STEP_DMG = [14, 14, 20];          // base damage per step (value-scaled below)
  // 2026-08-06 sword direction rework: EVERY step is centered on the CURRENT
  // aim — the old step-2 reversal (angle + π) is gone, so the player can
  // direct every swing. Step 1 = forward slash (110°), step 2 = return slash
  // over the SAME arc zone sweeping the opposite rotational direction around
  // the same aim axis (110°), step 3 = wide finisher (230° — deliberately NOT
  // a full 360° spin, so the aim still matters on the finisher). Radians:
  // 110° = 1.91986…, 230° = 4.01425…. STEP_DMG + 0.2·eff scaling is the
  // balance contract and is UNCHANGED.
  static STEP_ARC = [
    (110 * Math.PI) / 180,
    (110 * Math.PI) / 180,
    (230 * Math.PI) / 180,
  ];
  static STEP_HITSTOP = [0.03, 0.05, 0.08]; // hitstop on a landed step
  static WINDUP = 0.08;          // anticipation before active frames (aim-locked)
  static SWING_ACTIVE = 0.18;    // active sweep frames after the windup
  static SWING_DURATION = 0.26;  // WINDUP + SWING_ACTIVE per step
  // The delayed hit resolves when the blade crosses the arc CENTER —
  // WINDUP + SWING_ACTIVE/2 = 0.17s in (mid-sweep), so damage connects
  // exactly when the blade visually reaches the aim axis (see update()).
  static COMBO_TIMEOUT = 0.8;    // combo resets if no step lands within this (s)
  // Aim assist: swing centers within 30° of the raw aim snap to a nearby
  // enemy's angle (see _snapSwingAngle). Pure function of state, no rng.
  static AIM_SNAP_HALF = (30 * Math.PI) / 180;
  static FINISHER_KNOCKBACK = 14; // px push away from the player on finisher hit
  // (2026-08-07: 14px was barely readable vs the 120px slash radius; the +
  // stance's knockback identity needs a real shove. Tests use the constant.)
  static PISTOL_DMG = 14;        // base pistol damage (scaled by effectiveValue)
  static SWORD_DMG = 14;         // step-1/2 base damage — same as the pistol (scaled by effectiveValue)
  static COUNTER_BASE = 45;      // counter base damage
  static COUNTER_SCALE = 0.75;   // counter damage per effectiveValue (Task A spec)
  static COUNTER_TELEPORT_RANGE = 260; // max teleport distance on counter (px)
  static SLASH_RADIUS = 120;     // melee hit radius
  static MOVE_SPEED = 3.4;       // top-down move speed
  static PERFECT_DODGE_WINDOW = 1.2;
  static DASH_NEAR_DIST = 65;    // enemy.size + this = perfect-dodge trigger range
  // φ Phi: golden-angle (137.5°) echo arc offset — draw-only cosmetic (the
  // hit arc in _applySwingHit is untouched). See draw() slashActive block.
  static GOLDEN_ANGLE = (137.5 * Math.PI) / 180;
  static HURT_HITSTOP = 0.04;    // player hurt feedback
  static HURT_SHAKE = 2.5;
  static HURT_FLASH = 0.25;      // red vignette duration
  static REGEN = 0.02;           // HP per (dt*60) tick ≈ 1.2 HP/s @ 60Hz
  static REGEN_SLOPE = 0.006;    // +0.6% of maxHp per second (balance study
                                 // 2026-08-11): flat regen ≈ 0.2–0.5%/s of a
                                 // late-game pool — irrelevant against 50–60%
                                 // hits. Scaled term keeps early game ≈ HEAD
                                 // (+0.5 HP/s @ 85) and makes later pools
                                 // (300+) self-sustaining between waves.
  // ── Wave-7 characters (Task A: √2 Radical + π Pi) ──
  // √2 Radical (rootRamp): consecutive hits on the SAME enemy ramp the
  // damage ×ROOT_RAMP per hit, capped at ROOT_MAX_STACKS; hitting any other
  // enemy or idling ROOT_IDLE seconds resets. Stack math: hit 1 = base
  // ×0.75 × 1.414^0; hit n = ×0.75 × 1.414^(n-1); the cap (×4 stacks = the
  // 4th ramp step) is ×0.75 × 1.414^4 = ×0.75 × 4 = ×3 total.
  static ROOT_BASE = 0.75;
  static ROOT_RAMP = 1.414;
  static ROOT_MAX_STACKS = 4;
  static ROOT_IDLE = 0.8;
  // π Pi (piWheel): a circumference arc spins at PI_WHEEL_REV rev/s at
  // radius 70 + 0.2eff, dealing PI_WHEEL_DMG + 0.15eff per enemy swept, with
  // a PI_WHEEL_CD per-enemy cooldown. The sword is the fallback weapon:
  // ×PI_SWORD_MULT damage with a PI_STEP_LOCK_CHANCE to lock the combo step.
  static PI_WHEEL_REV = 2;
  static PI_WHEEL_RADIUS = 70;
  static PI_WHEEL_RADIUS_SCALE = 0.2;
  static PI_WHEEL_DMG = 10;
  static PI_WHEEL_DMG_SCALE = 0.15;
  static PI_WHEEL_CD = 0.33;
  static PI_WHEEL_HALF_ARC = 0.6;   // angular half-width of the drawn arc
  static PI_SWORD_MULT = 0.85;
  static PI_STEP_LOCK_CHANCE = 0.2;
  // ── OPERATORS stances (2026-08-06 Wave B2) ──
  // Sword deflect (ALL stances): during SWING_ACTIVE frames the blade
  // destroys EnemyProjectiles within SLASH_RADIUS — steps 1-2 destroy 1 per
  // swing, step 3 destroys up to 3 (Katana Zero bullet-deflect identity).
  // The = Equalizer stance adds a PARRY window over the first 180ms of a
  // swing: every EnemyProjectile within 120px is destroyed AND reflected
  // back as a player-owned homing bolt, internal 0.9s cd.
  static PARRY_WINDOW = 0.18;   // parry window from the swing start (s)
  static PARRY_RADIUS = 120;    // parry reflect radius (px)
  static PARRY_CD = 0.9;        // internal parry cooldown (s)
  static PARRY_REFLECT_MULT = 0.5; // reflect bolt damage = projectile.value × this
  static SWAP_CD = 0.35;        // stance swap cooldown (s)
  static OP_SWORD_STEP3_BONUS = 120; // step-3 arc = swordArcDeg + 120 (cap 230°)

  constructor(charId) {
    const charCfg = CHARACTERS[charId] || CHARACTERS['0'];
    this.charCfg = charCfg;
    this.size = 40;
    this.baseSize = 40;
    this.x = W / 2;
    this.y = H / 2;
    this.value = charCfg.startValue || 0;
    this.maxHp = charCfg.maxHp || 85;
    this.hp = this.maxHp;

    // Movement feel (PLACEHOLDER — keep property name `speed` for wasd.test)
    this.speed = KatanaPlayer.MOVE_SPEED;

    // Cooldowns / timers read by other modules
    this.invincible = 0;
    this.perfectDodgeWindow = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    // BLINK (SPACE, 2026-08-06): cooldown + the 0.10s visual cast telegraph.
    // bufferedBlink queues a SPACE press made during another action (sword
    // swing / dash / step lock) — update() executes it the moment no action
    // is active (mirrors bufferedSword). blinkOrigin/blinkDest are the
    // afterimage + arrival-flash positions while the telegraph plays.
    this.blinkCooldown = 0;
    this.blinkCast = 0;
    this.bufferedBlink = false;
    this.blinkOrigin = null;
    this.blinkDest = null;
    this.pistolCooldown = 0;
    // W4 SQUARE (Task E): true while the LMB pistol charge is in progress
    // (main.js mousedown/mouseup own the lifecycle). READ by the main.js
    // auto-fire gate (suppressed while charging) and the move-speed ×0.85
    // below; the charge seconds themselves live on state.pistolCharge.
    this.pistolCharging = false;
    this.swordCooldown = 0;
    this.attackDuration = 0;
    this.bufferedSword = null;
    this.bufferedSwordAge = 0;
    this.killCounter = 0;
    // φ Phi: wired from the character entry (lifestealPct: 0.382). The
    // consume point is _healLifesteal() at each damage-dealt site below.
    this.lifestealPct = charCfg.lifestealPct || 0; // default 0
    this.phaseIntangible = false; // default false
    this.reflectionBudget = 3;    // reflections per dash window (consumed by enemy-projectile.js)

    // Aim + slash visuals
    this.angle = 0;
    this.slashAngle = 0;
    this.slashRadius = KatanaPlayer.SLASH_RADIUS;
    this.slashActive = false;
    this.swingArc = 0; // arc snapshot taken at swing start (OPERATORS)
    this.dashing = false;
    this.dashDir = { x: 0, y: 0 };
    this.nearEnemyDuringDash = null;

    // 3-step combo state
    this.comboStep = 1;
    this.currentStep = 1;
    this.lastSwingTime = 0;
    this.swingHitDone = true;    // no pending delayed hit
    this.swingDuration = KatanaPlayer.SWING_DURATION;

    // Hurt feedback
    this.hurtFlash = 0;

    // Visual trail state (reused by draw())
    this.trail = [];
    this.dashTrail = [];

    // Buffs kept minimal (no relics/skills in this workstream)
    this.dmgBuff = 1;
    this.dmgBuffTimer = 0;
    this.speedBuff = 1;
    this.speedBuffTimer = 0;
    this.shieldHp = 0;
    this.dashHitSet = new Set();

    // ── Wave-2 powerup buff flags (constructor-initialized: a fresh player
    // per run auto-resets all of them; nothing lazy on the player).
    this.integralBuffTimer = 0;   // ∫ Integral: each hit queues a burn DoT
    this.x10BuffTimer = 0;        // ×10 Multiply: damage ×1.4 (absorb side: Task B)
    this.rootBuffTimer = 0;       // √ Extract Root: 4th hit on an enemy ×2.5
    this.divFieldTimer = 0;       // ÷ Divide Field: enemies within 250px ×1.5
    this.limitBuffTimer = 0;      // ∞ Limit: combo freeze (consumed by Task E)
    this.partialHits = 0;         // ∂ Partial Derivative: next 3 attacks add a 50% hit
    this.piBuffTimer = 0;         // π Circumference: all 3 sword steps sweep 360°
    this.burnQueue = [];          // ∫ queued DoT entries {enemy, dps, t}
    this.hitCounts = new Map();   // √ per-enemy hit counters
    // ℤ Integers (intg): per-enemy mod-3 hit counters — every 3rd direct hit
    // on the SAME enemy fires a 110px AoE burst (see _trackIntgHit). Reset on
    // target switch or 0.8s idle (mirrors the √2 root cadence).
    this.intgHits = new Map();    // enemy → hit count (0..2)
    this.intgIdleTimer = 0;       // 0.8s idle → clear the map
    this.intgLastTarget = null;   // last enemy hit (target switch resets)

    // Wave-2 skills
    this.burstCooldown = 0;       // W1 "!" Factorial Burst cooldown (8s)
    this.burstWindup = 0;         // W1 windup timer (aim-locked, dt-based)
    this.burstStartHp = 0;        // W1 hp at windup start (hurt → fires at 50%)
    this.burstAim = 0;            // W1 aim locked at cast time
    this.divideCooldown = 0;      // W2 ÷ Divide & Conquer cooldown (6s)

    // W3 √ Root Reel state (Task D)
    this.reelCooldown = 0;        // W3 Root Reel cooldown (4s)
    this.reelTether = null;       // active tether {x1,y1,x2,y2,t} — drawn by draw()

    // C5 F! Factorial stack state
    this.factStack = 0;           // 0-4 → damage mult [1,2,6,24]
    this.factIdleTimer = 0;       // 2s without a kill resets the stack
    this.lastKillsSeen = 0;       // state.kills delta detector

    // ── Wave-7 character state (Task A; per-player, auto-reset per run) ──
    // √2 Radical ramp: current target + ramp count + idle window.
    this.rootTarget = null;       // enemy the ramp is focused on
    this.rootStacks = 0;          // 0-4 ramp steps applied (0 = first hit)
    this.rootIdleTimer = 0;       // counts down to the 0.8s idle reset
    // π Pi wheel: rotating arc angle + per-enemy last-hit timestamps.
    this.piWheelAngle = 0;        // radians; 2 rev/s
    this.piWheelLastHit = new Map(); // enemy → state.gameTime of last hit

    // ── OPERATORS stances (2026-08-06 Wave B2) ──
    // math-symbol weapon stances: `operators` is the OWNED set (unlock order
    // = data/operators.js ARRAY ORDER — the swap cycle and the HUD indicator
    // rely on it), activeOpIndex points at the live stance.
    this.operators = ['add'];
    this.activeOpIndex = 0;
    this.swapCooldown = 0;        // TAB stance-swap cooldown
    this.parryCd = 0;             // = stance parry internal cooldown
    this.deflectedCount = 0;      // sword-deflect kills this swing (budget by step)
    this.subtractDrainThisVolley = 0; // − lifedrain heals landed this volley (cap 3)
  }

  // ── OPERATORS helpers ─────────────────────────────────────────────────────
  // The active operator config (data/operators.js); unknown/missing ids fall
  // back to the starter stance so a corrupt saved run can never lose the gun.
  activeOperator() {
    return getOperator(this.operators[this.activeOpIndex]) || getOperator('add');
  }

  // TAB / E: cycle the active stance over the OWNED operators (2026-08-07:
  // dir=-1 gives a reverse cycle via the E binding — with 6 stances, forward
  // only meant up to 5 taps to reach = (parry) mid-fight). 0.35s swap
  // cooldown prevents accidental double-swaps; FloatingText shows the symbol.
  swapOperator(dir = 1) {
    if (this.swapCooldown > 0 || this.operators.length < 2) return false;
    this.swapCooldown = KatanaPlayer.SWAP_CD;
    const n = this.operators.length;
    this.activeOpIndex = ((this.activeOpIndex + (dir < 0 ? n - 1 : 1)) % n);
    const op = this.activeOperator();
    state.floatingTexts.push(new FloatingText(
      this.x, this.y - this.size - 30, op.symbol, '#111', 0.8, null, 26
    ));
    if (typeof playSelect === 'function') playSelect();
    return true;
  }

  // Wave-milestone unlock (wave.js startWave): pushes the operator into the
  // owned set (idempotent) and plays the banner. The 'TAB to swap stance'
  // subtitle fires on the FIRST unlock only (wave 3).
  unlockOperator(id) {
    if (this.operators.includes(id)) return false;
    this.operators.push(id);
    const op = getOperator(id);
    if (op) {
      state.floatingTexts.push(new FloatingText(
        W / 2, H / 2 - 80, `${op.symbol} ${op.name.toUpperCase()} UNLOCKED`, '#111', 1.6, null, 24
      ));
      if (typeof playSelect === 'function') playSelect();
      if (this.operators.length === 2) {
        state.floatingTexts.push(new FloatingText(
          W / 2, H / 2 - 45, 'TAB to swap stance', '#555', 1.6, null, 14
        ));
      }
    }
    return true;
  }

  // Per-operator sword arcs: steps 1-2 use swordArcDeg, step 3 widens it by
  // +120° capped at 230° (the default + stance reproduces 110/110/230 exactly).
  _stepArcRad(step) {
    const op = this.activeOperator();
    const deg = step === 3 ? Math.min(op.swordArcDeg + KatanaPlayer.OP_SWORD_STEP3_BONUS, 230) : op.swordArcDeg;
    return (deg * Math.PI) / 180;
  }

  // ÷ split-on-kill / missile fragments: 3 OperatorFragments at 0.4× dmg,
  // deterministic ±0.5 rad offsets around `baseAngle`.
  _spawnDivideFragments(x, y, dmg, baseAngle) {
    for (let i = 0; i < 3; i++) {
      const a = baseAngle + (i - 1) * 0.5;
      state.projectiles.push(new OperatorFragment(x, y, a, dmg * 0.4));
    }
  }

  // Small deterministic spark for a deflected/parried projectile (no rng).
  _spawnDeflectSpark(x, y) {
    const a = Math.atan2(y - this.y, x - this.x);
    for (let i = 0; i < 3; i++) {
      const sa = a + (i - 1) * 0.9;
      state.particles.push(new Particle(
        x, y, Math.cos(sa) * 2.5, Math.sin(sa) * 2.5, 2.5,
        i % 2 === 0 ? '#999' : '#d4a017', 0.25
      ));
    }
  }

  // Sword deflect + = stance parry, called every frame while a swing is in
  // flight (see update()). Deterministic: scans state.projectiles in order,
  // resolves up to the step budget, plays playBlock() per resolve.
  // The = Equalizer parry runs from the PRESS ITSELF (during the windup too)
  // for the first PARRY_WINDOW (0.18s) of the swing, gated by the 0.9s
  // internal cd and by the swing not having resolved yet: it destroys every
  // EnemyProjectile within PARRY_RADIUS and spawns a player-owned
  // OperatorHomingBolt (damage = value × 0.5, aimed at the nearest enemy).
  // The generic deflect (ALL stances) runs during the SWING_ACTIVE frames
  // only, within SLASH_RADIUS: steps 1-2 destroy up to 1 per swing; STEP 3
  // REFLECTS — each destroyed projectile spawns a player-owned
  // OperatorHomingBolt at its position (damage = projectile base value, life
  // 0.6s) aimed at the nearest enemy (the Katana-Zero "send it back" moment).
  // Deflects and reflects share the step-3 budget of 3.
  _deflectProjectiles() {
    const elapsed = this.swingDuration - this.attackDuration;
    const inActive = elapsed >= KatanaPlayer.WINDUP &&
      elapsed < KatanaPlayer.WINDUP + KatanaPlayer.SWING_ACTIVE;

    const op = this.activeOperator();

    // = Equalizer parry window: from the press (elapsed 0) through
    // PARRY_WINDOW, while the swing is unresolved — the full 180ms is real
    // (during the windup too), not clipped to the active frames.
    if (op.id === 'equals' && this.parryCd <= 0 && !this.swingHitDone &&
        elapsed < KatanaPlayer.PARRY_WINDOW) {
      let reflectedAny = false;
      for (const proj of [...state.projectiles]) {
        if (!(proj instanceof EnemyProjectile) || !proj.alive) continue;
        if (Math.hypot(proj.x - this.x, proj.y - this.y) > KatanaPlayer.PARRY_RADIUS) continue;
        proj.alive = false;
        reflectedAny = true;
        this._spawnDeflectSpark(proj.x, proj.y);
        const target = opNearestEnemy(proj.x, proj.y);
        const ang = target
          ? Math.atan2(target.y - proj.y, target.x - proj.x)
          : Math.atan2(-proj.vy, -proj.vx); // no enemy: send it back the way it came
        state.projectiles.push(new OperatorHomingBolt(
          proj.x, proj.y, ang, proj.value * KatanaPlayer.PARRY_REFLECT_MULT
        ));
      }
      if (reflectedAny) {
        this.parryCd = KatanaPlayer.PARRY_CD;
        if (typeof playBlock === 'function') playBlock();
      }
    }

    // Generic deflect (ALL stances): SWING_ACTIVE frames only. Steps 1-2:
    // destroy-only, budget 1. Step 3: reflect — destroy + spawn a
    // player-owned homing bolt at the projectile's position, base damage,
    // 0.6s life. Both count toward the same step-3 budget of 3.
    if (!inActive) return;
    const budget = this.currentStep === 3 ? 3 : 1;
    if (this.deflectedCount >= budget) return;
    for (const proj of [...state.projectiles]) {
      if (this.deflectedCount >= budget) break;
      if (!(proj instanceof EnemyProjectile) || !proj.alive) continue;
      if (Math.hypot(proj.x - this.x, proj.y - this.y) > KatanaPlayer.SLASH_RADIUS) continue;
      proj.alive = false;
      this.deflectedCount++;
      this._spawnDeflectSpark(proj.x, proj.y);
      if (this.currentStep === 3) {
        const target = opNearestEnemy(proj.x, proj.y);
        const ang = target
          ? Math.atan2(target.y - proj.y, target.x - proj.x)
          : Math.atan2(-proj.vy, -proj.vx);
        state.projectiles.push(new OperatorHomingBolt(
          proj.x, proj.y, ang, proj.value, { life: 0.6 }
        ));
      }
      if (typeof playBlock === 'function') playBlock();
    }
  }

  update(dt) {
    this.lastSwingTime += dt;
    // Decay timers
    this.pistolCooldown = Math.max(0, this.pistolCooldown - dt);
    this.swordCooldown = Math.max(0, this.swordCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.blinkCooldown = Math.max(0, this.blinkCooldown - dt);
    this.blinkCast = Math.max(0, this.blinkCast - dt);
    this.invincible = Math.max(0, this.invincible - dt);
    this.perfectDodgeWindow = Math.max(0, this.perfectDodgeWindow - dt);
    this.attackDuration = Math.max(0, this.attackDuration - dt);
    this.burstCooldown = Math.max(0, this.burstCooldown - dt);
    this.divideCooldown = Math.max(0, this.divideCooldown - dt);
    this.reelCooldown = Math.max(0, this.reelCooldown - dt);
    this.integralBuffTimer = Math.max(0, this.integralBuffTimer - dt);
    this.x10BuffTimer = Math.max(0, this.x10BuffTimer - dt);
    this.rootBuffTimer = Math.max(0, this.rootBuffTimer - dt);
    this.divFieldTimer = Math.max(0, this.divFieldTimer - dt);
    this.limitBuffTimer = Math.max(0, this.limitBuffTimer - dt);
    this.piBuffTimer = Math.max(0, this.piBuffTimer - dt);
    this.swapCooldown = Math.max(0, this.swapCooldown - dt);
    this.parryCd = Math.max(0, this.parryCd - dt);

    // Counter window ends when the perfect-dodge window expires — NOT at dash
    // end (the window outlives the 0.12s dash by ~1.08s, so the RMB counter
    // stays alive for the whole 1.2s). E2 (Task E): the reflection budget
    // also resets here — a fresh window always starts with the full 3
    // bounces (enemy-projectile.js consumes it; dash() pre-seeds it, and the
    // close resets it, so a window can never leak budget across dashes).
    if (this.perfectDodgeWindow <= 0) {
      this.nearEnemyDuringDash = null;
      this.reflectionBudget = 3;
    }

    // Buffered sword swing fires when the cooldown clears; age is gameplay
    // time, not wall-clock time, so paused/slow frames remain deterministic.
    if (this.bufferedSword) {
      this.bufferedSwordAge -= dt;
      if (this.swordCooldown <= 0) {
        if (this.bufferedSwordAge >= 0) this._doSwing(this.bufferedSword.angle);
        this.bufferedSword = null;
        this.bufferedSwordAge = 0;
      } else if (this.bufferedSwordAge <= 0) {
        this.bufferedSword = null;
        this.bufferedSwordAge = 0;
      }
    }

    // Powerup buff decay
    if (this.dmgBuffTimer > 0) {
      this.dmgBuffTimer -= dt;
      if (this.dmgBuffTimer <= 0) {
        this.dmgBuffTimer = 0;
        this.dmgBuff = 1;
      }
    }
    if (this.speedBuffTimer > 0) {
      this.speedBuffTimer -= dt;
      if (this.speedBuffTimer <= 0) {
        this.speedBuffTimer = 0;
        this.speedBuff = 1;
      }
    }
    if (this.charCfg && this.charCfg.phasing && this.dashTimer <= 0) {
      this.phaseIntangible = false;
    }

    // ∫ Integral burn DoT ticks (dt-based; 'burn' source — Task B suppresses
    // prime-combo advance and fraction splits for it, like 'bomb').
    for (let i = this.burnQueue.length - 1; i >= 0; i--) {
      const b = this.burnQueue[i];
      if (!b.enemy || b.enemy.dead) { this.burnQueue.splice(i, 1); continue; }
      b.t -= dt;
      if (b.t <= 0) { this.burnQueue.splice(i, 1); continue; }
      b.enemy.takeDamage(b.dps * dt, this, 'burn');
    }

    // C5 F! Factorial: stack on kills (state.kills delta), reset after 2s idle.
    if (this.charCfg && this.charCfg.factorial) {
      const killsNow = state.kills || 0;
      if (killsNow !== this.lastKillsSeen) {
        this.lastKillsSeen = killsNow;
        this.factIdleTimer = 2;
        if (this.factStack < 4) {
          this.factStack++;
          state.floatingTexts.push(new FloatingText(
            this.x, this.y - this.size - 30,
            `${this.factStack}! = ${[1, 2, 6, 24][this.factStack - 1]}×`,
            '#333', 1.0, null, 16
          ));
        }
      } else if (this.factStack > 0) {
        this.factIdleTimer -= dt;
        if (this.factIdleTimer <= 0) this.factStack = 0;
      }
    }

    // √2 Radical: 0.8s without a hit resets the ramp (target + stacks).
    if (this.charCfg && this.charCfg.rootRamp && this.rootTarget) {
      this.rootIdleTimer -= dt;
      if (this.rootIdleTimer <= 0) {
        this.rootTarget = null;
        this.rootStacks = 0;
      }
    }

    // π Pi: the rotating circumference arc sweeps enemies every frame.
    if (this.charCfg && this.charCfg.piWheel) this._updatePiWheel(dt);

    // ℤ Integers: 0.8s idle clears the per-enemy mod-3 hit counters.
    if (this.intgIdleTimer > 0) {
      this.intgIdleTimer -= dt;
      if (this.intgIdleTimer <= 0) {
        this.intgIdleTimer = 0;
        this.intgHits.clear();
        this.intgLastTarget = null;
      }
    }

    // e Euler: value compounds at e/100 per second. EXACT formula:
    //   value += value × (e/100) × dt   (e = Math.E ≈ 2.71828 → 0.0271828/s)
    // The spec's "~1.718%/s" is loose prose for the slow-start economy — the
    // e/100 formula is authoritative (1s tick from 100 → 102.7182…). Pure dt
    // math, zero rng: seed-deterministic by construction. With absorbMult 0.6
    // (data/characters.js, Task A) early game trails Zero; the compound curve
    // overtakes it late (≈2× Zero's by spec §III).
    if (state.selectedChar === 'euler') {
      this.value += this.value * (Math.E / 100) * dt;
    }

    // BLINK buffering (2026-08-06): a SPACE press queued during another
    // action (sword swing, step lock, dash) executes here the moment no
    // action is active — exactly like bufferedSword above. The queued blink
    // never expires and is idempotent (re-pressing SPACE while buffered just
    // re-sets the flag). Deterministic: pure timer/flag math, no rng.
    if (this.bufferedBlink &&
        this.swordCooldown <= 0 && this.attackDuration <= 0 &&
        this.dashTimer <= 0 && !this.dashing) {
      this.bufferedBlink = false;
      this._startBlink();
    }

    // Dash movement
    if (this.dashTimer > 0) {
      const dashSpd = KatanaPlayer.DASH_DIST / KatanaPlayer.DASH_TIME;
      this.x += this.dashDir.x * dashSpd * dt;
      this.y += this.dashDir.y * dashSpd * dt;
      this.dashTimer -= dt;
      this.invincible = Math.max(this.invincible, KatanaPlayer.DASH_IFRAME);
      this.dashTrail.push({ x: this.x, y: this.y, alpha: 0.6, size: rand(0.85, 1.05) });
      if (this.dashTimer <= 0) {
        this.dashing = false;
        // nearEnemyDuringDash survives the dash end: the counter window
        // (perfectDodgeWindow) decides when it clears (see above).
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
      if (moveUp.some(k => keyIsDown(k))) dy = -1;
      if (moveDown.some(k => keyIsDown(k))) dy = 1;
      if (moveLeft.some(k => keyIsDown(k))) dx = -1;
      if (moveRight.some(k => keyIsDown(k))) dx = 1;
      if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }
      // W4 SQUARE (Task E): move speed ×0.85 while the LMB charge is held —
      // the cost of carrying a charge; released (or cancelled) instantly
      // restores full speed. Deterministic — no rng.
      const chargeSlow = this.pistolCharging ? 0.85 : 1;
      this.x += dx * this.speed * (this.speedBuff || 1) * chargeSlow * dt * 60;
      this.y += dy * this.speed * (this.speedBuff || 1) * chargeSlow * dt * 60;
    }

    // Clamp to arena
    this.x = clamp(this.x, this.size / 2, W - this.size / 2);
    this.y = clamp(this.y, this.size / 2, H - this.size / 2);

    // Delayed swing hit: damage lands when the blade crosses the arc CENTER —
    // mid-sweep, WINDUP + SWING_ACTIVE/2 = 0.17s into the swing, so the hit
    // connects exactly when the blade visually reaches the aim axis (the
    // single-instant wedge test in _applySwingHit fires once, no sweeping
    // hitbox). No attackDuration guard: a large dt may decay the whole swing
    // in one frame, and the pending hit must still resolve — at the end of
    // the swing at latest.
    if (!this.swingHitDone) {
      const elapsed = this.swingDuration - this.attackDuration;
      if (elapsed >= KatanaPlayer.WINDUP + KatanaPlayer.SWING_ACTIVE / 2) {
        this._applySwingHit();
        this.swingHitDone = true;
      }
    }

    // OPERATORS sword deflect/parry (2026-08-06): during the SWING_ACTIVE
    // frames the blade destroys EnemyProjectiles within SLASH_RADIUS (steps
    // 1-2: 1 per swing, step 3: up to 3); the = stance adds a 180ms parry
    // window at the swing start that reflects everything within 120px.
    // Purely projectile-side — it never touches the mid-sweep hit resolution
    // above or the enemy wedge test in _applySwingHit.
    if (this.slashActive && this.attackDuration > 0) {
      this._deflectProjectiles();
    }

    // W1 "!" Factorial Burst windup: fires on expiry; if the player took
    // damage during the windup it fires at 50% (no cancel).
    if (this.burstWindup > 0) {
      this.burstWindup -= dt;
      if (this.burstWindup <= 0) {
        this.burstWindup = 0;
        this._fireBurst(this.hp < this.burstStartHp);
      }
    }

    // Natural HP regen — dt-normalized; frozen during hitstop / counter
    // slow-mo and while UNDEFINED BLEED is active (state.permanentShrink —
    // set by main.js Task E at wave ≥ 80, reset in initGame).
    if (this.hp < this.maxHp && state.hitstop <= 0 && state.perfectDodgeTimeDilation <= 0 && !state.permanentShrink) {
      this.hp = Math.min(this.maxHp, this.hp + (KatanaPlayer.REGEN + this.maxHp * KatanaPlayer.REGEN_SLOPE) * dt * 60);
    }

    // Aim toward mouse when not dashing; locked during a swing windup so the
    // arc direction is a commitment (the burst windup locks its cast aim too).
    // The lock spans exactly the windup (elapsed < WINDUP ⟺ attackDuration >
    // SWING_DURATION - WINDUP): once the blade starts sweeping, slashAngle is
    // already fixed, so the aim is free to track the mouse for the next
    // swing. dt-independent — a huge dt that decays the whole swing in one
    // frame also resolves the pending hit (above) and releases the lock.
    if (!this.dashing) {
      if (this.burstWindup > 0) {
        this.angle = this.burstAim;
      } else {
        const windupLock = !this.swingHitDone &&
          this.attackDuration > KatanaPlayer.SWING_DURATION - KatanaPlayer.WINDUP;
        if (windupLock) {
          this.angle = this.slashAngle;
        } else {
          this.angle = Math.atan2(
            (window.mouseY || H / 2) - this.y,
            (window.mouseX || W / 2) - this.x
          );
        }
      }
    }

    // Value-based size growth — value contribution to the hitbox is capped
    this.size = this.baseSize + Math.min(this.value * 0.3, 60);

    // Slash visual active flag
    this.slashActive = this.attackDuration > 0;

    // Fade dash trail
    this.dashTrail = this.dashTrail.filter(g => { g.alpha -= dt * 3.5; return g.alpha > 0; });

    // W3 √ Root Reel tether ages out (~0.3s life, then the draw no-ops)
    if (this.reelTether) {
      this.reelTether.t -= dt;
      if (this.reelTether.t <= 0) this.reelTether = null;
    }

    // Feedback timers
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
  }

  // ── Combat ──────────────────────────────────────────────────────────────

  // Shared damage multiplier for the 3 katana-player damage sites (pistol,
  // sword, counter). Task E mirrors it at the dash-contact site in main.js.
  // `enemy` is optional: only the per-enemy buffs (√ root, ÷ field) use it.
  _damageMult(enemy) {
    let mult = (this.dmgBuff || 1) * (this.charCfg && this.charCfg.doubleDmg ? 2 : 1);
    if (this.charCfg && this.charCfg.eternalCombo) {
      mult *= 1 + Math.min(state.combo, 50) * 0.01;
    }
    if (this.charCfg && this.charCfg.factorial) {
      // factStack 0→1×, 1→1!, 2→2!, 3→6, 4→24 (cap)
      mult *= [1, 1, 2, 6, 24][this.factStack] || 1;
    }
    if (this.charCfg && this.charCfg.intgMod3) {
      // ℤ Integers: base damage ×0.9
      mult *= 0.9;
    }
    // 0̸ NaN: chaos damage roll ×rng(0.4–1.8) — mean 1.1 (range midpoint).
    // Formula: 0.4 + rng() × 1.4. rng() ONLY (seed-deterministic — the W7
    // determinism canary); unseeded randomness is forbidden in sim multipliers.
    // Applied on every char damage site (pistol, sword, counter) exactly like
    // the 'inf'/'fact' mults above — one rng draw per hit target.
    if (state.selectedChar === 'nan') {
      mult *= rand(0.4, 1.8);
    }
    if (this.x10BuffTimer > 0) mult *= 1.4;
    // √2 Radical: base ×0.75, and consecutive hits on the SAME enemy ramp
    // ×1.414 per hit (cap ×4 stacks = ×0.75 × 1.414⁴ = ×3 total). The first
    // hit on an enemy uses stack 0 (×0.75 × 1); hitting ANY other enemy
    // resets the target and the stack. The idle reset lives in update().
    if (this.charCfg && this.charCfg.rootRamp) {
      mult *= KatanaPlayer.ROOT_BASE;
      if (enemy && !enemy.dead) {
        this.rootIdleTimer = KatanaPlayer.ROOT_IDLE;
        if (this.rootTarget !== enemy) {
          this.rootTarget = enemy;
          this.rootStacks = 0;
        }
        mult *= Math.pow(KatanaPlayer.ROOT_RAMP, this.rootStacks);
        this.rootStacks = Math.min(this.rootStacks + 1, KatanaPlayer.ROOT_MAX_STACKS);
      }
    }
    if (enemy && !enemy.dead) {
      if (this.divFieldTimer > 0 && Math.hypot(enemy.x - this.x, enemy.y - this.y) < 250) {
        mult *= 1.5;
      }
      if (this.rootBuffTimer > 0) {
        const n = (this.hitCounts.get(enemy) || 0) + 1;
        this.hitCounts.set(enemy, n >= 4 ? 0 : n);
        if (n >= 4) mult *= 2.5;
      }
    }
    return mult;
  }

  // 0̸ NaN: cooldown chaos ×rng(0.7–1.3) — mean 1.0 (range midpoint).
  // Formula: 0.7 + rng() × 0.6. Applied at the sword/pistol cooldown SET
  // sites (scale the value at set-time); dash keeps its base cooldown.
  // rng() ONLY (seed-deterministic); identity for every other char so the
  // exact base-cooldown assertions elsewhere stay exact.
  _chaosCooldown(base) {
    if (state.selectedChar === 'nan') return base * rand(0.7, 1.3);
    return base;
  }

  // ∫ Integral: queue a 3s burn DoT at 10% of the hit's damage.
  _queueBurn(enemy, dmg) {
    if (this.integralBuffTimer > 0 && enemy && !enemy.dead) {
      this.burnQueue.push({ enemy, dps: dmg * 0.1, t: 3 });
    }
  }

  // ℤ Integers: per-enemy mod-3 hit counter — every 3rd direct hit on the
  // SAME enemy fires the 110px AoE burst. Target switch or 0.8s idle resets
  // (mirrors the √2 root cadence). Called only from the direct weapon sites
  // (sword/pistol/counter) — burst/DoT/skill damage never re-arms the
  // counter, so bursts can never chain into bursts.
  _trackIntgHit(enemy) {
    if (!(this.charCfg && this.charCfg.intgMod3)) return;
    if (enemy.dead) return;
    if (this.intgLastTarget && this.intgLastTarget !== enemy) {
      this.intgHits.clear();
    }
    this.intgLastTarget = enemy;
    this.intgIdleTimer = 0.8;
    const n = (this.intgHits.get(enemy) || 0) + 1;
    if (n >= 3) {
      this.intgHits.set(enemy, 0);
      this._applyMod3Burst(enemy);
    } else {
      this.intgHits.set(enemy, n);
    }
  }

  // ℤ Integers mod-3 burst: 110px AoE at the target — 0.25× the target's
  // maxHp, capped at 60 + 0.4×effectiveValue — damaging OTHER enemies from
  // the pre-burst snapshot (never the target, never mid-loop spawn mutation).
  // Deterministic: no rng, no Date.now. The `≡ 0 (mod 3)` pop is a plain
  // FloatingText (textScale-aware via FloatingText).
  _applyMod3Burst(target) {
    const eff = effectiveValue(this.value);
    const dmg = Math.min(0.25 * target.maxHp, 60 + 0.4 * eff);
    for (const e of [...state.enemies]) {
      if (e.dead || e === target) continue;
      if (Math.hypot(e.x - target.x, e.y - target.y) < 110 + (e.size || 10) * 0.5) {
        e.takeDamage(dmg, this, 'mod3');
        this._healLifesteal(dmg);
      }
    }
    state.particles.push(new ExpandingRing(target.x, target.y, '#d4a017'));
    state.floatingTexts.push(new FloatingText(
      target.x, target.y - (target.size || 10) - 25,
      '≡ 0 (mod 3)', '#d4a017', 0.9, null, 18
    ));
  }

  // φ Phi: lifesteal consume point — heals `lifestealPct` (0.382 for φ) of
  // the damage dealt, capped at maxHp. No-op for every other character
  // (lifestealPct defaults to 0 in the constructor). The existing per-kill
  // heal in enemy.js die() (maxHp × lifestealPct) is untouched.
  _healLifesteal(dmg) {
    if (this.lifestealPct > 0 && dmg > 0 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + dmg * this.lifestealPct);
    }
  }

  shootPistol(angle) {
    // W4 SQUARE (Task E): a plain tap is a tier-1 shot — the charged path is
    // the single implementation (chargeSec 0 → tier 1, byte-identical rng
    // stream to the pre-W7 behavior: 4 muzzle draws, then _damageMult per
    // hit).
    return this.fireChargedPistol(angle, 0);
  }

  // W4 SQUARE (Task E): the charged pistol — one hitscan on release, damage
  // scaled by the charge tier. Tiers: < 0.3s → ×1 (tap), 0.3–0.6s → ×2,
  // ≥ 0.6s → ×4 (charge seconds cap at 1.0 in main.js — full charge).
  // Tiers 2+ PENETRATE: the hitscan hits every enemy along the line (sorted
  // by distance, beam drawn to the farthest hit); the beam is thicker
  // (3/6/9px). Per-hit effects mirror the tap path (lifesteal, intg, burn,
  // partial, finisher); the shared _damageMult applies per enemy so char
  // mults/chaos hold. Muzzle draws are identical for every tier (4), so the
  // rng stream stays deterministic per shot. Dash does NOT cancel the charge
  // (the release still fires — dash-cancel disabled per W7 spec).
  fireChargedPistol(angle, chargeSec) {
    if (this.perfectDodgeWindow > 0) {
      if (this.executeCounter(angle)) return true;
    }
    if (this.pistolCooldown > 0) return false;
    // OPERATORS (2026-08-06): the active stance owns the gun — its rechargeS
    // replaces the pistol cooldown (the NaN chaos-cooldown wrapper is kept).
    // For the default + stance rechargeS === PISTOL_CD, so this is identical.
    const op = this.activeOperator();
    this.pistolCooldown = this._chaosCooldown(op.rechargeS);

    const tier = chargeSec >= 0.6 ? 4 : chargeSec >= 0.3 ? 2 : 1;

    // W5 ≠ Mismatch (Task D): an armed nextShotUnequal flag (counter kill)
    // is consumed the moment the shot fires — hit or miss — and the primary
    // hit ignores shields + imaginary mid-phase intangibility. Projectile
    // stances carry it through the shared volley context below.
    const ignoreShield = !!state.nextShotUnequal;
    state.nextShotUnequal = false;

    const muzzleLen = this.size * 0.3;
    const muzzleX = this.x + Math.cos(angle) * muzzleLen;
    const muzzleY = this.y + Math.sin(angle) * muzzleLen;

    // muzzle flash (gold — 2026-08-07 palette sweep; the player's action
    // language is ledger-gold, cyan is reserved for enemy/foreign effects)
    for (let i = 0; i < 4; i++) {
      const a = angle + rand(-0.3, 0.3);
      state.particles.push(new Particle(
        muzzleX, muzzleY,
        Math.cos(a) * rand(4, 8), Math.sin(a) * rand(4, 8),
        rand(2, 5), '#d4a017', rand(0.1, 0.3)
      ));
    }

    // 2026-08-07: per-stance signature SFX instead of the shared playGun —
    // each operator stance now reads as its own weapon.
    if (typeof playStanceAdd === 'function') {
      const p = op.gunType;
      if (p === 'beam') playStanceAdd();
      else if (p === 'missiles' || p === 'missile') playStanceMultiply();
      else if (p === 'pellets') playStanceSubtract();
      else if (p === 'blackhole') playStanceRoot();
      else if (p === 'homing') playStanceEquals();
      else playGun();
    } else {
      playGun();
    }
    Camera.kick(2, angle + Math.PI); // recoil pushes against the shot direction

    // ── OPERATORS dispatch ──────────────────────────────────────────────────
    // beam (add): the existing hitscan path — byte-identical for the default
    // stance (op.dmgMult 1.0 folds in as identity).
    if (op.gunType === 'beam') {
      // hitscan along angle: collect EVERY enemy on the line (tier 1 keeps
      // the classic nearest-only behavior; tiers 2+ penetrate the full line).
      const range = 600;
      const hits = [];
      for (const enemy of state.enemies) {
        if (enemy.dead) continue;
        const dx = enemy.x - muzzleX;
        const dy = enemy.y - muzzleY;
        const proj = dx * Math.cos(angle) + dy * Math.sin(angle);
        if (proj > 0 && proj < range) {
          const perp = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
          // Hit corridor (GoCombat 2026-08-11): the tap (tier 1) corridor
          // widened from 0.6·size+6 to 1.2·size+8 — the old ±21-24px
          // needle forced a through-the-center aim at the 400-600px range
          // where enemies live before converging, and organic tap fire
          // landed ZERO hits in browser repro (user complaint: "enemies are
          // not dying"). The tap is single-hit (hits.slice(0,1)), so this is
          // pure aim forgiveness: DPS-per-hit, tier math, and the rng stream
          // are untouched. CHARGED tiers (2+) keep the validated 0.6·size+6
          // corridor — they PENETRATE every enemy on the line, so widening
          // them would silently amplify swarm damage (a balance change the
          // aim-feel fix must not ride on; Judge challenge 2026-08-11).
          const corridor = tier === 1 ? enemy.size * 1.2 + 8 : enemy.size * 0.6 + 6;
          if (perp < corridor) hits.push({ enemy, proj });
        }
      }
      hits.sort((a, b) => a.proj - b.proj);
      const lineHits = tier >= 2 ? hits : hits.slice(0, 1);
      const farthest = lineHits.length ? lineHits[lineHits.length - 1].enemy : null;

      const beamEndX = farthest ? farthest.x : muzzleX + Math.cos(angle) * range;
      const beamEndY = farthest ? farthest.y : muzzleY + Math.sin(angle) * range;
      // W4 (Task E): beam thickness by tier — 3 (tap) / 6 (×2) / 9 (×4).
      const beamWidth = tier === 1 ? 3 : tier === 2 ? 6 : 9;
      state.particles.push(new LaserTracer(muzzleX, muzzleY, beamEndX, beamEndY, '#d4a017', beamWidth));

      let landedAny = false;
      let partialApplied = false;
      for (const { enemy } of lineHits) {
        const dmg = op.dmgMult * (KatanaPlayer.PISTOL_DMG + effectiveValue(this.value) * 0.3) * this._damageMult(enemy) * tier;
        const landed = enemy.takeDamage(dmg, this, 'pistol', ignoreShield);
        if (landed !== false) {
          landedAny = true;
          this._healLifesteal(dmg);
          this._trackIntgHit(enemy);
        }
        this._queueBurn(enemy, dmg);
        if (!partialApplied && this.partialHits > 0) {
          enemy.takeDamage(dmg * 0.5, this);
          this.partialHits--;
          partialApplied = true;
        }
        if (enemy.dead) {
          this.killCounter++;
          this.spawnKillFinisher(enemy.x, enemy.y);
        }
      }
      if (landedAny) playHit();
      return true;
    }

    // Non-beam stances: base volley damage = op.dmgMult × pistol base × tier;
    // _damageMult applies PER ENEMY HIT inside each projectile class (exactly
    // like the beam loop above). The shared `volley` context carries the
    // ignoreShield flag and the one-∂-per-volley partial second hit.
    const baseDmg = op.dmgMult * (KatanaPlayer.PISTOL_DMG + effectiveValue(this.value) * 0.3) * tier;
    const volley = { partialApplied: false, ignoreShield };

    // missiles (multiply: 5 homing) / missile (divide: 1 straight, splits).
    if (op.gunType === 'missiles' || op.gunType === 'missile') {
      const n = op.spellsPerCast;
      // spreadDeg is a HALF-WIDTH (design: ±8° / ±5.7°): the outer projectiles
      // sit at exactly ±spreadRad, the rest fan evenly between them.
      const spreadRad = (op.spreadDeg * Math.PI) / 180;
      for (let i = 0; i < n; i++) {
        // deterministic formation: (i − (n−1)/2) / ((n−1)/2) · spreadRad → the
        // volley spans exactly ±spreadRad around the aim.
        const off = n > 1 ? (i - (n - 1) / 2) / Math.max(1, (n - 1) / 2) * spreadRad : 0;
        state.projectiles.push(new OperatorMissile(muzzleX, muzzleY, angle + off, baseDmg, {
          homing: op.gunType === 'missiles', // multiply acquires + steers
          split: op.gunType === 'missile',   // divide explodes into 3 fragments
          life: op.gunType === 'missiles' ? 1.5 : 1.2,
          maxTravel: op.gunType === 'missile' ? 600 : 0,
          symbol: op.symbol,
          volley,
        }));
      }
      return true;
    }

    // pellets (subtract: 5 lifedrain pellets, ±5.7° half-width cone).
    if (op.gunType === 'pellets') {
      this.subtractDrainThisVolley = 0; // fresh volley → fresh 3-heal cap
      const n = op.spellsPerCast;
      const spreadRad = (op.spreadDeg * Math.PI) / 180;
      for (let i = 0; i < n; i++) {
        // Same half-width formation as the missiles: outer pellets at exactly
        // ±spreadRad, the rest fan evenly between them.
        const off = n > 1 ? (i - (n - 1) / 2) / Math.max(1, (n - 1) / 2) * spreadRad : 0;
        state.projectiles.push(new OperatorPellet(muzzleX, muzzleY, angle + off, baseDmg, { volley }));
      }
      return true;
    }

    // blackhole (root): gravity well at the TRUE aim point — (window.mouseX,
    // window.mouseY) when both are numbers, else the 320px-along-the-aim-ray
    // fallback (tests / non-mouse inputs). Always arena-clamped to 40..W-40 /
    // 40..H-40 so the well never spawns half-off-screen.
    if (op.gunType === 'blackhole') {
      let bx, by;
      if (typeof window.mouseX === 'number' && typeof window.mouseY === 'number') {
        bx = window.mouseX;
        by = window.mouseY;
      } else {
        const bhDist = 320;
        bx = this.x + Math.cos(angle) * bhDist;
        by = this.y + Math.sin(angle) * bhDist;
      }
      bx = clamp(bx, 40, W - 40);
      by = clamp(by, 40, H - 40);
      state.projectiles.push(new OperatorBlackHole(bx, by));
      return true;
    }

    // homing (equals): nearest-enemy seeking bolt.
    if (op.gunType === 'homing') {
      state.projectiles.push(new OperatorHomingBolt(muzzleX, muzzleY, angle, baseDmg, { volley }));
      return true;
    }

    return true;
  }

  // R2 ROUND UP (Task E): the cash-out — a 200px burst at the player dealing
  // 40 + 0.3×effectiveValue (base) to every enemy inside, scaled per-enemy
  // by the shared _damageMult (char mults / chaos hold, exactly like the
  // pistol). The +20 heal + 'ROUND UP +20 HP' text is the SHARED milestone
  // path (main.js _applyRoundUpHeal — the combo-25 Set guard fires it once,
  // so the cashout can never double-heal); the internal 8s cd is set by
  // main.js. PURE: no rng here — deterministic per rng() stream.
  roundUpCashout() {
    const dmg = 40 + 0.3 * effectiveValue(this.value);
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < 200 + (e.size || 10) * 0.5) {
        e.takeDamage(dmg * this._damageMult(e), this, 'roundup');
      }
    }
    state.particles.push(new ExpandingRing(this.x, this.y, '#111'));
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 40, 'ROUND UP!', '#111', 1.2, null, 24, true));
  }

  swingSword(angle) {
    if (this.perfectDodgeWindow > 0 && this.nearEnemyDuringDash && !this.nearEnemyDuringDash.dead) {
      if (this.executeCounter(angle)) return true;
    }
    if (this.swordCooldown > 0) {
      this.bufferedSword = { angle };
      this.bufferedSwordAge = Math.max(0.3, this.swordCooldown);
      return false;
    }
    return this._doSwing(angle);
  }

  _doSwing(angle) {
    // Combo timeout is tracked in gameplay seconds by update(), not wall time.
    if (this.lastSwingTime > KatanaPlayer.COMBO_TIMEOUT) this.comboStep = 1;
    const step = this.comboStep;
    // 2026-08-06 direction control: EVERY step is centered on the CURRENT
    // aim (optionally snapped to a nearby enemy by _snapSwingAngle). The old
    // step-2 reversal (angle + π) is gone — step 2 is a return slash over the
    // SAME arc zone, sweeping the opposite rotational direction around the
    // same aim axis. Step 3 stays a wide (230°) finisher, not a spin.
    const center = this._snapSwingAngle(angle);
    this.currentStep = step;
    this.comboStep = step; // current step until the hit resolves
    this.swordCooldown = this._chaosCooldown(step === 3 ? KatanaPlayer.SWORD_CD : KatanaPlayer.STEP_LOCK);
    this.swingDuration = KatanaPlayer.SWING_DURATION;
    this.attackDuration = this.swingDuration;
    this.slashAngle = center;
    this.slashActive = true;
    this.swingHitDone = false;
    this.lastSwingTime = 0;
    // OPERATORS: fresh deflect budget per swing (steps 1-2: 1, step 3: 3).
    this.deflectedCount = 0;

    // OPERATORS (2026-08-06 review): SNAPSHOT the swing arc at swing start —
    // draw() and _applySwingHit read this.swingArc, so TAB-ing to another
    // stance mid-swing cannot retroactively change the drawn arc or the hit
    // wedge. (Fallback to _stepArcRad for pre-snapshot state in old saves.)
    this.swingArc = this._stepArcRad(step);

    if (typeof playSlash === 'function') playSlash();
    else playHitConfirm(1);

    // The single animated sweep trail tracing this step's arc (one per swing,
    // 0.3s life — the only trail particle; the draw() cut arc + blade line
    // are drawn on top of it). The arc comes from the ACTIVE OPERATOR stance
    // (default + = 110°/110°/230°; the step-3 widening is +120° capped 230°).
    // Step 2 sweeps the OPPOSITE rotational direction (whip-back): the trail
    // mirrors around the aim axis via the SlashTrail `reverse` option.
    state.particles.push(new SlashTrail(
      this.x, this.y, center, this.slashRadius,
      this._stepArcRad(step),
      step === 3 ? '#ffd700' : '#d4a017', 0.3,
      { reverse: step === 2 }
    ));
    return true;
  }

  // 2026-08-06 aim assist (optional, deterministic): if an enemy is within
  // SLASH_RADIUS + enemy.size*0.5 of the player AND within 30° of the raw aim
  // angle, the swing center snaps to that enemy's angle — the nearest-to-aim
  // enemy wins. Pure function of state: zero rng, zero Date.now, so the
  // seeded rng stream is untouched. Used by _doSwing ONLY (the perfect-dodge
  // counter executeCounter tracks its own target and is NOT snapped).
  _snapSwingAngle(angle) {
    let snapped = null;
    let bestDiff = KatanaPlayer.AIM_SNAP_HALF;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d >= KatanaPlayer.SLASH_RADIUS + (enemy.size || 0) * 0.5) continue;
      const ang = Math.atan2(enemy.y - this.y, enemy.x - this.x);
      let diff = Math.abs(ang - angle) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < bestDiff) { bestDiff = diff; snapped = ang; }
    }
    return snapped === null ? angle : snapped;
  }

  _applySwingHit() {
    const step = this.currentStep || 1;
    const r = this.slashRadius;
    // π Pi (Task A): the sword is the fallback weapon — ×0.85 damage, and a
    // 20% step-lock: the swing locks up entirely (no damage, the combo does
    // NOT advance; the wheel stays the weapon). One rng() draw per swing.
    const piWheel = !!(this.charCfg && this.charCfg.piWheel);
    if (piWheel && rng() < KatanaPlayer.PI_STEP_LOCK_CHANCE) {
      return false;
    }
    // π Circumference: while the buff is up, every step sweeps the full 360°.
    // Otherwise the arc comes from the SNAPSHOT taken at swing start
    // (this.swingArc — set by _doSwing; fallback for pre-snapshot state). A
    // mid-swing TAB swap cannot retroactively change the hit wedge. Default +
    // = 110°/110°/230° — byte-identical to the old STEP_ARC table.
    const sweep = this.piBuffTimer > 0 ? Math.PI * 2 : (this.swingArc || this._stepArcRad(step));
    const center = this.slashAngle;
    const baseDmg = KatanaPlayer.STEP_DMG[step - 1] + effectiveValue(this.value) * 0.2;
    const op = this.activeOperator();
    let hit = false;
    let killedAny = false;
    for (const enemy of [...state.enemies]) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < r + enemy.size * 0.5) {
        const ang = Math.atan2(enemy.y - this.y, enemy.x - this.x);
        let diff = Math.abs(ang - center) % (Math.PI * 2);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        // π Circumference (piBuffTimer) sweeps the full 2π and hits
        // everything; otherwise the single-instant wedge is ±sweep/2 around
        // the center — step 1/2: ±55° (110° arc), step 3: ±115° (230°
        // finisher — wide, but NOT the full circle).
        if (sweep >= Math.PI * 2 || diff <= sweep / 2) {
          const dmg = baseDmg * this._damageMult(enemy) * (piWheel ? KatanaPlayer.PI_SWORD_MULT : 1);
          const landed = enemy.takeDamage(dmg, this, 'melee');
          if (landed !== false) {
            hit = true;
            state.particles.push(new HitSpark(enemy.x, enemy.y, dmg, step === 3 ? '#ffd700' : '#d4a017', step === 3 ? 1.6 : 1));
            this._queueBurn(enemy, dmg);
            // ℤ mod-3 counter + φ lifesteal (primary hit only; the ∂ partial
            // second hit below never re-arms the counter or double-heals).
            this._healLifesteal(dmg);
            this._trackIntgHit(enemy);
            // ∂ Partial Derivative: this attack also applies a 50% second hit
            if (this.partialHits > 0) {
              enemy.takeDamage(dmg * 0.5, this);
            }
            // ── OPERATORS per-stance sword effects ──
            // + Adder: knockback on steps 1-2 (FINISHER_KNOCKBACK-style push;
            // step 3 already pushes for every stance below, so it never
            // double-pushes). − Subtractor: pull 20px toward the player.
            // √ Radix: small 30px pull (cosmetic, no resist check — decision
            // from Wave B2 design).
            if (op.id === 'add' && step !== 3 && !enemy.dead) {
              enemy.x += Math.cos(ang) * KatanaPlayer.FINISHER_KNOCKBACK;
              enemy.y += Math.sin(ang) * KatanaPlayer.FINISHER_KNOCKBACK;
            } else if (op.id === 'subtract' && !enemy.dead) {
              const pa = Math.atan2(this.y - enemy.y, this.x - enemy.x);
              enemy.x += Math.cos(pa) * 20;
              enemy.y += Math.sin(pa) * 20;
            } else if (op.id === 'root' && !enemy.dead) {
              const pa = Math.atan2(this.y - enemy.y, this.x - enemy.x);
              enemy.x += Math.cos(pa) * 30;
              enemy.y += Math.sin(pa) * 30;
            }
            // The step-3 finisher push stays for every stance (existing behavior).
            if (step === 3 && !enemy.dead) {
              enemy.x += Math.cos(ang) * KatanaPlayer.FINISHER_KNOCKBACK;
              enemy.y += Math.sin(ang) * KatanaPlayer.FINISHER_KNOCKBACK;
            }
            if (enemy.dead) {
              killedAny = true;
              this.killCounter++;
              this.spawnKillFinisher(enemy.x, enemy.y);
              // ÷ Divider: a sword kill splits into 3 weaker fragments around
              // the corpse (deterministic ±0.5 rad offsets).
              if (op.id === 'divide') {
                this._spawnDivideFragments(enemy.x, enemy.y, dmg, ang);
              }
              // W6 finisherKill hook (Task C): exactly-once per step-3 kill —
              // the swing loop visits each enemy once (dead enemies skip at
              // the top; swingHitDone guards re-entry), so this block runs at
              // most once per enemy per finisher. Emitted AFTER the kill
              // resolves (enemy.dead is set by die() inside takeDamage).
              // Deterministic, no rng. Task E's listener factorizes enemy.value.
              if (step === 3) {
                hooks.emit('finisherKill', { enemy, dmg });
              }
            }
          }
        }
      }
    }
    if (hit) {
      // ∂: one charge consumed per attack that lands
      if (this.partialHits > 0) this.partialHits--;
      state.hitstop = Math.max(state.hitstop || 0, KatanaPlayer.STEP_HITSTOP[step - 1]);
      state.screenShake = Math.max(state.screenShake || 0, step === 3 ? 2 : 1);
      Camera.kick(step === 3 ? 4 : 2.5, center);
      // Finisher momentum: a step-3 that kills chains back into step 2
      // (2→3→2→3 at the 0.5s STEP_LOCK cadence); otherwise the combo
      // resolves back to step 1. Conditional-on-kill only — never changes
      // damage numbers, so sustained boss DPS is untouched.
      if (step === 3) {
        this.comboStep = killedAny ? 2 : 1;
      } else {
        this.comboStep = step + 1;
      }
    } else {
      // Missed step: combo resets to step 1 (F! stack resets here too)
      this.comboStep = 1;
      if (this.charCfg && this.charCfg.factorial) this.factStack = 0;
    }
    return hit;
  }

  // ── π Pi wheel (Task A) ──────────────────────────────────────────────────
  // A circumference arc spins at 2 rev/s at radius 70+0.2eff. Enemies whose
  // distance falls inside the band AND whose angle lies within the arc's
  // sweep take 10+0.15eff, once per 0.33s per enemy (per-enemy last-hit
  // times in piWheelLastHit, clocked by state.gameTime so the cd survives
  // multiple sweeps). Fully deterministic: ZERO rng draws.
  _updatePiWheel(dt) {
    this.piWheelAngle = (this.piWheelAngle + KatanaPlayer.PI_WHEEL_REV * Math.PI * 2 * dt) % (Math.PI * 2);
    const eff = effectiveValue(this.value);
    const radius = KatanaPlayer.PI_WHEEL_RADIUS + KatanaPlayer.PI_WHEEL_RADIUS_SCALE * eff;
    const dmg = KatanaPlayer.PI_WHEEL_DMG + KatanaPlayer.PI_WHEEL_DMG_SCALE * eff;
    const band = KatanaPlayer.PI_WHEEL_HALF_ARC;
    for (const enemy of state.enemies) {
      if (enemy.dead) { this.piWheelLastHit.delete(enemy); continue; }
      const last = this.piWheelLastHit.get(enemy);
      if (last !== undefined && state.gameTime - last < KatanaPlayer.PI_WHEEL_CD) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (Math.abs(d - radius) > (enemy.size || 0) * 0.5 + 8) continue;
      const ang = Math.atan2(enemy.y - this.y, enemy.x - this.x);
      let diff = Math.abs(ang - this.piWheelAngle) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff <= band) {
        this.piWheelLastHit.set(enemy, state.gameTime);
        enemy.takeDamage(dmg, this, 'melee');
      }
    }
  }

  _drawPiWheel() {
    const eff = effectiveValue(this.value);
    const radius = KatanaPlayer.PI_WHEEL_RADIUS + KatanaPlayer.PI_WHEEL_RADIUS_SCALE * eff;
    const half = KatanaPlayer.PI_WHEEL_HALF_ARC;
    const ts = state.textScale || 1;
    // accessibilityMode: thinner, dimmer arc — the damage is unchanged.
    const a11y = !!state.accessibilityMode;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.piWheelAngle);
    ctx.strokeStyle = a11y ? 'rgba(212,160,23,0.35)' : 'rgba(212,160,23,0.9)'; // 2026-08-07: ledger gold
    ctx.lineWidth = (a11y ? 2 : 6) * ts;
    ctx.beginPath();
    ctx.arc(0, 0, radius, -half, half);
    ctx.stroke();
    ctx.font = `bold ${13 * ts}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#d4a017';
    ctx.fillText('\u03c0', radius + 10, 0);
    ctx.restore();
  }

  // ── √2 Radical HUD (Task A) ──────────────────────────────────────────────
  // "√2×" + the ramp power as a unicode superscript: √2× (0), √2¹× (1),
  // √2²× (2), √2³× (3), √2⁴× (4 = the ×3 cap). Pure function → testable.
  rootHudText() {
    const SUP = ['', '\u00b9', '\u00b2', '\u00b3', '\u2074'];
    return '\u221a2' + (SUP[this.rootStacks] || '') + '\u00d7';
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
    if (!target || target.dead) return false;

    this.perfectDodgeWindow = 0;
    state.perfectDodgeTimeDilation = 0;

    // Teleport is capped: no yanking into a boss across the arena
    const dist = Math.hypot(target.x - this.x, target.y - this.y);
    if (dist <= KatanaPlayer.COUNTER_TELEPORT_RANGE) {
      const tAngle = Math.atan2(target.y - this.y, target.x - this.x);
      this.x = clamp(target.x - Math.cos(tAngle) * 35, this.size, W - this.size);
      this.y = clamp(target.y - Math.sin(tAngle) * 35, this.size, H - this.size);
    }

    const counterDmg = (KatanaPlayer.COUNTER_BASE + effectiveValue(this.value) * KatanaPlayer.COUNTER_SCALE) * this._damageMult(target);

    // gold cross lasers
    state.particles.push(new LaserTracer(this.x - 120, this.y - 120, this.x + 120, this.y + 120, '#ffd700', 8));
    state.particles.push(new LaserTracer(this.x - 120, this.y + 120, this.x + 120, this.y - 120, '#ffd700', 8));

    state.screenShake = 14;
    state.hitstop = 0.08;
    state.flashAlpha = 0.5;
    state.vignetteAlpha = 0.3;
    playCounterStinger();

    state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 25, '⚡ COUNTER STRIKE!', '#ffd700', 1.5, null, 28, true));

    // W8 INVERSE (Task A): the counter damage is tagged with source 'counter'
    // so f⁻¹ can detect the perfect-dodge path in enemy.takeDamage and fire
    // its 1.5× retaliation shockwave. The ∂ partial second hit below keeps
    // its default source — exactly ONE retaliation per counter execution.
    const landed = target.takeDamage(counterDmg, this, 'counter');
    if (landed !== false) {
      this._healLifesteal(counterDmg);
      this._trackIntgHit(target);
    }
    this._queueBurn(target, counterDmg);
    if (this.partialHits > 0) {
      target.takeDamage(counterDmg * 0.5, this);
      this.partialHits--;
    }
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
      // W5 ≠ Mismatch (Task D): a perfect-dodge COUNTER kill arms the next
      // pistol shot to ignore shields + imaginary mid-phase intangibility.
      state.nextShotUnequal = true;
    }
    return true;
  }

  // ── W1 "!" Factorial Burst (key 'q') ─────────────────────────────────────
  // 0.35s dt-based windup (aim-locked), then a 300px AoE for 20 + 3*spent
  // where spent = min(floor(value*0.10), 50) — the value is the cost. If the
  // player takes damage during the windup it still fires, at 50% damage.
  factorialBurst() {
    if (this.burstCooldown > 0 || this.burstWindup > 0) return false;
    this.burstWindup = 0.35;
    this.burstStartHp = this.hp;
    this.burstAim = typeof state.aimAngle === 'number' ? state.aimAngle : this.angle;
    if (typeof playSpecial === 'function') playSpecial();
    return true;
  }

  _fireBurst(hurt) {
    const spent = Math.min(Math.floor(this.value * 0.10), 50);
    this.value -= spent;
    const dmg = (20 + 3 * spent) * (hurt ? 0.5 : 1);
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < 300 + (e.size || 10) * 0.5) {
        e.takeDamage(dmg, this, 'burst');
        // φ lifesteal applies to burst damage; the burst never feeds the
        // ℤ mod-3 counter (skills don't re-arm the per-enemy counter).
        this._healLifesteal(dmg);
      }
    }
    // Task C's BurstRing carries the W1 visual (deterministic, seed-safe)
    state.particles.push(new BurstRing(this.x, this.y, 300));
    state.particles.push(new ExpandingRing(this.x, this.y, '#b8953a'));
    state.floatingTexts.push(new FloatingText(
      this.x, this.y - this.size - 40,
      hurt ? 'FACTORIAL BURST! (50%)' : 'FACTORIAL BURST!',
      '#b8953a', 1.2, null, 24, true
    ));
    this.burstCooldown = 8;
  }

  // ── W2 ÷ Divide & Conquer (key 'f') ──────────────────────────────────────
  // Throws Task C's DivideGlyph projectile (marks divisorTimer on first hit).
  divideShot(angle) {
    if (this.divideCooldown > 0) return false;
    this.divideCooldown = 6;
    state.projectiles.push(new DivideGlyph(this.x, this.y, angle));
    if (typeof playDivide === 'function') playDivide();
    return true;
  }

  // ── W3 √ Root Reel (key 'r') ─────────────────────────────────────────────
  // Yanks the nearest enemy within 240px (value ≤ 200) to 60px in front of
  // the player: 10 + 0.1*eff damage + a 0.4s stagger (enemy slowTimer — the
  // field was dead; wired in enemy.js update). Elites/bosses RESIST: no pull,
  // no stagger, but still take the damage. CD 4s. Fully deterministic (no
  // rng, no seeded randomness) — the tether draw is handled by effects.ReelTether.
  rootReel() {
    if (this.reelCooldown > 0) return false;
    let target = null;
    let bestD = Infinity;
    for (const e of state.enemies) {
      if (e.dead || e.dissolveTimer > 0) continue;
      if (e.value > 200) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d <= 240 && d < bestD) {
        bestD = d;
        target = e;
      }
    }
    if (!target) return false;
    this.reelCooldown = 4;
    const resist = target._class === 'elite' || target._class === 'boss' || target.type === 'boss' || target.isBoss;
    if (!resist) {
      const ang = Math.atan2(target.y - this.y, target.x - this.x);
      const px = this.x + Math.cos(ang) * 60;
      const py = this.y + Math.sin(ang) * 60;
      this.reelTether = { x1: target.x, y1: target.y, x2: px, y2: py, t: 0.3 };
      target.x = px;
      target.y = py;
      target.slowTimer = 0.4;
    }
    const dmg = 10 + effectiveValue(this.value) * 0.1;
    const landed = target.takeDamage(dmg, this);
    if (landed !== false) {
      this._healLifesteal(dmg);
      this._trackIntgHit(target);
    }
    this._queueBurn(target, dmg);
    if (typeof playHit === 'function') playHit();
    return true;
  }

  // ── Kill finisher: built only from existing primitives ──────────────────
  spawnKillFinisher(x, y) {
    state.particles.push(new ExpandingRing(x, y, '#ffd700'));
    state.particles.push(new SlashTrail(x, y, 0, 80, 1.6, '#ffffff'));
    // two crossing laser tracers for extra flourish
    state.particles.push(new LaserTracer(x - 60, y - 60, x + 60, y + 60, '#ffd700', 3));
    state.particles.push(new LaserTracer(x - 60, y + 60, x + 60, y - 60, '#ffd700', 3));
    state.particles.push(new HitSpark(x, y, 40, '#ffd700', 1.4));
    for (let i = 0; i < 26; i++) {
      const a = rand(0, Math.PI * 2);
      const col = rng() < 0.5 ? '#ffd700' : '#ffffff';
      state.particles.push(new Particle(
        x, y,
        Math.cos(a) * rand(3, 10), Math.sin(a) * rand(3, 10),
        rand(3, 7), col, rand(0.3, 0.7)
      ));
    }
    state.screenShake = Math.max(state.screenShake || 0, 2);
    state.floatingTexts.push(new FloatingText(x, y - 30, 'FINISH', '#222', 0.6, null, 18));
  }

  // ── Dash (Spacebar) ───────────────────────────────────────────────────────
  dash() {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return;
    this.dashCooldown = KatanaPlayer.DASH_CD;
    this.dashTimer = KatanaPlayer.DASH_TIME;
    this.dashHitSet = new Set();
    this.reflectionBudget = 3; // fresh budget per dash (consumed by enemy-projectile.js)

    const keys = window.keys || {};
    const kb = window.keyBindings || {};
    const moveUp = kb.moveUp || ['w', 'arrowup'];
    const moveDown = kb.moveDown || ['s', 'arrowdown'];
    const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
    const moveRight = kb.moveRight || ['d', 'arrowright'];
    let dx = 0, dy = 0;
    if (moveUp.some(k => keyIsDown(k))) dy = -1;
    if (moveDown.some(k => keyIsDown(k))) dy = 1;
    if (moveLeft.some(k => keyIsDown(k))) dx = -1;
    if (moveRight.some(k => keyIsDown(k))) dx = 1;

    let angle;
    if (dx !== 0 || dy !== 0) {
      angle = Math.atan2(dy, dx);
    } else {
      angle = Math.atan2((window.mouseY || H / 2) - this.y, (window.mouseX || W / 2) - this.x);
    }
    this.dashDir = { x: Math.cos(angle), y: Math.sin(angle) };
    playDash();
    Camera.kick(2.5, angle);
    this.dashing = true;
    this.dashTrail.push({ x: this.x, y: this.y, alpha: 0.5 });
    this.invincible = Math.max(this.invincible, KatanaPlayer.DASH_IFRAME);
    if (this.charCfg && this.charCfg.phasing) this.phaseIntangible = true;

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
      // E4 (Task D): the counter window scales with the combo —
      // Math.min(2.2, PERFECT_DODGE_WINDOW + 0.04 × state.combo), clamped at
      // 2.2s at combo 25 (state.combo read at set-time). The static constant
      // stays as the base term and for the slow-mo dilation below.
      this.perfectDodgeWindow = Math.min(2.2, KatanaPlayer.PERFECT_DODGE_WINDOW + 0.04 * (state.combo || 0));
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
        rand(3, 8), '#d4a017', rand(0.3, 0.6)
      ));
    }
  }

  // ── Blink (Space) — teleport, replaces the removed Z-hop jump ─────────────
  // Public entry point. `angle` is the aim direction (radians; main.js passes
  // state.aimAngle). While another action is active (sword swing / step lock
  // / dash) the press is QUEUED for the action end (bufferedBlink, executed
  // in update()) — Dead Cells-style buffering, same spirit as bufferedSword.
  // Returns true if the press was accepted (executed or buffered), false if
  // the blink is on cooldown.
  blink(angle) {
    if (this.blinkCooldown > 0 || this.blinkCast > 0) return false;
    if (this.swordCooldown > 0 || this.attackDuration > 0 ||
        this.dashTimer > 0 || this.dashing) {
      this.bufferedBlink = true;
      return true;
    }
    return this._startBlink(angle);
  }

  // The teleport itself — INSTANT at call time: position is set immediately,
  // i-frames granted immediately, cooldown set immediately. blinkCast (0.10s)
  // is a VISUAL-ONLY telegraph: the afterimage at the origin and the arrival
  // flash at the destination play while it ticks down (drawn in draw()). The
  // player is never stationary or vulnerable during the cast.
  _startBlink(angle) {
    // Direction: a held movement key WINS (Dead Cells precedent — the blink
    // goes where the player is already moving); otherwise the aim. Same
    // keyBindings read as dash()/move, so rebound movement keys work here.
    const keys = window.keys || {};
    const kb = window.keyBindings || {};
    const moveUp = kb.moveUp || ['w', 'arrowup'];
    const moveDown = kb.moveDown || ['s', 'arrowdown'];
    const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
    const moveRight = kb.moveRight || ['d', 'arrowright'];
    let dx = 0, dy = 0;
    if (moveUp.some(k => keyIsDown(k))) dy = -1;
    if (moveDown.some(k => keyIsDown(k))) dy = 1;
    if (moveLeft.some(k => keyIsDown(k))) dx = -1;
    if (moveRight.some(k => keyIsDown(k))) dx = 1;
    const dir = (dx !== 0 || dy !== 0)
      ? Math.atan2(dy, dx)
      : (typeof angle === 'number' ? angle : this.angle);

    // FAIL-FAST: compute the raw destination, then clamp to the arena
    // (size/2 .. W-size/2, H-size/2). If the RAW destination was out of
    // bounds, the blink still executes — clamped to the edge — but the
    // cooldown is the 0.5s fail penalty instead of the full 2.2s. Pure
    // math, no rng: deterministic.
    const rawX = this.x + Math.cos(dir) * KatanaPlayer.BLINK_RANGE;
    const rawY = this.y + Math.sin(dir) * KatanaPlayer.BLINK_RANGE;
    const minX = this.size / 2, maxX = W - this.size / 2;
    const minY = this.size / 2, maxY = H - this.size / 2;
    const destX = clamp(rawX, minX, maxX);
    const destY = clamp(rawY, minY, maxY);
    const failed = destX !== rawX || destY !== rawY;

    this.blinkCooldown = failed ? KatanaPlayer.BLINK_FAIL_CD : KatanaPlayer.BLINK_CD;
    this.invincible = Math.max(this.invincible, KatanaPlayer.BLINK_IFRAME);

    // Telegraph state for the 0.10s visual cast (draw() renders the ghost
    // '0' at the origin and the arrival flash at the destination).
    this.blinkCast = KatanaPlayer.BLINK_CAST;
    this.blinkOrigin = { x: this.x, y: this.y };
    this.blinkDest = { x: destX, y: destY };

    // Afterimage particles at the origin (gray/ink, drifting out slowly).
    for (let i = 0; i < 12; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * rand(2, 7), Math.sin(a) * rand(2, 7),
        rand(3, 7), 'rgba(30,30,30,0.35)', rand(0.2, 0.4)
      ));
    }
    // Arrival flash at the destination.
    for (let i = 0; i < 10; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        destX, destY,
        Math.cos(a) * rand(3, 9), Math.sin(a) * rand(3, 9),
        rand(3, 7), 'rgba(30,30,30,0.35)', rand(0.15, 0.35)
      ));
    }

    // Instant teleport — position math only, passes through anything
    // (enemies, hazards: no collision — top-down, no physics).
    this.x = destX;
    this.y = destY;

    playBlink();
    return true;
  }

  // ── Damage ────────────────────────────────────────────────────────────────
  takeDamage(dmg, source) {
    if (this.invincible > 0 || this.dashTimer > 0) return;
    // Anti-one-shot guarantee (design audit 2026-08-11, re-tuned by the
    // balance study 2026-08-11): flat max-HP pools (85-120, up to 180 on
    // absorbing play) vs the validated damage curve — ≈80 max-roll bolt at
    // wave 4, ≈130-150 bomber detonation at wave 3, boss charges up to 240 —
    // meant a full-HP player could die to ONE hit before any regen/medkit
    // economy mattered. No single hit ever exceeds 50% of max HP: burst
    // combos still kill, i-frames still matter, but a full-HP player always
    // survives two hits (50%+50% = 100% — the third hit is lethal), gets the
    // hurt feedback, and has a reaction window. Hits that would kill from
    // LOW HP are untouched (the clamp only rescues from-full), so death
    // stays deadly.
    dmg = Math.min(dmg, this.maxHp * 0.5);
    // 2026-08-07 (game-improvement): record what killed the player — the
    // death epilogue shows "Slain by <source>" (enemy type / projectile /
    // hazard / boss). Written BEFORE the lethal-branch guards so even
    // shield-absorbed fatal frames keep a sensible cause.
    if (source) state.lastHitSource = source;
    if (this.shieldHp > 0) {
      const absorbed = Math.min(this.shieldHp, dmg);
      this.shieldHp -= absorbed;
      dmg -= absorbed;
      if (dmg <= 0) return;
    }
    // C5 F!: any real damage wipes the factorial stack
    if (this.charCfg && this.charCfg.factorial) this.factStack = 0;
    if (this.charCfg && this.charCfg.valueHp) {
      this.value -= dmg;
      if (this.value < 0) {
        this.hp += this.value;
        this.value = 0;
        if (this.hp <= 0) {
          this.hp = 0;
          state.gameOver = true;
        }
      }
    } else {
      this.hp -= dmg;
      if (this.hp <= 0) {
        this.hp = 0;
        state.gameOver = true;
      }
    }
    this.invincible = 0.3;
    // Hurt feedback: small hitstop + camera shake + brief red vignette
    // (i-frame blink below in draw() is unchanged)
    this.hurtFlash = KatanaPlayer.HURT_FLASH;
    state.hitstop = Math.max(state.hitstop || 0, KatanaPlayer.HURT_HITSTOP);
    state.screenShake = Math.max(state.screenShake || 0, KatanaPlayer.HURT_SHAKE);
    for (let i = 0; i < 10; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-4, 4), rand(-4, 4),
        rand(2, 5), '#c44', rand(0.3, 0.7)
      ));
    }
  }

  // ── Draw (reuses old Player aesthetic: bold serif '0' glyph + primitives) ─
  draw() {
    // Pistol charge feedback (art audit 2026-08-11): the headline W4 SQUARE
    // charge mechanic had ZERO on-player feedback beyond the ×0.85 move
    // speed — the ×1/×2/×4 tier only appeared on release as beam width.
    // While charging, sweep an ink ring around the player: the arc fills with
    // state.pistolCharge (0→1), tier ticks sit at the 0.3/0.6 thresholds and
    // light up as they pass, and the ring turns gold past ×2. Cosmetic only,
    // deterministic (no rng) — reads state, never writes it.
    const charge = state.pistolCharge || 0;
    if (charge > 0.02) {
      const cr = this.size + 12 + charge * 10;
      const startAngle = -Math.PI / 2;
      const sweep = charge * Math.PI * 2;
      ctx.save();
      ctx.strokeStyle = charge >= 0.6 ? '#d4a017' : charge >= 0.3 ? '#b8953a' : 'rgba(20,20,20,0.65)';
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(this.x, this.y, cr, startAngle, startAngle + sweep);
      ctx.stroke();
      // Tier ticks at 30% and 60% of the sweep — light up once reached.
      for (const t of [0.3, 0.6]) {
        const a = startAngle + t * Math.PI * 2;
        const lit = charge >= t;
        ctx.beginPath();
        ctx.moveTo(this.x + Math.cos(a) * (cr - 5), this.y + Math.sin(a) * (cr - 5));
        ctx.lineTo(this.x + Math.cos(a) * (cr + 4), this.y + Math.sin(a) * (cr + 4));
        ctx.strokeStyle = lit ? (t === 0.6 ? '#d4a017' : '#b8953a') : 'rgba(20,20,20,0.35)';
        ctx.lineWidth = lit ? 3 : 2;
        ctx.stroke();
      }
      // Full-charge pulse: a second, softly expanding ring as an overcharge
      // tell (charge is capped at 1.0 in main.js, so this reads "release!").
      if (charge >= 1) {
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = '#d4a017';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(this.x, this.y, cr + 8, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // BLINK telegraph (2026-08-06): while the 0.10s visual cast plays, draw a
    // fading ghost '0' afterimage at the origin and a gray arrival ring at
    // the destination. Cosmetic only — the teleport already happened.
    if (this.blinkCast > 0 && this.blinkOrigin && this.blinkDest) {
      const cp = this.blinkCast / KatanaPlayer.BLINK_CAST; // 1 → 0
      const ghostSize = this.size * 0.7;
      ctx.save();
      ctx.globalAlpha = 0.4 * cp;
      ctx.fillStyle = '#555';
      ctx.font = `bold ${ghostSize}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('0', this.blinkOrigin.x, this.blinkOrigin.y);
      ctx.globalAlpha = 0.5 * cp;
      ctx.strokeStyle = 'rgba(30,30,30,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.blinkDest.x, this.blinkDest.y, this.size * (0.4 + 0.5 * (1 - cp)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(this.x, this.y);

    const fontSize = this.size * 0.7;

    if (this.dashTrail && this.dashTrail.length > 0) {
      for (const ghost of this.dashTrail) {
        ctx.save();
        ctx.globalAlpha = ghost.alpha * 0.45;
        ctx.fillStyle = '#d4a017';
        ctx.shadowColor = '#d4a017';
        ctx.shadowBlur = 10;
        ctx.font = `bold ${fontSize * (ghost.size || 1)}px "Times New Roman", serif`;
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

    // √2 Radical HUD: ramp power shown above the value (√2× → √2⁴×), scaled
    // with textScale like every other glyph; purely cosmetic.
    if (this.charCfg && this.charCfg.rootRamp && this.rootStacks > 0) {
      ctx.fillStyle = '#8a5cf6';
      ctx.font = `${Math.max(10, fontSize * 0.25) * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(this.rootHudText(), 0, -this.size * 0.5);
    }

    ctx.font = `bold ${fontSize * (state.textScale || 1)}px "Times New Roman", "Georgia", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const t = clamp(this.value / 100, 0, 1);
    ctx.fillStyle = `rgb(${lerp(30, 200, t)},${lerp(30, 160, t)},${lerp(30, 50, t)})`;

    ctx.save();
    if (this.slashActive) {
      // body visibly twists during the swing: windup crouch → squash-stretch
      const dur = this.swingDuration || KatanaPlayer.SWING_DURATION;
      const progress = clamp(1 - this.attackDuration / dur, 0, 1);
      if (progress < KatanaPlayer.WINDUP / dur) {
        const p = progress * dur / KatanaPlayer.WINDUP;
        ctx.scale(1 - 0.07 * (1 - p), 1 - 0.07 * (1 - p));
      } else {
        const wob = Math.sin(((progress * dur - KatanaPlayer.WINDUP) / KatanaPlayer.SWING_ACTIVE) * Math.PI);
        ctx.scale(1 + wob * 0.18, 1 - wob * 0.18);
      }
    } else if (!this.dashing) {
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

    // Hurt vignette: brief red pulse centered on the player
    if (this.hurtFlash > 0) {
      const hf = this.hurtFlash / KatanaPlayer.HURT_FLASH;
      ctx.save();
      const hg = ctx.createRadialGradient(0, 0, this.size * 0.2, 0, 0, this.size * 2.2);
      hg.addColorStop(0, `rgba(190,30,30,${0.28 * hf})`);
      hg.addColorStop(1, 'rgba(190,30,30,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    if (this.slashActive) {
      ctx.save();
      ctx.translate(this.x, this.y);
      // sweep progress: active frames only (windup holds the blade at the start)
      const dur = this.swingDuration || KatanaPlayer.SWING_DURATION;
      const elapsed = dur - this.attackDuration;
      const drawProgress = clamp((elapsed - KatanaPlayer.WINDUP) / KatanaPlayer.SWING_ACTIVE, 0, 1);
      // 2026-08-06 clean animation: the blade + cut arc sweep with a slight
      // ease-out (fast first 60%, settle last 40%) — VISUAL ONLY; the hit
      // timing in update()/_applySwingHit still uses the raw elapsed time.
      const eased = 1 - (1 - drawProgress) * (1 - drawProgress);
      const step = this.currentStep || 1;
      // OPERATORS: the drawn sweep follows the arc SNAPSHOTTED at swing start
      // (this.swingArc — a mid-swing stance swap cannot retroactively change
      // it; falls back to the active stance's table for pre-snapshot state).
      const sweep = this.swingArc || this._stepArcRad(step);
      // 2026-08-06 whip-back: step 2 sweeps the OPPOSITE rotational direction
      // around the same aim axis (start at the far edge, spin back down);
      // steps 1 and 3 sweep forward (start at the near edge, spin up).
      const start = step === 2
        ? this.slashAngle + sweep / 2
        : this.slashAngle - sweep / 2;
      const spin = step === 2
        ? start - sweep * eased
        : start + sweep * eased;
      const isFinisher = step === 3;

      // Thin crisp cut arc: the swept portion of the swing (start → blade),
      // fading as the blade advances — replaces the old translucent wedge
      // fill so each swing reads as ONE clean crescent (this stroke + the
      // single SlashTrail particle + the blade line; the wedge's heavy
      // overlapping fill is gone). Draw-balanced, no rng.
      ctx.save();
      ctx.globalAlpha = 0.15 + 0.85 * (1 - eased);
      ctx.beginPath();
      ctx.arc(0, 0, this.slashRadius, start, spin);
      ctx.strokeStyle = isFinisher ? 'rgba(255,215,0,0.9)' : 'rgba(212,160,23,0.9)'; // 2026-08-07: ledger gold
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      // φ Phi: golden-angle echo arc — the visible sweep is rotated a golden
      // 137.5° off the hit center. COSMETIC ONLY: this overlay is drawn on
      // top and never used for hit detection. phiStart re-derives from the
      // current STEP_ARC sweep (110°/110°/230° → half 55°/55°/115°), so the
      // echo stays aligned with the new arcs; step 2 mirrors it like the
      // blade (whip-back). Draw-balanced, no rng.
      if (state.selectedChar === 'phi') {
        ctx.save();
        const phiStart = step === 2
          ? this.slashAngle + KatanaPlayer.GOLDEN_ANGLE + sweep / 2
          : this.slashAngle + KatanaPlayer.GOLDEN_ANGLE - sweep / 2;
        ctx.beginPath();
        ctx.arc(0, 0, this.slashRadius, phiStart, step === 2
          ? phiStart - sweep * drawProgress
          : phiStart + sweep * drawProgress);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(212,160,23,0.55)';
        ctx.shadowColor = '#d4a017';
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.restore();
      }

      // katana blade: bright steel edge sweeping from the hand (34px) outward
      // at the EASED angle (ease-out applied to the visual sweep only)
      ctx.save();
      ctx.rotate(spin);
      ctx.lineCap = 'round';
      ctx.shadowColor = isFinisher ? '#ffd700' : '#d4a017';
      ctx.shadowBlur = 15;
      ctx.strokeStyle = isFinisher ? 'rgba(255,240,180,0.95)' : 'rgba(232,196,90,0.9)'; // 2026-08-07: pale gold blade
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(34, 0);
      ctx.lineTo(89, 0);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(34, 0);
      ctx.lineTo(89, 0);
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }

    // W3 √ Root Reel tether (Task D): brief √ tether line from the pulled
    // enemy's pre-pull position to its reeled position, screen-space, drawn
    // by effects.ReelTether (draw-balanced, rng-free). Ages out in update().
    if (this.reelTether && this.reelTether.t > 0) {
      ReelTether(this.reelTether.x1, this.reelTether.y1, this.reelTether.x2, this.reelTether.y2, this.reelTether.t);
    }

    // π Pi: the rotating circumference arc, drawn every frame on top.
    if (this.charCfg && this.charCfg.piWheel) this._drawPiWheel();
  }
}


// === js/player.js ===
class Player extends KatanaPlayer {}

// === js/wave.js ===

// FIBONACCI event (w8+): spawn values are drawn from this sequence (plus a
// small ±2 spread) instead of the difficulty-based roll.
const FIB_SEQUENCE = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55];

// Event types and the wave at which each becomes eligible. Rolled once per
// wave in startWave; consumed by spawnEnemy / pickEnemyType / Task E rewards.
// Order here defines the pick order — keep it stable for seeded determinism.
const EVENT_ELIGIBILITY = {
  fibonacci: 8, primeLockdown: 12, division: 14,
  limit: 8, zeroHour: 8, goldenRatio: 8, mirrorDim: 10,
  drift: 12, inverseSummer: 14, ledgerW25: 25,
};

// Monotonic source of shared amicable pair ids (unique across the whole run).
let amicablePairSeq = 0;

function spawnPosition() {
  let x, y;
  const side = randInt(0, 3);
  switch (side) {
    case 0: x = rand(-30, -10); y = rand(0, H); break;
    case 1: x = W + rand(10, 30); y = rand(0, H); break;
    case 2: x = rand(0, W); y = rand(-30, -10); break;
    case 3: x = rand(0, W); y = H + rand(10, 30); break;
  }
  return [x, y];
}

// Spawns one enemy and, when the rolled type is 'amicable', its linked
// partner: both share the same value/position, a unique pairId, and each
// other's ref in pairPartner (Task A contract fields). The partner is
// skipped when the hard cap has no free slot.
function spawnOne(value, x, y, forcedType) {
  const enemy = new Enemy(value, x, y, forcedType);
  state.enemies.push(enemy);
  if (enemy.type === 'amicable' && state.enemies.length < MAX_ENEMIES_HARD_CAP) {
    const partner = new Enemy(value, x, y, 'amicable');
    state.enemies.push(partner);
    const pairId = ++amicablePairSeq;
    enemy.pairId = pairId;
    partner.pairId = pairId;
    enemy.pairPartner = partner;
    partner.pairPartner = enemy;
  }
  return enemy;
}

// W4 BINARY WORLD theorem: spawned enemy values snap to the nearest power of
// 2 (1, 2, 4, 8, …). Pure function — exported for tests.
function nearestPowerOf2(v) {
  return Math.max(1, Math.pow(2, Math.round(Math.log2(v))));
}

function spawnEnemy() {
  let baseValue = Math.floor(state.difficulty);
  const spread = Math.floor(state.difficulty * 0.5);
  let value = Math.max(1, baseValue + randInt(-spread, spread));

  // FIBONACCI event (w8+): value drawn from the fib sequence (±2 spread).
  if (state.eventType === 'fibonacci') {
    value = Math.max(1, FIB_SEQUENCE[randInt(0, FIB_SEQUENCE.length - 1)] + randInt(-2, 2));
  }

  if (state.eventType === 'goldenRatio') {
    value = Math.max(1, Math.round(value * 1.618));
  }

  // W4 BINARY WORLD theorem: every spawned value snaps to a power of 2 (no
  // rng consumed — the snap is a pure remap, so seeded runs stay identical).
  if ((state.theorems || []).includes('binaryWorld')) {
    value = nearestPowerOf2(value);
  }

  const [x, y] = spawnPosition();

  // DIVISION event (w14+): each spawn is two pre-split children at half value
  // (half HP via the standard constructor), each gated on the hard cap.
  if (state.eventType === 'division') {
    const halfValue = Math.max(1, Math.floor(value / 2));
    for (let i = 0; i < 2; i++) {
      if (state.enemies.length >= MAX_ENEMIES_HARD_CAP) break;
      spawnOne(halfValue, x, y);
    }
    return;
  }

  spawnOne(value, x, y);
  if (state.eventType === 'goldenRatio' && state.enemies.length < MAX_ENEMIES_HARD_CAP) {
    spawnOne(Math.max(1, Math.round(value * 1.618)), x + 26, y + 26);
  }
}

function spawnBoss() {
  const bossValue = 50 + state.wave * 10;
  let bossWave;
  if (state.gameMode === 'gauntlet') {
    // BOSS GAUNTLET (W4): rotate through the 5 identities — 5→10→15→20→25→
    // 5… — by state.gauntletIndex (Task B declares it; Task E resets it to 0
    // in initGame). The wave passed to the Boss carries the IDENTITY wave so
    // every behavior key (summon/drain/split/zones/value-gate) and the
    // UNDEFINED_HP_MULT pool branch on it correctly. The rotation is pure
    // index math — no rng, so the sequence is deterministic by construction.
    const seq = [5, 10, 15, 20, 25];
    const idx = state.gauntletIndex || 0;
    bossWave = seq[idx % seq.length];
    state.gauntletIndex = (idx + 1) % seq.length;
  } else if (state.wave >= 30) {
    // W8 ENDLESS rotation — eight identities repeat after wave 65.
    // Floor-divide by five because boss waves are multiples of five.
    bossWave = 30 + (Math.floor((state.wave - 30) / 5) % 8) * 5;
  } else {
    bossWave = state.wave - (state.wave % 5) || 5;
  }
  const ident = BOSS_IDENTITIES[bossWave] || BOSS_IDENTITIES[5];
  let x, y;
  const side = randInt(0, 3);
  switch (side) {
    case 0: x = W / 2; y = -40; break;
    case 1: x = W / 2; y = H + 40; break;
    case 2: x = -40; y = H / 2; break;
    case 3: x = W + 40; y = H / 2; break;
  }

  const boss = new Boss(bossValue, x, y, bossWave);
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

// Event-wave roll: eligible from wave 8, 1-in-4 per wave (rng() gate), then a
// pick from the events unlocked at the current wave. Null below wave 8 — no
// rng consumed, keeping early-wave RNG byte-identical to the pre-event build.
function rollEventType() {
  if (state.wave < 8) return null;
  const gate = rng();
  if (!(gate < 0.25)) return null;
  const eligible = [];
  // 2026-08-07 (game-improvement): the W8 expansion added seven event types
  // (limit/zeroHour/goldenRatio/mirrorDim/drift/inverseSummer/ledgerW25) with
  // eligibility waves 8-25, but the picker below wave 25 only ever considered
  // the three W3 events — so a normal 1-25 run never saw them (endless-only).
  // Use the full eligibility table for every wave; Object.keys order is the
  // stable pick order (insertion order == seeded determinism).
  for (const id of Object.keys(EVENT_ELIGIBILITY)) {
    if (state.wave >= EVENT_ELIGIBILITY[id]) eligible.push(id);
  }
  if (state.gameMode === 'endless' && state.wave >= 14 && state.wave < 25
      && !(state.eventHistory || []).includes('division') && eligible.includes('division')) {
    return 'division';
  }
  return eligible[randInt(0, eligible.length - 1)];
}

function startWave() {
  if (state.gameMode === 'gauntlet') {
    // BOSS GAUNTLET: the wave number stays fixed (5) — the identity comes
    // from the gauntlet rotation inside spawnBoss. No wave-scaling difficulty
    // here: gauntlet pacing is the boss roster itself.
    state.wave = 5;
  } else {
    state.wave++;
  }
  state.waveTimer = 0;

  state.waveState = 'active';
  state.waveSpawnCount = 0;
  playWave();
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, `WAVE ${state.wave}`, '#111', 1.5, null, 36));
  state.difficulty = 1 + state.wave * 1.5;

  // OPERATORS unlock milestones (2026-08-06 Wave B2): wave 3/6/9/12/15 grant
  // the next math-symbol stance. The banner (+ the 'TAB to swap stance'
  // subtitle on the first unlock) is pushed by player.unlockOperator — this
  // block only guards the wave gate + ownership.
  const OP_UNLOCK_WAVES = { 3: 'multiply', 6: 'subtract', 9: 'root', 12: 'divide', 15: 'equals' };
  const opUnlock = OP_UNLOCK_WAVES[state.wave];
  if (opUnlock && state.player && !state.player.operators.includes(opUnlock)) {
    state.player.unlockOperator(opUnlock);
  }

  // Event wave (state.eventType declared by Task D; cleared by Task E at
  // wave clear — also self-resets here on every wave start).
  state.eventType = rollEventType();
  if (state.eventType) state.eventHistory.push(state.eventType);
  state.limitKills = 0;
  state.limitDamageTaken = false;
  state.zeroHourTimer = 0;
  state.zeroHourSpawned = false;
  state.zeroHourFailed = false;
  state._ledgerRerollTick = -1;
  state.eventRewarded = false;

  if (state.gameMode === 'gauntlet' || state.wave % 5 === 0) {
    spawnBoss();
  }

  // W5 DOUBLE BOSS (Task B): the previous wave's endWave armed a second boss
  // (endless waves 30/40/50/60/70…). Spawn it at the top of THIS wave — it
  // becomes the boss of record (wave-clear waits for bossActive false), so
  // the double boss is a sequential fight, not a simultaneous one. Wave 30
  // itself is unaffected: the flag is armed by wave 30's END, so the second
  // boss lands on wave 31.
  if (state.doubleBossPending) {
    state.doubleBossPending = false;
    spawnBoss();
  }

  state.spawnTimer = 0.5;
  hooks.emit('waveStart', state.wave);
}

function endWave() {
  state.waveState = 'rest';
  state.waveTimer = 0;
  // "Rests taken" counter (sweep-flows 2026-08-11): declared + reset in
  // initGame but never incremented — a dead contract field. Bumped per
  // cleared wave here, the single rest-transition point. Pure counter, no
  // rng — seeded playthroughs are untouched.
  state.restCount += 1;
  playWaveComplete();
  for (let i = 0; i < 3; i++) {
    // W5 ZERO-SUM (Task B): wave ≥ 51 — value pickups stop spawning (HP
    // drops only). The rng() call is skipped entirely below the band: the
    // stream is byte-identical up to wave 51, and the band itself is pure
    // wave math, deterministic per seed.
    state.pickups.push(new Pickup(rand(100, W - 100), rand(100, H - 100), state.wave >= 51 ? 'hp' : (rng() < 0.5 ? 'hp' : 'value')));
  }
  hooks.emit('waveClear', state.wave);

  // W4 NO REST theorem: restDuration collapses to 0 and the rest phase is
  // skipped — the timer is pre-armed past main.js's rest-transition
  // threshold (waveTimer > 2), so the very next frame chains startWave().
  // Deliberately NOT chaining startWave() here: the main-loop rest branch
  // still owns the transition, keeping the wave-25 win path (clearedWave
  // capture in main.js) byte-identical — the epilogue still shows wave 25.
  // BOSS GAUNTLET: the rest window is the 8s inter-boss cooldown (No Rest
  // overrides it, chaining bosses instantly).
  if (state.gameMode === 'gauntlet') {
    state.restDuration = 8;
  }
  // W5 DOUBLE BOSS (Task B): endless waves 30/40/50/60/70… spawn a SECOND
  // boss after the first dies. Arm the pending flag here — the rest bar
  // shows the 8s cooldown (gauntlet precedent) and the next startWave()
  // spawns the second boss at the top of the following wave. Pure wave
  // math, no rng. The noRest theorem overrides below (chains instantly —
  // skipping rests is the theorem's entire point).
  if (state.gameMode === 'endless' && state.wave >= 30 && state.wave % 10 === 0) {
    state.doubleBossPending = true;
    state.restDuration = 8;
  }
  if ((state.theorems || []).includes('noRest')) {
    state.restDuration = 0;
    state.waveTimer = 2.1;
  }
}


// === js/ui.js ===

let lastDisplayedWave = 0;
let lastKillCount = 0;

// W3 event banner DOM node (created lazily — ui.js is self-contained and does
// not require new index.html markup; main.js only writes state.eventBanner).
let _eventBannerEl = null;

// Module-scope cached DOM lookups for updateHUD (lazy, populated on first run).
const _hudCache = {
  hud: null,
  hpText: null,
  hpBar: null,
  hpContainer: null,
  shieldBar: null,
  valueText: null,
  valueBar: null,
  enemiesLeft: null,
  bossHpContainer: null,
  bossHpBar: null,
  waveText: null,
  scoreText: null,
  killsText: null,
  stanceIndicator: null,
  panels: [],
};
let _hudCacheReady = false;
// Guard so the hidden panels are toggled exactly once per play session.
let _panelsHidden = false;

// The value readout was hidden by the minimal-HUD workstream; the design
// audit (2026-08-11) flagged "value invisible during play" as a core
// comprehension problem — value IS the progression fantasy (damage, maxHp
// growth, absorbs). Keep the once-per-session hide mechanism for rollback,
// but with an EMPTY panel list: nothing is hidden during play anymore.
const _PANEL_IDS = [];

// Track last written values so we only touch the DOM when something changed.
let _lastHpText = null;
let _lastHpPct = null;
let _lastShieldPct = null;
let _lastLowHp = null;
let _lastWaveText = null;
let _lastScoreText = null;
let _lastKillsText = null;
let _lastStanceText = null;
let _lastValueText = null;
let _lastValPct = null;
let _lastEnemiesLeft = null;
// W6 (Task D): high-contrast class mirror of state.highContrast (declared in
// state.js; SET + reset by main.js Task E from #high-contrast-toggle).
let _lastHc = false;

function _initHudCache() {
  _hudCache.hud = document.getElementById('hud');
  _hudCache.hpText = document.getElementById('player-hp');
  _hudCache.hpBar = document.getElementById('hp-bar');
  _hudCache.hpContainer = document.getElementById('hp-bar-container');
  _hudCache.shieldBar = document.getElementById('shield-bar');
  _hudCache.valueText = document.getElementById('player-value');
  _hudCache.valueBar = document.getElementById('value-bar');
  _hudCache.enemiesLeft = document.getElementById('hud-enemies-left');
  _hudCache.bossHpContainer = document.getElementById('boss-hp-container');
  _hudCache.bossHpBar = document.getElementById('boss-hp-bar');
  _hudCache.waveText = document.getElementById('hud-wave');
  _hudCache.scoreText = document.getElementById('hud-score');
  _hudCache.killsText = document.getElementById('hud-kills');
  _hudCache.stanceIndicator = document.getElementById('stance-indicator');
  _hudCache.panels = _PANEL_IDS.map(id => document.getElementById(id));
  _hudCacheReady = true;
}

let _waveBannerEl = null;

// Wave-start banner: an ink-stamp "WAVE N" that stamps in and fades out
// purely via the CSS `wave-stamp` animation (no JS timer — the animation
// ends opacity:0 forwards). Same self-contained pattern as the event banner:
// created lazily so ui.js needs no index.html markup changes.
// Restart/quit flow (critic QACritic 2026-08-11): the gate below compares
// state.wave to the last displayed wave (module-level lastDisplayedWave);
// without a per-run reset, a run that dies on wave N suppresses the banner
// for wave N on the very next run.
function resetWaveBanner() {
  lastDisplayedWave = 0;
}

function _showWaveBanner(text) {
  if (!_waveBannerEl) {
    _waveBannerEl = document.createElement('div');
    _waveBannerEl.id = 'wave-banner';
    const hud = _hudCache.hud || document.getElementById('hud');
    (hud || document.body).appendChild(_waveBannerEl);
  }
  _waveBannerEl.textContent = text;
  _waveBannerEl.classList.remove('stamp-in');
  // Force a reflow so a repeat banner (same class re-add) restarts the
  // animation instead of being a no-op.
  void _waveBannerEl.offsetWidth;
  _waveBannerEl.classList.add('stamp-in');
}

// Lazily create the W3 event banner: an absolutely-positioned ledger-style
// strip near the top of the HUD. Inline styles keep this out of index.html /
// style.css (both are other agents' files). #hud is pointer-events:none, so
// the banner never blocks input.
function _getEventBannerEl() {
  if (!_eventBannerEl) {
    _eventBannerEl = document.createElement('div');
    _eventBannerEl.id = 'event-banner';
    _eventBannerEl.style.cssText =
      'position:absolute;top:14%;left:50%;transform:translateX(-50%);' +
      'font-size:30px;font-weight:bold;letter-spacing:8px;color:#111111;' +
      'text-align:center;pointer-events:none;z-index:30;' +
      'text-shadow:0 0 14px rgba(255,255,255,0.95),0 2px 0 rgba(255,255,255,0.6);';
    const hud = _hudCache.hud || document.getElementById('hud');
    (hud || document.body).appendChild(_eventBannerEl);
  }
  return _eventBannerEl;
}

function updateHUD() {
  if (!_hudCacheReady) _initHudCache();

  const hud = _hudCache.hud;

  // W6 (Task D): X2 high-contrast — mirror state.highContrast onto #hud as a
  // class (CSS in index.html: thicker text/borders). Guarded read: only the
  // strict `=== true` value flips it, so an unset/stale key keeps the default
  // look. Cheap: written only when the value changes, before the play-gate
  // early-returns so the class persists on the menu screens too.
  const hc = state.highContrast === true;
  if (hc !== _lastHc) {
    if (hud) hud.classList.toggle('high-contrast', hc);
    _lastHc = hc;
  }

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

  // W3 event banner: render state.eventBanner while its timer is live; the
  // last 0.5s fades out. The timer is owned by main.js (Task E) — it sets
  // {text, t} on wave start and decrements t per frame (or clears the banner
  // on wave clear); ui.js is purely presentational here.
  const ev = state.eventBanner;
  if (ev && ev.text && ev.t > 0) {
    const banner = _getEventBannerEl();
    banner.textContent = ev.text;
    banner.style.opacity = String(clamp(ev.t / 0.5, 0, 1));
    banner.style.display = '';
  } else if (_eventBannerEl) {
    _eventBannerEl.style.display = 'none';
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

  // Value readout (restored 2026-08-11): the absorbed-value number and a bar
  // showing progress to the next 50-value milestone — value drives damage,
  // maxHp growth and the whole absorb fantasy, and it was invisible during
  // play before. Written only on change, like every other HUD widget.
  const valueText = `VALUE: ${Math.floor(p.value)}`;
  if (valueText !== _lastValueText) {
    if (_hudCache.valueText) _hudCache.valueText.textContent = valueText;
    _lastValueText = valueText;
  }
  const VAL_TIER = 50;
  const valRaw = p.value % VAL_TIER;
  const valPct = clamp((valRaw < 0 ? 0 : valRaw) / VAL_TIER * 100, 0, 100);
  if (valPct !== _lastValPct) {
    if (_hudCache.valueBar) _hudCache.valueBar.style.width = `${valPct}%`;
    _lastValPct = valPct;
  }

  // Task D: in-run ledger strip (wave / score / absorbed / enemies left) —
  // top-right, written only when values change. The campaign goal (wave 25)
  // is now visible in normal mode ("WAVE 5/25") so players know the run is
  // a climb to a finish line, not a flat endless slog (design audit
  // 2026-08-11: the wave-25 campaign goal was never communicated).
  // (GoUI 2026-08-11): campaign modes end at wave 25 — main.js's win gate is
  // `gameMode !== 'endless' && gameMode !== 'gauntlet'`, so normal, DAILY and
  // WEEKLY all climb to the finish line. The suffix must mirror that gate,
  // or daily/weekly players never learn the goal exists (Judge challenge 3).
  const campaign = state.gameMode !== 'endless' && state.gameMode !== 'gauntlet';
  const waveText = `WAVE ${state.wave}${campaign ? '/25' : ''}`;
  if (waveText !== _lastWaveText) {
    if (_hudCache.waveText) _hudCache.waveText.textContent = waveText;
    _lastWaveText = waveText;
  }
  const scoreText = String(state.score);
  if (scoreText !== _lastScoreText) {
    if (_hudCache.scoreText) _hudCache.scoreText.textContent = scoreText;
    _lastScoreText = scoreText;
  }
  const killsText = String(state.kills);
  if (killsText !== _lastKillsText) {
    if (_hudCache.killsText) _hudCache.killsText.textContent = killsText;
    _lastKillsText = killsText;
  }
  // Enemies left in the current wave: alive on screen + not-yet-spawned
  // quota. Lets the player read the wave's end instead of waiting on dead
  // air (design audit N2: no enemy-remaining readout anywhere).
  const alive = state.enemies.filter(e => !e.dead && !e.dying).length;
  const toSpawn = Math.max(0, state.maxEnemies - state.waveSpawnCount);
  const enemiesLeft = alive + toSpawn;
  if (enemiesLeft !== _lastEnemiesLeft) {
    if (_hudCache.enemiesLeft) _hudCache.enemiesLeft.textContent = String(enemiesLeft);
    _lastEnemiesLeft = enemiesLeft;
  }

  // Wave-start ink-stamp banner (design audit 2026-08-11): "WAVE N" stamps in
  // on the first frame of each active wave. Purely presentational, driven
  // off state.wave — no timers, no rng. Skipped in accessibilityMode
  // (reduce-motion; the canvas floating text remains as the fallback).
  if (state.wave !== lastDisplayedWave && state.waveState === 'active' && state.wave > 0) {
    lastDisplayedWave = state.wave;
    if (!state.accessibilityMode) _showWaveBanner(`WAVE ${state.wave}`);
  }

  // OPERATORS stance indicator (2026-08-06): all OWNED operator symbols with
  // the active bracketed — `[+] − ×` — in the player's unlock order.
  const stanceText = (p.operators || ['add']).map((id, i) => {
    const op = getOperator(id);
    const sym = op ? op.symbol : id;
    return i === (p.activeOpIndex || 0) ? `[${sym}]` : sym;
  }).join(' ');
  if (stanceText !== _lastStanceText) {
    if (_hudCache.stanceIndicator) _hudCache.stanceIndicator.textContent = stanceText;
    _lastStanceText = stanceText;
  }

  // Boss HP bar: track the live boss (type 'boss' is unique to Boss
  // instances; a dying boss is mid-death-animation, not a live boss).
  const liveBoss = state.enemies.find(e => e.type === 'boss' && !e.dead && !e.dying);
  if (liveBoss && liveBoss.maxHp > 0) {
    if (_hudCache.bossHpContainer) _hudCache.bossHpContainer.classList.remove('hidden');
    if (_hudCache.bossHpBar) {
      _hudCache.bossHpBar.style.width = `${clamp((liveBoss.hp / liveBoss.maxHp) * 100, 0, 100)}%`;
    }
  } else if (_hudCache.bossHpContainer) {
    _hudCache.bossHpContainer.classList.add('hidden');
  }
}

function renderCodex() {
  let collected = [];
  try {
    collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
  } catch (e) { /* privacy mode / corrupt data: fall back to empty */ }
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
  // W4: the Warden's Index (bestiary) lives in the same codex viewer.
  renderBestiary();
}

function renderAchievements() {
  let unlocked = [];
  try {
    unlocked = JSON.parse(localStorage.getItem('nz_achievements') || '[]');
  } catch (e) { /* privacy mode / corrupt data: fall back to empty */ }
  const container = document.getElementById('achievement-list');
  // MED-2 (FlowAudit 2026-08-11): this renderer used to hand-roll its own
  // 17-item list while main.js's runtime set had 18 — Ledger Complete was
  // unlockable but never shown, and the count capped at 17/17. One list now:
  // data/achievements.js.
  document.querySelector('.achievement-count').textContent = `${unlocked.length} / ${ACHIEVEMENTS.length}`;
  let html = '';
  for (const a of ACHIEVEMENTS) {
    const isUnlocked = unlocked.includes(a.id);
    html += `<div class="achievement-item ${isUnlocked ? 'unlocked' : 'locked'}">`;
    html += `<div class="achievement-icon">${isUnlocked ? '★' : '○'}</div>`;
    html += `<div class="achievement-info">`;
    html += `<div class="achievement-name">${a.name}</div>`;
    html += `<div class="achievement-desc">${isUnlocked ? a.desc : '???'}</div>`;
    html += `</div></div>`;
  }
  container.innerHTML = html;
}

// ── W4: guarded persistence helpers (privacy mode / corrupt data) ──
function _safeGet(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function _safeSet(key, val) {
  try { localStorage.setItem(key, String(val)); } catch (e) { /* privacy mode */ }
}

// ── W4: THE EXCHANGE (shop) ──
// Renders the digits balance and every SHOP_ITEMS row (data/shop.js). BUY is
// disabled when state.digits < price; owned items show OWNED. Purchases
// deduct state.digits, bump state.digitsSpent, set the nz_{id} flag (guarded)
// and persist the new balance. main.js (Task E) syncs state.digits from
// nz_digits at startup and wires #exchange-btn / #exchange-close-btn.
function renderExchange() {
  const digitsEl = document.getElementById('exchange-digits');
  if (digitsEl) digitsEl.textContent = `DIGITS: ${state.digits}`;
  const list = document.getElementById('exchange-list');
  if (!list) return;
  let html = '';
  for (const item of SHOP_ITEMS) {
    const owned = !!_safeGet('nz_' + item.id);
    const affordable = state.digits >= item.price;
    html += `<div class="codex-entry collected" style="display:flex;justify-content:space-between;align-items:center;gap:12px;border-left:2px solid #b8953a;">`;
    html += `<div><div class="codex-title">${item.name} — ${item.price} DIGITS</div>`;
    html += `<div class="codex-text">${item.desc}</div></div>`;
    if (owned) {
      if (item.id === 'epitaph') {
        // sweep-flows 2026-08-11: the shop promises "Set a custom game-over
        // line" but the purchase granted only a hardcoded default with no
        // way to type one — owned epitaph rows now render an inline input
        // persisted live to nz_epitaph (guarded).
        // (GoUI 2026-08-11): the purchase stores DEFAULT_EPITAPH as the
        // stored value; a value still equal to it means "bought but never
        // customized" — start the input blank so typing REPLACES instead of
        // appending to the default sentence.
        const current = _safeGet('nz_epitaph') || '';
        const inputValue = current !== DEFAULT_EPITAPH ? current : '';
        html += `<span style="display:flex;align-items:center;gap:8px;white-space:nowrap;">
          <input id="epitaph-input" type="text" maxlength="120" value="${inputValue.replace(/"/g, '&quot;').replace(/</g, '&lt;')}"
            style="width:220px;padding:4px 8px;border:1px solid #ccc;font:13px 'Times New Roman',serif;color:#333;background:#fff;"
            placeholder="your line, serif." aria-label="Custom epitaph text" />
          <span style="font-size:11px;letter-spacing:2px;color:#887755;font-style:italic;">OWNED</span>
        </span>`;
      } else {
        html += `<span style="font-size:11px;letter-spacing:2px;color:#887755;font-style:italic;white-space:nowrap;">OWNED</span>`;
      }
    } else {
      html += `<button class="buy-btn codex-btn" data-item="${item.id}" style="margin:0;white-space:nowrap;" ${affordable ? '' : 'disabled'}>BUY</button>`;
    }
    html += `</div>`;
  }
  list.innerHTML = html;
  const epitaphInput = document.getElementById('epitaph-input');
  if (epitaphInput) {
    epitaphInput.addEventListener('input', () => {
      _safeSet('nz_epitaph', epitaphInput.value);
    });
  }
  list.querySelectorAll('.buy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = SHOP_ITEMS.find(i => i.id === btn.dataset.item);
      if (!item || _safeGet('nz_' + item.id) || state.digits < item.price) return;
      state.digits -= item.price;
      state.digitsSpent += item.price;
      _safeSet('nz_' + item.id, item.id === 'epitaph' ? DEFAULT_EPITAPH : '1');
      _safeSet('nz_digits', state.digits);
      _safeSet('nz_digitsSpent', state.digitsSpent);
      renderExchange();
    });
  });
}

// Default epitaph line granted by the Epitaph purchase (nz_epitaph).
const DEFAULT_EPITAPH = 'you were filed. the case remains open.';

// ── W4: WARDEN'S INDEX (bestiary codex section) ──
// Per-type glyphs for the codex ledger (serif/math aesthetic — enemy bodies
// draw value-derived numbers, so the index uses a fixed glyph per type).
const BESTIARY_GLYPHS = {
  normal: '1', fast: '2', tank: '8', shooter: '5', splitter: '½',
  fraction: '¼', negative: '−', imaginary: 'i', prime: 'P', exponent: 'x²',
  infinity: '∞', shield: '≡', dasher: '»', bomber: '⊕', voidcaller: '∅',
  explosive: 'Δ', elite: 'Ω', kMelee: 'K', kRanged: 'K̄', factorial: '!',
  amicable: '⨯', radix: '√', lim: 'ε', phi: 'φ', pi: 'π', canceller: '✕',
  summation: 'Σ', inverse: 'f⁻¹', denominator: 'p/q', mirror: 'e', modulus: '|x|',
  matrix: '3×3', zero: '0', epsilon: 'ε', vector: 'î', plotter: 'f(x)', tangent: 'tan'
};

// Renders the bestiary section of the codex (#bestiary-entries): one entry
// per ENEMY_TYPES (currently 37), reading state.bestiary (typeId → {kills,
// firstWave, seen}). Seen types show glyph, id, kills, first-seen wave and BARKS
// flavor (data/lore.js) when one exists; unseen types render "— — —".
// Completion note at n / total. Called at the end of renderCodex, exported for main.js
// (Task E) and tests.
function renderBestiary() {
  const container = document.getElementById('bestiary-entries');
  if (!container) return;
  const total = ENEMY_TYPES.length;
  let seenCount = 0;
  for (const type of ENEMY_TYPES) {
    const rec = state.bestiary[type.id];
    if (rec && rec.seen) seenCount++;
  }
  const complete = seenCount === total;
  let html = `<div class="codex-count">${seenCount} / ${total}${complete ? ' — THE LEDGER IS COMPLETE' : ''}</div>`;
  for (const type of ENEMY_TYPES) {
    const rec = state.bestiary[type.id];
    if (rec && rec.seen) {
      const flavor = BARKS[type.id];
      const glyph = BESTIARY_GLYPHS[type.id] || type.id;
      html += `<div class="codex-entry collected">`;
      html += `<div class="codex-title">${glyph} — ${type.id}</div>`;
      html += `<div class="codex-text">kills: ${rec.kills} · first seen: wave ${rec.firstWave}${flavor ? ' · ' + flavor : ''}</div>`;
      html += `</div>`;
    } else {
      html += `<div class="codex-entry uncollected"><div class="codex-title">— — —</div><div class="codex-text">— — —</div></div>`;
    }
  }
  container.innerHTML = html;
}

// ── W4: FILING CABINET (local leaderboard) ──
// Renders the top-10 records of nz_board_{mode} as a serif table. Entries are
// {score, wave, kills, char, date, theorems, seed} (written by main.js Task
// E at the epilogue). Sorted defensively by score desc; empty/corrupt boards
// fall back to a "NO RECORDS FILED." row.
function renderLeaderboard(mode) {
  const table = document.getElementById('leaderboard-table');
  if (!table) return;
  mode = mode || state.gameMode || 'normal';
  let board = [];
  try {
    const raw = localStorage.getItem(`nz_board_${mode}`);
    if (raw) board = JSON.parse(raw);
  } catch (e) { /* privacy mode / corrupt data: fall back to empty */ }
  if (!Array.isArray(board)) board = [];
  const sorted = [...board].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 10);
  const cell = 'padding:6px 10px;border-bottom:1px solid #e5e5e5;text-align:left;font-size:12px;';
  const head = 'padding:6px 10px;border-bottom:2px solid #333;text-align:left;font-size:11px;letter-spacing:2px;color:#666;';
  let html = `<table style="width:100%;border-collapse:collapse;font-family:'Times New Roman',serif;"><thead><tr>`;
  for (const h of ['#', '', 'SCORE', 'WAVE', 'KILLS', 'DATE', 'THEOREMS', 'SEED']) {
    html += `<th style="${head}">${h}</th>`;
  }
  html += `</tr></thead><tbody>`;
  if (sorted.length === 0) {
    html += `<tr><td colspan="8" style="${cell}font-style:italic;color:#aaa;text-align:center;padding:18px;">NO RECORDS FILED.</td></tr>`;
  } else {
    for (let i = 0; i < sorted.length; i++) {
      const entry = sorted[i];
      const rune = (CHARACTERS[entry.char] && CHARACTERS[entry.char].symbol) || entry.char || '0';
      let th = '—';
      if (Array.isArray(entry.theorems) && entry.theorems.length > 0) {
        th = entry.theorems.map(id => {
          const t = THEOREMS.find(x => x.id === id);
          return t ? t.name : id;
        }).join(' + ');
      }
      html += `<tr>`;
      html += `<td style="${cell}color:#aaa;">${i + 1}</td>`;
      html += `<td style="${cell}font-size:15px;">${rune}</td>`;
      html += `<td style="${cell}font-weight:bold;">${entry.score ?? 0}</td>`;
      html += `<td style="${cell}">${entry.wave ?? 0}</td>`;
      html += `<td style="${cell}">${entry.kills ?? 0}</td>`;
      html += `<td style="${cell}">${entry.date || '—'}</td>`;
      html += `<td style="${cell}">${th}</td>`;
      html += `<td style="${cell}">${entry.seed || '—'}</td>`;
      html += `</tr>`;
    }
  }
  html += `</tbody></table>`;
  table.innerHTML = html;
}

// ── W4: THEOREM select (character-select screen) ──
// Toggleable cards for the 10 THEOREMS (data/theorems.js). 0-3 active slots
// (4 with the nz_pocketTheorem upgrade). Toggles write state.theorems + the
// guarded nz_theorems array; cards show name, desc and the ×(1+scoreMult)
// multiplier. In daily/weekly modes the panel is read-only (theorems are
// date/week-derived by main.js Task E — toggling would break determinism).
const THEOREM_SLOTS_BASE = 3;

function renderTheoremSelect() {
  if (!Array.isArray(state.theorems)) state.theorems = [];
  const container = document.getElementById('theorem-cards');
  if (!container) return;
  const pocket = !!_safeGet('nz_pocketTheorem');
  const slots = THEOREM_SLOTS_BASE + (pocket ? 1 : 0);
  const fixed = state.gameMode === 'daily' || state.gameMode === 'weekly';
  const slotEl = document.getElementById('theorem-slot-display');
  if (slotEl) {
    slotEl.textContent = fixed
      ? `${state.gameMode.toUpperCase()}: ${state.theorems.length} fixed theorem${state.theorems.length === 1 ? '' : 's'}`
      : `Slots: ${state.theorems.length} / ${slots}`;
  }
  let html = '';
  for (const t of THEOREMS) {
    const on = state.theorems.includes(t.id);
    const mult = `×${(1 + (t.scoreMult ?? 0.15)).toFixed(2)}`;
    const locked = fixed && !on;
    html += `<div class="char-card theorem-card ${on ? 'selected' : ''} ${locked ? 'locked' : ''}" data-theorem="${t.id}">`;
    html += `<div class="char-card-name">${t.name} <span style="color:#887755;font-style:italic;">${mult}</span></div>`;
    html += `<div class="char-card-desc">${t.desc}</div>`;
    if (locked) html += `<div class="char-card-unlock">FIXED FOR ${state.gameMode.toUpperCase()}</div>`;
    html += `</div>`;
  }
  container.innerHTML = html;
  container.querySelectorAll('.theorem-card:not(.locked)').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.dataset.theorem;
      if (fixed) return;
      const idx = state.theorems.indexOf(id);
      if (idx >= 0) {
        state.theorems.splice(idx, 1);
      } else {
        if (state.theorems.length >= THEOREM_SLOTS_BASE + (_safeGet('nz_pocketTheorem') ? 1 : 0)) return;
        state.theorems.push(id);
      }
      _safeSet('nz_theorems', JSON.stringify(state.theorems));
      renderTheoremSelect();
    });
  });
}

// ── W4: DAILY/WEEKLY theorem line (start screen) ──
// "TODAY: <theorem names> — ×<mult>" under the seed displays. Reads
// state.theorems (set by main.js Task E: daily/weekly date-hash derivation
// or the persisted nz_theorems for manual modes) and THEOREMS for names.
// main.js calls this whenever state.theorems or gameMode changes.
function updateDailyLine() {
  const el = document.getElementById('daily-theorem-line');
  if (!el) return;
  const active = (Array.isArray(state.theorems) ? state.theorems : [])
    .filter(id => THEOREMS.some(t => t.id === id));
  const mode = state.gameMode;
  if (active.length === 0 || (mode !== 'daily' && mode !== 'weekly')) {
    el.classList.add('hidden');
    return;
  }
  const names = active.map(id => {
    const t = THEOREMS.find(x => x.id === id);
    return t ? t.name : id;
  });
  let mult = 1;
  for (const id of active) {
    const t = THEOREMS.find(x => x.id === id);
    mult *= 1 + (t && t.scoreMult != null ? t.scoreMult : 0.15);
  }
  el.textContent = `${mode === 'weekly' ? 'THIS WEEK' : 'TODAY'}: ${names.join(' + ')} — ×${mult.toFixed(2)}`;
  el.classList.remove('hidden');
}

// ── W5: best ENDLESS wave (character-select screen) ──
// "Best Endless Wave: N" next to the classic best-wave line. Reads the
// persisted nzBestWaveEndless key — WRITTEN by main.js (Task E) at the
// endless epilogue (guarded), so this is purely presentational. Lazily
// created DOM node (like the event banner) so ui.js stays self-contained:
// the node is appended beside #best-wave-display (or body if that is
// missing) — no index.html / setup.js changes required.
let _bestEndlessEl = null;
function _getBestEndlessEl() {
  if (!_bestEndlessEl) {
    _bestEndlessEl = document.createElement('div');
    _bestEndlessEl.id = 'best-endless-display';
    _bestEndlessEl.className = 'char-best-wave';
    const anchor = document.getElementById('best-wave-display');
    (anchor && anchor.parentElement ? anchor.parentElement : document.body).appendChild(_bestEndlessEl);
  }
  return _bestEndlessEl;
}

function renderCharacterSelect() {
  document.getElementById('best-wave-display').textContent = state.bestWave;
  const endlessEl = _getBestEndlessEl();
  const bestEndless = parseInt(_safeGet('nzBestWaveEndless') || '0') || 0;
  endlessEl.textContent = `Best Endless Wave: ${bestEndless}`;
  const container = document.getElementById('character-cards');
  let html = '';
  for (const [id, ch] of Object.entries(CHARACTERS)) {
    const unlocked = isCharacterUnlocked(id);
    const selected = state.selectedChar === id;
    let unlockText = '';
    if (!unlocked) {
      if (ch.unlock === 'wave5') unlockText = 'Reach wave 5';
      else if (ch.unlock === 'wave10') unlockText = 'Reach wave 10';
      else if (ch.unlock === 'wave15') unlockText = 'Reach wave 15';
      else if (ch.unlock === 'wave20') unlockText = 'Reach wave 20';
      else if (ch.unlock === 'wave25') unlockText = 'Reach wave 25';
      else if (ch.unlock === 'allFragments') unlockText = 'Collect all 20 fragments';
    }
    html += `<div class="char-card ${unlocked ? '' : 'locked'} ${selected ? 'selected' : ''}" data-char="${id}">`;
    html += `<div class="char-card-symbol">${ch.symbol}</div>`;
    html += `<div class="char-card-name">${ch.name}</div>`;
    // (GoCharSel 2026-08-11) stat strip: the picker should surface the
    // starting value and absorb multiplier each digit brings, not hide them
    // in the flavor text. Absorb renders ×1 (or ×0.6 etc.); a non-default
    // maxHp (Infinity 80 / Phi 70) is appended so HP trades are visible.
    const statParts = [`VALUE ${ch.startValue ?? 0}`, `ABSORB \u00d7${ch.absorbMult ?? 1}`];
    if (ch.maxHp) statParts.push(`HP ${ch.maxHp}`);
    html += `<div class="char-card-stat">${statParts.join(' \u00b7 ')}</div>`;
    html += `<div class="char-card-desc">${ch.desc}</div>`;
    if (!unlocked) html += `<div class="char-card-unlock">⊘ ${unlockText}</div>`;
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

  // W4: theorem select panel lives on the same screen.
  renderTheoremSelect();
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
  if (!el) return;
  const anyBossLeft = state.enemies.some(e => e.type === 'boss' && !e.dead && !e.dying && e.hp > 0);
  if (anyBossLeft) return;
  el.classList.add('hidden');
}

// 2026-08-11 (presentation audit): lastHitSource carries internal enemy ids
// ("kMelee", "binaryGrid") that read like dev strings in the case-file
// epitaph. Surface the ledger's own names; unknown ids degrade to a prettified
// fallback so the line never shows raw camelCase.
const DEATH_SOURCE_NAMES = {
  kMelee: 'a blade', kRanged: 'a shot', normal: 'a number', fast: 'a quick number',
  tank: 'a heavy number', shooter: 'a marksman', splitter: 'a split number',
  fraction: 'a fraction', negative: 'a negative', imaginary: 'an imaginary',
  prime: 'a prime', exponent: 'a power', elite: 'an elite', bomber: 'a bomber',
  explosive: 'an explosive', voidcaller: 'a voidcaller', factorial: 'a factorial',
  amicable: 'an amicable pair', radix: 'a radix', lim: 'a limit', phi: 'φ',
  pi: 'π', canceller: 'a canceller', summation: 'a summation', inverse: 'an inverse',
  denominator: 'a denominator', mirror: 'a mirror', modulus: 'a modulus',
  matrix: 'a matrix', zero: 'a zero', epsilon: 'ε', vector: 'a vector',
  plotter: 'a plotter', tangent: 'a tangent', ghost: 'a ghost', clone: 'a clone',
  boss: 'the boss', pillar: 'the pillar', binaryGrid: 'the binary grid',
  shardField: 'the shard field', arena: 'the arena',
};
function deathSourceName(id) {
  if (DEATH_SOURCE_NAMES[id]) return DEATH_SOURCE_NAMES[id];
  return String(id)
    .replace(/^k/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
}

function showEpilogue(isWin = false) {
  const p = state.player;
  if (!p) return;
  document.getElementById('hud').classList.add('hidden');
  const modeKey = 'nzHighScore_' + (state.gameMode || 'normal');
  let modeHigh = 0;
  try {
    modeHigh = parseInt(localStorage.getItem(modeKey) || '0');
  } catch (e) { /* privacy mode: skip persisted high score */ }
  if (state.score > modeHigh) {
    try { localStorage.setItem(modeKey, String(state.score)); } catch (e) { /* noop */ }
  }
  state.highScore = Math.max(modeHigh, state.score);
  document.getElementById('final-score').textContent = String(state.score);
  document.getElementById('final-value').textContent = String(Math.floor(p.value));
  document.getElementById('final-kills').textContent = String(state.kills);
  document.getElementById('final-wave').textContent = String(state.wave);
  document.getElementById('high-score').textContent = String(state.highScore);

  const epIdx = Math.min(Math.floor(state.wave / 5), 5);
  let epilogueLine = EPILOGUE_LINES[epIdx] || '...the counting resumes elsewhere.';
  // 2026-08-07 (game-improvement): death-cause feedback — the ledger records
  // what ended the count. Win runs keep the pure epilogue line.
  if (!isWin && state.lastHitSource) {
    epilogueLine += `\n\nSlain by ${deathSourceName(state.lastHitSource)}.`;
  }
  document.getElementById('epilogue-text').textContent = epilogueLine;

  if (state.wave > state.bestWave) {
    state.bestWave = state.wave;
    try { localStorage.setItem('nzBestWave', String(state.bestWave)); } catch (e) { /* noop */ }
  }

  // Task D: the win epilogue (wave 25 cleared) offers "Continue Endless";
  // death epilogues keep it hidden.
  const contBtn = document.getElementById('continue-btn');
  if (contBtn) contBtn.classList.toggle('hidden', !isWin);

  // W4: digits earned line — main.js (Task E) computes the run's digits via
  // computeDigits and sets state.digitsEarned BEFORE calling showEpilogue
  // (fallback: the total balance on state.digits while digitsEarned is still
  // null — the state.js default; HIGH-2 comment).
  const digitsEl = document.getElementById('epilogue-digits');
  if (digitsEl) {
    const earned = state.digitsEarned != null ? state.digitsEarned : state.digits;
    digitsEl.textContent = `+${earned || 0} DIGITS`;
  }

  // W4: custom game-over line (Epitaph shop item, nz_epitaph).
  const epitaphEl = document.getElementById('epilogue-epitaph');
  if (epitaphEl) {
    const epitaph = _safeGet('nz_epitaph');
    if (epitaph) {
      epitaphEl.textContent = epitaph;
      epitaphEl.classList.remove('hidden');
    } else {
      epitaphEl.classList.add('hidden');
    }
  }

  document.getElementById('game-over').classList.remove('hidden');
}


// === js/main.js ===
// W6 VFX primitives (Task A lands in parallel): namespace import so the four
// new draw-only primitives (RunningSum/CommitFlash/WhiteoutWipe/
// PrimeFactorBurst) are safe to reference BEFORE they exist — a missing named
// import would fail at link time, a missing namespace property is just
// undefined. Every call site typeof-guards; the guards are no-ops once Task A
// lands (they were present in the tree at E implementation time).

// Bundle-safe W6 VFX accessor (2026-08-06 fix): build.js strips every
// `import` line when it flattens the sources into js/game.js, so the `w6fx`
// namespace does NOT exist in the built bundle — `typeof w6fx.CommitFlash`
// then throws ReferenceError the first time the fx queue draws (the game
// loop logged 'frame error: w6fx is not defined' every frame). In the
// bundle the primitives exist as top-level functions (classic script →
// window properties), so resolve through window there; in ESM tests the
// namespace exists. `typeof w6fx` is safe on an undeclared identifier.
const W6FX = (typeof w6fx !== 'undefined') ? w6fx : window;
// W6 A4 prime-factor helper (Task C): pure factorize(enemy.value) for the
// finisher burst. Guarded at the call site (cross-task contract).
// MED-2 (FlowAudit 2026-08-11): the unlockable set lives in
// data/achievements.js — ui.js's renderer once hand-rolled a 17-item copy
// (missing ledgerComplete) while this module had 18. One list, both sides.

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
function keyLabel(keys) {
  const map = { mouse1: 'LMB', mouse2: 'RMB', mouse3: 'MMB', ' ': 'SPACE', shift: 'SHIFT', tab: 'TAB', control: 'CTRL', alt: 'ALT', enter: 'ENTER', escape: 'ESC', backspace: 'BACKSPACE', keyw: 'W', keya: 'A', keys: 'S', keyd: 'D', keyq: 'Q', keyf: 'F', keyr: 'R' };
  return (keys || []).map((k) => map[k] || (k.length === 1 ? k.toUpperCase()
    : /^key.$/.test(k) ? k.slice(3).toUpperCase()
    : k.replace(/^arrow/, '').toUpperCase())).join(' / ');
}

function refreshControlsBindings() {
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

function checkAchievements() {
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
function deriveDailyTheorems(dateStr) {
  return pickTheorems(strHash(dateStr), 2);
}

// ISO-8601 week key "yyyy-Www" (the weekly stamp + seed + derivation source).
// Local calendar (QA audit 2026-08-11): sourced from the player's local
// y/m/d like the daily date — the UTC week rolled mid-afternoon in the
// Americas. The date math runs on UTC-normalized midnight so DST shifts
// can't skew the day deltas used in the week-number ceil().
function weeklyKey(now = new Date()) {
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}
function deriveWeeklyTheorems(weekKeyStr) {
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
function resolveTheorems() {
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
function resetEpilogueFlow() {
  _ended = false;
  _deathSeqStarted = false;
  _winDone = false;
  _deathSeqTimer = 0;
  state.epilogueShown = false;
  state.gameOver = false;
  state.endless = false;
}

function initGame() {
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

function update(dt, playerDt = dt) {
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

function continueEndless() {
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
