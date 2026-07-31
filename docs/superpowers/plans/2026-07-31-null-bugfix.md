# NULL (NumberZero) Bugfix & Playability Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the game actually playable — fix the two game-freezing crashes, the broken enemy AI, the frame-rate-dependent movement, the dead pickups/character abilities, and the UI flutter/rendering errors, all locked in with regression tests.

**Architecture:** Same zero-dependency stack (js/ source modules → `build.js` → `js/game.js` bundle; DOM + canvas hybrid UI; global `state` contract). This plan fixes behavior in place. Cleanup of the dead code these fixes expose is handled by the restructure plan (`2026-07-31-null-restructure.md`).

**Tech Stack:** Vanilla JS, vitest + happy-dom, custom build script.

## Global Constraints

- **NEVER hand-edit `js/game.js`** — edit sources, run `node build.js`. Verify bundle stays in sync.
- Every fix gets a regression test FIRST where feasible (TDD), then the fix, then `npx vitest run` + `node build.js`.
- **dt convention:** all per-frame time-based math must be frame-rate independent using `* dt * 60` (or `Math.pow(base, dt * 60)` for exponential decay), matching the existing particle/WASD convention. `update(dt)` receives seconds; the existing code multiplies by 60 to normalize.
- **RNG convention:** gameplay randomness uses the seeded `rng()` from utils.js — never `Math.random()`.
- Damage/hitbox conventions: player body radius = `player.size`; enemy contact and projectile checks use `player.size * 0.5`.
- Do NOT commit unless explicitly asked.

## Execution Order

This plan is executed by 4 agents in 3 waves:
1. **Agent 1 (wave 1): Tasks B0, B1, B2, B6, B7** — crash fixes + core-loop behavior (unblocks everything; the game is broken on arrival).
2. **Agents 2 + 3 (wave 2, in parallel):** Agent 2 → B3, B4, B5 (combat, enemies, player). Agent 3 → B8, B9 (UI/rendering/audio).
3. **Agent 4 (wave 3):** B10 + the restructure plan (runs after all fixes land so it can purge safely).
4. Agents 2 and 3 work on disjoint files — Agent 2 owns katana-player.js, enemy.js, enemy-utils.js, enemy-projectile.js, boss.js, hazards.js, powerups.js, and ONLY main.js:315-345 (dash contact). Agent 3 owns camera.js, effects.js, ui.js, css/style.css, index.html, audio.js, and ONLY main.js regions: 92-136 (initGame), 346-560 (gameLoop/draw), 715-851 (key capture/screens). Never both edit the same line region.

---

### Task B0: Baseline regression tests (the two crashes)

**Files:**
- Create: `js/__tests__/loop.test.js`

**Interfaces:**
- Consumes: `js/main.js` (currently a side-effect module with NO exports — export names in Step 0), `js/state.js`, `js/ui.js` (`showEpilogue`), test DOM from `js/__tests__/setup.js` (already mocks canvas, AudioContext, localStorage, and HUD/overlay elements — `hud`, `game-over`, `final-build` all exist there already)
- Produces: `loop.test.js` — fails on current HEAD, passes after B1/B2

- [ ] **Step 0: Make main.js testable**

