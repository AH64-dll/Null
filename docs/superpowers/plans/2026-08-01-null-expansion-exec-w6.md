# NULL — Expansion Execution Wave 6: Deep Polish (2026-08-03)

Source: docs/superpowers/plans/2026-08-01-null-expansion-ideas.md PART IX (Arithmetic
Feedback Lane) + §XII Wave 6. Baseline: 836/836 tests, 31 files, build clean
(W5 closed: bosses + endless + browser rng-shadow fix). NOTHING may be committed.

## Scope
Seven polish items, all visual/feel, all RNG-free and deterministic:
A2 absorb running sum · C2 finisher whiteout · A3 boss fraction HP · A4 prime-factor
finisher bursts · U5 telegraph countdown digits · X1 juice budget extension ·
X2 high-contrast mode · X3 auto-fire/hold-sword.

## Ground rules (all agents)
- NEVER hand-edit js/game.js — edit sources, run `node build.js` (duplicate top-level
  declaration guard is ACTIVE — no name clashes). Verify with `node --check js/game.js`.
- dt convention `*dt*60`. RNG = rng() only; Math.random() draw-time only. NEW W6 visuals
  must be RNG-FREE (pure draw, fixed timers, wave/state-derived) — determinism is sacred.
- state.js = module contract. OWNER: Task D. No other task edits state.js — use module-
  private state (precedent: `_fibCluster` in main.js) or read existing keys.
- One file = one agent (ownership table below). Breakage in another agent's file →
  report it, don't edit.
- Every new draw must leave the ctx balanced (wrapCtxDepth or paired save/restore) and
  be draw-state tested like the existing primitives.
- accessibilityMode (state.accessibilityMode) must gate ALL new juice: counts, freezes,
  shakes, flashes. High-contrast (new key) is a SEPARATE toggle.
- Stateful fakes/vi.mock factories: add any new audio/DOM imports to the mock lists.

## Ownership
- Task A: js/effects.js, js/__tests__/draw-state.test.js, projectile-effects.test.js
- Task B: js/boss.js, js/hazards.js, js/__tests__/boss.test.js, hazards.test.js
- Task C: js/katana-player.js, js/enemy-utils.js, js/__tests__/player.test.js, enemy-utils.test.js
- Task D: js/state.js, js/ui.js, js/camera.js, index.html, js/__tests__/state.test.js, ui.test.js
- Task E: js/main.js, js/__tests__/playtest.test.js, qa-regression.test.js, setup.js if needed

## Task A — VFX primitives (effects.js)
Export (draw-only, draw-balanced, accessibility-scaled, RNG-free):
1. `RunningSum(x, y, t, total)` — the A2 absorb running-sum line: renders `+3 +7 +12 → 22`
   — caller passes the segment list; keep a simple `{segments, t}` contract (t = age s,
   fades after ~0.8s). See Task E contract for who computes segments.
2. `CommitFlash(x, y, t)` — gold commit-flash burst when the running sum commits (pure
   fixed-arc particles, count ×0.4 under accessibilityMode, rng-free — use index math).
3. `WhiteoutWipe(x, y, t, maxT)` — C2: white radial wipe outward from a point
   (expanding filled circle fading at the edge; ~0.25s; accessibilityMode → thinner/
   faster alpha). Pure function of t — no rng.
4. `PrimeFactorBurst(x, y, factors, color, t)` — A4: composite `12 = 2·2·3` text line
   (reuse FloatingText style); prime → digit burst (reuse NumberCascade or a fixed small
   digit shower). Bounded particle count, accessibility-scaled, rng-free.
Tests (draw-state.test.js / projectile-effects.test.js): each primitive leaves the ctx
balanced at t extremes, alpha/scale bounds, accessibility count scaling, no rng consumed.

## Task B — Boss fraction HP (A3) + telegraph countdown digits (U5)
1. A3 in js/boss.js: the boss HP bar area (~:1050) gains a `hp/max` fraction readout
   (`200/500`) above the bar; on PHASE CHANGE (P1→P2 at 50%, ~:354) the fraction
   SIMPLIFIES via gcd (200/500 → 2/5) with a brief gold flash (per-boss timer, rng-free).
   Ungcd'd display returns to unsimplified? NO — spec: simplifies ON phase change and
   stays simplified. Draw-balanced, respects textScale.
2. U5 countdown digits — "3 2 1" as numerals, not bars:
   - boss.js: ∫ ACCUMULATOR's zone-detonate telegraph (zones fill black ~0.5s) draws the
     ceiling of remaining seconds as a numeral in each zone; π TRANSCENDENTAL's ring
     spawn telegraph same treatment (ring center/edge); % REMAINDER already shows digits.
   - hazards.js: the grid/pillar/arena-shrink telegraphs show countdown numerals.
   All ceil(remaining)-based, rng-free, draw-balanced, accessibilityMode-aware.
Tests: fraction gcd cases (phase-change simplification), gold flash timer, countdown
digits per telegraph (boss.test.js, hazards.test.js).

