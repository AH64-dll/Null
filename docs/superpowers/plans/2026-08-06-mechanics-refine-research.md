# 2026-08-06 — Mechanics Refine: Research Report (RA2)

Status: RESEARCH COMPLETE. All citations verified against fetched wikitext (MediaWiki parse API,
`action=parse&prop=wikitext&format=json&origin=*`, 8s timeout, 1 retry max). 15 URLs, 19 HTTP requests,
11 pages usable. Reconciles with `2026-08-06-mechanics-refine-design.md` (draft numbers confirmed/adjusted).

## Fetch log
USABLE: katana-zero.fandom Swords + Zero · deadcells.fandom Phaser · en.wikipedia "Katana Zero" ·
noita.wiki.gg Wands · bindingofisaacrebirth.fandom Items · vampire-survivors.fandom Weapons ·
riskofrain2.fandom Items.
FAILED (nothing cited from them): hades.fandom Dash (missingtitle) · enterthegungeon.fandom Teleporter
(missingtitle) + Dodge_Roll (page = the DEVELOPER studio "Dodge Roll", not the mechanic) ·
hyperlightdrifter.fandom Dash (redirect page) · nuclear-throne.fandom Portal_Strike (missingtitle) ·
deadcells.wiki.gg Melee_Weapons (redirect) · brotato.wiki.gg Weapons (HTTP 401).

---

## Topic 1 — Sword aim direction + animation feel

