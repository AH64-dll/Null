# Operators & Enemies Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make each operator a distinct weapon type, fix enemy edge-stuck AI, triple enemy HP, and add 3 new enemy types (dasher, bomber, voidcaller).

**Architecture:** Operator identity (add/multiply/divide/subtract/equals) determines both left-click gun behavior and right-click melee behavior via dispatch in `fireGun()` and `attack()`/`checkSlashHit()`. Enemy edge-stuck is fixed by a post-clamp redirect. HP tripling is a single multiply after all existing HP calculations. Three new enemy types each add an `update()` branch, `useSkills()` logic, and `draw()` visuals in `enemy.js` plus entries in `data/enemies.js`.

**Tech Stack:** Vanilla JS, Canvas2D, Vitest v1.6.1 with happy-dom.

## Global Constraints

- Build via `node build.js` before running tests
- Tests: `npm test` (Vitest). All 128 existing tests must remain passing
- No external dependencies; all code pure JS + Canvas2D
- Follow existing code style: no comments, ES module syntax (build strips import/export)
- New projectile classes go in `js/effects.js`

---

### Task 1: Operator Weapon Data + VFX Projectiles

**Files:**
- Modify: `data/operators.js`
- Modify: `js/effects.js`
- Test: `js/__tests__/choices.test.js` (extend existing tests for new weapon config)
- Test: `js/__tests__/player.test.js` (add tests for new projectile creation)

**Interfaces:**
- Consumes: `OPERATORS` data shape (extend with weapon fields)
- Produces: `OperatorMissile`, `OperatorMagicMissile`, `OperatorShotgunPellet` classes in effects.js

- [ ] **Step 1: Add weapon config fields to operator data**

```javascript
// data/operators.js
export const OPERATORS = {
  add:      { symbol: '+', name: 'Adder',      dmg: 8,  arc: 90,  cooldown: 400, knockback: 60,          desc: 'Wide arc, reliable',                gunType: 'beam',   weaponDesc: 'Precise pistol' },
  subtract: { symbol: '−', name: 'Subtractor', dmg: 14, arc: 40,  cooldown: 500, pullForce: 180,          desc: 'Pulls enemies closer',               gunType: 'shotgun', weaponDesc: 'Scatter shot' },
  multiply: { symbol: '×', name: 'Multiplier', dmgScale: 0.35, arc: 60, cooldown: 550,                   desc: 'Scales with value',                  gunType: 'burst',  weaponDesc: 'Rapid burst' },
  divide:   { symbol: '÷', name: 'Divider',    dmg: 10, arc: 50,  cooldown: 600, splitCount: 3,           desc: 'Splits tough enemies',               gunType: 'missile', weaponDesc: 'Explosive payload' },
  equals:   { symbol: '=', name: 'Equalizer',  parryWindowMs: 180, cooldown: 900,                          desc: 'Timed parry, reflects hits',          gunType: 'magic',  weaponDesc: 'Homing bolt' }
};
```

- [ ] **Step 2: Write tests for new projectile creation**

Add to `js/__tests__/player.test.js`:

```javascript
import { describe, it, expect } from 'vitest';
import { OperatorMissile, OperatorMagicMissile, OperatorShotgunPellet } from '../effects.js';

describe('OperatorMissile', () => {
  it('creates a projectile at given position with angle', () => {
    const m = new OperatorMissile(100, 200, 0, 5);
    expect(m.x).toBe(100);
    expect(m.y).toBe(200);
    expect(m.vx).toBeGreaterThan(0);
    expect(m.vy).toBe(0);
    expect(m.damage).toBe(5);
    expect(m.alive).toBe(true);
  });

  it('explodes and sets alive=false', () => {
    const m = new OperatorMissile(100, 200, 0, 10);
    m.explode();
    expect(m.alive).toBe(false);
  });

  it('marks alive=false when life expires', () => {
    const m = new OperatorMissile(100, 200, 0, 5);
    m.update(4);
    expect(m.alive).toBe(false);
  });
});
```

- [ ] **Step 3: Implement OperatorMissile class in effects.js**

```javascript
export class OperatorMissile {
  constructor(x, y, angle, damage) {
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * 5;
    this.vy = Math.sin(angle) * 5;
    this.damage = damage;
    this.radius = 8;
    this.alive = true;
    this.life = 2.0;
    this.exploded = false;
  }
  update(dt) {
    this.x += this.vx; this.y += this.vy;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
    if (this.x < -50 || this.x > W + 50 || this.y < -50 || this.y > H + 50) this.alive = false;
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < this.radius + e.size * 0.5) {
        this.explode(e);
        break;
      }
    }
  }
  explode(target) {
    if (this.exploded) return;
    this.exploded = true;
    this.alive = false;
    const aoe = 70;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < aoe) {
        e.takeDamage(this.damage, state.player);
      }
    }
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8), rand(4, 8), '#c44', rand(0.3, 0.6)));
    }
  }
  draw() {
    ctx.fillStyle = '#c44';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a22';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
}
```

- [ ] **Step 4: Implement OperatorMagicMissile class**

