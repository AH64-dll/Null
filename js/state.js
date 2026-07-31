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
  gameTime: 0,
  combo: 0,
  comboTimer: 0,
  comboMilestones: new Set(),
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
  selectedChar: '0',
  gameMode: 'normal',
  restDuration: 2,
  highScore: 0,
  bestWave: parseInt(localStorage.getItem('nzBestWave') || '0'),
  fragmentsPickedUp: null,
  unlockedAchievements: null,
  accessibilityMode: false,
  restCount: 0,
  textScale: 1,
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
  _heartbeatTimer: 0
};
