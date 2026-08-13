import { W, H } from './canvas.js';
import { rand, randInt, rng } from './utils.js';
import { FloatingText } from './effects.js';
import { Enemy } from './enemy.js';
import { Boss, BOSS_IDENTITIES } from './boss.js';
import { playWave, playBossAppear, playWaveComplete } from './audio.js';
import { state } from './state.js';
import { hooks } from './hooks.js';
import { Pickup } from './powerups.js';
import { BOSS_ENCOUNTER_LINES } from '../data/lore.js';
import { showBossNameplate } from './ui.js';
import { MAX_ENEMIES_HARD_CAP } from './enemy-utils.js';

// FIBONACCI event (w8+): spawn values are drawn from this sequence (plus a
// small ±2 spread) instead of the difficulty-based roll.
export const FIB_SEQUENCE = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55];

// Event types and the wave at which each becomes eligible. Rolled once per
// wave in startWave; consumed by spawnEnemy / pickEnemyType / Task E rewards.
// Order here defines the pick order — keep it stable for seeded determinism.
export const EVENT_ELIGIBILITY = {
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
export function nearestPowerOf2(v) {
  return Math.max(1, Math.pow(2, Math.round(Math.log2(v))));
}

export function spawnEnemy() {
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

export function spawnBoss() {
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

export function startWave() {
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

export function endWave() {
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
