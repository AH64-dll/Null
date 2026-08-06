# NULL — Expansion Execution Wave 2: Characters & Skills (2026-08-01)

Source: docs/superpowers/plans/2026-08-01-null-expansion-ideas.md §XII Wave 2. Baseline: 412/412 tests, 27 files, build clean. NOTHING may be committed.

## Scope
C3 ∞ Infinity · C5 F! Factorial characters · W1 "!" Factorial Burst · W2 ÷ Divide & Conquer · 9-powerup expansion (6 timed + 3 pickups) · E4 Combo-Scaled Counter Window · practicalDPS ∞ factor (boss.js).

## Ground rules (all agents)
- NEVER hand-edit js/game.js — edit sources, run `node build.js`. New files added to build.js ORDER by Task E.
- dt convention `*dt*60`. Gameplay RNG = seeded rng() only (Math.random draw-time only). New timers use dt/state.gameTime — NEVER Date.now.
- state.js is the module contract. New player-buff fields live on the PLAYER (constructor) — a fresh player per run = auto-reset; zero new state.js keys expected this wave.
- One file = one agent. Breakage in another agent's file → report, don't edit.
- `_spawnQueue` for all mid-update spawns; snapshot `[...state.enemies]` for all AoEs.
- All new damage goes through enemy.takeDamage(dmg, player, source); new sources (burn/divide) must not feed prime combo or fraction splits (mirror the `source === 'bomb'` guard pattern).
- practicalDPS rule: sustained player damage changes must mirror into boss.js practicalDPS (Task B).
- Tests: each agent owns tests for its files; playtest/qa-regression owned by E.

