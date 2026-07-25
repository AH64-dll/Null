# Polish Phase 2: Game Feel & Combat Feedback

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extract camera module, add hit-flash on enemies, expand combat SFX layer, enhance perfect dodge/counter feedback.

**Architecture:** Camera logic moves from inline in main.js to a new `js/camera.js` module. Hit-flash uses a per-enemy `flashTimer` property. SFX additions go in `js/audio.js`. Feedback enhancements touch `js/player.js` and `js/ui.js`.

**Tech Stack:** Vanilla JS (ES modules), Canvas2D, Web Audio API, Vitest.

## Global Constraints

- Camera shake/zoom already exists as `state.screenShake`, `state.cameraZoom` — extract, don't change behavior
- Hit-stop already exists as `state.hitstop` — no change needed
- Audio voice limiting added in Phase 1 (max 16 voices) — new SFX must respect it
- All SFX are procedural Web Audio oscillators — no sample files
- Tests use Vitest

---

### Task 1: Extract camera module

**Files:**
- Create: `js/camera.js`
- Modify: `js/main.js`
- Modify: `js/state.js` (export camera state separately)

**Interfaces:**
- Consumes: `state.screenShake`, `state.screenShakeX/Y`, `state.cameraZoom`, `state.flashAlpha`
- Produces: `Camera.update(dt)` → updates shake/zoom decay; `Camera.apply(ctx)` → `ctx.translate` + `ctx.scale`; `Camera.reset(ctx)` → `ctx.setTransform`

- [ ] **Step 1: Create `js/camera.js`**

```javascript
import { state } from './state.js';

export const Camera = {
  update(dt) {
    if (state.accessibilityMode) {
      state.screenShake = 0;
      state.cameraZoom = 0;
      state.flashAlpha = 0;
      return;
    }
    if (state.screenShake > 0) {
      state.screenShakeX = (Math.random() - 0.5) * state.screenShake * 2;
      state.screenShakeY = (Math.random() - 0.5) * state.screenShake * 2;
      state.screenShake *= 0.85;
      if (state.screenShake < 0.1) state.screenShake = 0;
    } else {
      state.screenShakeX = 0;
      state.screenShakeY = 0;
    }
    if (state.cameraZoom > 0) {
      state.cameraZoom *= 0.9;
      if (state.cameraZoom < 0.001) state.cameraZoom = 0;
    }
    if (state.flashAlpha > 0) {
      state.flashAlpha *= 0.9;
      if (state.flashAlpha < 0.01) state.flashAlpha = 0;
    }
  },
  apply(ctx) {
    ctx.save();
    ctx.translate(state.screenShakeX || 0, state.screenShakeY || 0);
    if (state.cameraZoom) {
      const cx = 500, cy = 350;
      ctx.translate(cx, cy);
      ctx.scale(1 + state.cameraZoom, 1 + state.cameraZoom);
      ctx.translate(-cx, -cy);
    }
    if (state.flashAlpha > 0) {
      ctx.fillStyle = `rgba(255,255,255,${state.flashAlpha})`;
      ctx.fillRect(0, 0, 1000, 700);
    }
  },
  reset(ctx) {
    ctx.restore();
  }
};
```

- [ ] **Step 2: Modify `js/main.js`**

Replace the inline camera shake/zoom code (around lines 455-485 in the draw function) with calls to the Camera module:

```javascript
import { Camera } from './camera.js';

// In gameLoop, before draw:
Camera.update(dt);

// In draw(), at the very start:
Camera.apply(ctx);

// In draw(), at the very end after ctx.restore: nothing needed since Camera.reset does ctx.restore
// But to keep pairing, add it right after the existing ctx.save/restore pattern.
```

Specifically, find the block in main.js that does:
```javascript
// Camera shake
if (state.screenShake > 0) { ... }
// Camera zoom
if (state.cameraZoom > 0) { ... }
```
and replace it with just `Camera.update(dt);`.

Then in `draw()`, find where `ctx.save()` is called before entity rendering, and after it add `Camera.apply(ctx);`. At the end of `draw()`, add `Camera.reset(ctx);`.

- [ ] **Step 3: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 4: Commit**

```bash
git add js/camera.js js/main.js
git commit -m "refactor: extract camera shake/zoom/flash into Camera module"
```

---

### Task 2: Enemy hit-flash on damage

**Files:**
- Modify: `js/enemy.js` (add flashTimer, flash in draw)

