# 2026-08-06 — Mechanics Refine: Sword Direction, Jump Replacement, Operator Skills

Status: DRAFT (research agent still gathering references — tuning numbers to be
confirmed/finalized in the research report)
Owner: orchestrator (NumberZero session)
Pipeline: explore → review → plan → implement (sub-agents) → test → review loop
→ 100% green confidence gate.

---

## 0. Ground truth (verified against code + git history)

- Source of truth = individual files under js/ and data/; `js/game.js` is the
  GENERATED bundle (build.js ORDER) — NEVER edit it directly, run `npm run build`.
- Baseline: 41 test files / 1123 tests green (`npm test`).
- Old skills system = OPERATORS stances (deleted in f96e2d8). Last version:

```js
export const OPERATORS = {
  add:      { symbol: '+', name: 'Adder',      dmg: 8,  arc: 90,  cooldown: 400, knockback: 60,          desc: 'Wide arc, reliable',                gunType: 'beam',   weaponDesc: 'Precise pistol' },
  subtract: { symbol: '−', name: 'Subtractor', dmg: 14, arc: 40,  cooldown: 500, pullForce: 180,          desc: 'Pulls enemies closer',               gunType: 'shotgun', weaponDesc: 'Scatter shot' },
  multiply: { symbol: '×', name: 'Multiplier', dmgScale: 0.35, arc: 60, cooldown: 550,                   desc: 'Scales with value',                  gunType: 'burst',  weaponDesc: 'Rapid burst' },
  divide:   { symbol: '÷', name: 'Divider',    dmg: 10, arc: 50,  cooldown: 600, splitCount: 3,           desc: 'Splits tough enemies',               gunType: 'missile', weaponDesc: 'Explosive payload' },
  equals:   { symbol: '=', name: 'Equalizer',  parryWindowMs: 180, cooldown: 900,                          desc: 'Timed parry, reflects hits',          gunType: 'magic',  weaponDesc: 'Homing bolt' }
};
```

- Old wiring: Q = swapOperator (0.4s-ish swap cd); operators gained at wave
  milestones 3/6/9/12 with floating-text banners; HUD `operator-indicator`
  ("STANCE: [+] [−] [×]"); projectile classes OperatorMissile /
  OperatorMagicMissile / OperatorShotgunPellet lived in effects.js; gun types
  dispatch in fireGun() (burst=3 beams ±0.13rad, shotgun=5 pellets ±0.1rad,
  missile=OperatorMissile, magic=OperatorMagicMissile); sword effects per
  operator in melee hit (pull for −, split on kill for ÷, knockback for +).
- Current input: WASD move, LMB gun (hitscan beam + charge tiers), RMB/middle
  sword, Shift dash, SPACE jump (Z-hop), Q = ! factorial burst, F = ÷ Divide
  Glyph, R = √ Root Reel. Key bindings in data/keys.js (localStorage v2).
- Current sword (katana-player.js): 3-step combo — step1 sweep π centered on
  aim, step2 REVERSED (aim+π), step3 2π finisher; damage applies once at
  windup end (blade at 0% sweep); visuals = wedge fill + SlashTrail particle +
  rotating blade line; φ golden-angle overlay for phi char.

---

## 1. Sword direction + animation rework (user issue #1)

Problems (from code):
1. Step 2 centers on `angle + Math.PI` — attacks the OPPOSITE side of the aim.
   Direction control is destroyed on the second hit.
