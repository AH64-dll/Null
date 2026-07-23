# NULL — The Number Zero: Complete Game Roadmap

> Handoff document for AI models. Everything you need to understand how the
> game works, how the systems connect, what needs fixing, and what direction
> to take.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Build System & File Structure](#2-build-system--file-structure)
3. [Game Loop & Update Order](#3-game-loop--update-order)
4. [State Object (Global Singleton)](#4-state-object-global-singleton)
5. [Player System](#5-player-system)
6. [Enemy System](#6-enemy-system)
7. [Boss System](#7-boss-system)
8. [Combat Mechanics](#8-combat-mechanics)
9. [Operator (Stance) System](#9-operator-stance-system)
10. [Relic System](#10-relic-system)
11. [Character System](#11-character-system)
12. [Progression: Waves, Kills, and Scaling](#12-progression-waves-kills-and-scaling)
13. [Upgrade & Choice Systems](#13-upgrade--choice-systems)
14. [Lore & Meta-Progression](#14-lore--meta-progression)
15. [UI/HUD Structure](#15-uihud-structure)
16. [Known Issues & Problem Areas](#16-known-issues--problem-areas)
17. [Priority Roadmap for Rework](#17-priority-roadmap-for-rework)
18. [Testing](#18-testing)

---

## 1. Project Overview

**Genre:** Minimal monochrome action-roguelite. Top-down 2D.
**Theme:** Math/ledger aesthetic. Black text on white paper. Times New Roman.
**Canvas:** 1000×700px, single `<canvas>` element.
**Bundle:** Single `game.js` file built by concatenation (ES module stripping).
**Protocol:** Runs on `file://` — no server needed.

The player is the numeral **0** on a white field. Enemies are numbers with
math symbols. You absorb them to grow your value. Every 5th wave is a boss
with a math-operator theme (+, −, ×, ÷, ?).

---

## 2. Build System & File Structure

### Build (`build.js`)

Pure concatenation. Reads source files in order, strips `import`/`export`,
writes `js/game.js`. No bundler, no tree-shaking, no minification.

**Build order (must be maintained):**
```
js/canvas.js         → canvas, ctx, W, H
js/utils.js          → rand, clamp, dist, lerp, rng
js/state.js          → state singleton
js/audio.js          → sound effects
data/lore.js         → barks, fragments, epilogue lines
data/enemies.js      → enemy type definitions, math symbols
data/operators.js    → operator definitions (+, −, ×, ÷, =)
data/relics.js       → relic definitions + choice pool
js/effects.js        → particle classes, floating text, slash trail
js/hazards.js        → spike/hazard environment objects
js/powerups.js       → pickups, powerups, clone
js/enemy.js          → Enemy class, EnemyProjectile, scaling
js/boss.js           → Boss class (5 bosses, phase shifts)
js/player.js         → Player class, CHARACTERS, all combat
js/wave.js           → wave start/end, enemy/boss spawning
js/ui.js             → HUD updates, menus, choices
js/main.js           → game loop, input, event handlers
```

**Key rule:** Dependencies must be lower in the order. No forward references.

### Source files (16 `.js` files in `js/`, 4 in `data/`)

| File | Responsibility |
|------|---------------|
| `js/canvas.js` | Canvas setup, export ctx/W/H |
| `js/utils.js` | RNG, math helpers |
| `js/state.js` | Singleton game state object |
| `js/audio.js` | Web Audio API, 5 sound effects |
| `data/lore.js` | Barks, ledger fragments, flavor text, boss dialogue |
| `data/enemies.js` | Enemy type configs, math symbols, unlock waves |
| `data/operators.js` | 5 operator stances |
| `data/relics.js` | 10 relics + 6 choice pool entries |
| `js/effects.js` | 9 particle/effect classes |
| `js/hazards.js` | Spike and bullet hazard objects |
| `js/powerups.js` | Pickups, ledger fragments, clone |
| `js/enemy.js` | Enemy + EnemyProjectile classes (largest file, ~830 lines) |
| `js/boss.js` | Boss class (367 lines) |
| `js/player.js` | Player class + characters (857 lines, largest) |
| `js/wave.js` | Wave lifecycle, spawning logic |
| `js/ui.js` | HUD rendering, menus, choices, epilogue (473 lines) |
| `js/main.js` | Game loop init/input/update/draw (663 lines) |

### Key patterns

- **ES modules in source** — `export class`, `import { x } from './y.js'`
- **Build strips imports/exports** — all code lives in one scope after build
- **Global `state`** — everything reads/writes `state` singleton
- **Canvas drawing** — all visual is immediate-mode canvas 2D, no DOM

---

## 3. Game Loop & Update Order

Defined in `main.js:rev-boss-5-wave-arrangement-boss-trait-update-prioritized-scaled`.

### Frame flow

```
requestAnimationFrame(gameLoop)
  ├─ calc dt (capped at 50ms, hitstop can zero it)
  ├─ perfectDodgeTimeDilation → slow-mo (dt × 0.2)
  ├─ screenShake/cameraZoom decay
  ├─ ctx.fillRect (biome background)
  ├─ if gameRunning && !gameOver && !specializationChoiceActive:
  │   └─ update(worldDt)
  │       ├── state.gameTime += dt
  │       ├── combo timer decay → reset combo at 0
  │       ├── ledgerDeficit DOT (subtract HP directly)
  │       ├── combo milestone checks (10/25/50)
  │       ├── wave state machine (idle → active → rest)
  │       │   ├── idle → startWave()
  │       │   ├── rest → timer → startWave()
  │       │   └── active → spawn enemies → filter dead
  │       ├── state.player.update(dt)
  │       ├── e.update(dt) for each enemy (filter dead)
  │       ├── particle/floatingText updates (filter expired)
  │       ├── pickup collision (HP restore, value grant, ledger fragments)
  │       ├── powerup collision (dmg/speed/shield buffs)
  │       ├── mathSymbols update
  │       ├── hazards update
  │       ├── dash-through damage (`player.dashTimer > 0`)
  │       ├── checkSlashHit (sword attack)
  │       ├── damage zone tick (Remainder relic)
  │       ├── checkAchievements()
  │       └── updateHUD()
  ├── draw()
  │   ├── mathSymbols draw (background symbols)
  │   ├── hazards draw
  │   ├── pickups draw
  │   ├── powerups draw
  │   ├── enemies draw
  │   ├── projectiles draw
  │   ├── particles draw
  │   ├── player draw
  │   ├── clone draw
  │   ├── floating texts draw
  │   ├── combo counter (canvas overlay)
  │   ├── rest flavor text + timer bar
  │   └── ledger-style grid overlay
  ├── perfectDodge slow-mo overlay (radial gold gradient)
  ├── flash overlay (white screen flash)
  └── vignette overlay (low HP indicator)
```

### Input handling (event-based, not polled)

| Key | Action | Function |
|-----|--------|----------|
| WASD | Movement | `window.keys` (polled in player update) |
| Left Click | Shoot gun | `player.shootGun(angle)` |
| Right Click | Sword attack | `player.attackSword(angle)` |
| SPACE | Dodge | `player.dash()` |
| Q | Swap operator | `player.swapOperator()` |
| E | Infinity Burst | `player.activateInfinityBurst()` |
| SHIFT | Overflow | `player.activateOverflow()` |

---

## 4. State Object (Global Singleton)

File: `js/state.js`. Single mutable object, imported everywhere as `state`.

### State fields (48 fields)

```
player: Player|null         — current player instance
enemies: Enemy[]            — active enemies
projectiles: Projectile[]   — enemy projectiles
particles: Particle[]       — visual effects
floatingTexts: FloatingText[]
pickups: Pickup[]           — HP/value pickups + ledger fragments
powerups: Powerup[]         — dmg/speed/shield powerups
mathSymbols: MathSymbol[]   — background floating symbols
clone: Clone|null           — Half character's clone

score: number               — score tally
kills: number               — total kills (used as Kill Counter K)
gameTime: number            — total elapsed time
combo: number               — current combo streak
comboTimer: number          — combo expires when this hits 0
comboMilestones: Set        — tracks which combos effects have fired

hazards: []                 — active environmental hazards
cameraZoom: number          — active camera zoom (decays)
screenShake: number         — shake intensity (decays)
screenShakeX/Y: number      — current shake offset
hitstop: number             — frames to freeze
flashAlpha: number          — white flash overlay alpha
vignetteAlpha: number       — low HP vignette

wave: number                — current wave
waveTimer: number           — timer for rest/idle phases
waveState: 'idle'|'active'|'rest'
bossActive: boolean
bossesDefeated: number
waveSpawnCount: number      — enemies spawned this wave
spawnTimer: number          — countdown to next spawn
difficulty: number          — 1 + wave × 1.5
maxEnemies: number          — cap for this wave

gameRunning: boolean
gameOver: boolean
parryCount: number
selectedChar: string        — '0', '1', '-1', 'h', 'i'
gameMode: 'normal'|'endless'|'daily'
restDuration: number        — rest seconds between waves (default 6)
highScore: number
bestWave: number            — persisted in localStorage
specializationChoiceActive: boolean
fragmentsPickedUp: string[]|null  — ledger fragment IDs
unlockedAchievements: string[]|null
accessibilityMode: boolean
```

---

## 5. Player System

File: `js/player.js` (857 lines).

### Player state fields (60+ fields)

```
x, y                       — position
value                      — absorbed value (core progression stat)
maxHp, hp                  — health
speed                      — movement speed (base 3.5)
size, baseSize             — visual/collision size
charCfg                    — reference to CHARACTERS entry for this run
relics: Relic[]            — equipped relics (max unlimited)
specializations: []        — evolution choices picked
operators: string[]        — unlocked operator IDs (starts with ['add'])
activeOpIndex              — current stance index
overflowCharges            — ultimate charges
killCounter                — separate from state.kills, used by Carry Digit relic
shieldHp                   — temporary shield HP
dmgBuff, dmgBuffTimer      — temporary damage multiplier
speedBuff, speedBuffTimer  — temporary speed multiplier
invincible                 — invincibility timer (after hit or dash)
dashCooldown, dashTimer    — dodge state
dashDir, dashRangeBonus    — dodge direction and range
nearEnemyDuringDash        — for perfect dodge detection
perfectDashCooldowns       — Map of enemy→timer
perfectDodgeWindow         — timing window
perfectDashWindow          — 0.1s
slashActive, slashRadius   — sword attack state
slashRadiusBonus           — + from Associative relic
hitEnemies                 — Set of enemies hit this slash
gunCooldown                — LMB cooldown timer
swordComboStep, swordComboTimer  — 3-step melee combo
attackCooldownReduction    — from tempo upgrades
attackCooldown             — current cooldown timer
attackDuration             — current animation timer
attackAngle                — direction of current attack
parryWindow                — = Equalizer parry active
operatorSwapCooldown       — Q swap cooldown
infinityMeter, infinityMax — 100 max, charges on kills
infinityCharged            — ready to burst
overflowActive, overflowTimer, overflowDuration
phaseTimer, phaseIntangible     — Imaginary character phasing
ledgerDeficit              — DOT debuff from negative enemies
```

### Movement

WASD, speed modified by `speedBuff` and `charCfg` properties. Polled from
`window.keys` each frame.

### Combat

**Gun (LMB):** `shootGun(angle)` → creates brief hitbox, deals `this.value × 0.1 + 5` damage. 300ms cooldown. Ranged, single-target.

**Sword (RMB):** `attackSword(angle)` → 3-step combo sequence. Each step has different arc/damage multipliers. `checkSlashHit()` creates an arc hitbox (sector), checks all enemies for collision. Damage includes operator stance scaling. Launches impact particles + hit ring (from previous difficulty tuning session).

**Dodge (SPACE):** `dash()` → instant movement in movement direction. 0.8s cooldown. Grants 0.1s invincibility. If an enemy is within 45px during dash, triggers **perfect dodge** (slow-mo + counter window).

**Counter Strike:** After perfect dodge, `state.perfectDodgeTimeDilation` slows time to 20%. Attacking during this window triggers `executeCounterStrike()` — teleports behind enemy, deals massive damage (`3 × this.value + 50`).

**Infinity Burst (E):** `activateInfinityBurst()` → meter must be full (100, gained from kills). Deals `30 + value × 0.5` base damage in a large AoE.

**Overflow (SHIFT):** `activateOverflow()` → grants 4s of ×2 damage and ×2 speed. Consumes 1 charge. Charges gained from Overflow upgrade choices.

### Player update (per frame)

1. Cooldown timers decay (gun, dodge, operator swap, invincibility)
2. Sword combo timer → resets combo step at 0
3. Dash physics (if dashing, apply velocity)
4. Perfect dodge detection (check enemies within dash)
5. Parry window timer (= Equalizer stance)
6. Operator swap cooldown
7. Infinity meter charge
8. Overflow timer decay
9. Phase timer (Imaginary character)
10. Buff timer decay
11. Input processing (WASD movement)
12. Relic-specific effects (e.g., Contradiction timer, Empty Set shield)
13. Collision with powerups/pickups (handled in main.js, not here)

---

## 6. Enemy System

File: `js/enemy.js` (~830 lines).

### Enemy type definitions (`data/enemies.js`)

8 base types in `ENEMY_TYPES` array:
```
normal     — standard, balanced
fast       — fast, low HP (class: fodder)
tank       — slow, high HP
shooter    — ranged, keeps distance
splitter   — splits on death
shield     — has shield HP
explosive  — timer-based explosion
elite      — high stats, class: elite
```

6 unlockable types (wave-gated):
```
fraction   — splits below 50% HP (wave 5)
negative   — drains player value (wave 8)
imaginary  — phases in/out (wave 10)
prime      — requires combo to damage (wave 12)
exponent   — grows over time (wave 15)
infinity   — splits on death recursively (wave 20)
```

### Enemy construction

Constructor takes `(value, x, y, forcedType)`.
- Type determines HP/speed/size formulas (different per type)
- `this.damage = (3 + value × 1.2) × 5` (×5 from Phase 1 balance pass)
- `this.maxHp = this.hp` (then scaling applies)
- Class lookup from ENEMY_TYPES (fodder/standard/elite)
- For non-fodder: HP scaled by `K_HPMult = GROWTH_BASE ^ floor(K/10)`, damage scaled by `K_HPMult ^ 0.4`
- 10% chance of anomaly modifier (wave 5+, multiplies HP ×1.3)

### Enemy update (per frame)

1. Hitflash decay
2. Wobble animation
3. Type-specific behavior (AI movement/shooting/draining/growing)
4. `useSkills(dt)` — skill system (normal/tank/shooter elite)
5. Position clamping
6. Contact damage to player (if overlapping)

### Enemy skills (added in difficulty pass)

| Type | Skill | Trigger | Effect |
|------|-------|---------|--------|
| normal | Carry the One | Every 4-7s | Spawns 1-2 fodder adds |
| tank | Ledger Stack | Every 3-5s | Gains stacking DR (12% per stack, max 5) |
| shooter | Split Fire | Every 5-8s | Next shot fires 3-projectile spread |
| shield | Fracture Guard | Passive | 3 stacks of 12% DR, consumed on hit |
| elite | Plus Surge | Every 4-7s near player | AoE pulse (0.6s telegraph), knockback + chip |
| negative | Deduct | On contact | Applies 3s DOT (`ledgerDeficit`, 1.5 HP/s) |

### Enemy death (`die()`)

1. Screenshake
2. Split/explosion effects (type-specific death triggers)
3. Anomaly effects
4. Ledger fragment drop chance
5. Absorb value → player.value += absorbed, player.maxHp += absorbed × 0.1
6. `state.kills++`, `state.combo++`, `player.killCounter++`
7. HP pickup drop (15%), powerup drop (5%)
8. Particle/text effects

### Projectiles (`EnemyProjectile`)

- Speed: `4 + value × 0.08` (already from previous tuning)
- Damage: `value × 5.0` (×5 from Phase 1)
- 3s lifetime, 5-frame trail, 5px base size

---

## 7. Boss System

File: `js/boss.js` (367 lines).

### Boss identities (every 5th wave)

| Wave | Symbol | Name | Gimmick |
|------|--------|------|---------|
| 5 | + | The Adder | Summons minions every 4s |
| 10 | − | The Subtractor | Drains player value on contact |
| 15 | × | Multiplier Court | Splits into 2 copies at 50% HP |
| 20 | ÷ | The Divider | Spawns damaging zones (hazards) |
| 25 | ? | UNDEFINED | Value-matching invuln mechanic |

### Boss state fields

```
identity     — reference to BOSS_IDENTITIES entry
phase        — 1 or 2 (transitions at 50% HP, speeds up)
charging     — charge attack state
chargeDir    — direction of charge
attackTimer  — cooldown between charges
summonTimer  — Adder summon timer
hazardTimer  — Divider zone timer
hazards[]    — active hazard zones
splitTriggered — Multiplier has split
undefinedTimer — target value refresh timer
undefinedTarget — required value to damage
undefinedInvulnTimer — brief vulnerability window
```

### Boss update

1. Phase 2 transition at 50% HP (`hp <= maxHp × 0.5`)
2. Charging physics (speed × 4, duration 0.3-0.5s)
3. Attack timer → charge at player
4. Wave-specific mechanics (summon, drain, split, hazards, undefined)
5. Contact damage: `damage × (charging ? 2 : 0.5)`
6. Boss takes 50% of all damage (`hp -= dmg × 0.5`)

---

## 8. Combat Mechanics

### Damage formula (sword)

```
baseDamage = operator.dmg (or operator.dmgScale × player.value)
dmg = baseDamage × player.dmgBuff × (specializationBonus) × (overflowMultiplier)
```

Each operator has different damage/arc/cooldown/special properties:

| Operator | Base Formula | Arc | Cooldown |
|----------|-------------|-----|----------|
| + Add | 8 + knockback 60px | 90° | 400ms |
| − Subtract | 14 + pull 180px | 40° | 500ms |
| × Multiply | 0.35 × player.value | 60° | 550ms |
| ÷ Divide | 10 + splits enemy | 50° | 600ms |
| = Equalize | Parry (reflect ×2) | — | 900ms |

### Contact damage (enemies touching player)

```
player.takeDamage(enemy.damage × 0.3)
```

Enemy projectile damage: `player.takeDamage(projectile.value × 5.0)`

### Damage mitigation

- `player.invincible > 0` or `player.dashTimer > 0` → skip damage
- Shield HP absorbs before HP
- Parry window (= stance) → reflects ×2 damage to nearest enemy
- `player.ledgerDeficit` → DOT bypasses invincibility, subtracts HP directly

---

## 9. Operator (Stance) System

File: `data/operators.js`.

### Unlock order (fixed, wave-gated)

```
Wave 1:  + Add        (starting stance)
Wave 3:  × Multiply
Wave 6:  − Subtract
Wave 9:  ÷ Divide
Wave 12: = Equalize
```

### Operator swap

Press Q. Cycles through unlocked operators. 300ms cooldown between swaps.
Current stance shown in HUD.

### Operator interactions

- Multiply scales with value — strong late game, weak early
- Divide splits enemies on kill — good for crowd control
- Equalize is reactive (parry, not attack) — high skill ceiling
- Add is the "safe" option — wide arc, knockback
- Subtract has narrow arc but pulls enemies — positional

### Problems

- No way to customize which operators you get or in what order
- Multiply and Divide are unlocked after you've already had Add for 2-5 waves
- No synergy between operators and relics/characters

---

## 10. Relic System

File: `data/relics.js`. 10 relics.

| Relic | Symbol | Implementation | Effectiveness |
|-------|--------|---------------|---------------|
| Remainder | ↯ | On death, spawns particles with `isDamageZone=true`, ticks 3+value×0.2 dmg every 0.3s | Weak — particle collision unreliable, tiny damage |
| Carry Digit | ↗ | `player.killCounter % 10 === 0` → resets counter | Bugged — no actual critical hit mechanic, just counter tracking |
| Associative | ⌒ | `player.slashRadiusBonus += 0.2` | Straightforward, works |
| Identity | ∘ | `charCfg.absorbMult *= 1.05` if `player.hp < player.maxHp` on heal | Nearly invisible — 5% chance per attack is negligible |
| Null Set | ∅ | `player.invincible = max(invincible, 2.0)` on value milestone | Good but rare trigger |
| Significant Figs | Σ | Absorbed × 1.15 | Linear but effective |
| Least Common | ⊧ | `player.dashCooldown = 0` on kill | Strong, fun |
| Contradiction | ∴ | `player.lastDamageTime` tracked, `player.contradictionNovaTimer` | Missing implementation — no actual nova exists |
| Rounding Error | ≈ | `rng() < 0.05` → random skip in enemy attack | 5% too low to feel |
| Empty Set | ⊘ | `player.shieldHp = max(0, floor(player.value × 0.1))` on wave start | Scales well |

### How relics are obtained

1. Random relic from choice screen (pick 1 of 3) during rest waves
2. No relic is ever removed or replaced
3. No relic cap — can have all 10

### Problems

- Most relics are passive % number tweaks, not gameplay changes
- No relic changes how you play
- Carry Digit is broken (no critical mechanic)
- Contradiction is half-implemented (no nova)
- Rounding Error is invisible
- No synergy with operators or characters
- Rarity system: all relics equally likely, no build direction

---

## 11. Character System

File: `js/player.js:10-16` (CHARACTERS).

| Char | Gimmick | Unlock | Balance |
|------|---------|--------|---------|
| **0** (Zero) | Balanced, absorbMult=1 | Always | Fine |
| **1** (One) | Start at value 10, absorbMult=0.5 | Wave 5 | Weak — head start doesn't compensate for halved absorb |
| **−1** (Negative One) | ×2 dmg, damage reduces value instead of HP | Wave 10 | Interesting but value drain can soft-lock |
| **½** (Half) | Clone mirrors moves, both must survive | Wave 20 | Clone HP=50 fixed, half enemy damage, doesn't scale |
| **i** (Imaginary) | Phasing, dash grants pass-through | All 20 fragments | Gimmicky, unlock cost vs power terrible |

### Character selection

From start screen "CHOOSE DIGIT" button. Shows cards with symbol/name/
desc/unlock condition. Locked characters show unlock requirement.

---

## 12. Progression: Waves, Kills, and Scaling

### Wave system (normal mode)

```
wave 1: start
wave 1-4: normal enemies, scaling difficulty
wave 5:   boss (+ The Adder), operator unlock (× Multiply at wave 3)
wave 6-9: normal enemies + new types unlock
wave 10:  boss (− The Subtractor), operator unlock (− Subtract at wave 6)
wave 11-14: normal enemies
wave 15:  boss (× Multiplier Court), operator unlock (÷ Divide at wave 9)
wave 16-19: normal enemies
wave 20:  boss (÷ The Divider), character unlock (½ at wave 20)
wave 21-24: normal enemies
wave 25:  boss (? UNDEFINED)
```

Each wave: `enemiesPerWave = 4 + wave × 2`, difficulty = `1 + wave × 1.5`

### Kill Counter Scaling (added in difficulty pass)

```
K = state.kills
tier = floor(K / 10)
HP_multiplier = 1.15 ^ tier
Damage_multiplier = HP_multiplier ^ 0.4
```

Applied to non-fodder enemies at spawn time. Fodder (fast type) never scales.

| K | Tier | HP mult | Damage mult |
|---|------|---------|-------------|
| 0 | 0 | 1.0× | 1.0× |
| 100 | 10 | 4.0× | 1.7× |
| 250 | 25 | 32.9× | 3.9× |
| 500 | 50 | 1,083× | 15.5× |
| 750 | 75 | 35,700× | 61.8× |
| 1000 | 100 | 1,170,000× | 243× |

### Elite spawning

When tier % 3 === 0, 50% chance to force elite type.
Elite has base ×6 HP, +25 flat HP, higher speed/damage.

### Boss scaling

Boss HP = `value × 10`, value = `50 + wave × 10`.
No K-based scaling on bosses (they're already wave-gated).

### Combo milestones

| Combo | Effect |
|-------|--------|
| 10 | Screenshake + floating text ("CARRY THE ONE") |
| 25 | Restore 20 HP |
| 50 | AoE damage 30 to nearby enemies |

---

## 13. Upgrade & Choice Systems

### Choice pool (pick 1 per rest wave, except boss waves)

`data/relics.js:14-21`

| Type | Effect | Cumulative |
|------|--------|------------|
| magnitude | +15 max HP | Permanent |
| velocity | +8% speed | Permanent |
| reach | +15px attack range | Permanent |
| tempo | -4% attack cooldown | Permanent |
| relic | Random relic | Permanent |
| overflow | +1 Overflow charge | Permanent |

3 choices presented per rest (random selection from pool, relic bias at low
count). Triggered by custom event `show-choice`.

### Specializations (wave milestones, specific waves)

3 choices:
- Magnitude: +30 HP, -0.3 speed
- Value: +0.2 DMG, -20 HP
- Velocity: +0.8 speed, +20 dash range

### Powerups (rare drops, 5% from kills)

3 types: `dmg` (×2 for 5s), `speed` (×2 for 5s), `shield` (30 shield HP).

### Pickups (15% from kills)

2 types: `hp` (+30 HP), `value` (+5 value).

---

## 14. Lore & Meta-Progression

### Ledger Fragments

20 collectible lore pieces. 3% drop chance (15% on wave 5 boss waves).
Persisted in `localStorage('nz_fragments')`. Displayed in Codex viewer.
Unlocks the **i** (Imaginary) character when all 20 collected.

### Achievements

19 achievements, persisted in `localStorage('nz_achievements')`.
Checked every frame. Displayed in achievement viewer.

### Biomes (wave-based visual theming)

| Wave Range | Name | Tint |
|------------|------|------|
| 0-4 | Origin | #f8f8f8 |
| 5-9 | Prime Field | #f2f5fa |
| 10-14 | Imaginary | #faf5f2 |
| 15-19 | Transcendent | #f2faf5 |
| 20+ | ∞ | #faf2f5 |

### Game modes

- **Normal:** boss every 5 waves, rest periods, choice screen
- **Endless:** no boss gates, continuous waves
- **Daily:** seeded RNG from date string

### Rest flavor text

Wave rest timer with contextual flavor based on player value:
`data/lore.js` — descending min thresholds.

---

## 15. UI/HUD Structure

File: `index.html:14-205`, `css/style.css`, `js/ui.js`.

### HUD layout (CSS grid overlay)

```
┌──────────────────────────────────────────────────┐
│  Top-Left              Top-Center    Top-Right   │
│  [HP bar + value bar]  [wave badge] [DPS, K, ×, threat]
│                        [enemy count]             │
│                        [score]                   │
│                        [Docket K]                │
├──────────────────────────────────────────────────┤
│  Sub-bar: relics | buffs | operator indicator    │
├──────────────────────────────────────────────────┤
│  Bottom skills bar:                              │
│  [GUN] [SWORD] [DODGE] [OPERATOR] [INF] [OVER]  │
│                                                   │
│  (canvas area: enemies, effects, combat)         │
│                                                   │
│  Combo counter (canvas overlay, center top)      │
│  Perfect dodge banner (canvas overlay)            │
└──────────────────────────────────────────────────┘
```

### Screen flow

1. **Start screen** — title, controls, mode select, char select, codex, achievements
2. **HUD** — visible during gameplay
3. **Choice screen** — overlay during rest waves
4. **Game over** — stats, epilogue text, restart
5. **Character select** — character cards, unlock info
6. **Codex viewer** — lore fragments
7. **Achievement viewer** — achievement list

### HUD update cycle

Called every frame in `updateHUD()` (ui.js:11-178).
Updates: stage badge, HP bar, shield bar, value, wave, enemy count, score,
DPS, K count, multiplier, threat level, buff texts, operator indicator,
skill cooldowns, infinity meter, overflow status, combo widget, relic tray,
perfect dodge indicator, docket K counter.

---

## 16. Known Issues & Problem Areas

### Critical bugs

~~1. **Carry Digit relic** — `player.killCounter % 10` tracked but no critical mechanic applied~~ **FIXED** — replaced with `Carried Remainder` (every 10th hit is ×2.5 crit).
~~2. **Contradiction relic** — timer tracked but nova effect never implemented~~ **FIXED** — implemented as `Contradiction Resolved` (8s unhit → nova on next hit).
~~3. **Roundingerror relic** — 5% is too low to be perceptible~~ **FIXED** — replaced with `Off By One` (survive lethal once per wave).
~~4. **Identity relic** — 5% heal has no real impact at any stage~~ **FIXED** — relic pool redesigned; healing relics removed.

### Design problems (player-facing)

5. ~~All relics are passive stat tweaks~~ **FIXED** — relics now modify gameplay patterns (dash trails, gun ricochet, operator echo, etc.).
6. ~~No relic/operator synergy~~ **PARTIAL** — relics interact with operators (Echo, Carried Remainder); pair synergy bonuses pending (Phase B.6).
7. ~~Choice pool is flat~~ **FIXED** — Phase D replaced it with a 3-card draw of build-defining picks (Vampiric, Split Shot, Ward on Combo, Phantom Trail) + repeatable stat/relic bumps.
8. ~~Operator unlock is fixed~~ **PENDING** — Phase C.
9. ~~Multiply operator arrives late~~ **PENDING** — Phase C.
10. ~~Powerups are forgettable~~ **PENDING** — Phase D.
11. ~~Character balance is extreme~~ **PENDING** — Phase E.
12. ~~Specializations are just number bumps~~ **FIXED** — Phase D.11 replaced them with 4 trees (Reaper/Gunner/Phantom/Battlemage) that gate exclusive upgrades.
13. ~~No build identity~~ **PARTIAL** — new relics enable distinct builds (Momentum stacking, Ricochet, Echo); full build trees pending (Phase D).
 14. ~~Kill counter scaling is invisible~~ **FIXED** — Phase E: HUD "Audit K" shows K-tier + live ×mult.
 15. ~~Elite types aren't visually distinct~~ **FIXED** — elites render larger with a pulsing dark-red ring.

### Code quality issues

16. **enemy.js is too large** (~830 lines, does spawn logic + AI + skills + draw)
17. **player.js is too large** (~857 lines, does combat + movement + UI + characters)
18. ~~State has too many fields~~ — no longer critical (48 fields manageable).
19. ~~Build order is fragile~~ — no dependency checking, manual ordering
20. ~~No type checking~~ — pure JS, null checks are inconsistent
21. ~~Relic implementation is scattered~~ **FIXED** — relics now dispatched via `grantRandomRelic` in ui.js; effects centralized in player.js.

---

## 17. Priority Roadmap for Rework

### Phase A: Fix broken systems (critical) **COMPLETED**

1. ~~**Carry Digit relic** — Implement actual critical hit mechanic (×2 damage every 10th attack)~~ → implemented as `Carried Remainder` (×2.5 crit every 10th hit).
2. ~~**Contradiction relic** — Implement the nova (AoE damage burst after 8s without taking damage)~~ → implemented as `Contradiction Resolved`.
3. ~~**Rounding Error relic** — Increase to 15% or change mechanic entirely~~ → replaced with `Off By One` (survive once per wave).

### Phase B: Relic redesign (core progression) **PARTIALLY COMPLETED**

4. ~~**Replace passive relics with playstyle-changing ones:**~~ → DONE (10 relics: Ricochet, Momentum, Afterimage, Operator Echo, Carried Remainder, Contradiction Resolved, Off By One, Null Set, Empty Set, Least Common).
   - Relics that modify dash (Afterimage), gun (Ricochet, Operator Echo), sword (Momentum), operator interaction (Echo), kill counter (Carried Remainder, Least Common).
5. ~~**Implement relic rarity tiers** (common/uncommon/rare)~~ → DONE (rarity field on all relics, Rare gated wave>=5).
6. **Add relic synergy bonuses** (holding specific pairs unlocks bonus effect) — PENDING.

### Phase C: Operator system overhaul

7. **Operator mastery** — using an operator builds mastery XP, unlocks operator-specific bonuses at threshold
8. **Operator fusion** — combine two operators for a hybrid stance
9. **Replace fixed unlock order with choice-based unlock** — pick your next operator upgrade from 2-3 options on milestone waves

### Phase D: Choice & specialization redesign

10. ~~**Replace number-bump choices with build-defining picks:**~~ → DONE (3-card draw from a pool of build-defining picks + repeatable stat/relic bumps):
    - "Kills restore 2% HP" → `lifesteal` (Vampiric, stacks)
    - "Your gun shots split on hit" → `gunSplit` (Split Shot)
    - "Sword combo grants brief invincibility" → `comboShield` (Ward on Combo)
    - "Dodge leaves a damage trail" → `dashTrail` (Phantom Trail)
    Non-repeatable picks are removed from the pool once taken; repeatable ones (stat bumps, relic) stay.
11. ~~**Specialization paths** — pick a tree (e.g., Reaper, Gunner, Phantom, Battlemage) that gates exclusive upgrades~~ → DONE. First evolution milestone offers 4 trees (Reaper/Gunner/Phantom/Battlemage); picking one locks `player.tree` and applies a base bonus. Each tree's exclusive upgrades (e.g. Reaper's crit-explode, Gunner's rapid-fire, Phantom's phase-dash, Battlemage's value scaling) then appear in the rest-wave choice pool, gated by `reqTree`.

### Phase E: Visual & feedback improvements

12. ~~**Elite enemy visual distinction**~~ → DONE (elites already render larger with a pulsing dark-red ring; size bumped in constructor).
13. ~~**Current K tier indicator**~~ → DONE (HUD "Audit K" now shows `K{tier} ×{mult}` from `getHpMult()` — the live enemy scaling multiplier).
14. ~~**Relic activation VFX**~~ → DONE (`player.relicVFX()` fires an ExpandingRing + soft screen flash on Contradiction nova, Off By One save, and Carried crit).
15. ~~**Build summary screen**~~ → DONE (epilogue "Build" line lists tree + operators + relic symbols).

---

## 18. Testing

File: `js/__tests__/`. 9 test files, 108 tests. Vitest v1.6.1.

| Test File | Tests | What It Covers |
|-----------|-------|----------------|
| `data.test.js` | 47 | Data integrity (all exports have correct fields/types) |
| `state.test.js` | 4 | State initialization |
| `player.test.js` | 17 | Player creation, movement, dodge, counter, sword/gun |
| `enemy.test.js` | 10 | Enemy creation, damage, death, splits, types |
| `wave.test.js` | 8 | Wave start, boss spawn, enemy spawn |
| `boss.test.js` | 6 | Boss creation, damage, phase, death |
| `balance.test.js` | 4 | K-tier scaling continuity, effectiveValue curve |
| `relics.test.js` | 7 | Relic roster, effect firing (Carried Remainder, Momentum, etc.) |
| `choices.test.js` | 5 | Relic slot cap, Rare gated wave 5+, Training/Relic alternation |

**Test command:** `npm test`
**Build command:** `node build.js`

### Testing gaps

- No tests for operators
- No tests for kill counter scaling
- No tests for enemy skills
- No tests for UI (no DOM in test env)

---

## Quick Reference

### File:system mapping

| File | Systems |
|------|---------|
| `data/enemies.js` | Enemy type configs, class tags, scaling config |
| `data/operators.js` | Operator stance definitions |
| `data/relics.js` | Relic definitions, choice pool |
| `js/enemy.js` | Enemy class, projectile, kill counter scaling, skills |
| `js/boss.js` | Boss class (5 bosses, 3 phases) |
| `js/player.js` | Player class, characters, combat, relics, operators |
| `js/main.js` | Game loop, input, wave management, game state |
| `js/ui.js` | HUD, menus, choice screens, epilogue |
| `js/wave.js` | Wave lifecycle, spawning |
| `js/effects.js` | Particles, floating text, slash trail, expanding ring |
| `js/state.js` | Global game state singleton |
| `js/powerups.js` | Pickup, powerup, clone, ledger fragment pickup |
| `js/hazards.js` | Environmental hazards |
| `js/canvas.js` | Canvas setup, W×H constants |
| `js/utils.js` | Math utilities, RNG |
| `build.js` | Build script (concatenation order) |
| `index.html` | DOM structure, HUD layout |
| `css/style.css` | All styling (~874 lines) |
