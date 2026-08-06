# NULL — Expansion Execution Wave 3: Enemy Invasion (2026-08-01)

Source: docs/superpowers/plans/2026-08-01-null-expansion-ideas.md §XII Wave 3 + /tmp/opencode/nz-design/agent2-enemies.md (full AI specs E1-E10, §2). Baseline: 496/496 tests, 27 files, build clean. NOTHING may be committed.

## Scope
8 new enemy types: n! Factorial (w13) · Amicable Pair 220/284 (w14) · √ Radix (w14) · lim Converger (w15) · φ Phi Regen (w15) · π Ring-Emitter (w16) · ∅ Canceller (w16) · Σ Merger (w17).
3 event waves: FIBONACCI (w8+) · PRIME LOCKDOWN (w12+) · DIVISION EVENT (w14+).
SHAKE_MAP entries for all 8 types. No player-damage changes → no practicalDPS updates.

## Ground rules (all agents)
- NEVER hand-edit js/game.js — edit sources, run `node build.js`. dt convention `*dt*60`. Gameplay RNG = rng() only (seeded; setup.js now seeds window.rng for tests — new enemy tests are deterministic by default).
- state.js is the module contract — new keys declared by Task D, reset in initGame by Task E.
- One file = one agent. Breakage in another agent's file → report, don't edit. `_spawnQueue` for ALL mid-update spawns; snapshot `[...state.enemies]` for AoEs; MAX_ENEMIES_HARD_CAP (80) respected.
- All new types respect `phaseIntangible` gates for their damage (existing pattern).
- Events must be RNG-order-stable (deterministic seeds preserved).