## Task C — finisherKill hook (katana-player.js) + factorize (enemy-utils.js)
1. `factorize(n)` in enemy-utils.js: pure function → prime factorization as an array
   (12 → [2,2,3], prime → [n], 1 → [1], 0 → [0]). Exported + unit tests (bounds, primes,
   composites, negative).
2. katana-player.js: at the step-3 finisher HIT site (~:487-510), when the step-3 hit
   kills an enemy, emit `hooks.emit('finisherKill', { enemy, dmg })` — the enemy carries
   enough for factorize (use `enemy.value` when ≥ 2, else enemy's original value; if the
   value is < 2 use 2 for display). Emit AFTER the kill resolves (enemy.dead true).
   Deterministic, no rng. Do NOT wire consumers (Task E owns listeners).
Tests: factorize unit tests; finisherKill emits exactly once per step-3 kill with
correct payload; no emit on step-1/2 kills; no emit when the enemy survives.

## Task D — highContrast key + UI + juice budget audit (X1/X2)
1. state.js: declare `highContrast: false` with contract comment (E wires the toggle +
   initGame reset). Also document `accessibilityMode` in the same block if uncommented.
2. ui.js: high-contrast checkbox in the options DOM (id `high-contrast-toggle`, mirror
   accessibility-toggle markup in index.html); read state.highContrast in HUD draws where
   it matters (boss fraction text, combo, floating text colors — thicker/brighter).
3. camera.js: verify zoomHold kill-cam + shake respect accessibilityMode; gate if not.
4. AUDIT (read-only on main.js/effects.js/enemy.js/boss.js/hazards.js — REPORT gaps, edit
   only D-owned files): every W1-W5 juice site — hitstop (main.js ~1151), screenShake,
   flashAlpha, zoomHold, NumberCascade count (effects.js:74 — already gated), kill-cam,
   W5 zoomHold on boss defeat, zone detonate flash — under accessibilityMode. Fix in
   D-owned files only; report main.js gaps to Task E (the report is the contract).
5. boss.js + hazards.js + effects.js new W6 draws read state.highContrast (cross-file
   READ is allowed — B and A apply it; D documents the key so they know).
Tests: state.test.js (highContrast default false), ui.test.js (toggle exists, DOM id),
camera.test.js if present (accessibility gates), audit report in the task report.

## Task E — Integration + auto-fire (X3) + final gate
1. A2 wiring in main.js: at the absorb sites (~:880-900 — `state.player.value += …`)
   accumulate a module-private pending-sum + segment list (per-commit window: ~0.8s idle
   OR a sword swing commits it). Commit → `CommitFlash` at the player + `RunningSum`
   line above the player (`+3 +7 +12 → 22`), then reset. No rng. initGame resets.
2. finisherKill listeners (main.js): on the hook — spawn `WhiteoutWipe` at the enemy
   (and 0.12s hitstop freeze — respect accessibilityMode: skip the freeze, keep the wipe
   scaled) + `PrimeFactorBurst` at the enemy using `factorize(enemy.value)` (import from
   enemy-utils.js) with the finisher gold color. Deterministic.
3. highContrast wiring: read the toggle on load (initGame) + a change listener (mirror
   accessibility-toggle at main.js:1481); reset in initGame.
4. X3 AUTO-FIRE: hold the sword key/mouse to keep swinging — each frame, if ANY
   keyBindings.sword key is held (window.keys — VERIFY mouse buttons are tracked as held
   keys; add mousedown/mouseup tracking if missing) and the player's swing can start,
   call `state.player.swingSword(state.aimAngle)` (the existing cooldown/buffer path at
   katana-player.js:427-431 handles timing — auto-fire is just "call while held"). Ensure
   specials (q/f) are NOT auto-fired (swingSword must not trigger executeCounter from the
   auto-fire path — check the special gating ~:425 and report/fix within main.js + report
   if katana-player.js needs a change). No rng. Blur resets keys (existing).
5. Playtest: extend the soak — auto-fire held through waves (assert kills still land),
   finisher whiteout + prime-burst sightings (spawn side effects), running-sum commit
   once, highContrast toggle does not perturb determinism (identical seeds, both modes),
   qa-regression green.
6. FINAL GATE: build clean + `node --check` + full suite ≥ 860, 0 skips, normal AND
   `--sequence.shuffle` ×2 green + static greps (exports, hook, toggle ids).

## Contracts
- effects.js exports RunningSum/CommitFlash/WhiteoutWipe/PrimeFactorBurst (A) ← E calls.
- finisherKill hook payload {enemy, dmg} (C emits from katana-player.js) ← E listens.
- factorize (C, enemy-utils.js) ← E imports for the burst.
- state.highContrast (D declares) → E wires + resets; B/A/D read in draw code.
- accessibilityMode gates all new juice (A builds it in; D audits; E wires main.js gaps).

## Validation (orchestrator)
1. build clean + node --check. 2. Full suite ≥ 860, 0 skips, normal + shuffled ×2.
3. Static grep: 4 exports, finisherKill, factorize, highContrast toggle id, auto-fire
   held-key branch. 4. Determinism soak (identical seeds with/without highContrast).
5. Fix loop (cross-file breakage → orchestrator). 6. Nothing committed; report.
