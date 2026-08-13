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
export const state = {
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
