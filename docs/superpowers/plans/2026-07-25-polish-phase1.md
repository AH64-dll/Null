# Polish Phase 1: Critical UX & Game Feel

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add ability cooldown radials, floating text collision avoidance, audio voice limiting, boss phase-transition telegraph, and build pipeline safety.

**Architecture:** All changes are in existing files — no new files. Cooldown radials use CSS `conic-gradient` on the DOM-based HUD. Floating text uses a simple position-offset nudging. Audio adds a max-concurrent-voices tracker. Boss adds a `transitioning` phase state with a pre-telegraph VFX. Build script wraps I/O in try/catch.

**Tech Stack:** Vanilla JS (ES modules), Canvas2D, DOM-based HUD, Web Audio API, Vitest, built via `node build.js`.

## Global Constraints

- HUD is 100% DOM-based (index.html + ui.js) — cooldown overlays go in CSS, not canvas
- All SFX are procedural Web Audio oscillators (audio.js:playTone)
- Enemy visuals are already highly differentiated — this plan does NOT touch enemy draw()
- Tests use Vitest (`import { describe, it, expect, beforeEach } from 'vitest'`)
- Build step: `node build.js` produces `js/game.js`

---

### Task 1: Ability cooldown radials on DOM HUD

**Files:**
- Modify: `js/ui.js`
- Modify: `css/style.css` (if exists) or inline styles in index.html

**Interfaces:**
- Consumes: `state.player.gunCooldown`, `player.dashCooldown`, `player.overflowTimer`, `player.infinityMeter`, `player.infinityCharged`
- Produces: CSS `conic-gradient` overlays on skill card elements showing cooldown as a diminishing arc

- [ ] **Step 1: Examine existing HUD structure**

```bash
cat index.html | grep -n "skill\|cooldown\|bottom-skills\|skill-card"
```

Locate the `<div id="hud-bottom-skills">` block and its child `.skill-card` elements. The goal is to add a `<div class="cooldown-overlay">` child to each skill card.

- [ ] **Step 2: Add cooldown overlay CSS**

In `css/style.css` (or inline in index.html `<style>`), add:

```css
.skill-card {
  position: relative;
  overflow: hidden;
}
.cooldown-overlay {
  position: absolute;
  top: 0; left: 0;
  width: 100%; height: 100%;
  border-radius: 50%;
  pointer-events: none;
  transition: background 0.1s;
  z-index: 1;
}
.cooldown-overlay.ready {
  background: transparent !important;
}
```

- [ ] **Step 3: Generate overlay elements from ui.js**

In `js/ui.js`, after the existing skill-bar update code (around line 108-148), add a function that updates each `.skill-card`'s cooldown overlay. For each skill, compute a percentage (0-100) and set the overlay's `background` to a `conic-gradient` that sweeps from the top clockwise:

```javascript
function updateCooldownRadials(p) {
  const cards = document.querySelectorAll('.skill-card');
  if (!cards.length) return;
  const cooldowns = [
    { key: 'gun', pct: p.gunCooldown > 0 ? (1 - p.gunCooldown / 0.5) * 100 : 100 },
    { key: 'dodge', pct: p.dashCooldown > 0 ? (1 - p.dashCooldown / 1.2) * 100 : 100 },
    { key: 'overflow', pct: p.overflowActive ? (1 - p.overflowTimer / 4) * 100 : 100 },
    { key: 'infinity', pct: p.infinityCharged ? 100 : p.infinityMeter },
  ];
  cooldowns.forEach((c, i) => {
    const overlay = cards[i]?.querySelector('.cooldown-overlay');
    if (!overlay) return;
    if (c.pct >= 99.5) {
      overlay.className = 'cooldown-overlay ready';
    } else {
      overlay.className = 'cooldown-overlay';
      overlay.style.background = `conic-gradient(rgba(0,0,0,0.15) ${c.pct}%, transparent ${c.pct}%)`;
    }
  });
}
```

Call `updateCooldownRadials(state.player)` at the end of `updateHUD()`.

- [ ] **Step 4: Add overlay divs to index.html**

For each `.skill-card` in `index.html`, add a child `<div class="cooldown-overlay"></div>`.

- [ ] **Step 5: Verify**

```bash
npx vitest run 2>&1 | tail -5
```
Expected: No regressions.

- [ ] **Step 6: Commit**

