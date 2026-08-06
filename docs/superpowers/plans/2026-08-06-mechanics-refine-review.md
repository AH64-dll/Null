# 2026-08-06 — Mechanics Refine: Independent Review (Wave C)
Status: COMPLETE — reviewed commits 2cb2476 (Wave A) + 0653a66 (Wave B1) + 7cfd41c (Wave B2)
Reviewer: Wave C review agent (read-only; no game files modified)

## 0. Verification basis
- Specs read: `2026-08-06-mechanics-refine-design.md` (§0-§6, final numbers), `code-review.md`, `research.md`.
- `git log f89de42..HEAD` = 3 commits (2cb2476, 0653a66, 7cfd41c). Full `git diff f89de42` reviewed:
  js/katana-player.js (+670), js/operator-projectiles.js (new +426), js/main.js, js/wave.js, js/ui.js,
  data/operators.js (new), data/keys.js, index.html, build.js, js/audio.js, 10 test files, js/game.js (generated).
- `npm run build` → clean; regenerated js/game.js == committed (bundle in sync; duplicate-name guard OK;
  ORDER sane: data/operators.js after data/characters.js, js/operator-projectiles.js after js/effects.js,
  both before katana-player.js).
- Full suite: `npm test` → **44 files / 1185 tests PASS (185s)**. Baseline was 41/1123 → +3 files/+62 tests.

## 1. Diff review — findings

### Wave A (sword) — PASS
- STEP_ARC [110°,110°,230°] all centered on live aim; step-2 reversal (angle+π) deleted; step 3 = 230° not 360°. ✔
- Hit resolves at sweep progress 0.5 (WINDUP + SWING_ACTIVE/2 = 0.17s); huge-dt fallback still resolves. ✔
- One SlashTrail + thin stroked cut arc; wedge fill gone; ease-out (easeOutQuad) visual-only; φ overlay re-derived. ✔
- Aim snap: ≤30° within SLASH_RADIUS(+enemy.size·0.5 fudge), instant, per-step re-snap, no rng. ✔
- STEP_DMG [14,14,20]+0.2·eff, hit-stop 0.03/0.05/0.08, STEP_LOCK/SWORD_CD 0.5, COMBO_TIMEOUT 0.8 — unchanged. ✔
- DEVIATION (visual, LOW-MED): comments claim step 2 sweeps the "opposite rotational direction" (whip-back),
  but no code implements it — `_doSwing`/draw/SlashTrail sweep start→end identically for steps 1 and 2.
  Steps 1-2 animate as two identical-direction cuts (hit logic unaffected — single center wedge either way).
  Suggest: in `_doSwing`/draw, for step 2 use `spin = start + sweep·(1−eased)` (or mirror start/end) + a
  SlashTrail `reverse` option.
- NOTES (design-internal contradictions, implementation follows explicit constants — no action needed):
  §6 "windup 0.06s" vs kept WINDUP 0.08 (§1 says keep 0.08); §6 "follow-through hold 0.05s" absent
  (0.26 = 0.08+0.18 exactly); §6 "full 3-step cycle ≈ 0.9s" vs constants → actual ~2.28s (per-swing
  cadence 0.76s is the sub-second KZ reference; doc arithmetic wrong, not the code).

### Wave B1 (blink) — PASS
- All final numbers exact: BLINK_RANGE 230, BLINK_CD 2.2, BLINK_IFRAME 0.22, BLINK_CAST 0.10, BLINK_FAIL_CD 0.5. ✔
- Fail-fast clamp (dest != raw → 0.5s cd), buffered press (SPACE during swing/dash queues to action end),
  movement-key direction wins else aim, passes through enemies, no damage/counter. ✔
- handleAction 'blink' wired; key binding jump→blink; index.html hint updated; playJump→playBlink
  (setTimeout is safe: playTone guards audioSuspended); keys-storage v2 merge iterates DEFAULT_KEYS so
  legacy stored `jump` bindings are dropped cleanly. ✔
- NOTES: §2 text "fewer iframes" vs final numbers 0.22 > dash 0.18 (numbers section wins — balanced by
  2.2s cd); `_startBlink` comment "no rng" is inaccurate — it draws rand() ×22 (seeded; old jump drew
  ×14) — seed-determinism preserved, stream offset differs; 0.10s cast is visual-only (instant teleport) —
  consistent with fail-fast semantics.

