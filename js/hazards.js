import { W, H } from './canvas.js';
import { rand, randInt, clamp, rng } from './utils.js';
import { Particle, FloatingText } from './effects.js';
import { state } from './state.js';

// ----- Collapsing Pillars (waves 5-9) -----
function updatePillars(dt) {
  state._pillarTimer -= dt;
  if (state._pillarTimer <= 0) {
    state._pillarTimer = 3.5 + rand(0, 1.5);
    const px = rand(80, W - 80);
    const py = rand(80, H - 80);
    state.pillarZones.push({ x: px, y: py, radius: 45, warning: 0.8, life: 1.5, phase: 'warning' });
    for (let i = 0; i < 6; i++) {
      state.particles.push(new Particle(
        px + rand(-30, 30), py + rand(-30, 30),
        rand(-1, 1), rand(-2, -0.5),
        rand(3, 6), 'rgba(0,0,0,0.08)', rand(0.6, 1.0)
      ));
    }
  }
  for (const z of state.pillarZones) {
    if (z.phase === 'warning') {
      z.warning -= dt;
      if (z.warning <= 0) {
        z.phase = 'collapse';
        z.life = 0.3;
        state.screenShake = Math.max(state.screenShake || 0, 3);
        for (let i = 0; i < 15; i++) {
          state.particles.push(new Particle(
            z.x + rand(-z.radius, z.radius), z.y + rand(-z.radius, z.radius),
            rand(-3, 3), rand(-4, -1),
            rand(4, 10), '#333', rand(0.3, 0.6)
          ));
        }
        if (state.player && Math.hypot(state.player.x - z.x, state.player.y - z.y) < z.radius) {
          state.player.takeDamage(8 + state.wave * 0.5, 'pillar');
        }
      }
    } else {
      z.life -= dt;
    }
  }
  state.pillarZones = state.pillarZones.filter(z => z.phase !== 'collapse' || z.life > 0);
}

function drawPillars(ctx) {
  for (const z of state.pillarZones) {
    if (z.phase === 'warning') {
      // Task D: readable telegraph — pulsing dashed ring, growing fill and a
      // countdown arc that closes as the collapse approaches.
      const progress = clamp(1 - z.warning / 0.8, 0, 1);
      const pulse = Math.sin(Date.now() * 0.008) * 0.3 + 0.7;
      ctx.strokeStyle = `rgba(0,0,0,${0.22 * pulse})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(0,0,0,${0.03 + progress * 0.07})`;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * 0.5 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
      // U5: countdown numeral (ceil of the seconds left in the warning) in
      // the zone center — augments the fill, never replaces it.
      ctx.fillStyle = '#222';
      ctx.font = `bold ${15 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.ceil(z.warning)), z.x, z.y);
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.05)';
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * 0.6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

// ----- Binary Grid (waves 10-14) -----
const GRID_COLS = 8;
const GRID_ROWS = 6;
const CELL_W = W / GRID_COLS;
const CELL_H = H / GRID_ROWS;

function updateBinaryGrid(dt) {
  state._gridTimer -= dt;
  if (state._gridTimer <= 0) {
    state._gridTimer = 2.0 + rand(0, 0.5);
    state.gridState = state.gridState.map(() => rng() < 0.4);
  }
  if (state.gridState.length === 0) {
    state.gridState = Array(GRID_COLS * GRID_ROWS).fill(false);
  }
  if (state.player) {
    const col = clamp(Math.floor(state.player.x / CELL_W), 0, GRID_COLS - 1);
    const row = clamp(Math.floor(state.player.y / CELL_H), 0, GRID_ROWS - 1);
    const idx = row * GRID_COLS + col;
    if (idx < state.gridState.length && state.gridState[idx]) {
      state.player.takeDamage(2 * dt, 'binaryGrid');
      for (let i = 0; i < 1; i++) {
        state.particles.push(new Particle(
          state.player.x + rand(-6, 6), state.player.y + rand(-6, 6),
          rand(-0.5, 0.5), rand(-1, -0.3),
          rand(1, 3), 'rgba(80,80,80,0.2)', rand(0.2, 0.4)
        ));
      }
    }
  }
}

function drawBinaryGrid(ctx) {
  if (state.gridState.length === 0) return;
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const idx = r * GRID_COLS + c;
      if (idx < state.gridState.length && state.gridState[idx]) {
        // Task D: kill cells were practically invisible at 0.02 alpha — bump
        // to a readable pulsing fill so the grid reads as danger before it
        // deals damage.
        const pulse = Math.sin(Date.now() * 0.003 + c + r) * 0.3 + 0.7;
        ctx.fillStyle = `rgba(0,0,0,${0.1 * pulse})`;
        ctx.fillRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
        ctx.strokeStyle = `rgba(0,0,0,${0.18 * pulse})`;
        ctx.lineWidth = 1;
        ctx.strokeRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.015)';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
      }
    }
  }
  // U5: countdown numeral (ceil of the seconds until the grid rerolls) at
  // the arena center — tells the player how long the current layout lasts.
  const gridRemain = state._gridTimer || 0;
  if (gridRemain > 0) {
    ctx.fillStyle = '#222';
    ctx.font = `bold ${16 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.ceil(gridRemain)), W / 2, H / 2);
  }
}

