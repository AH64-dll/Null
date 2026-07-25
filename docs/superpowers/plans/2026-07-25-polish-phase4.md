# Phase 4: Accessibility Features

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add colorblind mode, key remapping, and text scale options to make the game more accessible.

**Architecture:** All settings stored in `state` object and persisted to `localStorage`. Start screen UI elements added to `index.html` with CSS styling. Colorblind mode applies a CSS filter to the canvas. Key remapping stores bindings in a `state.keyBindings` map and reads from it during input handling. Text scale applies a `fontSize` multiplier in all canvas text operations.

**Tech Stack:** Vanilla JS (ES modules), Canvas2D, CSS, localStorage.

## Global Constraints

- All settings persisted in `localStorage('nz_settings')`
- Start screen settings panel in `index.html` with matching CSS in `css/style.css`
- Settings must be accessible before starting a game (start screen) and saved immediately
- `state.accessibilityMode` already exists for reduce-motion — extend, don't break it
- Tests must still pass (203/212 pass, 9 pre-existing failures)
- `node build.js && node --check js/game.js` must pass

---

### Task 1: Colorblind mode with CSS filter

**Files:**
- Modify: `index.html`
- Modify: `css/style.css`
- Modify: `js/main.js` (settings load/save)

**Interfaces:**
- Consumes: start screen HTML, `state` object
- Produces: Colorblind dropdown (Off / Protanopia / Deuteranopia / Tritanopia), CSS filter on canvas element

- [ ] **Step 1: Read current state persistence and start screen**

Read `index.html` lines 140-175 (start screen settings area where the accessibility checkbox lives). Read `js/main.js` lines 115-130 (settings init from localStorage) and the existing accessibility checkbox handler.

- [ ] **Step 2: Add colorblind setting to index.html**

Near the existing accessibility checkbox, add:
```html
<label>
  Colorblind mode:
  <select id="colorblind-mode">
    <option value="none">Off</option>
    <option value="protanopia">Protanopia (red-blind)</option>
    <option value="deuteranopia">Deuteranopia (green-blind)</option>
    <option value="tritanopia">Tritanopia (blue-blind)</option>
  </select>
</label>
```

- [ ] **Step 3: Add corresponding CSS for colorblind filters**

In `css/style.css`, add:
```css
.colorblind-protanopia canvas { filter: url("data:image/svg+xml,..."); }
```

Use simple CSS filter approach instead of SVG — just use `filter` property with known values:

```css
#gameCanvas.colorblind-protanopia { filter: url('#cb-protanopia'); }
#gameCanvas.colorblind-deuteranopia { filter: url('#cb-deuteranopia'); }
#gameCanvas.colorblind-tritanopia { filter: url('#cb-tritanopia'); }
```

Add SVG filters to `index.html` (hidden, inside a `<svg>` element at the bottom of `<body>`):

```html
<svg style="position:absolute;width:0;height:0;overflow:hidden;">
  <filter id="cb-protanopia">
    <feColorMatrix type="matrix" values="0.567,0.433,0,0,0 0.558,0.442,0,0,0 0,0.242,0.758,0,0 0,0,0,1,0"/>
  </filter>
  <filter id="cb-deuteranopia">
    <feColorMatrix type="matrix" values="0.625,0.375,0,0,0 0.7,0.3,0,0,0 0,0.3,0.7,0,0 0,0,0,1,0"/>
  </filter>
  <filter id="cb-tritanopia">
    <feColorMatrix type="matrix" values="0.95,0.05,0,0,0 0,0.433,0.567,0,0 0,0.475,0.525,0,0 0,0,0,1,0"/>
  </filter>
</svg>
```

- [ ] **Step 4: Load/save colorblind setting in main.js**