2. Step 3 is a full 360° spin — aim-irrelevant, feels like a random flourish.
3. Damage is applied as an instant wedge at sweep START (blade hasn't moved),
   then the blade animates through the arc — damage and visuals are
   disconnected (hit registers before the swing "connects").
4. Visual noise: translucent wedge fill + SlashTrail crescent + blade line all
   overlap; step 2's reversed wedge draws over step 1's fade; finisher 2π wedge
   = full circle fill. "Messy".

Design (final numbers pending research report):
- All 3 steps center on the CURRENT aim (mouse). No reversal, ever.
  - Step 1: forward slash, arc 110°, from aim−55° to aim+55°.
  - Step 2: return slash, SAME arc zone (aim−55°→aim+55°) but the blade sweeps
    the opposite rotational direction, arc 110° — a whip-back around the same
    axis. Feels like two quick cuts in the same direction, aim stays relevant.
  - Step 3: finisher arc 230° centered on aim (wide sweep, not a spin).
- Optional aim assist: if an enemy is within SLASH_RADIUS and within 30° of the
  raw aim, snap the swing center to that enemy (snap is linear/instant, no
  lerp — preserves determinism, no rng).
- Hit timing: damage applies when the blade crosses the arc CENTER (progress
  0.5 of the active sweep), not at sweep start. Keep single instant hit per
  swing (wedge hit test at that moment) — sweeping hitbox not required.
- Animation: keep ONE clean visual per swing = crisp crescent trail (reuse
  SlashTrail, single spawn, duration 0.28s) + blade line + NO full wedge fill
  (replace the translucent wedge with a thin arc stroke that fades). Slight
  ease-out on the blade sweep (fast first 60%, settle last 40%). Small
  anticipation: 0.06s windup (blade held at start, faint). Hit-stop on connect
  (0.03/0.05/0.08s per step — keep existing values). Finisher: gold, +small
  ExpandingRing. Follow-through: blade holds at end angle for 0.05s before
  retract (no retract animation — top-down arcade, snap back).
- Constants: STEP_ARC → [110°, 110°, 230°] in radians; keep WINDUP 0.08,
  SWING_ACTIVE 0.18, SWING_DURATION 0.26, STEP_LOCK 0.5, SWORD_CD 0.5,
  COMBO_TIMEOUT 0.8. Damage values STEP_DMG [14,14,20] + 0.2·eff — UNCHANGED
  (balance contract).
- Keep perfect-dodge counter + buffered swing + ROUND UP hold mechanics intact.
- Keep the φ golden-angle overlay (phi char) but re-derive from new arc values.

## 2. Jump deletion + replacement skill (user issue #2)

- DELETE: jump(), Z-physics (z/vz/jumping, GRAVITY_RISE/FALL, JUMP_VZ,
  JUMP_IFRAME), _landingDust, ground-shadow shrink in draw(), `jump` key
  binding (data/keys.js), handleAction 'jump' + playJump wiring in main.js,
  index.html controls hint ("SPACE — Jump (Hop)"), any key-binding UI label.
- REPLACE with a movement skill on SPACE. Primary candidate: **BLINK**
  (short-range teleport toward aim/move direction). Numbers (pending research):
  range ~230px, iframes 0.22s, cooldown 2.2s, afterimage particles, passes
  through enemies (no collision mid-blink), can't blink through arena walls
  (clamp to arena bounds). Distinct feel vs dash: dash = fast dodge w/ i-frames
  + perfect-dodge counter window; blink = instant reposition, fewer iframes,
  repositioning tool, no counter. Optional: blink through an enemy triggers a
  small "phase" hit? — NO, keep it pure movement (design restraint).
- Tests: combat.test.js "B4: jump i-frames" → blink iframes; playtest smoke
  (jump → blink); player.test.js jumping=false lines; qa-regression playJump
  mock → playBlink; input/keys tests for the new binding.

## 3. Operator skills revival (user issue #3)

Return the stance system, expanded + adapted to the current game:

- New file data/operators.js (exported OPERATORS config) — added to build.js
  ORDER after data/characters.js (or near other data files).
- 6 operators (user's asks included):
  - `add` + — gun: precise beam (current hitscan look); sword: wide arc 90°,
    knockback. (starter stance, unlocked by default)
  - `multiply` × — gun: 3-missile burst (multiple missiles — user ask #1);
    sword: 60° arc, dmg scales with value (dmgScale 0.35).
  - `subtract` − — gun: shotgun spread 5 pellets; each pellet hit DRAINS
    health (lifesteal on hit — user ask: "minus could drain healths"); sword:
    40° arc + pull enemies toward the player on hit (mini black-hole flavor).
  - `root` √ — gun: fires a BLACK HOLE projectile (gravity well at target
    point: pulls enemies ~4s, ticks damage, ExpandingRing visual — reuse
    hazard gravity-well look) (user ask: "root will make black holes"); sword:
    50° arc with reel-pull on hit (reuse rootReel pull logic on the hit enemy).
  - `divide` ÷ — gun: explosive missile (OperatorMissile), on hit splits into
    3 fragments (splitCount 3); sword: 50° arc, kills split into weaker
    fragments (old behavior).
  - `equals` = — gun: homing magic bolt (OperatorMagicMissile); sword: 40°
    arc; stance adds a TIMED PARRY (press R? no — see below) … or keep = as
    stance with parry-on-sword-press window 180ms reflecting projectiles.
    (Keep it: parry triggers on sword press while in = stance, 180ms window,
    reflects enemy projectiles, 0.9s internal cd.)
- Stance cycling: **Q/Tab?** — current Q = factorial burst (!). Decision:
  keep Q = factorial burst (existing feature), put stance swap on **TAB** (not
  bound today) and/or mouse-wheel? Keep it simple: TAB = swap operator (short
  0.35s swap cooldown to prevent accidental double-swaps). Old game used Q —
  note the change in the pre-game controls screen.
- Unlocks at wave milestones (old cadence, extended): start +, wave 3 ×,
  wave 6 −, wave 9 √, wave 12 ÷, wave 15 =. Floating-text banners + sound.
- HUD: minimal "STANCE" indicator — small text near the HP/ledger bar showing
  all owned operator symbols with the active bracketed, e.g. `[+] − ×`; update
  every frame from a single DOM element (or canvas text — check ui.js HUD
  approach; keep Stark Ledger style: serif, ink color). No cooldown cards
  needed except = parry indicator (brief).
- Balance contract: gun base damage stays ≈ current pistol DPS per stance
  (tuning: add=14 base + 0.2·eff; others scale so total DPS ±15% of current);
  sword per-step damage unchanged (STEP_DMG) — only arcs/effects change.
  Existing tests asserting pistol/sword numbers must stay green unless
  explicitly operator-gated (tests run with default + stance → identity).

## 4. File ownership (implementation agents, ≤3 parallel)

Wave A (ONE agent): sword-agent — katana-player.js sword methods + draw block,
effects SlashTrail usage, sword tests. NO other files.
Wave B (TWO agents in parallel):
  - movement-agent: katana-player.js jump/blink methods + draw shadow removal,
    main.js handleAction, data/keys.js, index.html hints, ui.js key-binding
    labels, jump/blink tests. (Owns katana-player.js jump/blink REGION only.)
  - operators-agent: data/operators.js (new), katana-player.js gun/stance
    region (shootPistol → stance dispatch, swapOperator, wave-unlock hooks,
    black-hole/missile/homing projectile classes in effects.js or katana),
    main.js (TAB binding, unlock banners), ui.js + index.html (stance
    indicator, controls screen), build.js ORDER, operators tests.
Wave C: review-agent — independent verification pass: diff review, run full
suite, flag regressions; fix loop via 1-2 fix agents if needed.
Conflicts: katana-player.js is shared between sword (Wave A) and movement +
operators (Wave B) — sequence Waves A then B to avoid merge conflicts; or give
each agent disjoint method regions and run A+B, but orchestrate a careful
merge review afterward. PREFERRED: sequential A → B (parallelism kept at 2 in
B via movement/operators which touch mostly disjoint files).

## 5. Confidence gate

After each wave: `npm run build` + `npm test` (full suite ~3min). Gate:
100% of tests green INCLUDING new tests; no regressions; build clean. If red,
dispatch fix agent(s) → re-run. Only when green AND a final independent review
passes do we commit (user's 100% confidence loop).


---

## 6. FINALIZED NUMBERS (from research report 2026-08-06, RA2)

### Sword (final)
- Arcs: [110°, 110°, 230°], ALL centered on live aim. Step 2 = same-zone backhand re-cut (never aim+π).
- Timing: windup 0.06s → active 0.18s → follow-through hold 0.05s → snap retract.
- Damage: single wedge hit at sweep progress 0.5. Hit-stop 0.03/0.05/0.08. STEP_LOCK 0.5, SWORD_CD 0.5,
  COMBO_TIMEOUT 0.8. Full 3-step cycle ≈ 0.9s.
- Trail: ONE SlashTrail crescent 0.28s + thin arc stroke; NO wedge fill. Aim-snap ≤30° within
  SLASH_RADIUS, instant, all 3 steps re-snap.
- ★ NEW: deflect during SWING_ACTIVE — steps 1-2 destroy 1 projectile each; step 3 reflects up to 3,
  becoming player-owned at their base damage for 0.6s. (Katana Zero bullet-deflect identity.)

### Blink (SPACE, replaces jump)
- 230px toward aim/move dir, cast 0.10s, i-frames 0.22s, cd 2.2s. Fail-fast: destination beyond bounds →
  clamped teleport + 0.5s fail-cd. Passes through enemies. Afterimage particles. NO damage, NO counter.
- Buffered: SPACE during an action queues blink for action end.

### Operators (Noita-style data model in data/operators.js)
- Fields: { symbol, name, desc, gunType, spellsPerCast, spreadDeg, castDelayS, rechargeS, dmgMult,
  swordArcDeg, swordEffect, unlockWave, weaponDesc }
- add +: beam hitscan (current pistol look), arc 90°, knockback. Start unlocked.
- multiply ×: 5 missiles, ±8°, 0.25× dmg each, cd 550ms, homing 240°/s after 0.15s, life 1.5s, arc 60°.
  Unlock wave 3.
- subtract −: 5 pellets ±5.7°, 0.35× each, drain 1 HP per pellet (cap 3/volley), arc 40° + pull.
  Unlock wave 6.
- root √: gravity well at aim point — radius 180px, pull 1200 px/s², 4s, tick 8 dmg/0.5s, ExpandingRing,
  cd 6s, arc 50° + reel-pull on sword hit. Unlock wave 9.
- divide ÷: missile 10 dmg + splitCount 3 fragments at 0.4× on kill/hit, arc 50° + split-on-kill. Unlock 12.
- equals =: parry 180ms window on sword press, reflects projectiles ≤120px, internal cd 0.9s; gun = homing
  bolt (nearest-enemy seek), cd 900ms. Unlock 15.
- Stance swap: TAB (0.35s swap cd). HUD: STANCE indicator (owned symbols, active bracketed).
- DPS contract: volley/pellet ceilings ≈ 1.0-1.25× current pistol; if weak at range raise homing turn
  rate to 360°/s BEFORE touching damage.
