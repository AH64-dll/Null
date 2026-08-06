# NULL Stabilization & Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate the enemy-death rendering glitch (P0 ctx-state leak), fix the sword/combat system, harden the game loop, and audit/polish everything until production-ready.

**Architecture:** Five parallel implementation agents with disjoint file ownership (one file = one agent, zero overlap). Cross-agent contract: `state._spawnQueue` (Task A pushes, Task C drains). All changes land in `js/` sources; `js/game.js` is regenerated once by the orchestrator at validation time.

**Tech Stack:** Vanilla JS ESM sources in `js/`, `node build.js` bundles to `js/game.js` (never hand-edit), vitest + happy-dom in `js/__tests__/`.

## Global Constraints
- NEVER hand-edit `js/game.js` — it is a generated bundle; edit `js/` sources, rebuild with `node build.js`. Do not run `git` commands (other agents are editing in parallel; no commits, no checkout/stash — everything stays in the working tree).
- dt convention: linear `* dt * 60`, exponential `Math.pow(base, dt * 60)`. Never raw per-frame deltas.
- Gameplay randomness uses seeded `rng()`; `Math.random()` is allowed ONLY for draw-time visual jitter.
- `state.js` is the module contract. Runtime scratch fields may be added defensively (`state._x ||= []`) but permanent declarations + contract notes go in `state.js`.
- Test command: `npx vitest run` (currently 195/195 green). Run your own test files after each change; do NOT wait for the full suite to be green if failures are in ANOTHER agent's files mid-flight — report them instead.
- No new dependencies. No npm install. No comments in code unless they explain non-obvious behavior (existing codebase style).
- If a fix breaks an existing test because the test asserted the BUGGY behavior, update the test to assert the correct behavior and note it in your report.

---

### Task A: Enemy-death render stability (THE #1 BUG) — files: `js/enemy.js`, `js/boss.js`, `js/effects.js`, `data/lore.js`

**Files:**
- Modify: `js/enemy.js`, `js/boss.js`, `js/effects.js`, `data/lore.js`
- Test: NEW `js/__tests__/draw-state.test.js`; modify `js/__tests__/enemy.test.js`, `js/__tests__/bugs.test.js`
- **EXCLUSIVE OWNERSHIP** of these files — no other agent touches them.

**Interfaces:**
- Consumes: `state._spawnQueue` (declared defensively — see step 6; Task C drains it in main.js).
- Produces: balanced draw() methods; `state._spawnQueue` pushes from all death-path spawn sites.

- [ ] **Step 1: Fix the P0 ctx leak — dissolve branch must restore.** In `js/enemy.js` `draw()`, the dissolve branch (`if (this.dissolveTimer > 0)` at ~:1031) ends with a bare `return;` (~:1041) that skips the outer `ctx.restore()` at ~:1084 (which balances `ctx.save()` + `ctx.translate(this.x, this.y)` at ~:785-786). Change the `return;` to `ctx.restore(); return;`. Verify: every code path in `draw()` now restores exactly once. Also confirm the inner save/restore pair (globalAlpha + scale) inside the dissolve branch is balanced (it is) and that `ctx.globalAlpha = 1` is set before the outer restore on ALL paths (spawn branch at ~:790 and hitFlash at ~:805 leak alpha — set `ctx.globalAlpha = 1` immediately after both blocks, and inside the dissolve branch after the inner restore).

- [ ] **Step 2: Same alpha/balance audit in `js/boss.js` `draw()`.** The hitFlash branch (~:305) sets `ctx.globalAlpha = 0.7` with no reset — set `ctx.globalAlpha = 1` after it. Verify Boss.draw has no early returns between save and restore. Also in `js/effects.js`, audit every draw() with save/translate for balance (Particle, DigitGlyph, AbsorbParticle, FloatingText, SlashTrail, pickups if present) — fix any unbalanced path.

- [ ] **Step 3: hitstop must not clobber larger values.** `js/enemy.js` `takeDamage` (~:199) `state.hitstop = 0.03` → `state.hitstop = Math.max(state.hitstop || 0, 0.03);`.

- [ ] **Step 4: Expand SHAKE_MAP.** `data/lore.js` (~:65) covers only normal/fast/tank/shooter/splitter. Add sensible values for ALL remaining types in `ENEMY_TYPES` (dasher, explosive, kMelee, kRanged, shield, elite, fraction, negative, imaginary, prime, exponent, infinity, bomber, voidcaller — e.g. 1.5 dasher/kMelee, 2 explosive/bomber, 1.25 the rest, 2.5 prime/infinity). Keep the `|| 1` fallback in enemy.js:240.