### Wave B2 (operators) — CONDITIONAL PASS / FIX
- Data model matches §6: 6 stances, fields, unlock waves 1/3/6/9/12/15, TAB swap 0.35s, wave.js milestone
  gate, HUD #stance-indicator element + ui.js refresh (owned symbols, active bracketed), banners + TAB hint. ✔
- multiply 5×0.25 ±8°, homing 240°/s after 0.15s, life 1.5s ✔ (homing 4.18879 rad/s); subtract 5 pellets
  0.35×, drain 1 HP/pellet cap 3/volley ✔; root black hole radius 180 / 4s / 8 dmg per 0.5s / ExpandingRing /
  cd 6s ✔; divide 3 fragments 0.4× on hit/kill ✔; equals parry 180ms const / radius 120 / cd 0.9 + homing
  bolt cd 0.9s ✔; deflect budget steps 1-2 → 1, step 3 → 3 ✔; boss.js practicalDPS untouched (matches + stance). ✔
- Determinism: no unseeded rng / Date.now in any new sim path (Date.now only in draw pulses); ctx
  save/restore balanced (asserted by tests); no duplicate top-level names. ✔
- ISSUES:
  - HIGH — DPS contract violated under sustained-DPS reading. Base pistol = 77.8 dps (14/0.18). Per-stance
    ceiling: add 1.00× (77.8), multiply 0.41× (31.8), subtract 0.63× (49.0), divide 0.30× (23.3; 0.66× with
    all 3 fragments), equals 0.20× (15.6), root ~0.14× per enemy in radius (10.7). Design §3/§6 contract is
    "total DPS ±15% of current pistol" and "volley/pellet ceilings ≈ 1.0-1.25×". The research's "1.25×
    ceiling" compares ONE volley to ONE pistol SHOT, ignoring the 0.55s vs 0.18s fire rate — an
    apples-to-oranges error. Every non-add stance is a damage downgrade (worst: equals 0.2×, multiply 0.41×),
    so boss fights (pool = 70s of practicalDPS) run ~1.6-5× longer with a switched stance. Suggest: renormalize
    by cooldown — e.g. multiply dmgMult 0.55-0.65 (or cd ~0.25s), subtract cd 0.35s (or 0.5×/pellet),
    divide cd 0.45s (with fragments), equals accept as utility or buff bolt; then add a balance test
    asserting per-second stance DPS within ±15% of pistol (currently NO test covers the contract).
  - MEDIUM — §6 "step 3 deflect REFLECTS up to 3 (player-owned, base damage, 0.6s)" is NOT implemented:
    generic deflect destroys up to 3 (steps 1-2 destroy 1, step 3 destroys 3). No 0.6s ownership timer
    exists anywhere. Katana-Zero "bullet answer" identity reduced to destruction.
  - MEDIUM (feel) — black-hole pull is negligible: implemented as fixed per-frame displacement ½·1200·dt² ≈
    10 px/s → ~40px over its 4s life vs 180px radius. The design/research "pull 1200 px/s² / pulls enemies"
    barely reads in play (tests even codify the 10px/s — operators.test root case). Suggest: accumulate
    velocity (v += 1200·dt) with a cap, or use ~1200·dt²·(larger) / constant pull ~120-200 px/s.
  - LOW-MED — parry effective window is 100ms, not 180ms: `_deflectProjectiles` gates everything on
    `inActive` (elapsed ≥ WINDUP 0.08), so the 0.18s PARRY_WINDOW only spans [0.08, 0.18). Suggest: run the
    parry branch from elapsed 0 (during windup) or extend the window past the windup.
  - LOW — spread interpretation: design "±8°"/"±5.7°" (off-aim) implemented as TOTAL cone (each missile/
    pellet ≤ ±4°/±2.85°). Halved vs legacy ±0.13 rad / ±0.1 rad. Tighter volleys (accuracy buff, AoE nerf).
  - LOW — stance swap mid-swing: arc is read from the ACTIVE stance at draw/hit time, not snapshotted in
    `_doSwing` — TAB during a swing retroactively changes the drawn arc and the hit wedge. Suggest: capture
    `this.swingArc = this._stepArcRad(step)` at swing start.
  - LOW — black hole spawns at fixed 320px along the aim ray (design: "at aim point"); clamp 40..W-40.
  - LOW — divide missile does dmgMult 1.0 × pistol base (~14+) vs design "10 dmg"; sword pulls (−20px,
    √ 30px) are positional jolts without the "reuse rootReel pull logic" resist/reel behavior.
  - NOTE — add sword arc 110° vs §3's "90°" (consistent with §6 default 110/110/230 — fine); per-stance
    step-3 widening +120° cap 230 (design silent); `+` stance knockback now applies on EVERY landed step
    (steps 1-2) — tests had to start enemies 20-40px closer to keep chains in SLASH_RADIUS (feel note:
    ~14px/hit, trivial to close at 204px/s — acceptable, but watch it in playtests).

