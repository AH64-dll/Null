# NULL (NumberZero) Combat & UX Overhaul Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** (1) Revert the gravity/ground system so the character floats freely again (no gravity, like the original top-down feel). (2) Fix the kill-feedback UI meltdown (screen flash/freeze/particle scatter on every enemy kill). (3) Replace the perfect-dodge slow-mo "black web lines" with a clean color effect (black & white or CRT). (4) Rework the sword: right-click 360° spin attack, visible blade animation, pistol-equal area damage, nerfed so it stops one-shotting, plus a small player HP buff.

**Architecture:** Same zero-dependency stack (js/ sources → `node build.js` → `js/game.js` bundle; DOM + canvas hybrid UI; global `state` contract). All session work is UNCOMMITTED in the working tree — agents edit on top of it. Nothing is committed; nothing may be committed.

**Tech Stack:** Vanilla JS, vitest + happy-dom, custom build script.

## Global Constraints

- **NEVER hand-edit `js/game.js`** — edit sources, run `node build.js`; the bundle must regenerate cleanly.
- `npx vitest run` must be fully green when each agent finishes (baseline 178 pass, 0 skip).
- **dt convention:** `* dt * 60` linear, `Math.pow(base, dt * 60)` exponential. **RNG:** seeded `rng()`, never `Math.random()`.
- Current player constants (katana-player.js): `PISTOL_DMG = 14`, `SWORD_DMG = 18`, `SWORD_CD = 0.32`, `SLASH_RADIUS = 70`, `SLASH_ARC = 0.6`, `maxHp = 70`, pistol dmg = `(14 + effectiveValue(value) * 0.3) * mult`, sword dmg = `(18 + effectiveValue(value) * 0.4) * mult` where `mult = dmgBuff * (doubleDmg ? 2 : 1)`.
- Ground system from the previous session (spawn y = `groundY()`, `vy` gravity, WASD `dy = 0` when grounded, dash y-pinned) is being REVERTED by Agent 1 — other agents must not depend on `groundY()`/`vy`/`jumping` semantics in their code or tests.
- **File/region ownership (parallel agents — respect exactly):**
  - **Agent 1 (gravity revert):** `js/katana-player.js` physics region ONLY — constructor `this.y` spawn line, `groundY()` removal, `vy`→`z/vz` restore, update() physics block (~:115-180), `jump()`, draw() `translate(this.x, this.y - this.z)` line. Plus tests: `js/__tests__/regression.test.js` (physics/spawn sections ONLY), `wasd.test.js`, `combat.test.js` (ONLY the groundY() placement fixes at ~:70,:172), `bugs.test.js:251`, `enemy.test.js:278` (ONLY the groundY() references). Do NOT touch: sword constants/methods/draw-blade, `maxHp`, `SLASH_*`, `SWORD_*`.
  - **Agent 2 (kill UI):** `js/enemy.js` (die() kill-feedback ONLY), `js/effects.js` (DigitGlyph/AbsorbParticle — ONLY if their flight is part of the root cause), `js/main.js` (ONLY the `state.floatingTexts` filter/update site if needed). Tests: enemy.test.js, bugs.test.js, floatingtext.test.js (only if they break).
  - **Agent 3 (slow-mo visual):** `js/main.js` ONLY the time-dilation overlay block (~:520-539) and the screen-pass draw region around it (~:505-560). `js/effects.js` ONLY if adding a new CRT/scanline helper class. Tests: ui.test.js, bugs.test.js.
  - **Agent 4 (sword + HP):** `js/katana-player.js` sword/maxHp ONLY — constants `SWORD_*`/`SLASH_*`, `maxHp`, `swingSword()`, `spawnKillFinisher()` if it relates to sword kills, and the draw() blade section. `js/main.js` ONLY the mousedown handler (~:631-639) + a `contextmenu` preventDefault on the canvas. `data/keys.js` READ-ONLY (sword is already bound to `mouse2`). Tests: combat.test.js (sword/hp additions), player.test.js, regression.test.js (hp assertions ONLY — Agent 1 owns the spawn/gravity sections of the same file: keep edits to different lines).

