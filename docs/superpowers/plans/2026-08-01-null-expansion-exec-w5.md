# NULL — Expansion Execution Wave 5: Bosses & Endless (2026-08-01)

Source: docs/superpowers/plans/2026-08-01-null-expansion-ideas.md §XII Wave 5 + agent2-enemies.md §4 (B1-B5) + agent3-progression.md §3 (endless degradations). Baseline: 740/740 tests, 31 files, build clean. NOTHING may be committed.

## Scope
5 new boss identities (endless rotation, waves 30-50): ∫ ACCUMULATOR · π TRANSCENDENTAL · n! GRANDFACTORIAL · |x| MIRROR · % REMAINDER.
Endless degradations (deterministic wave bands): 31-40 ANOMALY SURGE · 41-50 CONTAGION · 51-60 ZERO-SUM · 61-70 DOUBLE BOSS · 80+ UNDEFINED BLEED · reward curve (score mult, combo-50 ×2, nzBestWaveEndless).

## Ground rules (all agents)
- NEVER hand-edit js/game.js — edit sources, run `node build.js`. NEW: build.js now FAILS on duplicate top-level declarations (verified this session) — do not introduce name clashes.
- dt convention `*dt*60`. RNG = rng() only; Math.random() draw-time only. Degradations must be wave-derived, deterministic, RNG-neutral at setup (seed determinism).
- state.js = module contract (new keys by Task D, initGame resets by Task E). _spawnQueue for mid-update spawns; snapshot [...state.enemies] for AoEs; phaseIntangible gates on new boss damage.
- One file = one agent. Breakage in another agent's file → report, don't edit.
- All 5 new bosses follow the EXISTING conventions: 70s fight via practicalDPS pools (×0.8 in gauntlet), UNLEASHED at 50% (speed ×1.35 etc.), windup-then-execute telegraphs, kite-proof closing bursts, no stuck states, `_spawnQueue` minions, identity glyph + nameplate + encounter/defeat lines.

## Task A — New boss identities (files: js/boss.js, data/lore.js, js/__tests__/boss.test.js)
Implement all 5 per agent2-enemies.md §4 (full specs there; abbreviated here). Add BOSS_IDENTITIES keys 30/35/40/45/50 with symbol/name/symbolLabel + BOSS_ENCOUNTER_LINES/BOSS_DEFEAT_LINES entries (lore.js). Branch by bossWave in the existing update/draw state machine:
1. **∫ ACCUMULATOR** (30): lays persistent "area" zones (radius 55, passive, no damage) under its chase path; every 9s INTEGRATES — all zones detonate simultaneously (0.5s telegraph: zones fill black; 0.5× dmg); zones decay after 12s; fires a slow homing shot at the player's position before integrating. P2: integrates every 6s, zones decay 8s.
2. **π TRANSCENDENTAL** (35): never chases — emits expanding rings every 2.5s (120→full arena, 220px/s, 0.4× dmg, phaseIntangible respected, cap 6 alive), hops along a Fibonacci-spiral lattice (3 hops, then a closing burst); display digits draw the next 3 digits of π (3.1.4) as the attack table (ring thickness/spacing/spawn rate). P2: rings from TWO points (self + mirrored), hops every 2 rings, ring speed +30%.
3. **n! GRANDFACTORIAL** (40): every 9s factorializes: size ×=(1+count), damage ×=(1+count×0.5) cap ×4, speed ×1.04, +1 "k!" ring (count 1→5, max size 240, HP does NOT refill); attack set simple (charge + contact). P2: ticks every 6s + 3-shot spread volley.
4. **|x| MIRROR** (45): moves by mirroring the player's delta about the arena center at 0.8× speed; fires a "line-reflection" shot aimed at your MIRRORED position (dodge off-mirror); contact 0.5× + re-anchors the mirror; faint center crosshair showing the mirror axis. P2: TWO mirrors (second at half HP, opposite axis), shots aimed at your anti-mirror (double-prediction).
5. **% REMAINDER** (50): cycling remainder digit 0-6 (advances +1 per attack); damage only lands when the digit is EVEN (odd = blocked + reflect 10% of the hit back); attacks: 3-shot fan volley + closing burst. P2: digits cycle on a 2s timer independent of attacks, reflect 20%, 5-shot spiral.
6. Tests: each boss — spawn at its wave, identity correct, P1→P2 transition at 50%, each unique mechanic (zones detonate once; rings cap/telegraph; factorial ticks cap; mirror math; remainder digit gate + reflect), no-stuck (attacks an alive player), telegraph draw-state balance, encounter/defeat lines.

