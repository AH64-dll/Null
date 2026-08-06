# Wave 8 — Menagerie & Alternates (10 tier-2 enemies + 7 events + 3 bosses)

Spec source: docs/superpowers/plans/2026-08-01-null-expansion-ideas.md §V tier-2 (:112), §VI items 6-8 (:125-127), §VII items 4-10 (:138-144).
Baseline: 1020/1020, 0 skips (W7 closed). Target: **≥ 1100**, 0 skips.

## Scope

**10 tier-2 enemies** (data-driven: ENEMY_TYPES entry + lore + SHAKE_MAP + unlock wave + weight + constructor/update/takeDamage/die/draw branches):
| Id | Spec (from §V) | Task |
|---|---|---|
| `inverse` f⁻¹ | Counter punishes: retaliation shockwave 1.5× the counter damage back at the player | A |
| `denominator` p/q | Player standing still 1.5s → +200% speed, +50% dmg, spawns fodder | A |
| `mirror` e | Copies the player's value every 6s | A |
| `modulus` \|x\| | 30% melee reflect within 90px (rng()-gated, seeded) | B |
| `matrix` 3×3 | Single entity, 9 shared-HP hitboxes; kill 3+ cells within 0.8s → reward ×3 + "DETERMINANT" pop | B |
| `zero` 0 | HP 1, inert; killing it curses your next 3 attacks −50% (cleansable — documented rule) | B |
| `epsilon` ε | Contact pierces phaseIntangible (first deliberate phasing exception) | C |
| `vector` î | Orbits player at 140px, fires tangential shots | C |
| `plotter` f(x) | Sine-path movement + mobile hazard trail (damaging trail segments) | C |
| `tangent` | Homes on Half's clone (escort pressure; falls back to player if no clone) | C |

**7 events** (extend the W3 framework: `state.eventType` + EVENT_ELIGIBILITY + rollEventType in wave.js + per-event spawn/tick logic in wave.js/main.js + state.js keys):
| Event | Spec | Task |
|---|---|---|
| `limit` LIMIT WAVE | Wave ends only after 5 kills without taking damage (convergence gate) | D |
| `zeroHour` ZERO HOUR | One Zero per 15s you must NOT kill; restraint event; reward pickups at clear | D |
| `goldenRatio` | Enemies spawn in golden-offset pairs; φ weight ×5 | D |
| `mirrorDim` | Kills in unlit grid cells pay ×1.5 value (economy board) | D |
| `drift` TRANSCENDENTAL DRIFT | Pickups drift toward the nearest enemy (loot risk) | D |
| `inverseSummer` | Inverse + Denominator weights ×3/×2 (full-kit rotation wave) | D |
| `ledgerW25` THE LEDGER | w25 flavor: each UNDEFINED reroll spawns a tiny mismatch fodder | D |

**3 alternate bosses** (boss.js):
| Identity wave | Boss | Spec | Task |
|---|---|---|---|
| 55 | lim THE CONVERGENCE | Every fully-dodged attack raises a convergence gauge; ≥4 → homing-locked; landing a hit resets | E |
| 60 | ∅ THE NULLSET | Cancels ¼-arena sectors (burn) as HP drops; permanent below 30% | E |
| 65 | ^ THE POWER | Each landed hit multiplies its damage ×1.25 (cap ×5, rising exponent display); release valve = counter-stun | E |

## Key design decisions