- [ ] **Step 5: Draw-time rng() must become Math.random().** `js/enemy.js` ~:987 (anomaly glitch) and `js/boss.js` ~:352-359 (UNDEFINED glitch) call `rng()` inside draw() — replace with `Math.random()` so daily-seed determinism is frame-rate independent.

- [ ] **Step 6: Route ALL death-path spawns through `state._spawnQueue`.** Every place that pushes a spawned enemy into `state.enemies` during combat must instead do `(state._spawnQueue ||= []).push(newEnemy);`. Sites: `js/enemy.js` die() split children (splitter ~:255, infinity ~:270, fraction ~:283, recursive ~:293), `js/enemy.js` useSkills 'normal' fodder (~:766), `js/boss.js` summon minions (~:204), `js/boss.js` split copies (~:232). Direct `state.enemies.push` from wave-spawn (main.js spawnEnemy) stays as-is (it runs outside the filter). **Defensive `||=` is required — Task C may not have landed `state.js`'s declaration yet.**

- [ ] **Step 7: Skill/fodder spawn cap.** `js/enemy.js` useSkills (~:755-769): only spawn if `state.enemies.length < 80` (use the existing `MAX_ENEMIES_HARD_CAP` constant from `js/enemy-utils.js` — import if needed, verify what exists).