// ----- Gravity Wells (waves 15-19) -----
const GRAVITY_WELL_WARNING = 1.0; // seconds of telegraph before pull/damage

function updateGravityWells(dt) {
  state._gravityTimer -= dt;
  if (state._gravityTimer <= 0) {
    // gravityWells theorem: wells spawn every 1.5-2.5s instead of 5-7s.
    // state.theorems is Task-B-declared (undefined until then — treat as
    // empty); still rand()-driven so seeded runs stay deterministic.
    const fast = (state.theorems || []).includes('gravityWells');
    state._gravityTimer = fast ? 1.5 + rand(0, 1) : 5.0 + rand(0, 2);
    const gx = rand(120, W - 120);
    const gy = rand(120, H - 120);
    state.gravityWells.push({
      x: gx, y: gy, radius: 80, life: 4.0, strength: 60 + rand(0, 30),
      phase: 'warning', warning: GRAVITY_WELL_WARNING
    });
    state.floatingTexts.push(new FloatingText(gx, gy - 20, '⟳', '#888', 1.0, null, 18));
  }
  if (state.player) {
    for (const w of state.gravityWells) {
      // Task D: visible warning phase before the well activates — no pull and
      // no damage while the telegraph ring is up.
      if (w.phase === 'warning') {
        w.warning -= dt;
        if (w.warning <= 0) w.phase = 'active';
        continue;
      }
      const d = Math.hypot(state.player.x - w.x, state.player.y - w.y);
      if (d < w.radius && d > 0) {
        const pull = (1 - d / w.radius) * w.strength * dt;
        state.player.x += ((w.x - state.player.x) / d) * pull;
        state.player.y += ((w.y - state.player.y) / d) * pull;
        if (d < 20) {
          state.player.takeDamage(4 * dt, 'shardField');
        }
      }
    }
  }
  state.gravityWells = state.gravityWells.filter(w => {
    w.life -= dt;
    return w.life > 0;
  });
}