## 2. Cross-file grep — CLEAN
- No jump/z/vz/jumping/landingDust/playJump references in game code except intentional history comments
  (main.js:1593, katana-player.js:31/1469, audio.js:252). No `translate(...-z)` leftovers. Tests reference
  jump only as "fully removed" assertions. balance.test.js "no stepped jump" = wave-difficulty comment.
- Blink wired in handleAction; TAB → 'swap' → swapOperator; HUD element exists in index.html + updated in
  ui.js; build.js ORDER correct. index.html controls updated (SPACE Blink, TAB Swap Stance).

## 3. Test audit — PASS
- Full suite green: 44 files / 1185 tests (~3min), incl. 98-test playtest determinism smoke (jump→blink
  path updated, PLAYER_NUMERIC z/vz removed).
- blink.test.js (14): asserts exact range/diagonal/movement-preference/rebinds/i-frames/cd/fail-fast clamp/
  pass-through/buffering/no-damage — strong.
- sword-direction.test.js (17): asserts per-step aim centering (front hit / rear miss on steps 1-2, 230° not
  full-circle on step 3), exact mid-sweep timing (0.16 no hit / 0.17 hit), huge-dt fallback, windup aim-lock
  release, snap ±30° boundaries, draw save/restore balance + eased blade angle + stroke-not-fill + φ overlay,
  combo cadence 1→2→3→1 + hit-stop — strong.
- operators.test.js (25): config fields/unlocks/swap/unlock banners/wave-gate/beam identity/volleys/homing
  steer/lifedrain cap/black-hole ticks+pull/divide split/parry window+cd/deflect budgets/HUD/determinism —
  strong mechanically, BUT it enshrines implementation choices that deviate from the spec (10px/s pull,
  halved spreads) and has NO assertion of the per-second DPS contract — add one (see HIGH above).
- Existing tests were updated honestly (mid-sweep timing, direction rework, + knockback standoff) — no
  weakened assertions found; the playtest smoke now exercises the buffered-blink path.

## 4. Feel audit (gameplay conscience)
- Sword cycle: per-swing 0.76s (0.26+0.5) — sub-second, KZ-appropriate; 3-step combo ~2.28s cadence is
  deliberate (STEP_LOCK contract). Mid-sweep hit + hit-stop makes each cut read. PASS.
- Blink 230px ≈ 23% of a 1000px arena (doc says 960 — pre-existing doc drift) — good reposition scale;
  0.22s i-frames < dash's frequency (2.2s vs 0.9s cd) — distinct identity, no dash overlap. PASS.
- Operator stances: utility fantasy is right (homing, lifedrain cap 3/volley ≈ 6 HP/s ceiling — not
  overpowered, black hole zone, split, parry), but switching stances = a DPS downgrade (0.2-0.66×) → the
  unlocks feel like nerfs until renormalized. This is the one change that would feel bad in a real run.
  CONDITIONAL PASS → FIX DPS.
- Deflect (destroy-only) still answers bullets, but the designed step-3 reflect (the "send it back" moment)
  is missing — the parry (equals) is the only reflect and it is effectively 100ms. CONDITIONAL PASS → FIX.

## 5. Verdicts
- Wave A (sword direction/animation): **PASS** — spec-faithful; one visual deviation (step-2 whip-back) LOW-MED.
- Wave B1 (blink): **PASS** — all final numbers exact, wiring clean, tests strong.
- Wave B2 (operators): **FIX before GO** — DPS contract violated (HIGH), step-3 reflect missing (MED),
  black-hole pull cosmetic (MED), parry 100ms effective (LOW-MED), plus LOW polish items.
- Pipeline hygiene: **PASS** — build clean, bundle in sync, determinism clean, ctx balanced, no stale refs,
  1185/1185 green.