In `js/main.js`, find the settings init code. Add:
```javascript
const cbSelect = document.getElementById('colorblind-mode');
// Load saved value
const savedCb = localStorage.getItem('nz_colorblind') || 'none';
cbSelect.value = savedCb;
cbSelect.addEventListener('change', () => {
  localStorage.setItem('nz_colorblind', cbSelect.value);
  applyColorblindFilter(cbSelect.value);
});
```

Add a helper function:
```javascript
function applyColorblindFilter(mode) {
  const canvas = document.getElementById('gameCanvas');
  canvas.className = mode !== 'none' ? `colorblind-${mode}` : '';
}
```

Call `applyColorblindFilter(savedCb)` on init.

- [ ] **Step 5: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 6: Commit**

```bash
git add -A index.html css/style.css js/main.js
git commit -m "feat: add colorblind mode (protanopia/deuteranopia/tritanopia filters)"
```

---

### Task 2: Key remapping system

**Files:**
- Modify: `index.html` (settings UI for key binds)
- Modify: `css/style.css` (key bind UI styling)
- Modify: `js/main.js` (read key bindings instead of hardcoded keys)
- Create: `data/keys.js` (default key bindings definition)

**Interfaces:**
- Consumes: start screen HTML, keyboard event handling in main.js
- Produces: `state.keyBindings` map, settings UI for remapping, localStorage persistence

- [ ] **Step 1: Create `data/keys.js`**

```javascript
export const DEFAULT_KEYS = {
  moveUp: ['w', 'arrowup'],
  moveDown: ['s', 'arrowdown'],
  moveLeft: ['a', 'arrowleft'],
  moveRight: ['d', 'arrowright'],
  gun: ['mouse1'],
  sword: ['mouse2'],
  dash: [' '],
  swapOperator: ['q'],
  overflow: ['shift'],
  infinityBurst: ['e'],
};

export const KEY_LABELS = {
  moveUp: 'Move Up',
  moveDown: 'Move Down',
  moveLeft: 'Move Left',
  moveRight: 'Move Right',
  gun: 'Shoot (Gun)',
  sword: 'Attack (Sword)',
  dash: 'Dash',
  swapOperator: 'Swap Operator',
  overflow: 'Overflow',
  infinityBurst: 'Infinity Burst',
};
```

- [ ] **Step 2: Build settings UI in index.html**

Add a "Remap Keys" section to the start screen settings area (near the accessibility checkbox):

```html
<div id="key-bindings-panel" style="display:none;">
  <h3>Key Bindings <button id="reset-keys-btn">Reset to Defaults</button></h3>
  <div id="key-bindings-list"></div>
</div>
<button id="show-key-bindings">Remap Keys</button>
```

The key bindings list will be populated dynamically by JavaScript.

- [ ] **Step 3: Add key binding JavaScript in main.js**

Add key binding management code. In the init section:

```javascript
// Load key bindings
let keyBindings = JSON.parse(localStorage.getItem('nz_keys'));
if (!keyBindings) {
  keyBindings = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    keyBindings[action] = [...keys];
  }
}
```

Add a function to build the key bindings UI:
```javascript
function buildKeyBindingsUI() {
  const list = document.getElementById('key-bindings-list');
  list.innerHTML = '';
  for (const [action, keys] of Object.entries(keyBindings)) {
    const label = KEY_LABELS[action] || action;
    const row = document.createElement('div');
    row.className = 'key-binding-row';
    row.innerHTML = `<span>${label}</span>`;
    const keysContainer = document.createElement('div');
    keysContainer.className = 'key-binding-keys';
    keys.forEach((key, idx) => {
      const btn = document.createElement('button');
      btn.className = 'key-binding-btn';
      btn.textContent = key;
      btn.dataset.action = action;
      btn.dataset.idx = idx;
      btn.addEventListener('click', startKeyCapture);
      keysContainer.appendChild(btn);
    });
    row.appendChild(keysContainer);
    list.appendChild(row);
  }
}
```

