# Phase 3: Animation & VFX Polish

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add death dissolve animation, dash trail ghosting effect, and boss attack telegraph indicators.

**Architecture:** Death dissolve uses a `dissolveTimer` property on Enemy that shrinks/fades the enemy over 0.4s before removal. Dash trail stores recent positions during dash and renders ghost silhouettes. Boss telegraph draws expanding rings + directional indicators during charge windup.

**Tech Stack:** Vanilla JS (ES modules), Canvas2D, Web Audio API, Vitest.

## Global Constraints

- All effects are procedural Canvas2D — no sprite sheets or external assets
- Existing particle/effect classes in `js/effects.js` can be reused or extended
- Enemies currently disappear instantly on death — dissolve is additive, not replacement
- Dash already has a subtle particle stream (2px particles each frame) — trail is additive
- Boss charge telegraph is additive to existing 10-particle burst at charge start
- Tests must still pass (203/212 pass, 9 pre-existing failures)
- `node build.js && node --check js/game.js` must pass

---

### Task 1: Enemy death dissolve animation

**Files:**
- Modify: `js/enemy.js`
- Modify: `js/main.js`

**Interfaces:**
- Consumes: `Enemy.die()` method, enemy update/draw loop in main.js
- Produces: `Enemy.dissolveTimer` property, dying enemies that fade/shrink before removal

- [ ] **Step 1: Read current enemy.js `die()` and `draw()`**

Read `js/enemy.js` lines 320-510 (`die()` method) and lines 720-1010 (`draw()` method). Note how `this.dead = true` is set at the start of `die()`.

- [ ] **Step 2: Add `dissolveTimer` to Enemy constructor**

After `this.dead = false;` add:
```javascript
this.dissolveTimer = 0;
```

- [ ] **Step 3: Modify `die()` to start dissolve instead of instant removal**

In `die()`, change the flow so that instead of immediately setting `this.dead = true` at line 332, set `this.dissolveTimer = 0.4;` and `this.dead = true` only AFTER the dissolve completes.

Specifically, remove the early `this.dead = true` from `die()`. After all the death effects (particles, value absorb, pickup drops), set `this.dissolveTimer = 0.4`. The enemy will be marked dead later when the dissolve finishes.

**Important:** `die()` currently checks `if (this.dead) return` at the top. After the change, dying enemies still have `this.dead = false` during dissolve. The `return` guard won't trigger multiple times because we'll add a separate guard.

Add after all death effects:
```javascript
this.dissolveTimer = 0.4;
```

- [ ] **Step 4: Update Enemy.update() to handle dissolve**

In the `update(dt)` method, at the end (after all other update logic), add:
```javascript
if (this.dissolveTimer > 0) {
  this.dissolveTimer -= dt;
  if (this.dissolveTimer <= 0) {
    this.dissolveTimer = 0;
    this.dead = true;
  }
  return; // Skip AI/behavior during dissolve
}
```

Wrap the existing behavior code in a `if (this.dissolveTimer === 0)` or early-return guard so dying enemies don't move/attack.

- [ ] **Step 5: Add dissolve visual in Enemy.draw()**

In the `draw()` method, right after the main body rendering (before HP bar), add:
```javascript
if (this.dissolveTimer > 0) {
  const progress = 1 - this.dissolveTimer / 0.4; // 0→1 over 0.4s
  ctx.save();
  ctx.globalAlpha = 1 - progress;
  ctx.scale(1 - progress * 0.5, 1 - progress * 0.5);
  ctx.fillStyle = `rgba(255,255,255,${progress * 0.6})`;
  ctx.beginPath();
  ctx.arc(0, 0, this.size * (1 + progress * 0.5), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return; // Don't draw HP bar or text on dying enemies
}
```

Place this AFTER the body drawing code (which already ran) but before the HP bar section. Use the existing `ctx.save/restore` pattern already present in the draw function.

- [ ] **Step 6: Fix main.js enemy filter**

In `js/main.js`, find where enemies are filtered each frame (around line 210). The current filter is `return alive && !e.dead`. This is fine — it keeps dying enemies alive.

But also find the enemy update loop — ensure dying enemies still get their `update(dt)` called (they should, since `e.dead` is still false during dissolve).

- [ ] **Step 7: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 8: Commit**

```bash
git add -A js/enemy.js js/main.js
git commit -m "feat: add enemy death dissolve animation (shrink/fade over 0.4s)"
```

---

### Task 2: Dash trail ghosting effect

**Files:**
- Modify: `js/player.js`

**Interfaces:**
- Consumes: `Player.dash()` entry, `Player.draw()` method, `Player.update()` loop
- Produces: `Player.trail` array of past positions + timestamps, ghost rendering in draw