```javascript
export class OperatorMagicMissile {
  constructor(x, y, angle, damage) {
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * 3.5;
    this.vy = Math.sin(angle) * 3.5;
    this.damage = damage;
    this.radius = 6;
    this.alive = true;
    this.life = 3.0;
    this.homingStrength = 2.5;
  }
  update(dt) {
    const player = state.player;
    if (player) {
      let closest = null, closestD = Infinity;
      for (const e of state.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < closestD) { closestD = d; closest = e; }
      }
      if (closest) {
        const targetAngle = Math.atan2(closest.y - this.y, closest.x - this.x);
        const currentAngle = Math.atan2(this.vy, this.vx);
        const diff = targetAngle - currentAngle;
        const speed = Math.hypot(this.vx, this.vy);
        const newAngle = currentAngle + Math.sign(diff) * Math.min(Math.abs(diff), this.homingStrength * dt);
        this.vx = Math.cos(newAngle) * speed;
        this.vy = Math.sin(newAngle) * speed;
      }
    }
    this.x += this.vx; this.y += this.vy;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < this.radius + e.size * 0.5) {
        e.takeDamage(this.damage, player);
        for (let i = 0; i < 12; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(2, 6), Math.sin(a) * rand(2, 6), rand(3, 5), '#b388ff', rand(0.3, 0.6)));
        }
        this.alive = false;
        break;
      }
    }
  }
  draw() {
    const pulse = Math.sin(Date.now() * 0.01) * 0.3 + 0.7;
    ctx.fillStyle = `rgba(179,136,255,${0.4 * pulse})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius + 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b388ff';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}