## Task A — Enemy types core (files: js/enemy.js, data/enemies.js, data/lore.js, js/__tests__/enemy.test.js)
Implement ALL 8 types per agent2-enemies.md specs (E3 Radix, E8 Factorial, E1 Amicable, E10 Converger, E5 Phi, E4 Pi, E6 Canceller, E2 Summation). For each:
- ENEMY_TYPES entry (data/enemies.js:17-37) with id/class/weight (start modest ~0.6)/hpMult/hpFlat/speed/size + per-type extras + ENEMY_UNLOCK_WAVE entries (radix 14, amicable 14, lim 15, phi 15, pi 16, canceller 16, merger 17, factorial 13).
- Constructor branch (enemy.js:27-77), update AI branch (~:506-765), takeDamage/die hooks, draw telegraph (~:862-1040), SHAKE_MAP entries (data/lore.js:65).
- Specs (abbreviated — read agent2-enemies.md for full detail):
  1. **n! FACTORIAL** (hpMult 1.4, hpFlat 5, reward=current value): every 2.5s: value ×= tick(1→2→3→…), size ×1.15, HP refills to new max, speed ×1.03 (cap 1.6); rotating "k!" telegraph ring; NO rng in growth (deterministic).
  2. **AMICABLE PAIR** (hpMult 2.5, hpFlat 6, ×1.5 value each if both hit within 2s window, ×0.5 if pair broken): mirrored orbit homing (1.2 rad/s, phase-shifted 180°); each takes 50% damage mirrored to partner at 50% (total 75%/hit); if BOTH hit within 2s → full damage to both; partner death → survivor GRIEFS: heal 100%, +50% speed/dmg, "284 MOURNS" text. Fields: `pairPartner`, `pairWindowT` (reset on either being hit), `griefed`. Pairing/linking done by Task B at spawn (contract: B sets e.pairPartner + both get unique pairId).
  3. **√ RADIX** (hpMult 1.6, hpFlat 5, reward 0.8×): takeDamage per-hit → `max(1, Math.floor(Math.sqrt(dmg)))` (apply AFTER bomb/burn routing, BEFORE shield? — NO: apply to the RAW damage before mitigation; document the exact placement); contact damage 0.25×; permanent √ ring telegraph.
  4. **lim CONVERGER** (hpMult 1.8, hpFlat 5): fires a homing EnemyProjectile every 2.2s (turn rate 1.5 rad/s + 35% per consecutive shot; max 1 alive); ANY damage to the lim resets convergence; after 5 unconverted shots, shot #6 is guaranteed-hit (turn rate 25 + 0.5s target reticle on player); ε counter drawn next to glyph. EnemyProjectile homing/turnRate = Task C's file (contract: C adds `turnRate` param + homing behavior + `guaranteed` flag; A passes them).
  5. **φ PHI** (hpMult 3, hpFlat 8, reward 1.2×): regen 6%/s when unhit (9%/s below 50% HP); any hit pauses regen 3s (regenTimer); golden spiral telegraph ring rotating while regen.
  6. **π RING-EMITTER** (hpMult 1.2, hpFlat 4, reward 1.2×): every 3.0s (0.4s telegraph) emits expanding ring 40→500px over 2.3s, 0.5× damage on touch (respects phaseIntangible), max 3 alive, rings pass through enemies; rings = enemy-local array of {r, t} objects updated/drawn in A (damage player on `dist(player) ≈ r` crossing).
  7. **∅ CANCELLER** (hpMult 1.5, hpFlat 3, reward = own + 30% of each canceled enemy's hp-value): on death 130px pulse removes 30% of current HP from enemies inside + adds that value to own payout (0 player damage); pulse visual 0.3s.
  8. **Σ SUMMATION** (hpMult 2, hpFlat 4, slow 0.45): every 5s (1.0s telegraph: ∑ glyph + dashed chain to nearest non-Σ enemy within 300px) absorbs the target (target dies, no reward to player; Σ gains target value+HP, size +0.5×, speed +5% cap 1.5); INTERRUPTIBLE: damage during telegraph cancels + stuns 1s; no target → pulls player 40px + fires 3 projectiles.
- Tests: constructor stats per type; AI over fixed seeded frames (factorial growth ticks, phi regen pause, amicable mirror damage + grief, radix sqrt shaping incl. big hits, lim convergence reset + guaranteed shot, pi ring emissions/cap, canceller pulse payout, merger absorb + interrupt); draw-state balance for new telegraphs.

## Task B — Spawns & events core (files: js/wave.js, js/enemy-utils.js, js/__tests__/wave.test.js, enemy-utils tests)
1. **Amicable pairing**: in spawnEnemy (wave.js:12-28), when the roll picks 'amicable' (or per contract — coordinate with A), spawn BOTH pair members (respecting cap), set `e.pairPartner` + shared `pairId` per Task A's contract fields.
2. **Event waves** (roll 1-in-N at wave start, w8+; event lasts the wave — banner/state by Task D, reward effects by Task E):
   - **FIBONACCI** (w8+): spawnEnemy value drawn from fib sequence [1,1,2,3,5,8,13,21,34,55] instead of difficulty±spread (keep a small spread).
   - **PRIME LOCKDOWN** (w12+): pickEnemyType pool = ['prime'] only while state.eventType === 'primeLockdown' (enemy-utils; use the existing spawnPoolOverride seam or a direct branch — coordinate with A's data). Pickup drops disabled (Task E).
   - **DIVISION EVENT** (w14+): spawnEnemy spawns 2 pre-split children (half value, half HP) per spawn instead of 1 (via _spawnQueue? NO — spawnEnemy pushes directly; children created at spawnEnemy time, count 2, respect cap); value ×0.5 (already halved), score ×1.5 handled by Task E.
   - Event roll: `state.eventType` set at startWave (declared by D); roll `rng() < 0.25` (deterministic, seeded) weighted by eligibility.
3. Tests: pairing spawns 2 linked; fib values; prime lockdown pool; division double-spawn half-HP; event roll determinism (same seed → same event).

## Task C — Projectile homing (files: js/enemy-projectile.js, js/effects.js, js/camera.js, js/canvas.js, js/utils.js, projectile-effects/draw-state tests)
1. **Homing + turnRate on EnemyProjectile** (enemy-projectile.js): constructor accepts optional `{ turnRate, guaranteed }`; update rotates velocity toward the player at `turnRate` rad/s (dt-normalized) when homing; `guaranteed` → turn rate 25 (lock-on). Contract for Task A's lim: `new EnemyProjectile(x, y, angle, value, { turnRate: 1.5, guaranteed: false })` — VERIFY the constructor signature and extend it backward-compatibly (existing call sites unchanged).
2. **Convergence reticle** (draw): when a lim shot has `guaranteed`, draw a 0.5s target reticle on the player's position (draw in the projectile's draw() or effects) — small circle + crosshair, red.
3. **Shared visuals** (effects.js): provide `ChainLine(x1,y1,x2,y2,color,t)` (dashed, fades — for Σ telegraph) and `PulseRing(x,y,r,color,t)` (for ∅ death pulse + π rings if A wants a reusable primitive — coordinate; keep A's enemy-local arrays as the source of truth, these are draw-only helpers).
4. Tests: homing rotates toward player; guaranteed locks; reticle draw-state; ChainLine/PulseRing draw balance + fade.

## Task D — State/audio/UI (files: js/state.js, js/audio.js, js/ui.js, js/hazards.js, audio/ui/state tests)
1. **State keys** (state.js): `eventType: null` (one of 'fibonacci'|'primeLockdown'|'division'|null — set by Task B at wave start, cleared by Task E at wave clear), `eventBanner: { text: '', t: 0 }` (canvas banner drawn by Task E or ui.js — decide + document), `primeLockdownKills: 0` (Task E). Comment each.
2. **Event stingers** (audio.js): `playEventStart()` (distinct rising fanfare for event waves) + `playEventEnd()` (soft closure) + `playAbsorb2()`? — no, keep: event start/end only. NEW EXPORTS — report them (Task E updates vi.mock lists).
3. **Banner rendering**: if it lands in ui.js's DOM HUD (updateHUD), implement; else hand E the exact draw spec (read Task D report at end). Prefer the cheaper path; document.
4. Tests: state defaults; audio branches; banner behavior if implemented.

## Task E — Integration (files: js/main.js, build.js, js/hooks.js, js/modifiers.js, index.html if needed, playtest.test.js, qa-regression.test.js, new integration tests)
1. **Event reward/UI wiring** (main.js):
   - On `hooks.emit('waveStart')` (already spliced): if `state.eventType` is set, trigger `playEventStart()` + set `state.eventBanner` (spec from Task D) + reset `state.primeLockdownKills = 0`.
   - DIVISION EVENT: score ×1.5 — apply a `state.scoreMult = 1.5` during the event (find the score grant sites — enemy.js die is Task A's file: if score grants live there, apply via a module-level multiplier read from state; coordinate: A multiplies score by `(state.scoreMult || 1)` at its grant sites per this contract).
   - PRIME LOCKDOWN: suppress hp/value/medkit + powerup drops during the event (the drop rolls are in enemy.js — Task A's file: contract — A gates its drop rolls on `state.eventType !== 'primeLockdown'`); every 10th kill during lockdown → bonus value pickup (kill hook in main.js: track state.primeLockdownKills, spawn a value Pickup worth the killed enemy's value).
   - FIBONACCI cluster: kill hook tracks {value, t} of fib-valued kills (values are fib by construction); 3 consecutive fib numbers (n, n+1, n+2) killed within 3s → guaranteed powerup drop (spawn one of dmg/speed/shield).
   - Wave clear: clear `state.eventType = null`, `state.eventBanner = {text:'',t:0}`, `state.scoreMult = 1`, `state.primeLockdownKills = 0` (find the wave-clear path — main.js or wave.js hook).
2. **initGame resets**: eventType/eventBanner/primeLockdownKills/scoreMult defaults.
3. **Audio mock lists**: add Task D's new exports to all vi.mock('../audio.js') factories.
4. **Playtest**: extend the soak — assert a seeded run can roll events (eventType transitions + banner), prime lockdown suppresses drops (assert pickup counts), division doubles spawns, fibonacci values are fib; determinism identical-seed-equal; qa-regression green.
5. **Final gate**: build clean + full suite ≥ 560, 0 skips, normal AND --sequence.shuffle ×2 green.

## Contracts
- Amicable: B spawns pairs → A mechanics (`pairPartner`, `pairId` fields — A defines, B fills).
- lim: A spawns `EnemyProjectile(..., { turnRate, guaranteed })` → C implements homing/turnRate/reticle (backward-compatible constructor).
- Events: B rolls + sets `state.eventType` (D declares) → E banners/multipliers/pickup-suppression (A gates drop rolls + score grants per contract).
- Score ×1.5 + drop suppression: A reads `state.scoreMult` / `state.eventType` at grant/drop sites (E owns the state values).

## Validation (orchestrator)
1. build clean. 2. Full suite ≥560, 0 skips, normal + shuffled ×2. 3. Static grep of all 8 types + 3 events + contracts. 4. Determinism soak. 5. Fix loop. 6. Nothing committed; report.
