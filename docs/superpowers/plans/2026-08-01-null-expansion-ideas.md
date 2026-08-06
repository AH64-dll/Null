# NULL — Expansion Design Space: New Skills, Mechanics & Enemies
**Date:** 2026-08-01 · **Status:** Recommendations plan (not yet an implementation plan)
**Source:** 5 parallel design agents — `/tmp/opencode/nz-design/agent{1-combat,2-enemies,3-progression,4-presentation,5-architecture}.md`

---

## PART I — Design Vision

**The core fantasy:** *you are a number, and the game is arithmetic.* Enemies are numbers; killing is subtraction; absorbing is addition; the arena is a ledger. Every new system below is chosen to deepen that fantasy — the UI should *compute in front of you*, the enemies should *behave like their math*, and the player should *earn power through mathematical thinking*, not just bigger numbers.

**Design principles (from the current game's verified philosophy):**
- Skill > raw damage. Risky play is rewarded (counter, perfect dodge, dash-graze).
- TTK band: 2–5 hits per normal enemy; bosses 60–70s. All new numbers respect this.
- Runs stay quick (≤20 min); deterministic seeds; privacy-safe localStorage; no pay-to-win.
- Abstract minimal canvas art — every idea must be drawable with circles/arcs/gradients/serif glyphs.
- **Hard constraint:** any change to player damage MUST be mirrored into `practicalDPS` (boss.js:15-22) or all boss HP pools silently drift.

---

## PART II — New Skills & Combat Actions

### W1. "!" — Factorial Burst (value-spend nuke) ★
*The player's number becomes currency.* Press `Q` → 0.35s windup (aim-locked, your value visibly ticks down as it's "computed") → 300px AoE burst at self: dmg `20 + 3×spent` where `spent = min(floor(value×0.10), 50)`. CD 8s. No cancel — if you take damage during windup it fires at 50%. **The trade:** you permanently lose value → lose maxHp growth and hit scaling. First system where "bigger number" has a real decision attached.
- Integration: new `special` action (data/keys.js) + handleAction row + `factorialBurst()` in katana-player.js + ExpandingRing cascade in effects.js. Testable headlessly.

### W2. "÷" — Divide & Conquer (destabilize shot)
Press `F` → throw a `÷` glyph projectile (500px/s, 400px range). On hit: target takes **+35% damage from all sources for 4s** and **drops +25% value on death**. CD 6s. Setup tool, not damage — a "counter-feeding" debuff that works on bosses too.
- Integration: new Enemy field `divisorTimer`, consumed in takeDamage + die() value calc; glyph projectile in effects.js.

### W3. "√" — Root Reel (tether-pull)
Press `R` → yank any enemy within 240px (value ≤ 200) to 60px in front of you, 10+0.1eff dmg + 0.4s stagger (wires the dead `slowTimer` field). Big numbers (elites/bosses) resist. CD 4s. **The anti-kite setup tool** — pulls targets into sword-combo range. Zero damage contribution, pure combo-enabling.

### W4. SQUARE — Charged Pistol
Hold LMB: charge tiers at 0.3s/0.6s/1.0s multiply damage **1 → 2 → 4** (squaring) and add line penetration (thicker beam). Move speed ×0.85 while charging; dash-cancel disabled. Release = one huge hitscan. 1.0s hold ≈ 4× damage on a line — a boss chunk with real exposure.

### W5. "≠" — Mismatch Shot (shield/phasing bypass)
No new button: **after a counter kill, your next pistol shot ignores shields AND hits imaginary enemies mid-phase.** Reward for perfect play against the two most annoying enemy classes. Flag `nextShotUnequal`, consumed on fire; enemy takeDamage gains `ignoreShield` param.

### E1. Finisher Momentum ★ (combo rule change)
**Killing an enemy with the step-3 finisher keeps you at step 2 instead of resetting to step 1** — you can chain 2→3→2→3 while every finisher kills. One-line change in `_applySwingHit`; single-target DPS ~45/s vs 32/s only while chaining kills; miss = reset. The game's punctuation becomes kill-chains. Highest feel-per-line in the entire plan.

