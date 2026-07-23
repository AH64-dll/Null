# Gameplay Tuning & Attack Visual Polish — Implementation Plan

> **For agentic workers:** Use inline execution. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tune difficulty (lower player HP, faster/stronger enemies) and polish melee attack visuals.

**Architecture:** Direct edits to source modules (`js/player.js`, `js/enemy.js`, `js/effects.js`), rebuild bundle with `node build.js`.

**Tech Stack:** Vanilla JS, Canvas2D, ES modules → bundled via build.js concatenation

## Global Constraints

- All source edits go in `js/*.js` files (not `js/game.js` directly)
- After all source edits, rebuild with `node build.js`
- Verify `npm test` passes
- Follow existing code style (no added comments)

---

### Task 1: Reduce Player Max HP

**Files:**
- Modify: `js/player.js` (Player constructor)

- [ ] **Edit `js/player.js`** — change maxHp and initial hp from 100 to 70

In the Player constructor, change:
```javascript
this.maxHp = 100;
this.hp = 100;
```
to:
```javascript
this.maxHp = 70;
this.hp = 70;
```

- [ ] **Rebuild and run tests**
```bash
node build.js && npm test
```

---

### Task 2: Increase Enemy Speed

**Files:**
- Modify: `js/enemy.js` (Enemy constructor — speed values for all types)

- [ ] **Edit `js/enemy.js`** — multiply all `this.speed` assignments by 1.3

Current values → new values:
| Type | Current speed | New speed |
|------|--------------|-----------|
| normal | `0.5 + min(v*0.02, 1.5)` | `0.65 + min(v*0.026, 1.95)` |
| fast | `1.5 + min(v*0.03, 2.0)` | `1.95 + min(v*0.039, 2.6)` |
| tank | `0.3 + min(v*0.01, 0.8)` | `0.39 + min(v*0.013, 1.04)` |
| shooter | `0.4 + min(v*0.015, 0.8)` | `0.52 + min(v*0.0195, 1.04)` |
| splitter | `0.6 + min(v*0.02, 1.0)` | `0.78 + min(v*0.026, 1.3)` |
| fraction | `0.5 + min(v*0.015, 1.0)` | `0.65 + min(v*0.0195, 1.3)` |
| imaginary | `1.0 + min(v*0.02, 1.5)` | `1.3 + min(v*0.026, 1.95)` |
| prime | `0.4 + min(v*0.015, 0.8)` | `0.52 + min(v*0.0195, 1.04)` |
| exponent | (same pattern) | same 1.3× multiplier |
| infinity | (same pattern) | same 1.3× multiplier |

- [ ] **Rebuild and run tests**
```bash
node build.js && npm test
```

---

### Task 3: Increase Enemy Projectile Speed

**Files:**
- Modify: `js/enemy.js` (EnemyProjectile constructor)

- [ ] **Edit `js/enemy.js`** — change projectile speed formula

In `EnemyProjectile` constructor, change:
```javascript
this.vx = Math.cos(angle) * (3 + value * 0.05);
this.vy = Math.sin(angle) * (3 + value * 0.05);
```
to:
```javascript
this.vx = Math.cos(angle) * (4 + value * 0.08);
this.vy = Math.sin(angle) * (4 + value * 0.08);
```

- [ ] **Rebuild and run tests**
```bash
node build.js && npm test
```

---

### Task 4: Increase Slash Trail Duration

**Files:**
- Modify: `js/effects.js` (SlashTrail constructor)

- [ ] **Edit `js/effects.js`** — increase SlashTrail life from 0.2 to 0.35

In `SlashTrail` constructor, change:
```javascript
this.life = 0.2; this.maxLife = 0.2; this.alive = true;
```
to:
```javascript
this.life = 0.35; this.maxLife = 0.35; this.alive = true;
```

- [ ] **Rebuild and run tests**
```bash
node build.js && npm test
```

---

### Task 5: Stronger Enemy Hit Flash

**Files:**
- Modify: `js/enemy.js` (takeDamage and draw methods)

- [ ] **Edit `js/enemy.js`** — increase hitFlash duration and make it more visible

In `takeDamage()`, change:
```javascript
this.hitFlash = 0.15;
```
to:
```javascript
this.hitFlash = 0.3;
```

In `draw()`, change:
```javascript
if (this.hitFlash > 0) ctx.globalAlpha = 0.7;
```
to:
```javascript
if (this.hitFlash > 0) ctx.globalAlpha = 0.5;
```

- [ ] **Rebuild and run tests**
```bash
node build.js && npm test
```

---

### Task 6: Impact Burst & Expanding Hit Ring on Slash Connect

**Files:**
- Modify: `js/player.js` (checkSlashHit method)

- [ ] **Edit `js/player.js`** — add impact burst particles and expanding hit ring when slash connects

In `checkSlashHit()`, after the `enemy.takeDamage()` success block (where `this.hitEnemies.add(enemy)`), add impact particles and hit ring:

After `this.hitEnemies.add(enemy);` (which is inside `if (enemy.takeDamage(dmg, this))`), this is the current code:
```javascript
if (enemy.takeDamage(dmg, this)) {
  this.hitEnemies.add(enemy);

  if (op.symbol === '÷' && enemy.hp <= 0) {
    ...
  }
  ...
}
```

Add after `this.hitEnemies.add(enemy);`:
```javascript
          const hitColor = this.swordComboStep === 2 ? '#ff9100' : '#00e5ff';
          for (let i = 0; i < 12; i++) {
            const a = rand(0, Math.PI * 2);
            state.particles.push(new Particle(
              enemy.x, enemy.y,
              Math.cos(a) * rand(3, 9), Math.sin(a) * rand(3, 9),
              rand(2, 5), hitColor, rand(0.2, 0.5)
            ));
          }
          state.particles.push(new ExpandingRing(enemy.x, enemy.y, hitColor));
```

- [ ] **Add ExpandingRing class to `js/effects.js`**

Add to effects.js (after the LaserTracer class or at end of file):
```javascript
export class ExpandingRing {
  constructor(x, y, color) {
    this.x = x; this.y = y;
    this.color = color || '#00e5ff';
    this.life = 0.3; this.maxLife = 0.3;
    this.alive = true;
    this.maxRadius = 0;
  }
  update(dt) {
    this.life -= dt;
    this.maxRadius += dt * 120;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1) * 0.5;
    const r = this.maxRadius;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}
```

- [ ] **Import ExpandingRing in `js/player.js`**

Add `ExpandingRing` to the existing import from effects.js:
```javascript
import { Particle, DigitGlyph, FloatingText, AbsorbParticle, LaserTracer, SlashTrail, ExpandingRing } from './effects.js';
```

- [ ] **Rebuild and run tests**
```bash
node build.js && npm test
```

---

### Task 7: Final Verification

- [ ] **Full test run**
```bash
npm test
```

- [ ] **Verify no syntax errors**
```bash
node -c js/game.js
```
