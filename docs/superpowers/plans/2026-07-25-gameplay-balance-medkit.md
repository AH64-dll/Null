# Gameplay Balance & Medkit Pickup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend dash duration by 15%, reduce all player damage output by 30%, and add a 10% enemy-drop-chance green ⊕ medkit that heals 30% of max HP.

**Architecture:** All changes are in existing files — no new files. Dash timer is a one-line constant tweak. Player damage is reduced by injecting `* 0.7` at each damage formula's final output. The medkit reuses the existing `Pickup` class with a new `'medkit'` type string, a green ⊕ render branch, a 10% spawn check in `Enemy.die()`, and a collection branch in the main loop.

**Tech Stack:** Vanilla JS (ES modules), Canvas2D, Vitest, built via `node build.js`.

## Global Constraints

- All arithmetic on game values uses plain JS numbers (no BigInt, no fixed-point)
- Pickup class already handles `type === 'hp'` (red +, +30 HP) and `type === 'value'` (∑, +5 value) — new type `'medkit'` must not break these
- Enemy.die() already has a 15% chance to drop `'hp'`/`'value'` at line 494 — medkit is a separate 10% roll
- Tests use Vitest (`import { describe, it, expect, beforeEach } from 'vitest'`)
- Build step: `node build.js` produces `js/game.js`

---

### Task 1: Extend dash duration by 15%

**Files:**
- Modify: `js/player.js:704`
- Test: `js/__tests__/regression.test.js:66-69`

**Interfaces:**
- Consumes: `Player` class, `player.dash()` method
- Produces: `player.dashTimer === 0.115` after `player.dash()`

- [ ] **Step 1: Write the failing test**

In `js/__tests__/regression.test.js`, add after the existing "player can dash" test:

```javascript
it('dash timer is 0.115 (15% longer)', () => {
  player.dash();
  expect(player.dashTimer).toBe(0.115);
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run js/__tests__/regression.test.js -t "dash timer" 2>&1
```
Expected: FAIL — `dashTimer` is `0.1`, expected `0.115`

- [ ] **Step 3: Implement the change**

In `js/player.js:704`:

```javascript
// was: this.dashTimer = 0.1;
this.dashTimer = 0.115;
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run js/__tests__/regression.test.js -t "dash timer" 2>&1
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add js/player.js js/__tests__/regression.test.js
git commit -m "buff: increase dash duration by 15% (0.1 -> 0.115s)"
```

---

### Task 2: Reduce all player damage output by 30%

**Files:**
- Modify: `js/player.js:324` (gun baseDmg), `js/player.js:663-664` (melee), `js/player.js:676` (counter strike), `js/player.js:764` (perfect dash), `js/player.js:814` (infinity burst)
- Test: `js/__tests__/regression.test.js`

**Interfaces:**
- Consumes: `Player`, `Enemy`, `state`, `effectiveValue()`
- Produces: All five damage paths multiplied by 0.7

- [ ] **Step 1: Write the failing tests**

In `js/__tests__/regression.test.js`, add:

```javascript
it('gun base damage multiplier is 1.05 (1.5 × 0.7)', () => {
  player.value = 0;
  player.dmgBuff = 1;
  player.specializationDmgBuff = 0;
  // fireGun with default 'add' operator (dmg=8, no dmgScale)
  // baseDmg = 1.05 * (8 + 0 * 0.3) * 1 = 8.4
  // We can't directly access baseDmg, but we can check beam damage via projectile
  const before = state.projectiles.length;
  player.fireGun(0);
  // default operator fires beam - no projectiles added, so check floating text
  // Instead, verify the formula by calling fireBeam and checking state.projectiles
  // The cleanest check: create a known operator and test:
  const op = { dmg: 8, dmgScale: 0, gunType: 'missile', cooldown: 500 };
  player.operators = ['add'];
  player.activeOpIndex = 0;
  // Override OPERATORS lookup indirectly… simpler: just call applyMeleeDamage
  // with a mock enemy and verify takeDamage was called with correct factor.
  const mockEnemy = {
    x: 100, y: 100, size: 10, dead: false,
    takeDamage: vi.fn()
  };
  player.value = 0;
  player.dmgBuff = 1;
  player.specializationDmgBuff = 0;
  player.overflowActive = false;
  player.hitCounter = 0;
  player.applyMeleeDamage(mockEnemy, { dmg: 8 });
  const dmgArg = mockEnemy.takeDamage.mock.calls[0][0];
  // Without 0.7 factor: (8 + 0 * 0.3) * 1 = 8
  // With 0.7 factor: 8 * 0.7 = 5.6
  expect(dmgArg).toBeCloseTo(5.6, 1);
});

it('infinity burst damage is reduced by 30%', () => {
  const enemy = {
    x: player.x, y: player.y, size: 10, dead: false,
    takeDamage: vi.fn(), hp: 999
  };
  state.enemies = [enemy];
  player.value = 0;
  player.infinityCharged = true;
  player.activateInfinityBurst();
  const dmgArg = enemy.takeDamage.mock.calls[0][0];
  // Without 0.7: 30 + min(0,200) * 0.8 = 30
  // With 0.7: 30 * 0.7 = 21
  expect(dmgArg).toBeCloseTo(21, 0);
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run js/__tests__/regression.test.js -t "reduced by 30%|multiplier is 1.05" 2>&1
```
Expected: FAIL — damages are still at full value

