# NULL (NumberZero) Restructure Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the messy NULL game into clean, well-modularized code — no dead code, single sources of truth, declared state contract, hardened build pipeline, and a test suite that locks in live behavior.

**Architecture:** Keep the existing zero-dependency architecture (source modules in `js/` + `data/`, concatenated by `build.js` into the shipped bundle `js/game.js`, DOM UI + canvas rendering, global `state` object as the module contract). The restructure purges ~1,700 lines of dead code (27% of the bundle), consolidates duplicated data/config, declares the full state surface in one file, and makes the build + test tooling robust.

**Tech Stack:** Vanilla JS (ES modules, no bundler), happy-dom + vitest, custom `build.js` concatenation script.

## Global Constraints

- **NEVER hand-edit `js/game.js`** — it is a generated bundle. Always edit source modules, then run `node build.js` to regenerate. Verify with `git diff --stat js/game.js` that the bundle only changes as a consequence of source edits (and is committed in sync).
- Every task ends with: `npx vitest run` (all green) and `node build.js` (bundle rebuilt).
- The `state` object (js/state.js) is the ONLY shared contract between modules. Every property accessed on `state` anywhere must be declared in js/state.js with a default.
- No new dependencies. No emoji in code/UI strings beyond what already exists.
- Fixing bugs is NOT this plan's job (see `2026-07-31-null-bugfix.md`); this plan only removes code/data that is dead *after* the bugfix plan lands, or refactors without changing behavior. Where a behavior change is unavoidable (e.g. deleting a legacy test), it must be documented in the commit.
- Do NOT commit unless explicitly asked. Leave changes in the working tree for review.

---

### Task R1: Harden the build pipeline

**Files:**
- Modify: `build.js`
- Modify: `package.json`

**Interfaces:**
- Consumes: current `build.js` ORDER array (build.js:7-31), `index.html:282` (loads `js/game.js`)
- Produces: `npm run build` script; `build.js` fails loudly on missing input files and asserts no `import `/`export {` lines survive in the bundle

- [ ] **Step 1: Add build script to package.json**

Add to `package.json` scripts:
```json
"build": "node build.js"
```
(keep existing `test` and `test:watch` untouched)

- [ ] **Step 2: Harden build.js**