---

### Task 1: Revert gravity — free-floating mode (Agent 1)

**Files:**
- Modify: `js/katana-player.js` (physics region only)
- Modify: `js/__tests__/regression.test.js`, `js/__tests__/wasd.test.js`, `js/__tests__/combat.test.js`, `js/__tests__/bugs.test.js`, `js/__tests__/enemy.test.js`

**Interfaces:**
- Consumes: the current grounded-player implementation (constructor `this.y = this.groundY()` at :44, `groundY()` method :94, `vy`/`jumping` physics at :129-150, WASD `dy = 0` clamp :174, dash y-pin :150, `jump()` :445-449, draw translate `this.y`)
- Produces: player spawns at `y = H/2` (350), moves freely in x/y with WASD, jump = Z-axis hop (`z`/`vz`, rises ~137px and returns to its own height — NO ground plane), dash moves freely in any direction

- [ ] **Step 1: Restore free movement + Z-hop in katana-player.js**

Revert ONLY the gravity-specific changes (keep all combat fixes — dashHitSet, buffs, gimmicks, dt normalization, counter guard):
```js
// constructor: replace `this.y = this.groundY();` with `this.y = H / 2;`
// remove the groundY() method entirely.
// replace vy physics with the Z-hop:
//   constructor: this.z = 0; this.vz = 0; this.jumping = false; (remove this.vy)
//   update() physics block (currently ~:129-150):
//     if (this.jumping) {
//       const g = this.vz > 0 ? KatanaPlayer.GRAVITY_RISE : KatanaPlayer.GRAVITY_FALL;
//       this.vz -= g * dt;
//       this.z += this.vz * dt;
//       this.invincible = Math.max(this.invincible, KatanaPlayer.JUMP_IFRAME);
//       if (this.z <= 0) { this.z = 0; this.vz = 0; this.jumping = false; }
//     }
//   dash block: remove the `if (!this.jumping) this.y = this.groundY();` pin — dash moves x/y freely.
//   WASD block: remove the `if (!this.jumping) dy = 0;` clamp — W/S move the player freely (wasd.test semantics).
//   jump(): if (this.jumping || this.z > 0) return; this.jumping = true; this.vz = KatanaPlayer.JUMP_VZ;
//   draw(): `ctx.translate(this.x, this.y - this.z)` (both draw sites — the player and the shadow).
```
Keep constants `JUMP_VY`→ rename back to `JUMP_VZ = 620` (or keep the field name but read it as initial vz — pick whichever keeps the diff smallest; the comment "Z-axis hop, no global gravity" should be restored).

- [ ] **Step 2: Restore pre-gravity tests**

- regression.test.js: spawn test back to `(500, 350)` + `jumping === false`; restore the 4-direction W/S/A/D movement test (W moves y up, S moves y down, no ground clamp); DELETE the three gravity tests added last session (jump-lands-on-ground, W-cannot-lift, dash-stays-grounded).
- wasd.test.js: restore the pre-gravity assertions (W/S move vertically; remove the "W steers the jump" test added last session).
- combat.test.js:70,172, bugs.test.js:251, enemy.test.js:278: replace `state.player.groundY()` (or `p.groundY()`) with `350` (the free-floating spawn Y) wherever it was used to position test enemies.
- Add a Z-hop regression test: `player.jump(); update()` 60 frames → `player.z` returns to 0 and `jumping === false`, and at some frame `z > 0` (the hop actually rises). `player.y` must remain at 350 the whole time (floating).

- [ ] **Step 3: Verify**

Run: `node build.js && npx vitest run` — all green (expect 178 ± adjustments). `git diff --stat` — physics-only changes.

---

### Task 2: Fix the kill-feedback UI meltdown (Agent 2)

**Files:**
- Modify: `js/enemy.js` (die() only)
- Modify: `js/effects.js` (only if root cause requires)
- Modify: `js/main.js` (only the floating-texts filter site)
- Tests: `js/__tests__/enemy.test.js`, `js/__tests__/bugs.test.js`, `js/__tests__/floatingtext.test.js`