## Task A — Player & Skills (files: js/katana-player.js, js/player.js, js/powerups.js, data/characters.js, data/keys.js, js/__tests__/combat.test.js, player.test.js, input.test.js, data.test.js, powerups.test.js)
1. **C3 ∞ Infinity character** (data/characters.js entry: symbol '∞', name 'Infinity', unlock wave25; absorbMult 0.9; new flag `eternalCombo: true`): in KatanaPlayer — damage mult `1 + Math.min(state.combo, 50) * 0.01` applied when charCfg.eternalCombo at the 4 damage sites (pistol ~:295, sword ~:354, counter ~:418, dash main.js:440 is Task E — E applies the same mult there per this contract); maxHp 80 override via characters.js `maxHp: 80` (consume in constructor like startValue). Combo-decay branch is Task E (main.js).
2. **C5 F! Factorial character** (data/characters.js entry: symbol 'F!', name 'Factorial', unlock wave20; absorbMult 1.1; flag `factorial: true`): player.factStack (0-4); damage mult = `[1,2,6,24][factStack]` at the 3 katana-player damage sites (dash site: E mirrors); kill detection via `state.kills` delta in update (player.lastKillsSeen — increment factStack, cap 4, kill-count FloatingText `4! = 24×`); reset on takeDamage (any), on sword miss (existing combo-reset path), and after 2s without a kill (track via kills-delta timer).
3. **W1 "!" Factorial Burst** (data/keys.js: `special: ['q']` + KEY_LABELS 'Special (! Burst)'; katana-player method `factorialBurst()`): windup 0.35s (player.burstWindup, aim-locked like the sword windup), then 300px AoE: `20 + 3*spent` where `spent = Math.min(Math.floor(value*0.10), 50)`, value is REDUCED by spent (the cost!), CD 8s. If the player takes damage during windup, it still fires at 50% damage (no cancel). AoE applies damage to `[...state.enemies]` snapshot via takeDamage (source 'burst'), spawns ExpandingRing visuals (effects.js — Task C provides or reuse existing ExpandingRing). Windup timing via dt (delayed-hit pattern at katana-player.js:206-212 precedent).
4. **W2 ÷ Divide & Conquer** (data/keys.js: `divide: ['f']` + KEY_LABELS; katana-player method `divideShot(angle)`): throws Task C's DivideGlyph into state.projectiles, CD 6s. (Projectile behavior = Task C; enemy-side divisor = Task B.)
5. **E4 Combo-Scaled Counter Window**: in dash(): `this.perfectDodgeWindow = KatanaPlayer.PERFECT_DODGE_WINDOW + Math.min(state.combo, 25) * 0.04` (cap 2.2s — verify constant name/location).
6. **Powerup entity classes (js/powerups.js)**: add timed types with icon map: `'int'` (∫ Integral), `'x10'` (Multiply), `'root'` (Extract Root), `'divField'` (Divide Field), `'limit'` (Limit), `'partial'` (Partial Derivative) + pickups `'sum'` (Summation), `'cplus'` (Constant of Integration), `'pic'` (Circumference). Follow the existing Powerup/Pickup class pattern + duration 8.
7. **Player buff flags (constructor)**: integralBuffTimer, x10BuffTimer, rootBuffTimer, divFieldTimer, limitBuffTimer, partialHits, piBuffTimer + the burn queue `burnQueue: []` (per ∫ spec below).
8. **Buff effects (all player-side, consumed at the 3 katana-player damage sites — implement ONE shared `_damageMult()` helper on the player and use it in pistol/sword/counter + expose it for E's dash site)**:
   - ∫ Integral: when integralBuffTimer > 0, each hit also queues `{ enemy, dps: dmg*0.1, t: 3 }` in burnQueue; update() ticks each: `enemy.takeDamage(dps*dt, this, 'burn')` (only while alive; remove when t≤0). Burn must not advance prime combo (Task B adds 'burn' to the suppressed-source list) or trigger fraction splits (same).
   - ×10: damage ×1.4 AND absorb ×1.4 — absorb side: Task B's die() reads `player.x10BuffTimer > 0` (one line, contract).
   - √ root: per-enemy counter `player.hitCounts = new Map()`; every 4th hit on the same enemy deals ×2.5 (counter resets on the 4th hit).
   - ÷ Divide Field: enemies within 250px of the player take ×1.5 (checked at damage time).
   - ∂ Partial Derivative: `partialHits` (3); each of the next 3 attacks also applies a second hit at 50% damage.
   - π Circumference: while piBuffTimer > 0, all three combo steps are 360°.
   - ∞ Limit: combo-freeze is Task E (reads player.limitBuffTimer).
9. Tests: character data rows + unlock gates; ∞ damage mult at 25/50 combo + maxHp 80; F! stack 1→2→6→24 + reset on takeDamage/miss/2s; W1 burst (windup → AoE damage, value deducted, 50% when hurt mid-windup, CD); W2 divideShot spawns a DivideGlyph in state.projectiles; E4 window length at 0 vs 25 combo; each powerup effect (burn ticks 3s, x10 mults, root 4th-hit ×2.5, divField distance, partial double-hit, pi 360° steps, limit timer present); powerups.test.js class/icon coverage.

## Task B — Enemies (files: js/enemy.js, js/boss.js, js/enemy-utils.js, js/wave.js, data/enemies.js, data/lore.js, js/__tests__/enemy.test.js, boss.test.js, wave.test.js, enemy-utils tests)
1. **W2 divisor debuff consumption**: enemy field `divisorTimer` (constructor, default 0); in takeDamage: if divisorTimer > 0 → dmg ×1.35 (before shield/ledger, after bomb-source routing); decay divisorTimer in update; in die(): value payout ×1.25 when divisorTimer > 0 (apply to the absorb + score lines). Set by Task C's DivideGlyph (contract: `enemy.divisorTimer = 4`).
2. **Burn source suppression**: in prime takeDamage branch and fraction split guard, treat `source === 'burn'` like `source === 'bomb'` (no prime advance, no split chain).
3. **Powerup drop weights** (enemy.js ~:436-445): extend the timed-powerup roll to include the 6 new timed types (int/x10/root/divField/limit/partial) with sensible weights (keep dmg/speed/shield higher); keep total drop chance 5% (0.05). Pickups: keep hp/value/medkit as-is (the 3 new pickups drop from Task E's branch — see Task E item 2).
4. **practicalDPS ∞ factor** (boss.js:15-22): multiply the estimate by 1.2 when `p.charCfg && p.charCfg.eternalCombo` (documented + tested: boss HP with ∞ char ≈ 1.2× baseline). Do NOT adjust for F!/W1/W2 (conditional/burst — document why).
5. Tests: divisor ×1.35 on damage + ×1.25 value on death + timer decay; burn source suppresses prime/split (2 tests); drop table includes new types (seeded roll); practicalDPS factor test.

## Task C — Effects & Projectiles (files: js/effects.js, js/camera.js, js/canvas.js, js/enemy-projectile.js, js/utils.js, js/__tests__/projectile-effects.test.js, draw-state.test.js)
1. **DivideGlyph class** (effects.js, exported): player projectile for W2 — travels `dir × 500px/s`, life until 400px traveled or first enemy hit (dist < enemy.size×0.5+6), on hit: `enemy.divisorTimer = 4` + FloatingText '÷' + small particle pop; update/draw with dt; draw = ÷ glyph (serif, cyan-accent). Pushed into state.projectiles by Task A's divideShot (constructor: `new DivideGlyph(x, y, angle)`).
2. **Burst visuals for W1**: verify an ExpandingRing cascade fits; if not, add a `BurstRing` export (radial expanding ring + digit glyphs) — Task A spawns it from factorialBurst. Keep simple.
3. **Burn/divisor visual feedback** (optional, cheap): a faint `÷` or dim tint on enemies with divisorTimer > 0 (drawn in enemy.js — report if you add; B may accept).
4. Tests: DivideGlyph travel/lifetime/hit-applies-divisor/fade-at-range; BurstRing or ExpandingRing draw-state balance (fake ctx).

## Task D — Audio/UI/State (files: js/audio.js, js/ui.js, js/state.js, js/hazards.js, js/__tests__/audio.test.js, ui.test.js, state.test.js)
1. **SFX for new systems** (audio.js): `playSpecial()` (W1 windup start — rising sweep; fires with the burst), `playDivide()` (W2 throw — short descending blip), `playPowerupPickup()` (generic pickup tone for the 9 new powerups), `playBurnTick?` — no, keep burn silent. All via the existing oscillator pool, respect master volume + suspendAudio. Export them (Task E must update vi.mock lists — report the new export names).
2. **E4 HUD**: in ui.js (canvas HUD area used by combo counter in main.js — main.js is Task E's; if the combo-window bar must render in main.js's drawScreenUI, spec it exactly for E instead): a thin arc/bar showing remaining `perfectDodgeWindow / maxWindow` under the combo counter whenever `perfectDodgeWindow > 0`. Coordinate: D may render it in ui.js's DOM HUD OR hand E an exact draw spec. Choose the cheaper path and document it.
3. State: verify no new state.js keys are needed (all player-side). If Task A/C/E requests one, add it with defaults + comment.
4. Tests: audio — the 3 new SFX branches (spy on the tone pool); ui — HUD element if added.

## Task E — Integration (files: js/main.js, build.js, js/hooks.js, js/modifiers.js, index.html if needed, js/__tests__/playtest.test.js, qa-regression.test.js, new integration tests)
1. **handleAction cases** (main.js ~:722-736): `case 'special': state.player.factorialBurst(); break;` and `case 'divide': state.player.divideShot(state.aimAngle); break;` (keys registered by Task A in data/keys.js — findActionForKey auto-works).
2. **Powerup collection branches** (main.js ~:396-418): apply the 9 new types on pickup: int→integralBuffTimer=8; x10→x10BuffTimer=8; root→rootBuffTimer=8; divField→divFieldTimer=8; limit→limitBuffTimer=8; partial→partialHits=3; sum→value+=10 + vacuum all value pickups in state.pickups (add their value, remove them); cplus→maxHp+=20, hp+=20 (clamp to maxHp); pic→piBuffTimer=8. Spawn the new pickups in the drop path: timed ones from Task B's extended roll; the 3 pickups from a new weighted pickup drop (keep modest, e.g., 4% total). Also wire drop of pickups in wave rewards if trivial (wave.js is B's — note it, don't edit).
3. **∞ combo decay** (main.js combo block ~:253-264): if `state.player.charCfg && state.player.charCfg.eternalCombo` → `comboTimer -= dt/3` and while combo ≥ 1 keep `comboTimer = Math.max(comboTimer, 0.6)`; also apply the ∞ damage mult `1 + min(state.combo,50)*0.01` at the dash-contact damage site (main.js:440) and F! factorial mult there too (`[1,2,6,24][factStack]`), mirroring Task A's katana-player sites (import nothing — read player fields).
4. **∞ Limit combo freeze**: while `player.limitBuffTimer > 0` skip the comboTimer decay entirely.
5. **initGame**: no new resets expected (player rebuilt per run) — verify; ensure `state.player.burnQueue/hitCounts/etc.` start clean (they're constructor fields — verify A initialized them in the constructor, not lazily).
6. **build.js ORDER**: no new files this wave unless C adds one (check). If C adds BurstRing in effects.js (existing file) — no ORDER change.
7. **Tests**: playtest — new-character smoke (init with 'inf'/'fact' chars? characters are data rows — at least ∞: combo decay 3× slower over a playthrough segment + ∞ damage mult; F!: factStack reset on damage), powerup pickup integration (force-drop each type, assert effect flags), W1/W2 keys routed via handleAction, qa-regression still green. Determinism: full soak must stay identical-seed-equal (new damage sources are deterministic — no Math.random).
8. **Final gate**: node build.js + full suite ≥ 460, 0 skips, stable in normal AND `--sequence.shuffle` order (the Wave-1 flake fixes must hold — audio/input/playtest files are NOT yours but verify they still pass shuffled; report, don't edit).

## Contracts
- `DivideGlyph(x, y, angle)` (C) ← spawned by A's divideShot → sets `enemy.divisorTimer = 4` (B consumes ×1.35/×1.25).
- W1: A's `factorialBurst()` (windup+dmg) + visuals (C's ring) + `special` key → E's handleAction case.
- Powerup ids + player flag names (A declares) → E's collection branches + B's drop rolls + absorb ×1.4 (B reads `player.x10BuffTimer > 0`).
- `_damageMult()` helper on player (A) — E mirrors the ∞/F! mult at the dash site; D's new audio exports → E updates vi.mock lists (draw-state.test.js + any others).
- practicalDPS ∞ ×1.2 (B, boss.js).

## Validation (orchestrator)
1. build clean. 2. Full suite ≥460, 0 skips, normal + shuffled ×2. 3. Static grep of every contract. 4. Determinism soak. 5. Fix loop. 6. Nothing committed; report.