`js/main.js` currently exports nothing (it's imported bare for side effects by wasd.test.js). Add `export` keywords to `function initGame()`, `function update(...)`, and `function checkAchievements()` (main.js:92, :138, :79). The build pipeline strips `export ` prefixes when bundling (build.js:44-48), so the shipped `js/game.js` is unaffected. This is the established pattern (ui.js, audio.js, etc. all export).

- [ ] **Step 1: Write the failing tests**

```js
// js/__tests__/loop.test.js
import { describe, it, expect } from 'vitest';
import { state } from '../state.js';
import { initGame, update, checkAchievements } from '../main.js';
import { showEpilogue } from '../ui.js';
import { Player } from '../player.js';

describe('game loop stability', () => {
  it('update() runs 120 frames without throwing (frame-1 crash)', () => {
    initGame();
    expect(() => {
      for (let i = 0; i < 120; i++) update(1 / 60);
    }).not.toThrow();
  });

  it('checkAchievements() never throws even mid-run', () => {
    initGame();
    state.player = new Player('0');
    state.kills = 10;
    expect(() => checkAchievements()).not.toThrow();
  });

  it('showEpilogue() does not throw and shows the game-over screen', () => {
    initGame();
    state.gameOver = true;
    state.score = 100;
    expect(() => showEpilogue()).not.toThrow();
    expect(document.getElementById('game-over').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('final-build').textContent).toBe('—');
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run js/__tests__/loop.test.js`
Expected: FAIL — TypeError reading `relics`/`operators` (this is the frame-1 + death crash reproduced in tests).

- [ ] **Step 3: Verify DOM ids exist in setup.js**

If the test fails because `#hud`/`#final-build`/`#game-over` elements are missing, add them to the element lists in `js/__tests__/setup.js` (they may already exist — check first).

---

### Task B1: Fix the frame-1 crash (achievements read removed player fields)

**Files:**
- Modify: `js/main.js:57-77` (ACHIEVEMENTS array)

**Interfaces:**
- Consumes: Task B0 test (`checkAchievements` no-throw)
- Produces: no achievement reads `player.relics` or any removed field

- [ ] **Step 1: Remove the two unobtainable/broken achievements**

Delete from `ACHIEVEMENTS` (main.js):
- `{ id: 'relic3', name: 'Relic Hoarder', ... check: () => state.player && state.player.relics.length >= 3 }` (main.js:72) — relics were removed with the legacy player
- `{ id: 'parry10', name: 'Parry Master', ... check: () => state.parryCount >= 10 }` (main.js:76) — no parry exists in KatanaPlayer

Users with these already stored in localStorage: harmless — the ids simply never re-check or render (id not in list). Do NOT add a try/catch wrapper — clean code keeps the check strict; broken achievements get removed, not hidden.

- [ ] **Step 2: Verify**

Run: `npx vitest run js/__tests__/loop.test.js` — first test now passes (if second/third also pass, so much the better; they may still fail on the epilogue crash until B2).

---

### Task B2: Fix the death crash (showEpilogue reads removed player fields)

**Files:**
- Modify: `js/ui.js:525-559` (`showEpilogue`)
- Modify: `js/__tests__/setup.js` (add `hud` element if missing)

**Interfaces:**
- Consumes: Task B0 test (`showEpilogue` no-throw, `final-build` = '—')
- Produces: death always shows the game-over screen; HUD hidden so it doesn't ghost through

- [ ] **Step 1: Strip legacy build display from showEpilogue**

Replace ui.js:540-548 (the `ops`/`treeName`/`relicSyms` computation and build string) with:
```js
document.getElementById('final-build').textContent = '—';
```
Delete the now-unused `OPERATORS`/`RELICS`/`SPECIALIZATION_TREES` imports from ui.js:4-6 (verify no other function in ui.js uses them — after this, none should).

- [ ] **Step 2: Hide the HUD on game over**

At the top of `showEpilogue` (ui.js:526, right after `const p = state.player;`):
```js
document.getElementById('hud').classList.add('hidden');
```
(Previously the HUD was never hidden because `update()` early-returns before `updateHUD()` once `state.gameOver` is set — main.js:337-344.)

- [ ] **Step 3: Verify**

Run: `npx vitest run js/__tests__/loop.test.js` — all 3 tests pass. Then full suite: `npx vitest run && node build.js`.

---

### Task B3: Enemy AI correctness (prime, imaginary, explosive, dissolve, boss split, RNG)

**Files:**
- Modify: `js/enemy.js`
- Modify: `js/enemy-utils.js`
- Modify: `js/enemy-projectile.js`
- Modify: `js/boss.js`
- Modify: `js/__tests__/enemy.test.js`, `js/__tests__/boss.test.js`, `js/__tests__/bugs.test.js`

**Interfaces:**
- Consumes: `state` (wave, kills, player), `rng()` from utils.js
- Produces: prime enemies killable, imaginary enemies damageable in their vulnerable half-cycle, explosive enemies actually explode, dead enemies removed from play immediately, wave-15 split boss rewards once, elite roll uses seeded rng, projectile/contact hitboxes match the player body

- [ ] **Step 1: Prime enemy — combo window resets on timeout, not every frame**

Read the prime mechanic: `takeDamage` accumulates `comboCount`/`primeHitBy` (enemy.js:206-222) while `update()` resets them every frame (enemy.js:566-571), so 3-hit combos can never build up.

Change to timer-since-last-hit:
```js
// constructor (prime branch): this.primeTimer = 0;
// takeDamage (prime branch): this.primeTimer = 1.0;   // 1s window after last hit
// update (prime branch), replacing the per-frame reset:
this.primeTimer -= dt;
if (this.primeTimer <= 0 && this.comboCount > 0) {
  this.comboCount = 0;
  this.primeHitBy = new Set();
}
```
Keep everything else about the mechanic identical (thresholds, damage application at comboCount/primeHitBy thresholds — read the actual code and preserve the exact damage rule).

- [ ] **Step 2: Imaginary enemy — damageable during the vulnerable half of the phase cycle**

Read: `takeDamage` rejects while `this.phaseTimer > 0` (enemy.js:239-241) but `update()` wraps the timer so it is ALWAYS > 0 (enemy.js:556-560) — effectively immortal. The draw telegraph (enemy.js:852-854) visually implies a half-cycle intangible window.

Change the damage gate to match the visual telegraph:
```js
if (this.type === 'imaginary' && this.phaseTimer < this.phaseInterval * 0.5) return false;
```
(Read the actual phase values — phaseInterval is presumably ~1-2s; the player must be able to hit during the visible solid window. Adjust the factor so the solid half is hittable; keep the wrap logic in update().)

- [ ] **Step 3: Explosive enemy — arm the fuse and deal AoE**

Read: `fuseTimer = 2.5` and `ticking = false` set in constructor (enemy.js:104-109), never armed; `die()` only plays a sound (enemy.js:305-307).

Implement: in the constructor set `this.ticking = true` (design: explosive chases then detonates). In `update()`, while alive and ticking:
```js
if (this.ticking && !this.dead) {
  this.fuseTimer -= dt;
  if (this.fuseTimer <= 0) this.explode();
}
```
Add method:
```js
explode() {
  const p = state.player;
  if (p && Math.hypot(this.x - p.x, this.y - p.y) < 160) {
    p.takeDamage(this.damage * 0.6);   // half-contact damage tier, same as elite surge
  }
  playExplosion();
  state.shake(4);   // if shake helper exists; otherwise set state.screenShake = Math.max(state.screenShake, 4)
  // spawn explosion particles (reuse existing ExplosionRing/Particle patterns from effects.js)
  this.die(true);   // die(exploded=true): skip fragment drop? NO — keep rewards identical to a normal kill
}
```
Adjust to the actual signatures/helpers present (read effects.js for the explosion particle class used by BombProjectile). If killed by damage before the fuse runs out, `die()` behaves as today (no AoE).

- [ ] **Step 4: Dead enemies leave play immediately (dissolve fix)**

Read: `die()` (enemy.js:356-392) sets `dissolveTimer` but never `this.dead`, so the corpse stays in `state.enemies` ~0.4s — re-hittable, blocks wave-clear checks.

Fix: in `die()`, set `this.dead = true` AND keep the dissolve animation by changing the update filter contract. Read the filter at main.js:234-237 (something like `state.enemies = state.enemies.filter(e => e.update(dt) !== false)` — verify exact form). Make `update()` return `false` only when fully dissolved:
```js
// in update(), end of alive-branch:
if (this.dead) {
  this.dissolveTimer -= dt;
  return this.dissolveTimer > 0;   // keep in array while animating, then drop
}
return true;
```
And guard `takeDamage` with `if (this.dead || this.dissolveTimer > 0) return false;` at the top. Wave-clear / player collision checks that iterate `state.enemies` must skip `e.dead` enemies (add the guard in katana-player.js dash/slash/contact loops and wave.js spawn checks if they don't already check `dead`). Verify with a test: killed enemy is gone from `state.enemies` after its dissolve timer elapses.

- [ ] **Step 5: Wave-15 split boss — reward only once**

Read: `Boss.die()` (boss.js:330-333) spawns two split copies, each granting `value * 3` absorb + score → double reward.

Fix: when the splitter boss dies and spawns copies, construct the copies with a flag `this.noReward = true`. In `die()` (or the reward block), skip absorb/score when `this.noReward`. All other boss behavior (identity, hp, half-damage) unchanged.

- [ ] **Step 6: Elite roll uses the seeded RNG**

Replace `Math.random()` with the seeded `rng()` at enemy-utils.js:40 (the tier-3 elite check). Import `rng` from utils.js if not already imported. Verify `rng()` returns [0,1) — read utils.js:1.

- [ ] **Step 7: Projectile + contact hitboxes match the player body**

- enemy-projectile.js:26: `dist(this, player) < this.size + player.size * 0.25` → `* 0.5`.
- enemy.js:748 (contact damage): `player.size * 0.3` → `player.size * 0.5` (check exact multiplier in the actual line; the goal is the drawn body radius, which is `player.size`).
- Check the dash-contact check (main.js:323-329 region, `player.size * 0.5 + enemy.size * 0.5` — that one is fine, keep).

- [ ] **Step 8: Regression tests**

Add to the existing test files (style them after the current tests in those files):
- enemy.test.js: prime dies after 3 hits within 1s window (simulate: `e.takeDamage(...)` 3× with small dt updates between, expect damage taken); imaginary takes damage during solid window and not during intangible (advance update with controlled dt and assert `takeDamage` return values); explosive detonates: spawn, call `e.update(3.0)`, expect player hp reduced (spawn player at distance 100) and `e.dead` true; killed enemy leaves `state.enemies` after dissolve.
- boss.test.js: split boss grants absorb/score exactly once (assert score/absorb delta after both copies die).
- bugs.test.js: keep/extend the BombProjectile AoE test pattern for the explosive.
- enemy-utils: elite roll determinism with seeded rng (set `window.rng = () => 0.9`, expect no elite; `() => 0.1`, expect elite — match the actual `rng() < 0.5` threshold).

- [ ] **Step 9: Verify**

Run: `npx vitest run && node build.js` — all green.

---

### Task B4: Player & combat feel (jump, dash, counter, pickups, powerups, characters)

**Files:**
- Modify: `js/katana-player.js`
- Modify: `js/powerups.js`
- Modify: `js/main.js` (ONLY lines 315-345, the dash-contact block at main.js:323-329 and pickup-collection at main.js:292-303 — do not touch other main.js regions; Agent 3 owns the rest)
- Modify: `js/__tests__/player.test.js`, `js/__tests__/pickup.test.js` (or a new `js/__tests__/combat.test.js`)

**Interfaces:**
- Consumes: `charCfg` from data/characters.js (fields: `doubleDmg`, `valueHp`, `phasing`), `state.player.dmgBuff`/`speedBuff`/`shieldHp` (set by main.js pickup collection)
- Produces: jumps no longer grant full-airtime invincibility; dash hits each enemy once per dash with single hitstop; dash respects key rebinds; counter never eats input without a target; pickups render at their real position; clone has a contact cooldown; powerup buffs actually apply; `-1` and `i` character gimmicks work

- [ ] **Step 1: Jump i-frames**

Read katana-player.js:402-417 `takeDamage`. Current guard: `if (this.invincible > 0 || this.dashTimer > 0 || this.jumping) return;` — `this.jumping` grants invincibility for the entire airtime (~0.78s), making `JUMP_IFRAME = 0.12` (line 21) meaningless.

Fix: honor `JUMP_IFRAME` — on jump start, set `this.invincible = Math.max(this.invincible, JUMP_IFRAME)` and remove `|| this.jumping` from the guard:
```js
if (this.invincible > 0 || this.dashTimer > 0) return;
```
(Read the jump code at katana-player.js:394-399 and set the i-frame there.)

- [ ] **Step 2: Dash contact damage — once per enemy per dash, single hitstop**

Read main.js:323-329: every frame during `dashTimer > 0` it damages overlapping enemies and each `takeDamage` triggers `state.hitstop = 0.03` (enemy.js:261) → 7× damage + hitstop chain per dash.

Fix: add a per-dash hit set on the player:
```js
if (state.player.dashTimer > 0) {
  if (!state.player.dashHitSet) state.player.dashHitSet = new Set();
  for (const enemy of state.enemies) {
    if (enemy.dead) continue;
    if (state.player.dashHitSet.has(enemy)) continue;
    if (Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) < state.player.size * 0.5 + enemy.size * 0.5) {
      state.player.dashHitSet.add(enemy);
      enemy.takeDamage(5 + effectiveValue(state.player.value) * 0.3, state.player);
    }
  }
}
```
Clear `dashHitSet` when the dash starts (in katana-player.js `dash()`: `this.dashHitSet = new Set();`). Use the exact damage formula currently at main.js:323-329 (preserve it).

- [ ] **Step 3: Dash direction respects key rebinds**

Read katana-player.js:337-342 — dash direction uses hardcoded `keys['w']`/`keys['arrowup']` etc. Movement (katana-player.js:120-129) reads `window.keyBindings`. Mirror the movement pattern for the dash:
```js
// use the same lookup the movement code uses, e.g.:
const kb = window.keyBindings || {};
const left = kb.moveLeft, right = kb.moveRight, up = kb.moveUp, down = kb.moveDown;
let dx = 0, dy = 0;
if (keys[left] || keys['arrowleft']) dx -= 1;
if (keys[right] || keys['arrowright']) dx += 1;
if (keys[up] || keys['arrowup']) dy -= 1;
if (keys[down] || keys['arrowdown']) dy += 1;
```
Preserve the mouse-aim fallback when no directional key is pressed. Read the actual key-binding schema in data/keys.js + the movement block and match it exactly.

- [ ] **Step 4: Counter never eats input without a target**

Read katana-player.js:259-273 `executeCounter` — returns silently when `nearEnemyDuringDash` is null and no enemy is in range, but `shootPistol` (163-166) and `swingSword` (220-223) already returned true (input consumed).

Fix: have `executeCounter` return a boolean (true only if a target existed and the counter fired). In `shootPistol`/`swingSword`, only consume the input when the counter actually executes:
```js
if (this.perfectDodgeWindow > 0) {
  if (this.executeCounter(angle)) return true;
  // else fall through to the normal attack
}
```
Adjust to the actual control flow in the file (read 150-260 to see where the perfect-dodge branch sits and how cooldowns are set; make sure a failed counter does not consume the shot/swing and does not trigger cooldown).

- [ ] **Step 5: Pickups render at their real Y**

Read powerups.js:22 (Pickup.draw), :66 (LedgerFragmentPickup.draw), :161 (Powerup.draw) — all use `ctx.translate(this.x, bobY)` dropping `this.y`, so every pickup renders along the top of the arena while collection uses the real `p.y`.

Fix all three: `ctx.translate(this.x, this.y + bobY)`.

- [ ] **Step 6: Clone contact cooldown**

Read powerups.js:109-116 (Clone contact damage, drains `hp -= e.damage * 0.2` every frame). Add a cooldown mirroring the player's 0.5s contact cooldown (enemy.js:748-755):
```js
// constructor: this.contactCd = 0;
// update: this.contactCd -= dt;
// overlap branch:
if (this.contactCd <= 0 && p.hp > 0) {
  p.hp -= e.damage * 0.2;
  this.contactCd = 0.5;
}
```

- [ ] **Step 7: Powerup buffs actually apply**

Read main.js:292-303 — on pickup it sets `state.player.dmgBuff`/`speedBuff`/`shieldHp`, but KatanaPlayer never reads them (and there's no expiry).

Wire them in katana-player.js:
- Constructor: `this.dmgBuff = 0; this.speedBuff = 0; this.dmgBuffTimer = 0; this.speedBuffTimer = 0; this.shieldHp = 0;`
- `update()`: decay `dmgBuffTimer -= dt; if (dmgBuffTimer <= 0) dmgBuff = 0;` (same for speedBuff).
- Damage: in the pistol/sword/counter damage application, multiply by `(1 + this.dmgBuff)`.
- Speed: movement speed multiply by `(1 + this.speedBuff)`.
- `takeDamage`: consume shield first:
```js
if (this.shieldHp > 0) {
  this.shieldHp -= damage;
  if (this.shieldHp <= 0) { damage = -this.shieldHp; this.shieldHp = 0; }
  else damage = 0;
}
```
- main.js:292-303: set the timers from the pickup's duration field (read powerups.js Powerup class for a duration property; default 5s if none: `state.player.dmgBuffTimer = p.duration || 5`).

- [ ] **Step 8: Character gimmicks work**

data/characters.js:6 — `-1` (Negative One): `doubleDmg: true, valueHp: true`, desc "2× damage, but damage reduces value instead of HP".
data/characters.js:8 — `i` (Imaginary): `phasing: true`, desc "Phases solid/intangible; dash grants extended pass-through".

Implement in katana-player.js (consume `charCfg`, which is already set from CHARACTERS):
```js
// damage multipliers (pistol/sword/counter): if (this.charCfg.doubleDmg) dmg *= 2;
// valueHp: damage reduces value first, then HP:
//   in takeDamage, if (this.charCfg.valueHp && this.value > 0) {
//     const absorbed = Math.min(damage, this.value); this.value -= absorbed; damage -= absorbed;
//   }
// phasing: dash grants full-duration pass-through:
//   in takeDamage guard: if (this.dashTimer > 0 && this.charCfg.phasing) return;
//   (read how dashTimer/dashDuration are tracked and reuse DASH_IFRAME logic)
```
Match the actual field names (read katana-player.js:34-81 constructor where charCfg is consumed for startValue/clone). Add a test: `-1` takes damage → value drops first, hp unchanged; `i` takes damage during dash → no damage.

- [ ] **Step 9: Regression tests**

Add to player.test.js or a new combat.test.js (follow existing test style):
- jump does not grant full-airtime invincibility (player with hp 70, `player.jumping = true`, `takeDamage(10)` → hp 60)
- dash contact hits each enemy once (two enemies in path, call the main.js:323-329 block or `player.dash()` + update; assert enemy hp delta is single-hit, hitstop set once)
- dash direction follows rebound keys (set `window.keyBindings.moveLeft = 'l'`, press `l`, assert dash direction — match how movement tests are written)
- counter without target does not consume the swing (call `swingSword(0)` with `perfectDodgeWindow > 0`, no enemies → cooldown NOT set / attack still resolves)
- pickups draw at their y (mock ctx translate calls; assert translate called with `this.y + bobY`)
- powerup buffs: set `dmgBuff=1, dmgBuffTimer=5`, pistol damage ×2; shieldHp absorbs damage
- `-1` valueHp and `i` phasing per Step 8

- [ ] **Step 10: Verify**

Run: `npx vitest run && node build.js` — all green.

---

### Task B5: Frame-rate independence (dt normalization)

**Files:**
- Modify: `js/enemy.js`, `js/boss.js`, `js/enemy-projectile.js`, `js/effects.js`, `js/__tests__/enemy.test.js`, `js/__tests__/boss.test.js`

**Interfaces:**
- Consumes: `dt` (seconds) already passed to `update(dt)`; convention `* dt * 60`
- Produces: enemy/boss/projectile movement identical at 30/60/144 Hz; FloatingText motion normalized

- [ ] **Step 1: Enemy movement**

Read enemy.js `update(dt)` and find every movement line (`this.x += ...`, `this.y += ...`, per-frame teleports for dasher). Lines identified by the audit: 519-521 (chase), 562, 573, 591, 597, 611-612, 625, 637, 650, 681, 690, 709, 725. Multiply each frame-rate-dependent quantity by `dt * 60`, e.g.:
```js
this.x += (dx / d) * this.speed * dt * 60;
```
For the dasher teleport: it should be interval-based (teleport when a timer expires) — if it's per-frame constant speed, apply `* dt * 60`; if it teleports every N frames, convert to a timer (`this.dashTimer -= dt`). Read the actual code and normalize to time.

- [ ] **Step 2: Boss movement**

Same treatment for boss.js:166-190 (movement `this.x += ...` per frame).

- [ ] **Step 3: Projectiles**

enemy-projectile.js:17-21 (`this.x += this.vx; this.y += this.vy`) → `this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;` (read the full update to confirm dt is available; if not, add the parameter and update the caller).

- [ ] **Step 4: FloatingText motion**

effects.js:186-217:
- `this.y += this.vy;` → `this.y += this.vy * dt * 60;`
- `this.vy *= 0.92;` → `this.vy *= Math.pow(0.92, dt * 60);`
- target mode (`this.size -= 0.3` per frame, :186) → `this.size -= 0.3 * dt * 60;`
- MathSymbol drift (effects.js:246 `floatDir += 0.001`) → `floatDir += 0.001 * dt * 60;`
(Read the actual update signature — it receives dt. Preserve all behavior otherwise.)

- [ ] **Step 5: Regression tests**

- enemy.test.js: enemy update with `dt = 1/60` × 60 frames vs `dt = 1/144` × 144 frames ends at approximately the same position (tolerance ±2px).
- boss.test.js: same for boss chase.
- enemy-projectile: same for projectile travel distance.

- [ ] **Step 6: Verify**

Run: `npx vitest run && node build.js` — all green.

---

### Task B6: Rest duration matches the rest bar

**Files:**
- Modify: `js/main.js` (rest state around main.js:206-211 — the `restDuration`/`waveTimer < 2` region; Agent 1's region)
- Modify: `js/__tests__/wave.test.js`

**Interfaces:**
- Consumes: `state.restDuration`, `state.waveTimer`, rest bar draw at main.js:408-417
- Produces: rest bar and actual rest duration agree

- [ ] **Step 1: Align duration**

Read main.js:200-220. Current: `restDuration = 6` (main.js:206) but rest ends when `waveTimer < 2` (main.js:209-211) — the 6s bar refills in 2s.

Fix: set `restDuration = 2` at main.js:206 so the bar (drawn as `progress = waveTimer / restDuration`, main.js:408-417) matches reality. If the draw uses a different formula, adjust so `waveTimer / restDuration` = 1 at rest end.

- [ ] **Step 2: Regression test**

wave.test.js: start a rest (`state.waveState = 'rest'`, `state.restDuration = 2`), advance `update(2.1)` and assert the next wave started (waveState === 'active' or wave incremented — read the existing wave tests and match their style).

- [ ] **Step 3: Verify**

Run: `npx vitest run && node build.js` — all green.

---

### Task B7: Pause actually pauses audio

**Files:**
- Modify: `js/audio.js`
- Modify: `js/main.js` (pause toggle region — main.js:576-584 and 842-849; Agent 1's region)
- Modify: `js/__tests__/audio.test.js`

**Interfaces:**
- Consumes: the WebAudio `AudioContext` created in `initAudio()` (audio.js:6-9); pause toggle in main.js
- Produces: heartbeat/music/tones stop during pause, resume after

- [ ] **Step 1: Add suspend/resume API to audio.js**

```js
export function suspendAudio() {
  try {
    const ctx = getContext();   // whatever the internal accessor is
    if (ctx && ctx.state === 'running') ctx.suspend();
  } catch (e) { /* noop */ }
}

export function resumeAudio() {
  try {
    const ctx = getContext();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  } catch (e) { /* noop */ }
}
```
(Read audio.js for the actual context accessor — there may not be a `getContext`; adapt.)

- [ ] **Step 2: Wire into the pause toggle**

In main.js where `state.paused` is set true/false (read the toggle at main.js:576-584 and 842-849):
```js
state.paused = true;  suspendAudio();
// ...
state.paused = false; resumeAudio();
```

- [ ] **Step 3: Suspend on tab hidden**

Add a `visibilitychange` listener in main.js (or audio.js): when `document.hidden`, `suspendAudio()`; on visible, `resumeAudio()` (only when not paused — check `state.paused`).

- [ ] **Step 4: Regression test**

audio.test.js: after `initAudio()`, `suspendAudio()` sets mock context state to 'suspended' and `resumeAudio()` back to 'running'. (This requires the setup.js AudioContext mock to expose `state`/`suspend`/`resume` — the restructure plan R6 Step 3 adds that; if the mock isn't updated yet, add `state: 'running', suspend: () => {}, resume: () => {}` to setup.js in this task instead.)

- [ ] **Step 5: Verify**

Run: `npx vitest run && node build.js` — all green.

---

### Task B8: UI & rendering correctness (flutter, shake, flash, nameplate, key capture)

**Files:**
- Modify: `js/camera.js`
- Modify: `js/effects.js` (floating-text collision — motion is B5's job, offsets are here)
- Modify: `js/ui.js` (updateHUD label consistency, boss HP bar wiring, showBossNameplate)
- Modify: `js/main.js` (ONLY: initGame reset region 92-136, gameLoop/draw region 346-560, key-capture region 715-851)
- Modify: `css/style.css`
- Modify: `index.html`
- Modify: `js/__tests__/bugs.test.js`, `js/__tests__/ui` (create if the existing suite has none — check first)

**Interfaces:**
- Consumes: `state.screenShake`, `screenShakeX/Y`, `cameraZoom`, `flashAlpha`, `vignetteAlpha`, `perfectDodgeTimeDilation`; `Camera.apply/reset` (camera.js)
- Produces: flash visible; shake/zoom/flash decay frame-rate independent; accessibility mode leaves no offset leak; canvas HUD (combo, rest bar, low-HP) static like the DOM HUD (no flutter); floating text doesn't jitter sideways; restart starts clean; boss nameplate correct with working HP bar; key capture has no listener leaks; CSS deduplicated

- [ ] **Step 1: Flash renders above the background**

Read camera.js:30-43 (`Camera.apply`) — the flash fill (camera.js:39-42, `rgba(255,255,255,flashAlpha)`) is drawn BEFORE the opaque background fill in main.js:484, so it's never visible.

Fix: remove the flash fill from `Camera.apply`. In main.js `gameLoop` (read the draw section around main.js:452-555), after `Camera.reset(ctx)` (main.js:508) and BEFORE the screen-space passes, draw:
```js
if (state.flashAlpha > 0) {
  ctx.fillStyle = `rgba(255,255,255,${state.flashAlpha})`;
  ctx.fillRect(0, 0, W, H);
}
```

- [ ] **Step 2: dt-normalize shake/zoom/flash decay**

camera.js:15 `state.screenShake *= 0.85;`, :22 `cameraZoom *= 0.9;`, :26 `flashAlpha *= 0.9;` — all per-frame (30fps ≠ 144fps).

Fix (dt is already passed to Camera.update(dt) at camera.js:14):
```js
state.screenShake *= Math.pow(0.85, dt * 60);
// same pattern for cameraZoom (0.9) and flashAlpha (0.9)
```
Verify all three uses of `dt` inside camera.js (it's currently unused there — the audit noted it).

- [ ] **Step 3: Accessibility mode leaks no camera offset**

camera.js:6-11 — the reduce-motion branch zeroes `screenShake`, `cameraZoom`, `flashAlpha` but not `screenShakeX`/`screenShakeY` (only the else-branch at :18-19 does). Add to the accessibility branch:
```js
state.screenShakeX = 0;
state.screenShakeY = 0;
```

- [ ] **Step 4: Split world vs screen rendering (kill the canvas UI flutter)**

Read main.js:346-448 (`draw()`) and 452-555 (`gameLoop`). Currently combo counter (main.js:358-395), rest UI (main.js:397-418), and grid/ruler (main.js:420-447) all render inside the camera transform — they shake/pulse while the DOM HUD is static, which is the "UI flutter".

Restructure:
- `draw()` keeps only world-space content (mathSymbols, hazards, pickups, powerups, enemies, projectiles, particles, player, clone, floatingTexts, grid/ruler — whatever is anchored in the arena).
- Move combo counter and rest UI INTO the screen pass in `gameLoop` after `Camera.reset(ctx)` (main.js:508), alongside the time-dilation overlay (main.js:510-529) and low-HP warning (main.js:531-551). They keep their screen-space coordinates (`W/2, 60` etc.).
- Sub-pixel the combo pulse: `comboPulse` (main.js:360) offsets of ±2px → scale to ±0.5px or remove the translate entirely and scale-only.

- [ ] **Step 5: Floating text — stable collision offsets**

effects.js:202-217 — `FloatingText.draw()` recomputes overlap offsets from live positions each frame (sideways judder) and is O(n²).

Fix: move the offset computation into `FloatingText.update(dt)` — compute once per update (same O(n²), but stable for a frame, and only over visible texts) and store `this._offsetX`; `draw()` uses `this._offsetX`. This keeps texts from overlapping while eliminating per-frame jitter.

- [ ] **Step 6: Canvas/DOM alignment**

css/style.css:22 `#gameCanvas { border: 2px solid #333 }` + fixed 1000×700 (style.css:24-25) + `box-sizing: border-box` (style.css:1) → the canvas renders in a 996×696 box while `#ui-overlay` aligns to the wrapper (2px offset + squish).

Fix: replace the border with an outline (does not affect layout):
```css
#gameCanvas { border: none; outline: 2px solid #333; }
```
And make the canvas fit smaller viewports without clipping (body is `overflow: hidden`, style.css:10):
```css
#gameCanvas { max-width: calc(100vw - 4px); max-height: calc(100vh - 4px); width: auto; height: auto; aspect-ratio: 10 / 7; }
```
(Read the actual wrapper/UI-overlay CSS around style.css:10-38 and adapt so the overlay and canvas stay aligned at any size. If `#ui-overlay` uses absolute positioning over the canvas, ensure it matches the canvas box.)

- [ ] **Step 7: Boss nameplate + HP bar**

- boss.js:87-90 (die) hides the nameplate unconditionally; on the wave-15 split (boss.js:228-230) the splitter dies without `die()` so the nameplate stays — and the first surviving copy's death hides it while the second lives. Fix: hide the nameplate only when NO boss with `hp > 0` remains in `state.enemies`:
```js
// in Boss.die() instead of hideBossNameplate():
const anyBossLeft = state.enemies.some(e => e.isBoss && !e.dead && e.hp > 0);
if (!anyBossLeft) hideBossNameplate();
```
(Boss instances — check whether they have an `isBoss` flag or use `instanceof`; read boss.js. Also handle the splitter path at boss.js:228-230 so the nameplate survives the split correctly.)
- Wire the DOM HP bar: `#boss-hp-container`/`#boss-hp-bar` (index.html:249) are never updated. In `updateHUD()` (ui.js:57-121), when `state.bossActive`, find the live boss (`state.enemies.find(e => e.isBoss && !e.dead)`), set the container `.hidden = false`, `#boss-hp-bar` width to `(hp/maxHp*100)%`, and hide the container when no boss is alive.

- [ ] **Step 8: Key-capture listener leak**

Read main.js:740-768 (`startKeyCapture`) and :837-840 (close). The document-level `keydown`/`mousedown` handlers are only removed after the first captured key — closing the panel leaves them armed, and re-opening stacks duplicates.

Fix: store the handler pair and remove on close + re-entry guard:
```js
let captureHandlers = null;
function startKeyCapture(...) {
  if (captureHandlers) return;   // already capturing
  const onKey = (e) => { ... }; const onMouse = (e) => { ... };
  captureHandlers = { onKey, onMouse };
  document.addEventListener('keydown', onKey);
  document.addEventListener('mousedown', onMouse);
}
function stopKeyCapture() {
  if (!captureHandlers) return;
  document.removeEventListener('keydown', captureHandlers.onKey);
  document.removeEventListener('mousedown', captureHandlers.onMouse);
  captureHandlers = null;
}
```
Call `stopKeyCapture()` from the close path (:837-840) and after a successful capture. Read the actual structure and adapt — the captured key only applies to the button being configured.

- [ ] **Step 9: initGame resets all camera FX**

main.js `initGame()` (92-136) resets `hitstop` (:122) and `flashAlpha` (:123) but not the rest. Add:
```js
state.screenShake = 0;
state.screenShakeX = 0;
state.screenShakeY = 0;
state.cameraZoom = 1;
state.vignetteAlpha = 0;
state.perfectDodgeTimeDilation = 0;
state.paused = false;
```

- [ ] **Step 10: HUD label consistency**

index.html:26 initial `#player-hp` text says "Vitality: 100 / 100" but updateHUD (ui.js:92) writes "HP: 70/70" — update the HTML default to `HP: 70 / 70`. Check `#player-value` (index.html "Absorbed Value: 0") against what updateHUD writes and align.

- [ ] **Step 11: Regression tests**

- bugs.test.js: flash draws above background (call the gameLoop draw path or assert the flash fill is painted after Camera.reset — if gameLoop isn't directly testable, test that `Camera.apply` no longer contains a fillRect with flashAlpha and that the new screen-pass flash code exists in main.js — match the existing test style in this repo, which mocks ctx).
- key-capture: open+close the capture panel twice, assert only ONE document-level keydown listener remains (count via a spy — see how existing tests attach spies).
- boss nameplate: split boss → nameplate still visible while copies live, hidden after all die.
- shake decay: `state.screenShake = 10; Camera.update(1/60)` × 60 vs `Camera.update(1/144)` × 144 → same residual shake (±0.001).

- [ ] **Step 12: Verify**

Run: `npx vitest run && node build.js` — all green.

---

### Task B9: CSS duplication cleanup (visual correctness)

**Files:**
- Modify: `css/style.css`

**Interfaces:**
- Consumes: B8 Step 6/10 changes
- Produces: one definition per selector; the mode-select visual matches the intended (later) design

- [ ] **Step 1: Collapse duplicate blocks**

Collapse these duplicates, keeping the LATER block (the currently-winning one), and ensure the mode buttons look consistent:
- `#mode-select` (style.css:626 vs :1067)
- `.mode-btn` (:632 vs :1068)
- `.mode-btn.selected` (:644 vs :1080)
- `#show-key-bindings` (:680 vs :1146)

- [ ] **Step 2: Verify**

Run: `npx vitest run && node build.js` — green. Also visually confirm nothing depends on the earlier blocks (grep for the class names in index.html).

---

### Task B10: Final playability verification

**Files:** none (verification only)

- [ ] **Step 1: Full suite + rebuild**

```bash
node build.js
npx vitest run
```
Expected: all green, bundle in sync.

- [ ] **Step 2: Manual playthrough checklist** (open index.html in a browser, or drive via happy-dom where possible)

- Begin a run → no console errors on frame 1
- Move (WASD), dash (SHIFT), jump (SPACE), shoot (click), slash (click) — all respond; rebind a key in settings and confirm dash follows it
- Kill a prime enemy with 3 rapid hits → it dies
- Kill an imaginary enemy during its solid window → it takes damage
- Explosive enemy: stand next to it when the fuse ends → you take AoE damage + explosion FX
- Pick up a damage/speed powerup → damage numbers and speed visibly change
- Pick up a medkit → HP restored
- Play as `-1`: damage reduces value before HP; play as `i`: dash passes through enemies
- Wave 15 boss (Multiplier Court): kill both split copies → score/absorb granted ONCE, nameplate hides only when both are dead, boss HP bar fills correctly
- Rest between waves: bar fills over exactly the rest duration
- Death: game-over screen appears (no freeze), restart button works, new run starts with NO leftover shake/zoom, HUD not ghosting
- Pause during a wave → music/heartbeat stops; resume → continues
- Screen shake: no canvas HUD flutter during shake; flash effect visible on wave transitions/perfect dodges
- 144Hz monitor test if available: enemy speed identical to 60Hz

- [ ] **Step 3: Report**

Summarize: every fix applied with file:line, test count before/after, and any playthrough check that still fails (with reproduction steps).