**Interfaces:**
- Consumes: `enemy.takeDamage()` call
- Produces: Enemy briefly flashes white (#fff) for ~100ms on hit

- [ ] **Step 1: Add `flashTimer` in Enemy constructor**

```javascript
this.flashTimer = 0;
```

- [ ] **Step 2: Set flashTimer in takeDamage**

In `takeDamage()`, after damage is applied:
```javascript
this.flashTimer = 0.1;
```

- [ ] **Step 3: Update flashTimer in update**

In enemy update loop (or draw, if there's no update per enemy — check), decay flashTimer:
```javascript
if (this.flashTimer > 0) this.flashTimer -= dt;
```

- [ ] **Step 4: Apply flash in draw**

At the start of `Enemy.draw()`, check flashTimer and change fill color to white if active:
```javascript
if (this.flashTimer > 0) {
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillRect(0, 0, 1000, 700);
  // Or simpler: save original fillStyle, draw enemy body in white
}
```

Actually, a simpler approach: right before drawing the enemy's fill element, check `this.flashTimer > 0` and temporarily override the fill color to white:

```javascript
ctx.save();
if (this.flashTimer > 0) {
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = this.flashTimer * 6;
}
// ... draw enemy body ...
ctx.restore();
```

- [ ] **Step 5: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 6: Commit**

```bash
git add js/enemy.js
git commit -m "feat: add enemy hit-flash on damage taken"
```

---

### Task 3: Expand combat SFX layer

**Files:**
- Modify: `js/audio.js`
- Modify: `js/player.js` (call new SFX)
- Modify: `js/enemy.js` (call new SFX)
- Modify: `js/boss.js` (call new SFX on phase transition)

**Interfaces:**
- Consumes: `playTone()` function
- Produces: `playHitConfirm(weight)`, `playBlock()`, `playExplosion()`, `playBossPhaseStinger()`, `playCounterStinger()`

- [ ] **Step 1: Add new SFX functions to audio.js**

```javascript
export function playHitConfirm(weight = 1) {
  // Light/medium/heavy hit: freq down, brief noise
  const freq = 200 - weight * 50;
  playTone(freq, 0.08, 'square', 0.08 * weight);
  playTone(freq * 0.5, 0.06, 'sine', 0.04 * weight);
}

export function playBlock() {
  // Metallic clang for shield block
  playTone(800, 0.05, 'square', 0.06);
  playTone(600, 0.08, 'sawtooth', 0.03);
}

export function playExplosion() {
  // Low boom for explosive enemies / boss bombs
  playTone(80, 0.3, 'sawtooth', 0.15);
  playTone(40, 0.5, 'sine', 0.1);
}

export function playBossPhaseStinger() {
  // Alarm/stinger for phase transition
  playTone(440, 0.15, 'square', 0.1);
  setTimeout(() => playTone(880, 0.2, 'square', 0.12), 150);
  setTimeout(() => playTone(1320, 0.3, 'square', 0.08), 300);
}

export function playCounterStinger() {
  // Bright high-impact accent for counter strike
  playTone(1200, 0.05, 'square', 0.12);
  playTone(800, 0.08, 'sawtooth', 0.08);
  playTone(1600, 0.1, 'sine', 0.06);
}
```

- [ ] **Step 2: Wire SFX into combat**

In `js/player.js`:
- In `applyMeleeDamage()`: call `playHitConfirm(1.5)` after damage is applied
- In `executeCounterStrike()`: call `playCounterStinger()` instead of/in addition to existing `playCounter()`
- In `attackSword()` → `checkSlashHit()`: call `playHitConfirm(1)` per enemy hit

In `js/enemy.js`:
- In `takeDamage()` for shield-type enemies when block is active: call `playBlock()`
- In explosive enemy death: call `playExplosion()`

In `js/boss.js`:
- In phase transition (when `phase = 2` is set): call `playBossPhaseStinger()`

- [ ] **Step 3: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 4: Commit**

```bash
git add js/audio.js js/player.js js/enemy.js js/boss.js
git commit -m "feat: add combat SFX layer (hit confirm, block, explosion, boss stinger, counter stinger)"
```

---

### Task 4: Enhanced perfect dodge / counter feedback

**Files:**
- Modify: `js/player.js`

**Interfaces:**
- Consumes: `perfectDash()`, `executeCounterStrike()` methods
- Produces: Screen-freeze on perfect dodge (longer hitstop), gold flash + "PERFECT!" floating text scaling animation

- [ ] **Step 1: Read perfectDash() in player.js**

Read the existing `perfectDash()` method around line 761. Note the current hitstop (`state.hitstop = 0.06`) and floating text.

- [ ] **Step 2: Enhance perfect dash feedback**

Increase hitstop and add screen flash:
```javascript
// In perfectDash(), change:
state.hitstop = 0.06;
// To:
state.hitstop = 0.12;
state.flashAlpha = 0.4;
```

- [ ] **Step 3: Enhance counter strike feedback**

Current counter strike already has `state.hitstop = 0.08` and `screenShake = 14`. Ensure `playCounterStinger()` is called (from Task 3) and add:
```javascript
state.flashAlpha = 0.5;
state.vignetteAlpha = 0.3;
```

- [ ] **Step 4: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 5: Commit**

```bash
git add js/player.js
git commit -m "feat: enhance perfect dodge/counter feedback with longer hitstop and flash"
```

---

## Self-Review

1. **Spec coverage:**
   - Camera module extraction → Task 1 ✓
   - Enemy hit-flash → Task 2 ✓
   - Combat SFX expansion → Task 3 ✓
   - Perfect dodge/counter feedback → Task 4 ✓
2. **Placeholder scan:** No TBD, TODO, or vague patterns.
3. **Type consistency:** All function names (`Camera.update`, `Camera.apply`, `Camera.reset`, `playHitConfirm`, `playBlock`, etc.) are consistent across tasks.
