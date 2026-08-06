# NULL — Expansion Execution Wave 0+1 (2026-08-01)

Source plan: docs/superpowers/plans/2026-08-01-null-expansion-ideas.md (Wave 0 Foundation + Wave 1 Feel & Combo). Baseline: 336/336 tests, 23 files, build clean. NOTHING may be committed.

## Scope (strict — no feature creep)
- Foundation: hooks.js event list + run-modifier stack core.
- Feel & Combo: E1 finisher momentum · A1 subtraction stamps · P1 number cascade · C1 kill-cam micro-zoom · S2 combo audio staircase · E2 counter reflection · E3 dash-through refund.
- NO new characters/powerups/enemies/bosses/progression (later waves). NO practicalDPS changes (none of these features changes sustained boss DPS — document that fact).

## Ground rules (all agents)
- NEVER hand-edit js/game.js — edit sources, run `node build.js`. New source files MUST be added to build.js ORDER (by Task E).
- dt convention `*dt*60`. Gameplay RNG = seeded rng() only; Math.random() draw-time only. New timers use dt/state.gameTime — NEVER Date.now.
- state.js is the module contract: every new state key declared there (Task D) + reset in initGame (Task E, main.js).
- One file = one agent. Breakage in another agent's file → report, don't edit.
- All new effects/feedback respect `state.accessibilityMode` (reduce-motion skips zoom/flash/wipes).
- Hooks and modifiers must be RNG-neutral and order-stable (playtest determinism is the canary).
- Tests: each agent owns tests for its files. New files' tests by owner. playtest.test.js + qa-regression.test.js owned by Task E.

## Task A — Player & Combat (files: js/katana-player.js, js/player.js, data/keys.js, js/__tests__/combat.test.js, player.test.js, input.test.js)
- [ ] **E1 Finisher Momentum:** in `_applySwingHit` (katana-player.js ~:386): if the step-3 finisher killed ≥1 enemy → `comboStep = 2` (chain 2→3→2→3), else `comboStep = 1`. Track killed-any from the swing's hit loop. Chain keeps STEP_LOCK cadence (already 0.5s = SWORD_CD, no extra change). Miss = reset (existing path).
- [ ] **E2 reflection budget:** declare `player.reflectionBudget = 3` (constructor) + reset to 3 at dash() start. Consumed by Task C's projectile reflection (contract below).
- [ ] Counter window state already exists (`perfectDodgeWindow`, `nearEnemyDuringDash`) — do NOT change; verify it's readable by C.
- [ ] Tests: finisher chain (kill → comboStep stays 2; no-kill → 1; miss → 1); reflectionBudget reset on dash.
- [ ] Report: note the exact field names C must consume (perfectDodgeWindow, nearEnemyDuringDash, reflectionBudget, dashTimer, dashCooldown).