```bash
git add js/ui.js index.html css/style.css
git commit -m "feat: add conic-gradient cooldown radials to skill cards"
```

---

### Task 2: Floating text collision avoidance

**Files:**
- Modify: `js/effects.js:142-187` (FloatingText constructor and draw)

**Interfaces:**
- Consumes: `state.floatingTexts` array
- Produces: Each `FloatingText` nudges its x-position to avoid overlapping other active texts

- [ ] **Step 1: Examine FloatingText class**

Read `js/effects.js` lines 142-187. Note the fields: `x, y, text, color, life, size, vy, target`.

- [ ] **Step 2: Implement collision avoidance in draw()**

Modify the `FloatingText.draw()` method. Before drawing, check against all other floating texts in `state.floatingTexts`. If the bounding boxes overlap, nudge this text's x by ±(fontSize) in alternating directions:

```javascript
  draw() {
    ctx.save();
    ctx.globalAlpha = clamp(this.life / 0.5, 0, 1);
    ctx.font = `${this.size || 13}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    // Collision avoidance: nudge overlapping texts apart
    if (state && state.floatingTexts) {
      let offsetX = 0;
      for (const other of state.floatingTexts) {
        if (other === this || !other.alive) continue;
        const dx = this.x - other.x;
        const dy = this.y - other.y;
        const dist = Math.hypot(dx, dy);
        const minDist = (this.size || 13) + (other.size || 13);
        if (dist < minDist && dist > 0) {
          offsetX += (dx / dist) * (minDist - dist) * 0.3;
        }
      }
      if (offsetX !== 0) {
        ctx.translate(offsetX, 0);
      }
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 3;
    ctx.strokeText(this.text, 0, 0);
    ctx.fillStyle = this.color;
    ctx.fillText(this.text, 0, 0);
    ctx.restore();
  }
```

Note: The `state` import already exists at the top of effects.js. Verify it's imported: `import { state } from './state.js';`

- [ ] **Step 3: Run tests to check for regressions**

```bash
npx vitest run 2>&1 | tail -5
```

- [ ] **Step 4: Build and verify**

```bash
node build.js && node --check js/game.js
```

- [ ] **Step 5: Commit**

```bash
git add js/effects.js
git commit -m "feat: add floating text collision avoidance nudge"
```

---

### Task 3: Audio voice limiting

**Files:**
- Modify: `js/audio.js`

**Interfaces:**
- Consumes: calls to each play function
- Produces: `playTone()` checks a max-concurrent-voices cap and disconnects old voices when exceeded

- [ ] **Step 1: Read audio.js**

Read `js/audio.js` fully. Note the `playTone()` function that creates `OscillatorNode` + `GainNode`.

- [ ] **Step 2: Add voice limiting**

Add a module-level array `activeVoices = []` and a `MAX_VOICES = 16` constant. In `playTone()`, after creating the oscillator and gain node, push them to `activeVoices` and set an `onended` handler (or timeout) that removes them:

```javascript
const activeVoices = [];
const MAX_VOICES = 16;