```

- [ ] **Step 5: Implement OperatorShotgunPellet class**

```javascript
export class OperatorShotgunPellet {
  constructor(x, y, vx, vy, damage) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.damage = damage;
    this.radius = 3;
    this.alive = true;
    this.life = 0.8;
  }
  update(dt) {
    this.x += this.vx; this.y += this.vy;
    this.life -= dt;
    if (this.life <= 0 || this.x < -20 || this.x > W + 20 || this.y < -20 || this.y > H + 20) {
      this.alive = false;
      return;
    }
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < this.radius + e.size * 0.5) {
        e.takeDamage(this.damage, state.player);
        const angle = Math.atan2(state.player.y - e.y, state.player.x - e.x);
        e.x += Math.cos(angle) * 15;
        e.y += Math.sin(angle) * 15;
        this.alive = false;
        break;
      }
    }
  }
  draw() {
    ctx.fillStyle = `rgba(180,180,180,${Math.min(1, this.life * 2)})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}
```

- [ ] **Step 6: Verify tests pass**

Run: `npx vitest run js/__tests__/player.test.js -t 'OperatorMissile|OperatorMagicMissile|OperatorShotgunPellet'`

Expected: New tests pass.

- [ ] **Step 7: Commit**

```bash
git add data/operators.js js/effects.js js/__tests__/player.test.js
git commit -m "feat: add operator weapon config and VFX projectiles"
```

---

### Task 2: Operator Gun Attack Dispatch (fireGun)

**Files:**
- Modify: `js/player.js` — `fireGun()` dispatch per operator
- Test: `js/__tests__/player.test.js` — gun tests

**Interfaces:**
- Consumes: `OPERATORS` from data, new projectile classes from effects.js
- Produces: `fireGun()` dispatches different attack patterns based on active operator

- [ ] **Step 1: Write tests for operator gun dispatch**

```javascript
import { describe, it, expect, beforeEach } from 'vitest';
import { state } from '../../state.js';
import { Player } from '../../player.js';

describe('Player fireGun operator dispatch', () => {
  beforeEach(() => {
    state.enemies = [{ x: 300, y: 300, dead: false, hp: 50, maxHp: 50, size: 20 }];
    state.particles = [];
    state.projectiles = [];
    state.floatingTexts = [];
    state.player = new Player('0');
    state.player.x = 200;
    state.player.y = 200;
    state.player.operators = ['add'];
    state.player.activeOpIndex = 0;
  });

  it('fireGun with add operator fires a beam (puts LaserTracer in particles)', () => {
    const before = state.particles.length;
    state.player.fireGun(0);
    expect(state.particles.length).toBeGreaterThan(before);
    const hasTracer = state.particles.some(p => p.constructor.name === 'LaserTracer');
    expect(hasTracer).toBe(true);
  });

  it('fireGun with multiply operator fires burst projectiles', () => {
    state.player.operators = ['multiply'];
    const before = state.particles.length;
    state.player.fireGun(0);
    expect(state.particles.length).toBeGreaterThan(before);
  });

  it('fireGun with divide operator creates a missile (OperatorMissile in projectiles)', () => {
    state.player.operators = ['divide'];
    state.player.fireGun(0);
    const hasMissile = state.projectiles.some(p => p.constructor.name === 'OperatorMissile');
    expect(hasMissile).toBe(true);
  });

  it('fireGun with subtract operator creates shotgun pellets', () => {
    state.player.operators = ['subtract'];
    state.projectiles = [];
    state.player.fireGun(0);
    const hasPellet = state.projectiles.some(p => p.constructor.name === 'OperatorShotgunPellet');
    expect(hasPellet).toBe(true);
  });

  it('fireGun with equals operator creates a magic missile', () => {
    state.player.operators = ['equals'];
    state.projectiles = [];
    state.player.fireGun(0);
    const hasMissile = state.projectiles.some(p => p.constructor.name === 'OperatorMagicMissile');
    expect(hasMissile).toBe(true);
  });
});
```

- [ ] **Step 2: Verify tests fail**

Run: `npx vitest run js/__tests__/player.test.js -t 'fireGun'`
Expected: Tests fail because fireGun doesn't dispatch per operator yet.

- [ ] **Step 3: Implement fireGun dispatch**

In `js/player.js`, find the `fireGun(angle)` method. At the top of the method, add a dispatch:

```javascript
fireGun(angle) {
  if (this.attackCooldown > 0) return false;
  const op = OPERATORS[this.operators[this.activeOpIndex]];
  if (!op) return false;

  const baseDmg = (op.dmgScale ? effectiveValue(this.value) * op.dmgScale : (op.dmg || 8) + effectiveValue(this.value) * 0.3) * (this.dmgBuff + (this.specializationDmgBuff || 0));
  const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0005, 0.05);
  this.attackCooldown = Math.max(0.15, cd);

  if (op.gunType === 'burst') {
    const count = 3;
    for (let i = 0; i < count; i++) {
      const spreadAngle = angle + (i - 1) * 0.13;
      const dmg = baseDmg * 0.6;
      this.fireBeam(spreadAngle, dmg);
    }
    playGun();
    return true;
  }
  if (op.gunType === 'missile') {
    const dmg = baseDmg * 1.5;
    state.projectiles.push(new OperatorMissile(this.x, this.y, angle, dmg));
    playGun();
    return true;
  }
  if (op.gunType === 'shotgun') {
    const count = 5;
    for (let i = 0; i < count; i++) {
      const spreadAngle = angle + (i - (count - 1) / 2) * 0.1;
      const vx = Math.cos(spreadAngle) * 8;
      const vy = Math.sin(spreadAngle) * 8;
      state.projectiles.push(new OperatorShotgunPellet(this.x, this.y, vx, vy, baseDmg * 0.5));
    }
    playGun();
    return true;
  }
  if (op.gunType === 'magic') {
    const dmg = baseDmg * 1.2;
    state.projectiles.push(new OperatorMagicMissile(this.x, this.y, angle, dmg));
    playGun();
    return true;
  }

  // Default beam (add / pistol)
  this.fireBeam(angle, baseDmg);
  playGun();
  return true;
}
```

- [ ] **Step 4: Extract fireBeam helper method**

```javascript
fireBeam(angle, dmg) {
  const muzzleLen = this.size * 0.3;
  const muzzleX = this.x + Math.cos(angle) * muzzleLen;
  const muzzleY = this.y + Math.sin(angle) * muzzleLen;

  for (let i = 0; i < 4; i++) {
    const a = angle + rand(-0.3, 0.3);
    state.particles.push(new Particle(muzzleX, muzzleY, Math.cos(a) * rand(4, 8), Math.sin(a) * rand(4, 8), rand(2, 5), '#00e5ff', rand(0.1, 0.3)));
  }

  const range = 500;
  const hits = [];
  for (const enemy of state.enemies) {
    if (enemy.dead) continue;
    const dx = enemy.x - muzzleX;
    const dy = enemy.y - muzzleY;
    const proj = dx * Math.cos(angle) + dy * Math.sin(angle);
    if (proj > 0 && proj < range) {
      const perpDist = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
      if (perpDist < enemy.size * 0.6) {
        hits.push({ enemy, proj });
      }
    }
  }
  hits.sort((a, b) => a.proj - b.proj);
  const ricochet = this.hasRelic && this.hasRelic('ricochet');
  const targets = hits.slice(0, (ricochet ? 2 : 1) + (this.gunPierce || 0)).map(h => h.enemy);
  let beamEndX = muzzleX + Math.cos(angle) * range;
  let beamEndY = muzzleY + Math.sin(angle) * range;

  if (targets.length > 0) {
    beamEndX = targets[targets.length - 1].x;
    beamEndY = targets[targets.length - 1].y;
  }

  state.particles.push(new LaserTracer(muzzleX, muzzleY, beamEndX, beamEndY, '#00e5ff', 3));

  for (const target of targets) {
    this.hitCounter++;
    let finalDmg = dmg;
    const carried = this.hasRelic && this.hasRelic('carriedRemainder') && this.hitCounter % 10 === 0;
    const isCrit = carried || rng() < 0.15;
    if (isCrit) finalDmg *= 2.0;

    state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 10, Math.floor(finalDmg).toString(), isCrit ? (carried ? '#b14cff' : '#ffea00') : '#00e5ff', 0.5, null, isCrit ? 20 : 13, isCrit));
    if (carried) {
      state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 28, 'CARRIED!', '#b14cff', 0.7, null, 16));
      this.relicVFX('#b14cff');
      playMilestone();
    }
    target.takeDamage(finalDmg, this);
    state.combo++;
    state.comboTimer = 3.0;
    if (isCrit && this.critExplode && target.hp <= 0) {
      for (const e of state.enemies) {
        if (e === target || e.dead) continue;
        if (Math.hypot(e.x - target.x, e.y - target.y) < 90) e.takeDamage(finalDmg * 0.5, this);
      }
    }
    for (let i = 0; i < 6; i++) {
      const a = angle + Math.PI + rand(-0.8, 0.8);
      state.particles.push(new Particle(beamEndX, beamEndY, Math.cos(a) * rand(2, 6), Math.sin(a) * rand(2, 6), rand(2, 4), '#00e5ff', rand(0.15, 0.4)));
    }
  }

  if (this.gunSplit && targets.length > 0) {
    const extraHits = new Set();
    for (const t of targets) {
      let best = null, bestD = 75;
      for (const e of state.enemies) {
        if (e.dead || targets.includes(e) || extraHits.has(e)) continue;
        const d = Math.hypot(e.x - t.x, e.y - t.y);
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) {
        extraHits.add(best);
        const splitDmg = dmg * 0.6;
        best.takeDamage(splitDmg, this);
        state.particles.push(new LaserTracer(t.x, t.y, best.x, best.y, 'rgba(124,77,255,0.7)', 2));
      }
    }
  }
}
```

- [ ] **Step 5: Verify tests pass**

Run: `npx vitest run js/__tests__/player.test.js -t 'fireGun'`
Expected: All operator gun dispatch tests pass.

- [ ] **Step 6: Commit**

```bash
git add js/player.js js/__tests__/player.test.js
git commit -m "feat: dispatch operator-specific gun attacks"
```

---

### Task 3: Operator Melee Attack Dispatch (attack/checkSlashHit)

**Files:**
- Modify: `js/player.js` — `attack()` and `checkSlashHit()` per-operator behavior
- Test: `js/__tests__/player.test.js`

- [ ] **Step 1: Write tests for operator melee dispatch**

```javascript
describe('Player attack operator dispatch', () => {
  beforeEach(() => {
    state.enemies = [{ x: 250, y: 250, dead: false, hp: 100, maxHp: 100, size: 20, takeDamage: () => {} }];
    state.particles = [];
    state.floatingTexts = [];
    state.player = new Player('0');
    state.player.x = 200;
    state.player.y = 200;
    state.player.operators = ['add'];
    state.player.activeOpIndex = 0;
    state.player.attackCooldown = 0;
    state.player.hitEnemies = new Set();
    state.player.slashRadius = 60;
    state.player.slashAngle = 0;
    state.player.speed = 3.5;
    state.player.dashCooldown = 0;
  });

  it('add operator attack produces SlashTrail and hit', () => {
    const before = state.particles.length;
    state.player.attack(0);
    expect(state.particles.length).toBeGreaterThan(before);
  });

  it('multiply operator attack applies damage twice (X-slash)', () => {
    let hitCount = 0;
    state.enemies[0].takeDamage = () => hitCount++;
    state.player.operators = ['multiply'];
    state.player.attack(0);
    expect(hitCount).toBeGreaterThanOrEqual(2);
  });

  it('subtract operator attack pulls enemy toward player', () => {
    state.player.operators = ['subtract'];
    const origX = state.enemies[0].x;
    state.player.attack(0);
    const dx = state.enemies[0].x - state.player.x;
    const origDx = origX - state.player.x;
    expect(Math.abs(dx)).toBeLessThan(Math.abs(origDx));
  });
});
```

- [ ] **Step 2: Verify tests fail**

Run: `npx vitest run js/__tests__/player.test.js -t 'operator melee|attack.*operator|operator attack'`
Expected: Tests fail because checkSlashHit doesn't dispatch per operator.

- [ ] **Step 3: Implement per-operator melee dispatch in attack() and checkSlashHit()**

In `attack()`, after the cooldown/particle setup, add operator-specific behavior:

```javascript
attack(angle) {
  if (this.attackCooldown > 0) return false;
  if (this.dashing && this.nearEnemyDuringDash) {
    this.perfectDash(this.nearEnemyDuringDash);
    return true;
  }
  const op = OPERATORS[this.operators[this.activeOpIndex]];
  if (!op) return false;

  if (op.symbol === '=') {
    const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0003, 0.03);
    this.attackCooldown = Math.max(0.3, cd);
    this.parryWindow = (op.parryWindowMs || 180) / 1000;
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '⚡', '#888', this.parryWindow, null, 18));
    playOperatorEq();
    return true;
  }

  const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0005, 0.05);
  this.attackCooldown = Math.max(0.15, cd);
  this.attackDuration = 0.2;
  this.attackAngle = angle;
  this.slashAngle = angle;

  // Particles
  for (let i = 0; i < 8; i++) {
    const a = angle + rand(-0.8, 0.8);
    const spd = rand(3, 7);
    state.particles.push(new Particle(this.x + Math.cos(angle) * this.size * 0.5, this.y + Math.sin(angle) * this.size * 0.5, Math.cos(a) * spd, Math.sin(a) * spd, rand(3, 6), '#222', rand(0.2, 0.5)));
  }

  state.floatingTexts.push(new FloatingText(this.x + Math.cos(angle) * this.size * 0.6, this.y + Math.sin(angle) * this.size * 0.6, op.symbol, '#444', 0.4, null, 16));

  if (op.symbol === '+') playOperatorAdd();
  else if (op.symbol === '×') playOperatorMul();
  else if (op.symbol === '−') playOperatorSub();
  else if (op.symbol === '÷') playOperatorDiv();

  this.checkSlashHit(op);
  return true;
}
```

Update `checkSlashHit()` to accept the operator parameter and dispatch:

```javascript
checkSlashHit(op) {
  const cx = this.x + Math.cos(this.slashAngle) * this.size * 0.3;
  const cy = this.y + Math.sin(this.slashAngle) * this.size * 0.3;
  if (!op) {
    op = OPERATORS[this.operators[this.activeOpIndex]];
    if (!op) return;
  }
  const arcRad = (op.arc || 90) * (Math.PI / 180) * 0.5;
  const effectiveRadius = this.slashRadius * (1 + (this.slashRadiusBonus || 0));

  for (const enemy of state.enemies) {
    if (this.hitEnemies.has(enemy)) continue;
    const d = dist({ x: cx, y: cy }, enemy);
    if (d < effectiveRadius + enemy.size * 0.5) {
      const enemyAngle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
      let angleDiff = enemyAngle - this.slashAngle;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      if (Math.abs(angleDiff) > arcRad) continue;

      // -- Per-operator melee effects --
      // Multiply: X-slash hits twice
      if (op.symbol === '×') {
        this.applyMeleeDamage(enemy, op);
        this.applyMeleeDamage(enemy, op);
      } else if (op.symbol === '−') {
        // Subtract: tether pull
        this.applyMeleeDamage(enemy, op);
        if (!enemy.dead) {
          const pullAngle = Math.atan2(this.y - enemy.y, this.x - enemy.x);
          enemy.x += Math.cos(pullAngle) * 80;
          enemy.y += Math.sin(pullAngle) * 80;
        }
      } else if (op.symbol === '÷') {
        // Divide: fission cleave — split on hit
        this.applyMeleeDamage(enemy, op);
        if (!enemy.dead && enemy.hp <= 0 && op.splitCount) {
          for (let i = 0; i < op.splitCount; i++) {
            const frag = new Enemy(Math.max(1, Math.floor(enemy.value / op.splitCount)), enemy.x + rand(-15, 15), enemy.y + rand(-15, 15), enemy.origType || 'normal');
            frag.size = Math.max(8, enemy.size * 0.4);
            frag.hp = Math.max(2, Math.floor(enemy.maxHp * 0.2));
            frag.maxHp = frag.hp;
            state.enemies.push(frag);
          }
        }
      } else {
        // Add / default: wide slash with knockback
        this.applyMeleeDamage(enemy, op);
        if (!enemy.dead && op.knockback) {
          const kbAngle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
          enemy.x += Math.cos(kbAngle) * op.knockback;
          enemy.y += Math.sin(kbAngle) * op.knockback;
        }
      }
    }
  }
}

applyMeleeDamage(enemy, op) {
  const totalDmgBuff = this.dmgBuff + (this.specializationDmgBuff || 0);
  const ev = effectiveValue(this.value);
  let dmg;
  if (op.dmgScale) dmg = (ev * op.dmgScale) * totalDmgBuff;
  else if (op.dmg) dmg = (op.dmg + ev * 0.3) * totalDmgBuff;
  else dmg = (10 + ev * 0.5) * totalDmgBuff;

  if (this.overflowActive) dmg *= 2;

  if (this.hasRelic && this.hasRelic('momentum')) {
    if (this.momentumEnemy === enemy && this.momentumTimer > 0) {
      this.momentumStacks = Math.min(this.momentumStacks + 1, 5);
    } else {
      this.momentumStacks = 0;
    }
    this.momentumEnemy = enemy;
    this.momentumTimer = 1.0;
    if (this.momentumStacks > 0) dmg *= (1 + 0.1 * this.momentumStacks);
  }

  this.hitCounter++;
  const carried = this.hasRelic && this.hasRelic('carriedRemainder') && this.hitCounter % 10 === 0;
  if (carried) {
    dmg *= 2.5;
    state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - 30, 'CARRIED!', '#b14cff', 0.6, null, 18));
    this.relicVFX('#b14cff');
    playMilestone();
  }

  state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - enemy.size - 10, Math.floor(dmg).toString(), '#666', 0.5, null, 12));
  enemy.takeDamage(dmg, this);
}
```

- [ ] **Step 4: Verify tests pass**

Run: `npx vitest run js/__tests__/player.test.js -t 'operator'`
Expected: All operator melee dispatch tests pass.

- [ ] **Step 5: Commit**

```bash
git add js/player.js js/__tests__/player.test.js
git commit -m "feat: dispatch operator-specific melee attacks"
```

---

### Task 4: Enemy HP ×3 + Edge-Stuck AI Fix

**Files:**
- Modify: `js/enemy.js` — HP triple after all calculations, edge redirect after clamp
- Test: `js/__tests__/enemy.test.js`

- [ ] **Step 1: Write tests**

```javascript
import { describe, it, expect, beforeEach } from 'vitest';
import { Enemy, getHpMult } from '../../enemy.js';
import { state } from '../../state.js';

describe('Enemy HP ×3', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
  });

  it('normal enemy has triple HP', () => {
    const e = new Enemy(10, 100, 100, 'normal');
    const expectedSingle = (10 * 2 + 5) * getHpMult();
    expect(e.hp).toBeGreaterThanOrEqual(expectedSingle * 3 - 1);
    expect(e.hp).toBeLessThanOrEqual(expectedSingle * 3 + 1);
  });

  it('tank enemy has triple HP', () => {
    const e = new Enemy(10, 100, 100, 'tank');
    const expectedSingle = (10 * 4 + 10) * getHpMult();
    expect(e.hp).toBeGreaterThanOrEqual(expectedSingle * 3 - 1);
    expect(e.hp).toBeLessThanOrEqual(expectedSingle * 3 + 1);
  });
});

describe('Enemy edge-stuck fix', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 1;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
  });

  it('enemy at right edge moves left toward player', () => {
    const e = new Enemy(5, 1020, 300, 'normal');
    const origX = e.x;
    e.update(0.016);
    expect(e.x).toBeLessThan(origX);
  });
});
```

- [ ] **Step 2: Verify tests fail**

Run: `npx vitest run js/__tests__/enemy.test.js -t 'HP.*3|edge-stuck|triple HP'`
Expected: HP test fails (current HP too low), edge test passes or fails depending on implementation.

- [ ] **Step 3: Implement HP ×3**

In `js/enemy.js` constructor, at the end of all HP calculations (after line 162 where `this.maxHp = this.hp` is set for anomaly), add:

```javascript
// Triple HP
this.hp = Math.floor(this.hp * 3);
this.maxHp = this.hp;
```

- [ ] **Step 4: Implement edge-stuck redirect**

In `js/enemy.js` `update()` method, replace the existing clamp lines (623-624):

```javascript
this.x = clamp(this.x, -20, W + 20);
this.y = clamp(this.y, -20, H + 20);

// Edge redirect: if at clamped edge and movement would push further off-screen, move toward player
const player = state.player;
if (player) {
  if ((this.x <= -15 || this.x >= W + 15) || (this.y <= -15 || this.y >= H + 15)) {
    const pdx = player.x - this.x;
    const pdy = player.y - this.y;
    const pd = Math.hypot(pdx, pdy);
    if (pd > 0) {
      this.x += (pdx / pd) * this.speed * 0.5;
      this.y += (pdy / pd) * this.speed * 0.5;
    }
  }
}
```

- [ ] **Step 5: Verify tests pass**

Run: `npx vitest run js/__tests__/enemy.test.js -t 'HP.*3|edge-stuck|triple HP'`
Expected: All pass.

- [ ] **Step 6: Run full test suite**

Run: `npx vitest run`
Expected: All tests pass.

- [ ] **Step 7: Commit**

```bash
git add js/enemy.js js/__tests__/enemy.test.js
git commit -m "feat: triple enemy HP and add edge-stuck AI redirect"
```

---

### Task 5: Dasher Enemy Type

**Files:**
- Modify: `data/enemies.js` — add dasher entry to ENEMY_TYPES
- Modify: `js/enemy.js` — dasher update/draw/useSkills
- Test: `js/__tests__/enemy.test.js`

- [ ] **Step 1: Add dasher to ENEMY_TYPES**

```javascript
// In data/enemies.js ENEMY_TYPES array, insert before 'explosive':
{ id: 'dasher', class: 'standard', weight: 0.10, hpMult: 2, hpFlat: 4, speedMin: 0.8, speedScale: 0.025, speedCap: 1.4, sizeBase: 20, sizeScale: 0.4, sizeCap: 24, dmgMult: 0.35, dashCooldown: 3.5, dashRange: 120, dashWindup: 0.6 },
```

- [ ] **Step 2: Write tests for dasher**

```javascript
describe('Dasher enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 6;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('creates a dasher with dash timer', () => {
    const e = new Enemy(5, 100, 100, 'dasher');
    expect(e.dashTimer).toBeDefined();
    expect(e.dashing).toBe(false);
  });

  it('dashes toward player when timer expires', () => {
    const e = new Enemy(5, 100, 100, 'dasher');
    e.dashTimer = 0;
    e.dashWindup = 0;
    const origX = e.x;
    e.update(0.2);
    expect(e.x).not.toBe(origX);
  });
});
```

- [ ] **Step 3: Verify tests fail**

Run: `npx vitest run js/__tests__/enemy.test.js -t 'dasher'`
Expected: Fails because dasher type not handled yet.

- [ ] **Step 4: Implement dasher in enemy.js constructor**

In the constructor, add after the shield block:

```javascript
} else if (this.type === 'dasher') {
  this.hp = value * 2 + 4;
  this.speed = 0.8 + Math.min(value * 0.025, 1.4);
  this.size = 20 + Math.min(value * 0.4, 24);
  this.dashTimer = rand(3, 5);
  this.dashWindup = 0;
  this.dashing = false;
  this.dashRange = 120;
}
```

- [ ] **Step 5: Add dasher movement in update()**

In the `update()` method, add after the infinity block and before the shield block:

```javascript
} else if (this.type === 'dasher') {
  this.dashTimer -= dt;
  if (this.dashWindup > 0) {
    this.dashWindup -= dt;
    if (this.dashWindup <= 0) {
      this.dashing = true;
      const pdx = player.x - this.x;
      const pdy = player.y - this.y;
      const pd = Math.hypot(pdx, pdy);
      if (pd > 0) {
        this.x += (pdx / pd) * this.dashRange;
        this.y += (pdy / pd) * this.dashRange;
      }
      for (let i = 0; i < 8; i++) {
        state.particles.push(new Particle(this.x, this.y, rand(-6, 6), rand(-6, 6), rand(2, 4), '#666', rand(0.2, 0.4)));
      }
      this.dashing = false;
    }
  } else {
    if (this.dashTimer <= 0) {
      this.dashTimer = rand(3, 5);
      this.dashWindup = 0.6;
    }
    if (d > 0) {
      this.x += (dx / d) * this.speed;
      this.y += (dy / d) * this.speed;
    }
  }
  this.angle += dt * 0.5;
```

- [ ] **Step 6: Add dasher draw() visual**

In the `draw()` method, add after the explosive block:

```javascript
} else if (this.type === 'dasher') {
  if (this.dashWindup > 0) {
    const wp = 1 - this.dashWindup / 0.6;
    ctx.strokeStyle = `rgba(100,100,100,${0.1 + wp * 0.2})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, bgSize + 3 + wp * 5, 0, Math.PI * 2);
    ctx.stroke();
  }