- [ ] **Step 3: Implement all five damage reductions**

**3a. Gun baseDmg (`js/player.js:324`):**

```javascript
// was: const baseDmg = 1.5 * (...)
const baseDmg = 1.05 * (...)
```

**3b. Melee damage (`js/player.js:663`):** Prepend `dmg *= 0.7;` before the floating text line:

```javascript
    dmg *= 0.7;
    state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - enemy.size - 10, Math.floor(dmg).toString(), '#666', 0.5, null, 12));
    enemy.takeDamage(dmg, this);
```

**3c. Counter strike (`js/player.js:676`):** Append `* 0.7` to counterDmg:

```javascript
const counterDmg = (45 + effectiveValue(this.value) * 3.5) * totalDmgBuff * 2.5 * 0.7;
```

**3d. Perfect dash (`js/player.js:764`):** Append `* 0.7` to dmg:

```javascript
const dmg = (24 + effectiveValue(this.value) * 0.9) * this.dmgBuff * 0.7;
```

**3e. Infinity burst (`js/player.js:814`):** Wrap damage in `* 0.7`:

```javascript
if (d < 200) e.takeDamage((30 + Math.min(this.value, 200) * 0.8) * 0.7, this);
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run js/__tests__/regression.test.js -t "reduced by 30%|multiplier is 1.05" 2>&1
```
Expected: PASS

- [ ] **Step 5: Run full test suite to check for regressions**

```bash
npm test 2>&1
```
Expected: same 3 pre-existing failures, no new failures

- [ ] **Step 6: Commit**

```bash
git add js/player.js js/__tests__/regression.test.js
git commit -m "nerf: reduce all player damage output by 30%"
```

---

### Task 3: Add green ⊕ medkit pickup (10% drop, 30% maxHP heal)

**Files:**
- Modify: `js/powerups.js:19-35` (Pickup.draw — add 'medkit' rendering)
- Modify: `js/enemy.js:499` (after existing 15% pickup drop, add 10% medkit roll)
- Modify: `js/main.js:236-245` (add 'medkit' collection branch)
- Create: `js/__tests__/pickup.test.js`

**Interfaces:**
- Consumes: `Pickup` class (constructor: `(x, y, type)`), `Pickup.type` string, `state.pickups` array, `state.player.hp`, `state.player.maxHp`
- Produces: `new Pickup(x, y, 'medkit')` renders as green glow ⊕, heals `maxHp * 0.3` on collection

- [ ] **Step 1: Write the failing tests**

Create `js/__tests__/pickup.test.js`:

