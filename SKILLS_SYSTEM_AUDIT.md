# Player Skills System & Data Definitions — Exploration Audit

**Scope:** Player skills system inventory (to comment out), enemy data structures (to extend), and coupling to the game loop.
**Working dir:** `/home/ah64/Documents/NumberZero`
**Important architecture note:** The repo is built by `build.js` into a single bundled artifact `js/game.js` (concatenation of all modules, `index.html` line 278 only loads `js/game.js`). Therefore `js/game.js` is a GENERATED mirror of the source modules and must NOT be hand-edited for the refactor — edit the modular sources instead, then rebuild. All line numbers below are the modular source files (which are what to comment out). A parallel map to `js/game.js` is given at the end.

---

## 0. Key vocabulary / naming caveat (READ FIRST)

The token `skill` appears in the codebase but **refers to ENEMY skills**, not player skills:
- `js/enemy.js` `useSkills(dt, player, d)` (lines 711–741) and `this.skillTimer`/`this.skillCooldown` (lines 137–138) — these are ENEMY abilities (spawning fodder, ledger stacks, split fire).
- `js/ui.js` `updateCooldownRadials` references `getElementById('skill-${id}')` (line 239) but `id` here is `gun/dodge/overflow/infinity` — it is the HUD cooldown ring for player ACTIONS, not a "skill system".

There is **no file literally named `skills.js`** and **no `SKILLS` / `playerSkills` object**. The "player skills system" = the Player class's combat/ability methods + the data that configures them (OPERATORS, SPECIALIZATION_TREES/CHOICE_POOL) + their call-sites. This is what the refactor must comment out.

**Files that are NOT player skills (KEEP):** `js/powerups.js` (Pickup/Powerup/Clone/ledger pickups), `data/relics.js` `RELICS` (passive relics — separate system, see §3), `data/lore.js`, `data/weapons` n/a.

---

## (a) INVENTORY OF THE PLAYER SKILLS SYSTEM (comment-out targets)

### A1. Primary source: `js/player.js` (entire `Player` class, lines 11–1085)

The whole file is one `export class Player`. The combat/ability surface to disable:

| Method / block | Lines | Role (to comment out) |
|---|---|---|
| `constructor` ability fields | 11–100 | Many fields are skill state: `operators` (45), `activeOpIndex` (46), `overflowCharges` (47), `gunCooldown` (63), `swordComboStep/Count/Window` (64–65, 83–84), `infinityMeter/Max/Charged` (60–62), `dashCooldown/Timer/Dir` (26–28), `slashActive/Radius` (33–34), `specializations` (42), `perfectDodgeWindow/perfectDashWindow` (87–88), `dashRangeBonus/dashing` (89–90), etc. Core-position/hp fields (14–22, 36–41) can stay. |
| `update(dt)` | 102–292 | Contains dash movement (131–190), perfect-dodge/overflow/infinity logic (195–230), phasing (231–237), **milestone → specialization-choice dispatch** via `CustomEvent('show-specialization-choice')` (278–281), trails. |
| `shootGun(angle)` | 294–312 | GUN (ranged pistol) entry — perfect-dodge counter path + `fireGun`. |
| `fireGun(angle)` | 314–362 | Gun firing, operator-driven (beam/burst/missile/shotgun/magic). |
| `fireBeam(angle, dmg)` | 364–468 | Gun beam + relic echoes (ricochet, operatorEcho, gunSplit). |
| `attackSword(angle)` | 470–499 | SWORD (melee) entry. |
| `attack(angle)` | 501–551 | Sword/operator melee arc, parry window (`=`), slash hit dispatch. |
| `checkSlashHit(op)` | 553–628 | Melee slash hit resolution, operator effects, combo shield. |
| `applyMeleeDamage(enemy, op)` | 630–664 | Melee damage + momentum/carried-remainder relics. |
| `executeCounterStrike(enemy)` | 666–701 | Perfect-dodge counter. |
| `dash()` | 703–762 | DASH skill + perfect dodge setup. |
| `perfectDash(enemy)` | 764–791 | Dash damage on enemy. |
| `swapOperator()` | 793–800 | Operator stance swap. |
| `activateOverflow()` | 802–809 | Overflow skill. |
| `activateInfinityBurst()` | 811–823 | Infinity burst skill. |
| `hasRelic(id)` | 825–827 | Relic check (kept usable — relics are a separate system; see §3). |
| `relicVFX(color)` | 831–834 | Relic visual (keep — tied to relics). |
| `takeDamage(dmg)` | 836–942 | Health/damage; references parry/overflow/relics/specialization. Keep core, the relic/overflow/specialization branches can be stubbed. |
| `draw()` | 944–1085 | Player rendering (slash arc, dash ghosts, auras). |

