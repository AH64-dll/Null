# Code Quality: Module Split Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split oversized files (`enemy.js` 1103 lines, `player.js` 1065 lines) into focused modules.

**Architecture:** Extract self-contained classes and configs into new files. Add to `build.js` in the correct concatenation order (dependencies before dependants). All imports/exports use ES module syntax — build strips them.

**Tech Stack:** Vanilla JS (ES modules), concatenation build (`build.js`).

## Global Constraints

- Build order in `build.js` must have dependencies before dependants
- `game.js` is built by concatenation — order matters
- All `import`/`export` stripped at build time — only affects dev mode
- No circular imports
- Pre-existing tests must pass (203/212 pass, 9 failures pre-existing)
- `node build.js && node --check js/game.js` must pass

---

### Task 1: Extract EnemyProjectile class to own file

**Files:**
- Create: `js/enemy-projectile.js`
- Modify: `js/enemy.js`
- Modify: `build.js`

**Interfaces:**
- Consumes: `EnemyProjectile` class definition (last 50 lines of enemy.js)
- Produces: `js/enemy-projectile.js` with `export class EnemyProjectile`

- [ ] **Step 1: Read current code**

Read `js/enemy.js` lines 1052-1103 (EnemyProjectile class) and `build.js` for the file list.

- [ ] **Step 2: Create `js/enemy-projectile.js`**

```javascript
import { state } from './state.js';
import { rand } from './utils.js';
import { Particle } from './effects.js';

export class EnemyProjectile {
  constructor(x, y, angle, value) {
    this.x = x;
    this.y = y;
    this.speed = 4 + value * 0.08;
    this.dx = Math.cos(angle) * this.speed;
    this.dy = Math.sin(angle) * this.speed;
    this.size = 5;
    this.alive = true;
    this.life = 3;
    this.value = value;
    this.trail = [];
  }

  update(dt) {
    if (!this.alive) return false;
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 5) this.trail.shift();
    this.x += this.dx;
    this.y += this.dy;
    this.life -= dt;
    if (this.life <= 0 || this.x < -50 || this.x > 1050 || this.y < -50 || this.y > 750) {
      this.alive = false;
      return false;
    }
    if (state.player && state.player.invincible <= 0 && state.player.dashTimer <= 0 && !state.player.noCollide) {
      const d = Math.hypot(state.player.x - this.x, state.player.y - this.y);
      if (d < this.size + state.player.size) {
        state.player.takeDamage(this.value * 5.0);
        for (let i = 0; i < 8; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(
            this.x, this.y,
            Math.cos(a) * rand(1, 3), Math.sin(a) * rand(1, 3),
            rand(2, 4), '#fff', rand(0.2, 0.4)
          ));
        }
        this.alive = false;
      }
    }
    return true;
  }

  draw() {
    ctx.save();
    for (let i = 0; i < this.trail.length; i++) {
      const a = i / this.trail.length * 0.4;
      ctx.globalAlpha = a;
      ctx.fillStyle = '#ff4444';
      ctx.beginPath();
      ctx.arc(this.trail[i].x, this.trail[i].y, this.size * (i / this.trail.length), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ff6666';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size + 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.font = 'bold 8px Times New Roman';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(Math.floor(this.value), this.x, this.y);
    ctx.restore();
  }
}
```

- [ ] **Step 3: Remove EnemyProjectile from enemy.js and add import**

Remove lines 1052-1103 from `js/enemy.js` (the entire EnemyProjectile class). Add at the top imports:

```javascript
import { EnemyProjectile } from './enemy-projectile.js';
```

- [ ] **Step 4: Add to build.js**

Add `'js/enemy-projectile.js'` to the build order in `build.js`, right after `js/enemy.js`:

```javascript
'js/enemy.js',
'js/enemy-projectile.js',
'js/boss.js',
```

**Important**: The build file needs this in the correct spot. Read `build.js` first to find the exact array.

- [ ] **Step 5: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 6: Commit**

```bash
git add -A js/enemy-projectile.js js/enemy.js build.js
git commit -m "refactor: extract EnemyProjectile class to enemy-projectile.js"
```

---

### Task 2: Extract helper functions from enemy.js

**Files:**
- Create: `js/enemy-utils.js`
- Modify: `js/enemy.js`
- Modify: `build.js`

**Interfaces:**
- Consumes: `getClass()`, `getHpMult()`, `getDamageMult()`, `pickEnemyType()`, `SCALING` constants from enemy.js
- Produces: `js/enemy-utils.js` with exported functions

- [ ] **Step 1: Read the helper sections**

Read `js/enemy.js` lines 11-63 (SCALING, getClass, getHpMult, getDamageMult, pickEnemyType).

- [ ] **Step 2: Create `js/enemy-utils.js`**

