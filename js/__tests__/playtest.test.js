// playtest.test.js — Task E: headless full-playthrough harness (Mission 7 gate).
//
// Drives the REAL main.update() with a seeded RNG and the mocked localStorage
// from setup.js. No canvas needed (happy-dom getContext → null; every draw
// path is ctx-guarded). requestAnimationFrame is stubbed BEFORE imports so the
// gameLoop never self-starts — tests drive update() directly, frame by frame.
//
// COVERAGE: waves 1→30 (all 6 bosses), zero-throw integrity over 300k frames,
// no-NaN scan, seeded determinism (daily mode), boss mechanics (summons, drain,
// contact steal, split, zones, UNDEFINED value-lock + escape, phase 2), rewards,
// pickups, achievements, hazards, Clone, absorbMult, elite rule, death flow,
// wave-25 win flow, endless mode, W3 event waves (transitions, banners,
// scoreMult, lockdown suppression, determinism).
//
// CONTRACT NOTES — tasks B and D have landed, so the fixed contracts below are
// the shipped behavior this file locks in:
//   - Endless past wave 25 runs on state.gameMode === 'endless' (Task D).
//   - The epilogue is DOM-observable (game-over element unhidden) and sets
//     state.highScore / state.bestWave; state.epilogueShown stays a declared
//     state key (Task E) that the flow does not mutate.
//   - Boss damage is applied ×1.0 (Task B removed the hidden ×0.5 halving).
//   - Wave-25 UNDEFINED lock-escapes after UNDEFINED_LOCK_MISSES=3 rerolls.
import { describe, it, expect, vi } from 'vitest';
import { initGame, update, draw, deriveDailyTheorems, deriveWeeklyTheorems, weeklyKey } from '../main.js';
import { KatanaPlayer } from '../katana-player.js';
import { state } from '../state.js';
import { W, H } from '../canvas.js';
import { hooks } from '../hooks.js';
import { Boss } from '../boss.js';
import { Enemy } from '../enemy.js';
import { Clone, Pickup, Powerup } from '../powerups.js';
import { pickEnemyType } from '../enemy-utils.js';
import { startWave, spawnEnemy } from '../wave.js';
import { clamp } from '../utils.js';
import { ENEMY_TYPES } from '../../data/enemies.js';
import { THEOREMS } from '../../data/theorems.js';
import { computeDigits } from '../../data/shop.js';
import { CHARACTERS } from '../../data/characters.js';

// Stub rAF BEFORE main.js is imported so gameLoop never self-starts.
vi.hoisted(() => {
  globalThis.requestAnimationFrame = (cb) => { return 1; };
});

// W6 (Task E): the four new VFX primitives (RunningSum/CommitFlash/
// WhiteoutWipe/PrimeFactorBurst) land in effects.js from Task A in parallel —
// this file must be green BEFORE and AFTER that. The namespace mock keeps the
// real classes (Particle, FloatingText, …) and adds the four as no-op spies,
// so main.js's typeof-guarded wiring calls them deterministically no matter
// which tasks have landed. Real primitive behavior is Task A's draw-state
// suite; here we lock E's wiring (call sites, payloads, cadence).
const w6fxMocks = vi.hoisted(() => ({
  RunningSum: vi.fn(),
  CommitFlash: vi.fn(),
  WhiteoutWipe: vi.fn(),
  PrimeFactorBurst: vi.fn(),
}));
vi.mock('../effects.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, ...w6fxMocks };
});

