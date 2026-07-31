import { ctx, W, H } from './canvas.js';
import { rand, randInt, clamp } from './utils.js';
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

export class AbsorbParticle {
  constructor(x, y, target) {
    this.x = x; this.y = y; this.target = target;
    this.size = rand(2, 5);
    this.life = rand(0.4, 0.8); this.maxLife = this.life; this.alive = true;
    this.color = ['#222', '#444', '#666'][randInt(0, 2)];
  }
  update(dt) {
    const dx = this.target.x - this.x;
    const dy = this.target.y - this.y;
    const d = Math.hypot(dx, dy);
    if (d > 1) {
      const speed = rand(4, 8);
      // Add perpendicular spiral component
      const perpX = -dy / d;
      const perpY = dx / d;
      const spiralStr = Math.min(d * 0.08, 3);
      this.x += (dx / d) * speed + perpX * spiralStr;
      this.y += (dy / d) * speed + perpY * spiralStr;
    }
    this.size *= 0.97; this.life -= dt;
    if (this.life <= 0) this.alive = false;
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
  constructor(x, y, angle, radius, arc, color) {
    this.x = x; this.y = y; this.angle = angle;
    this.radius = radius; this.arc = arc;
    this.color = color || '#00e5ff';
    this.life = 0.35; this.maxLife = 0.35; this.alive = true;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.globalAlpha = alpha;
    // Outer glow
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, -this.arc / 2, this.arc / 2);
    ctx.lineWidth = 16 * alpha;
    ctx.strokeStyle = this.color;
    ctx.shadowBlur = 20;
    ctx.shadowColor = this.color;
    ctx.globalAlpha = alpha * 0.4;
    ctx.stroke();
    // Inner core
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, -this.arc / 2, this.arc / 2);
    ctx.lineWidth = 3 * alpha;
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = alpha * 0.8;
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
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
      const taken = new Set();
      for (const other of state.floatingTexts) {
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
    const radius = 120;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y);
      if (d < radius + (e.size || 10) * 0.5) {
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
