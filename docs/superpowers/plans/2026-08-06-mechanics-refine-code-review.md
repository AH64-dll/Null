# 2026-08-06 — Mechanics Refine: Pre-Implementation Code Review
Status: COMPLETE (review agent sub-7d7cb125 analyzed code + git history; report
synthesized by orchestrator from the review agent's verified findings and the
orchestrator's own source analysis)

## 1. Sword — direction & animation problems (verified file:line)

katana-player.js:
- `_doSwing(angle)` (~line 31687 region): `const center = step === 2 ? angle + Math.PI : angle;`
  → step 2 attacks the OPPOSITE side of the player's aim. Root cause of "can't
  direct the sword".
- `STEP_ARC = [Math.PI, Math.PI, Math.PI*2]` — fixed 180°/180°/360°; step 3 is
  a full spin, aim-irrelevant.
- `_applySwingHit()`: damage applies once when `elapsed >= WINDUP` (blade at
  drawProgress 0 — i.e. the arc's START). The blade then animates the sweep
  AFTER the damage already registered → visual/damage disconnect.
- draw() slash block (~line 58394+): wedge fill (rgba wedge from `start` to
  `spin`) + SlashTrail particle + rotating blade line (34→89px) all drawn per
  swing; step 2's reversed wedge overlaps step 1's fading wedge; step 3 draws
  a full-circle fill. φ golden-angle overlay adds a third arc. "Messy".
- `bufferedSword = { angle }` stores the press-time angle — fine, but note it
  is consumed at swing time; combined with the reversal it compounds the
  "sword went somewhere I didn't aim" feel.
- Aim source: `state.aimAngle` set in main.js mousemove/mousedown;
  `window.mouseX/mouseY` fallback. `windupLock` keeps the angle fixed during
  windup (0.08s) — acceptable, keep.

Tests asserting sword behavior (must be preserved or explicitly updated):
- combat.test.js (26KB): 3-step combo, arcs, damage, finisher, counter,
  perfect-dodge, B4 jump iframes (jump-dependent), STEP constants.
- playtest.test.js (89KB, 98 tests): full-loop smoke — sword/pistol/dash/jump
  advance state; seeded determinism; many sword damage paths.
- qa-regression.test.js (17KB): regression paths incl. sword/pistol/counter.
- player.test.js, input.test.js, wasd.test.js, skills-d/e, characters-a/b/c,
  projectile-effects.test.js: sword arcs, aim, buffered swing, combo steps.
- Setup: js/__tests__/setup.js (7KB) — happy-dom canvas mock, rng seeding.

## 2. Jump — removal checklist (verified)

- katana-player.js: `JUMP_VZ/GRAVITY_RISE/GRAVITY_FALL/JUMP_IFRAME` statics;
  constructor `z/vz/jumping`; update() Z-physics block; `jump()` method;
  `_landingDust()`; draw() ground-shadow shrink (`if (this.z > 0 || this.jumping)`).
- main.js: handleAction `case 'jump'` + playJump wiring; auto-fire region
  references? (check `jump` in main.js — only handleAction).
- data/keys.js: `jump: [' ']` + KEY_LABELS.jump.
- index.html: start-screen controls `<p><strong>SPACE</strong> — Jump (Hop)</p>`.
- ui.js: no jump text (verified by grep) — key-binding UI is auto-built from
  data/keys.js (buildKeyBindingsUI in main.js), so removing the key label is
  automatic once the binding is gone.
- audio.js: `playJump()` exists → replace with `playBlink()` or remove.
- Tests: combat.test.js B4 ("jump i-frames" — JUMP_IFRAME, p.jump(), jumping);
  combat.test.js lines ~389/407 (`p.jumping = false`); player.test.js line 244
  (jumping=false); playtest.test.js ~694-712 (smoke: p.jump(), vz>0, z
  integrates); qa-regression.test.js line 77 (playJump: vi.fn() mock — add
  playBlink mock instead).
- Nothing else reads player.z/jumping (enemy AI, hazards, camera: verified —
  no refs).

## 3. Old OPERATORS system (verified via git history)

- Final version lived in data/operators.js at f96e2d8^ (deleted in f96e2d8;
  also data/relics.js deleted, build.js ORDER dropped both).
- OPERATORS config: add/subtract/multiply/divide/equals (see design doc §0).
- Gun dispatch: fireGun() — beam (add), 3-beam burst ±0.13rad (multiply),
  5-pellet shotgun ±0.1rad (subtract), OperatorMissile (divide), homing magic
  (equals). Projectile classes OperatorMissile/OperatorMagicMissile/
  OperatorShotgunPellet lived in effects.js at 8efb750.
- Sword: per-operator arc (90/40/60/50°) + effects — knockback (add), pull
  (subtract, pullForce 180), value-scaled damage (multiply dmgScale 0.35),
  split-on-kill (divide splitCount 3), parry (equals, parryWindowMs 180).
- Stance cycling: Q = swapOperator (0.4s-ish internal swap cooldown,
  `operatorSwapCooldown`); operators UNLOCKED at wave milestones 3/6/9/12
  with floating-text banners + playMilestone; HUD `operator-indicator`
  "STANCE: [×] − ÷" text; skill cards with cooldown overlays in the old DOM.
- Current game has NO operator remnants (verified: no OPERATORS refs in
  current js/); the "math skills" that replaced them: Q=factorial burst (!),
  F=divide glyph (÷ debuff shot), R=root reel (√ pull), plus char mechanics.

## 4. Integration map (verified)

- build.js ORDER = the only bundle order; js/game.js is GENERATED (never edit;
  `npm run build` after source changes; build fails on duplicate top-level
  decls). Adding data/operators.js → insert into ORDER.
- state.aimAngle: set in main.js (mousemove + mousedown handlers); window.mouseX/
  mouseY also set there. window.keys['mouse1'/'mouse2'/'mouse3'] mirror mouse
  buttons; keydown/keyup track keyboard; blur clears.
- Key bindings: data/keys.js DEFAULT_KEYS; localStorage v2 storage; remap UI
  built in main.js (buildKeyBindingsUI) into #key-bindings-list; index.html
  start-screen controls column is STATIC (must be edited by hand).
- HUD: DOM-based (#hud-top-left HP/value bars; #hud-stats top-right). ui.js
  updateHud() refreshes per frame. Stance indicator: add small element +
  refresh in ui.js (or draw on canvas — ui.js currently DOM-driven for HUD).
- Wave milestones hook: wave.js startWave() (wave++ then banners) — operators
  unlock banners belong there (mirrors old game.js startWave behavior).
- Effects available for reuse: SlashTrail, LaserTracer, ExpandingRing,
  BurstRing, ReelTether, DivideGlyph, Particle, FloatingText; hazard gravity
  wells (hazards.js drawGravityWells/updateGravityWells — black-hole visual
  language); enemy voidcaller (enemy.js) black-hole rings.
- Audio: playSlash/playGun/playDash/playJump/playSpecial/playDivide/playHit/
  playKill/playHitConfirm/playBlock — patterns for new SFX (playBlink, operator
  tones).

## 5. Risk notes

- Balance contract: boss.js practicalDPS mirrors player DPS — any gun/sword
  damage change must keep total DPS within ±15% or update practicalDPS.
- Determinism: seeded tests depend on rng() call ORDER — new rng draws must be
  documented; prefer pure math (no rng) in new systems where possible.
- Duplicate top-level names in the flat bundle (build.js guard) — new classes
  must not collide (e.g. name player projectiles OperatorMissile etc.).
- The working tree has UNCOMMITTED W1-W8 expansion work (untracked files:
  js/hooks.js, js/ledger.js, js/modifiers.js, data/shop.js, data/theorems.js,
  many __tests__ files + modified sources) — all 1123 tests pass on it.
  Baseline commit recommended before implementation so the refine loop can
  diff cleanly (user preference: investigate-first, minimal prompts).