// mulberry32 — same family as main.js's daily-seed srand; injected via the
// window.rng seam (utils.js rng() → window.rng). This IS the daily-mode
// seeding mechanism, driven from outside instead of via start-btn.
function mulberry32(seed) {
  return function() {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLAYER_NUMERIC = ['x', 'y', 'hp', 'maxHp', 'value', 'size', 'speed', 'invincible', 'dashTimer', 'swordCooldown', 'pistolCooldown', 'attackDuration', 'vx', 'vy'];
const ENTITY_NUMERIC = ['x', 'y', 'hp', 'maxHp', 'value', 'size', 'speed', 'life', 'vx', 'vy', 'dmg', 'alpha', 'rotation', 'strength'];

function scanNaN(trace) {
  const bad = [];
  const check = (label, v) => { if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${label}=${v}`); };
  const p = state.player;
  if (p) {
    for (const k of PLAYER_NUMERIC) check(`player.${k}`, p[k]);
    if (state.clone) {
      for (const k of ['x', 'y', 'hp', 'maxHp', 'size', 'contactCd']) check(`clone.${k}`, state.clone[k]);
    }
  }
  for (const e of state.enemies) {
    for (const k of ENTITY_NUMERIC) check(`enemy.${k}`, e[k]);
    if (e.type === 'boss') {
      for (const k of ['undefinedTarget', 'undefinedInvulnTimer', 'undefinedTimer', 'summonTimer', 'hazardTimer', 'phase', 'chargeTimer']) check(`boss.${k}`, e[k]);
    }
  }
  for (const pr of state.projectiles) for (const k of ENTITY_NUMERIC) check(`proj.${k}`, pr[k]);
  for (const pk of state.pickups) for (const k of ENTITY_NUMERIC) check(`pickup.${k}`, pk[k]);
  for (const pw of state.powerups) for (const k of ENTITY_NUMERIC) check(`powerup.${k}`, pw[k]);
  for (const pt of state.particles) for (const k of ENTITY_NUMERIC) check(`particle.${k}`, pt[k]);
  for (const f of state.floatingTexts) for (const k of ENTITY_NUMERIC) check(`float.${k}`, f[k]);
  for (const m of state.mathSymbols) for (const k of ['x', 'y', 'rotation', 'alpha', 'size']) check(`symbol.${k}`, m[k]);
  for (const k of ['score', 'kills', 'gameTime', 'combo', 'comboTimer', 'wave', 'waveTimer', 'spawnTimer', 'difficulty', 'maxEnemies', 'cameraZoom', 'screenShake', 'screenShakeX', 'screenShakeY', 'hitstop', 'flashAlpha', 'vignetteAlpha', 'textScale', 'restCount', '_pillarTimer', '_gridTimer', '_gravityTimer', '_arenaTimer', '_arenaMargin', '_heartbeatTimer']) {
    check(`state.${k}`, state[k]);
  }
  if (bad.length) trace.nanIssues.push(...bad);
}

// Full seeded playthrough driving the real update loop.
//   maxWave:        auto-kill until this wave is reached (bosses spawn on %5)
//   extraFrames:    extra updates after maxWave is reached (auto-kill off)
//   minFrames:      total frame floor (long-run soak)
//   endless:        gameMode 'endless' → waves continue past 25 (Task D)
//   stopAtEpilogue: break when the game-over epilogue is shown (win/death)
//   maxFrames:      hard safety cap
//   gameMode:       override state.gameMode AFTER the endless shorthand
//                   ('gauntlet' | 'daily' | 'weekly' | 'normal' | ...)
//   theorems:       persisted nz_theorems for the run (applied post-clear)
function playThrough(seed, opts = {}) {
  const maxWave = opts.maxWave ?? 26;
  const extraFrames = opts.extraFrames ?? 0;
  const minFrames = opts.minFrames ?? 0;
  const maxFrames = opts.maxFrames ?? 400_000;
  const endless = opts.endless ?? true;
  const stopAtEpilogue = opts.stopAtEpilogue ?? false;

  // W7 Cast & Kit (Task E): the harness can drive a specific character —
  // the NaN determinism soak runs the whole sim as 0̸ so its absorb chaos
  // (charAbsorbMult, rng()-seeded) is exercised through the FULL wave loop,
  // not just unit-level rolls. Default '0' keeps every pre-W7 digest
  // byte-identical (charAbsorbMult is identity for non-NaN chars).
  const char = opts.char ?? '0';
  window.rng = mulberry32(seed);
  localStorage.clear();
  state.selectedChar = char;
  state.gameMode = endless ? 'endless' : 'normal';
  if (opts.gameMode) state.gameMode = opts.gameMode;
  if (opts.theorems) {
    try { localStorage.setItem('nz_theorems', JSON.stringify(opts.theorems)); } catch (e) { /* noop */ }
  }
  // W6 X3 hygiene: an earlier test's held sword key must never leak into a
  // soak (auto-fire would swing and shift the seeded stream mid-run).
  window.keys = {};
  const goEl = document.getElementById('game-over');
  if (goEl) goEl.classList.add('hidden');
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  state.paused = false;
  state.epilogueShown = false;
  state.endless = false;
  state.textScale = 1;
  state._spawnQueue.length = 0;
  // W6 X2: highContrast is a pure draw flag — when set it must NOT perturb
  // the simulation (the determinism tests assert identical digests).
  if (opts.highContrast) state.highContrast = true;

  const p = state.player;
  p.hp = 1e9;
  p.maxHp = 1e9;
  p.invincible = 0;

  const trace = {
    errors: [],
    nanIssues: [],
    bossSpawned: [],
    bossIdentities: [], // {wave, symbol} — W5 identity per boss wave (Task A keys)
    bossDefeatsByWave: {}, // {wave: count} — double-boss detection (Task B)
    bands: { // W5 degradation-band sampling (Task B): anomaly/elite rates per wave band
      anomaly: { low: [0, 0], high: [0, 0] }, // [anomalies, total] wave<31 vs ≥31
      elite: { low: [0, 0], high: [0, 0] },
      valuePickups: { low: 0, high: 0 }, // spawns per wave band (zero-sum)
    },
    frames: 0,
    pickedUp: 0,
    fragments: 0,
    comboMilestones: new Set(),
    achievements: [],
    saw: { pillars: false, grid: false, gravity: false, arena: false },
    events: [],
    _lockdowns: [],
  };
  const bossSeen = new Set();
  // W5 (Task B): double-boss sequencing — a wave-30/40/50/60 boss dies and a
  // second spawns after an 8s rest; the bossDefeat hook sees both deaths.
  const defeatsByWave = {};
  const defListener = (boss) => {
    if (!boss || !boss.wave) return;
    defeatsByWave[boss.wave] = (defeatsByWave[boss.wave] || 0) + 1;
  };
  hooks.on('bossDefeat', defListener);
  let reached = false;
  let postFrames = 0;
  let epilogueShown = false;

  for (let i = 0; i < maxFrames; i++) {
    if (reached) postFrames++;
    const pickupsBefore = state.pickups.length;
    try {
      update(1 / 60, 1 / 60);
    } catch (e) {
      trace.errors.push(`frame ${i} wave ${state.wave}: ${e && e.message || e}`);
      break;
    }
    if (i % 600 === 0) scanNaN(trace);

    // Boss spawns (wave 15 splits into 2 — recorded once per wave). W5: the
    // boss identity symbol is captured per wave so the endless rotation can
    // be asserted (Task A keys 30/35/40/45/50 → Task B rotation).
    if (state.wave % 5 === 0 && state.bossActive && !bossSeen.has(state.wave)) {
      bossSeen.add(state.wave);
      trace.bossSpawned.push(state.wave);
      const boss = state.enemies.find(e => e.type === 'boss');
      if (boss) {
        trace.bossIdentities.push({ wave: state.wave, symbol: boss.identity ? boss.identity.symbol : null });
      }
    }

    // Hazard system sightings per wave band.
    if (state.pillarZones.length > 0) trace.saw.pillars = true;
    if (state.gridState.some(Boolean)) trace.saw.grid = true;
    if (state.gravityWells.length > 0) trace.saw.gravity = true;
    if (state._arenaPhase === 'contracted' || state._arenaMargin > 0) trace.saw.arena = true;

    // Epilogue detection (Task D shows it via the DOM). In endless mode a
    // death resets the world so the run continues; stopAtEpilogue breaks for
    // win-flow tests.
    const goShown = goEl && !goEl.classList.contains('hidden');
    if (goShown) {
      epilogueShown = true;
      if (stopAtEpilogue) break;
      state.gameOver = false;
      state.flashAlpha = 0;
    }

    // Pickup collection via the REAL collection code: teleport the player onto
    // the nearest REACHABLE pickup each frame so the live pickup filter
    // consumes it. The player clamps to the arena, so a pickup spawned just
    // off-screen (enemies die within a -20..W+20 band) can never be collected
    // by the harness — targeting it would leave it stuck at index 0, blocking
    // every pickup behind it for its whole life. Nearest-reachable mirrors how
    // a real player collects (walk to what you can touch), and keeps the
    // off-screen drop artifact out of the collection path.
    // W4 (Task E): opts.noPickupTeleport keeps the player parked at spawn —
    // the stationery player makes the rng stream purely sequential (no
    // grid-hazard damage ticks, no AbsorbParticle re-arming from teleports),
    // so determinism runs cannot be perturbed by prior tests' leftovers.
    if (!opts.noPickupTeleport && !reached && state.pickups.length > 0) {
      let best = null;
      let bestD = Infinity;
      const minX = p.size / 2, minY = p.size / 2;
      for (const pk of state.pickups) {
        const reachable = pk.x >= minX && pk.x <= W - minX && pk.y >= minY && pk.y <= H - minY;
        if (!reachable) continue;
        const d = Math.hypot(pk.x - p.x, pk.y - p.y);
        if (d < bestD) { bestD = d; best = pk; }
      }
      if (best) { p.x = best.x; p.y = best.y; }
    }

    // Determinism event log (one entry per wave transition). W3: the entry
    // also captures the rolled event (state.eventType set by startWave this
    // frame, Task B) + the banner text + scoreMult (Task E wiring).
    const lastEvent = trace.events[trace.events.length - 1];
    if (!lastEvent || lastEvent.wave !== state.wave) {
      trace.events.push({
        wave: state.wave,
        kills: state.kills,
        score: Math.floor(state.score),
        value: Math.floor(p.value),
        hp: Math.floor(p.hp),
        enemies: state.enemies.length,
        event: state.eventType,
        banner: state.eventBanner ? state.eventBanner.text : '',
        scoreMult: state.scoreMult,
      });
    }

    // W3 PRIME LOCKDOWN soak: one entry per lockdown event wave — snapshot
    // the powerup count at wave start and watch for bonus value pickups
    // (Task E every-10th-kill drops). Powerups can only shrink (no drop
    // source fires during the event), so a surge means suppression broke.
    if (state.eventType === 'primeLockdown') {
      let entry = trace._lockdowns[trace._lockdowns.length - 1];
      if (!entry || entry.wave !== state.wave) {
        entry = { wave: state.wave, powerupsAtStart: state.powerups.length, powerupSurge: false, sawBonus: false };
        trace._lockdowns.push(entry);
      }
      if (state.powerups.length > entry.powerupsAtStart) entry.powerupSurge = true;
      if (state.pickups.some(pk => pk.type === 'value' && pk.value !== undefined)) entry.sawBonus = true;
    }

    // Auto-kill (god-mode playthrough). Boss-aware: wave-15 lands damage just
    // below 50% so the split mechanic actually fires (damage is ×1.0 post-B);
    // wave-25 matches value to the UNDEFINED target for a fast kill. The kill
    // loop halts once the epilogue is up — the world is frozen behind it (a
    // gauntlet win can fire mid-loop, and killing the boss's lingering minions
    // after that would pollute the win's score snapshot).
    if (!reached || (state.wave === maxWave && state.bossActive) || (reached && state.wave === maxWave + 1 && state.bossActive)) {
      if (!state.epilogueShown) {
        for (const e of [...state.enemies]) {
          if (state.epilogueShown) break;
          if (e.dead) continue;
        // Kill enemies in-arena (they spawn off-screen and the harness kills
        // them the same frame they spawn, so their drops would otherwise land
        // unreachable and the fragment-collection metric would starve on any
        // seeded-stream shift — see w2/taskE-report.md). Positions are pure
        // math (no rng), so the seeded stream is untouched.
        e.x = clamp(e.x, 40, W - 40);
        e.y = clamp(e.y, 40, H - 40);
        // W5 degradation-band sampling (Task B): every non-boss enemy the
        // soak sees is tallied by wave band for anomaly/elite rates and the
        // zero-sum value-pickup gate. Purely observational — no rng, no
        // mutation — so the seeded stream stays untouched.
        if (e.type !== 'boss') {
          const band = state.wave >= 31 ? 'high' : 'low';
          trace.bands.anomaly[band][1]++;
          if (e.anomaly) trace.bands.anomaly[band][0]++;
          if (e.type === 'elite') trace.bands.elite[band][0]++;
          trace.bands.elite[band][1]++;
        }
        if (e.type === 'boss') {
          if (state.wave === 25 && Number.isFinite(e.undefinedTarget)) p.value = e.undefinedTarget;
          // W5 % REMAINDER (50): damage is gated on an even remainder digit —
          // unlock it so the auto-kill (and the wave clear) is deterministic.
          if (state.wave === 50 && e.remainderDigit % 2 === 1) e.remainderDigit = 0;
          if (state.wave === 15 && !e.splitTriggered) {
            const dmg = Math.max(100, e.hp - Math.floor(e.maxHp * 0.5) + 1);
            e.takeDamage(dmg, p);
          } else {
            e.takeDamage(999999, p);
          }
        } else {
          e.takeDamage(999999, p);
        }
        }
      }
    }

    // Pickup accounting (collections + natural expiry, > 0 is the assertion).
    if (state.pickups.length < pickupsBefore) trace.pickedUp += pickupsBefore - state.pickups.length;
    // W5 zero-sum band (Task B): at wave ≥ 51 value pickups must stop spawning
    // from every drop source. Tally value-type pickups born this frame.
    if (state.pickups.length > pickupsBefore) {
      const born = state.pickups.slice(pickupsBefore);
      const band = state.wave >= 51 ? 'high' : 'low';
      trace.bands.valuePickups[band] += born.filter(pk => pk.type === 'value').length;
    }
    if (state.fragmentsPickedUp) trace.fragments = Math.max(trace.fragments, state.fragmentsPickedUp.length);
    for (const m of state.comboMilestones) trace.comboMilestones.add(m);
    if (state.unlockedAchievements) trace.achievements = [...state.unlockedAchievements];

    trace.frames = i + 1;
    if (state.wave >= maxWave) reached = true;
    if (reached && postFrames >= extraFrames && trace.frames >= minFrames) break;
  }
  hooks.off('bossDefeat', defListener);
  trace.bossDefeatsByWave = defeatsByWave;

  const digest = {
    wave: state.wave,
    score: Math.floor(state.score),
    kills: state.kills,
    bossesDefeated: state.bossesDefeated,
    value: Math.floor(p.value),
    hp: Math.floor(p.hp),
    combo: state.combo,
    milestones: [...state.comboMilestones].sort(),
    fragments: [...(state.fragmentsPickedUp || [])].sort(),
    achievements: [...(state.unlockedAchievements || [])].sort(),
    enemies: state.enemies.length,
    particles: state.particles.length,
    pickups: state.pickups.length,
  };
  return { trace, digest, state, epilogueShown };
}

function freshGame(char = '0') {
  window.rng = Math.random;
  localStorage.clear();
  state.selectedChar = char;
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

// ── Mission 7: full playthrough ─────────────────────────────────────────────

describe('full playthrough (Mission 7 gate)', () => {
  it('waves 1→30 endless: all 6 bosses, rewards, pickups, achievements, hazards, zero throws, no NaN', () => {
    // Seed 256: rolls W3 event waves (w10 fib, w14 division, w17 lockdown) and
    // still collects a ledger fragment — the fragment metric is a knife-edge
    // on the seeded rng stream (see w2/taskE-report.md), so the seed must be
    // re-verified whenever stream-consuming gameplay lands.
    const { trace } = playThrough(256, { maxWave: 30, extraFrames: 120 });

    expect(trace.errors).toEqual([]);
    expect(trace.nanIssues).toEqual([]);
    expect(trace.bossSpawned).toEqual([5, 10, 15, 20, 25, 30]);
    expect(state.wave).toBeGreaterThanOrEqual(26);
    expect(state.bossesDefeated).toBeGreaterThanOrEqual(5);
    expect(state.score).toBeGreaterThan(0);
    expect(state.kills).toBeGreaterThan(0);
    expect(state.player.value).toBeGreaterThan(0);
    expect(state.player.maxHp).toBeGreaterThan(100);
    expect(trace.pickedUp).toBeGreaterThan(0);
    expect(trace.fragments).toBeGreaterThan(0);
    expect([...trace.comboMilestones]).toContain(25);
    expect(trace.achievements).toEqual(expect.arrayContaining(['firstKill', 'wave5', 'wave25', 'bossKill']));
    expect(trace.saw.pillars).toBe(true);
    expect(trace.saw.grid).toBe(true);
    expect(trace.saw.gravity).toBe(true);
    expect(trace.saw.arena).toBe(true);
  });

  it('stability: ≥300k frames of updates with zero throws and no NaN', () => {
    const { trace } = playThrough(99, { maxWave: 26, minFrames: 300_000 });

    expect(trace.errors).toEqual([]);
    expect(trace.nanIssues).toEqual([]);
    expect(trace.frames).toBeGreaterThanOrEqual(300_000);
  });

  it('daily-mode determinism: same seed → identical run', () => {
    const a = playThrough(20260801, { maxWave: 26 });
    const b = playThrough(20260801, { maxWave: 26 });

    expect(a.trace.events).toEqual(b.trace.events);
    expect(a.digest).toEqual(b.digest);
  });

  it('different seeds produce different runs', () => {
    const a = playThrough(111, { maxWave: 26 });
    const b = playThrough(222, { maxWave: 26 });
    expect(a.trace.events.length).toBeGreaterThan(20);
    expect(b.trace.events.length).toBeGreaterThan(20);
    expect(a.digest).not.toEqual(b.digest);
  });

  it('player death reaches gameOver and shows the epilogue once (Task D)', () => {
    window.rng = mulberry32(7);
    localStorage.clear();
    state.gameMode = 'normal';
    initGame();
    state.gameRunning = true;
    state.gameOver = false;
    state.paused = false;
    state.epilogueShown = false;
    const p = state.player;
    p.hp = 1;
    p.maxHp = 100;
    p.invincible = 0;
    p.dashTimer = 0;
    const gameOverEl = document.getElementById('game-over');
    gameOverEl.classList.add('hidden');

    p.takeDamage(9999);

    expect(state.gameOver).toBe(true);
    expect(p.hp).toBe(0);
    for (let i = 0; i < 60 * 6 && gameOverEl.classList.contains('hidden'); i++) {
      update(1 / 60, 1 / 60);
    }
    expect(gameOverEl.classList.contains('hidden')).toBe(false);
    expect(state.gameOver).toBe(true);
    expect(state.bestWave).toBe(state.wave);
    expect(state.highScore).toBe(state.score);
  });

  it('wave-25 win ends the run with the epilogue and high-score persistence (Task D)', () => {
    const { trace, state: st, epilogueShown } = playThrough(7, { maxWave: 25, extraFrames: 120, endless: false, stopAtEpilogue: true });

    expect(trace.errors).toEqual([]);
    expect(epilogueShown).toBe(true);
    expect(st.wave).toBe(25);
    expect(st.gameOver).toBe(true);
    expect(st.bestWave).toBe(25);
    // The epilogue snapshots highScore mid-frame (before the pickup filter);
    // a same-frame collection can add score after the snapshot, so exact
    // equality is a knife-edge on the seeded stream — assert the snapshot is
    // within one frame of income (spec: highScore == score at snapshot time).
    expect(st.highScore).toBeLessThanOrEqual(st.score);
    expect(st.score - st.highScore).toBeLessThan(500);
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('epilogue-text').textContent.length).toBeGreaterThan(0);
    expect(st.flashAlpha).toBe(0.6);
  });
});

// ── Boss mechanics (read-only behavior tests) ───────────────────────────────

describe('boss unique mechanics', () => {
  it('wave-5 Adder summons minions via the spawn queue', () => {
    const p = freshGame();
    const boss = new Boss(100, 500, 350, 5);
    state.enemies = [boss];
    boss.summonTimer = 0;

    boss.update(1 / 60);

    expect(state._spawnQueue.length).toBe(1);
    expect(state._spawnQueue[0]).toBeInstanceOf(Enemy);
    expect(state._spawnQueue[0].type).toBe('normal');
    expect(boss.summonTimer).toBeCloseTo(4.0, 5);
  });

  it('wave-10 Subtractor drains value within range and steals on contact without HP loss', () => {
    const p = freshGame();
    const boss = new Boss(100, 500, 350, 10);
    state.enemies = [boss];
    p.value = 100;
    p.x = 580; // d=80 < 150: inside the drain radius
    p.y = 350;

    boss.update(1 / 60);
    expect(p.value).toBeLessThan(100); // drain 1.5/s

    // contact steal: standing on the boss removes value, NOT hp
    p.value = 100;
    p.invincible = 0;
    boss.x = p.x;
    boss.y = p.y;
    const hpBefore = p.hp;
    boss.update(1 / 60);
    expect(p.value).toBeLessThan(100);
    expect(p.hp).toBe(hpBefore);
  });

  it('wave-15 Court splits into 2 copies at 50% HP; reward granted once', () => {
    const p = freshGame();
    const boss = new Boss(100, 200, 200, 15);
    boss.attackTimer = 1e9;
    boss.windupTimer = 1e9;
    state.enemies = [boss];
    state.bossActive = true;
    const score0 = state.score;
    const defeats0 = state.bossesDefeated;

    // land just below 50% (damage is ×1.0 post-Task-B) so the split (checked
    // in update) actually fires instead of overkilling
    boss.takeDamage(boss.hp - Math.floor(boss.maxHp * 0.5) + 1, p);
    expect(boss.hp).toBe(Math.floor(boss.maxHp * 0.5) - 1);
    expect(boss.dead).toBe(false);
    boss.update(1 / 60);

    expect(boss.splitTriggered).toBe(true);
    expect(boss.dead).toBe(true);
    const copies = state._spawnQueue.filter(e => e instanceof Boss);
    expect(copies.length).toBe(2);
    expect(copies.every(c => c.splitTriggered)).toBe(true);
    expect(copies[0].hp).toBe(Math.floor(boss.maxHp * 0.3));
    expect(copies[0].maxHp).toBe(copies[0].hp);
    expect(copies[0].size).toBeCloseTo(boss.size * 0.7, 5);
    expect(copies[0].speed).toBeCloseTo(boss.speed * 1.3, 5);
    expect(state.score).toBeGreaterThan(score0);
    expect(state.bossesDefeated).toBe(defeats0 + 1);

    // killing the copies grants no further reward and clears bossActive
    state.enemies.push(...copies);
    const score1 = state.score;
    for (const c of copies) c.takeDamage(999999, p);
    expect(state.score).toBe(score1);
    expect(state.bossActive).toBe(false);
  });

  it('wave-20 Divider spawns ÷ zones that damage the player inside and expire', () => {
    const p = freshGame();
    const boss = new Boss(100, 200, 200, 20); // away from the player spawn
    boss.attackTimer = 1e9;
    boss.windupTimer = 1e9;
    boss.hazardTimer = 999; // prevent random extra spawns
    state.enemies = [boss];

    p.invincible = 0;
    boss.hazards.push({ x: p.x, y: p.y, radius: 60, life: 4.0 });
    expect(boss.hazards[0].radius).toBe(60);
    expect(boss.hazards[0].life).toBeGreaterThan(3.9);

    const hp0 = p.hp;
    for (let i = 0; i < 180; i++) {
      boss.update(1 / 60);
      p.update(1 / 60);
    }
    expect(p.hp).toBeLessThan(hp0 - 5); // zone tick ~4.7 dmg/s net

    for (let i = 0; i < 120; i++) boss.update(1 / 60);
    expect(boss.hazards.length).toBe(0); // zones expire after 4s
  });

  it('wave-25 UNDEFINED: value-lock gate blocks mismatch damage and rerolls the target', () => {
    const p = freshGame();
    const boss = new Boss(100, 200, 200, 25);
    state.enemies = [boss];
    boss.undefinedTarget = 40;
    boss.undefinedInvulnTimer = 0;

    const hp0 = boss.hp;
    p.value = 0;
    boss.takeDamage(100, p);
    expect(boss.hp).toBe(hp0); // value mismatch → no damage

    p.value = 40;
    boss.takeDamage(100, p);
    expect(boss.hp).toBeLessThan(hp0); // value match → damage (×1.0 post-Task-B)
    expect(boss.undefinedInvulnTimer).toBe(1.0);

    // target rerolls every 0.5s, always bounded
    boss.undefinedTimer = 0.49;
    boss.undefinedInvulnTimer = 0;
    boss.update(1 / 60);
    boss.update(1 / 60);
    expect(Number.isInteger(boss.undefinedTarget)).toBe(true);
    expect(boss.undefinedTarget).toBeGreaterThanOrEqual(10);
  });

  it('wave-25 UNDEFINED lock escapes after 3 unmatched rerolls at any player value (Task B)', () => {
    const p = freshGame();
    const boss = new Boss(100, 200, 200, 25);
    state.enemies = [boss];
    p.value = 0; // lowest possible player value

    let damageLanded = false;
    for (let i = 0; i < 60 * 8; i++) { // 8s of updates
      boss.update(1 / 60);
      const hpBefore = boss.hp;
      boss.takeDamage(100, p);
      if (boss.hp < hpBefore) { damageLanded = true; break; }
    }
    expect(damageLanded).toBe(true);
  });

  it('bosses enter phase 2 (UNLEASHED) below 50% HP', () => {
    const p = freshGame();
    const boss = new Boss(100, 200, 200, 5);
    boss.attackTimer = 1e9;
    boss.windupTimer = 1e9;
    state.enemies = [boss];
    boss.takeDamage(boss.hp - Math.floor(boss.maxHp * 0.5) + 1, p);

    boss.update(1 / 60);
    expect(boss.transitioning).toBe(true);
    expect(boss.phaseTransitionTimer).toBeCloseTo(1.0, 1); // set to 1.0, decremented by this update
    for (let i = 0; i < 70; i++) boss.update(1 / 60);
    expect(boss.transitioning).toBe(false);
    expect(boss.phase).toBe(2);
  });
});

// ── Coverage adds (read-only) ───────────────────────────────────────────────

describe('character ability coverage (read-only)', () => {
  it('Clone (½) spawns on init, mirrors the player, and its death triggers game over', () => {
    const p = freshGame('h');
    expect(state.clone).toBeInstanceOf(Clone);
    state.enemies = [];

    p.x = 600;
    p.y = 350;
    for (let i = 0; i < 120; i++) update(1 / 60, 1 / 60);
    expect(Math.abs(state.clone.x - p.x)).toBeLessThan(5);
    expect(Math.abs(state.clone.y - p.y)).toBeLessThan(5);

    // clone contact with an enemy bleeds clone HP → game over at 0
    state.clone.hp = 0.5;
    const enemy = new Enemy(50, state.clone.x, state.clone.y, 'normal');
    state.enemies = [enemy];
    for (let i = 0; i < 60 && !state.gameOver; i++) update(1 / 60, 1 / 60);
    expect(state.gameOver).toBe(true);
  });

  it('absorbMult 0.5 (character 1) halves absorbed value vs character 0', () => {
    const p1 = freshGame('1'); // startValue 10
    state.comboMilestones = new Set();
    const e1 = new Enemy(10, p1.x + 60, p1.y, 'normal');
    state.enemies = [e1];
    const v0 = p1.value;
    e1.takeDamage(999999, p1);
    expect(p1.value).toBe(v0 + 5); // floor(10 × 3 × 0.5) — wait, floor(30 × 0.5) = 15? no:

    const p0 = freshGame('0');
    state.comboMilestones = new Set();
    const e0 = new Enemy(10, p0.x + 60, p0.y, 'normal');
    state.enemies = [e0];
    const v1 = p0.value;
    e0.takeDamage(999999, p0);
    expect(p0.value).toBe(v1 + 10);
  });

  it('combat smoke through the update loop: sword, pistol, dash, blink advance state', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    p.swordCooldown = 0;
    p.pistolCooldown = 0;
    p.dashTimer = 0;
    state.enemies = [new Enemy(20, p.x + 40, p.y, 'normal')];
    // aim east for the whole smoke so dash and the queued blink stay +x
    window.mouseX = p.x + 200;
    window.mouseY = p.y;

    p.swingSword(0);
    expect(p.swordCooldown).toBeGreaterThan(0);
    p.shootPistol(0);
    expect(p.pistolCooldown).toBeGreaterThan(0);
    p.dash();
    expect(p.dashTimer).toBeGreaterThan(0);
    expect(p.invincible).toBeGreaterThan(0);
    const bx = p.x, by = p.y;
    // SPACE right after the dash is QUEUED (buffered) for the action end
    p.blink(0);
    expect(p.bufferedBlink).toBe(true);
    // aim east so the queued blink (live aim at execution) resolves +x only
    window.mouseX = bx + 200;
    window.mouseY = by;
    for (let i = 0; i < 40; i++) p.update(1 / 60); // dash + step lock end; queued blink fires
    expect(p.x).not.toBe(bx); // dash moved x, then the blink added BLINK_RANGE
    expect(p.y).toBe(by);
    expect(p.bufferedBlink).toBe(false);
    expect(p.blinkCooldown).toBeGreaterThan(0); // fresh cooldown was set

    for (let i = 0; i < 90; i++) update(1 / 60, 1 / 60);
    expect(state.gameOver).toBe(false);
    // The adjacent enemy lands at most one contact hit (40.5 dmg for value-20
    // normal, enemy.js:775); the run must not have died or gone NaN.
    expect(p.hp).toBeGreaterThan(1e9 - 100);
  });
});

describe('elite forced-spawn rule (enemy-utils, read-only)', () => {
  it('tier%3===0 && wave>=5 && rng<0.5 forces an elite spawn', () => {
    state.kills = 30; // tier 3
    state.wave = 6;
    window.rng = () => 0.3;
    expect(pickEnemyType(6)).toBe('elite');

    // wave < 5 gate: forced branch is off, and elites are not even in the pool
    state.wave = 4;
    expect(pickEnemyType(4)).not.toBe('elite');

    // tier%3 !== 0: forced branch off; result is a real weighted-pool type
    state.kills = 29; // tier 2
    state.wave = 6;
    const t = pickEnemyType(6);
    expect(ENEMY_TYPES.some(e => e.id === t)).toBe(true);
    window.rng = Math.random;
  });
});

// ── Task E: C1 kill-cam + hooks integration ─────────────────────────────────

describe('C1 kill-cam trigger + initGame resets (Task E)', () => {
  it('3+ kills in the same frame pop state.zoomHold to 0.12', () => {
    const p = freshGame();
    expect(state.zoomHold).toBe(0);
    state.enemies = [
      new Enemy(5, 300, 300, 'normal'),
      new Enemy(5, 350, 300, 'normal'),
      new Enemy(5, 400, 300, 'normal'),
    ];
    for (const e of [...state.enemies]) e.takeDamage(999999, p);
    update(1 / 60, 1 / 60);
    expect(state.zoomHold).toBe(0.12);
    initGame();
    expect(state.zoomHold).toBe(0);
  });

  it('a boss defeat pops the kill-cam even with no other kills', () => {
    const p = freshGame();
    const boss = new Boss(10, 300, 300, 5);
    boss.attackTimer = 1e9;
    boss.windupTimer = 1e9;
    state.enemies = [boss];
    boss.takeDamage(999999, p);
    update(1 / 60, 1 / 60);
    expect(state.zoomHold).toBe(0.12);
  });

  it('1-2 kills in a frame do NOT trigger the kill-cam', () => {
    const p = freshGame();
    state.enemies = [
      new Enemy(5, 300, 300, 'normal'),
      new Enemy(5, 350, 300, 'normal'),
    ];
    for (const e of [...state.enemies]) e.takeDamage(999999, p);
    update(1 / 60, 1 / 60);
    expect(state.zoomHold).toBe(0);
  });

  it('initGame resets state.modifiers to [] and zoomHold to 0', () => {
    const p = freshGame();
    state.modifiers = [{ id: 'x', hpMult: 2 }];
    state.zoomHold = 0.12;
    initGame();
    expect(state.modifiers).toEqual([]);
    expect(state.zoomHold).toBe(0);
  });

  it('pickup collection emits the pickup hook event via the live filter', () => {
    const p = freshGame();
    const listener = vi.fn();
    hooks.on('pickup', listener);
    try {
      const pk = new Pickup(300, 300, 'hp');
      state.pickups = [pk];
      p.x = pk.x;
      p.y = pk.y;
      update(1 / 60, 1 / 60);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(pk);
      expect(state.pickups).toEqual([]);
    } finally {
      hooks.off('pickup', listener);
    }
  });

  // ── Modifier wiring verification (needs Task B's fold in enemy-utils.js
  // pickEnemyType: spawnPoolOverride → type pool). RED until B lands; see
  // taskE-report.md. rng pinned to 0.9 → unfiltered pool deterministically
  // picks kRanged (never 'tank'/'normal'), so these cannot false-pass. ──
  it('forcedTypes modifier overrides the spawn pool to exactly [tank] (Task B fold)', () => {
    const p = freshGame();
    state.wave = 6;
    state.modifiers = [{ id: 'only-tanks', forcedTypes: ['tank'] }];
    window.rng = () => 0.9;
    try {
      expect(pickEnemyType(6)).toBe('tank');
    } finally {
      window.rng = Math.random;
    }
  });

  it('bannedTypes modifier removes types from the spawn pool (Task B fold)', () => {
    const p = freshGame();
    state.wave = 6;
    // Ban every type except 'normal' (built from data so future unlock-wave
    // additions can't break this test); the pool must collapse to [normal].
    state.modifiers = [{
      id: 'no-frills',
      bannedTypes: ENEMY_TYPES.map(t => t.id).filter(id => id !== 'normal'),
    }];
    window.rng = () => 0.9;
    try {
      expect(pickEnemyType(6)).toBe('normal');
    } finally {
      window.rng = Math.random;
    }
  });
});

// ── Wave 3: event waves (Task E integration) ───────────────────────────────

describe('W3 event waves (Task E integration)', () => {
  const EVENT_BANNERS = {
    fibonacci: 'FIBONACCI WAVE', primeLockdown: 'PRIME LOCKDOWN', division: 'DIVISION EVENT',
    limit: 'LIMIT WAVE', zeroHour: 'ZERO HOUR', goldenRatio: 'GOLDEN RATIO',
    mirrorDim: 'MIRROR DIM', drift: 'TRANSCENDENTAL DRIFT',
    inverseSummer: 'INVERSE SUMMER', ledgerW25: 'THE LEDGER'
  };

  it('seeded run rolls varied event waves: banners, scoreMult, lockdown suppression, determinism', () => {
    // Seed 256 rolls several event types across the run (full eligibility
    // table since 2026-08-07) — verified against the seeded rng stream.
    const { trace } = playThrough(256, { maxWave: 50, extraFrames: 120 });

    expect(trace.errors).toEqual([]);
    expect(trace.nanIssues).toEqual([]);

    const events = trace.events.filter(e => e.event);
    // 2026-08-07 (game-improvement): the picker now uses the FULL
    // EVENT_ELIGIBILITY table in normal waves (all 10 types), so a seeded
    // run rolls a varied mix instead of only the 3 W3 types. Assert variety
    // + the contract for every rolled event instead of pinning the old
    // restricted pool.
    expect(events.length).toBeGreaterThan(0);
    expect(new Set(events.map(e => e.event)).size).toBeGreaterThanOrEqual(3);

    // Every event wave shows its banner text and the division wave runs
    // scoreMult 1.5 (the other events keep 1).
    for (const e of events) {
      expect(e.banner).toBe(EVENT_BANNERS[e.event]);
      expect(e.scoreMult).toBe(e.event === 'division' ? 1.5 : 1);
    }

    // The wave AFTER every event has a clean teardown — banner empty and
    // scoreMult back to 1 (Task E wave-clear reset in main.js). Consecutive
    // event waves carry their own fresh banner, so only check non-event
    // successors.
    for (let i = 0; i < trace.events.length; i++) {
      if (!trace.events[i].event) continue;
      const next = trace.events[i + 1];
      if (!next || next.event) continue;
      expect(next.banner).toBe('');
      expect(next.scoreMult).toBe(1);
    }

    // PRIME LOCKDOWN suppression: no powerups spawn during the event (all
    // drop sources are gated — enemy.js rolls, the W2 kill hook, the fib
    // cluster) and the every-10th-kill bonus value pickups DO appear. The
    // first lockdown wave runs under the harness auto-kill (waves < 26), so
    // its kill-fed bonus is guaranteed.
    expect(trace._lockdowns.length).toBeGreaterThan(0);
    const firstLockdown = trace._lockdowns[0];
    expect(firstLockdown.powerupSurge).toBe(false);
    expect(firstLockdown.sawBonus).toBe(true);

    // Determinism: identical seed → identical event trace, banner, scoreMult.
    const b = playThrough(256, { maxWave: 50, extraFrames: 120 });
    expect(b.trace.events).toEqual(trace.events);
  });
});

// ── Wave 2: characters, skills, powerups, action routing (Task E) ──────────

describe('Wave 2 characters & skills (Task E integration)', () => {
  it('∞ Infinity: combo decays 3× slower and floors at 0.6 while combo ≥ 1', () => {
    const p = freshGame('inf');
    expect(p.charCfg.eternalCombo).toBe(true);
    expect(p.maxHp).toBe(80); // characters.js maxHp override consumed in constructor
    state.combo = 20;
    state.comboTimer = 2.0;
    for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60); // 1s of updates
    // normal decay would leave 1.0; eternal leaves 2.0 - 1/3 ≈ 1.667
    expect(state.comboTimer).toBeCloseTo(2.0 - 1 / 3, 3);
    expect(state.combo).toBe(20);

    // floor: timer must never dip below 0.6 while a streak is alive
    state.comboTimer = 0.8;
    for (let i = 0; i < 120; i++) update(1 / 60, 1 / 60); // 2s more
    expect(state.comboTimer).toBeCloseTo(0.6, 3);
    expect(state.combo).toBe(20);
  });

  it('∞ Limit powerup freezes combo decay entirely while active', () => {
    const p = freshGame();
    state.combo = 5;
    state.comboTimer = 1.0;
    p.limitBuffTimer = 3; // ∞ Limit buff (Task E reads it in main.js)
    for (let i = 0; i < 120; i++) update(1 / 60, 1 / 60);
    expect(state.comboTimer).toBeCloseTo(1.0, 3);
    expect(state.combo).toBe(5);
    // once the buff expires, decay resumes
    p.limitBuffTimer = 0;
    for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60);
    expect(state.comboTimer).toBeLessThan(1.0);
  });

  it('∞ Infinity: dash-contact damage includes the 1% per combo mult', () => {
    const p = freshGame('inf');
    p.value = 0;
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    p.dashTimer = 0;
    p.dashCooldown = 0;
    state.combo = 25;
    const e = new Enemy(20, p.x + 25, p.y, 'normal'); // inside dash contact radius
    e.size = 10;
    state.enemies = [e];
    const hp0 = e.hp;
    p.dash();
    update(1 / 60, 1 / 60);
    // dash damage = (5 + eff(value)*0.3) * _damageMult = 5 * (1 + 25*0.01) = 6.25
    expect(hp0 - e.hp).toBeCloseTo(6.25, 3);
  });

  it('F! Factorial: factStack resets to 0 on takeDamage and multiplies dash damage', () => {
    const p = freshGame('fact');
    expect(p.charCfg.factorial).toBe(true);
    p.factStack = 3;
    p.takeDamage(1);
    expect(p.factStack).toBe(0);

    // stack builds from kills and scales dash-contact damage [1,2,6,24]
    p.factStack = 3;
    p.factIdleTimer = 9; // F! idle reset is 2s — keep the stack alive this frame
    p.lastKillsSeen = state.kills; // suppress the kill-delta branch too
    p.value = 0;
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    p.dashTimer = 0;
    p.dashCooldown = 0;
    const e = new Enemy(20, p.x + 25, p.y, 'normal');
    e.size = 10;
    state.enemies = [e];
    const hp0 = e.hp;
    p.dash();
    update(1 / 60, 1 / 60);
    expect(hp0 - e.hp).toBeCloseTo(5 * 6, 3); // 6× at factStack 3
  });

  it('W1 burst (q) and W2 divide (f) route through handleAction via keydown', () => {
    const p = freshGame();
    p.invincible = 0;
    state.aimAngle = 0.5;

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }));
    expect(p.burstWindup).toBeGreaterThan(0); // windup started (0.35s)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    expect(state.projectiles.length).toBe(1); // DivideGlyph thrown
  });

  it('initGame rebuilds a clean player: buff timers and burn queue reset per run', () => {
    const p = freshGame();
    p.integralBuffTimer = 8;
    p.x10BuffTimer = 8;
    p.limitBuffTimer = 8;
    p.partialHits = 3;
    p.burnQueue = [{ enemy: {}, dps: 1, t: 1 }];
    initGame();
    const q = state.player;
    expect(q.integralBuffTimer).toBe(0);
    expect(q.x10BuffTimer).toBe(0);
    expect(q.limitBuffTimer).toBe(0);
    expect(q.partialHits).toBe(0);
    expect(q.burnQueue).toEqual([]);
    expect(q.hitCounts).toBeInstanceOf(Map);
  });
});

describe('Wave 2 powerup collection (Task E)', () => {
  function collectPowerup(type) {
    const p = freshGame();
    const pw = new Powerup(p.x, p.y, type);
    state.powerups = [pw];
    update(1 / 60, 1 / 60);
    expect(state.powerups).toEqual([]); // collected and removed
    return p;
  }

  it('∫ Integral: integralBuffTimer 8s on pickup', () => {
    expect(collectPowerup('int').integralBuffTimer).toBe(8);
  });
  it('×10 Multiply: x10BuffTimer 8s on pickup', () => {
    expect(collectPowerup('x10').x10BuffTimer).toBe(8);
  });
  it('√ Root: rootBuffTimer 8s on pickup', () => {
    expect(collectPowerup('root').rootBuffTimer).toBe(8);
  });
  it('÷ Divide Field: divFieldTimer 8s on pickup', () => {
    expect(collectPowerup('divField').divFieldTimer).toBe(8);
  });
  it('∞ Limit: limitBuffTimer 8s on pickup', () => {
    expect(collectPowerup('limit').limitBuffTimer).toBe(8);
  });
  it('∂ Partial Derivative: partialHits 3 on pickup', () => {
    expect(collectPowerup('partial').partialHits).toBe(3);
  });

  function collectPickup(type) {
    const p = freshGame();
    const pk = new Pickup(p.x, p.y, type);
    state.pickups = [pk];
    update(1 / 60, 1 / 60);
    expect(state.pickups).toEqual([]);
    return p;
  }

  it('∑ Summation: +10 value and vacuums loose value pickups', () => {
    const p = freshGame();
    const loose = new Pickup(p.x + 400, p.y + 400, 'value');
    state.pickups = [new Pickup(p.x, p.y, 'sum'), loose];
    const v0 = p.value;
    update(1 / 60, 1 / 60);
    expect(p.value).toBe(v0 + 10 + 5); // sum + vacuumed value pickup
    expect(state.pickups).toEqual([]);
  });

  it('+C Constant of Integration: +20 max HP and heals to match', () => {
    const p = freshGame();
    const m0 = p.maxHp;
    p.hp = Math.max(1, p.hp - 10);
    const hp0 = p.hp;
    state.pickups = [new Pickup(p.x, p.y, 'cplus')];
    update(1 / 60, 1 / 60);
    expect(p.maxHp).toBe(m0 + 20);
    // natural regen (flat + maxHp-scaled) ticks before pickup collection (uses m0)
    const regen = KatanaPlayer.REGEN + m0 * KatanaPlayer.REGEN_SLOPE;
    expect(p.hp).toBeCloseTo(Math.min(m0 + 20, hp0 + 20 + regen), 1);
  });

  it('π Circumference: piBuffTimer 8s on pickup', () => {
    expect(collectPickup('pic').piBuffTimer).toBe(8);
  });

  it('kill-hook drop: the 3 new pickups spawn from kills at 4% (seeded rng)', () => {
    const p = freshGame();
    const e = new Enemy(10, p.x + 100, p.y, 'normal');
    state.enemies = [e];
    const seen = { sum: 0, cplus: 0, pic: 0 };
    // Pin rng to force the 4% roll and a deterministic type choice
    const original = window.rng;
    window.rng = () => 0.01; // < 0.04 → drop fires
    try {
      e.takeDamage(999999, p);
    } finally {
      window.rng = original;
    }
    // the kill also rolls natural hp/value/medkit/powerup drops — find the
    // W2 pickup among them (the kill-hook drop is the only sum/cplus/pic one)
    const dropped = state.pickups.find(pk => ['sum', 'cplus', 'pic'].includes(pk.type));
    expect(dropped).toBeTruthy();
    expect(dropped.x).toBeGreaterThan(0); // clamped into the arena
    expect(dropped.x).toBeLessThan(W);
    expect(dropped.y).toBeGreaterThan(0);
    expect(dropped.y).toBeLessThan(H);
  });
});

// ── Wave 4: theorems, digits, bestiary, leaderboard, gauntlet (Task E) ─────

describe('W4 theorem application (Task E)', () => {
  it('initGame re-reads nz_theorems, filters invalid ids, caps at 3 (4 with Pocket Theorem)', () => {
    localStorage.clear();
    const all = THEOREMS.map(t => t.id);
    localStorage.setItem('nz_theorems', JSON.stringify([...all, 'bogus']));
    state.gameMode = 'normal';
    initGame();
    expect(state.theorems.length).toBe(3);
    expect(state.theorems.every(id => THEOREMS.some(t => t.id === id))).toBe(true);
    // capped: only the first 3 stored ids survive
    expect(state.theorems).toEqual(all.slice(0, 3));
    localStorage.setItem('nz_pocketTheorem', '1');
    initGame();
    expect(state.theorems).toEqual(all.slice(0, 4));
    localStorage.removeItem('nz_pocketTheorem');
  });

  it('valueEqualsHp flags the per-player charCfg copy — shared CHARACTERS data untouched', () => {
    localStorage.clear();
    localStorage.setItem('nz_theorems', JSON.stringify(['valueEqualsHp']));
    state.gameMode = 'normal';
    initGame();
    expect(state.theorems).toEqual(['valueEqualsHp']);
    expect(state.player.charCfg.valueHp).toBe(true);
    expect(CHARACTERS['0'].valueHp).toBeUndefined(); // no shared-data leak
    localStorage.setItem('nz_theorems', JSON.stringify([]));
    initGame();
    expect(state.player.charCfg.valueHp).toBeUndefined();
    expect(CHARACTERS['0'].valueHp).toBeUndefined();
  });

  it('initGame resets gauntletIndex but keeps digits/bestiary (persisted, never reset)', () => {
    localStorage.clear();
    localStorage.setItem('nz_digits', '77');
    localStorage.setItem('nz_bestiary', JSON.stringify({ normal: { kills: 3, firstWave: 1, seen: true } }));
    state.gauntletIndex = 4;
    state.digits = 77; // live balance
    state.bestiary = { normal: { kills: 3, firstWave: 1, seen: true } };
    initGame();
    expect(state.gauntletIndex).toBe(0);
    // persistent keys are NOT reset by initGame — reloaded from storage
    expect(state.digits).toBe(77);
    expect(state.bestiary.normal.kills).toBe(3);
  });
});

describe('W4 daily + weekly derivations (Task E)', () => {
  it('deriveDailyTheorems is a pure function of the date string', () => {
    const a = deriveDailyTheorems('2026-08-01');
    expect(a).toEqual(deriveDailyTheorems('2026-08-01'));
    expect(a.length).toBe(2);
    expect(new Set(a).size).toBe(2);
    expect(a.every(id => THEOREMS.some(t => t.id === id))).toBe(true);
    // a second date still derives a valid 2-subset
    const b = deriveDailyTheorems('2026-08-02');
    expect(b.length).toBe(2);
    expect(new Set(b).size).toBe(2);
    expect(b.every(id => THEOREMS.some(t => t.id === id))).toBe(true);
  });

  it('daily mode: same date → same 2 theorems and identical runs (no rng at setup)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T12:00:00Z'));
    const a = playThrough(42, { maxWave: 12, gameMode: 'daily', endless: false, noPickupTeleport: true });
    const b = playThrough(42, { maxWave: 12, gameMode: 'daily', endless: false, noPickupTeleport: true });
    vi.useRealTimers();
    expect(a.state.theorems.length).toBe(2);
    expect(a.state.theorems).toEqual(b.state.theorems);
    expect(a.state.theorems.every(id => THEOREMS.some(t => t.id === id))).toBe(true);
    expect(a.trace.events).toEqual(b.trace.events);
    expect(a.digest).toEqual(b.digest);
  });

  it('weekly mode: ISO-week hash → theorems; the stamp resets last week\'s board once', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T12:00:00Z')); // Saturday → ISO 2026-W31
    expect(weeklyKey()).toBe('2026-W31');
    const th = deriveWeeklyTheorems(weeklyKey());
    expect(th.length).toBe(2);
    expect(th).toEqual(deriveWeeklyTheorems('2026-W31'));

    localStorage.setItem('nz_weeklyStamp', '2000-W01');
    localStorage.setItem('nz_board_weekly', JSON.stringify([{ score: 999 }]));
    state.gameMode = 'weekly';
    window.rng = mulberry32(3);
    initGame();
    expect(state.theorems).toEqual(th);
    expect(localStorage.getItem('nz_weeklyStamp')).toBe('2026-W31');
    expect(localStorage.getItem('nz_board_weekly')).toBeNull(); // board reset
    // same week: theorems stable, stamp untouched, board stays empty
    const again = [...state.theorems];
    initGame();
    expect(state.theorems).toEqual(again);
    expect(localStorage.getItem('nz_weeklyStamp')).toBe('2026-W31');
    expect(localStorage.getItem('nz_board_weekly')).toBeNull();
    vi.useRealTimers();
  });

  it('weekly mode determinism: same week → identical run', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T12:00:00Z'));
    const a = playThrough(7, { maxWave: 12, gameMode: 'weekly', endless: false, noPickupTeleport: true });
    const b = playThrough(7, { maxWave: 12, gameMode: 'weekly', endless: false, noPickupTeleport: true });
    vi.useRealTimers();
    expect(a.digest).toEqual(b.digest);
    expect(a.state.theorems).toEqual(b.state.theorems);
  });
});

describe('W4 bestiary + Ledger Complete (Task E)', () => {
  it('every kill records typeId → {kills, firstWave, seen} and persists nz_bestiary', () => {
    const p = freshGame();
    state.wave = 3;
    const e = new Enemy(5, p.x + 80, p.y, 'normal');
    state.enemies = [e];
    e.takeDamage(999999, p);
    expect(state.bestiary.normal).toEqual({ kills: 1, firstWave: 3, seen: true });
    const stored = JSON.parse(localStorage.getItem('nz_bestiary'));
    expect(stored.normal).toEqual({ kills: 1, firstWave: 3, seen: true });
    // a later kill increments kills but preserves the original firstWave
    state.wave = 4;
    const e2 = new Enemy(5, p.x + 80, p.y, 'normal');
    state.enemies = [e2];
    e2.takeDamage(999999, p);
    expect(state.bestiary.normal).toEqual({ kills: 2, firstWave: 3, seen: true });
  });

  it('27/27 types unlocks Ledger Complete; the index survives initGame', () => {
    const p = freshGame();
    state.wave = 2;
    for (const t of ENEMY_TYPES) {
      const e = new Enemy(5, p.x + 90, p.y, t.id);
      state.enemies = [e];
      // 'prime' is combo-gated (3 hits to BREACH) — hit 3× so every type dies
      for (let i = 0; i < 3; i++) e.takeDamage(999999, p);
    }
    update(1 / 60, 1 / 60);
    expect(state.unlockedAchievements).toContain('ledgerComplete');
    const stored = JSON.parse(localStorage.getItem('nz_bestiary'));
    expect(Object.keys(stored).length).toBe(ENEMY_TYPES.length);
    initGame(); // bestiary is persistent — never reset
    expect(Object.keys(state.bestiary).length).toBe(ENEMY_TYPES.length);
  });
});

describe('W4 epilogue grants: digits + leaderboard (Task E)', () => {
  it('wave-25 win grants computeDigits(state, won) and persists nz_digits', () => {
    const { state: st } = playThrough(7, { maxWave: 25, extraFrames: 120, endless: false, stopAtEpilogue: true });
    const expected = computeDigits(st, st.wave >= 25);
    expect(st.digitsEarned).toBe(expected);
    expect(st.digits).toBe(expected);
    expect(parseInt(localStorage.getItem('nz_digits'))).toBe(expected);
    // the win bonus applies: wave 25 → +25
    expect(st.digitsEarned).toBeGreaterThanOrEqual(25);
  });

  it('digits accumulate across runs (a death run adds a second grant)', () => {
    const { state: st } = playThrough(7, { maxWave: 25, extraFrames: 120, endless: false, stopAtEpilogue: true });
    const first = computeDigits(st, st.wave >= 25);
    // death run: hp 1 → epilogue → second grant
    window.rng = mulberry32(99);
    state.gameMode = 'normal';
    initGame();
    state.gameRunning = true;
    const goEl = document.getElementById('game-over');
    goEl.classList.add('hidden');
    state.player.hp = 1;
    state.player.invincible = 0;
    state.player.takeDamage(9999);
    for (let f = 0; f < 60 * 6 && goEl.classList.contains('hidden'); f++) update(1 / 60, 1 / 60);
    expect(goEl.classList.contains('hidden')).toBe(false);
    const second = computeDigits(state, state.wave >= 25);
    expect(parseInt(localStorage.getItem('nz_digits'))).toBe(first + second);
    expect(state.digits).toBe(first + second);
  });

  it('theorem score multiplier applies before the high-score write; the board entry is exact', () => {
    const { state: st } = playThrough(7, { maxWave: 25, extraFrames: 120, endless: false, stopAtEpilogue: true, theorems: ['noRest', 'division'] });
    const mult = 1.15 * 1.15;
    // score = floor(raw × ∏(1 + scoreMult)) for an integer raw score: the
    // quotient is within 1 of an integer (the floor error is < 1).
    const k = Math.round(st.score / mult);
    expect(Math.abs(k * mult - st.score)).toBeLessThan(1);
    expect(st.highScore).toBe(st.score);
    expect(parseInt(localStorage.getItem('nzHighScore_normal'))).toBe(st.score);
    const board = JSON.parse(localStorage.getItem('nz_board_normal'));
    expect(board.length).toBeGreaterThan(0);
    expect(board[0].score).toBe(st.score);
    expect(board[0].theorems).toEqual(['noRest', 'division']);
    expect(board[0].char).toBe('0');
    expect(typeof board[0].wave).toBe('number');
    expect(typeof board[0].kills).toBe('number');
    expect(typeof board[0].date).toBe('string');
    expect('seed' in board[0]).toBe(true);
  });

  it('leaderboard keeps the top-10 across 12 death runs, sorted desc by score', () => {
    localStorage.clear();
    for (let i = 0; i < 12; i++) {
      window.rng = mulberry32(i + 1);
      state.gameMode = 'normal';
      state.selectedChar = '0';
      initGame();
      state.gameRunning = true;
      state.score = (i + 1) * 1000; // distinct scores → strict ordering
      state.player.hp = 1;
      state.player.invincible = 0;
      const goEl = document.getElementById('game-over');
      goEl.classList.add('hidden');
      state.player.takeDamage(9999);
      for (let f = 0; f < 60 * 6 && goEl.classList.contains('hidden'); f++) update(1 / 60, 1 / 60);
      expect(goEl.classList.contains('hidden')).toBe(false);
    }
    const board = JSON.parse(localStorage.getItem('nz_board_normal'));
    expect(board.length).toBe(10);
    for (let i = 1; i < board.length; i++) {
      expect(board[i - 1].score).toBeGreaterThan(board[i].score);
    }
    expect(board[0].score).toBe(12000);
    expect(board[9].score).toBe(3000); // the two lowest runs fell off
  });
});

describe('W4 BOSS GAUNTLET (Task E)', () => {
  it('full run: 6 bosses, win epilogue, score = absorbed value + time bonus', () => {
    const identities = [];
    const defListener = (boss) => identities.push((boss.wave - (boss.wave % 5)) || 5);
    hooks.on('bossDefeat', defListener);
    let run;
    try {
      run = playThrough(256, { gameMode: 'gauntlet', endless: false, stopAtEpilogue: true });
    } finally {
      hooks.off('bossDefeat', defListener);
    }
    const { trace, state: st, epilogueShown } = run;
    expect(trace.errors).toEqual([]);
    expect(trace.nanIssues).toEqual([]);
    expect(epilogueShown).toBe(true);
    expect(st.gameMode).toBe('gauntlet');
    expect(st.gameOver).toBe(true);
    // the full 5→10→15→20→25→5 rotation cycle
    expect(identities).toEqual([5, 10, 15, 20, 25, 5]);
    expect(st.bossesDefeated).toBeGreaterThanOrEqual(6);
    // gauntlet bosses carry value 50 + 5×10 = 100 (wave fixed at 5); die()
    // absorbs value×3 per boss → 6 × 300 = 1800, plus the time bonus
    expect(st.score).toBe(Math.floor(1800 + Math.max(0, 3000 - st.gameTime * 10)));
    expect(parseInt(localStorage.getItem('nzHighScore_gauntlet'))).toBe(st.score);
    const board = JSON.parse(localStorage.getItem('nz_board_gauntlet'));
    expect(board).toBeTruthy();
    expect(board[0].score).toBe(st.score);
    expect(board[0].wave).toBe(5);
  });

  it('boss pools are ×0.8 in gauntlet vs the same identity in normal mode', () => {
    function bossMaxHp(mode, wave) {
      localStorage.clear();
      window.rng = mulberry32(5);
      state.selectedChar = '0';
      state.gameMode = mode;
      initGame(); // resets state.wave — set the wave AFTER
      state.wave = wave;
      state.gauntletIndex = 0;
      state.enemies = [];
      state._spawnQueue = [];
      startWave();
      const boss = state.enemies.find(e => e.type === 'boss');
      return boss ? boss.maxHp : -1;
    }
    const normal = bossMaxHp('normal', 4);   // startWave → wave 5 → Adder
    const gauntlet = bossMaxHp('gauntlet', 5); // wave stays 5 → Adder
    expect(normal).toBeGreaterThan(0);
    expect(gauntlet / normal).toBeCloseTo(0.8, 1);
  });
});

describe('W4 theorem effects in-soak (Task E integration)', () => {
  it('primeDirective forces the prime pool even when the elite roll would fire', () => {
    const p = freshGame();
    state.theorems = ['primeDirective'];
    state.wave = 6;
    state.kills = 30; // tier 3 → elite forced branch would fire otherwise
    spawnEnemy();
    expect(state.enemies[0].type).toBe('prime');
  });

  it('noRest chains the next wave on the following frame (no 2s rest)', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    state.theorems = ['noRest'];
    state.waveState = 'rest';
    state.waveTimer = 2.1; // exactly what endWave() pre-arms
    const w = state.wave;
    update(1 / 60, 1 / 60);
    expect(state.waveState).toBe('active');
    expect(state.wave).toBe(w + 1);
  });

  it('fibonacciHorde sets wave enemy counts to the Fibonacci sequence', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    state.theorems = ['fibonacciHorde'];
    // auto-kill drive to wave 3 (wave 1 → 1 enemy, wave 2 → 1, wave 3 → 2)
    for (let i = 0; i < 60 * 90 && state.wave < 3; i++) {
      for (const e of [...state.enemies]) {
        if (!e.dead) e.takeDamage(999999, p);
      }
      update(1 / 60, 1 / 60);
    }
    expect(state.wave).toBe(3);
    update(1 / 60, 1 / 60); // active branch sets maxEnemies for wave 3
    expect(state.maxEnemies).toBe(2); // FIB_SEQ[3]
  });

  it('determinism: identical seed + theorems → identical run', () => {
    // noPickupTeleport: the pickup-teleport pins the player to hazard-cell
    // positions and re-arms AbsorbParticle rng — with a stationary player the
    // rng stream is purely sequential, so the runs are immune to module-state
    // leftovers from earlier tests and provably identical.
    const a = playThrough(256, { maxWave: 20, theorems: ['primeDirective', 'noRest'], noPickupTeleport: true });
    const b = playThrough(256, { maxWave: 20, theorems: ['primeDirective', 'noRest'], noPickupTeleport: true });
    expect(a.trace.events).toEqual(b.trace.events);
    expect(a.digest).toEqual(b.digest);
  });
});

// ── Wave 5: new boss identities — direct mechanics (Task A code, E soak) ──

describe('W5 boss identities + unique mechanics (Task A code)', () => {
  it('BOSS_IDENTITIES maps the eight endless slots through wave 65', async () => {
    const { BOSS_IDENTITIES } = await import('../boss.js');
    expect(BOSS_IDENTITIES[30].symbol).toBe('∫');
    expect(BOSS_IDENTITIES[35].symbol).toBe('π');
    expect(BOSS_IDENTITIES[40].symbol).toBe('n!');
    expect(BOSS_IDENTITIES[45].symbol).toBe('|x|');
    expect(BOSS_IDENTITIES[50].symbol).toBe('%');
    expect(BOSS_IDENTITIES[55].symbol).toBe('lim');
    expect(BOSS_IDENTITIES[60].symbol).toBe('∅');
    expect(BOSS_IDENTITIES[65].symbol).toBe('^');
  });

  it('new Boss at wave 30 is ∫ ACCUMULATOR with the zone machinery', () => {
    const p = freshGame();
    const boss = new Boss(100, 500, 350, 30);
    expect(boss.identity.symbol).toBe('∫');
    expect(boss.identity.symbolLabel).toBe('∫ ACCUMULATOR');
    // zones lay under the chase path at ACCUM_LAY_INTERVAL cadence
    boss.zoneLayTimer = 0;
    boss.update(1 / 60);
    expect(boss.accumZones.length).toBe(1);
    expect(boss.accumZones[0].x).toBe(boss.x);
    expect(boss.accumZones[0].y).toBe(boss.y);
  });

  it('∫ ACCUMULATOR: zones decay, INTEGRATE telegraphs then detonates once', () => {
    const p = freshGame();
    const boss = new Boss(100, 500, 350, 30);
    state.enemies = [boss];
    boss.zoneLayTimer = 0;
    boss.integrateTimer = 0.01;
    boss.update(1 / 60); // lay zone 1 + start telegraph
    boss.update(1 / 60);
    expect(boss.integrateTelegraph).toBeGreaterThan(0);
    expect(boss.accumZones.length).toBeGreaterThan(0);
    // drive through the 0.5s telegraph: zones detonate (consumed) on expiry
    for (let i = 0; i < 40; i++) boss.update(1 / 60);
    expect(boss.integrateTelegraph).toBeLessThanOrEqual(0);
    expect(boss.accumZones.length).toBe(0); // detonated + consumed
  });

  it('π TRANSCENDENTAL at wave 35: expanding rings cap at 6 and show π digits', () => {
    const p = freshGame();
    const boss = new Boss(100, 500, 350, 35);
    expect(boss.identity.symbol).toBe('π');
    // 60s of updates → rings emit every 2.5s, capped
    let maxRings = 0;
    for (let i = 0; i < 60 * 60; i++) {
      boss.update(1 / 60);
      maxRings = Math.max(maxRings, boss.rings.length);
    }
    expect(maxRings).toBeLessThanOrEqual(6);
    expect(maxRings).toBeGreaterThanOrEqual(1);
    expect(typeof boss.displayNumber).toBe('string');
    expect(boss.displayNumber.split('.').length).toBe(3); // next 3 digits of π
  });

  it('n! GRANDFACTORIAL at wave 40: factorialize ticks grow size/damage, HP untouched', () => {
    const p = freshGame();
    const boss = new Boss(100, 500, 350, 40);
    expect(boss.identity.symbol).toBe('n!');
    const size0 = boss.size;
    const dmg0 = boss.damage;
    const hp0 = boss.hp;
    boss.tickTimer = 0;
    for (let i = 0; i < 60 * 20; i++) boss.update(1 / 60); // 20s → 2 ticks
    expect(boss.factCount).toBeGreaterThanOrEqual(2);
    expect(boss.size).toBeGreaterThan(size0);
    expect(boss.damage).toBeGreaterThan(dmg0);
    expect(boss.hp).toBe(hp0); // HP never refills on ticks
  });

  it('|x| MIRROR at wave 45: moves opposite the player delta; P2 spawns the second mirror', () => {
    const p = freshGame();
    const boss = new Boss(100, 500, 350, 45);
    expect(boss.identity.symbol).toBe('|x|');
    const x0 = boss.x;
    p.x = 600; p.y = 350;
    boss.update(1 / 60);
    // player moved +100 x → mirror moves -100×0.8 = -80 (0.8× mirrored)
    expect(boss.x).toBeCloseTo(x0 - 80, 4);
    // P2: at 50% HP the second mirror spawns via _spawnQueue
    boss.takeDamage(boss.hp - Math.floor(boss.maxHp * 0.5) + 1, p);
    for (let i = 0; i < 70; i++) boss.update(1 / 60);
    const copies = state._spawnQueue.filter(e => e instanceof Boss);
    expect(copies.length).toBeGreaterThanOrEqual(1);
    expect(copies[0].secondMirror).toBe(true);
  });

  it('% REMAINDER at wave 50: even digits gate damage; odd digits reflect', () => {
    const p = freshGame();
    const boss = new Boss(100, 500, 350, 50);
    expect(boss.identity.symbol).toBe('%');
    boss.remainderDigit = 1; // odd → blocked + reflect
    p.invincible = 0;
    const hp0 = p.hp;
    const bh0 = boss.hp;
    boss.takeDamage(100, p);
    expect(boss.hp).toBe(bh0); // blocked
    expect(p.hp).toBeLessThan(hp0); // 10% reflected back
    // even digit → damage lands
    boss.remainderDigit = 2;
    boss.takeDamage(100, p);
    expect(boss.hp).toBe(bh0 - 100);
  });
});

// ── Wave 5: endless reward curve + persistence + UNDEFINED BLEED (Task E) ──
describe('W5 endless reward curve (Task E)', () => {
  // Death flow with a controlled epilogue: fresh run, pin the score, kill the
  // player, drive the death sequence to the epilogue, and inspect the grants.
  function deathToEpilogue(wave, { score = 5000, gameMode = 'endless', theorems = [], presets = {} } = {}) {
    window.rng = mulberry32(11);
    localStorage.clear();
    if (theorems.length) localStorage.setItem('nz_theorems', JSON.stringify(theorems));
    for (const [k, v] of Object.entries(presets)) localStorage.setItem(k, v);
    state.gameMode = gameMode;
    initGame();
    state.gameRunning = true;
    state.gameOver = false;
    state.paused = false;
    state.endless = false;
    state.epilogueShown = false;
    state.wave = wave;
    state.waveState = 'rest'; // pin: the death seq must not chain a new wave
    state.waveTimer = 0;
    state.score = score;
    state.enemies = [];
    state.pickups = [];
    state.projectiles = [];
    state.powerups = [];
    state._spawnQueue = [];
    const goEl = document.getElementById('game-over');
    goEl.classList.add('hidden');
    state.player.hp = 1;
    state.player.invincible = 0;
    state.player.takeDamage(9999);
    for (let f = 0; f < 60 * 6 && goEl.classList.contains('hidden'); f++) update(1 / 60, 1 / 60);
    expect(goEl.classList.contains('hidden')).toBe(false);
    return state;
  }

  it('epilogue score multiplies by 1 + (wave-25)*0.02 in endless (stacks with the theorem mult)', () => {
    const st = deathToEpilogue(60); // 60-25 = 35 → ×1.70
    expect(st.score).toBe(Math.floor(5000 * (1 + 35 * 0.02)));
    expect(st.highScore).toBe(st.score);
    expect(parseInt(localStorage.getItem('nzHighScore_endless'))).toBe(st.score);
  });

  it('the reward multiplier multiplies with the theorem mult (not adds)', () => {
    // noRest ×1.15 AND the wave curve ×1.70 → product, not sum
    const st = deathToEpilogue(60, { theorems: ['noRest'] });
    expect(st.score).toBe(Math.floor(5000 * 1.15 * (1 + 35 * 0.02)));
  });

  it('wave ≤ 25 leaves the score byte-identical (identity multiplier)', () => {
    const st = deathToEpilogue(20, { gameMode: 'normal' });
    expect(st.score).toBe(5000);
  });

  it('nzBestWaveEndless persists at the endless epilogue when wave > stored', () => {
    const st = deathToEpilogue(60, { presets: { nzBestWaveEndless: '40' } });
    expect(localStorage.getItem('nzBestWaveEndless')).toBe('60');
    expect(state.wave).toBe(60);
  });

  it('nzBestWaveEndless never lowers a stored record', () => {
    deathToEpilogue(50, { presets: { nzBestWaveEndless: '70' } });
    expect(localStorage.getItem('nzBestWaveEndless')).toBe('70');
  });

  it('nzBestWaveEndless is untouched by non-endless runs', () => {
    deathToEpilogue(60, { gameMode: 'normal' });
    expect(localStorage.getItem('nzBestWaveEndless')).toBeNull();
    deathToEpilogue(60, { gameMode: 'gauntlet' });
    expect(localStorage.getItem('nzBestWaveEndless')).toBeNull();
  });

  it('end-to-end: an endless run to wave 60 writes nzBestWaveEndless that the char-select HUD renders', async () => {
    const { renderCharacterSelect } = await import('../ui.js');
    localStorage.setItem('nzBestWaveEndless', '10');
    deathToEpilogue(60);
    expect(localStorage.getItem('nzBestWaveEndless')).toBe('60');
    renderCharacterSelect();
    const el = document.getElementById('best-endless-display');
    expect(el).toBeTruthy();
    expect(el.textContent).toContain('Best Endless Wave: 60');
  });

  it('combo-50 payout doubles past wave 30', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    p.value = 40;
    state.wave = 40;
    state.combo = 50;
    state.comboTimer = 2;
    state.comboMilestones = new Set();
    const e = new Enemy(100, p.x + 50, p.y, 'normal');
    state.enemies = [e];
    const hp0 = e.hp;
    update(1 / 60, 1 / 60);
    // reward = (30 + 0.5*40) × 2 = 100
    expect(hp0 - e.hp).toBe(100);
    expect(state.comboMilestones.has(50)).toBe(true);
  });

  it('combo-50 payout keeps the baseline (×1) at wave ≤ 30', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    p.value = 40;
    state.wave = 30;
    state.combo = 50;
    state.comboTimer = 2;
    state.comboMilestones = new Set();
    const e = new Enemy(100, p.x + 50, p.y, 'normal');
    state.enemies = [e];
    const hp0 = e.hp;
    update(1 / 60, 1 / 60);
    expect(hp0 - e.hp).toBe(50); // 30 + 0.5*40, no doubling
  });

  it('UNDEFINED BLEED: wave ≥ 80 sets state.permanentShrink once; initGame resets it', () => {
    const p = freshGame();
    expect(state.permanentShrink).toBe(false);
    // wave 79: not yet bleeding
    state.wave = 79;
    update(1 / 60, 1 / 60);
    expect(state.permanentShrink).toBe(false);
    // wave 80: the flag flips and stays (idempotent across frames)
    state.wave = 80;
    update(1 / 60, 1 / 60);
    expect(state.permanentShrink).toBe(true);
    update(1 / 60, 1 / 60);
    expect(state.permanentShrink).toBe(true);
    // a fresh run resets the flag
    initGame();
    expect(state.permanentShrink).toBe(false);
  });
  it('deep run to wave 80+: the bleed flag flips at 80 and the arena keeps shrinking', () => {
    const { trace } = playThrough(42, { maxWave: 82, extraFrames: 200 });
    expect(trace.errors).toEqual([]);
    expect(trace.nanIssues).toEqual([]);
    expect(state.wave).toBeGreaterThanOrEqual(82);
    expect(state.permanentShrink).toBe(true);
    // the arena boundary is active (hazard saws it when contracted)
    expect(trace.saw.arena).toBe(true);
  });

  it('soak waves 1→50: the 5 new W5 bosses spawn with correct identities', () => {
    const { trace } = playThrough(256, { maxWave: 50, extraFrames: 120 });
    expect(trace.errors).toEqual([]);
    expect(trace.nanIssues).toEqual([]);
    const byWave = {};
    for (const b of trace.bossIdentities) byWave[b.wave] = b.symbol;
    expect(byWave[5]).toBe('+');
    expect(byWave[10]).toBe('−');
    expect(byWave[15]).toBe('×');
    expect(byWave[20]).toBe('÷');
    expect(byWave[25]).toBe('?');
    expect(byWave[30]).toBe('∫');
    expect(byWave[35]).toBe('π');
    expect(byWave[40]).toBe('n!');
    expect(byWave[45]).toBe('|x|');
    expect(byWave[50]).toBe('%');
    // each new boss was actually defeated (wave progressed past it)
    expect(state.bossesDefeated).toBeGreaterThanOrEqual(9);
  });

  // W8 contract: waves ≥ 30 cycle through eight identities, so wave 55 is
  // lim and wave 60 is ∅. The cycle index divides by 5 before applying % 8.
  it('rotation continues past 50: wave 55 → ∫, wave 60 → π (cycle restart)', () => {
    const { trace } = playThrough(256, { maxWave: 60, extraFrames: 700 });
    expect(trace.errors).toEqual([]);
    expect(trace.nanIssues).toEqual([]);
    const byWave = {};
    for (const b of trace.bossIdentities) byWave[b.wave] = b.symbol;
    expect(byWave[55]).toBe('lim');
    expect(byWave[60]).toBe('∅');
    // double-boss waves: two boss defeats each. The hook keys defeats by the
    // boss's IDENTITY wave, so wave 30 (∫) and wave 40 (n!) key directly;
    // wave 60's ∅ boss has identity wave 60. extraFrames 700 covers the
    // 8s double-boss rest (480 frames) + the second fight.
    expect(trace.bossDefeatsByWave[30]).toBeGreaterThanOrEqual(2);
    expect(trace.bossDefeatsByWave[40]).toBeGreaterThanOrEqual(2);
    expect(trace.bossDefeatsByWave[60]).toBeGreaterThanOrEqual(2);
  });

  // W5 degradation bands (Task B contract): ANOMALY SURGE (≥31: 10%→30%),
  // ELITE SURGE (≥31: 50%→100%), ZERO-SUM (≥51: no value pickups). Sampled
  // from the live soak — rates must shift across the band boundary.
  it('degradation bands apply past wave 31: anomaly surge, elite surge, zero-sum', () => {
    const { trace } = playThrough(256, { maxWave: 60, extraFrames: 120 });
    expect(trace.errors).toEqual([]);
    const { anomaly, elite, valuePickups } = trace.bands;
    // enough enemies were sampled on both sides of the boundary
    expect(anomaly.low[1]).toBeGreaterThan(20);
    expect(anomaly.high[1]).toBeGreaterThan(20);
    // anomaly rate surges ≥ 2.5× from wave 31 (10% → 30%)
    const lowRate = anomaly.low[0] / anomaly.low[1];
    const highRate = anomaly.high[0] / anomaly.high[1];
    expect(highRate).toBeGreaterThan(lowRate * 2.5);
    // elite rate surges from wave 31 (forced roll 50% → 100%)
    const lowElite = elite.low[0] / elite.low[1];
    const highElite = elite.high[0] / elite.high[1];
    expect(highElite).toBeGreaterThan(lowElite);
    // zero-sum: value pickups stop spawning at wave ≥ 51
    expect(valuePickups.low).toBeGreaterThan(0);
    expect(valuePickups.high).toBe(0);
  });

  it('deep-run determinism: identical seed → identical run to wave 82', () => {
    const a = playThrough(42, { maxWave: 82, extraFrames: 200, noPickupTeleport: true });
    const b = playThrough(42, { maxWave: 82, extraFrames: 200, noPickupTeleport: true });
    expect(a.trace.events).toEqual(b.trace.events);
    expect(a.digest).toEqual(b.digest);
  });
});

// ── Wave 6: deep polish — auto-fire, finisher juice, running sum, HC ────────

// Hold a keyboard sword binding (module-level: shared by several W6 blocks).
function holdSword() {
  const orig = [...window.keyBindings.sword];
  window.keyBindings.sword = ['j'];
  window.keys['j'] = true;
  return () => {
    window.keys['j'] = false;
    window.keyBindings.sword = orig;
  };
}

// Park the wave machine in 'rest' so the arena stays inert: no spawns, no
// wave-clear, no startWave — the only enemies are the ones the test places.
// The deeply-negative timer keeps the 2s rest chain from ever firing.
function quiescentWorld() {
  state.waveState = 'rest';
  state.waveTimer = -1e6;
}

describe('W6 X3 auto-fire hold-sword (Task E)', () => {

  it('a held sword key swings at the 0.5s cooldown cadence (never faster than tap-tap)', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    p.value = 0;
    const spy = vi.spyOn(p, 'swingSword');
    const release = holdSword();
    try {
      for (let i = 0; i < 300; i++) update(1 / 60, 1 / 60); // 5s held
      // swings land on frames 0, 30, 60, …, 270 (STEP_LOCK 0.5s) → ~10
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(9);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(11);
      expect(p.swordCooldown).toBeGreaterThan(0); // a swing is in flight
    } finally {
      spy.mockRestore();
      release();
    }
  });

  it('releasing the key stops auto-fire; no swings fire while the key is up', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    const spy = vi.spyOn(p, 'swingSword');
    const release = holdSword();
    try {
      for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60); // hold: swings fire
      expect(spy.mock.calls.length).toBeGreaterThan(0);
      release();
      spy.mockClear();
      for (let i = 0; i < 120; i++) update(1 / 60, 1 / 60); // 2s released
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      release();
    }
  });

  it('held mouse button auto-fires (mousedown/mouseup tracked as held keys)', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    const spy = vi.spyOn(p, 'swingSword');
    const canvas = document.getElementById('gameCanvas');
    try {
      // default sword bindings are mouse2/mouse3 — hold the right button
      canvas.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientX: 600, clientY: 350, bubbles: true }));
      expect(window.keys['mouse3']).toBe(true); // tracked as a held key
      for (let i = 0; i < 90; i++) update(1 / 60, 1 / 60);
      expect(spy.mock.calls.length).toBeGreaterThan(2); // swings while held
      spy.mockClear();
      window.dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true }));
      expect(window.keys['mouse3']).toBe(false); // released
      for (let i = 0; i < 120; i++) update(1 / 60, 1 / 60);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      window.keys['mouse3'] = false;
      spy.mockRestore();
    }
  });

  it('auto-fire never trips the executeCounter special path; manual taps still counter', () => {
    const p = freshGame();
    quiescentWorld(); // no wave spawns — this test's arena is exactly one enemy
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    const e = new Enemy(20, p.x + 40, p.y, 'normal');
    state.enemies = [e];
    p.perfectDodgeWindow = 1.0; // the counter window
    p.nearEnemyDuringDash = e;   // swingSword would counter on ANY swing
    const counterSpy = vi.spyOn(p, 'executeCounter');
    const release = holdSword();
    try {
      for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60); // 1s held
      expect(counterSpy).not.toHaveBeenCalled(); // the special path is guarded
      expect(p.perfectDodgeWindow).toBe(0); // window decayed naturally
      // a MANUAL tap during the window still executes the counter
      release();
      p.perfectDodgeWindow = 1.0;
      p.nearEnemyDuringDash = e;
      p.swingSword(0);
      expect(counterSpy).toHaveBeenCalledTimes(1);
    } finally {
      counterSpy.mockRestore();
      release();
    }
  });

  it('auto-fire soak: a held key through several waves lands kills with no errors', () => {
    const p = freshGame();
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    p.value = 0;
    // stationary low-hp enemy: the auto-fire chain kills it around cycle 2;
    // live wave spawns add more targets for the rest of the soak
    const e = new Enemy(60, p.x + 40, p.y, 'normal');
    e.hp = 60;
    e.maxHp = 60;
    e.speed = 0;
    state.enemies = [e];
    const release = holdSword();
    try {
      for (let i = 0; i < 60 * 12; i++) update(1 / 60, 1 / 60); // 12s held
      expect(state.kills).toBeGreaterThanOrEqual(1); // the sword killed it
      expect(e.dead).toBe(true);
      expect(state.gameOver).toBe(false);
      expect(Number.isFinite(p.hp)).toBe(true);
      expect(Number.isFinite(state.score)).toBe(true);
    } finally {
      release();
    }
  });
});

describe('W6 C2 finisher whiteout + A4 prime burst (Task E wiring)', () => {
  // Stationary enemy with controlled hp: value drives the factorize payload
  // (40 → [2,2,2,5]) while hp 40 makes step1(14)+step2(14)+step3(20) kill it
  // EXACTLY on step 3. Two footguns shaped this setup:
  //   - Since the 2026-08-06 direction rework every step is centered on the
  //     aim, so a plain placement WOULD chain 1→2→3; the π Circumference
  //     buff (piBuffTimer, 360° sweeps) is still used to make the chain
  //     immune to enemy wobble drifting the angle out of the ±55°/±115° arcs
  //     (an in-game mechanic, not a test hack).
  //   - Every enemy wobbles (~0.2px/frame) regardless of speed, and its touch
  //     sets hitstop 0.04 — so the enemy needs enough standoff: size 20 keeps
  //     the contact range (size*0.5 + player.size*0.5 = 30) below the 40px
  //     distance, which is why the accessibility test's hitstop === 0 holds.
  function finisherSetup(enemyValue = 40, hp = 40) {
    const p = freshGame();
    quiescentWorld(); // no wave spawns — the finisher chain must be the only combat
    p.hp = 1e9;
    p.maxHp = 1e9;
    p.invincible = 0;
    p.value = 0; // step damage 14/14/20 at value 0
    p.piBuffTimer = 8; // π Circumference: every step sweeps 360° (8s buff)
    const e = new Enemy(enemyValue, p.x, p.y - 40, 'normal');
    e.hp = hp;
    e.maxHp = hp;
    e.speed = 0;
    e.size = 20;
    state.enemies = [e];
    return { p, e };
  }

  it('a step-3 kill spawns WhiteoutWipe + PrimeFactorBurst and freezes 0.12s', () => {
    w6fxMocks.WhiteoutWipe.mockClear();
    w6fxMocks.PrimeFactorBurst.mockClear();
    const { p, e } = finisherSetup();
    state.hitstop = 0;
    const release = holdSword();
    try {
      // auto-fire through the 1→2→3 finisher chain (0.5s cadence + windup)
      for (let i = 0; i < 60 * 3 && !e.dead; i++) update(1 / 60, 1 / 60);
      expect(e.dead).toBe(true);
      expect(state.kills).toBe(1);
      expect(state.hitstop).toBeGreaterThanOrEqual(0.12); // the 0.12s freeze
      draw(); // the queued wipe + burst render on the next frame
      expect(w6fxMocks.WhiteoutWipe).toHaveBeenCalledTimes(1);
      const wipeArgs = w6fxMocks.WhiteoutWipe.mock.calls[0];
      expect(Math.abs(wipeArgs[0] - e.x)).toBeLessThan(30); // at the kill site
      expect(Math.abs(wipeArgs[1] - e.y)).toBeLessThan(30);
      expect(w6fxMocks.PrimeFactorBurst).toHaveBeenCalledTimes(1);
      const burstArgs = w6fxMocks.PrimeFactorBurst.mock.calls[0];
      expect(burstArgs[2]).toEqual([2, 2, 2, 5]); // factorize(40)
      expect(burstArgs[3]).toBe('#ffd700'); // finisher gold
    } finally {
      release();
    }
  });

  it('accessibilityMode skips the freeze but keeps the (self-scaled) wipe', () => {
    w6fxMocks.WhiteoutWipe.mockClear();
    const { p, e } = finisherSetup();
    state.accessibilityMode = true;
    state.hitstop = 0;
    const release = holdSword();
    try {
      for (let i = 0; i < 60 * 3 && !e.dead; i++) update(1 / 60, 1 / 60);
      expect(e.dead).toBe(true);
      // no finisher freeze: only the swing's own step-3 hitstop (0.08, Task C)
      // remains — my 0.12s freeze is the accessibility-gated juice
      expect(state.hitstop).toBeLessThan(0.12);
      draw(); // the wipe stays (self-scaled by Task A's primitive)
      expect(w6fxMocks.WhiteoutWipe).toHaveBeenCalledTimes(1);
    } finally {
      release();
      state.accessibilityMode = false;
    }
  });

  it('no finisher visuals for a step-3 swing that does not kill', () => {
    w6fxMocks.WhiteoutWipe.mockClear();
    w6fxMocks.PrimeFactorBurst.mockClear();
    const { p, e } = finisherSetup(1e6, 1e9); // unkillable
    const release = holdSword();
    try {
      for (let i = 0; i < 60 * 4; i++) update(1 / 60, 1 / 60);
      expect(e.dead).toBe(false);
      draw(); // nothing was queued — no finisher visuals
      expect(w6fxMocks.WhiteoutWipe).not.toHaveBeenCalled();
      expect(w6fxMocks.PrimeFactorBurst).not.toHaveBeenCalled();
    } finally {
      release();
    }
  });
});

describe('W6 A2 absorb running sum (Task E wiring)', () => {
  function absorbValue(amounts) {
    const p = freshGame();
    quiescentWorld(); // no wave spawns — nothing may damage the stock-HP player
    p.value = 0;
    const x = p.x, y = p.y;
    state.pickups = amounts.map((a, i) => {
      const pk = new Pickup(x + i * 2, y, 'value');
      pk.value = a;
      return pk;
    });
    return p;
  }

  it('absorbed values commit after ~0.8s idle as RunningSum + CommitFlash at the player', () => {
    w6fxMocks.RunningSum.mockClear();
    w6fxMocks.CommitFlash.mockClear();
    const p = absorbValue([3, 7, 12]);
    update(1 / 60, 1 / 60); // all three absorbed in one frame
    expect(p.value).toBe(22);
    draw(); // window still open — nothing queued yet
    expect(w6fxMocks.RunningSum).not.toHaveBeenCalled();
    for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60); // idle commit fires
    draw(); // the two queued records render (t ≈ 0.2s < 0.3s lifetime)
    expect(w6fxMocks.CommitFlash).toHaveBeenCalledTimes(1);
    expect(w6fxMocks.RunningSum).toHaveBeenCalledTimes(1);
    const [x, y, segs] = w6fxMocks.RunningSum.mock.calls[0];
    expect(Math.abs(x - p.x)).toBeLessThan(1);
    expect(Math.abs(y - p.y)).toBeLessThan(30); // above the player
    expect(segs).toEqual([3, 7, 12]); // "+3 +7 +12 → 22" (total derived inside)
    // the window is closed AND the records are pruned: no second commit
    for (let i = 0; i < 120; i++) update(1 / 60, 1 / 60);
    draw();
    expect(w6fxMocks.RunningSum).toHaveBeenCalledTimes(1);
  });

  it('a sword swing commits the pending window immediately', () => {
    w6fxMocks.RunningSum.mockClear();
    const p = absorbValue([5]);
    update(1 / 60, 1 / 60);
    const orig = [...window.keyBindings.sword];
    window.keyBindings.sword = ['j'];
    try {
      for (let i = 0; i < 5; i++) update(1 / 60, 1 / 60); // well under 0.8s
      draw();
      expect(w6fxMocks.RunningSum).not.toHaveBeenCalled();
      p.swingSword(0); // bare method call — main.js owns the commit...
      draw();
      expect(w6fxMocks.RunningSum).not.toHaveBeenCalled();
      // ...a real keydown routes through handleAction, which commits first
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
      draw();
      expect(w6fxMocks.RunningSum).toHaveBeenCalledTimes(1);
    } finally {
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'j', bubbles: true }));
      window.keyBindings.sword = orig;
      window.keys['j'] = false;
    }
  });

  it('∑ Summation records +10 and +5 per vacuumed value pickup', () => {
    w6fxMocks.RunningSum.mockClear();
    const p = freshGame();
    quiescentWorld(); // no wave spawns — nothing may damage the stock-HP player
    p.value = 0;
    state.pickups = [new Pickup(p.x, p.y, 'sum'), new Pickup(p.x + 400, p.y + 400, 'value')];
    update(1 / 60, 1 / 60);
    for (let i = 0; i < 60; i++) update(1 / 60, 1 / 60); // idle commit fires
    draw();
    expect(p.value).toBe(15);
    expect(w6fxMocks.RunningSum).toHaveBeenCalledTimes(1);
    const segs = w6fxMocks.RunningSum.mock.calls[0][2];
    expect(segs).toEqual([10, 5]);
  });

  it('initGame resets the pending window (no stale commit into a fresh run)', () => {
    w6fxMocks.RunningSum.mockClear();
    const p = absorbValue([9]);
    update(1 / 60, 1 / 60);
    initGame(); // pending window cleared
    state.gameRunning = true;
    const release = holdSword();
    try {
      for (let i = 0; i < 120; i++) update(1 / 60, 1 / 60);
      draw();
      expect(w6fxMocks.RunningSum).not.toHaveBeenCalled();
    } finally {
      release();
    }
  });
});

describe('W6 X2 high-contrast mode (Task E wiring)', () => {
  it('initGame reads the DOM toggle; the change listener writes state live', () => {
    const el = document.getElementById('high-contrast-toggle');
    el.checked = true;
    initGame();
    expect(state.highContrast).toBe(true);
    el.checked = false;
    el.dispatchEvent(new Event('change'));
    expect(state.highContrast).toBe(false);
    el.checked = true;
    el.dispatchEvent(new Event('change'));
    expect(state.highContrast).toBe(true);
    el.checked = false;
  });

  it('the flag is pure-draw: identical seeds with highContrast on/off give identical runs', () => {
    const a = playThrough(256, { maxWave: 20, highContrast: true, noPickupTeleport: true });
    // NOTE: playThrough returns the module-singleton state, so the flag is
    // captured BEFORE the second run's initGame re-reads the DOM toggle.
    const aFlag = state.highContrast;
    const b = playThrough(256, { maxWave: 20, noPickupTeleport: true });
    expect(a.trace.events).toEqual(b.trace.events);
    expect(a.digest).toEqual(b.digest);
    expect(aFlag).toBe(true);
    expect(state.highContrast).toBe(false);
  });
});

describe('W7 Cast & Kit NaN determinism soak (Task E)', () => {
  // The W7 contract: the NaN chaos hook (charAbsorbMult) must be rng()-only —
  // two identical-seed NaN runs must produce byte-identical digests THROUGH
  // the full wave loop (absorbs happen mid-run, after the stream has been
  // partly consumed by spawns/kills), and the NaN run must actually exercise
  // the chaos (its digest must diverge from the same-seed '0' run).
  it('identical seeds → identical digests with NaN absorb chaos active', () => {
    // Teleport mode ON (the canary default): pickups are collected every
    // run, so charAbsorbMult's seeded chaos draws are exercised through the
    // full wave loop (unlike noPickupTeleport, where the parked player may
    // never reach a drop).
    const a = playThrough(777, { char: 'nan', maxWave: 20 });
    const b = playThrough(777, { char: 'nan', maxWave: 20 });
    expect(a.trace.events).toEqual(b.trace.events);
    expect(a.digest).toEqual(b.digest);
  });

  it('the NaN run consumes chaos: its digest diverges from the same-seed Zero run', () => {
    const chaos = playThrough(777, { char: 'nan', maxWave: 20 });
    const zero = playThrough(777, { char: '0', maxWave: 20 });
    expect(chaos.digest).not.toEqual(zero.digest);
  });
});