function drawGravityWells(ctx) {
  for (const w of state.gravityWells) {
    const pulse = Math.sin(Date.now() * 0.004) * 0.5 + 0.5;
    if (w.phase === 'warning') {
      // Task D: warning telegraph — bold dashed ring + countdown arc.
      const progress = clamp(1 - w.warning / GRAVITY_WELL_WARNING, 0, 1);
      ctx.strokeStyle = `rgba(0,0,0,${0.25 + pulse * 0.1})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius * (0.7 + progress * 0.3), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(0,0,0,${0.03 + progress * 0.05})`;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
      continue;
    }
    for (let i = 0; i < 3; i++) {
      const r = w.radius * (0.3 + i * 0.25 + pulse * 0.1);
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + (1 - i * 0.3) * 0.03})`;
      ctx.lineWidth = 0.5 + i * 0.3;
      ctx.setLineDash([i + 2, i + 3]);
      ctx.beginPath();
      ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
}

// ----- Arena Contraction (waves 20-24, permanent as UNDEFINED BLEED ≥ 80) -----
function updateArenaContraction(dt) {
  state._arenaTimer -= dt;
  if (state._arenaTimer <= 0) {
    state._arenaTimer = 8.0 + rand(0, 2);
    if (state.permanentShrink === true) {
      // UNDEFINED BLEED (wave ≥ 80): the arena never expands back — each
      // timer cycle re-contracts with a fresh margin, forever. state key
      // declared by Task D, set by Task E at wave 80.
      state._arenaPhase = 'contracted';
      state._arenaMargin = rand(80, 150);
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '◌ CONTRACTING', '#777', 1.5, null, 18));
    } else {
      state._arenaPhase = state._arenaPhase === 'contracted' ? 'expanding' : 'contracted';
      if (state._arenaPhase === 'contracted') {
        state._arenaMargin = rand(80, 150);
        state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '◌ CONTRACTING', '#777', 1.5, null, 18));
      } else {
        state._arenaMargin = 0;
        state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '◌ EXPANDING', '#777', 1.5, null, 18));
      }
    }
  }
  const margin = state._arenaMargin || 0;
  // accessibilityMode: the boundary stays visible as a telegraph, but it
  // never shoves or chips the player (same mitigation as camera shake/zoom).
  if (margin > 0 && state.player && state.accessibilityMode !== true) {
    const clamped = (v, minV, maxV) => Math.max(minV, Math.min(maxV, v));
    const px = clamped(state.player.x, margin, W - margin);
    const py = clamped(state.player.y, margin, H - margin);
    if (px !== state.player.x || py !== state.player.y) {
      state.player.takeDamage(5 * dt, 'arena');
      state.player.x = px;
      state.player.y = py;
    }
  }
}

function drawArenaContraction(ctx) {
  const margin = state._arenaMargin || 0;
  if (margin > 0) {
    const pulse = Math.sin(Date.now() * 0.005) * 2;
    ctx.strokeStyle = `rgba(0,0,0,${0.04 + Math.sin(Date.now() * 0.003) * 0.02})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.strokeRect(margin + pulse, margin + pulse, W - margin * 2 - pulse * 2, H - margin * 2 - pulse * 2);
    ctx.setLineDash([]);
    // Dark overlay outside boundary
    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, 0, W, margin * 0.5);
    ctx.fillRect(0, H - margin * 0.5, W, margin * 0.5);
    ctx.fillRect(0, 0, margin * 0.5, H);
    ctx.fillRect(W - margin * 0.5, 0, margin * 0.5, H);
  }
  // U5: countdown numeral (ceil of the seconds until the next contract/
  // expand flip) at the arena center — the shrink telegraph as a digit.
  const arenaRemain = state._arenaTimer || 0;
  if (arenaRemain > 0) {
    ctx.fillStyle = '#444';
    ctx.font = `bold ${20 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.ceil(arenaRemain)), W / 2, H / 2);
  }
}

// ----- Main hazard dispatcher -----
export function initHazards() {
  state.pillarZones = [];
  state.gridState = [];
  state.gravityWells = [];
  state._pillarTimer = 2;
  state._gridTimer = 2;
  state._gravityTimer = 3;
  state._arenaTimer = 6;
  state._arenaPhase = 'expanding';
  state._arenaMargin = 0;
}

export function updateHazards(dt) {
  const wave = state.wave;
  // UNDEFINED BLEED: permanentShrink (Task D key, set at wave ≥ 80 by Task E)
  // keeps the arena-contraction cycle running regardless of the banded wave
  // windows — it is no longer banded.
  const bleeding = state.permanentShrink === true;
  if (wave >= 5 && wave <= 9) updatePillars(dt);
  if (wave >= 10 && wave <= 14) updateBinaryGrid(dt);
  if (wave >= 15 && wave <= 19) updateGravityWells(dt);
  if (wave >= 20 && wave <= 24) updateArenaContraction(dt);
  if (wave >= 25) {
    updatePillars(dt);
    updateBinaryGrid(dt);
    updateGravityWells(dt);
    updateArenaContraction(dt);
  } else if (bleeding) {
    updateArenaContraction(dt);
  }
}

export function drawHazards(ctx) {
  const wave = state.wave;
  const bleeding = state.permanentShrink === true;
  if (wave >= 5 && wave <= 9) drawPillars(ctx);
  if (wave >= 10 && wave <= 14) drawBinaryGrid(ctx);
  if (wave >= 15 && wave <= 19) drawGravityWells(ctx);
  if (wave >= 20 && wave <= 24) drawArenaContraction(ctx);
  if (wave >= 25) {
    drawPillars(ctx);
    drawBinaryGrid(ctx);
    drawGravityWells(ctx);
    drawArenaContraction(ctx);
  } else if (bleeding) {
    drawArenaContraction(ctx);
  }
}