> Note: `js/powerups.js` is imported and defines `Clone`, `Pickup`, `Powerup`, `LedgerFragmentPickup`. These are NOT skills — **keep**, but `Clone` is spawned only when `charCfg.clone` (character "½"), so it is character-gated, not skill-gated.

### A2. Data-driven skill config

- **`data/operators.js`** (whole file, lines 1–7): `OPERATORS` object = the player's 5 "stances" (`add/subtract/multiply/divide/equals`), each with `gunType` (`beam/shotgun/burst/missile/magic`), `weaponDesc`, `dmg`, `arc`, `cooldown`, `knockback/pullForce/splitCount/parryWindowMs`. **This is the old skill/weapon config — comment out or replace.**
- **`data/relics.js`**:
  - `SPECIALIZATION_TREES` (lines 39–44): `reaper/gunner/phantom/battlemage` — the specialization "skill trees". **Comment out.**
  - `CHOICE_POOL` (lines 15–34): contains tree-exclusive build picks (`reaperVamp`, `reaperBomb`, `gunnerSplit`, `gunnerRapid`, `phantomTrail`, `phantomIframe`, `mageDmg`, `mageValue`) that apply gun/sword/dash/overflow bonuses. **Comment out the tree-exclusive entries** (the generic ones like `magnitude/velocity/tempo/relic` are arguably non-skill stats — flag for review).
  - `RELICS` (lines 1–13): passive relics — **KEEP (separate system, §3)**.
- **`data/characters.js`** (lines 3–9): `CHARACTERS` with per-character flags `doubleDmg`, `valueHp`, `phasing`, `clone`, `absorbMult` — these gate skill behavior (phasing dash, value-as-HP). **Comment out the flag-driven branches** in player.js; the character list can remain.
- **`data/keys.js`** (lines 1–25): `DEFAULT_KEYS` / `KEY_LABELS` map actions `gun/sword/dash/swapOperator/overflow/infinityBurst` to keys. **These action bindings wire the skills into input — disable the skill actions here / in `main.js`.**

### A3. Call-sites in other files (must be disabled too)

**`js/main.js`** (the active entry point; imports `Player` from `./player.js` line 4, `Clone, LedgerFragmentPickup` from `./powerups.js` line 5):
- `initGame()` (92–136): creates `state.player = new Player(...)` (95) and conditionally `state.clone = new Clone(...)` (97–99). Player creation stays; clone creation stays (character-gated).
- `update()` loop (138–344): `state.player.update(playerDt)` (232); `if (state.player.attackDuration > 0) state.player.checkSlashHit()` (331–333); dash contact damage `state.player.dashTimer > 0` block (323–329). **Disable the skill-driven player updates.**
- `handleAction(action)` (564–572): calls `state.player.dash()`, `swapOperator()`, `activateOverflow()`, `activateInfinityBurst()`. **Comment these cases.**
- `mousedown` handler (620–629): calls `state.player.shootGun(angle)` (gun) and `state.player.attackSword(angle)` (sword). **Comment these calls.**
- `keydown`/`findActionForKey` use `keyBindings` (from `data/keys.js`) to route to `handleAction`.