Add key capture function:
```javascript
function startKeyCapture(e) {
  const btn = e.target;
  const action = btn.dataset.action;
  const idx = parseInt(btn.dataset.idx);
  btn.textContent = 'Press a key...';
  btn.classList.add('capturing');

  const handler = (ev) => {
    ev.preventDefault();
    const key = ev.key ? ev.key.toLowerCase() : '';
    btn.textContent = key || 'mouse' + ev.button;
    btn.classList.remove('capturing');
    keyBindings[action][idx] = key;
    localStorage.setItem('nz_keys', JSON.stringify(keyBindings));
    document.removeEventListener('keydown', handler);
    document.removeEventListener('mousedown', handler);
  };
  document.addEventListener('keydown', handler);
  document.addEventListener('mousedown', handler);
}
```

Add show/hide toggle:
```javascript
document.getElementById('show-key-bindings').addEventListener('click', () => {
  const panel = document.getElementById('key-bindings-panel');
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  buildKeyBindingsUI();
});

document.getElementById('reset-keys-btn').addEventListener('click', () => {
  keyBindings = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    keyBindings[action] = [...keys];
  }
  localStorage.setItem('nz_keys', JSON.stringify(keyBindings));
  buildKeyBindingsUI();
});
```

- [ ] **Step 4: Modify input handling to use keyBindings**

Change the `keydown`/`keyup` event handlers in `js/main.js` to check `keyBindings` instead of hardcoded values:

```javascript
// Instead of:
// if (e.key === ' ') player.dash();

// Use a lookup approach:
const key = e.key.toLowerCase();
// Check all actions for this key
for (const [action, keys] of Object.entries(keyBindings)) {
  if (keys.includes(key)) {
    handleAction(action);
    return;
  }
}
```

But this needs to keep the existing `window.keys` tracking for WASD movement. The cleanest approach:

Keep `window.keys` set for arrow keys (movement). For action keys (space, q, shift, e, mouse buttons), dispatch via keyBindings map:

```javascript
// In keydown handler:
window.keys[e.key.toLowerCase()] = true;

// Check action bindings
const action = findActionForKey(e.key.toLowerCase());
if (action) {
  e.preventDefault();
  handleAction(action);
}
```

Add helper:
```javascript
function findActionForKey(key) {
  for (const [action, keys] of Object.entries(keyBindings)) {
    if (keys.includes(key)) return action;
  }
  return null;
}

function handleAction(action) {
  if (!state.player || !state.gameRunning || state.gameOver) return;
  switch (action) {
    case 'dash': state.player.dash(); break;
    case 'swapOperator': state.player.swapOperator(); break;
    case 'overflow': state.player.activateOverflow(); break;
    case 'infinityBurst': state.player.activateInfinityBurst(); break;
    case 'gun': /* handled in mouse handler */ break;
    case 'sword': /* handled in mouse handler */ break;
  }
}
```

For mouse buttons, modify the `mousedown` handler:
```javascript
const btnKey = 'mouse' + (e.button + 1);
if (keyBindings.gun && keyBindings.gun.includes(btnKey)) { player.shootGun(angle); }
if (keyBindings.sword && keyBindings.sword.includes(btnKey)) { player.attackSword(angle); }
```

- [ ] **Step 5: Add CSS for key binding UI**

```css
.key-binding-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 0;
  font-size: 14px;
}
.key-binding-keys { display: flex; gap: 4px; }
.key-binding-btn {
  min-width: 60px;
  padding: 4px 8px;
  border: 1px solid #333;
  background: #fff;
  cursor: pointer;
  font-family: 'Times New Roman', serif;
  font-size: 13px;
}
.key-binding-btn.capturing {
  background: #ffd700;
  border-color: #000;
}
#key-bindings-panel {
  border: 1px solid #999;
  padding: 12px;
  margin: 8px 0;
  max-height: 300px;
  overflow-y: auto;
}
#key-bindings-panel h3 { margin: 0 0 8px 0; font-size: 16px; }
#reset-keys-btn { font-size: 12px; margin-left: 8px; }
```