- [ ] **Step 1: Read player.js dash and draw methods**

Read `js/player.js` lines 140-165 (dash update in the main update loop), lines 706-763 (`dash()` method), and the `draw()` method (around lines 475-600).

- [ ] **Step 2: Add trail array to Player constructor**

```javascript
this.trail = [];
```

- [ ] **Step 3: Record trail positions during dash**

In the player update loop, find where `this.dashTimer > 0` is checked. Add trail recording:
```javascript
// Inside the if (this.dashTimer > 0) block, add:
if (this.dashTimer > 0 && Math.random() < 0.4) {
  this.trail.push({ x: this.x, y: this.y, life: 0.3, size: this.size });
}
```

- [ ] **Step 4: Update trail entries each frame**

Elsewhere in the update (or in the same block), decay trail entries:
```javascript
for (let i = this.trail.length - 1; i >= 0; i--) {
  this.trail[i].life -= dt;
  if (this.trail[i].life <= 0) this.trail.splice(i, 1);
}
```

Cap trail length:
```javascript
if (this.trail.length > 20) this.trail.splice(0, this.trail.length - 20);
```

- [ ] **Step 5: Render trail ghosts in Player.draw()**

In the `draw()` method, before drawing the main player body, add:
```javascript
for (const t of this.trail) {
  const alpha = t.life / 0.3 * 0.3;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(t.x - this.x, t.y - this.y);
  ctx.fillStyle = '#999';
  ctx.beginPath();
  ctx.arc(0, 0, t.size, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
```

**Note:** The draw method uses `ctx.save()` and `ctx.restore()` internally. The trail ghosts need to be drawn in SCREEN space (before the player's `ctx.translate`), or in local space with position offsets as shown above.

Place this code at the start of the `draw()` function, right after the opening `ctx.save()` calls, before the player position translation.

- [ ] **Step 6: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 7: Commit**

```bash
git add -A js/player.js
git commit -m "feat: add dash trail ghosting effect"
```

---

### Task 3: Boss attack telegraph indicators

**Files:**
- Modify: `js/boss.js`

**Interfaces:**
- Consumes: `Boss.charging` state, `Boss.update()` and `Boss.draw()` methods
- Produces: Expanding ground ring + directional indicator during charge windup

- [ ] **Step 1: Read boss.js draw method**

Read `js/boss.js` lines 285-395 (the `draw()` method). Note where the boss body is drawn and where the existing phase-transition ring is drawn (lines 379-388).

- [ ] **Step 2: Add telegraph timer to Boss constructor**

```javascript
this.telegraphTimer = 0;
```

- [ ] **Step 3: Set telegraph timer when charge starts**

In the `update()` method, find where charging is initiated (around lines 156-168). When `charging = true` is set, also set:
```javascript
this.telegraphTimer = 0.15;
```

- [ ] **Step 4: Decay telegraph timer in update**

```javascript
if (this.telegraphTimer > 0) this.telegraphTimer -= dt;
```

- [ ] **Step 5: Draw telegraph indicators in Boss.draw()**

In the `draw()` method, before the body rendering (or after, before HP bar), add:
```javascript
if (this.telegraphTimer > 0) {
  const progress = this.telegraphTimer / 0.15;
  ctx.save();
  // Expanding ring
  ctx.strokeStyle = `rgba(255,50,50,${progress * 0.5})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, this.size * (1 + (1 - progress) * 3), 0, Math.PI * 2);
  ctx.stroke();
  // Directional line toward player target
  if (state.player) {
    const dx = state.player.x - this.x;
    const dy = state.player.y - this.y;
    const angle = Math.atan2(dy, dx);
    const len = this.size * 2;
    ctx.strokeStyle = `rgba(255,50,50,${progress * 0.3})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * this.size, Math.sin(angle) * this.size);
    ctx.lineTo(Math.cos(angle) * len, Math.sin(angle) * len);
    ctx.stroke();
  }
  ctx.restore();
}
```

Place this right before the phase-transition ring code (around line 379). Use the same `ctx.save/restore` pattern.

- [ ] **Step 6: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 7: Commit**

```bash
git add -A js/boss.js
git commit -m "feat: add boss charge telegraph indicators (expanding ring + directional line)"
```

---

## Self-Review

1. **Spec coverage:**
   - Death dissolve → Task 1 ✓
   - Dash trail ghosting → Task 2 ✓
   - Boss telegraph polish → Task 3 ✓
2. **Placeholder scan:** No TBD, TODO, or vague patterns.
3. **Type consistency:** All property names (`dissolveTimer`, `trail`, `telegraphTimer`) are consistent across tasks.