**Interfaces:**
- Consumes: `die()` at enemy.js:356-440 — current per-kill feedback: anomaly branch (shake 8, hitstop 0.12, flashAlpha 0.15, 68 dark particles :319-338), 12 particles (:341-349), 25 dark particles (:351-361), displayNumber texts flying to player (:363-369), bark text (:371-376), absorbed-digit DigitGlyphs (:378-387), 15 AbsorbParticles (:389-393), hp+0.5 (:395); plus `state.flashAlpha` is now rendered full-screen (main.js:513-516) after the previous session's fix
- Produces: kills feel clean — no full-screen flash/freeze/particle storm; feedback is bounded, brief, and legible

- [ ] **Step 1: Reproduce + root-cause (SYSTEMATIC DEBUGGING — no fixes before this)**

Write a reproduction test/script: kill an enemy (call `die()` via `takeDamage` until dead, with a mock `state`), then measure: total particles in `state.particles`, `state.floatingTexts`, `state.flashAlpha`, `state.hitstop`, `state.screenShake`. Then kill 4 enemies in one frame (sword-area scenario) and measure the same. Document the numbers. Suspects to verify (read the code before concluding):
1. `flashAlpha` 0.15-0.2 per kill now renders as a visible full-screen white veil (main.js:513-516) — "everything disappears for a second".
2. `hitstop = 0.12` freezes the world per kill — the "bugs really hard" stutter (stacks with the sword killing groups: N kills → N stacked hitstops? verify how hitstop is set/consumed — `Math.max` or overwrite).
3. 25+68 dark particles + flying digit glyphs + absorb particles + target-mode texts = "scattered around the screen".
4. `DigitGlyph`/`AbsorbParticle`/target-mode `FloatingText` fly from the corpse to the player at 8%/frame — long visible streaks.

- [ ] **Step 2: Fix (bounded, legible feedback)**

Target numbers (pick exact values that keep the feel but stop the meltdown — document them):
- flashAlpha: remove from the anomaly kill branch (or cap at 0.08). Keep flash only for boss death (boss.js) and keep the wave-start flash.
- hitstop: cap per-kill hitstop to `Math.min(state.hitstop, 0.05)` or remove entirely from kills (keep for parries/perfect dodges where it belongs).
- screenShake: cap the anomaly kill shake at 4 (was 8).
- Particles: anomaly branch 60+8 → 16 total; the 25-particle burst → 10; the 12-particle ring → 6. Use existing colors/effects.
- DigitGlyphs: cap to the first 3 digits (or only the absorbed value number, max 3 glyphs).
- AbsorbParticles: 15 → 6.
- displayNumber texts + bark: keep (these are good kill feedback), but ensure their target-mode flight doesn't streak across the whole screen — if the flight is part of the scatter, limit flight speed or make them fade in place.
- The result must still look satisfying: a small burst + a couple of digits + the bark text is enough.

- [ ] **Step 3: Regression tests**

- Kill feedback budget test: kill one enemy → `state.particles.length` increase ≤ 25, `state.floatingTexts.length` increase ≤ 5, `state.hitstop` ≤ 0.05, `state.flashAlpha` unchanged (no per-kill flash).
- Mass-kill test: kill 4 enemies in one frame → total particle increase ≤ 100, no stacking explosion (measure before/after arrays).
- Digit cap test: killing an enemy with absorbed value 12345 → ≤ 3 DigitGlyphs spawned.

- [ ] **Step 4: Verify**

Run: `node build.js && npx vitest run` — all green.

---

### Task 3: Perfect-dodge slow-mo — replace black webs with a color effect (Agent 3)

**Files:**
- Modify: `js/main.js` (time-dilation overlay block ~:520-539 ONLY)
- Modify: `js/effects.js` (ONLY if adding a scanline/CRT helper class)
- Tests: `js/__tests__/ui.test.js`, `js/__tests__/bugs.test.js`

**Interfaces:**
- Consumes: `state.perfectDodgeTimeDilation > 0` gate (set by katana-player.js:285-287 on perfect dodge / counter; world slows via `worldDt = dt * 0.2` at main.js:471)
- Produces: during slow-mo the world turns black & white (or CRT-styled) with NO black radial web lines; DOM HUD unaffected