- [ ] **Step 6: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 7: Commit**

```bash
git add -A data/keys.js index.html css/style.css js/main.js
git commit -m "feat: add key remapping system with settings UI"
```

---

### Task 3: Text scale option

**Files:**
- Modify: `index.html`
- Modify: `css/style.css`
- Modify: `js/main.js` (store and apply text scale)

**Interfaces:**
- Consumes: start screen HTML, canvas context
- Produces: `state.textScale` multiplier (1.0, 1.25, 1.5), applied to `ctx.font` in all text rendering

- [ ] **Step 1: Add text scale selector to index.html**

```html
<label>
  Text size:
  <select id="text-scale">
    <option value="1">Normal</option>
    <option value="1.25">Large</option>
    <option value="1.5">Extra Large</option>
  </select>
</label>
```

- [ ] **Step 2: Load/save text scale in main.js**

```javascript
const tsSelect = document.getElementById('text-scale');
const savedTs = localStorage.getItem('nz_textScale') || '1';
tsSelect.value = savedTs;
state.textScale = parseFloat(savedTs);
tsSelect.addEventListener('change', () => {
  state.textScale = parseFloat(tsSelect.value);
  localStorage.setItem('nz_textScale', tsSelect.value);
});
```

- [ ] **Step 3: Apply textScale in all canvas text rendering**

The challenge is that `ctx.font` is set in many places across `js/effects.js`, `js/enemy.js`, `js/boss.js`, `js/ui.js`, `js/player.js`, and `js/main.js`. The simplest approach: create a utility function that wraps font size setting.

In `js/utils.js`, add:
```javascript
import { state } from './state.js';
export function setFontSize(ctx, size, style = 'bold') {
  ctx.font = `${style} ${size * (state.textScale || 1)}px Times New Roman`;
}
```

But this requires importing utils.js into state.js (circular). Simpler: just multiply font sizes by `state.textScale || 1` where they're set.

However, modifying every `ctx.font` across the codebase is tedious. A pragmatic approach:

Create a patch function that wraps `ctx.font` assignment. In `js/main.js`, add a helper:
```javascript
export function scaledFont(size, style = 'bold') {
  return `${style} ${size * (state.textScale || 1)}px Times New Roman`;
}
```

Then update the most important text rendering locations:
- `js/ui.js`: All HUD text (HP bar labels, score, wave, combo, skill texts)
- `js/effects.js`: `FloatingText.draw()`
- `js/enemy.js`: Display number drawing
- `js/boss.js`: Boss info text
- `js/main.js`: Game over screen, rest text, floating messages

For each, find the `ctx.font = ...` line and multiply the pixel size by `state.textScale || 1`.

Search for `ctx.font` across all js files:
```bash
grep -rn "ctx.font" js/ data/
```

Then for each match, change e.g.:
```javascript
ctx.font = 'bold 14px Times New Roman';
```
to:
```javascript
ctx.font = `bold ${14 * (state.textScale || 1)}px Times New Roman`;
```

- [ ] **Step 4: Run tests and build**

```bash
npx vitest run 2>&1 | tail -5
node build.js && node --check js/game.js
```

- [ ] **Step 5: Commit**

```bash
git add -A index.html css/style.css js/main.js js/ui.js js/effects.js js/enemy.js js/boss.js
git commit -m "feat: add text scale option (1x/1.25x/1.5x)"
```

---

## Self-Review

1. **Spec coverage:**
   - Colorblind mode → Task 1 ✓
   - Key remapping → Task 2 ✓
   - Text scale → Task 3 ✓
2. **Placeholder scan:** No TBD, TODO, or vague patterns.
3. **Type consistency:** All property names (`keyBindings`, `textScale`, `nz_colorblind`, `nz_keys`, `nz_textScale`) are consistent.
