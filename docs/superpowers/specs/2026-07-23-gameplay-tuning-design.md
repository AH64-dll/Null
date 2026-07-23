# Gameplay Tuning & Attack Visual Polish

## Difficulty Changes

### Player Health
- Reduce `maxHp` from 100 to **70** in `Player` constructor
- Initial `hp` changed from 100 to 70

### Enemy Speed
- Multiply each enemy type's `speedMin` and `speedScale` by **1.3×**
- Applies to all types: normal, fast, tank, shooter, splitter, fraction, negative, imaginary, prime, exponent, infinity

### Enemy Projectile Speed
- Increase base speed from `3 + value * 0.05` to **`4 + value * 0.08`** in `EnemyProjectile` constructor

## Attack Visual Polish

### Impact Burst
- Location: `checkSlashHit()` in `Player`, when `enemy.takeDamage()` succeeds
- Spawn **10-15 particles** at enemy center, velocity in random directions
- Particle color: operator color (same as SlashTrail color logic — `#ff9100` on combo step 2, else `#00e5ff`)

### Enemy Hit Flash
- Increase `hitFlash` duration from 0.15 to **0.3** in `Enemy.takeDamage()`
- Change hit flash alpha from 0.7 to **0.5** in `Enemy.draw()`

### Slash Trail
- Increase `SlashTrail.life` (and `maxLife`) from 0.2 to **0.35**

### Hit Ring
- New expanding ring particle class or inline particle
- Spawned at enemy position on successful hit in `checkSlashHit()`
- Visual: thin circle stroke that expands from `size*0.5` to `size*1.5` over ~0.3s
- Color matches operator color, fades from alpha 0.4 → 0

## Files to Modify
- `js/player.js` — `checkSlashHit()` (impact burst, hit ring), constructor (maxHp)
- `js/enemy.js` — `takeDamage()` (hitFlash duration), `draw()` (flash alpha), constructor speed values
- `js/effects.js` — `SlashTrail.life`
- `js/game.js` — rebuild bundle

## Build
- Run `node build.js` to rebuild `js/game.js`
- Verify `npm test` passes