### E2. Counter Reflection
During the 1.2s perfect-dodge window, enemy projectiles within 90px **reverse and fly back at the shooter** (their value ×2 damage). Cap 3 per window. The counter parries bullets, not just enemies. Defensive payoff, not a nuke.

### E3. Dash-Through Refund
Dashing within 60px of an incoming projectile refunds **50% of dash cooldown** (once per projectile). Aggression = more dashes; the i-frame gamble becomes self-sustaining when aimed at bullets. Zero power creep for normal play — pure skill reward.

### E4. Combo-Scaled Counter Window
`PERFECT_DODGE_WINDOW + 0.04×combo` (cap 2.2s at 25 combo). The combo meter becomes a tempo mechanic: streak → wider counter window → counter kill → streak. Makes the currently read-only combo meter matter for everyone, not just Infinity.

### R1/R2. Value & Combo as bankable currencies
- **R1** = W1 (value spend). Also unlocks future spenders (heal, shield, etc.).
- **R2 "ROUND UP"** — hold sword button 0.5s at 25+ combo: cash the streak for the 25-milestone heal + a 200px burst `40+0.3eff`. Player agency over *when* the streak pays out. 8s internal cooldown.

---

## PART III — New Characters (data/characters.js loadouts)

All unlock-gated like current chars (wave milestones / fragments). Every mechanic is a delta on existing fields; feasibility confirmed HIGH by architecture agent.

| Char | Glyph | Identity | Mechanic | Unlock |
|---|---|---|---|---|
| **π Pi** | π | Wheel of Pi — kite-turret | Rotating circumference arc (2 rev/s, radius 70+0.2eff) deals 10+0.15eff per enemy (0.33s per-enemy cd). Sword ×0.85 dmg +20% step-lock (the wheel is the weapon). absorbMult 0.6 | wave 15 |
| **√2 Radical** | √2 | Root Focus — single-target executioner | Consecutive hits on the SAME enemy ramp ×1.414 per hit (cap ×4); any other target or 0.8s idle resets. Base ×0.75. Displayed as `√2×` | wave 10 |
| **∞ Infinity** | ∞ | Eternal — combo snowballer | Combo timer decays 3× slower with a 0.6s grace floor; each combo point = +1% damage (cap +50% at 50). absorbMult 0.9, maxHp 80. The endless-mode queen | wave 25/endless |
| **ℤ Integers** | ℤ | Integer Division — mod-3 burst | Every 3rd hit on an enemy triggers an 110px AoE (0.25× target maxHp, cap 60+0.4eff) + `≡ 0 (mod 3)` pop. Base ×0.9. Perfectly interlocks with the 3-step sword combo | wave 15 |
| **F! Factorial** | F! | Ramp — kill-stack multiplier | Each kill multiplies next damage ×1→×2→×6→×24 (cap 4 kills). Reset on ANY hit taken, sword miss, or 2s idle. absorbMult 1.1. The chainsaw that shatters if touched | wave 20 |
| **φ Phi** | φ | Golden Section — lifesteal duelist | Wires the dead `lifestealPct=0.382` field; heals 38.2% of damage dealt. maxHp 70 (−15). Golden-angle 137.5° sword arcs (cosmetic) | wave 20 |
| **e Euler** | e | Interest — compound growth | absorbMult 0.6 but value compounds at ~1.718%/s (e/100). Late-game economy 2× Zero's; slow start | wave 15 |
| **0̸ NaN** | 0̸ | Undefined — chaos | Damage ×rng(0.4–1.8), absorb ×rng(0.5–1.5), cooldowns ×rng(0.7–1.3). Mean ≈ baseline, variance for speedrunners and memes | wave 20 |

**First wave recommendation:** C3 ∞ Infinity, C5 F! Factorial (both near-zero-risk flag mechanics).

---

## PART IV — New Powerups

**Timed (8s, extend the Powerup class + drop table):**
1. **∫ Integral — "Area Under the Curve"** — 30% of damage dealt as burn over 3s (+30% effective dps).
2. **×10 — "Multiply"** — damage ×1.4 AND absorb ×1.4.
3. **√ — "Extract Root"** — every 4th hit on the same enemy deals ×2.5.
4. **÷ — "Divide Field"** — enemies within 250px take +50% damage.
5. **∞ — "Limit"** — combo timer frozen for 8s.
6. **∂ — "Partial Derivative"** — next 3 attacks each hit twice (second at 50%).

