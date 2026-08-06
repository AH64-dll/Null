import { ctx, W, H } from './canvas.js';
import { rand, randInt, clamp, rng, dist } from './utils.js';
import { MATH_SYMBOLS } from '../data/enemies.js';
import { state } from './state.js';

export class Particle {
  constructor(x, y, vx, vy, size, color, life) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.size = size; this.color = color;
    this.life = life; this.maxLife = life; this.alive = true;
  }
  update(dt) {
    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.vx *= Math.pow(0.97, dt * 60); this.vy *= Math.pow(0.97, dt * 60);
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = this.life / this.maxLife;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x - this.size / 2, this.y - this.size / 2, this.size, this.size);
    ctx.globalAlpha = 1;
  }
}

export class DigitGlyph {
  constructor(x, y, digit, size, color, life) {
    this.x = x; this.y = y;
    this.digit = String(digit);
    this.size = size || 24; this.color = color || '#222';
    this.life = life || 1.2; this.maxLife = this.life; this.alive = true;
    this.vx = rand(-1, 1); this.vy = rand(-3, -1);
    this.rotation = rand(-0.3, 0.3); this.rotSpeed = rand(-3, 3);
    this.gravity = 0.05;
  }
  update(dt) {
    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.vy += this.gravity * dt * 60;
    this.rotation += this.rotSpeed * dt;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.font = `bold ${this.size * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(this.digit, 0, 0);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// Hard budget mirror of main.js's PARTICLE_CAP (keep in sync). Named differently
// clips its glyph count against the live particle array so kill bursts can
// never blow the pool past the cap.
const PARTICLE_CAP_MIRROR = 800;

export class NumberCascade {
  // P1 kill cascade: `count` DigitGlyph-style number glyphs burst from the
  // kill point, each showing the full value. The FIRST glyph is largest and
  // holds position for 0.06s before releasing. Consumed by Task B on kill.
  constructor(x, y, value, color) {
    this.x = x; this.y = y;
    this.value = value;
    this.color = color || '#222';
    this.alive = true;
    let count = clamp(Math.floor(value / 8), 3, 14);
    if (state.accessibilityMode) count = Math.max(1, Math.floor(count * 0.4));
    const budget = Math.max(0, PARTICLE_CAP_MIRROR - state.particles.length);
    count = Math.max(1, Math.min(count, budget));
    this.glyphs = [];
    for (let i = 0; i < count; i++) {
      const isFirst = i === 0;
      const vy = isFirst ? -1 : -rand(2, 6);
      const vx = (rng() < 0.5 ? -1 : 1) * rand(0.5, 2);
      const life = rand(0.5, 0.9);
      this.glyphs.push({
        x, y,
        vx, vy,
        size: 24 * (isFirst ? 1.3 : rand(0.6, 1.3)),
        rotation: rand(-0.3, 0.3),
        rotSpeed: rand(-0.3, 0.3),
        gravity: 0.02,
        life, maxLife: life,
        hold: isFirst ? 0.06 : 0,
      });
    }
  }
  update(dt) {
    let any = false;
    for (const g of this.glyphs) {
      if (g.life <= 0) continue;
      any = true;
      if (g.hold > 0) {
        g.hold -= dt;
      } else {
        g.x += g.vx * dt * 60;
        g.y += g.vy * dt * 60;
        g.vy += g.gravity * dt * 60;
        g.size *= Math.pow(0.95, dt * 60);
        g.rotation += g.rotSpeed * dt;
      }
      g.life -= dt;
    }
    if (!any) this.alive = false;
  }
  draw(ctxOverride) {
    const g = ctxOverride || ctx;
    for (const glyph of this.glyphs) {
      const alpha = clamp(glyph.life / glyph.maxLife, 0, 1);
      g.save();
      g.translate(glyph.x, glyph.y);
      g.rotate(glyph.rotation);
      g.globalAlpha = alpha;
      g.fillStyle = this.color;
      g.font = `bold ${glyph.size * (state.textScale || 1)}px "Times New Roman", serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(this.value), 0, 0);
      g.restore();
      g.globalAlpha = 1;
    }
  }
}