- [ ] **Step 1: Remove the web lines and cream tint**

Delete the current overlay block (main.js:520-539): the `rgba(245,240,230,0.15)` fill and the 24 radial black lines loop (`for i < 24 ... ctx.moveTo(cx,cy); ctx.lineTo(...)`).

- [ ] **Step 2: Add the color effect**

Primary: black & white via `ctx.filter`:
```js
if (state.perfectDodgeTimeDilation > 0) {
  ctx.save();
  try {
    ctx.filter = 'grayscale(1) saturate(0.4)';
    // redraw the world? NO — instead: apply the filter for the NEXT frame's world draw.
  } catch (e) { /* unsupported */ }
  ctx.restore();
}
```
Important: `ctx.filter` must be set BEFORE the world is drawn, so the cleanest implementation is: in `gameLoop`, when `perfectDodgeTimeDilation > 0`, set `ctx.filter = 'grayscale(1)'` before `draw()` (the world pass) and reset it to `'none'` immediately after (or in a `finally`). Do NOT apply the filter to the DOM HUD or the screen-space UI (combo counter, rest bar, low-HP vignette) — those are drawn after `Camera.reset`, so set/reset the filter around the world pass only.

Fallback (if `ctx.filter` assignment throws or is unsupported in the test env — guard with try/catch): a CRT-style scanline overlay drawn in the screen pass:
```js
ctx.fillStyle = 'rgba(0,0,0,0.12)';
for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 2);
```
plus a faint cool-blue tint (`rgba(80,140,255,0.06)`) instead of the cream. Document which path was implemented and why.

- [ ] **Step 3: Tests**

- Dilation overlay no longer contains the radial-line loop (structural fs check in the style of existing bugs.test.js tests: read js/main.js and assert the block no longer has `for (let i = 0; i < 24` radial drawing, or that a `grayscale` string appears).
- If the grayscale path is implemented: a test asserting `gameLoop` sets `ctx.filter = 'grayscale(1)'` during dilation and resets to `'none'` after (mock ctx with a filter property and stub the loop — match existing test style).

- [ ] **Step 4: Verify**

Run: `node build.js && npx vitest run` — all green.

---

### Task 4: Sword rework — 360° spin, visible blade, nerfed damage, HP buff (Agent 4)

**Files:**
- Modify: `js/katana-player.js` (sword ONLY: `SWORD_*`/`SLASH_*` constants, `maxHp`, `swingSword()`, draw blade)
- Modify: `js/main.js` (mousedown handler ~:631-639 to verify right-click fires `swingSword`; add `contextmenu` preventDefault on the canvas)
- Tests: `js/__tests__/combat.test.js`, `js/__tests__/player.test.js`, `js/__tests__/regression.test.js` (hp assertions ONLY)

**Interfaces:**
- Consumes: `swingSword(angle)` at katana-player.js:263-292 (current: 70px radius, 0.6 rad half-arc cone, dmg `(18 + effVal*0.4)*mult`, SWORD_CD 0.32, slash visual = SlashTrail particle + thin arc at draw ~:612); key binding `sword: ['mouse2']` (data/keys.js) checked in main.js:639 `if (keyBindings.sword && keyBindings.sword.includes(btnKey))`
- Produces: right-click swings a VISIBLE sword — the character spins 360°, a katana blade sweeps around him, all enemies within a big radius (120px) around the player take pistol-tier damage, nerfed value-scaling (0.2) so it doesn't one-shot, cooldown 0.5s; player `maxHp` 70 → 85

- [ ] **Step 1: Constants**

```js
static SWORD_CD = 0.5;         // 360° area attack is stronger — slower cooldown
static SWORD_DMG = 14;         // same base damage as the pistol
static SLASH_RADIUS = 120;     // big area around the player ("maybe not that big" — 120 vs the old 70)
// DELETE SLASH_ARC (no cone — full 360°)
```
`maxHp` in constructor: `70` → `85`.

- [ ] **Step 2: swingSword — full-circle hit test**

