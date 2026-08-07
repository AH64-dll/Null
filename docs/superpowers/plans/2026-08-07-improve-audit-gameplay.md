# Gameplay & Mechanics Audit — 2026-08-07

Scope: combat feel (sword/blink/gun/6-stance system), difficulty curve 1-25, enemy design,
economy, progression, survivability. READ-ONLY audit; all claims cite file:line.

## Top findings (ranked by impact/cost)

1. **Spawn-pool weights: every W3/W8 expansion enemy has weight 0.6, which starves the
   classic roster from wave 13 on** — by wave 18-25, ~82-84% of all spawns are the
   0.6-weight gimmick types (factorial, amicable, mirror, zero, matrix, pi, …), and each
   of them is equally likely, so there is no intra-pool variety gradient either. The
   base archetypes (normal/tank/shooter/kMelee/kRanged/splitter) effectively disappear
   in the back half of a run. (evidence: data/enemies.js all W3/W8 entries `weight: 0.6`;
   enemy-utils.js:150-163 pickEnemyType weighted roll) — impact: high, cost: small,
   risk: low (tuning-only).
2. **4 of 10 tier-2 enemy types and 7 of 10 event types are unreachable in a normal
   1-25 run** — epsilon(26)/vector(30)/plotter(36)/tangent(42) in ENEMY_UNLOCK_WAVE
   (data/enemies.js:91-95) can never spawn before the wave-25 win; rollEventType
   (wave.js:184-199) only ever picks fibonacci/primeLockdown/division below wave 25, so
   limit/zeroHour/goldenRatio/mirrorDim/drift/inverseSummer/ledgerW25 are endless-only.
   Content the main campaign never shows. (evidence: data/enemies.js:87-95,
   wave.js:184-199) — impact: med, cost: small, risk: low.
3. **Modulus |x| can reflect a full-charge pistol shot back at ~30% of it, which can
   one-shot the player** — reflect is gated by *distance from the player* (≤90px), not
   by weapon source (enemy.js:377-396 admits the approximation: point-blank pistol
   shots DO reflect). At wave 18+, a ×4 charged pistol shot deals ~10k+; ×0.3 reflect
   exceeds the player's whole HP pool. — impact: high (unfair death), cost: small
   (tag sword swings with a melee source, gate on source), risk: low.
4. **6-stance TAB cycle is menu-y in combat** — swapOperator cycles +1 through owned
   operators with a 0.35s swap cd (katana-player.js:298-307); by wave 15 you need up to
   5 taps to reach the = stance (parry) mid-fight; there is no reverse cycle, no direct
   key, no buffering of swap during cooldown. The stance indicator is a bare symbol
   list (ui.js:196-205). — impact: med, cost: small, risk: low.
5. **Late-game (waves 16-25) TTK band is untested — the balance fixtures stop at wave
   15** — balance.test.js pins pistol/eff-value checkpoints to w1-15 only (PISTOL/EFF
   fixtures end at 15); waves 16-25 are verified only for "no one-shot". The sim that
   validated the curve (/tmp/opencode/nz-audit/sim-v3.js, cited in the test header) is
   not in the repo — UNVERIFIED. — impact: med, cost: small (add w20/w25 fixtures or
   check in the sim), risk: low.

## Detailed findings

- **Sword feel is per-spec and good** — arcs 110/110/230 all centered on live aim with
  30° aim-snap (katana-player.js:86-90, 1090-1103), damage lands at mid-sweep 0.17s
  (katana-player.js:622-628), hitstop 0.03/0.05/0.08 (katana-player.js:91), deflects
  during SWING_ACTIVE with step-3 reflect (katana-player.js:374-432). No change needed.
- **Knockback is negligible** — FINISHER_KNOCKBACK = 14px (katana-player.js:102); the
  + stance "knockback" identity (katana-player.js:1158-1160) and finisher push are
  barely readable vs. the 120px slash radius. Low-impact feel item: 14px → ~40-60px.
- **Blink is sound but redundant with dash** — blink 230px/0.22s iframe/2.2s cd
  (katana-player.js:63-67, 1561-1627) and dash 150px/0.18s iframe/0.9s cd both grant
  i-frames; two defensive get-out buttons with near-identical role. Not broken; the
  distinction (reposition vs dodge) is thin. Low.
- **Natural regen does not scale with maxHp** — REGEN = 0.02 HP/frame ≈ 1.2 HP/s
  (katana-player.js:118, 653-655); sim maxHp reaches 4215 at w25 (balance.test.js:8),
  so regen is ~0.03%/s late — healing late game is medkits (30% maxHp, 10% drop,
  main.js:1188-1192), hp pickups (+15% maxHp, main.js:1201-1203), +0.5/kill
  (enemy.js:854). "Healing feels impossible late" is a real risk when the medkit RNG
  dries up. Fix direction: %-of-max regen or a guaranteed healing source per wave.
- **Enemy HP scaling is steep by design but opaque** — every non-fodder enemy gets
  ×(1+0.12·wave²) ×3, plus a 10% chance of ×1.3 anomaly (enemy.js:240-262,
  enemy-utils.js:46-49); at w25 that's ×76×3 = ×228 over base. The player's only
  counter is the same wave-scaled value growth (absorb = enemy value, enemy.js:731-759).
  There is no UI hint that HP inflation is quadratic; the curve is only correct if the
  player farms aggressively — a value-starved run hits a wall with no in-run catch-up
  (only +0.1 maxHp per absorbed point).
