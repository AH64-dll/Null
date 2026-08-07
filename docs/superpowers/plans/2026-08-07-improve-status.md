# Implementation Status — 2026-08-07 (orchestrator)

Implemented (commits a174c13, 1385715, 7cc6bc3):
- events in normal waves (wave.js full eligibility)
- spawn-weight rebalance (data/enemies.js graded 0.12-0.30)
- modulus reflect source-gated on 'melee' (fairness: no point-blank pistol one-shot)
- death cause 'Slain by X' in the epilogue (takeDamage source + ui.js)
- determinism: boss wave-25 draw rng → hash; ambient dust rng → hash
- palette: player effects cyan→gold (#d4a017); cyan reserved for enemy/foreign
- per-stance signature SFX (add/multiply/subtract/root/equals)
- elite gradient cached per instance
- bundle-smoke via window.eval + W6 primitive assertions; build.js ORDER completeness guard
- UI (subagent): boss HP bar CSS, start-screen overflow + title keyframes, OPERATORS explainer
  strip, controls copy (LMB charge/MMB sword), pause RESTART/QUIT buttons
- Text Size → DOM HUD (--hud-scale)
- stance swap reverse cycle on E (swapBack)

Deferred / preserve (with rationale):
- enemy unlock waves 26-42: documented endless-progression design (data.test pins them);
  endless mode is a real game mode — left as-is.
- root black-hole flat 10 dmg/tick: tested contract (operators.test.js:140) — AoE/CC utility
  by design; excluded from DPS contract.
- natural regen 1.2 HP/s flat: balance sim pin; changing needs sim revalidation (sim not in repo).
- knockback 14px: 45/22px experiments broke the 3-step combo (enemies exit the arc) — reverted;
  tests prove the original is a combo-preserving tuned value.
- cooldown radials: intentionally disabled by the minimal-HUD workstream (ui.js note).
- setMusicVolume during crossfade: musicGain() is read per-frame in the ramp — non-issue.

Remaining recommendations (for future waves):
- wave 16-25 TTK balance fixtures (needs the balance sim checked in)
- Warden's Index count is now dynamic (done)
- zero-enemy curse anti-fun tuning (design tension — restraint event, deliberate)
