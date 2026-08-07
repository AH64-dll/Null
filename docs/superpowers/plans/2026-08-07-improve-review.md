# Improvement Wave Review — 2026-08-07

Reviewed commits: a174c13 (wave 1) · 1385715 (textScale→DOM) · 7cc6bc3 (swapBack).
Reviewer: nz-review-wave sub-agent (verification extracted from its transcript after
the agent stalled before sending its reply; verdicts below are its documented findings,
with orchestrator fixes applied on top).

## Verdicts per verification item

1. EVENTS (wave.js full eligibility) — PASS
   - rng consumption unchanged (gate 1 + pick 1) → seeded determinism preserved.
   - Endless division-guarantee branch (wave>=14 && <25) intact.
   - Wave-25 final-boss behavior unchanged by the picker change (the old code already
     used the full table at wave>=25).
   - All 10 EVENT_BANNERS exist (main.js).

2. MODULUS REFLECT source-gating — ISSUE (fixed)
   - ✓ Only sword primary (3-step) + pi wheel pass 'melee' → reflect.
   - ✓ Pistol passes 'pistol' → never reflects.
   - ✓ Root reel (undefined), burst ('burst'), roundup ('roundup'), burn ('burn') never
     reflect — no OTHER weapon gained reflect.
   - ✓ ≤90px distance check retained as secondary guard.
   - ✗ FOUND: the sword's ∂ Partial Derivative second hit
     (enemy.takeDamage(dmg*0.5, this)) passed NO source — a swing-family hit that
     silently never rolled reflect (and recorded no death cause). FIXED: now passes
     'melee' (katana-player.js).

3. DETERMINISM — PASS
   - boss.js wave-25 draw: no rng() remaining (per-frame hash).
   - main.js ambient dust: pure hash of gameTime, zero rng consumed.
   - No other draw-path rng() found in the reviewed files.

4. PALETTE — ISSUE (fixed)
   - ✓ effects.js player primitives (SlashTrail/HitSpark/LaserTracer/ExpandingRing/
     BurstRing/DivideGlyph) default #d4a017; remaining #00e5ff is enemy-owned
     (ChainLine/PulseRing/ZoneRing) + reflected-bullet tint (intentional foreign marker).
   - ✓ operator-projectiles.js: zero cyan.
   - ✓ dash ghosts, muzzle, tracer, π symbol, slash trail gold.
   - ✗ FOUND: π wheel ARC + swing CRESCENT + blade stroke remained cyan
     (rgba(0,229,255,…) / rgba(180,240,255,…)) — player-owned primitives missed by the
     sweep. FIXED: all three now ledger gold (katana-player.js).

5. UI (subagent batch) — PASS
   - Pause buttons in index.html + wired (ui.js wirePauseMenuButtons IIFE, guarded).
   - CSS braces balanced; @keyframes title-fade-in restored.
   - Boss-hp-bar CSS present; layout analysis: bar at top:52px inside the nameplate
     clears the ~40px content box at scale 1 (minor overlap only at --hud-scale 2.0).
   - OPERATORS strip lists all 6 stances with exact data/operators.js descs.

6. textScale → DOM HUD — PASS
   - #hud { --hud-scale: 1 } default exists (calc() never invalid); set at boot + change.
   - initGame does not clobber the property.

7. swapBack — PASS
   - DEFAULT_KEYS = 13 actions; swapOperator(dir) modular math correct (n=2 fwd 0→1→0;
     n=6 back 0→5); CODE_ALIAS e/tab added; remap UI iterates the action map generically.

8. BUILD / BUNDLE — PASS
   - npm run build succeeds (ORDER completeness guard active; js/game.js excluded).
   - bundle-smoke via window.eval: W6 primitives asserted on window; 5 targeted test
     files (143 tests) green, incl. wave/events/bundle-smoke/characters-a/data.

## Verdict: GO (2 minor issues found → both fixed by the orchestrator; suite re-run below)

Remaining minor notes (accepted, pre-existing):
- Death-cause gaps: bomb/black-hole-zone/inverse-retaliation player damage pass no
  source → 'Slain by' may be empty for those. Cosmetic; future polish.
- The NON_PLAYER_ATTACK_SOURCES set check in the modulus gate is now redundant
  (source must equal 'melee'); harmless.