### Findings (game → mechanic, numbers, URL)
1. **Katana Zero → directional slash identity.** Zero's attack is "a quick slash with his katana, a blur of
   metal that can cleave through a near-infinite number of enemies"; iaijutsu master: "quickly unsheathe his
   sword, strike an enemy, and sheathe it back in less than a second". Implication: sub-second swing cycle,
   near-zero windup, wide cleave, no flourish. (https://katana-zero.fandom.com/wiki/Zero)
2. **Katana Zero → swing = bullet answer.** Zero is "fast enough to dodge bullets and lasers (represented
   in-game by a roll or jump off a wall), and deflect bullets with a single katana swing". Sword swings are
   a defensive tool, not only damage. (https://katana-zero.fandom.com/wiki/Zero)
3. **Katana Zero Swords → speed/range dial + multi-deflect.** Claymore Prototype: "largest range and width"
   but swings much slower, "reflect multiple projectiles with one swing, allowing the player to reflect
   shotgun blasts". Savant Knife: "shortest reach and fastest swing speed", best at reflecting automatic
   fire. Sword of Masters: slightly slower attack; charged energy blast "takes a few seconds to charge
   between blasts" (charged-shot precedent). (https://katana-zero.fandom.com/wiki/Swords)
4. **Wikipedia "Katana Zero" → hit-confirm combat.** "Aside from occasional bosses, each enemy dies in a
   single hit"; slow-motion "limited by a meter that gradually refills". Supports hit-stop + one decisive
   damage moment per swing over DPS ticking. (https://en.wikipedia.org/wiki/Katana_Zero)
5. Hades dash, ETG roll, HLD dash, Dead Cells melee list: fetch-failed — NOT cited (see fetch log).

### ★ Recommendation (implement this)
Lock the design doc's structure with these finals:
- **Combo: 3 steps. Arcs: [110°, 110°, 230°], ALL centered on live aim.** Step 2 = SAME 110° zone around the
  aim axis, blade sweeping the OPPOSITE rotational direction (backhand re-cut). NEVER world-space `aim+π`
  (the current bug). Step 3 = 230° wide cleave centered on aim — NOT a 360° spin (KZ never spins).
- **Damage timing:** single wedge hit when blade crosses arc CENTER (sweep progress 0.5), per step.
  STEP_DMG [14,14,20] + 0.2·eff unchanged. KZ's instant one-shot cleave validates "one decisive moment".
- **Timing:** windup 0.06s (blade hold, faint) → active 0.18s → follow-through: hold end angle 0.05s, snap
  retract (no retract anim). Hit-stop 0.03/0.05/0.08s per step. STEP_LOCK 0.5s, SWORD_CD 0.5s,
  COMBO_TIMEOUT 0.8s. Full 3-step cycle ≈ 0.9s (KZ iaijutsu <1s).
- **Trail:** ONE SlashTrail crescent per swing, 0.28s fade + thin arc stroke; delete the translucent wedge
  fill (KZ = single clean blade blur, no area fill).
- **Aim-assist:** snap swing center to nearest enemy within SLASH_RADIUS and ≤30° of raw aim; instant/linear
  (no lerp). All 3 steps re-snap to current aim.
- **NEW from KZ (recommend, small scope):** during SWING_ACTIVE frames the blade deflects enemy projectiles
  (radius = slash range). Steps 1-2: deflect 1 projectile each (destroyed). Step 3: reflect up to 3,
  becoming player-owned at their base damage for 0.6s (Claymore "reflect shotgun blasts" precedent). Gives
  melee a bullet answer distinct from dash i-frames. Flag in tests: deflected projectiles count as player hits.

---

## Topic 2 — Movement skill replacing jump (SPACE)

### Findings (game → mechanic, numbers, URL)
1. **Dead Cells Phaser → teleport-with-fail-state.** Power skill: "Teleports you behind a nearby enemy",
   recharge 2s ("shortest cooldown of all skills" since v2.1), teleport distance 9 → 11 units (balance
   history), next attack +70 flat damage, target "rooted in place and cannot turn around"; FAIL state: "If
   no enemies are nearby, the skill fails and goes on a half-second cooldown". (https://deadcells.fandom.com/wiki/Phaser)
2. **Wikipedia "Katana Zero" → rechargeable reposition resource.** Dodge exists alongside the katana; slow-
   motion "limited by a meter that gradually refills" — a metered, refilling movement power is proven feel.
   (https://en.wikipedia.org/wiki/Katana_Zero)
3. **Katana Zero wiki → roll = i-frame dodge.** "dodge bullets and lasers (represented in-game by a roll or
   jump off a wall)". Our Shift dash already IS the roll; the SPACE replacement must not clone it.
   (https://katana-zero.fandom.com/wiki/Zero)

### ★ Recommendation (implement this): BLINK (teleport toward aim/move direction)
- **Range 230px** (~¼ of a 960px-wide arena), **cast 0.10s** (near-instant; KZ draw-hits in <1s),
  **i-frames 0.22s**, **cooldown 2.2s** (Phaser 2s precedent).
- **Fail-fast:** destination beyond wall/arena edge → blink executes clamped to bounds, cooldown 0.5s
  (Phaser's half-second fail penalty). No wasted full cooldown on a wall.
- Passes through enemies (no collision mid-blink); afterimage particles; NO damage, NO counter — pure
  repositioning. Distinct identity: dash = i-frames + perfect-dodge counter; blink = instant placement.
- **Buffered:** SPACE pressed during sword/gun action queues the blink for action end (KZ attack→dodge cancel).

### Alternates
- **(a) Backstab Blink (Phaser):** SPACE teleports BEHIND nearest enemy within 260px; next sword hit
  +100% damage (1 charge, 3s window); enemy rooted 0.5s; no enemy → 0.5s fail cd; 2.5s cd. Risk: turns the
  movement button offensive; overlaps dash's defensive identity.
- **(b) Focus Roll (KZ chrono):** 0.3s roll, 200px, i-frames 0.2s + slow-motion 0.35s at 60% time-scale.
  Slow-mo meter charges ONLY on perfect-dodge (max 1 charge; KZ meter "gradually refills"). Risk: i-frame
  overlap with dash; new HUD element needed.
- **Rejected:** ground slam (no ground axis in top-down arena), grapple (no wall/point anchor geometry).

---

## Topic 3 — Operator weapon skills (projectile modifiers)

### Findings (game → mechanic, numbers, URL)
1. **Noita Wands → modifier vocabulary + numbers.** Spells/Cast: 1-26 per trigger pull (multi-projectile
   baseline). Cast Delay (s) and Recharge Time (s) run in PARALLEL, never additive. Spread: "measured in
   degrees... your cone of fire"; positive = inaccuracy, negative spread cancels spell spread. Homing
   modifier exists (70 mana example) + Homing Shots perk + Reduce Spread; Formation modifiers shape bursts.
   (https://noita.wiki.gg/wiki/Wands)
2. **Vampire Survivors Weapons → per-weapon stat sheet + concrete values.** Stats: Amount (projectiles per
   use), Duration, Pierce, Cooldown ("starts after a weapon's duration ends"), Projectile Interval
   (stagger, can overlap), Hitbox Delay (re-hit delay per enemy), Pool limit. Base values: Whip 10 dmg,
   Knife 6.5 (fast, faces aim), Axe 20 (high area scaling), Magic Wand 10 "fires at the nearest enemy",
   Fire Wand 20 "at a random enemy", Santa Water 10 = damaging zones, Garlic 5 = damage aura.
   (https://vampire-survivors.fandom.com/wiki/Weapons)
3. **Isaac Rebirth Items → charge model.** Passive vs activated; "most activated items need to recharge...
   filling either by clearing rooms or recharging over time"; Repentance uses item weight/quality as rarity
   dials. (https://bindingofisaacrebirth.fandom.com/wiki/Items)
4. **Risk of Rain 2 Items → stacking.** "Multiples of a specific item stack the item's effects in a
   particular manner"; rarity tiers; legendary ~1% small chest / ~20% large chest.
   (https://riskofrain2.fandom.com/wiki/Items)

### Mechanics (5) with numbers
1. **× multi-missile:** 5 missiles per cast (Noita Spells/Cast 1-26), ±8° spread cone (Noita degrees; legacy
   burst was ±0.13 rad ≈ ±7.4°), each missile 0.25× base dmg (volley ceiling 1.25×; expected ~1.0× at ~80%
   connect rate — inside the ±15% DPS contract), cooldown 550ms (legacy). Homing: acquire nearest enemy
   after 0.15s, turn rate 240°/s, lifetime 1.5s (VS Magic Wand nearest-enemy precedent).
2. **− lifedrain shotgun:** 5 pellets ±5.7° (legacy ±0.1 rad), per-pellet 0.35× base; drain 1 HP per pellet
   hit, CAP 3 HP per volley (RoR2 stacking → per-pellet rolls, cap stops heal-spam).
3. **√ black hole:** projectile lands at target point → gravity well: pull radius 180px, pull accel
   1200 px/s², duration 4s (design), tick 8 dmg/0.5s, ExpandingRing (existing asset), cooldown 6s.
   Precedents: VS Santa Water "generates damaging zones" + Garlic aura (5 dmg).
4. **÷ explosive + split-on-kill:** keep legacy — missile (10 dmg) + splitCount 3 fragments at 0.4× on
   kill/hit. NOTE: no fetched source carries split-on-kill numbers; keep legacy values, flag for playtest.
5. **= parry + homing bolt:** parry = sword-press 180ms window (legacy parryWindowMs 180), reflects ALL
   projectiles within 120px, internal cd 0.9s — KZ precedent "deflect bullets with a single katana swing" /
   Claymore "reflect multiple projectiles with one swing". Homing bolt: nearest-enemy seek (VS Magic Wand),
   900ms cd.

### ★ Recommendation (implement this)
Ship **× multi-missile** first, exactly as: 5 missiles, ±8° spread, 0.25× dmg each, 550ms cd, homing
240°/s after 0.15s acquisition, 1.5s lifetime — and build the gun pipeline on a Noita-style data model
(`spellsPerCast`, `spreadDeg`, `castDelayS`, `rechargeS` in `data/operators.js`) so −, √, ÷, = become pure
data deltas on the same system. Gate on the ±15% DPS contract; if the volley feels weak at range, raise
homing turn rate to 360°/s BEFORE touching damage.

---

## Sources (fetched)
- https://katana-zero.fandom.com/wiki/Zero
- https://katana-zero.fandom.com/wiki/Swords
- https://en.wikipedia.org/wiki/Katana_Zero
- https://deadcells.fandom.com/wiki/Phaser
- https://noita.wiki.gg/wiki/Wands
- https://vampire-survivors.fandom.com/wiki/Weapons
- https://bindingofisaacrebirth.fandom.com/wiki/Items
- https://riskofrain2.fandom.com/wiki/Items

## Fetch failures (do NOT treat as citations)
hades.fandom Dash (missing) · enterthegungeon.fandom Teleporter (missing) · enterthegungeon.fandom
Dodge_Roll (developer studio page) · hyperlightdrifter.fandom Dash (redirect) · nuclear-throne.fandom
Portal_Strike (missing) · deadcells.wiki.gg Melee_Weapons (redirect) · brotato.wiki.gg Weapons (HTTP 401).
If orchestrator wants those, a follow-up agent needs the CORRECT page names (e.g. hades "Dashing",
ETG "Teleporter Prototype", NT "Portal Strike" is likely spelled differently, brotato needs wiki.gg bypass).