```

- [ ] **Step 7: Verify tests pass**

Run: `npx vitest run js/__tests__/enemy.test.js -t 'dasher'`
Expected: All pass.

- [ ] **Step 8: Commit**

```bash
git add data/enemies.js js/enemy.js js/__tests__/enemy.test.js
git commit -m "feat: add dasher enemy type"
```

---

### Task 6: Bomber Enemy Type

**Files:**
- Modify: `data/enemies.js` — add bomber entry
- Modify: `js/enemy.js` — bomber update/draw/useSkills + BombProjectile
- Test: `js/__tests__/enemy.test.js`

- [ ] **Step 1: Add bomber to ENEMY_TYPES**

```javascript
{ id: 'bomber', class: 'standard', weight: 0.08, hpMult: 3, hpFlat: 8, speedMin: 0.3, speedScale: 0.01, speedCap: 0.6, sizeBase: 26, sizeScale: 0.5, sizeCap: 30, dmgMult: 0.35, bombInterval: 5.0, bombFuse: 2.0, bombRadius: 60 },
```

- [ ] **Step 2: Write tests for bomber**

```javascript
describe('Bomber enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 9;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.projectiles = [];
    state.particles = [];
    state.floatingTexts = [];
  });

  it('creates a bomber with bomb timer', () => {
    const e = new Enemy(5, 100, 100, 'bomber');
    expect(e.bombTimer).toBeDefined();
  });

  it('drops a bomb when timer expires', () => {
    const e = new Enemy(5, 100, 100, 'bomber');
    e.bombTimer = 0;
    e.update(0.1);
    const hasBomb = state.projectiles.some(p => p.constructor.name === 'BombProjectile');
    expect(hasBomb).toBe(true);
  });
});
```

- [ ] **Step 3: Verify tests fail**

Run: `npx vitest run js/__tests__/enemy.test.js -t 'bomber'`
Expected: Fails.

- [ ] **Step 4: Implement BombProjectile class**

Add to `js/effects.js`:

```javascript
export class BombProjectile {
  constructor(x, y, value) {
    this.x = x; this.y = y;
    this.radius = 6;
    this.alive = true;
    this.fuse = 2.0;
    this.value = value;
    this.damage = (3 + value * 1.2) * 5 * 2;
  }
  update(dt) {
    this.fuse -= dt;
    if (this.fuse <= 0) {
      this.explode();
      return;
    }
    const player = state.player;
    if (player) {
      const d = Math.hypot(player.x - this.x, player.y - this.y);
      if (d < 60) {
        player.takeDamage(this.damage);
        this.explode();
      }
    }
  }
  explode() {
    if (this.alive === false) return;
    this.alive = false;
    state.hitstop = 0.08;
    state.screenShake = Math.min(state.screenShake + 2, 5);
    for (let i = 0; i < 15; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(4, 10), Math.sin(a) * rand(4, 10), rand(3, 6), '#844', rand(0.3, 0.6)));
    }
  }
  draw() {
    const pulse = Math.sin(Date.now() * 0.015) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(136,68,68,${0.3 + pulse * 0.3})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius + 4 + pulse * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#844';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#622';
    ctx.font = '8px "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('💣', this.x, this.y);
  }
}
```

- [ ] **Step 5: Add bomber constructor logic**

In enemy.js constructor, add:

```javascript
} else if (this.type === 'bomber') {
  this.hp = value * 3 + 8;
  this.speed = 0.3 + Math.min(value * 0.01, 0.6);
  this.size = 26 + Math.min(value * 0.5, 30);
  this.bombTimer = rand(4, 6);
}
```

- [ ] **Step 6: Add bomber update() logic**

```javascript
} else if (this.type === 'bomber') {
  this.bombTimer -= dt;
  if (this.bombTimer <= 0) {
    this.bombTimer = rand(4, 6);
    state.projectiles.push(new BombProjectile(this.x, this.y, this.value));
  }
  if (d > 0) {
    this.x += (dx / d) * this.speed;
    this.y += (dy / d) * this.speed;
  }
  this.angle += dt * 0.3;
```

- [ ] **Step 7: Add bomber draw() visual (fuse telegraph)**

```javascript
} else if (this.type === 'bomber') {
  if (this.bombTimer < 1.0) {
    const bp = 1 - this.bombTimer / 1.0;
    ctx.strokeStyle = `rgba(136,68,68,${0.1 + bp * 0.2})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, bgSize + 3 + bp * 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  const bombPulse = Math.sin(Date.now() * 0.008) * 0.5 + 0.5;
  ctx.fillStyle = `rgba(136,68,68,${0.05 + bombPulse * 0.08})`;
  ctx.beginPath();
  ctx.arc(0, 0, bgSize + 2, 0, Math.PI * 2);
  ctx.fill();
```

- [ ] **Step 8: Verify tests pass**

Run: `npx vitest run js/__tests__/enemy.test.js -t 'bomber'`
Expected: All pass.

- [ ] **Step 9: Commit**

```bash
git add data/enemies.js js/enemy.js js/effects.js js/__tests__/enemy.test.js
git commit -m "feat: add bomber enemy type with bomb projectile"
```

---

### Task 7: Voidcaller Enemy Type

**Files:**
- Modify: `data/enemies.js` — add voidcaller entry
- Modify: `js/enemy.js` — voidcaller update/draw + BlackHoleZone
- Test: `js/__tests__/enemy.test.js`

- [ ] **Step 1: Add voidcaller to ENEMY_TYPES**

```javascript
{ id: 'voidcaller', class: 'elite', weight: 0.05, hpMult: 4, hpFlat: 12, speedMin: 0.5, speedScale: 0.015, speedCap: 0.9, sizeBase: 28, sizeScale: 0.5, sizeCap: 32, dmgMult: 0.4, voidInterval: 7.0, voidRadius: 50, voidDuration: 3.0 },
```

- [ ] **Step 2: Write tests for voidcaller**

```javascript
describe('Voidcaller enemy', () => {
  beforeEach(() => {
    state.kills = 0;
    state.wave = 14;
    state.player = { x: 300, y: 300, hp: 70, maxHp: 70, size: 40, takeDamage: () => {} };
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.powerups = [];
  });

  it('creates a voidcaller with void timer', () => {
    const e = new Enemy(5, 100, 100, 'voidcaller');
    expect(e.voidTimer).toBeDefined();
  });
});
```

- [ ] **Step 3: Verify tests fail**

Run: `npx vitest run js/__tests__/enemy.test.js -t 'voidcaller'`
Expected: Fails.

- [ ] **Step 4: Implement BlackHoleZone class**

Add to `js/enemy.js` after EnemyProjectile class or in effects.js:

```javascript
export class BlackHoleZone {
  constructor(x, y, value) {
    this.x = x; this.y = y;
    this.radius = 50;
    this.alive = true;
    this.life = 3.0;
    this.pullStrength = 120;
    this.damage = (3 + value * 1.2) * 2;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    const player = state.player;
    if (player) {
      const dx = this.x - player.x;
      const dy = this.y - player.y;
      const d = Math.hypot(dx, dy);
      if (d < this.radius && d > 0) {
        player.x += (dx / d) * this.pullStrength * dt;
        player.y += (dy / d) * this.pullStrength * dt;
      }
      if (d < 15) {
        player.takeDamage(this.damage * dt);
      }
    }
    for (let i = 0; i < 2; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(this.x + rand(-this.radius * 0.5, this.radius * 0.5), this.y + rand(-this.radius * 0.5, this.radius * 0.5), Math.cos(a) * rand(-1, 1), Math.sin(a) * rand(-1, 1), rand(2, 4), '#222', rand(0.3, 0.6)));
    }
  }
  draw() {
    const alpha = Math.min(1, this.life / 1.5);
    const pulse = Math.sin(Date.now() * 0.01) * 0.3 + 0.7;
    ctx.fillStyle = `rgba(10,10,10,${0.2 * alpha * pulse})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(40,40,40,${0.3 * alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(40,40,40,${0.15 * alpha})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
```

Place it after EnemyProjectile or in effects.js.

- [ ] **Step 5: Add voidcaller constructor logic**

```javascript
} else if (this.type === 'voidcaller') {
  this.hp = value * 4 + 12;
  this.speed = 0.5 + Math.min(value * 0.015, 0.9);
  this.size = 28 + Math.min(value * 0.5, 32);
  this.voidTimer = rand(6, 8);
  this.isElite = true;
}
```

- [ ] **Step 6: Add voidcaller update() logic**

```javascript
} else if (this.type === 'voidcaller') {
  this.voidTimer -= dt;
  if (this.voidTimer <= 0) {
    this.voidTimer = rand(6, 8);
    const targetX = player.x + rand(-100, 100);
    const targetY = player.y + rand(-100, 100);
    state.projectiles.push(new BlackHoleZone(clamp(targetX, 30, W - 30), clamp(targetY, 30, H - 30), this.value));
  }
  if (d > 0) {
    this.x += (dx / d) * this.speed;
    this.y += (dy / d) * this.speed;
  }
  this.angle += dt * 0.5;
```

- [ ] **Step 7: Add voidcaller draw() visual**

```javascript
} else if (this.type === 'voidcaller') {
  const vp = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
  ctx.strokeStyle = `rgba(20,20,20,${0.06 + vp * 0.1})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = `rgba(20,20,20,${0.04 + vp * 0.06})`;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 5]);
  ctx.beginPath();
  ctx.arc(0, 0, bgSize * 0.7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
```

- [ ] **Step 8: Verify tests pass**

Run: `npx vitest run js/__tests__/enemy.test.js -t 'voidcaller'`
Expected: All pass.

- [ ] **Step 9: Commit**

```bash
git add data/enemies.js js/enemy.js js/effects.js js/__tests__/enemy.test.js
git commit -m "feat: add voidcaller enemy type with black holes"
```

---

### Task 8: New Enemy Registration + Integration

**Files:**
- Modify: `data/enemies.js` — ENEMY_UNLOCK_WAVE entries
- Modify: `js/enemy.js` — pickEnemyType pool
- Test: `js/__tests__/enemy.test.js`
- Test: `js/__tests__/data.test.js`

- [ ] **Step 1: Add enemy unlock wave entries**

```javascript
export const ENEMY_UNLOCK_WAVE = {
  fraction: 5, negative: 8, imaginary: 10, prime: 12, exponent: 15, infinity: 20,
  dasher: 6, bomber: 9, voidcaller: 14
};
```

- [ ] **Step 2: Add to data.test.js unlock wave tests**

Find existing ENEMY_UNLOCK_WAVE tests and extend:

```javascript
it('has dasher unlock at wave 6', () => {
  expect(ENEMY_UNLOCK_WAVE.dasher).toBe(6);
});
it('has bomber unlock at wave 9', () => {
  expect(ENEMY_UNLOCK_WAVE.bomber).toBe(9);
});
it('has voidcaller unlock at wave 14', () => {
  expect(ENEMY_UNLOCK_WAVE.voidcaller).toBe(14);
});
```

- [ ] **Step 3: Update pickEnemyType to include new types**

```javascript
function pickEnemyType() {
  const wave = state ? state.wave : 0;
  const pool = ['normal', 'fast', 'tank', 'shooter', 'splitter'];
  if (wave >= 5) pool.push('fraction');
  if (wave >= 6) pool.push('dasher');
  if (wave >= 8) pool.push('negative');
  if (wave >= 9) pool.push('bomber');
  if (wave >= 10) pool.push('imaginary');
  if (wave >= 12) pool.push('prime');
  if (wave >= 14) pool.push('voidcaller');
  if (wave >= 15) pool.push('exponent');
  if (wave >= 20) pool.push('infinity');
  // ... rest stays the same
```

- [ ] **Step 4: Verify all tests pass**

Run: `npx vitest run`
Expected: All 128+ tests pass.

- [ ] **Step 5: Build and verify no syntax errors**

```bash
node build.js && node --check js/game.js
```
Expected: "Built successfully" and no errors.

- [ ] **Step 6: Commit**

```bash
git add data/enemies.js js/enemy.js js/__tests__/data.test.js js/__tests__/enemy.test.js
git commit -m "feat: register dasher, bomber, voidcaller in spawn pool"
```