**`js/ui.js`**:
- `updateCooldownRadials(p)` (231–251): reads `p.gunCooldown`, `p.dashCooldown`, `p.overflowActive`, `p.infinityMeter` and updates `skill-${id}` HUD cards. **Comment out (HUD for old skills).**
- `applyChoice(choice)` (396–469): switch applies gun/sword/dash/tree bonuses (`dashTrail`, `comboShield`, `gunSplit`, etc.). **Comment out the skill-affecting cases.**
- `applySpecializationChoice(treeId, milestone)` (583–613): applies tree base bonuses. **Comment out.**
- `showSpecializationChoiceScreen` (534–577) and the `document.addEventListener('show-specialization-choice', ...)` in `main.js` (833–835): drive the old tree UI. **Disable.**

**`js/__tests__/player.test.js`**, **`regression.test.js`**, **`choices.test.js`**, **`relics.test.js`**, **`data.test.js`** reference these abilities (`player.dash()`, `dashTimer`, `dashCooldown`, `swordComboStep`, `applyChoice({id:'dashTrail'})`, operator counts). **These tests will fail once skills are commented out — they must be updated/disabled in the same refactor.**

### A4. Parallel map in generated `js/game.js` (DO NOT hand-edit; rebuild after source edits)

`build.js` concatenates modules in this order (build.js lines 8–29), so `js/game.js` mirrors:
- `class Enemy` 1599–2602 (includes `useSkills` 2296 — **enemy** skills, leave alone).
- `class Player` **3079 → end** (mirror of `js/player.js`).
- `function updateCooldownRadials` 4483–4503 (mirror of `js/ui.js`).
After commenting the modular sources, run `node build.js` to regenerate `js/game.js`.

### Summary of what to comment out (as a whole)
1. `js/player.js` combat/ability methods (A1).
2. `data/operators.js` (whole).
3. `data/relics.js` `SPECIALIZATION_TREES` + tree-exclusive `CHOICE_POOL` entries (keep `RELICS`).
4. `js/main.js` call-sites: `handleAction` skill cases, mouse gun/sword calls, specialization-choice listener.
5. `js/ui.js` `updateCooldownRadials`, `applyChoice` skill cases, `applySpecializationChoice`, `showSpecializationChoiceScreen`.
6. `data/characters.js` skill-flag branches (keep list).
7. Affected unit tests.

**Keep (separate systems):** `js/powerups.js`, `data/relics.js RELICS`, `data/lore.js`, basic movement/HP in player, enemy code.

---

## (b) ENEMY DATA STRUCTURES + ADDING melee-sword / ranged-pistol ARCHETYPES

### B1. How enemies are defined (data-driven + per-type code branches)

**Data template — `data/enemies.js`:**
- `ENEMY_TYPES` (lines 11–23): array of 11 base archetype templates. Each entry schema:
  ```js
  { id, class: 'standard'|'fodder'|'elite', weight,
    hpMult, hpFlat, speedMin, speedScale, speedCap,
    sizeBase, sizeScale, sizeCap, dmgMult,
    // optional type-specific fields:
    shootInterval, preferredDistMin, preferredDistRange, // ranged
    shieldHp, dashCooldown, dashRange, dashWindup,       // movement
    bombInterval, bombFuse, bombRadius,                  // bomber
    voidInterval, voidRadius, voidDuration, explodeTimer, isElite }
  ```
- `ANOMALY_MODIFIERS` (25): `['recursive','irrational','complex','primeTouched']`.
- `ENEMY_UNLOCK_WAVE` (27–30): per-id wave gate (`fraction:5, dasher:6, bomber:9, voidcaller:14, ...`).
- `NUMBER_FONTS` (1–7), `MATH_SYMBOLS` (9).