- Remove `'js/events.js'` from the ORDER array if present (the module is deleted in Task R3 — if it's absent, just verify).
- Before concatenating, assert every file in ORDER exists:
```js
for (const f of ORDER) {
  if (!fs.existsSync(f)) throw new Error(`build: missing input file ${f}`);
}
```
- After stripping import/export lines (build.js:44-48), assert the bundle is clean:
```js
const cleaned = src.replace(/^import\s.*$/gm, '').replace(/^export\s+\{.*\}\s*$/gm, '').replace(/^export\s+(function|class|const|let|var)\s+/gm, '$1 ');
if (/^\s*import\s/m.test(cleaned)) throw new Error('build: import statement survived bundling');
if (/^\s*export\s/m.test(cleaned)) throw new Error('build: export statement survived bundling');
```
- Keep the output path `js/game.js` unchanged.

- [ ] **Step 3: Verify idempotency**

Run: `node build.js && git diff --stat js/game.js`
Expected: bundle regenerates; if sources were untouched, `git diff` for `js/game.js` is empty (no diff = deterministic output).

- [ ] **Step 4: Verify**

Run: `npx vitest run && node build.js`
Expected: all tests pass; build succeeds with no warnings.

---

### Task R2: Declare the full state contract in state.js

**Files:**
- Modify: `js/state.js`
- Modify: `js/main.js` (only if a property it sets is moved — normally none)

**Interfaces:**
- Consumes: dynamic state props currently set outside state.js (hazards.js:8-13,44 `_pillarTimer`/`pillarZones`; main.js:173 `gridState`, 195 `gravityWells`, 201 `_arenaTimer`/`_arenaPhase`/`_arenaMargin`; main.js:229 `_heartbeatTimer`)
- Produces: `state.js` declares every property with a default; dead props removed

- [ ] **Step 1: Add missing declarations to state.js**

Append to the state object literal in js/state.js:
```js
_pillarTimer: 0,
pillarZones: [],
gridState: [],
gravityWells: [],
_gridTimer: 0,
_gravityTimer: 0,
_arenaTimer: 0,
_arenaPhase: 0,
_arenaMargin: 0,
_heartbeatTimer: 0,
```
(Verify against the actual property names used in hazards.js/main.js — grep `state\.` across js/ and add any other undeclared props found. Rule: zero undeclared props remain.)

- [ ] **Step 2: Remove dead state props**

After the bugfix plan has landed (it removes their last users), delete from state.js:
- `parryCount` (no parry exists)
- `_pendingSpec` (never read)
- `announcedMilestones` (only used by commented legacy code)
- `specializationChoiceActive` (choice screens removed)
- `takenChoices` (never read)

Verify with grep that no live code references them before deleting. If any live reference remains (e.g. a bugfix task decided to keep a system), keep the prop and note it.

- [ ] **Step 3: Document the contract**

Add a header comment to js/state.js:
```js
// state is the single shared contract between all modules.
// Every property accessed as state.<prop> anywhere in js/ MUST be declared here.
// Modules communicate ONLY through this object.
```

- [ ] **Step 4: Verify**

Add a test to `js/__tests__/state.test.js`:
```js
it('declares all props used at runtime', () => {
  expect(state._heartbeatTimer).toBe(0);
  expect(Array.isArray(state.pillarZones)).toBe(true);
  expect(state._gridTimer).toBe(0);
});
```
Run: `npx vitest run && node build.js` — all green.

---

### Task R3: Delete dead modules and files

**Files:**
- Delete: `js/events.js` (event bus, `emit` has zero call sites)
- Delete: `data/operators.js` (only read by removed epilogue + dead choice UI)
- Delete: `data/relics.js` (same)
- Modify: `js/enemy.js` (remove `import { emit } from './events.js'` at enemy.js:10)

**Interfaces:**
- Consumes: bugfix plan tasks B1/B2 (which remove the last readers of `OPERATORS`/`RELICS`), Task R4 (removes ui.js choice subsystem)
- Produces: three files gone; enemy.js imports clean

- [ ] **Step 1: Delete the three files**

```bash
git rm js/events.js data/operators.js data/relics.js
```

- [ ] **Step 2: Remove the events.js import from enemy.js**

Delete the `import { emit } from './events.js';` line (enemy.js:10). If any other file imports events.js or operators/relics data, remove those imports too (grep `events.js|operators.js|relics.js`).

- [ ] **Step 3: Verify**

Run: `node build.js` (must succeed — build ORDER updated in R1) and `npx vitest run`.
Expected: green. If a test file imports the deleted data (e.g. `data.test.js` asserting OPERATORS/RELICS), that test block must be removed in Task R6 (note it in your summary).

---

### Task R4: Purge dead code from modules

**Files:**
- Modify: `js/ui.js`
- Modify: `js/main.js`
- Modify: `js/wave.js`
- Modify: `js/effects.js`
- Modify: `js/audio.js`
- Modify: `js/katana-player.js`
- Modify: `js/enemy.js`
- Modify: `index.html`
- Modify: `css/style.css`

**Interfaces:**
- Consumes: bugfix plan B1/B2 (epilogue fixed, achievements cleaned), R3 (data files gone)
- Produces: no dead code; every remaining export has ≥1 call site (grep-verified)

- [ ] **Step 1: js/ui.js — delete the choice/relic/specialization subsystem**

Delete these functions (with their imports of `OPERATORS`, `RELICS`, `CHOICE_POOL`, `SPECIALIZATION_TREES`, and any now-unused `data/*` imports at ui.js:4-6):
- `updateCooldownRadials` (ui.js:123-142)
- `updateRelicTray` (ui.js:144-155)
- `showChoiceScreen` / `hideChoiceScreen` (ui.js:241-244, 245-277)
- `applyChoice` (ui.js:290-363)
- `grantRandomRelic` (ui.js:369-388)
- `equipRelic` (ui.js:390-398)
- `showRelicSwapScreen` (ui.js:400-426)
- `showSpecializationChoiceScreen` / `applySpecializationChoice` (ui.js:428-473, 479-509)
- Dead module vars `lastDisplayedWave`, `waveBannerTimer`, `lastKillCount` (ui.js:12-14)
- Unused import `getHpMult` (ui.js:8)

Keep: `updateHUD`, `renderAchievements`, `renderCodex`, `renderCharacterSelect`, `showEpilogue`, `showBossNameplate`, `hideBossNameplate`, `initUI` and anything else with live call sites. Grep the whole js/ tree before deleting each function; the bugfix plan may have repurposed some (e.g. if `showChoiceScreen` is re-wired, keep it — verify, then delete only what is truly unreachable).

- [ ] **Step 2: js/main.js — remove dead imports and the no-op call**

- Remove unused imports: `playDash` (main.js:6), `hideChoiceScreen`, `hideSpecializationChoiceScreen` (main.js:9), `updateRelicTray` (main.js:9), `LEDGER_FRAGMENTS` (main.js:11 — verify it's not used elsewhere in main.js first), `randInt` (main.js:2 — verify).
- Remove the `checkSlashHit()` call at main.js:331-333 (the no-op from katana-player.js).
- Remove the dead `show-choice` / `show-specialization-choice` listeners (main.js:829-835) if still present.

- [ ] **Step 3: js/wave.js — remove commented legacy blocks + dead dispatch**

- Delete the commented operator-unlock blocks (wave.js:62-66, 78-101).
- Remove the `show-choice` event dispatch in `endWave` (wave.js:113-116) — it fires into a deleted screen.
- Remove unused import `playMilestone` (wave.js:6 — verify no live call).

- [ ] **Step 4: js/effects.js — remove legacy player projectiles**

Delete classes `OperatorMissile` (effects.js:294), `OperatorMagicMissile` (:347), `OperatorShotgunPellet` (:406) — the only consumers were the commented legacy player (removed) and tests (updated in R6). Verify with grep before deleting.

- [ ] **Step 5: js/audio.js — remove unused exports**

Grep for call sites of each export. Delete exports with zero call sites: `playBlock`, `playCounter`, `playPerfectDodge`, `playGun`, `playCounterStinger`, `playOperatorAdd/Mul/Sub/Div/Eq`, `playHitConfirm`, `playBossPhaseStinger`. KEEP `playExplosion` (used by the explosive enemy fix) and `playKill`/`playDash` if the bugfix plan wires them. Verify each one individually.

- [ ] **Step 6: js/katana-player.js — remove dead code**

- Remove unused imports `randInt` (line 6), `playCounter`/`playKill` (line 8 — verify no live call after R4 Step 5).
- Remove the `hasRelic()` no-op (katana-player.js:420-422) and its callers in enemy.js:378 and wave.js:63.
- Remove the `checkSlashHit()` no-op (katana-player.js:425-427) — its main.js caller is removed in Step 2.
- Remove the never-populated `this.trail` initialization (line 75) and its draw-loop rendering (lines 449-459) — verify `trail` is never pushed to anywhere.

- [ ] **Step 7: js/enemy.js — remove dead vars and imports**

- Remove unused imports: `dist` (line 2 — verify), `SCALING` (line 11).
- Remove never-read fields: `approachTimer` (set at enemy.js:175, 498), `isElite` (set at :103, 114 — only if never read anywhere; check the elite surge code first), `slowTimer`/`slowFactor` (:511 — only if never set/read in live code).

- [ ] **Step 8: index.html — remove dead DOM**

Delete (grep-verified zero JS references, except where the bugfix plan wires them):
- `#choice-screen`, `#choice-header`, `#choice-cards`, `#spec-screen`, `#spec-header`, `#spec-desc`, `#spec-cards`
- Dead telemetry: `#wave-display`, `#enemy-count`, `#score`, `#kill-counter-k`, `#dps-counter`, `#kill-count`, `#multiplier-display`, `#threat-level`, `#gun-status`, `#sword-combo-step`, `#dodge-status`, `#op-status`, `#infinity-status`, `#overflow-status`, `#infinity-bar-fill`, `#buff-indicators`, `#operator-indicator`, `#combo-widget`, `#perfect-dodge-indicator`
- Keep: `#boss-hp-container`/`#boss-hp-bar` (wired by bugfix plan B8), `#player-value`, `#player-hp`, `#player-name-badge` (live or lightly used).

- [ ] **Step 9: css/style.css — remove dead rules and duplicates**

- Delete rules with no live element/state: `.cooldown-overlay`, `.ready` (style.css:351-362), `#infinity-bar-fill` (:364-371), `#perfect-dodge-indicator` (:334-349), `#combo-widget.active/.fading` (:393-399), `#spec-screen` (:1090-1100), `#hud.hidden` (:55-57 — redundant with global `.hidden`).
- Collapse duplicated blocks, keeping the LATER (winning) definition, and flag in the summary which one won: `#mode-select` (:626 vs :1067), `.mode-btn` (:632 vs :1068), `.mode-btn.selected` (:644 vs :1080), `#show-key-bindings` (:680 vs :1146).

- [ ] **Step 10: Verify**

Run: `npx vitest run && node build.js`
Expected: green; bundle shrinks by ~1,000+ lines vs before this task (record before/after `wc -l js/game.js`).
Grep sanity: `rg "operators|relics|choice-screen|checkSlashHit|events.js" js data index.html` returns nothing (except deliberate remnants noted in summary).

---

### Task R5: Single source of truth for enemy stats

**Files:**
- Modify: `data/enemies.js`
- Modify: `js/enemy.js` (constructor at enemy.js:21-131)
- Modify: `js/enemy-utils.js`
- Modify: `js/__tests__/data.test.js`, `js/__tests__/enemy.test.js`

**Interfaces:**
- Consumes: current hardcoded constructor formulas (enemy.js:21-131), current `ENEMY_TYPES` schema (data/enemies.js:11-24), `pickEnemyType` gates (enemy-utils.js:27-48)
- Produces: `ENEMY_TYPES` in data/enemies.js holds ALL per-type numeric stats (hp, speed, size, damage, shoot interval, shield, dash/bomb/explode timers) AND `weight` AND `unlockWave`; `enemy.js` constructor reads only from `ENEMY_TYPES`; `pickEnemyType` reads weights + unlock waves from data; `SCALING` deleted

- [ ] **Step 1: Audit current constructor values**

Read enemy.js:21-131 and extract the exact numeric values per type (fast/tank/shooter/splitter/explosive/negative/imaginary/prime/exponent/infinity/dasher/bomber/voidcaller/kMelee/kRanged + elite variants). Note every `this.X = <value>` assignment per type branch.

- [ ] **Step 2: Extend data/enemies.js**

For each type in `ENEMY_TYPES`, add/confirm fields so the constructor can read all its values from the data entry (e.g. `hpMult`, `hpFlat`, `speedMin`, `speedScale`, `speedCap`, `sizeBase`, `sizeScale`, `sizeCap`, `dmgMult`, plus per-type extras like `shootInterval`, `shieldHp`, `dashCooldown`, `bombInterval`, `explodeTimer`). Values MUST equal the current constructor behavior (this is behavior-preserving). Add `unlockWave` per type using the CURRENT `pickEnemyType` gates (enemy-utils.js:28-37) as the authority — the old `ENEMY_UNLOCK_WAVE` values are stale and get replaced.

- [ ] **Step 3: Rewrite the enemy.js constructor to consume data**

Replace the hardcoded per-type branches with reads from the data entry:
```js
constructor(value, x, y, type, isElite = false) {
  const cfg = ENEMY_TYPES[type] || ENEMY_TYPES.normal;
  this.type = type;
  this.value = value;
  this.x = x; this.y = y;
  this.size = (cfg.sizeBase + cfg.sizeScale * value) || 20;
  this.hp = Math.max(1, Math.round((cfg.hpFlat + cfg.hpMult * value) * getHpMult()));
  this.speed = Math.min(cfg.speedCap, cfg.speedMin + cfg.speedScale * value);
  this.damage = (cfg.dmgBase + cfg.dmgMult * value) || 15;
  // per-type extras: cfg.shootInterval, cfg.shieldHp, cfg.dashCooldown,
  // cfg.bombInterval, cfg.explodeTimer, cfg.phaseInterval, cfg.fuseTimer ...
}
```
Adapt field names to the ACTUAL names currently in use in enemy.js (don't invent a new API — keep `this.hp`, `this.speed`, `this.damage`, `this.size`, etc. exactly as the current code uses them, reading their values from `cfg` instead of inline math). Elite modifiers (`isElite`) stay as-is.

- [ ] **Step 4: pickEnemyType reads weights + unlock waves from data**

Update enemy-utils.js:27-48 so `pickEnemyType` filters by `cfg.unlockWave <= state.wave` and weights from `cfg.weight`, deleting the hardcoded gate if/else chain. Keep the tier-3 elite roll logic (with the seeded `rng()` fix from the bugfix plan) intact.

- [ ] **Step 5: Delete SCALING**

Remove `SCALING` from enemy-utils.js:5-9 and the import in enemy.js:11.

- [ ] **Step 6: Update tests to lock the data-driven behavior**

- data.test.js: update assertions to the new ENEMY_TYPES schema (weights, unlockWave) — keep strong schema validation (every type has required numeric fields, all types listed have `class`).
- enemy.test.js: constructor tests must still pass with identical values (they already lock hp/speed/damage for the base types — if any value changed, you introduced a behavior change: fix data, not the test).

- [ ] **Step 7: Verify**

Run: `npx vitest run && node build.js`
Expected: all green; enemy.test.js and data.test.js pass unchanged (except deliberate schema additions).

---

### Task R6: Refactor the test suite to lock live behavior

**Files:**
- Delete: `js/__tests__/choices.test.js`, `js/__tests__/relics.test.js`
- Modify: `js/__tests__/regression.test.js`, `js/__tests__/player.test.js`, `js/__tests__/wave.test.js`, `js/__tests__/bugs.test.js`
- Modify: `js/__tests__/setup.js`
- (New coverage for live systems is produced by the bugfix plan's per-fix tests — coordinate so nothing is tested twice.)

**Interfaces:**
- Consumes: tasks R3/R4 (dead subsystems gone), bugfix plan (live-API tests added)
- Produces: zero `describe.skip`/`.skip(` for removed systems; 100% of remaining tests exercise live code paths

- [ ] **Step 1: Delete the dead subsystem test files**

```bash
git rm js/__tests__/choices.test.js js/__tests__/relics.test.js
```

- [ ] **Step 2: Strip skips for removed systems**

- regression.test.js (11 skips): delete skipped tests referencing `shootGun`/`attackSword`/`swapOperator`/`fireGun`/`infinity burst`/`counter`/`perfect dash` (legacy APIs that no longer exist). KEEP live movement/start-state tests.
- player.test.js (12 skips): delete `describe.skip` blocks at ~:95/:238/:290 (legacy combat). Keep CHARACTERS schema + `isCharacterUnlocked` tests.
- wave.test.js (4 skips): delete the skipped operator-unlock tests; keep startWave/boss-wave tests.
- bugs.test.js (1 skip): delete the N6 relic-swap skip; remove the fake N5 DPS test (asserts `state.dps` which never existed).

- [ ] **Step 3: Fix setup.js AudioContext mock**

Add `state: 'running'` and `resume()`/`suspend()` to the mock (audio.js bugfix B7 calls them):
```js
window.AudioContext = function() {
  return {
    state: 'running',
    resume: () => { this.state = 'running'; },
    suspend: () => { this.state = 'suspended'; },
    // ...existing mocks unchanged
  };
};
```

- [ ] **Step 4: Verify**

Run: `npx vitest run && node build.js`
Expected: green; skipped-test count drops from 41 to ~0. Report before/after counts.

---

### Task R7: Update misleading docs

**Files:**
- Modify: `docs/game-roadmap.md`

**Interfaces:**
- Consumes: final architecture after R1-R6 + bugfix plan
- Produces: roadmap reflecting the Katana-Zero architecture

- [ ] **Step 1: Rewrite the roadmap**

Replace the pre-Katana top-down gameplay description (operators, absorb-based combat, 16 js/+4 data/ files, "player.js 857 lines with all combat") with the current reality:
- Katana-Zero-style combat (KatanaPlayer: pistol/sword/counter/dash/jump)
- Module list: js/ modules + data/ files with one-line responsibilities
- The build pipeline (`node build.js` → js/game.js)
- Wave/hazard/biome structure and boss waves every 5
- Keep it short (≤60 lines). `SKILLS_SYSTEM_AUDIT.md` and `NULL_Redesign_Bible.md` stay untouched.

- [ ] **Step 2: Verify**

Run: `npx vitest run && node build.js` — green.

---

### Task R8: Final restructure verification

**Files:** none (verification only)

- [ ] **Step 1: Full clean verification**

```bash
node build.js
npx vitest run
git status --short
wc -l js/game.js
```
Expected: build succeeds; all tests pass; working tree contains only the intended changes; record bundle line count vs 6319 at start and report the reduction.

- [ ] **Step 2: Dead-code sweep**

Grep for: `operators|relics|specializ|choice-screen|events\.js|checkSlashHit|OperatorMissile|parryCount|_pendingSpec|announcedMilestones|LEDGER_FRAGMENTS` across js/ + data/ + index.html.
Expected: no matches (except whitelisted remnants, each justified in the summary).

- [ ] **Step 3: Report**

Summarize: lines deleted per file, tests removed, skip count before/after, and any task where the plan's assumptions were wrong (documented deviations).
