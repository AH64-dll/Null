# Wave 7 — Cast & Kit (6 characters + 8 combat skills)

Spec source: docs/superpowers/plans/2026-08-01-null-expansion-ideas.md §II (W3/W4/W5, E1-E4, R2) + §III table.
Baseline: 902/902, 0 skips (W6 closed). Target: **≥ 950**, 0 skips.

## Scope

**6 characters** (data-driven per §III table; unlock-gated like existing chars):
| Char | Id | Mechanic (host method) | Unlock |
|---|---|---|---|
| √2 Radical | `root` | Consecutive hits on same enemy ramp ×1.414 per hit (cap ×4); other target or 0.8s idle resets; base ×0.75; HUD shows `√2×` | wave 10 |
| π Pi | `pi` | Rotating circumference arc 2 rev/s, radius 70+0.2eff, 10+0.15eff per enemy, 0.33s per-enemy cd; sword ×0.85 +20% step-lock; absorbMult 0.6 | wave 15 |
| ℤ Integers | `intg` | Every 3rd hit on an enemy → 110px AoE (0.25× target maxHp, cap 60+0.4eff) + `≡ 0 (mod 3)` pop; base ×0.9 | wave 15 |
| e Euler | `euler` | absorbMult 0.6; value compounds ~1.718%/s (value += value × (e/100) × dt) | wave 15 |
| φ Phi | `phi` | Wires the DEAD `lifestealPct` field = 0.382 (heals 38.2% of damage dealt); maxHp 70; golden-angle 137.5° sword arcs (cosmetic draw) | wave 20 |
| 0̸ NaN | `nan` | Damage ×rng(0.4–1.8), absorb ×rng(0.5–1.5), cooldowns ×rng(0.7–1.3) — rng() ONLY (seed-deterministic) | wave 20 |

**8 skills** (§II):
- **W3 √ Root Reel** — `R` key: yank enemy ≤240px (value ≤200) to 60px in front of player, 10+0.1eff dmg + 0.4s stagger (wire the dead enemy `slowTimer` field). Elites/bosses resist. CD 4s.
- **W4 SQUARE — Charged Pistol** — hold LMB: charge tiers 0.3/0.6/1.0s → dmg ×1/×2/×4, thicker beam + line penetration; move speed ×0.85 while charging; dash-cancel disabled. Release = one hitscan.
- **W5 ≠ Mismatch** — after a counter kill, next pistol shot ignores shields AND hits imaginary enemies mid-phase (`nextShotUnequal` flag; enemy takeDamage gains `ignoreShield` param).
- **E1 Finisher Momentum** — step-3 finisher kill keeps combo at step 2 (chain 2→3→2→3 while kills; miss resets). One-line in `_applySwingHit`.
- **E2 Counter Reflection** — during perfect-dodge window, projectiles within 90px reverse at shooter (value ×2 damage), cap 3 per window.
- **E3 Dash-Through Refund** — dash within 60px of incoming projectile refunds 50% dash CD (once per projectile).
- **E4 Combo-Scaled Counter Window** — `PERFECT_DODGE_WINDOW + 0.04×combo`, cap 2.2s at 25 combo.
- **R2 ROUND UP** — at 25+ combo, holding the sword key 0.5s (no swing fired during) cashes the streak: 25-milestone heal + 200px burst `40+0.3eff`; 8s internal cd. **Conflicts with W6 auto-fire — resolution below.**

## Ownership (one task per primary file)