**Wave gating + weighting — `js/enemy-utils.js`:**
- `pickEnemyType(wave)` (27–57): pushes available type ids by wave thresholds, builds a `weights` map, returns a weighted-random type. **This is where a new archetype is registered for spawning.**

**Per-type behavior — `js/enemy.js` `class Enemy`:**
- Constructor branches (15–119): set `hp/speed/size` + type-specific init (e.g., `shooter` → `shootTimer`, `preferredDist`; `dasher` → `dashTimer`, `dashRange`).
- `update(dt)` branches (≈482–709): movement + ability per type. **Ranged example:** `shooter` (lines 496–540) keeps preferred distance and on `shootTimer<=0` spawns `new EnemyProjectile(this.x,this.y,angle,this.value)` (line 520). **Melee example:** `dasher` (lines 587–608) windup then lunges `this.x += ...*this.dashRange`.
- `useSkills(dt, player, d)` (711–741): periodic enemy skills (normal spawns fodder, tank ledger stacks, shooter splitFire).
- `draw()` branches (743–929): per-type telegraphs (shooter wind-up ring 835–844, dasher windup 879–887).
- `this.damage` computed at line 121 from value + `getDamageMult()`.

**Existing archetypes relevant as templates:**
- **Ranged:** `shooter` (EnemyProjectile bullets, keep-distance). → template for **ranged-pistol**.
- **Melee lungers:** `dasher` (telegraph + dash), `elite` (surge). → templates for **melee-sword**.
- `class` field distinguishes `standard/fodder/elite` (used by `getClass`).

### B2. Where to ADD the two new archetypes

Add to **all** of these; otherwise the enemy will be undefined at spawn/update/draw:

1. **`data/enemies.js` `ENEMY_TYPES`** — append two entries:
   ```js
   { id: 'swordMelee', class: 'standard', weight: 0.12,
     hpMult: 1.5, hpFlat: 4, speedMin: 1.0, speedScale: 0.025, speedCap: 1.6,
     sizeBase: 22, sizeScale: 0.4, sizeCap: 26, dmgMult: 0.4,
     meleeRange: 70, swordWindup: 0.5, swordDamageMult: 1.2 },
   { id: 'pistolRanged', class: 'standard', weight: 0.12,
     hpMult: 1.2, hpFlat: 3, speedMin: 0.5, speedScale: 0.015, speedCap: 1.0,
     sizeBase: 22, sizeScale: 0.4, sizeCap: 25, dmgMult: 0.3,
     shootInterval: 1.6, preferredDistMin: 180, preferredDistRange: 80,
     bulletSpeed: 6, bulletDamageMult: 0.5 },
   ```
2. **`data/enemies.js` `ENEMY_UNLOCK_WAVE`** — add `swordMelee: <wave>`, `pistolRanged: <wave>` if you want wave gating (optional).
3. **`js/enemy-utils.js` `pickEnemyType`** — add to the `types.push(...)` thresholds (e.g., `if (wave >= 5) types.push('swordMelee','pistolRanged')`) and add weights for both ids in the `weights` map (lines 43–48).
4. **`js/enemy.js` constructor** (~lines 85–119 area) — add `else if (this.type === 'swordMelee') { ...init swordWindup, meleeRange }` and `else if (this.type === 'pistolRanged') { ...init shootTimer, preferredDist }`.
5. **`js/enemy.js` `update`** (~482–709) — add a `swordMelee` melee-lunge branch (model on `dasher` 587–608 but with a sword windup + short-range slash dealing contact damage) and a `pistolRanged` branch (model on `shooter` 496–540, spawning `EnemyProjectile` with `bulletSpeed`/`bulletDamageMult`).
6. **`js/enemy.js` `draw`** (~743–929) — add telegraph branches (sword wind-up arc; pistol aim line) modeled on `shooter` (835) / `dasher` (879).
7. **`js/__tests__/data.test.js`** — update `ENEMY_TYPES` length assertion (line 47 currently `toHaveLength(11)` → 13) and `ids.toContain('swordMelee'/'pistolRanged')` (49–59); `ENEMY_UNLOCK_WAVE` length (line 88, currently 9) if you added unlock entries.