function playTone(freq, duration, type = 'sine', volume = 0.15) {
  // Voice limiting — disconnect oldest voices if at cap
  while (activeVoices.length >= MAX_VOICES) {
    const oldest = activeVoices.shift();
    try {
      oldest.oscillator.disconnect();
      oldest.gain.disconnect();
    } catch (e) { /* already disconnected */ }
  }

  const audioCtx = getAudioContext();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  gain.gain.setValueAtTime(volume, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);

  const entry = { oscillator: osc, gain };
  activeVoices.push(entry);

  osc.onended = () => {
    const idx = activeVoices.indexOf(entry);
    if (idx >= 0) activeVoices.splice(idx, 1);
  };
}
```

- [ ] **Step 3: Verify**

```bash
npx vitest run 2>&1 | tail -5
```

- [ ] **Step 4: Commit**

```bash
git add js/audio.js
git commit -m "feat: add audio voice limiting (max 16 concurrent voices)"
```

---

### Task 4: Boss phase-transition telegraph

**Files:**
- Modify: `js/boss.js`

**Interfaces:**
- Consumes: `Boss` class, `state.screenShake`, `state.flashAlpha`, `state.hitstop`
- Produces: A 1-second `transitioning` phase before the phase-2 enrage state, with screen desaturation, an ink-crack warning glyph, and a warning float text

- [ ] **Step 1: Read boss.js phase transition code**

Read `js/boss.js` lines 129-139. The current transition is instant at 50% HP.

- [ ] **Step 2: Add transitioning phase**

Add a `this.phaseTransitionTimer = 0` field in the Boss constructor. In update(), when HP drops below 50% for the first time, enter `transitioning` state instead of immediately going to phase 2:

```javascript
// In Boss.update(), replace the existing phase-2 trigger:
if (this.hp <= this.maxHp * 0.5 && this.phase === 1 && !this.transitioning) {
  this.transitioning = true;
  this.phaseTransitionTimer = 1.0;
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, '⚠ WARNING', '#ff4444', 1.2, null, 32));
}
if (this.transitioning) {
  this.phaseTransitionTimer -= dt;
  // Reduce boss movement during telegraph
  // After 1 second, enter phase 2
  if (this.phaseTransitionTimer <= 0) {
    this.transitioning = false;
    this.phase = 2;
    state.screenShake = 15;
    state.flashAlpha = 0.8;
    state.hitstop = 0.12;
    state.floatingTexts.push(new FloatingText(W / 2, H / 2, '⚠ PHASE 2: UNLEASHED', '#ff2222', 1.5, null, 36));
    for (let i = 0; i < 40; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        this.x, this.y, Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 8), '#ff4444', rand(0.3, 0.6)
      ));
    }
  }
}
```

- [ ] **Step 3: Add visual telegraph during transition**

In the Boss draw() method, when `this.transitioning` is true, draw a pulsing red ring around the boss and a screen vignette:

```javascript
if (this.transitioning) {
  ctx.save();
  const pulse = Math.sin(Date.now() * 0.008) * 0.3 + 0.7;
  ctx.strokeStyle = `rgba(255,0,0,${0.5 * pulse})`;
  ctx.lineWidth = 3;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.arc(this.x, this.y, this.size * 2.5 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}
```

- [ ] **Step 4: Verify**

```bash
npx vitest run 2>&1 | tail -5
```
Note: There may not be a dedicated boss test file. The existing regression tests should still pass.

- [ ] **Step 5: Commit**

```bash
git add js/boss.js
git commit -m "feat: add 1s phase-transition telegraph windup before boss enrage"
```

---

### Task 5: Build pipeline error handling

**Files:**
- Modify: `build.js`

**Interfaces:**
- Consumes: all source JS files
- Produces: non-zero exit code + descriptive error message on any failure

- [ ] **Step 1: Read build.js**

Read `build.js`. Note the try/catch is missing around both `readFileSync` and `writeFileSync`.

- [ ] **Step 2: Add error handling**

Wrap each file read in try/catch:

```javascript
let content = '';
try {
  content = fs.readFileSync(file, 'utf-8');
} catch (e) {
  console.error(`Build failed: could not read ${file}:`, e.message);
  process.exit(1);
}
```

Wrap the writeFileSync:

```javascript
try {
  fs.writeFileSync(outputPath, result, 'utf-8');
} catch (e) {
  console.error(`Build failed: could not write ${outputPath}:`, e.message);
  process.exit(1);
}
```

- [ ] **Step 3: Verify build still works**

```bash
node build.js && echo "Build OK"
```
Expected: "Build OK" and `js/game.js` is regenerated.

- [ ] **Step 4: Test failure case**

```bash
# Temporarily rename a file to test error handling
mv js/player.js js/player.js.bak && node build.js 2>&1; mv js/player.js.bak js/player.js
```
Expected: Non-zero exit, error message containing "could not read js/player.js"

- [ ] **Step 5: Commit**

```bash
git add build.js
git commit -m "fix: add error handling to build script"
```

---

## Self-Review Checklist

1. **Spec coverage:**
   - Ability cooldown radials → Task 1 ✓
   - Floating text collision → Task 2 ✓
   - Audio voice limiting → Task 3 ✓
   - Boss telegraph → Task 4 ✓
   - Build error handling → Task 5 ✓
   - (HUD overlap fix: not needed per audit — HUD is DOM-based, no canvas text issue)
   - (Enemy silhouettes: not needed per audit — already 16+ differentiated types)

2. **Placeholder scan:** No TBD, TODO, or vague patterns found.

3. **Type consistency:** All method names (`playTone`, `updateHUD`, `FloatingText.draw`, etc.) match existing definitions in the codebase.