```javascript
import { state } from './state.js';
import { rand, randInt } from './utils.js';
import { ENEMY_TYPES } from '../data/enemies.js';

export const SCALING = {
  KILLS_PER_TIER: 10,
  HP_GROWTH_BASE: 1.15,
  DAMAGE_EXPONENT: 0.4,
};

export const INFINITY_MAX_GENERATIONS = 2;
export const MAX_ENEMIES_HARD_CAP = 80;

export function getClass(typeId) {
  const def = ENEMY_TYPES.find(t => t.id === typeId);
  return def ? def.class : 'standard';
}

export function getHpMult() {
  return Math.pow(1.15, state.kills / 10);
}

export function getDamageMult() {
  return Math.pow(getHpMult(), 0.4);
}

export function pickEnemyType(wave) {
  const types = ['normal'];
  if (wave >= 1) types.push('fast', 'tank', 'shooter', 'splitter');
  if (wave >= 3) types.push('shield', 'explosive');
  if (wave >= 5) { types.push('fraction', 'dasher', 'elite'); }
  if (wave >= 6) types.push('bomber');
  if (wave >= 8) types.push('negative', 'voidcaller');
  if (wave >= 10) types.push('imaginary');
  if (wave >= 12) types.push('prime');
  if (wave >= 15) types.push('exponent');
  if (wave >= 20) types.push('infinity');

  const tier = Math.floor(state.kills / 10);
  if (tier > 0 && tier % 3 === 0 && state.wave >= 5 && Math.random() < 0.5) {
    return 'elite';
  }
  const weights = {
    normal: 30, fast: 15, tank: 15, shooter: 10, splitter: 8,
    shield: 8, explosive: 6, dasher: 6, bomber: 5, negative: 5,
    imaginary: 5, prime: 5, exponent: 3, infinity: 1, fraction: 3, elite: 2,
    voidcaller: 4,
  };
  const pool = types.filter(t => weights[t]);
  const total = pool.reduce((s, t) => s + weights[t], 0);
  let r = rand(0, total);
  for (const t of pool) {
    r -= weights[t];
    if (r <= 0) return t;
  }
  return 'normal';
}
```

Note: `state` import is only needed for `getHpMult()`, `getDamageMult()`, `pickEnemyType()`. `getClass()` only needs `ENEMY_TYPES` from data.

- [ ] **Step 3: Remove helpers from enemy.js and add import**

Remove lines 11-63 from `js/enemy.js` (SCALING through pickEnemyType). Add import at the top:

```javascript
import { SCALING, INFINITY_MAX_GENERATIONS, MAX_ENEMIES_HARD_CAP, getClass, getHpMult, getDamageMult, pickEnemyType } from './enemy-utils.js';
```

- [ ] **Step 4: Update build.js**

Add `'js/enemy-utils.js'` right before `js/enemy.js`:

```javascript
'js/enemy-utils.js',
'js/enemy.js',
'js/enemy-projectile.js',
```

- [ ] **Step 5: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 6: Commit**

```bash
git add -A js/enemy-utils.js js/enemy.js build.js
git commit -m "refactor: extract enemy helper functions to enemy-utils.js"
```

---

### Task 3: Extract CHARACTERS config from player.js

**Files:**
- Create: `data/characters.js`
- Modify: `js/player.js`
- Modify: `js/ui.js`
- Modify: `js/__tests__/player.test.js`
- Modify: `build.js`

**Interfaces:**
- Consumes: `CHARACTERS` object and `isCharacterUnlocked()` function from player.js
- Produces: `data/characters.js` with exported data/config

**IMPORTANT**: CHARACTERS is an OBJECT with string keys `'0'`, `'1'`, `'-1'`, `'h'`, `'i'` — NOT an array. Match the existing format exactly.

- [ ] **Step 1: Read CHARACTERS section**

Read `js/player.js` lines 10-31 (CHARACTERS + isCharacterUnlocked). Note: `isCharacterUnlocked` uses `state.bestWave` and `localStorage('nz_fragments')`.

Read `js/ui.js` line 7 to see the import: `import { CHARACTERS, isCharacterUnlocked } from './player.js';`

Read `js/__tests__/player.test.js` lines 1-90 to see the import and test expectations.

- [ ] **Step 2: Create `data/characters.js`**

Copy CHARACTERS object and isCharacterUnlocked function EXACTLY as they are in player.js lines 10-31. Add imports:

```javascript
import { state } from '../js/state.js';
```

Export both. Maintain the exact same content — just move it to a new file.

- [ ] **Step 3: Remove CHARACTERS from player.js and add import**

Remove lines 10-31 from `js/player.js`. Add at the top imports:

```javascript
import { CHARACTERS, isCharacterUnlocked } from '../data/characters.js';
```

- [ ] **Step 4: Fix imports in other files**

In `js/ui.js`, change:
```javascript
import { CHARACTERS, isCharacterUnlocked } from './player.js';
```
to:
```javascript
import { CHARACTERS, isCharacterUnlocked } from '../data/characters.js';
```

In `js/__tests__/player.test.js`, change:
```javascript
import { Player, CHARACTERS, isCharacterUnlocked } from '../player.js';
```
to:
```javascript
import { Player } from '../player.js';
import { CHARACTERS, isCharacterUnlocked } from '../../data/characters.js';
```

- [ ] **Step 5: Update build.js**

Add `'data/characters.js'` to the build order right after `data/relics.js`:

```javascript
'data/relics.js',
'data/characters.js',
'js/effects.js',
```

- [ ] **Step 6: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 7: Commit**

```bash
git add -A data/characters.js js/player.js js/ui.js js/__tests__/player.test.js build.js
git commit -m "refactor: extract CHARACTERS config to data/characters.js"
```

---

## Self-Review

1. **Spec coverage:**
   - EnemyProjectile extraction → Task 1 ✓
   - Helper functions extraction → Task 2 ✓
   - CHARACTERS config extraction → Task 3 ✓
2. **Placeholder scan:** No TBD, TODO, or vague patterns.
3. **Type consistency:** All exported names match between files.