1. **Boss rotation becomes 8 slots** (30∫ 35π 40n! 45|x| 50% 55lim 60∅ 65^, then repeats): wave.js:116 formula changes `% 5` → `% 8`; BOSS_IDENTITIES gains 55/60/65. **This rekeys wave 60 from π → ∅** — the W5 double-boss playtest (maxWave 60 asserts bossDefeatsByWave[35]) MUST be updated by E to the new rotation (it owns playtest.test.js; orchestrator adjudicates the assertion change). Keep the W5 comment's floor-divide explanation updated.
2. **Enemy split of enemy.js by METHOD BRANCH per task** (constructor/update/die → A; takeDamage/contact → B; update/draw → C) — disjoint `this.type ===` branches, same precedent as katana-player.js in W7.
3. **Counter-retaliation (INVERSE)**: find where counter damage is applied (katana-player perfect-dodge path → enemy.takeDamage with source) — the retaliation fires on the counter HIT of `inverse`; document source detection.
4. **Bestiary**: verify it's data-driven from ENEMY_TYPES (kill records auto-track); if hard-coded, A adds the 10 entries.
5. **data.test.js exact counts**: enemy types 27→37, unlock-wave set grows — A owns data.test.js.
6. **ZERO curse "cleansable"**: B defines the documented rule (e.g. curse lifts after 3 cursed attacks resolve, or after 8s — pick, test, document).
7. **TANGENT**: clone existence = selectedChar 'h' + clone alive; else homes on player.

## Ownership

| Task | Owns (primary) | Cross-file allowed |
|---|---|---|
| A | data/enemies.js (ALL 10 entries + lore + SHAKE_MAP + unlocks), js/__tests__/data.test.js, js/__tests__/enemies-t2-a.test.js (new) | enemy.js (inverse/denominator/mirror branches) |
| B | js/__tests__/enemies-t2-b.test.js (new) | enemy.js (modulus/matrix/zero branches) |
| C | js/__tests__/enemies-t2-c.test.js (new) | enemy.js (epsilon/vector/plotter/tangent branches + draws) |
| D | js/wave.js (events), js/__tests__/events-integration.test.js | main.js EVENT SECTIONS, state.js event keys, enemy-utils.js weights |
| E | js/boss.js (3 bosses + rotation), js/__tests__/playtest.test.js, js/__tests__/qa-regression.test.js, js/__tests__/boss-e.test.js (new) | main.js BOSS/ROTATION sections, wave.js rotation line, state.js boss keys |

main.js is split EVENT sections (D) vs BOSS sections (E) — disjoint.

## Contracts (non-negotiable)

- All enemy/event/boss randomness via seeded rng() only; Math.random = draw-time. Determinism soak MUST include an INVERSE-SUMMER wave + a NULLSET fight (identical seeds → identical digests).
- New timers via dt/state.gameTime, never Date.now.
- New state keys declared in state.js AND reset in initGame (each task declares its own).
- `_spawnQueue` for all mid-frame spawns (fodder, zeroHour zeros, ledger fodder, limit-gate kills).
- Snapshot `[...state.enemies]` for AoEs (matrix DETERMINANT, ∅ sector burns, limit gate).
- Enemy contact/damage formulas: no Math.random, rng()-only where probabilistic (modulus 30%, ^ exponent, NaN-free).
- SHAKE_MAP + weights + unlock waves per data/enemies.js pattern; every new enemy testable headless (no DOM).
- New audio: NONE required (reuse existing SFX; if a task feels one is needed, it must add the export to every vi.mock('../audio.js') list — default: skip).
- Bestiary auto-track verified by A.

## Validation (Phase 4)

1. `node build.js` (dup-decl guard) + `node --check js/game.js`.
2. `npx vitest run` ≥ 1100, 0 skips.
3. `--sequence.shuffle` ×2.
4. Static greps: 10 new ENEMY_TYPES ids, SHAKE_MAP entries, EVENT_ELIGIBILITY 7 new, `% 8` rotation, BOSS_IDENTITIES 55/60/65, zero-curse rule, matrix DETERMINANT, epsilon phase-pierce.
5. Determinism: inverseSummer soak + nullset soak + existing canaries.
6. Bestiary count updates verified via data.test.js (A).

## Ground rules

Nothing committed. One primary file per task (orchestrator mediates). Report per task to /tmp/opencode/nz-exec/w8/task*-report.md. Cross-file breakage: report only. Watch for the W7-fixed _fibAwardTurn class of leak (stale module state → rng-stream shift): each task's timers MUST reset in initGame.