**Pickups (instant):**
7. **∑ — "Summation"** — +10 value AND vacuum all value pickups on screen.
8. **+C — "Constant of Integration"** — +20 maxHp + heal 20 (the only maxHp pickup).
9. **π — "Circumference"** — next full combo of sword steps are all 360°.

Drop integration: extend the weighted roll at enemy.js:436-441; icon map in powerups.js:171; effect branches in main.js:396-418 (or a proper buff registry — see Part XI).

---

## PART V — New Enemy Types (20 specced; top 10 highlighted)

All follow the data-driven pattern: ENEMY_TYPES entry + constructor/update/takeDamage/die/draw branches + SHAKE_MAP + unlock wave + weight. **New AI patterns**, not just stat tweaks:

### Tier 1 (build these)
1. **AMICABLE PAIR (220 & 284)** — spawns as a tethered pair. Each takes 50% damage, mirrored to its partner at 50% (full damage if both hit within 2s). Kill one alone → survivor GRIEFS: heals to 100%, +50% speed/damage, "284 MOURNS" text. Reward ×1.5 each if killed in the mutual window, ×0.5 if the pair breaks. *Forces near-simultaneous double kills — the single most absent decision in the current roster.*
2. **Σ SUMMATION "The Merger"** — every 5s absorbs the nearest enemy within 300px (telegraphed chain line; **interruptible windup** — damage during telegraph cancels + stuns it 1s). Gains target's value/HP/size. Enemies it eats give the player nothing. *Enemy-enemy interaction as a threat + the first interrupt-window mechanic.*
3. **√ RADIX "The Root"** — every single hit is reduced to `max(1, floor(√dmg))`. Counter/dash big hits become jokes; pistol spam wins. *Inverts the damage economy: many small hits beat one big hit.*
4. **π RING-EMITTER** — emits expanding shockwave rings (40→500px over 2.3s) every 3s, up to 3 alive. *Timed-crossing geometry you must thread; jump/phase-dash counterplay, not lateral dodge.*
5. **PALINDROME "The Echo"** — every 7s replays YOUR position history at 3× speed (ghosted path = readable prediction), briefly invulnerable. *Beats loop-kiting; rewards direction changes.*
6. **lim "The Converger"** — each homing shot has +35% turn rate; hitting it resets convergence; after 5 shots, shot 6 is a guaranteed hit (target reticle). *Aggression is the defense — kiting is punished.*
7. **∅ EMPTY SET "The Canceller"** — on death detonates a 130px pulse that removes 30% HP from nearby enemies and pays you that value. *Kill placement matters; arena becomes the weapon.*
8. **log "The Taxer"** — 220px aura takes 25% of your kills' absorb into a bank; killing it refunds the bank. *Delayed gratification as a combat stat.*
9. **n! FACTORIAL** — every 2.5s its value ×= tick (1→2→3→…), HP refills, size grows. Reward = current value. *Kill priority as a clock — deal now or deal with it.*
10. **φ PHI "The Golden"** — regenerates 6%/s (9% below 50% HP); any hit pauses regen 3s. *Focus-fire discipline; commit-or-leave decisions.*