- [ ] **Step 8: Boss split polish + nameplate.** `js/boss.js` split path (~:88-93): play a kill-style sound/particles (use the module's existing playKill/effects imports — check what boss.js already imports from audio.js/effects.js), and ensure `hideBossNameplate()` is called once all split copies are dead (guard: only when no other boss remains alive in state.enemies; follow the existing pattern boss.js already uses at ~:250 — do not introduce circular imports; if ui.js import is risky, trigger via the same mechanism boss.js already uses).

- [ ] **Step 9: Minimal hitstun.** In `js/enemy.js` update(), gate MOVEMENT (the x/y displacement lines only — not timers/attacks/animations) on `this.hitFlash <= 0`. Existing visual hitFlash (0.5 alpha, ~0.12s) already exists; this just freezes motion during it. Update `enemy.test.js` if any movement test asserts motion during hitFlash.

- [ ] **Step 10: Write `js/__tests__/draw-state.test.js`** — THE regression test that catches the #1 bug. Build a stateful fake ctx (like the pattern in combat.test.js but with REAL state): `save()` increments a depth counter and records {translateX, translateY, globalAlpha, scaleX, scaleY} on a stack; `restore()` pops; `translate/scale/globalAlpha` mutate the current top; other methods (`arc`, `fillRect`, `beginPath`, `fill`, `stroke`, `createRadialGradient` returning a stub with addColorStop) are no-ops. Import the REAL `Enemy` (mock `../canvas.js` to export this fake ctx via `vi.mock`, and mock `../audio.js` — check how existing tests do it, e.g. combat.test.js's vi.mock of '../canvas.js'). Tests:
  a. Drawing a NON-dissolving enemy: depth returns to pre-draw value, translate resets.
  b. Drawing a DISSOLVING enemy (dissolveTimer = 0.2): depth returns to pre-draw value (this fails today — the P0 bug).
  c. A spawning enemy (spawnTimer = 0.15) and a hitFlash enemy leave globalAlpha at its pre-draw value (1).
  d. Full kill simulation: spawn a real Enemy, call `takeDamage(9999, {value: 5, x:0, y:0})`, then run its draw() for 25 consecutive frames with dissolveTimer decaying via update() — assert stack depth returns to 0 and transform is identity after each frame.
  e. Boss draw() balance (same depth/alpha assertions) — import real Boss.
  f. `takeDamage` never reduces an existing larger `state.hitstop` (set 0.15, chip hit → stays 0.15).
  g. `die()` children land in `state._spawnQueue` (not directly in state.enemies).
- [ ] **Step 11: Run your tests + full suite.** `npx vitest run`. Fix any breakage in YOUR files (enemy.test.js, bugs.test.js, draw-state.test.js). If failures are in other agents' files, note them in the report and move on.

**Report:** status, each fix with file:line, test results (your files + full-suite failures attributable to others), concerns.

---

### Task B: Combat & input correctness (sword system) — files: `js/katana-player.js`, `data/keys.js`

**Files:**
- Modify: `js/katana-player.js`, `data/keys.js`
- Test: modify `js/__tests__/combat.test.js`, `js/__tests__/player.test.js`, `js/__tests__/wasd.test.js`; NEW `js/__tests__/input.test.js`
- **EXCLUSIVE OWNERSHIP** of these files. Do NOT touch `js/main.js` (Task C owns it) — if a fix needs main.js, note the interface in your report.

**Interfaces:**
- Consumes: existing `swingSword(angle)` / `shootPistol(angle)` methods (main.js's handleAction, Task C, will call them with `state.aimAngle`).
- Produces: input buffering inside katana-player (self-contained, no main.js changes needed).

- [ ] **Step 1: Fix the sword binding.** `data/keys.js:8`: `sword: ['mouse2']` → `sword: ['mouse3', 'mouse2']` (right-click primary, middle-click back-compat; main.js maps `e.button===2` → `'mouse3'`).

- [ ] **Step 2: Remove the dead import.** `js/katana-player.js:8` imports `playCounter` which audio.js does not export — remove it from the import list (verify it's unused in the file; if it IS used, that's a latent ReferenceError — remove the usage too, or route to `playCounterStinger`).

- [ ] **Step 3: Fix 100% jump i-frames.** `js/katana-player.js:119` refreshes `this.invincible = Math.max(this.invincible, KatanaPlayer.JUMP_IFRAME)` every airborne frame — DELETE that line (jump() already sets JUMP_IFRAME once at ~:423). Update `combat.test.js:52-60` (the false-green i-frame test that never calls update()) to actually exercise: after jump + update frames, invincible decays to 0 while airborne.

- [ ] **Step 4: Counter must not execute on corpses.** In `executeCounter` (`js/katana-player.js` ~:278-327): early-return if `target` is dead/dissolving (`target.dead`). In the counter-trigger branch of `swingSword` (~:257-277): only enter the counter branch when `nearEnemyDuringDash && !nearEnemyDuringDash.dead` (main.js sets this during dash contact; it may point at a corpse killed mid-dash). This kills the corpse-teleport / free-combo / double-killCounter exploit.

- [ ] **Step 5: Counter respects multipliers.** In `executeCounter` (~:296), apply the same `mult` (dmgBuff ×2 / doubleDmg ×2) as pistol (:229) and sword (:262) — compute it the same way (copy the pattern from swingSword, including `effectiveValue`).

- [ ] **Step 6: Single hit sound per sword hit.** `js/katana-player.js` swingSword (~:265) plays a hit sound per enemy AND enemy.takeDamage also plays one — remove the per-enemy sound in swingSword (rely on takeDamage's), keeping playSlash for the swing itself. Check the return value of takeDamage and use it (if it returns false / blocked, skip killCounter increments too if applicable).

- [ ] **Step 7: Input buffer for sword.** In `swingSword`: if on cooldown (`this.swordCooldown > 0`), store `this.bufferedSword = { angle }` and return false. In `update()`: if `this.bufferedSword && this.swordCooldown <= 0`, clear it and swing at the buffered angle (call the same code path as swingSword — refactor the swing body into a private `_doSwing(angle)` if cleaner). Buffer expires after 0.3s (timestamp check) to avoid stale swings.

- [ ] **Step 8: Write tests.** In `js/__tests__/input.test.js` (new): dispatch `mousedown` `{button: 2}` on the #gameCanvas element (main.js registers the listener — import main.js like ui.test.js does; ensure setup.js DOM exists) → assert swing occurs (attackDuration > 0 or swordCooldown set); `{button: 1}` → swing too; right-click during cooldown → buffered (assert bufferedSword set). Also: rebind sword to a keyboard key via window.keyBindings, dispatch keydown → assert swing fires (NOTE: this requires Task C's handleAction sword/gun case — if it fails, write the test marked `.todo`/skip with a note, and re-enable in final validation; do NOT edit main.js). In combat.test.js: corpse-counter guard (dash-kill a kMelee enemy, then swing → no teleport, no combo gain, killCounter not double-incremented); counter with dmgBuff deals ×2 (mock state.player.dmgBuff or set the buff then assert damage); single playHit (spy on audio.js playHit — check how audio.test.js mocks it).

- [ ] **Step 9: Run your tests + full suite.** Same contract as Task A Step 11.

**Report:** status, each fix with file:line, test results, concerns.

---

### Task C: Game-loop hardening & entity lifecycle — files: `js/main.js`, `js/camera.js`, `js/canvas.js`, `js/state.js`

**Files:**
- Modify: `js/main.js`, `js/camera.js`, `js/canvas.js`, `js/state.js`
- Test: NEW `js/__tests__/lifecycle.test.js`; modify `js/__tests__/loop.test.js`, `js/__tests__/regression.test.js`
- **EXCLUSIVE OWNERSHIP** of these files. Do NOT touch `js/enemy.js`, `js/boss.js`, `js/effects.js`, `js/katana-player.js`, `data/keys.js`, `js/audio.js`, `js/ui.js`.

**Interfaces:**
- Consumes: `state._spawnQueue` pushes (Task A) — you drain it; `swingSword`/`shootPistol` methods on player (Task B) — you call them from handleAction; `state.aimAngle` — you declare it in state.js and maintain it.
- Produces: `state.aimAngle` (radians, world coords), drained `_spawnQueue`, exception-safe frame loop, depth-flushed ctx.

- [ ] **Step 1: Declare scratch fields in `js/state.js`.** Add `aimAngle: 0` and `_spawnQueue: []` (with a short comment noting `_spawnQueue` is drained once per frame after the enemies filter — internal, not part of the public contract).

- [ ] **Step 2: Fix dropped spawns — the wave-15 soft-lock.** `js/main.js` update (~:239): the enemies filter must not lose entities pushed during callbacks. Keep the filter as-is (Task A redirects pushes to `state._spawnQueue`), then drain immediately after:
```js
state.enemies = state.enemies.filter(e => {
  const alive = e.update(dt);
  return alive && (!e.dead || e.dissolveTimer > 0);
});
if (state._spawnQueue.length > 0) {
  state.enemies.push(...state._spawnQueue);
  state._spawnQueue.length = 0;
}
```

- [ ] **Step 3: Snapshot combat loops.** `js/main.js` combo-50 AoE (~:198) and dash contact (~:331): `for (const e of [...state.enemies])` (swingSword already snapshots). This prevents same-frame chain kills on freshly-spawned children. Also check `js/effects.js` BombProjectile.explode — NOT your file; note it in your report if it still iterates live (Task A was told, but verify with a grep of `for (const` in effects.js at the end and report).

- [ ] **Step 4: Exception-safe gameLoop.** `js/main.js` gameLoop (~:461-568): wrap the whole body in try/catch, move `requestAnimationFrame(gameLoop)` into a `finally`, and on catch also defensively reset ctx state (filter/globalAlpha) and log `console.error('frame error', e)`. Remove the trailing rAF line (now in finally). Keep dt/hitstop logic identical.

- [ ] **Step 5: Depth-flushed canvas (belt-and-braces for the P0 leak).** In `js/canvas.js`, after acquiring the ctx, wrap `save`/`restore` with a depth counter on the ctx object (e.g. `ctx.__nzDepth`), and export a helper `flushCtxDepth(ctx)` that calls `ctx.restore()` in a while-loop until `ctx.__nzDepth === 0` (restore on an empty stack is a spec no-op — safe). If canvas.js doesn't currently export anything usable, add the minimal export and keep the bundle-friendly no-`export` style if needed (check build.js rules). Call `flushCtxDepth(ctx)` at the END of the frame in gameLoop's finally (after drawScreenUI), so even a future entity leak can never accumulate. Verify no existing draw code relies on depth persisting across frames.

- [ ] **Step 6: Wave-clear must ignore corpses.** `js/main.js` (~:232): `state.enemies.length === 0` → `!state.enemies.some(e => !e.dead)` (dissolving corpses no longer delay wave end).

- [ ] **Step 7: Remove dead branch.** `js/main.js` ~:343-347 — the `state.gameOver` branch inside update() is unreachable (update is gated by `!state.gameOver` at ~:511) — remove it.

- [ ] **Step 8: Guard localStorage.** `js/main.js:16` (module-scope `nz_keys_v2` — a corrupt value or privacy-mode throw kills the whole script): wrap in try/catch, fall back to `window.keyBindings = structuredClone(DEFAULT_KEYS)` (check existing fallback pattern at ~:70-84 and reuse). `js/main.js:135` (`nz_fragments`): same try/catch fallback.

- [ ] **Step 9: Clamp textScale.** `js/main.js` (~:705): `state.textScale = Number.isFinite(raw) ? Math.min(2, Math.max(0.8, raw)) : 1;`.

- [ ] **Step 10: Mouse mapping + aim.** `js/main.js` mousemove/mousedown (~:623-645): scale client coords by `(clientX - rect.left) * (W / rect.width)` and `(clientY - rect.top) * (H / rect.height)` (canvas is CSS-scaled). Compute `state.aimAngle = Math.atan2(my - state.player.y, mx - state.player.x)` in world coords (this fixes aim distortion under camera zoom). Keep `e.preventDefault()` for `e.button >= 1` on mousedown (stops middle-click autoscroll) — right-click contextmenu prevention already exists.

- [ ] **Step 11: handleAction sword/gun.** `js/main.js` handleAction (~:578-584): add cases `'sword'` → `state.player.swingSword(state.aimAngle)` and `'gun'` → `state.player.shootPistol(state.aimAngle)` (mirroring the mouse handler's calls).

- [ ] **Step 12: Blur clears keys.** Near `js/main.js` keyup handler (~:612): add `window.addEventListener('blur', () => { window.keys = {}; });` (module scope, once).

- [ ] **Step 13: Key-capture hygiene.** `js/main.js` startKeyCapture (~:764-792): do not capture `Escape` (it should cancel the capture instead — check if a cancel path exists; if not, Escape closes the panel without binding) and block capturing the pause key `p`. On duplicate binding (key already bound to another action), warn via console and keep the original.

- [ ] **Step 14: Write `js/__tests__/lifecycle.test.js`.** Key tests:
  a. **Split-through-filter**: real Boss (import + mock audio/canvas like boss.test.js) at ≤50% hp inside a REAL filter callback (replicate main.js's exact filter line with the drain) → both copies survive (enemies.length 2, no soft-lock), bossActive clears.
  b. Minion/fodder spawn through filter survives.
  c. Combo-50 AoE with a splitter enemy mid-dissolve: children spawned via `_spawnQueue` are NOT hit by the same-frame AoE (snapshot semantics).
  d. gameLoop throw → rAF rescheduled (stub requestAnimationFrame to collect callbacks, inject a throwing draw via vi.spyOn on a draw dependency, assert rAF called again).
  e. flushCtxDepth: after a leaked save (simulate by calling ctx.save() directly N times), flush restores depth to 0.
  f. Wave-clear ignores corpses: dead+dissolving enemy in array → endWave fires.
  g. localStorage throw at module import — cover via the module-scope guard: mock localStorage.getItem to throw, import main.js fresh (vi.resetModules) → no throw, defaults used.
  h. textScale clamp: set localStorage `nz_textScale` to `"1e999"` → state.textScale === 1 (or 2 clamp).
  i. handleAction sword/gun: set window.keyBindings sword → ['x'], dispatch keydown 'x' → player.swingSword called (spy).
  j. Mouse scaling: dispatch mousemove/mousedown with rect scaled → state.aimAngle matches world-angle expectation.
  k. Blur: set window.keys = {d: true}, dispatch window blur → keys cleared.
  l. Escape in key-capture: start capture, dispatch Escape → panel closed, no binding added.
- [ ] **Step 15: Run your tests + full suite.** Same contract as Task A Step 11.

**Report:** status, each fix with file:line, test results, concerns.

---

### Task D: Audio & UI robustness — files: `js/audio.js`, `js/ui.js`, `data/characters.js`

**Files:**
- Modify: `js/audio.js`, `js/ui.js`, `data/characters.js`
- Test: modify `js/__tests__/audio.test.js`, `js/__tests__/ui.test.js`
- **EXCLUSIVE OWNERSHIP** of these files.

- [ ] **Step 1: Pause must stop music.** `js/audio.js` suspendAudio/resumeAudio (~:11-21) only touch the WebAudio context; the `MUSIC` HTMLAudioElement tracks (~:123-127) keep playing. In suspendAudio: also `MUSIC.track1.pause()` / `MUSIC.track2.pause()` and set an internal `audioSuspended = true` flag; in resumeAudio: `audioSuspended = false` and replay the current track. In playTone (~:25-27): early-return when `audioSuspended` (prevents the auto-`resume()` from un-suspending during pause). Guard the setTimeout chains (playKill ~:62 etc.) — check that a stale timeout can't call playTone while suspended (the audioSuspended flag covers it).

- [ ] **Step 2: Guard initAudio.** `js/audio.js` initAudio (~:6-9): wrap `new AudioContext()` in try/catch → on failure set `audioSuspended = true`-style disabled state and return gracefully (BEGIN/restart must not throw).

- [ ] **Step 3: Guard localStorage in ui.js.** ~:123, ~:137, ~:173: wrap the reads in try/catch with safe fallbacks (match the pattern elsewhere in the codebase).

- [ ] **Step 4: Guard data/characters.js:20** — `allFragments` check: try/catch with `[]` fallback.

- [ ] **Step 5: Tests.** audio.test.js: suspendAudio pauses the music elements (assert `.pause()` called on the mock Audio elements — check how audio.test.js mocks Audio/HTMLAudioElement); playTone is a no-op while suspended; initAudio with `new AudioContext` throwing → no exception propagates. ui.test.js: localStorage.getItem throwing → HUD/panel code still works with defaults.

- [ ] **Step 6: Run your tests + full suite.** Same contract as Task A Step 11.

**Report:** status, each fix with file:line, test results, concerns.

---

### Task E: QA regression tests & hygiene — NEW test file + deletions only

**Files:**
- Delete: `js/__tests__/repro.tmp.test.js` (leftover debug test), any stray `scratch-*.mjs` / `scratch-*/` files in the repo root (VERIFY with `ls` and `git status` first — only remove clearly-debug trash; if a scratch file is tracked and looks intentional, leave it and report)
- Create: `js/__tests__/qa-regression.test.js`
- **You may NOT edit any production `js/` source file, nor any existing test file owned by Tasks A-D** (bugs.test.js, enemy.test.js, draw-state.test.js, combat.test.js, player.test.js, wasd.test.js, input.test.js, loop.test.js, regression.test.js, lifecycle.test.js, audio.test.js, ui.test.js). If you need a behavior assertion that belongs there, note it for the orchestrator.

**Interfaces:**
- Consumes: whatever Tasks A-D produce. Your tests target the FINAL spec; if they fail because another agent hasn't landed yet, re-run at the end (Task E is dispatched last and should re-run its suite after the others report).

- [ ] **Step 1: Verify the deletions** (repro.tmp.test.js + scratch files). Confirm the suite runs without repro.tmp.test.js.

- [ ] **Step 2: Write `js/__tests__/qa-regression.test.js`:**
  a. **AbsorbParticle dt independence**: simulate 60 frames at dt=1 and 144 frames at dt=1/60 (or equivalent total-time equality) → total displacement equal within tolerance (this is the bug at effects.js:76-77; it may already be fixed by Task A — assert the CORRECT behavior: dt-normalized).
  b. **Kill feedback budget**: after a kill, particles added ≤ budget (bounded), floating texts ≤ budget — even after Task A's changes.
  c. **Nameplate after split copies die**: end-to-end — real Boss split through the filter (replicate main.js's filter + drain), let copies die → hideBossNameplate effect (state-level assertion via ui.js guard logic or spy).
  d. **DOM id audit**: parse `index.html` for all `id="..."` and assert every `getElementById` call across `js/` sources resolves (string-scan both sides; this codifies Agent 5's manual audit).
  e. **Pause blocks input**: while state.paused, dispatching mousedown/keydown for sword/dash does nothing (assert no cooldown change).
  f. **Game over mid-dissolve**: with a dissolving enemy and state.gameOver true, the screen pass (drawScreenUI + vignette path) runs without throwing — with a stateful fake ctx (reuse the pattern from draw-state.test.js if available in draw-state.test.js's exports, else inline a minimal one), assert depth stays 0.
  g. **Restart resets ctx depth**: initGame + frame pass → depth 0 (with stateful ctx).
  h. **No Math.random() in gameplay paths**: scan js/enemy.js, js/boss.js, js/wave.js, js/powerups.js, js/katana-player.js sources for `Math.random` (string scan) → none (visual jitter may remain in camera.js only).
- [ ] **Step 3: Re-run the full suite at the END** (after Tasks A-D report) and report which of your tests fail and WHY (other agents' unfinished work vs real defects). Do not attempt cross-file fixes.

**Report:** deletions performed, test file contents summary, full-suite results at end, remaining gaps.

---

### Task F (orchestrator): Final validation (NOT dispatched — orchestrator does it)
1. `node build.js` → confirm bundle builds.
2. `npx vitest run` → all green (expect 195 + new tests).
3. Static re-verification: grep the P0 fix (dissolve restore), `_spawnQueue` drain, gameLoop try/finally, keys.js mouse3, aimAngle.
4. `git status`/`git diff --stat` review; nothing committed.
5. Remaining-risk adjudication (HP inflation balance, cooldown refund on counter, killCounter write-only, Clone game-over design) — park with rulings in the final report.