> Note: `EnemyProjectile` (`js/enemy-projectile.js`) already exists and is imported in `js/enemy.js` (line 4) — reuse it for the pistol archetype rather than creating a new projectile class.

---

## (c) COUPLING BETWEEN SKILLS AND THE GAME LOOP

The game loop is `gameLoop(time)` → conditional `update(worldDt, dt)` in **`js/main.js`** (502–504, 138–344). Coupling points that wire skills into gameplay:

1. **`state.player.update(playerDt)`** (`main.js:232`) drives ALL player ability timers (dash, overflow, infinity, perfect-dodge, phasing, combo, trail). Commenting out player ability logic here stops skill ticking.
2. **`state.player.checkSlashHit()`** (`main.js:331`) — triggered every frame while `attackDuration>0`; this is the melee sword resolution. Must be disabled with the sword skill.
3. **Dash contact damage** (`main.js:323–329`) — `if (state.player.dashTimer > 0)` damages nearby enemies; coupled to `player.dash()`.
4. **Input dispatch** (`main.js:564–629`) — `keydown`→`findActionForKey`→`handleAction` and `mousedown`→`shootGun`/`attackSword`. These are the only external triggers for skills. Disabling them decouples input from skills.
5. **Specialization event** — `player.update` dispatches `CustomEvent('show-specialization-choice')` (`player.js:279`, `main.js:833` listener) → `showSpecializationChoiceScreen` (`ui.js:534`). Coupled chain: player milestone → UI tree screen → `applySpecializationChoice` (`ui.js:583`).
6. **HUD coupling** — `updateHUD()` (`ui.js:16`) calls `updateCooldownRadials(p)` (`ui.js:228, 231`) which reads `p.gunCooldown/p.dashCooldown/p.overflowActive/p.infinityMeter` and manipulates `skill-${id}` DOM cards. Tightly bound to the old skills; comment out together.
7. **State container** (`js/state.js`) holds `powerups: []` (8) and `clone: null` (10) shared by skills + powerups; no skill-only state fields, so commenting skills leaves state clean.

**Decoupling checklist for the refactor:** disable (i) `player.update` ability branches, (ii) `checkSlashHit` call, (iii) dash-contact block, (iv) `handleAction` skill cases + mouse gun/sword, (v) specialization event/listener/UI, (vi) `updateCooldownRadials`. Keep `state.player` position/HP and the render call.

---

## Quick reference — file/line index

| Concern | File | Lines |
|---|---|---|
| Player class (skills) | `js/player.js` | 11–1085 (methods 294–823) |
| Operators (skill config) | `data/operators.js` | 1–7 |
| Specialization trees / tree choices | `data/relics.js` | 15–44 |
| Relics (KEEP) | `data/relics.js` | 1–13 |
| Character skill flags | `data/characters.js` | 3–9 |
| Key bindings (skill actions) | `data/keys.js` | 1–25 |
| Player update/dash/checkSlashHit in loop | `js/main.js` | 232, 323–329, 331–333 |
| Skill input call-sites | `js/main.js` | 564–572, 620–629, 833–835 |
| HUD cooldown radials (old skills) | `js/ui.js` | 228–250 |
| Choice/specialization apply | `js/ui.js` | 396–469, 534–577, 583–613 |
| Enemy type templates | `data/enemies.js` | 11–23, 27–30 |
| Enemy spawn weighting | `js/enemy-utils.js` | 27–57 |
| Enemy per-type behavior | `js/enemy.js` | 15–119 (ctor), 482–709 (update), 711–741 (useSkills), 743–929 (draw) |
| Generated bundle (rebuild only) | `js/game.js` | class Player 3079→end |
| Tests asserting skills/enemies | `js/__tests__/*.test.js` | player/regression/choices/relics/data |
