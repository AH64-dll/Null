# Operators & Enemies Rework Design

## Overview
Give each operator a distinct weapon feel, fix enemy edge-stuck AI, triple enemy HP, and add 3 new enemy types with unique abilities.

## 1. Operator Weapons

Each operator changes both the left-click gun and the right-click operator skill:

| Operator | Left-click (gun) | Right-click (operator skill) |
|---|---|---|
| **Add** | **Pistol** — single precise blue beam, fast cooldown, moderate damage | **Wide Slash** — arc knockback (current behavior) |
| **Multiply** | **Machine Gun** — 3 thin yellow beams in a 15° cone burst, each 60% damage, value-scaling | **×-Slash** — X-pattern double slash, hits twice |
| **Divide** | **Missile Launcher** — slow large red projectile, AoE explosion (r=70) on impact, high damage, splits survivors | **Fission Cleave** — splits struck enemy into smaller ones |
| **Subtract** | **Shotgun** — 5 gray pellets in 30° spread, each pulls enemy toward player | **Tether** — pulls nearest enemy directly toward player |
| **Equals** | **Wizard** — slow purple homing magic missile, explodes on contact | **Parry + Counter-wave** — timed parry, on success triggers AoE burst |

### Implementation
- `player.js`: modify `fireGun()` and `attack()`/`checkSlashHit()` to dispatch per-operator behavior
- `effects.js`: add projectile classes for Missile, MagicMissile, ShotgunPellet as needed
- `audio.js`: existing playOperator* calls already cover the sounds

## 2. Enemy AI — Edge Stuck Fix

- After position clamp in `enemy.js` `update()`, detect if enemy is within 5px of any clamped edge
- If movement direction would push further off-screen, redirect toward player
- Gravity wells: cap pull so enemies are never pushed past the clamp boundary
- Shooter retreat: when at edge, cancel retreat movement and move toward player instead

## 3. Enemy Health — Triple HP

- In `enemy.js` constructor, after all HP calculations (base + getHpMult + anomaly), multiply `this.hp` and `this.maxHp` by 3
- Damage values unchanged — enemies hit just as hard, just take longer to kill
- Keep existing breakpoints: split thresholds, split children HP adjust proportionally

## 4. New Enemy Types

### Dasher (unlocked wave 6)
- Mod HP, fast base speed (0.8-1.4)
- Every 3-5s: telegraph (visible ring shrink over 0.6s) then dash 120px toward player in 0.2s
- Damages player on arrival if close enough (size-based check)
- Visual: wind-up ring pulses inward, burst of speed lines on dash

### Bomber (unlocked wave 9)
- High HP, slow speed (0.3-0.6)
- Every 4-6s: drops a bomb at its current position
- Bomb: 2s fuse, visible pulse/ping telegraph, detonates in r=60 AoE
- Deals high damage to player if caught in blast
- Bomber immune to own bombs
- Visual: bomb entity pulses and grows before detonation

### Voidcaller (unlocked wave 14)
- High HP, moderate speed (0.5-0.9)
- Every 6-8s: spawns a Black Hole at a random enemy position (prefers near player)
- Black Hole: stationary zone r=50, lasts 3s, pulls player toward center
- Contact damage if player touches center
- Visual: dark swirling vortex, pull lines, particles spiraling inward

### Data entries
- Added to `ENEMY_TYPES` in `data/enemies.js` with appropriate weights (dasher 0.10, bomber 0.08, voidcaller 0.05)
- Added to `pickEnemyType()` pool at their unlock waves
- Added to `ENEMY_UNLOCK_WAVE`

## Files Changed
- `data/enemies.js` — 3 new enemy type entries
- `data/operators.js` — add fields for weapon configs (spreadCount, burstCount, projectileSpeed, aoeRadius)
- `js/player.js` — `fireGun()` dispatch, `attack()`/`checkSlashHit()` per-operator behavior, new missile/homing logic
- `js/enemy.js` — edge-stuck redirect, HP×3, dasher/bomber/voidcaller update+draw+useSkills, EnemyProjectile variants
- `js/effects.js` — new projectile VFX classes
- `js/audio.js` — new sound stubs if needed

## Testing
- Existing test files remain passing
- New tests for operator weapon dispatch, enemy HP×3 scaling, dasher dash, bomber bomb, voidcaller black hole