## 6. Recommended fix order (for a fix agent)
1. Renormalize stance DPS to pistol ±15% (multiply/subtract/divide/equals — dmgMult or rechargeS), add a
   contract test. [HIGH]
2. Implement step-3 deflect reflect (player-owned, base damage, 0.6s) or explicitly amend the design. [MED]
3. Black-hole pull: accumulate velocity or raise per-frame displacement (~10×). [MED]
4. Step-2 whip-back sweep direction (visual) + parry window from press (180ms) + snapshot swing arc at
   swing start. [LOW-MED]
5. Optional: spreads ±design reading, black hole at true aim point, divide 10 dmg, reel-style root pull. [LOW]


---

## Wave D re-verification (74d78ce, review agent)

Re-reviewed `git diff 7cfd41c..74d78ce` against all 6 report items; re-ran build +
tests. No game files modified by this review.

VERDICT: **ALL 6 ITEMS VERIFIED — GO.** Full suite 44 files / 1190 tests green
(1185 → 1190; +5 new tests). Build clean, js/game.js regenerates identical.

1. HIGH DPS contract — FIXED. data/operators.js renormalized and documented
   (ratio = dmgMult·spellsPerCast[/divide +3×0.4] / rechargeS × 0.18).
   Independently recomputed from the committed file: add 1.000, multiply 0.982,
   subtract 1.080, divide 0.990, equals 0.900 — all inside 0.85-1.15. Root
   explicitly excluded (AoE/CC utility; tick 10). New operators.test.js "DPS
   contract" block asserts the band for every damage stance. Note for the
   orchestrator: this supersedes §6's literal per-projectile numbers
   (multiply 0.25×→0.6×, subtract 0.35×→0.6×, divide "10 dmg"→1.5×base=21,
   equals cd 900ms→0.50s/dmgMult 2.5) — the contract is the stated intent; the
   doc comments record the deltas. Accept.
2. MED step-3 deflect reflect — FIXED. Step 3 destroys up to 3 AND spawns a
   player-owned OperatorHomingBolt per projectile (dmg = proj.value, life
   0.6s, aimed at nearest enemy; no-enemy fallback sends it back along its
   incoming vector). Steps 1-2 stay destroy-only budget 1. Tests assert bolt
   count/dmg/life/aim. Parry reflect unchanged (0.5× value — design silent).
3. MED black-hole pull — FIXED. Per-enemy velocity accumulation (1200 px/s²,
   cap 500 px/s, per-enemy pullV Map with dead/left-radius cleanup;
   deterministic, no rng). An enemy 150px out now crosses ~400px in the first
   second (vortex pin near center; test asserts ≥100px in 1s). tickDmg 8→10
   (documented; root still excluded from the contract).
4. LOW-MED parry window — FIXED. Parry branch no longer gated by `inActive`:
   runs from the press through PARRY_WINDOW while `!swingHitDone` — effective
   window ~170ms (0 → mid-sweep hit resolution at 0.17s; the last 10ms of the
   180ms spec is absorbed by hit resolution). Test asserts a reflect during
   the windup (elapsed 0.05).
5. LOW-MED step-2 whip-back + swingArc snapshot + spreads + aim point —
   FIXED. SlashTrail gains `opts.reverse` (backward-compatible); draw()
   mirrors start/spin and the φ overlay for step 2; swing arc snapshotted in
   `this.swingArc` at _doSwing and used by both _applySwingHit and draw()
   (fallback for pre-snapshot state) — mid-swing TAB cannot retroactively
   widen the hit wedge (test covers it). spreadDeg is now a true HALF-WIDTH:
   outer projectiles at exactly ±8°/±5.7° (tests updated). Black hole spawns
   at window.mouseX/Y when available (else 320px fallback), clamped
   40..W-40/40..H-40.
6. LOW items — RESOLVED (spreads, aim point, swingArc) as above. Remaining
   accepted-as-documented deltas: divide missile 21 dmg, equals cd 0.5s,
   root tick 10 (all contract-driven and commented in data/operators.js).

Residual notes (no action required): parry ≈170ms not 180ms (hit-resolution
rounding); arena width doc drift (1000px vs "960px") is pre-existing;
`_startBlink` comment "no rng" still technically inaccurate (22 seeded rand()
draws — determinism preserved).