export class AbsorbParticle {
  constructor(x, y, target) {
    this.x = x; this.y = y; this.target = target;
    this.size = rand(2, 5);
    this.life = rand(0.4, 0.8); this.maxLife = this.life; this.alive = true;
    this.color = ['#222', '#444', '#666'][randInt(0, 2)];
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    const dx = this.target.x - this.x;
    const dy = this.target.y - this.y;
    const d = Math.hypot(dx, dy);
    if (d > 1) {
      const speed = rand(4, 8);
      // Add perpendicular spiral component
      const perpX = -dy / d;
      const perpY = dx / d;
      const spiralStr = Math.min(d * 0.08, 3);
      this.x += ((dx / d) * speed + perpX * spiralStr) * dt * 60;
      this.y += ((dy / d) * speed + perpY * spiralStr) * dt * 60;
    }
    this.size *= 0.97;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x - this.size / 2, this.y - this.size / 2, this.size, this.size);
    ctx.globalAlpha = 1;
  }
}

export class SlashTrail {
  // Animated sweep: the crescent traces its arc (center `angle`, sweep `arc`)
  // from one edge to the other over `duration`, fading out. `opts.reverse`
  // mirrors the sweep around the arc center (used for the step-2 whip-back:
  // the trail starts at the far edge and sweeps back down).
  constructor(x, y, angle, radius, arc, color, duration, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.radius = radius;
    this.arc = arc;
    this.color = color || '#00e5ff';
    this.life = duration || 0.35;
    this.maxLife = this.life;
    this.alive = true;
    this.reverse = !!opts.reverse;
    this.startAngle = this.reverse ? angle + arc / 2 : angle - arc / 2;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const progress = clamp(1 - this.life / this.maxLife, 0, 1);
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    const endAngle = this.reverse
      ? this.startAngle - this.arc * progress
      : this.startAngle + this.arc * progress;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.globalAlpha = alpha;
    // Outer glow
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, this.startAngle, endAngle);
    ctx.lineWidth = 14 * alpha + 2;
    ctx.strokeStyle = this.color;
    ctx.shadowBlur = 18;
    ctx.shadowColor = this.color;
    ctx.globalAlpha = alpha * 0.35;
    ctx.stroke();
    // Inner core
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, this.startAngle, endAngle);
    ctx.lineWidth = 3 * alpha;
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = alpha * 0.8;
    ctx.shadowBlur = 0;
    ctx.stroke();
    // Blade tip riding the sweep
    if (progress > 0.02) {
      const tx = Math.cos(endAngle) * this.radius;
      const ty = Math.sin(endAngle) * this.radius;
      ctx.beginPath();
      ctx.arc(tx, ty, 2.5 + 4 * alpha, 0, Math.PI * 2);
      ctx.fillStyle = this.color;
      ctx.globalAlpha = alpha;
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

export class HitSpark {
  // Damage-scaled impact burst: bigger, brighter, faster with more damage.
  constructor(x, y, dmg, color, scale) {
    this.x = x; this.y = y;
    this.color = color || '#00e5ff';
    this.scale = scale || 1;
    this.life = 0.25; this.maxLife = 0.25; this.alive = true;
    const size = (5 + Math.min(dmg, 60) * 0.12) * this.scale;
    const count = Math.min(6 + Math.floor(dmg / 10), 10);
    const speed = (50 + Math.min(dmg * 2.5, 140)) * this.scale;
    this.parts = [];
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(0.5, 1) * speed;
      this.parts.push({
        x, y,
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        sz: rand(1.5, size),
        c: rng() < 0.5 ? this.color : '#fff',
      });
    }
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    for (const p of this.parts) {
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      p.vx *= Math.pow(0.94, dt * 60);
      p.vy *= Math.pow(0.94, dt * 60);
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const p of this.parts) {
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x - p.sz / 2, p.y - p.sz / 2, p.sz, p.sz);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

export class LaserTracer {
  constructor(x1, y1, x2, y2, color, width) {
    this.x1 = x1; this.y1 = y1; this.x2 = x2; this.y2 = y2;
    this.color = color || '#00e5ff';
    this.width = width || 4;
    this.life = 0.15; this.maxLife = 0.15; this.alive = true;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    // Outer glow
    ctx.beginPath();
    ctx.moveTo(this.x1, this.y1);
    ctx.lineTo(this.x2, this.y2);
    ctx.lineWidth = (this.width + 4) * alpha;
    ctx.strokeStyle = this.color;
    ctx.shadowBlur = 12;
    ctx.shadowColor = this.color;
    ctx.globalAlpha = alpha * 0.3;
    ctx.stroke();
    // Inner core
    ctx.beginPath();
    ctx.moveTo(this.x1, this.y1);
    ctx.lineTo(this.x2, this.y2);
    ctx.lineWidth = Math.max(1, this.width * 0.4 * alpha);
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = alpha * 0.9;
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

export class FloatingText {
  constructor(x, y, text, color, life, target, size, isCrit) {
    this.x = x; this.y = y; this.text = text;
    this.color = color || '#fff'; this.life = life || 0.6; this.maxLife = this.life;
    this.alive = true; this.target = target;
    this.size = size || 18;
    this.isCrit = isCrit || false;
    this.vy = isCrit ? -3.5 : -2;
    this.scale = isCrit ? 1.5 : 1.0;
    this._slot = 0;
    this._offsetX = 0;
    if (state && state.floatingTexts) {
      const SLOT_STAGGER = 12;
      const MAX_SLOTS = 6;
      const CLUSTER_RADIUS = 40;
      // Only the most recent texts matter for staggering — scan the tail so
      // slot assignment stays O(1) even with hundreds of live texts.
      const recent = state.floatingTexts.length > 24 ? state.floatingTexts.slice(-24) : state.floatingTexts;
      const taken = new Set();
      for (const other of recent) {
        if (!other.alive || typeof other._slot !== 'number') continue;
        if (Math.abs(other.x - x) > CLUSTER_RADIUS || Math.abs(other.y - y) > CLUSTER_RADIUS) continue;
        taken.add(other._slot);
      }
      let slot = 0;
      while (taken.has(slot) && slot < MAX_SLOTS - 1) slot++;
      this._slot = slot;
      const side = slot % 2 === 0 ? 1 : -1;
      this._offsetX = side * ((slot + 1) >> 1) * SLOT_STAGGER;
    }
  }
  update(dt) {
    if (this.target) {
      // Bounded pull toward the target: ~60px/s constant drift instead of the
      // old 8%-of-remaining-distance-per-frame exponential, which streaked
      // texts across the whole screen. Text now fades near the corpse.
      const dx = this.target.x - this.x;
      const dy = this.target.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d > 1) {
        const pull = Math.min(60 * dt, d);
        this.x += (dx / d) * pull;
        this.y += (dy / d) * pull;
      }
      this.size = Math.max(4, this.size - 0.15 * dt * 60);
    } else {
      this.y += this.vy * dt * 60;
      this.vy *= Math.pow(0.92, dt * 60);
    }
    this.scale = Math.max(1.0, this.scale - dt * 2);
    this.life -= dt;
    if (this.life <= 0 || (this.target && this.size <= 4)) this.alive = false;
  }
  draw() {
    ctx.save();
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.translate(this.x, this.y);
    ctx.scale(this.scale, this.scale);

    if (this._offsetX !== 0) {
      ctx.translate(this._offsetX, 0);
    }

    ctx.font = `${this.isCrit ? 'bold ' : ''}${this.size * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(this.text, 0, 0);
    ctx.fillStyle = this.color;
    if (this.isCrit) {
      ctx.shadowBlur = 12;
      ctx.shadowColor = this.color;
    }
    ctx.fillText(this.text, 0, 0);
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

export class MathSymbol {
  constructor() {
    this.x = rand(0, W); this.y = rand(0, H);
    this.symbol = MATH_SYMBOLS[randInt(0, MATH_SYMBOLS.length - 1)];
    this.size = rand(20, 60); this.alpha = rand(0.02, 0.06);
    this.rotation = rand(0, Math.PI * 2); this.rotSpeed = rand(-0.005, 0.005);
    this.floatSpeed = rand(0.1, 0.3); this.floatDir = rand(0, Math.PI * 2);
  }
  update(dt) {
    this.rotation += this.rotSpeed * dt * 60;
    this.floatDir += 0.001 * dt * 60;
    this.x += Math.cos(this.floatDir) * this.floatSpeed * dt * 60;
    this.y += Math.sin(this.floatDir) * this.floatSpeed * dt * 60;
    if (this.x < -50) this.x = W + 50;
    if (this.x > W + 50) this.x = -50;
    if (this.y < -50) this.y = H + 50;
    if (this.y > H + 50) this.y = -50;
  }
  draw() {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);
    ctx.fillStyle = `rgba(0,0,0,${this.alpha})`;
    ctx.font = `${this.size * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(this.symbol, 0, 0);
    ctx.restore();
  }
}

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

export class BurstRing {
  // W1 factorial-burst visual: a single ring expanding out to `radius` plus
  // four factorial-value digit glyphs flung outward. Construction is fully
  // deterministic (no rng) so playtest seeds stay stable. Task A spawns it
  // with `new BurstRing(x, y, radius)` where radius = the burst AoE.
  constructor(x, y, radius) {
    this.x = x; this.y = y;
    this.radius = radius || 120;
    this.life = 0.45; this.maxLife = 0.45;
    this.alive = true;
    this.glyphs = [1, 2, 6, 24].map((v, i) => {
      const a = (i / 4) * Math.PI * 2;
      return { a, d: 0.45 + (i % 2) * 0.2, text: String(v), size: 14 + i * 2 };
    });
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw(ctxOverride) {
    const g = ctxOverride || ctx;
    const t = clamp(1 - this.life / this.maxLife, 0, 1);
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    const r = this.radius * (0.15 + 0.85 * t);
    g.save();
    g.globalAlpha = alpha * 0.45;
    g.strokeStyle = '#00e5ff';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(this.x, this.y, r, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = alpha * 0.8;
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(this.x, this.y, r * 0.9, 0, Math.PI * 2);
    g.stroke();
    for (const gl of this.glyphs) {
      const gx = this.x + Math.cos(gl.a) * this.radius * gl.d * t;
      const gy = this.y + Math.sin(gl.a) * this.radius * gl.d * t;
      g.globalAlpha = alpha;
      g.fillStyle = '#222';
      g.font = `bold ${gl.size * (state.textScale || 1)}px "Times New Roman", serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(gl.text, gx, gy);
    }
    g.restore();
    g.globalAlpha = 1;
  }
}

export class DivideGlyph {
  // W2 ÷ Divide & Conquer: player projectile thrown by Task A's divideShot.
  // Flies at 500px/s along `angle` (dt-normalized `* dt * 60`), lives until
  // 400px traveled OR the first enemy hit (dist < enemy.size*0.5 + 6).
  // On hit it marks the enemy with divisorTimer = 4 — consumed by Task B's
  // takeDamage (×1.35) and die() (×1.25 value). Single hit: despawns after
  // marking one enemy, so the debuff can never be re-applied by this shot.
  constructor(x, y, angle) {
    this.x = x; this.y = y;
    this.angle = angle;
    this.vx = Math.cos(angle) * (500 / 60);
    this.vy = Math.sin(angle) * (500 / 60);
    this.traveled = 0;
    this.alive = true;
  }
  update(dt) {
    if (!this.alive) return;
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.traveled += 500 * dt;
    if (this.traveled >= 400) {
      this.alive = false;
      return;
    }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (dist(this, e) < (e.size || 10) * 0.5 + 6) {
        e.divisorTimer = 4;
        if (state.floatingTexts) {
          state.floatingTexts.push(new FloatingText(e.x, e.y - 16, '÷', '#00e5ff', 0.5, null, 15));
        }
        for (let i = 0; i < 6; i++) {
          state.particles.push(new Particle(this.x, this.y, rand(-4, 4), rand(-4, 4), rand(2, 5), i % 2 === 0 ? '#00e5ff' : '#222', rand(0.2, 0.4)));
        }
        this.alive = false;
        return;
      }
    }
  }
  draw(ctxOverride) {
    const g = ctxOverride || ctx;
    const alpha = clamp(Math.min(this.traveled / 40, (400 - this.traveled) / 30), 0, 1);
    g.save();
    g.globalAlpha = alpha;
    g.translate(this.x, this.y);
    g.font = `bold ${22 * (state.textScale || 1)}px "Times New Roman", serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#222';
    g.fillText('÷', 0, 0);
    g.strokeStyle = '#00e5ff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(0, 0, 15, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    g.globalAlpha = 1;
  }
}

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
        // i-phasing: pass through bomb contact — no damage, no forced detonation
        if (!(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
          player.takeDamage(this.damage);
        }
        this.explode();
      }
    }
  }
  explode() {
    if (this.alive === false) return;
    this.alive = false;
    state.hitstop = 0.08;
    state.screenShake = Math.min(state.screenShake + 2, 5);
    const radius = 120;
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < radius + (e.size || 10) * 0.5) {
        // Friendly-fire guard: bombs keep damaging enemies but must NOT feed
        // fraction split chains or prime combo counters. Enemy-side code
        // (Task B) reads + clears e.hitByBomb inside takeDamage.
        e.hitByBomb = true;
        e.takeDamage(this.damage, state.player);
        state.floatingTexts.push(new FloatingText(e.x, e.y, String(Math.floor(this.damage)), '#c44', 0.6, null, 18, false));
      }
    }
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
    ctx.fillStyle = '#333';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(this.x, this.y - this.radius);
    ctx.quadraticCurveTo(this.x + 3, this.y - this.radius - 4, this.x + 6, this.y - this.radius - 2);
    ctx.stroke();
    ctx.fillStyle = pulse > 0.5 ? '#b8953a' : '#8a263e';
    ctx.beginPath();
    ctx.arc(this.x + 6, this.y - this.radius - 2, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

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
    // i-phasing: pull and drain both skip while phaseIntangible
    const intangible = player && player.charCfg && player.charCfg.phasing && player.phaseIntangible;
    if (player && !intangible) {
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

// === W3 shared telegraph primitives (Task C) ===
// Draw-only, stateless helpers: no update() needed, no rng. The caller owns
// the timer and passes `t` = dt-decayed progress 0..1 (0 = just started,
// 1 = done). Both fade out as t → 1 and always leave the ctx fully restored
// (draw-balanced).

// ChainLine: dashed fading chain — Σ Merger absorb telegraph (Task A). The
// dashes crawl from (x1,y1) toward (x2,y2) as t advances.
export function ChainLine(x1, y1, x2, y2, color, t) {
  const alpha = clamp(1 - t, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color || '#00e5ff';
  ctx.lineWidth = 2.5 * alpha + 1;
  ctx.setLineDash([8, 6]);
  ctx.lineDashOffset = -t * 32;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.restore();
  ctx.globalAlpha = 1;
}

// PulseRing: expanding fading ring — ∅ Canceller death pulse / π shockwave
// (Task A). Radius grows 15%→100% of `r` while alpha fades to 0.
export function PulseRing(x, y, r, color, t) {
  const alpha = clamp(1 - t, 0, 1);
  const radius = Math.max(1, r * (0.15 + 0.85 * clamp(t, 0, 1)));
  ctx.save();
  ctx.globalAlpha = alpha * 0.6;
  ctx.strokeStyle = color || '#00e5ff';
  ctx.lineWidth = 2.5 * alpha + 1;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ZoneRing: ∫ Accumulator's "area under the curve" zone visual — a filled
// region with a stroked boundary (the passive no-damage zone the boss lays
// under its chase path). t = caller-owned 0..1 progress, same convention as
// ChainLine/PulseRing: fill + stroke fade out as t → 1. Task A drives zone
// decay with t = age/12 (or age/8 in P2); for the integrate telegraph
// ("zones fill with black") pass a dark color and t = 1 − telegraphProgress
// so the fill brightens as the detonation completes.
export function ZoneRing(x, y, r, color, t) {
  const alpha = clamp(1 - t, 0, 1);
  const radius = Math.max(1, r);
  ctx.save();
  ctx.globalAlpha = alpha * 0.28;
  ctx.fillStyle = color || '#00e5ff';
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = alpha * 0.55;
  ctx.strokeStyle = color || '#00e5ff';
  ctx.lineWidth = 2 * alpha + 1;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// MirrorAxis: |x| Mirror's permanent arena tell — a faint full-length dashed
// axis line through (x, y) at `angle` plus a short perpendicular crosshair
// at the pivot. Fades with t (0 = full, 1 = gone) and cleans up its dash
// state. Task A calls it every frame with t = 0 while the axis is active.
export function MirrorAxis(x, y, angle, t) {
  const alpha = clamp(1 - t, 0, 1);
  const L = Math.hypot(W, H); // long enough to cross the full arena
  const dx = Math.cos(angle) * L;
  const dy = Math.sin(angle) * L;
  ctx.save();
  ctx.globalAlpha = alpha * 0.3;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 10]);
  ctx.lineDashOffset = -t * 40;
  ctx.beginPath();
  ctx.moveTo(x - dx, y - dy);
  ctx.lineTo(x + dx, y + dy);
  ctx.stroke();
  // Pivot crosshair: two short ticks straddling the axis.
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.globalAlpha = alpha * 0.55;
  ctx.lineWidth = 1.5;
  const px = Math.cos(angle + Math.PI / 2) * 12;
  const py = Math.sin(angle + Math.PI / 2) * 12;
  ctx.beginPath();
  ctx.moveTo(x - px, y - py);
  ctx.lineTo(x + px, y + py);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - dx * 0.06, y - dy * 0.06);
  ctx.lineTo(x + dx * 0.06, y + dy * 0.06);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// === W6 draw-only VFX primitives (Task A) ===
// Pure draw functions of their t/state args: RNG-free (index math only —
// never Math.random/rng/rand), draw-balanced at ANY t (save/restore +
// globalAlpha reset wrap every path, including t < 0 and t > maxT), and
// accessibility-scaled. Callers own the timers and pass t in seconds; the
// functions clamp internally so out-of-range t degrades to an invisible,
// still-balanced draw.

const W6_GOLD = '#d4a017';

// RunningSum: A2 absorb running-sum line. Renders `+3 +7 +12 → 22` centered
// at (x, y) — `segments` = the values absorbed so far in the commit window
// (Task E owns the accumulation; this function is a pure draw of the list),
// `t` = age in seconds (caller-owned clock). Fully visible until ~0.55s,
// fades out by 0.8s. Text style mirrors FloatingText (black stroke + fill,
// Times New Roman, respects state.textScale). Empty segment list = no-op.
// No accessibility scaling: a static text line carries no motion juice.
export function RunningSum(x, y, segments, t) {
  const alpha = clamp((0.8 - t) / 0.25, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (alpha > 0 && segments && segments.length > 0) {
    const total = segments.reduce((a, b) => a + b, 0);
    const text = `${segments.map(s => `+${s}`).join(' ')} → ${total}`;
    const size = 17 * (state.textScale || 1);
    ctx.translate(x, y);
    ctx.font = `bold ${size}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = W6_GOLD;
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// CommitFlash: A2 gold commit-flash burst — particles thrown along fixed
// arcs (index math, NO rng): 12 particles at 30° steps around (x, y), the
// radial distance growing with `t` (age s, ~0.3s life), plus a collapsing
// center disc. accessibilityMode: count ×0.4 with a floor of 4; angles
// stay evenly spaced at the reduced count.
export function CommitFlash(x, y, t) {
  const alpha = clamp((0.3 - t) / 0.25, 0, 1); // full for 0.05s, fade to 0.3s
  const p = clamp(t / 0.3, 0, 1); // 0..1 expansion progress
  const count = state.accessibilityMode ? Math.max(4, Math.floor(12 * 0.4)) : 12;
  const radius = 48 * p;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = W6_GOLD;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const px = x + Math.cos(a) * radius;
    const py = y + Math.sin(a) * radius;
    const sz = Math.max(1, 5 - 3.5 * p);
    ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
  }
  const centerSize = Math.max(1, 9 * (1 - p));
  ctx.globalAlpha = alpha * 0.7;
  ctx.beginPath();
  ctx.arc(x, y, centerSize, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// WhiteoutWipe: C2 finisher whiteout — an expanding filled white circle
// from the kill point (x, y) with a radially fading edge (solid center →
// transparent rim via radial gradient). t = age s, maxT = wipe duration
// (default 0.25s); radius = progress(t/maxT) × 260, alpha reaches full by
// 1/3 progress so the whiteout slams in fast. accessibilityMode: radius
// ×0.55 (a thinner wipe — less full-screen flash; the fade timing is
// unchanged so the finisher beat still lands).
export function WhiteoutWipe(x, y, t, maxT) {
  const T = maxT || 0.25;
  const progress = clamp(t / T, 0, 1);
  const radius = Math.max(1, 260 * progress * (state.accessibilityMode ? 0.55 : 1));
  const alpha = clamp(progress * 3, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (alpha > 0) {
    const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.75, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// PrimeFactorBurst: A4 finisher burst. `factors` = factorize() output
// (Task C, enemy-utils.js: [2,2,3] for 12, [n] for prime n, [1] for 1).
// Composite (factors.length > 1): renders `12 = 2·2·3` as a
// FloatingText-style line rising from (x, y), fading over ~0.7s. Prime
// (length === 1): a bounded digit shower — 6 glyphs of the value on fixed
// index-math arcs (NO rng), count ×0.4 (floor 1) under accessibilityMode.
// Empty factors = no-op. `color` = finisher tint, default gold.
export function PrimeFactorBurst(x, y, factors, color, t) {
  const LIFE = 0.7;
  const alpha = clamp((LIFE - t) / 0.2, 0, 1); // full until 0.5s, fade by 0.7s
  const c = color || W6_GOLD;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (alpha > 0 && factors && factors.length > 1) {
    const n = factors.reduce((a, b) => a * b, 1);
    const text = `${n} = ${factors.join('·')}`;
    const size = 18 * (state.textScale || 1);
    const rise = 40 * clamp(t, 0, LIFE);
    ctx.translate(x, y - rise);
    ctx.font = `bold ${size}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = c;
    ctx.fillText(text, 0, 0);
  } else if (alpha > 0 && factors && factors.length === 1) {
    const digit = String(factors[0]);
    const speeds = [70, 110, 90, 130, 80, 120]; // fixed index-math spread, no rng
    const count = state.accessibilityMode ? Math.max(1, Math.floor(6 * 0.4)) : 6;
    const rise = 8 * clamp(t, 0, LIFE);
    for (let i = 0; i < count; i++) {
      const a = Math.PI / 2 + (i / count) * Math.PI * 2;
      const dist = speeds[i % speeds.length] * clamp(t, 0, LIFE);
      const gx = x + Math.cos(a) * dist;
      const gy = y + Math.sin(a) * dist - rise;
      const size = Math.max(7, 15 - 8 * clamp(t / LIFE, 0, 1)) * (state.textScale || 1);
      ctx.font = `bold ${size}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      ctx.strokeText(digit, gx, gy);
      ctx.fillStyle = c;
      ctx.fillText(digit, gx, gy);
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ReelTether: W3 √ Root Reel tether (Task D) — a brief dashed √-line from
// the pulled enemy's pre-pull position (x1,y1) to its reeled position
// (x2,y2) 60px in front of the player, with a √ glyph at the midpoint.
// `t` = age in seconds (~0.3s life; caller owns the clock). RNG-free (index
// math only) and draw-balanced at ANY t (save/restore + globalAlpha reset
// wrap every path — out-of-range t degrades to an invisible draw). The √
// green matches the character-select tint for the Radical family.
export function ReelTether(x1, y1, x2, y2, t) {
  const alpha = clamp((0.3 - t) / 0.25, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (alpha > 0) {
    ctx.strokeStyle = '#3f9d4a';
    ctx.lineWidth = 2.5 * alpha + 1;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -t * 30;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const size = 17 * (state.textScale || 1);
    ctx.font = `bold ${size}px "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText('√', mx, my);
    ctx.fillStyle = '#3f9d4a';
    ctx.fillText('√', mx, my);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}