## Task B — Enemies/Bosses/Waves + hook splices (files: js/enemy.js, js/boss.js, js/wave.js, js/enemy-utils.js, data/enemies.js, data/lore.js, js/__tests__/enemy.test.js, boss.test.js, wave.test.js, enemy-utils tests if any)
- [ ] **A1 Subtraction Stamps:** on takeDamage (enemy.js ~:146-160) push `this.subStamp = { text: '−'+floor(dmg), t: 0.25 }`; draw it near enemy.js:1126 (#c44, font 0.35×, right of glyph) + 0.1s vertical squash (scaleY 0.85→1) on the glyph. Decay t; clear when ≤0.
- [ ] **P1 Number Cascade trigger:** in enemy die() kill path (~:329-336) call `NumberCascade` (Task C's class, contract below) — `new NumberCascade(e.x, e.y, e.value, accentColor)`; also on boss kill (boss.js die absorb path) if trivial.
- [ ] **Hooks splices** (hooks.js owned by Task E): enemy.js die → `hooks.emit('kill', e)`; takeDamage → `hooks.emit('hit', e, dmg)`; boss.js die → `hooks.emit('bossDefeat', boss)`; wave.js startWave → `hooks.emit('waveStart', wave)`, wave clear → `hooks.emit('waveClear', wave)`. Import from '../hooks.js' (build ORDER by E). No-op if module unavailable? NO — hooks.js is part of this wave; import directly.
- [ ] **Modifier fold-in (enemy-utils.js):** getHpMult/getDamageMult (enemy-utils.js:13-19) multiply by Task E's `modifiers.hpMult(state)` / `modifiers.dmgMult(state)` (default 1 — byte-identical when empty). pickEnemyType gains optional type-pool override from `state.modifiers` (ban/force lists; empty = unchanged).
- [ ] Tests: stamps field set + cleared; hooks emitted on kill/hit (spy on hooks.emit); waveStart/waveClear on wave lifecycle; bossDefeat; getHpMult unchanged with empty modifiers; forced pool with a test modifier.

## Task C — Projectiles/Camera/Effects (files: js/enemy-projectile.js, js/camera.js, js/effects.js, js/canvas.js, js/utils.js, js/__tests__/effects tests, camera tests, draw-state.test.js)
- [ ] **E2 Counter Reflection (projectile side):** in EnemyProjectile.update (enemy-projectile.js ~:20-31): if `!this.reflected && player.perfectDodgeWindow > 0 && player.nearEnemyDuringDash && dist(this, player) < 90 && player.reflectionBudget > 0` → flip velocity (reflect), `this.reflected = true`, damage = `this.value * 2` (to original shooter or nearest enemy — read the shooter ref if EnemyProjectile keeps one; else nearest enemy in 300px, else drop), `player.reflectionBudget--`, FloatingText '÷'. Reflected shots can't damage the player. Cap 3/window via budget.
- [ ] **E3 Dash-Through Refund (fully in this file):** in update: `if (!this.grazed && player.dashTimer > 0 && dist(this, player) < 60)` → `this.grazed = true; player.dashCooldown = Math.max(0, player.dashCooldown - 0.45);` + small FloatingText '√'.
- [ ] **P1 NumberCascade class** in effects.js (export): `class NumberCascade { constructor(x, y, value, color) }` — spawns `count = clamp(floor(value/8), 3, 14)` digit glyphs (reuse DigitGlyph draw style) at kill point: `vy −(2..6)`, `vx ±(0.5..2)`, size 24×rand(0.6,1.3), shrink 5%/frame, life 0.5-0.9s, rotation ±0.3, gravity 0.02; FIRST glyph (full value, largest) holds 0.06s then releases; update/draw with dt; respects PARTICLE_CAP culling + accessibilityMode budget (×0.4 count).
- [ ] **C1 Kill-Cam Micro-Zoom (camera side):** camera.js update: new state key `zoomHold` (declared by Task D; Task E sets it) — while `zoomHold > 0`: `zoom = Math.max(zoom, 0.18)`; decrement zoomHold by dt; then normal decay. Skip entirely in accessibilityMode (camera.js:16-24 pattern).
- [ ] Tests: reflection (projectile flips, budget decrements, cap 3), graze refund (dashCooldown decreases once per projectile), cascade spawns/decays (draw-state fake ctx: alpha/depth balance), camera zoomHold behavior.

## Task D — Audio/State/UI (files: js/audio.js, js/ui.js, js/state.js, js/hazards.js, js/__tests__/audio.test.js, ui.test.js, state.test.js)
- [ ] **S2 Combo Audio Staircase** (audio.js): in playKill (audio.js ~:119-124): pitch rises a whole step per 5 combo — `semitone = floor(combo/5)*2` → freq = base × 2^(semitone/12); at combo milestones 10/25/50 play a 3-note arpeggio (sine, 0.3s, scheduled like playWaveComplete); when `comboTimer < 0.25` at kill time also play a descending 150Hz wobble (2Hz AM, 0.2s). All via existing oscillator pool; respect master volume + suspendAudio.
- [ ] **State keys (state.js):** declare + comment: `modifiers: []` (run-modifier stack), `zoomHold: 0` (kill-cam). No others unless a task requests one (check task reports before finishing).
- [ ] Tests: audio — pitch step per 5 combo, milestone arpeggio scheduled, wobble branch; state — new keys default values.

## Task E — Integration/hub (files: js/main.js, build.js ORDER, NEW js/hooks.js, NEW js/modifiers.js, index.html (only if needed), js/__tests__/playtest.test.js, qa-regression.test.js, NEW hooks/modifiers tests)
- [ ] **NEW js/hooks.js:** `export const hooks = { _l: {}, on(event, fn) { (this._l[event] ||= []).push(fn); }, off(event, fn), emit(event, ...args) { for (const fn of this._l[event] || []) fn(...args); } }` — synchronous, no RNG, no state. Tasks B splices call it; document event names in the file header.
- [ ] **NEW js/modifiers.js:** helpers reading `state.modifiers` (array of `{id, hpMult?, dmgMult?, forcedTypes?, bannedTypes?}`): `export function hpMult(state)` (product of hpMult modifiers, default 1), `dmgMult(state)`, `spawnPoolOverride(state)` (forcedTypes → exact pool; bannedTypes → filtered — used by Task B's pickEnemyType). Empty array → defaults, byte-identical behavior.
- [ ] **Splice in main.js:** pickup collection (~:344-390) → `hooks.emit('pickup', p)`.
- [ ] **C1 trigger:** in main.js update kill tally (~:269/317 region): count deaths this frame; if ≥3 same frame OR a boss died → `state.zoomHold = 0.12`. Reset `state.zoomHold = 0` + `state.modifiers = []` in initGame (~:120-189).
- [ ] **Modifier application:** fold `modifiers.hpMult/dmgMult` usage happens in enemy-utils (Task B) — E verifies wiring via tests; no main.js changes needed beyond initGame reset unless spawn cadence must read spawnPoolOverride (wave.js is B's — B handles it).
- [ ] **build.js ORDER:** add hooks.js + modifiers.js in the correct dependency order (hooks/modifiers near state.js/utils.js — before their consumers).
- [ ] **Tests:** hooks.test.js (on/emit/off, error containment), modifiers.test.js (empty = identity; hpMult/dmgMult products; pool override), playtest.test.js — extend or keep green: determinism test MUST still pass with empty modifiers; add a kill-cam smoke (3 kills same frame → zoomHold set) if cheap.
- [ ] **Final gate:** `node build.js` + `npx vitest run` full suite green (target ≥ 350), no Math.random scan clean, exports intact.

## Contracts
- `hooks` (E) ← splices (B, E): events kill/hit/bossDefeat/waveStart/waveClear/pickup.
- `NumberCascade(x, y, value, color)` (C) ← triggered (B).
- `state.zoomHold` (D declares) ← set (E, main.js) ← consumed (C, camera.js) ← reset (E, initGame).
- `state.modifiers` (D declares) ← helpers (E, modifiers.js) ← folded (B, enemy-utils.js) ← reset (E, initGame).
- Reflection budget: `player.reflectionBudget` (A declares/resets) ← consumed (C).
- Dash refund: C reads `player.dashTimer`/`player.dashCooldown` (A's file — read/write allowed, fields exist).

## Validation (orchestrator)
1. `node build.js` clean. 2. Full suite green, 0 skips (target ≥350). 3. Static grep: hooks splices ×6, modifiers fold-in ×2, zoomHold reset, reflection budget, graze. 4. Determinism: playtest wave-1→30 soak still identical-seed-equal. 5. Fix loop for cross-file breakage. 6. Nothing committed; report.
