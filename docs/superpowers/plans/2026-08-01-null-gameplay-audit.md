# NULL — Complete Gameplay Audit, Balancing & Feature Completion Plan (2026-08-01)

Source: 5 exploration agents (reports in /tmp/opencode/nz-audit/agent{1..5}-*.md). 242/242 tests green at baseline. Working tree holds prior campaign (uncommitted). NOTHING may be committed.

## Ground rules (all agents)
- NEVER hand-edit js/game.js (generated). Edit js/ sources, run `node build.js` to verify compile.
- dt convention: linear `* dt * 60`, exponential `Math.pow(base, dt*60)`. Gameplay RNG = seeded `rng()`; `Math.random()` only draw-time.
- state.js is the module contract. New state must be declared in js/state.js (owned by Task E).
- One file = one agent. If your change breaks a test in ANOTHER agent's file, DO NOT edit it — note it in your report (orchestrator fixes in integration).
- main.js MUST keep exports `initGame`/`update`/`state` (headless harness depends on them) and gameLoop must stay registered exactly once.
- Preserve `state._spawnQueue` (drain after enemies filter in main.js:254-256) and `state.aimAngle`.

## Cross-cutting criticals (confirmed by ≥2 agents — non-negotiable)
1. GAME-OVER FLOW BROKEN: state.gameOver=true set (katana-player.js:455/462, main.js:188, powerups.js:116) but showEpilogue (ui.js:226) never imported/called; main.js:521 freezes updates on gameOver → frozen frame, #game-over never shows, reload required. Also wave-25 win has no epilogue.
2. WAVE-25 UNDEFINED soft-lock: boss.js:59-67 value-match |value−target|≤5 with target rerolled every 0.5s (boss.js:286-291); zero damage at value≥40 or value<5 → immortal boss.
3. Bosses kite-immune: only attack = charge gated d<350 (boss.js:188) vs boss speed ≤1.0 vs player 3.4 (boss.js:29). Phase 2 sets phase=2 (boss.js:157-180) but nothing reads it.
4. HP inflation exponential: getHpMult=1.15^(kills/10) (enemy-utils.js:13-15) → 99× at w15, 2430× at w20. THIS is the root cause of "combat too easy/weapons too strong": TTK 2 hits at w1 → 150 hits at w20. Sword 360° + 1-hit fodder = trivial; late game = sponge.
5. Boss fights are blips: w15 boss 6400 eff HP vs ~5540 DPS = 1.2s. Target 45-90s.
6. Projectiles one-shot from w10+: enemy-projectile.js:28 `value*5*dmgMult` = 725 dmg vs ~842 maxHp at w15.
7. Counter = delete button: 45+3.5·eff (katana-player.js:27) = 11,516 dmg at w15.