## Task B — Sequencing + degradations (files: js/wave.js, js/enemy.js, js/enemy-utils.js, data/enemies.js, js/__tests__/wave.test.js, enemy.test.js, enemy-utils.test.js)
1. **Boss rotation for endless** (wave.js spawnBoss): for wave ≥ 30, identity = 30/35/40/45/50 cycle (`30 + ((wave - 30) % 5) * 5` — verify against Task A's BOSS_IDENTITIES keys); HP pools per the standard formula (boss.js handles it — B only picks the wave).
2. **DOUBLE BOSS (waves 30/40/50/60/70+)**: at those waves in endless, spawn TWO bosses sequentially (first at wave start, second after the first dies + 8s rest) — reuses spawnBoss; ensure gauntlet mode (gameMode==='gauntlet') is NOT affected (it has its own rotation).
3. **Degradation bands** (wave-derived, deterministic):
   - ANOMALY SURGE (wave ≥ 31): enemy constructor anomaly roll 10% → 30% (enemy.js ~:88).
   - CONTAGION (wave ≥ 41): splitter/fraction weights ×3 in pickEnemyType (enemy-utils); splits +1 generation (enemy.js split sites).
   - ZERO-SUM (wave ≥ 51): negative + dasher weights ×2 (enemy-utils); value pickups stop spawning (wave.js reward path).
   - ELITE SURGE (wave ≥ 31): elite roll 50% → 100% (enemy-utils:29-32).
4. Tests: rotation mapping (30→∫, 35→π, 40→n!, 45→|x|, 50→%, 55→∫…); double-boss sequencing; each band's effect (seeded).

## Task C — Hazards/effects (files: js/hazards.js, js/effects.js, js/camera.js, js/canvas.js, js/utils.js, js/__tests__/draw-state.test.js, projectile-effects.test.js)
1. **UNDEFINED BLEED (wave ≥ 80)**: hazards.js arena-shrink cycle runs PERMANENTLY (find the shrink cycle ~:220-226 — keep it cycling instead of banded).
2. **Boss VFX primitives** (effects.js, exported, draw-only, draw-balanced):
   - `ZoneRing(x, y, r, color, t)` — accumulating-zone visual for ∫ (filled, fades).
   - `MirrorAxis(x, y, angle, t)` — faint crosshair/axis for |x|.
   - Verify existing ExpandingRing/BurstRing/PulseRing cover π's rings + % telegraph; reuse or note gaps for Task A (report what A should call).
3. Tests: bleed shrink cycles past wave 80; new primitives' draw-state balance.

## Task D — State/audio/player (files: js/state.js, js/audio.js, js/ui.js, js/katana-player.js, js/__tests__/state.test.js, audio.test.js, ui.test.js, player.test.js)
1. **State keys** (state.js): `permanentShrink: false` (UNDEFINED BLEED — set by Task E or B at wave 80, consumed by hazards + regen gate; document who sets it), `endlessWave: 0` if needed — prefer reading state.wave directly (no new key unless necessary). nzBestWaveEndless persistence key (document only; Task E owns the write).
2. **Regen gate** (katana-player.js ~:215): HP regen disabled when `state.permanentShrink === true`.
3. **Audio** (audio.js): `playBossIntro2()`? — NO: reuse existing boss stingers; ADD `playZoneDetonate()` (∫ integrate boom) + `playBossTick()` (n! growth tick) — NEW EXPORTS, report for E's mock lists.
4. **HUD** (ui.js): best-endless-wave display on the character-select screen (reads nzBestWaveEndless — Task E writes it); verify boss nameplate auto-covers new identities (it keys off bossWave? — if it needs the identity symbol, coordinate with A).
5. Tests: regen gate; new audio branches; HUD display.

## Task E — Integration (files: js/main.js, build.js, js/hooks.js, js/modifiers.js, js/__tests__/playtest.test.js, qa-regression.test.js, setup.js if needed, new integration tests)
1. **Reward curve**: score multiplier `1 + Math.max(0, state.wave - 25) * 0.02` applied at epilogue high-score write (stacks with theorem mult — multiply); combo-50 reward ×2 past wave 30 (main.js combo milestone site).
2. **nzBestWaveEndless**: persist at epilogue when gameMode === 'endless' && wave > stored; wire the char-select display (Task D's contract).
3. **Endless boss flow**: verify the wave-≥30 boss path routes through Task B's spawnBoss rotation (main.js spawn logic calls spawnBoss at wave%5===0 — confirm it also fires at 30/35/… — the wave cadence: waves are still 1-N with boss every 5 — confirm 30/35/40/45/50 hit the boss branch; fix if the branch only handles ≤25).
4. **UNDEFINED BLEED setter**: at wave ≥ 80 set `state.permanentShrink = true` (once); initGame resets it.
5. **Audio mock lists**: Task D's 2 new exports into all vi.mock('../audio.js') factories.
6. **Playtest**: extend the soak to wave 60+: all 5 new bosses spawn with correct identities + mechanics exercised (∫ zones detonate, π rings, n! ticks, |x| mirror, % gate), double-boss at 30/40, degradation bands apply (anomaly surge rate, contagion weights, zero-sum), score mult formula, nzBestWaveEndless, bleed at 80 (soak to 80+ if runtime allows — else a dedicated deep-run test), determinism identical-seed-equal, qa-regression green.
7. **Final gate**: build clean + full suite ≥ 820, 0 skips, normal AND --sequence.shuffle ×2 green (all prior flake fixes must hold — report, don't edit, other files' tests).

## Contracts
- BOSS_IDENTITIES keys 30/35/40/45/50 (A) ← rotation mapping (B) ← main.js spawn branch (E).
- ∫ zones + π rings: mechanics in boss.js (A) using effects primitives (C) — A reads C's exports; if missing, A draws inline and reports.
- permanentShrink (D declares) → C (hazards) + D (regen gate) ← E sets at wave 80 + resets in initGame.
- Audio exports (D) → E mock lists.
- Score/combo rewards (E) read state.wave only (no new keys).

## Validation (orchestrator)
1. build clean (duplicate-decl guard active). 2. Full suite ≥820, 0 skips, normal + shuffled ×2. 3. Static grep: 5 identities, rotation, bands, bleed, rewards. 4. Determinism soak. 5. Fix loop. 6. Nothing committed; report.
