# NULL — Expansion Execution Wave 4: Progression & Meta (2026-08-01)

Source: docs/superpowers/plans/2026-08-01-null-expansion-ideas.md §XII Wave 4 + /tmp/opencode/nz-design/agent3-progression.md (A1, B1, B2/D1, C1, D2, E1). Baseline: 612/612 tests, 28 files, build clean. NOTHING may be committed.

## Scope
DIGITS + THE EXCHANGE (shop currency) · THEOREMS (10 pre-run mutators) · BESTIARY (Warden's Index codex) · BOSS GAUNTLET mode · DAILY+WEEKLY seeded modifiers · LOCAL LEADERBOARD (Filing Cabinet). Glyph cosmetics DEFERRED (Wave 6).

## Ground rules (all agents)
- NEVER hand-edit js/game.js — edit sources, run `node build.js`. New data files (data/theorems.js, data/shop.js) added to build.js ORDER by Task E.
- dt convention `*dt*60`. RNG = rng() only; deterministic seeds preserved (daily/weekly derivations MUST be hash-based, RNG-neutral at setup).
- state.js is the module contract — all new keys declared by Task B; runtime resets in initGame by Task E. Persistence keys (nz_*) always try/catch guarded (privacy mode).
- One file = one agent. Breakage in another agent's file → report, don't edit.
- Tests: each agent owns its files' tests; playtest/qa-regression owned by E.

## Task A — Theorems (definitions + enemy-side effects) — files: NEW data/theorems.js, js/enemy.js, js/enemy-utils.js, js/wave.js, js/boss.js, js/__tests__/enemy.test.js, wave.test.js, enemy-utils.test.js, boss.test.js
1. **NEW data/theorems.js**: array of 10 definitions `{ id, name, desc, scoreMult: 0.15 }` — primeDirective, gravityWells, valueEqualsHp, binaryWorld, fibonacciHorde, noRest, underflow, recursion, zeroPickups, division. (Style mirrors data/characters.js.)
2. **Enemy-side theorem effects** (all read `state.theorems` — an array of ids, set by Task E):
   - **recursion**: enemy constructor anomaly roll (~:88) → force a recursive anomaly when theorem active.
   - **zeroPickups**: gate ALL pickup+powerup drop rolls in die() (hp/value/medkit + timed) on `!state.theorems.includes('zeroPickups')`; +10% enemy HP folded into getHpMult (enemy-utils) when active.
   - **underflow**: die() value drops: instead of pickup rolls, always drop a value pickup (equivalent of the kill's value).
   - **division**: splitter/fraction split generation +1 (splitCount +1) when active.
   - **primeDirective**: pickEnemyType → forced ['prime'] pool when active (mirror the primeLockdown branch pattern).
   - **noRest**: restDuration → 0 (startWave/endWave path in wave.js) when active.
   - **binaryWorld**: spawnEnemy value snapped to nearest power of 2.
3. **Boss Gauntlet support**: js/boss.js — boss HP ×0.8 when `state.gameMode === 'gauntlet'` (fold into the practicalDPS-based pool at construction); js/wave.js — gauntlet sequencing: when gameMode==='gauntlet', spawnBoss uses a rotating identity (5→10→15→20→25→5…) with 8s rest between; on gauntlet clear (UNDEFINED dead) the run ends with the win epilogue (coordinate: E handles the epilogue trigger via hooks; you expose the sequencing). Verify BOSS_IDENTITIES rotation math.
4. Tests: each theorem's enemy-side effect (seeded); gauntlet ×0.8 HP; gauntlet rotation order; noRest/binaryWorld/division/recursion/zeroPickups/underflow/primeDirective behaviors.

## Task B — State + Shop data — files: js/state.js, NEW data/shop.js, js/__tests__/state.test.js, NEW js/__tests__/shop.test.js
1. **State keys** (state.js, declared + commented): `digits: 0` (run currency), `digitsSpent: 0`, `theorems: []` (active theorem ids, set by E), `bestiary: {}` (typeId → {kills, firstWave, seen}, written by E), `gauntletIndex: 0` (runtime boss rotation, wave.js). Persistence-only keys (no runtime state needed): nz_digits, nz_digitsSpent, nz_theorems, nz_bestiary, nz_board_{mode}, nz_epitaph, nz_pocketTheorem, nz_borrowedZero, nz_weeklyStamp, nz_dailyBestWave/nz_dailyLastWave, nzHighScore_gauntlet/weekly (modeKey pattern handles the last two automatically).
2. **NEW data/shop.js**: items `{ id, name, desc, price, effect }`:
   - `borrowedZero` (150): +10 start value on character '0' (one-time purchase flag nz_borrowedZero).
   - `pocketTheorem` (100): unlock a 4th theorem slot (nz_pocketTheorem).
   - `epitaph` (25): custom game-over line (nz_epitaph).
   - Plus `computeDigits(state)` pure function: `floor(sqrt(max(0, value))) + wave*2 + bossesDefeated*5` (+25 if wave ≥ 25 win) — min 0.
3. Tests: shop items shape; computeDigits math (wave 5 ≈ 10-15, win ≈ 120-180); state defaults.

## Task C — UI views — files: js/ui.js, index.html, js/__tests__/ui.test.js
1. **#exchange-viewer** (index.html div + ui.js render): lists shop items (name/price/BUY, disabled when insufficient digits), shows digits balance; entry button "THE EXCHANGE" on the start screen; close button.
2. **Bestiary section** (extend the codex viewer): per-type entry (glyph, name, kills, first-seen wave, BARKS flavor from data/lore.js when seen); unseen types "— — —".
3. **#leaderboard-viewer**: ranked top-10 table per mode (score/wave/char/date/theorems/seed) rendered from `nz_board_{mode}`.
4. **Theorem select panel** on the character-select screen: toggleable cards (0-3 slots; 4 if nz_pocketTheorem), locked cards show unlock notes (none — all available after first win? DECISION: all 10 available immediately; slots are the gate).
5. **Start-screen buttons**: GAUNTLET + WEEKLY mode buttons (mirror NORMAL/ENDLESS/DAILY pattern); DAILY shows "TODAY: <theorems> — ×<mult>" line.
6. **Epilogue**: show digits earned line (`+{n} DIGITS`) in showEpilogue.
7. Tests: each render fn's DOM output; buy-button disabled state; bestiary render from state; leaderboard table; theorem toggle persistence UI.

## Task D — Audio + hazards theorem — files: js/audio.js, js/hazards.js, js/__tests__/audio.test.js, (hazards behavior tests if any)
1. **Audio**: `playBuy()` (purchase confirm), `playSelect()` (theorem toggle), `playGauntletStart()` (mode start sting), `playBestiaryComplete()` (completion fanfare — triggered by Task E's achievement path). NEW EXPORTS — report for E's vi.mock updates.
2. **gravityWells theorem**: hazards.js gravity-well spawn interval 5-7s → 1.5-2.5s when `state.theorems.includes('gravityWells')`.
3. Tests: audio branches; hazard interval override (seeded).

## Task E — Integration — files: js/main.js, build.js, js/hooks.js, js/modifiers.js, js/__tests__/playtest.test.js, qa-regression.test.js, new integration tests
1. **build.js ORDER**: data/theorems.js + data/shop.js.
2. **Epilogue grants** (showEpilogue path): call `computeDigits` (from data/shop.js) → add to nz_digits (guarded) + state.digits; write leaderboard entry `nz_board_{mode}` (top-10 sorted {score, wave, kills, char, date, theorems, seed}); write bestiary flush is per-kill (see 3) — nothing here.
3. **Bestiary kill hook** (existing hooks.on('kill') in main.js): record `state.bestiary[typeId] = { kills+1, firstWave: first ?? state.wave, seen: true }`; guarded localStorage write (buffer per-kill is fine — it's one small write; or throttle: write at most every 2s — your choice, document); add a BESTIARY COMPLETE achievement (extend the ACHIEVEMENTS roster — all 19+8=27 types → 'Ledger Complete').
4. **Theorem application** (initGame + start flow): read nz_theorems (guarded) → state.theorems (active count capped 3 or 4 with pocketTheorem); for valueEqualsHp: set `state.player.charCfg.valueHp = true` in initGame (katana-player already routes valueHp damage — no other file needed); daily mode: derive 2 theorems deterministically from the date-hash (hash-based, no rng) + set state.theorems + show "TODAY:" line via Task C's UI contract; weekly mode: ISO-week hash → seed + theorems + nz_weeklyStamp guard (score table resets visually each week).
5. **Gauntlet mode**: mode button → state.gameMode='gauntlet' + initGame + wave.js sequencing (Task A) + gauntlet win → win epilogue (hooks); score = bossValue absorbed + time bonus `max(0, 3000 − gameTime*10)`; nzHighScore_gauntlet auto via modeKey.
6. **Score multiplier for theorems**: at epilogue high-score write, `state.score * product(1 + scoreMult per active theorem)`; HUD/start-screen shows active theorems + mult (via Task C).
7. **initGame resets**: state.theorems (re-read), state.digits/bestiary NOT reset (persistent), state.gauntletIndex = 0.
8. **Audio mock lists**: add Task D's 4 exports to all vi.mock('../audio.js') factories.
9. **Playtest**: gauntlet run (6 sequential bosses, ×0.8 HP, win epilogue), daily determinism (same date → same theorems), weekly stamp, bestiary completeness (27 types), leaderboard write (top-10 sort), digits grant math, theorem effects in-soak (primeDirective pool, noRest wave chaining), qa-regression green, determinism identical-seed-equal.
10. **Final gate**: build clean + full suite ≥ 700, 0 skips, normal AND --sequence.shuffle ×2 green.

## Contracts
- state.theorems (B declares) ← E sets (persistence/daily/weekly) ← A's enemy-side effects + D's hazards read.
- data/shop.js computeDigits (B) ← E calls at epilogue.
- Gauntlet: E (mode + epilogue) ↔ A (wave.js rotation + boss.js ×0.8).
- Bestiary: E (kill hook writes) → C (renders).
- UI: C implements render functions; E calls them at the right lifecycle points (contract names in C's report).
- build ORDER: E adds the 2 new data files.

## Validation (orchestrator)
1. build clean. 2. Full suite ≥700, 0 skips, normal + shuffled ×2. 3. Static grep: theorems ×10, shop ×3, bestiary write, gauntlet rotation, weekly/daily derivation, leaderboard. 4. Determinism soak. 5. Fix loop. 6. Nothing committed; report.