### Tier 2 (high novelty, more build cost)
**f⁻¹ INVERSE** (counter punishes you: retaliation shockwave 1.5× counter dmg — tool-choice pressure) · **DENOMINATOR p/q** (standing still 1.5s → +200% speed, +50% dmg, spawns fodder — anti-camp) · **MIRROR e** (copies your value every 6s — the economy bites back) · **MODULUS |x|** (30% melee reflect within 90px — range discipline) · **MATRIX 3×3** (single entity, 9 shared-HP hitboxes; kill 3+ cells within 0.8s → reward ×3 "DETERMINANT" — burst-combo economy) · **ZERO 0** (HP 1, inert; killing it curses your next 3 attacks −50%, cleansable — the anti-kill decision) · **ε EPSILON** (contact pierces phaseIntangible — dash-spam counterplay; the first deliberate phasing exception) · **VECTOR î** (orbits you at 140px, fires tangential shots — anti-stationary, unique dodge geometry) · **f(x) PLOTTER** (sine-path mobile hazard trail — moving graph terrain) · **TANGENT** (homes on Half's Clone — protect-the-mirror escort pressure, niche).

---

## PART VI — New Bosses (endless escalation / rotation)

Shared conventions: 70s fight via practicalDPS, UNLEASHED phase at 50%, windup-then-execute telegraphs, kite-proof, no stuck states.

1. **∫ THE ACCUMULATOR** ★ — lays persistent "area under the curve" zones while chasing; every 9s **integrates**: all zones detonate simultaneously (telegraphed black-fill). You don't dodge it — you *herd* it. Phase 2: integrates every 6s.
2. **π THE TRANSCENDENTAL** — never charges; conducts expanding rings from Fibonacci-spiral hop positions. Its display digits draw the next 3 digits of π (3.1.4) = the literal attack table. Phase 2: emits from two mirrored points.
3. **n! THE GRANDFACTORIAL** — ticks every 9s multiplying size/damage/speed; kill before n=6 or face arena-filling danger. **A pressure-clock DPS race**, not a dodge fight.
4. **|x| THE MIRROR** — moves by mirroring your delta about the arena center; fires at your mirrored position (dodge off-mirror). Phase 2: two mirrors, anti-mirror predictions. *Fight your own shadow.*
5. **% THE REMAINDER** — damage-gate on a cycling remainder digit (only even digits are hittable; wrong digit reflects 10%). A martial-rhythm boss. Phase 2: digit flips on a 2s timer.
6. **lim THE CONVERGENCE** (alternate) — every fully-dodged attack raises its convergence gauge; at ≥4 shots become homing-locked; landing a hit resets it. **A self-balancing skill-readout boss** — perfect endless filler.
7. **∅ THE NULLSET** (alternate) — cancels ¼-arena sectors (burn) as HP drops; sectors become permanent below 30%. Territory-loss fight.
8. **^ THE POWER** (alternate) — every hit it lands multiplies its damage ×1.25 (cap ×5, shown as a rising exponent); the cheapest build (exponent enemy tech). Its only release valve: counter-stun.

**Boss Rush mode note:** gauntlet mode (Part VIII) showcases all identities back-to-back.

---

## PART VII — Arena Events (special wave compositions, w10+)

1. **FIBONACCI WAVE** — enemy values from the Fibonacci sequence; 5-3-2 consecutive-fib kill clusters drop a guaranteed powerup.
2. **PRIME LOCKDOWN** — only prime enemies spawn for 30s; pickups disabled; the 10th kill pays ×2.
3. **DIVISION EVENT** — all enemies pre-split (half HP, double count); value ×0.5 but score ×1.5.
4. **LIMIT WAVE** — the wave doesn't end until 5 kills without taking damage (convergence gate).
5. **ZERO HOUR** — one Zero per 15s you must NOT kill; restraint event; reward pickups at clear.
6. **GOLDEN RATIO** — enemies spawn in golden-offset pairs; φ weight ×5.
7. **MIRROR DIMENSION** — binary grid becomes an economy board (kills in unlit cells ×1.5 value).
8. **TRANSCENDENTAL DRIFT** — pickups drift toward the nearest enemy (loot risk).
9. **INVERSE SUMMER** — Inverse + Denominator weights ×3/×2 (full-kit rotation wave).
10. **THE LEDGER** (w25 flavor) — each UNDEFINED reroll spawns a tiny mismatch fodder; cleanup pressure mid-boss.

---

## PART VIII — Progression & Meta Systems

1. **DIGITS + THE EXCHANGE** ★ — every run mints `digits = floor(√value) + wave×2 + bosses×5` at the epilogue. Spend in a shop (glyph recolors 25–50; Borrowed Zero +10 value 150; Pocket Theorem slot 100; Epitaph 25). Bounded spend (~1,000 total, half cosmetic) — the "one more run" loop without power-creep bloat.
2. **THEOREMS — pre-run mutators** ★ — toggle 0–3 cursed rules (Prime Directive, Gravity Wells Everywhere, Value Equals HP, Binary World, Fibonacci Horde, No Rest, Underflow, Recursion, Zero Pickups, Division), each +15% score (stacking). Hundreds of run flavors from pure data; Hades-heat energy.
3. **THE WARDEN'S INDEX (bestiary codex)** ★ — per-enemy kill records + first-seen wave + BARKS lore (already written!). Completion banner at 19/19.
4. **BOSS GAUNTLET mode** — the 5–6 boss identities back-to-back, 8s rest, ×0.8 HP, score + time bonus. A 4-minute skill exam; reuses `spawnBoss` verbatim.
5. **DAILY + WEEKLY seeded modifiers** — extend the shipped daily seed: date/week-derive 2 theorems + an enemy weight bias; "TODAY: Prime Directive + No Rest — ×1.32".
6. **SHAREABLE SEEDS** — seed input field (base-36 codes); runs become shareable artifacts.
7. **LOCAL LEADERBOARD (Filing Cabinet)** — top-10 per mode with character/glyph/date/theorems/seed metadata.
8. **LEDGER OF SELF** — lifetime stats page (`nz_stats`), making the lore's ledger diegetic.
9. **TIME ATTACK + NO-HIT (Zero Sum) modes** — timer + best-time persistence; 1-HP run where perfect dodge is the whole game.
10. **AXIOMS — operator loadouts** (later wave) — equip 2 kit mutations (Distributive, Commutative, Associative, Inverse, Identity, Completeness, Zero-sum, Closure) unlocked by milestones; build variety across 5 chars.

---

## PART IX — Presentation & Feel: The Arithmetic Feedback Lane

**Design rule: the UI language is NUMBERS — everything should compute visibly.** Highest-impact, lowest-cost items:

1. **A1 SUBTRACTION STAMPS** ★ — every hit stamps `−dmg` on the enemy's glyph with a squash. Damage IS subtraction, now readable.
2. **P1 NUMBER CASCADE** ★ — kills burst into a falling cascade of their own digits.
3. **A2 ABSORB RUNNING SUM** ★ — absorb motes accumulate as a live `+3 +7 +12 → 22` addition above the player; commit-flash gold.
4. **C2 FINISHER FREEZE + WHITEOUT WIPE** — step-3 kills freeze 0.12s and wipe white outward from the kill point.
5. **A3 BOSS LONG-DIVISION FRACTION** — boss HP displayed as `hp/max` that SIMPLIFIES on phase change (200/500 → 2/5, gold flash). The most memorable artifact in the design space.
6. **C1 KILL-CAM MICRO-ZOOM** — multi-kills pulse a held 0.18 zoom.
7. **C3 DIRECTIONAL HIT INDICATOR** — red edge wedge pointing at offscreen attackers.
8. **S2 COMBO PITCH STAIRCASE + MILESTONE CHORDS** — audio rises a whole step per 5 combo; arpeggios at 10/25/50; wobble when about to drop.
9. **P4/U3 COMBO ODOMETER + BUDGET METER** — combo renders as a rolling integer with a visible number-line timer.
10. **U2 RUN SUMMARY LEDGER** — staggered death audit: wave/kills/top combo/absorbed.
11. **A4 PRIME-FACTOR FINISHER BURSTS** — finisher kills factorize: prime → digit burst; composite → `12 = 2·2·3`.
12. **U5 TELEGRAPH COUNTDOWN DIGITS** — hazards and boss rings show "3 2 1" as numerals, not bars.

Supporting: P2 equation fragments (splits show `42 ÷ 2`), P5 HP hologram, P6 Venn flash (counter = set negation), C4 phase ripple, C5 value-drain subtraction stream, S1 procedural music layers, S3 boss-room echo, S4 mute-on-blur + ducking, U1 enemy HP digits, U4 offscreen pings, X1 reduce-motion juice budget (extend accessibilityMode to ALL new systems), X2 high-contrast mode, X3 auto-fire/hold-sword.

---

## PART X — Endless Scaling (waves 31+; "Ledger Degradations")

Deterministic, RNG-neutral, wave-derived (seed-determinism preserved):
- **31–40 ANOMALY SURGE** — 30% anomaly chance on all spawns; elites 100%.
- **41–50 CONTAGION** — fraction/splitter weights ×3; splits +1 generation.
- **51–60 ZERO-SUM** — negative + dasher weights ×2; value pickups stop.
- **61–70 THE COURT SITS AGAIN** — **double-boss gauntlets every 10 waves** (escalating identity pairs).
- **80+ UNDEFINED BLEED** — permanent arena shrink; regen disabled.
- Reward curve: score mult `1 + max(0, wave−25)·0.02`; combo-50 reward ×2 past wave 30; separate `nzBestWaveEndless` ladder.

---

## PART XI — Architecture & Implementation Guidance (from Agent 5)

**Extension verdicts:** player action EASY · character EASY · powerup EASY · enemy MEDIUM · boss MEDIUM · UI screen EASY · persistence EASY · run-mutator EASY.

**Foundational unlocks (build before the features, in this order):**
1. **Event hook list** (`hooks.js`: onKill/onHit/onWaveStart/onWaveClear/onBossDefeat/onPickup) — ~100 LOC, LOW risk. Unlocks achievements-as-plugins, on-kill skills, bestiary, mutator triggers **without touching enemy.js again**.
2. **Run-modifier stack** (`state.modifiers` folded into getHpMult/getDamageMult/spawnEnemy/pickEnemyType) — ~150 LOC, LOW risk. Unlocks Theorems, daily modifiers, endless degradations.
3. **Player buff registry** (stackable buffs replacing ad-hoc dmgBuff/speedBuff) — ~250 LOC, MEDIUM risk. Unlocks powerup stacking + new skill buffs.
4. **Enemy-aura system** — ~200 LOC, MEDIUM. Unlocks support enemies without new AI branches.
5. **Boss attack-script table** — ~300 LOC refactor. Unlocks new bosses as data.

**Non-negotiable constraints:** gameplay RNG via seeded `rng()` only (Math.random = draw-time); new timers use `state.gameTime`, never `Date.now`; `_spawnQueue` for all mid-frame spawns; snapshot `[...state.enemies]` for AoEs; new state keys declared in state.js AND initGame; new DOM ids added to `js/__tests__/setup.js`; new audio exports added to every `vi.mock('../audio.js')` list; new source files added to build.js ORDER; game.js regenerated only via `node build.js`.

**Testing:** unit (per-system) + integration (playtest.test.js full-playthrough harness — extend to wave 60+) + draw-state (stateful fake ctx) for all VFX; determinism test is the canary for any new RNG consumer.

---

## PART XII — Priority Roadmap

**Wave 0 — Foundation:** hooks.js event list + run-modifier stack + practicalDPS rule.
**Wave 1 — Feel & Combo (cheapest wins):** A1 subtraction stamps · P1 number cascade · E1 finisher momentum · C1 kill-cam zoom · S2 combo audio · E2 counter reflection · E3 dash refund.
**Wave 2 — Characters & Skills:** ∞ Infinity + F! Factorial characters · W1 "!" burst · powerup expansion (9 new) · W2 ÷ Divide · E4 combo window.
**Wave 3 — Enemies:** Amicable Pair · Σ Merger · √ Radix · π Ring-Emitter · lim Converger · ∅ Canceller · φ Regen · n! Factorial (8 enemy types + SHAKE_MAP + events FIBONACCI/PRIME/DIVISION).
**Wave 4 — Progression:** Digits + Exchange · Theorems · Bestiary codex · Boss Gauntlet mode · Daily/Weekly modifiers · local leaderboard.
**Wave 5 — Bosses & Endless:** ∫ Accumulator · π Transcendental · n! Grandfactorial · |x| Mirror · % Remainder · endless degradations 31+.
**Wave 6 — Deep polish:** absorb running sum · boss fraction HP · finisher whiteout · prime-factor bursts · telegraph digits · high-contrast + juice budget · auto-fire.

Every wave is independently testable, deterministic, and ships behind the existing build/test pipeline (target: 336 → 500+ tests). Nothing in this plan requires new art assets or new dependencies.