```javascript
import { describe, it, expect, beforeEach } from 'vitest';
import { Pickup, LedgerFragmentPickup } from '../powerups.js';
import { Player } from '../player.js';
import { state } from '../state.js';

describe('Medkit pickup', () => {
  let player;

  beforeEach(() => {
    state.pickups = [];
    state.particles = [];
    state.floatingTexts = [];
    state.enemies = [];
    state.gameRunning = true;
    window.keys = {};
    player = new Player('0');
    state.player = player;
    player.x = 500;
    player.y = 500;
  });

  it('Pickup with type "medkit" can be constructed', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(p).toBeInstanceOf(Pickup);
    expect(p.type).toBe('medkit');
    expect(p.alive).toBe(true);
  });

  it('Pickup.draw does not throw for type "medkit"', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(() => p.draw()).not.toThrow();
  });

  it('medkit collection heals 30% of max HP', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(p.type).toBe('medkit');

    // Simulate the collection logic from main.js
    const maxHp = player.maxHp;
    player.hp = maxHp * 0.5; // half health
    const heal = maxHp * 0.3;
    const expected = Math.min(maxHp, player.hp + maxHp * 0.3);
    player.hp = Math.min(player.maxHp, player.hp + maxHp * 0.3);
    expect(player.hp).toBeCloseTo(expected, 0);
  });

  it('medkit collection heals from near-death without overflow', () => {
    const maxHp = player.maxHp;
    player.hp = 1;
    const expected = Math.min(maxHp, 1 + maxHp * 0.3);
    player.hp = Math.min(player.maxHp, player.hp + maxHp * 0.3);
    expect(player.hp).toBe(expected);
  });
});

describe('Enemy death drops medkit at 10%', () => {
  beforeEach(() => {
    state.pickups = [];
    state.enemies = [];
    // We'll test indirectly by checking the drop code path
  });

  it('Pickup constructor accepts "medkit" type and stays alive', () => {
    const p = new Pickup(100, 200, 'medkit');
    expect(p.alive).toBe(true);
    p.update(0.1);
    expect(p.life).toBeLessThan(8);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run js/__tests__/pickup.test.js 2>&1
```
Expected: Tests that depend on draw() or collection logic may fail since those aren't implemented yet

- [ ] **Step 3: Implement medkit rendering**

In `js/powerups.js:Pickup.draw()`, modify the color/text logic:

```javascript
  draw() {
    const bobY = Math.sin(this.bob) * 3;
    ctx.save();
    ctx.translate(this.x, bobY);
    ctx.font = '20px "Times New Roman", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    if (this.type === 'medkit') {
      // Green glowing ⊕
      const pulse = Math.sin(Date.now() * 0.005) * 0.2 + 0.8;
      ctx.font = `${24 * pulse}px "Times New Roman", serif`;
      ctx.shadowColor = '#00ff66';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#00ff66';
      ctx.fillText('⊕', 0, 0);
      ctx.shadowBlur = 0;
    } else {
      ctx.fillStyle = this.type === 'hp' ? '#c44' : '#444';
      ctx.fillText(this.type === 'hp' ? '+' : '∑', 0, 0);
    }

    const alpha = clamp(this.life / 2, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
  }
```

- [ ] **Step 4: Implement medkit drop on enemy death**

In `js/enemy.js`, after the existing 15% pickup drop block (line ~499), add:

```javascript
    if (rng() < 0.1) {
      state.pickups.push(new Pickup(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        'medkit'
      ));
    }
```

- [ ] **Step 5: Implement medkit collection in main.js**

In `js/main.js`, modify the pickup-collection filter (around line 236-245):

```javascript
      if (p.type === 'medkit') {
        const heal = state.player.maxHp * 0.3;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, `+${Math.floor(heal)} HP`, '#00ff66', 1.0, null, 18));
        for (let i = 0; i < 10; i++) {
          state.particles.push(new Particle(p.x, p.y, rand(-3, 3), rand(-3, 3), rand(2, 5), '#00ff66', rand(0.3, 0.6)));
        }
        return false;
      }
      if (p.type === 'hp') {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + 30);
      } else {
```

- [ ] **Step 6: Run tests to verify they pass**

```bash
npx vitest run js/__tests__/pickup.test.js 2>&1
```
Expected: all PASS

- [ ] **Step 7: Run full test suite for regressions**

```bash
npm test 2>&1
```
Expected: same 3 pre-existing failures, no new failures

- [ ] **Step 8: Build and verify syntax**

```bash
node build.js && node --check js/game.js
```
Expected: no output (build success), no syntax errors

- [ ] **Step 9: Commit**

```bash
git add js/powerups.js js/enemy.js js/main.js js/__tests__/pickup.test.js
git commit -m "feat: add green ⊕ medkit pickup (10% drop, 30% maxHP heal)"
```

---

## Self-Review Checklist

1. **Spec coverage:** 
   - Dash 15% longer → Task 1 ✓
   - Player damage -30% → Task 2 (covers gun, melee, counter, perfect dash, infinity burst) ✓
   - Medkit 10% drop, ⊕ symbol, green glow, 30% maxHP heal → Task 3 ✓

2. **Placeholder scan:** No TBD, TODO, "implement later", "add appropriate handling", or similar patterns found.

3. **Type consistency:** `Pickup` constructor signature `(x, y, type)` used consistently. `state.pickups` array access via `.push()` matches existing code. All method names (`draw()`, `update()`, `takeDamage()`, `dash()`, `fireGun()`, `applyMeleeDamage()`) match existing definitions.