## Task A — REBALANCE (Mission 1) — files: js/enemy-utils.js, js/enemy-projectile.js, js/powerups.js, data/enemies.js (only if needed), js/__tests__/balance.test.js, powerups.test.js
Adopt Agent 4's validated proposal (sim-verified; NOT arbitrary reductions — math in agent4-balance.md §8.3):
- [ ] HP inflation: enemy-utils.js:13-15 → `min(1 + 0.12*wave*wave, 100)` → TTK flat 2-5 hits at every wave.
- [ ] Projectile damage (enemy-projectile.js:28): wave-based instead of value·5·dmgMult; target = 2.5 hits-to-die at w15, NO one-shot at any wave vs maxHp incl. -1 character (doubleDmg does not change player HP). Keep getDamageMult application.
- [ ] Counter scale: in katana-player.js (Task C file — give C the exact value 0.75 here; A documents, C implements).
- [ ] Elite hpMult 6→8 (enemy-utils.js:29-32) — elites become "worth dodging", not sponges.
- [ ] Shield HP: `40 + 0.45*effectiveValue(player)` (null-guarded for tests without player).
- [ ] hp pickup: +30 → `max(30, 0.15*maxHp)`; shield powerup 30→50; powerup duration 5→8s; drop 5→7%; combo-50 reward 30 → `30 + 0.5*effectiveValue`.
- [ ] Boss HP/damage formulas: spec to Task B (16·practicalDPS → ~70s fight; (12+2.4·wave)·5, null-guarded).
- [ ] Keep pistol/sword/dash/triple-HP ×3 numbers UNCHANGED (math says they're fine once inflation flattens).
- [ ] Rewrite balance.test.js to wave-based inflation; add tests: no-one-shot at any wave; normal TTK within 2-5 hits at w1/w5/w10/w15.
- [ ] Document every change with before/after math in your report.

## Task B — AI + BOSSES (Missions 2, 6) — files: js/enemy.js, js/boss.js, js/wave.js, js/__tests__/enemy.test.js, boss.test.js, wave.test.js
- [ ] Explosive fix: fuse counts from SPAWN (enemy.js:716) → detonates 156-351px away (data/enemies.js:33). Fuse must start when player enters aggro OR detonate when player nearby; `ticking` flag (dead code) either wired or removed; kill-during-fuse = boom plays with no AoE (enemy.js:244) → on-death AoE or no boom.
- [ ] Boss kite fix: bosses must be able to engage a kiting player (speed burst on charge, ranged option, or closing pattern). No boss may ever stop attacking an alive player.
- [ ] UNDEFINED softlock: value-lock must be escapable — bounded target range OR guaranteed-hit timer (e.g., after N rerolls, lock a reachable value). No zero-damage states.
- [ ] Phase 2 (UNLEASHED): actually change behavior (speed/pattern/damage/tell color); both phase flags read somewhere.
- [ ] Boss HP/damage per Agent 4: HP = 16·practicalDPS(player) (null-guard); damage = (12+2.4·wave)·5 wave-based (boss.js:68 hidden ×0.5 dmg multiplier removed or replaced — document it). Implement practicalDPS as a small pure function in boss.js (pistol+sword+counter estimate).
- [ ] Boss charge telegraph: visible windup BEFORE movement starts (boss.js:192, 424-445 currently telegraphs after movement begins, alpha fading to 0).
- [ ] Boss death zoom: smooth zoom instead of instant 3× pop (boss.js:113); keep 0.08-0.15 hitstop; setTimeout kill-sound leak (boss.js:141) → clear on death; Math.random in boss draw (:363-373) → rng().
- [ ] Wave-15 split straggle: main.js:243 wave-clear check runs before _spawnQueue drain (:254) → last-enemy split children straggle. Task D moves the check; B verifies after integration.
- [ ] Summon cap counts corpses (boss.js:212) → count alive only.
- [ ] Stunlock: hitFlash 0.3 blocks movement (enemy.js:452) vs 0.5s sword CD → 0.15s.
- [ ] Negative drain (enemy.js:505): respect player i-frames like boss.js:220 gate.
- [ ] kRanged: assign shootInterval from ENEMY_TYPES data (enemy.js:24 vs :713 currently flat 1.8s).
- [ ] Dead hooks: slowTimer (enemy.js:474) wire or remove; tank lastHitTimer stacks never decay (enemy.js:89) → decay; approachTimer/skillCooldown remove if truly dead.
- [ ] Bomb friendly-fire (effects.js:338 is Task C's file): C will stop bombs feeding fraction splits + prime combo via a per-enemy flag; B implements the enemy-side check (fraction die()/prime combo advance must ignore bombs) — read effects.js after C's change or coordinate via plan spec: flag name `e.hitByBomb` or check damage source param.
- [ ] wave.test.js: replace vacuous test (wave.test.js:32-43 asserts only state.wave===5, would pass with spawnBoss deleted) with real boss lifecycle: spawn → phase → death → reward → wave clear.
- [ ] boss.test.js: cover UNDEFINED lock-escape, wave-10 drain gate, wave-20 zones, split reward-once, boss death sequence.
- [ ] Stress-sims: run repeated headless combat sims (throwaway scripts in /tmp/opencode/nz-audit/) per enemy type + each boss until reliable; record results in report.

## Task C — SWORD + PLAYER FEEL (Missions 3, 4-player, 5-phasing) — files: js/katana-player.js, js/effects.js, js/camera.js, js/__tests__/combat.test.js, player.test.js, input.test.js, draw-state.test.js
- [ ] 3-step sword combo (roadmap-aligned; the "calculated" fix for sword-overpowered: 360° spam → skill-based arcs; keep overall DPS within ±20% of current so Agent 4's sim assumptions hold): step1 = 180° arc toward aim, step2 = reverse 180° arc, step3 = 360° finisher. Damage 14/14/20, hitstop per step 0.03/0.05/0.08, knockback on finisher, input buffering 0.3s (existing), combo resets on miss or 0.8s timeout, 0.5s cooldown after finisher. Aim direction must MATTER (arc faces aim). Document final DPS math.
- [ ] SlashTrail must trace the swing arc over its duration (currently static crescent katana-player.js:602-637) — animated sweep, fade, additive-ish glow. Swing anticipation: 0.08s windup (aim lock, slight scale) before active frames.
- [ ] Hit sparks scale with damage; kills get a bigger burst + slight extra shake (enemy.js:241 shake is Task B's file — C can only affect via camera.js/effects.js; coordinate: C improves camera shake response, B may adjust enemy.js:241 min cap).
- [ ] Counter window fix (katana-player.js:141-144): nearEnemyDuringDash cleared at dash end (0.12s) while window lasts 1.2s → RMB counter dead ~1.08s. Clear at 1.2s. LMB counter teleport (katana-player.js:291-298): add distance cap (≈260px) — no yanking into bosses.
- [ ] Counter scale 3.5→0.75 (from Task A spec).
- [ ] Regen dt-fix (katana-player.js:168): constant 0.02 HP/frame → dt-normalized (≈1.2 HP/s at 60Hz), and must NOT tick during hitstop/slow-mo.
- [ ] Hitbox grows with value (katana-player.js:179): cap value contribution to hitbox radius.
- [ ] i-phasing extension (Mission 5): phasing must also pass through enemy projectiles (enemy-projectile.js:28 is Task A's file — A implements the check per C's spec: same pattern as enemy.js:753/655), BombProjectile contact (effects.js:315), BlackHoleZone (effects.js:396).
- [ ] Bomb friendly-fire: effects.js:338 → bombs keep damaging enemies BUT must not trigger fraction split chain nor advance prime combo (per-enemy guard; enemy-side check implemented by B).
- [ ] Z-hop grounding (Mission 4): shadow ellipse under player scaled by z, dust puffs on jump/land, landing pop. No sound (Task D adds SFX).
- [ ] Dash: ghost trail polish (katana-player.js:185), small camera kick on dash start (camera.js), hitstop only first-contact (already), dmgBuff applies to dash damage (main.js:350 is Task D's file — D fixes; C notes).
- [ ] Hurt feedback (player takeDamage katana-player.js:440-473): small hitstop + camera shake + red vignette flash (draw in katana-player.js or effects.js; keep i-frame blink :542).
- [ ] Camera: gun recoil kick + sword hit kick (camera.js:35-40 currently nothing kicks).
- [ ] Perf: FloatingText ctor scans all live texts (effects.js:183) → cheap slot or small cap; optional shadowBlur reduction if measurable.
- [ ] Effects inventory polish: particles sized/colored consistently with new hits (read agent3-vfx.md §particle inventory).
- [ ] Update combat/player/input/draw-state tests for combo, counter, regen, phasing.

## Task D — FLOW / UI / AUDIO / HAZARDS (Missions 4-UI, 7-flow) — files: js/main.js, js/ui.js, js/audio.js, js/hazards.js, index.html, js/__tests__/loop.test.js, ui.test.js, audio.test.js, lifecycle.test.js
- [ ] GAME-OVER FLOW (top priority): import showEpilogue (ui.js:226) in main.js; call on death (main.js:188) and on wave-25 win; gameLoop freeze at main.js:521 must not block epilogue rendering/animation (update world=false but keep drawing + restart button); remove the always-`hidden` at main.js:905-906; wire restart button. Add state.epilogueShown (declare in state.js via Task E) to prevent double-call.
- [ ] initGame privacy-mode crash (main.js:103 unguarded localStorage.getItem) → guard like main.js:17/:141.
- [ ] Wave-end drain order: move wave-clear check (main.js:243) to AFTER _spawnQueue drain (main.js:254).
- [ ] HUD: in-run wave + score + kills display (ui.js:55-79 area; read agent3-vfx.md HUD notes) — minimal, on-theme.
- [ ] Death sequence: slow-mo + screen flash + sound, then epilogue (coordinate with C's takeDamage feel).
- [ ] Audio (Mission 5 SFX): hurt/jump/pickup/powerup/death SFX; wire playHitConfirm (audio.js:102 dead code); boss music crossfade (audio.js:178-184); volume control: master gain + UI slider + localStorage persistence; replace duplicate mp3 (file cleanup — verify index.html reference).
- [ ] Hazards telegraphs (Mission 4): hazards.js:51 pillar ring, :115 grid cells (alpha 0.02 → readable), :137 gravity wells — add visible warning phase before damage; boss zone telegraphs are in boss.js (Task B).
- [ ] Particle cap (main.js:259): hard cap (~800) with priority (player/combat particles survive; ambient culled first).
- [ ] Gradient churn (main.js:493-498/:512-518): cache radial gradients (size-bucketed) instead of per-frame createRadialGradient.
- [ ] Dash damage applies dmgBuff (main.js:350).
- [ ] Endless mode (roadmap claims it; main.js:102/706): after wave-25 win, epilogue shows "Continue Endless"; endless = continue waves 26+ (spawner keeps scaling via wave-based inflation; boss every 5 waves optional — minimal viable: waves 26+ normal composition). Must be OFF by default in normal flow (gameMode used consistently).
- [ ] Tests: loop.test.js must now assert game-over shows epilogue + restart works; ui.test.js HUD/volume; audio.test.js real branch coverage (fix vacuous smokes audio.test.js:25-46); lifecycle.test.js stays green.
- [ ] Do NOT break main.js exports initGame/update/state (headless harness) and keep gameLoop registered once.

## Task E — INTEGRITY + VERIFICATION (Missions 5, 7) — files: js/state.js, js/canvas.js, data/characters.js, data/keys.js, data/lore.js, docs/game-roadmap.md, js/__tests__/state.test.js, data.test.js, pickup.test.js, qa-regression.test.js, NEW js/__tests__/playtest.test.js
- [ ] Declare any new state keys other tasks need (state.epilogueShown, state.endless, any Task B/C/D additions) in state.js with defaults + comments.
- [ ] Port the proven headless playthrough harness (/tmp/opencode/nz-audit/playtest.test.js) to js/__tests__/playtest.test.js with repo-relative imports; it runs initGame/update from main.js (no ctx needed, seeded rng, mocked localStorage).
- [ ] Extend playtest.test.js into the FULL Mission-7 verification: complete playthrough waves 1→26+ hitting all 5 bosses; assert: zero throws over ≥300k frames, no NaN in state, game-over reachable on death (after Task D) and epilogue on wave-25 win, wave progression, rewards granted (score, drops, achievements), pickups collected, determinism (same seed → same run), each boss's unique mechanic exercised (UNDEFINED lock-escape, subtractor drain, split, zones, adder summons).
- [ ] Fix vacuous tests: state.test.js:67-72 (zero-assertion localStorage), pickup.test.js:29-52 (never draws / re-implements math instead of real collection), enemy.test.js anomaly (enemy.test.js is Task B's — if it's still vacuous after B's work, E flags; E may NOT edit it).
- [ ] Coverage adds (E may TEST any file read-only; behavior changes must be done by the owning agent): Clone instantiation, absorbMult behavior, elite rule (enemy-utils — read-only test), daily-seed determinism, hazards behavior via update loop (hazards.js is Task D's file — E tests behavior only).
- [ ] Skills table final pass (Mission 5): confirm every data/characters.js skill has behavior + test; document gaps in report (code changes only via owning agents).
- [ ] data.test.js: update SHAKE_MAP test if lore.js changes; keep ENEMY_TYPES contract test.
- [ ] docs/game-roadmap.md: reconcile stale claims (endless mode, dash key binding, sword combo) with final implementation.
- [ ] Final integrity sweep: unguarded storage reads (main.js:103 is Task D's — verify gone), dead code/duplicate systems inventory, per-frame allocation hot spots (report-only).
- [ ] Cleanup: remove any leftover throwaway scripts in the repo (never leave scratch files).

## Validation pipeline (orchestrator, after all tasks)
1. `node build.js` clean.
2. `npx vitest run` — all green, 0 skips (target: >260 tests incl. playtest harness).
3. Headless full playthrough via playtest.test.js — the Mission 7 gate.
4. Static re-verification of every cross-cutting critical (#1-#7 above) via grep.
5. Balance spot-check: recompute TTK/DPS table with final values vs Agent 4 targets.
6. Integration fix wave for cross-file breakages reported by agents.
7. Report closure: full change summary vs the 7 missions; parked decisions; nothing committed.

## Interfaces
- _spawnQueue contract unchanged; drain at main.js:254-256 (moved check only).
- state.aimAngle unchanged (handleAction).
- New: state.epilogueShown, state.endless (declared by E).
- Counter value 0.75 (A specs → C implements); boss HP/damage formulas (A specs → B implements); phasing projectile check (C specs → A implements); bomb flag (C specs → B implements); dash dmgBuff (C notes → D fixes).