- Keep the perfect-dodge/counter branch at the top (unchanged).
- Hit test: remove the angle-diff cone check; hit EVERY non-dead enemy within `SLASH_RADIUS + enemy.size * 0.5` of the player — once per swing (single application at swing start, same as today's single-check).
- Damage formula: `const dmg = (KatanaPlayer.SWORD_DMG + effectiveValue(this.value) * 0.2) * mult;` — pistol-equal base, nerfed value scaling (pistol is 0.3) so late-game doesn't one-shot.
- Keep `playSlash()`, the SlashTrail particle, and `spawnKillFinisher` behavior on kills (verify it exists/works — it's what fires the FINISH text).
- Swing animation state: `this.attackDuration = 0.28;` (a 360° spin takes a beat), keep `this.slashAngle = angle` for the spin start, ADD a spin counter or use `attackDuration` to derive the current spin angle in draw.

- [ ] **Step 3: Visible sword + 360° spin animation**

In draw(), when `slashActive` (read the current slash block at :612-631 first):
- Draw a visible katana blade: a line/rect from the player's hand (offset ~34px from center) outward ~55px, curved or straight, in a bright steel/cyan color with `shadowBlur`, rotated by the CURRENT spin angle: `const spin = this.slashAngle + (1 - this.attackDuration / 0.28) * Math.PI * 2;` (full 360° over the swing).
- Draw the sweep trail: a translucent wedge/arc behind the blade covering the swept angle (`rgba(0,229,255,0.15)` fill arc from start angle to current spin angle, radius `SLASH_RADIUS`).
- Remove/replace the old thin static arc if it looks like nothing (the current draw may be a barely-visible stroke — make the blade + wedge unmistakable).
- The player body ("0" glyph) should visibly rotate during the swing (rotate the whole body draw by a fraction of the spin, or pulse it) — pick the simplest that reads as "the character spun around".

- [ ] **Step 4: Right-click reliability**

- Verify main.js:631-639: `mousedown` on the canvas fires `swingSword(angle)` when `keyBindings.sword` includes `'mouse' + (e.button + 1)` — it already should (default `sword: ['mouse2']`). If the browser context menu interferes, add:
```js
canvasEl.addEventListener('contextmenu', e => e.preventDefault());
```
- Left click stays pistol; right click stays sword. Do not change the binding system.

- [ ] **Step 5: Tests**

- Sword radius: enemy at distance 100 (and 130 for the miss case) → hit/miss correctly; enemy BEHIND the player (any angle) gets hit (360° — the old cone would miss it).
- Sword damage: base = pistol base (14) at value 0; at value 100 → `14 + 20 = 34` (not the old 58); one-shot check: an enemy with hp 40 survives one swing at value 0.
- Sword one-hit-per-swing: the same enemy takes exactly one hit's worth of damage per swing call.
- maxHp: `new Player('0')` → `maxHp === 85`, `hp === 85`.
- Cooldown: second swing within 0.5s doesn't fire.
- Update any existing sword/hp assertions in combat.test.js / player.test.js / regression.test.js that locked the old 18 dmg / 70 hp / 70 radius.

- [ ] **Step 6: Verify**

Run: `node build.js && npx vitest run` — all green. Note: Agent 1 is concurrently reverting physics in the same file — re-read katana-player.js fresh before editing; touch ONLY your regions.

---

### Task 5: Final integration verification (orchestrator)

**Files:** none (verification only)

- [ ] **Step 1:** `node build.js && npx vitest run` — full green; report final counts (baseline 178).
- [ ] **Step 2:** `git diff --stat` — confirm all four domains changed; no stray files.
- [ ] **Step 3:** Manual playtest checklist for the user:
  - No gravity: character floats at spawn height, W/S move freely, jump hops and returns to the same height
  - Kill an enemy: small clean burst, no full-screen flash, no freeze, no particle storm (also with the sword killing 3-4 at once)
  - Perfect dodge: slow motion stays, screen goes black & white (or CRT), no black web lines around the player
  - Right-click: character spins 360° with a visible sword, enemies in a big radius around him take damage; sword does NOT one-shot; HP starts at 85