| Task | Owns | Characters/skills |
|---|---|---|
| **A** | data/characters.js, js/__tests__/data.test.js, js/__tests__/characters-a.test.js (new) | π Pi + √2 Radical (incl. wheel/ramp mechanics + their draw code in katana-player.js, effects.js additions ONLY for these two chars) |
| **B** | js/__tests__/characters-b.test.js (new) | ℤ Integers + φ Phi (mod-3 hit counter + lifesteal wiring + golden-arc draw in katana-player.js; effects.js only for these) |
| **C** | js/__tests__/characters-c.test.js (new) | e Euler + 0̸ NaN (compound tick + chaos multipliers in katana-player.js; NaN absorb chaos via a NEW exported hook `charAbsorbMult(value)` in katana-player.js — main.js calls it, C does NOT edit main.js; cooldown chaos inside katana-player.js only) |
| **D** | data/keys.js (R key), js/__tests__/skills-d.test.js (new) | W3 Root Reel (katana-player.js reel fn + enemy.js slowTimer wiring + handleAction row in main.js + effects.js reel glyph), W5 Mismatch (nextShotUnequal in katana-player.js + `ignoreShield` param in enemy.js takeDamage ONLY), E1 Finisher Momentum + E4 Combo-Window (katana-player.js) |
| **E** | js/main.js, js/enemy-projectile.js, js/__tests__/playtest.test.js, js/__tests__/qa-regression.test.js | W4 SQUARE (input charge state in main.js + pistol beam in katana-player.js), E2 Counter Reflection (enemy-projectile.js + katana-player.js window), E3 Dash Refund (katana-player.js dash + enemy-projectile.js), R2 Round Up (main.js hold-detect + katana-player.js cashout), integration + final gate |

**katana-player.js is split by METHOD SECTION per task** (wheel/ramp → A; mod3/lifesteal → B; compound/chaos → C; reel/mismatch/momentum/window → D; pistol/dash/refund/roundup → E). Sections are disjoint methods; each task must run `node build.js` + full vitest before finishing; orchestrator resolves conflicts.

## Conflicts to resolve (documented decisions)

1. **SQUARE vs W6 auto-fire (both LMB)**: LMB hold = pistol CHARGE (mouse); auto-fire swing only via held SWORD KEY (keyboard). Auto-fire condition gains `&& !state.player.pistolCharging`. Manual taps unchanged. E implements.
2. **R2 ROUND UP vs auto-fire hold**: at combo ≥ 25, a sword-key press-and-hold reaching 0.5s with NO swing yet → cash out (auto-fire suppressed this once), reset internal cd + clear held state. Below 25 combo, hold behaves as auto-fire. E implements.
3. **NaN absorb chaos**: C exports `charAbsorbMult(value)`; E adds the 1-line call in main.js absorb site (~:880). Determinism: uses rng() only.
4. **E4 window growth** must be clamped 1.2→2.2s and must not break the W5/W6 playtests that count counter windows (verify).

## Contracts (non-negotiable)

- All character/skill randomness via seeded `rng()` only (NaN chaos included); Math.random = draw-time only. Determinism soak MUST include a NaN run (identical seeds → identical digests).
- New timers use `state.gameTime`/dt decay, never `Date.now`.
- New state keys declared in state.js + initGame (any task may need e.g. `pistolCharge`, `_reelCd` — declare in state.js; A-D may edit state.js for THEIR keys, E for integration).
- New DOM ids → js/__tests__/setup.js (SQUARE has no new DOM id — R2 none).
- New audio exports → every `vi.mock('../audio.js')` list (if any new sounds).
- Characters: `data/characters.js` entries + unlock wave milestones + char-branch gates in katana-player.js (pattern: `state.selectedChar === 'pi'`). Unlock waves collide with existing chars is FINE (wave 10: -1+root; wave 20: h+fact+phi+nan) — data-driven.
- `data.test.js` exact-counts updated by A (7→13 chars, unlock-wave set), else A's data tests fail — A OWNS that file.

## Validation (Phase 4)

1. `node build.js` (dup-decl guard) + `node --check js/game.js`.
2. `npx vitest run` ≥ 950, 0 skips.
3. `--sequence.shuffle` ×2 (watch the W6 unreproduced flake — report if it returns, name it this time).
4. Static greps: 13 char entries, `charAbsorbMult`, `slowTimer` wiring, `nextShotUnequal` + `ignoreShield`, pistol charge tiers, reflection cap-3, refund once-per-projectile, roundup cashout, window clamp 2.2, `!state.player.pistolCharging` in auto-fire.
5. Determinism: NaN run digest equality + existing canaries green.

## Ground rules

Nothing committed. One file = one owner (orchestrator mediates). Report per task to /tmp/opencode/nz-exec/w7/task*-report.md. Cross-file breakage: report only.