- **UNDEFINED (w25 boss) value-match is a confusing capstone** — damage only lands when
  |player.value − target| ≤ 5, target rerolls every 0.5s toward max(20, ⌊v/2+10⌋)
  (boss.js:257-267, 637-666). With value in the thousands, the only way to match is to
  let the 3-miss LOCK fire (boss.js:655-661), so in practice the fight plays as
  "whiff 3 times → then attack" with a floating "? = N" readout (boss.js:1281). The
  escape hatch works (no softlock) but the mechanic reads as arbitrary, not as a
  decision. Fix direction: make the lock visible ("LOCKED: N") and explain the gate in
  the encounter line.
- **Zero (0) enemy is a pure anti-fun trap** — HP 1, inert, drifts at 15% speed
  (enemy.js:165-169, 263-269); killing it curses your next 3 attacks −50%
  (enemy.js:601-608, 366-376). Because its weight is 0.6 at wave 22+, it shows up
  constantly at a point where −50% on 3 attacks is a real DPS loss for no reward
  (normal value payout). At least one in every ~12 spawns is a 0 at w22-25. The
  counterplay is "don't kill it", which conflicts with wave-clear (it must die to end
  the wave). Fix direction: exclude 0 from the clear requirement or make the curse
  avoidable (kill via burn/DoT? it is — NON_PLAYER sources don't consume, but they do
  kill).
- **Root stance (√) damage is flat, not value-scaled** — OperatorBlackHole tickDmg is
  a constant 10/0.5s (operator-projectiles.js:183-191) while enemy HP climbs ×228 by
  w25; dmgMult 1.0 on the data entry (data/operators.js:31) is never read by the
  blackhole path. It's documented CC/utility (excluded from the DPS contract), but the
  well should at least scale its tick with effectiveValue so it stays relevant past
  wave 9. Low-med.
- **DPS contract holds on paper** — stance ratios: add 1.00, multiply 0.98, subtract
  1.08, divide 0.99, equals 0.90 (data/operators.js:17-31); charge tiers ×2/×4 and the
  ignore-shield counter shot (katana-player.js:845-864) are clean. No issue.
- **Economy is decision-light**: kill absorb is automatic (enemy.js:731-759); pickups
  are 15% value/hp, 10% medkit, 5% powerup per kill (enemy.js:868-892); shop has only
  3 one-time purchases (data/shop.js:6-38) — after they're bought, digits have no sink
  and there is no repeatable spending decision. The only real economy choice is
  theorem toggles (3 slots, +15% each, data/theorems.js). Med impact, small cost.
- **Progression is good**: operators at 3/6/9/12/15 (wave.js:213-217), chars at
  wave5/10/15/20/25 + fragment-collection (data/characters.js), boss gauntlet,
  bestiary, 20 ledger fragments (lore.js) — a run clearly builds. The 20-fragment
  requirement for 'i' (data/characters.js:36-40, drop 3% kill / 15% boss-wave,
  enemy.js:723-729) is a long grind but reachable.
- **Boss pacing is regular and readable** — boss every 5 waves (wave.js:222-224),
  pool = 32× practicalDPS ≈ 70s fight (boss.js:42-50), wave-25 UNDEFINED at 28× with
  ~40% uptime; gauntlet ×0.8. No pacing red flags.
- **Event pacing**: first event eligible at wave 8, 1-in-4 per wave (wave.js:184-198)
  matches the design contract; but see finding #2 for reachability.

## Quick wins (<15 min each)

1. Give every expansion enemy a real weight (mirror 0.15, zero 0.08, amicable 0.2,
   factorial 0.3, …) so the base roster keeps a 40-50% share at w15+.
2. Tag sword swings with source 'melee' and gate modulus reflect on it (enemy.js:387-396).
3. Raise FINISHER_KNOCKBACK 14 → ~45px.
4. Add a reverse-cycle key (e.g., `[`/`]` or wheel) or per-stance hotkeys for TAB cycling.
5. Add w20/w25 pistol fixtures to balance.test.js (copy the sim checkpoints).
6. Move epsilon/vector/plotter/tangent unlocks into 20-25 (or 25+ only for endless)
   so the Warden's Index is completable in normal runs (main.js:189-193 claims 27
   types but ENEMY_TYPES has 34 — the achievement count is stale).
7. Make root's well tick scale: 10 + 0.05·effectiveValue per tick.

## Won't-do / preserve

- 3-step sword combo (aim-centered arcs, mid-sweep hit, aim-snap, deflect/parry) —
  matches the design contract exactly and is the best-feeling system in the game.
- Blink fail-fast clamp + 0.5s fail cd (katana-player.js:1580-1593) — good risk design.
- Perfect-dodge → counter → nextShotUnequal chain — excellent skill expression.
- DPS contract ±15% stance balance and the charge-tier pistol — keep as-is.
- Determinism discipline (seeded rng only, dt-based timers, no Date.now in sim paths).
- Boss pool = 32× practicalDPS with phase changes — keep.
- Hazard bands (pillars 5-9, grid 10-14, wells 15-19, shrink 20-24) with countdown
  numerals and telegraphs — readable and fair.
- Amicable pair / Σ interruptible absorb / canceller death pulse — good counterplay
  design; don't touch.
