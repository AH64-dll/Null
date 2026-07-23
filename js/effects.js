import { ctx, W, H } from './canvas.js';
import { rand, randInt, clamp } from './utils.js';
import { MATH_SYMBOLS } from '../data/enemies.js';

export class Particle {
  constructor(x, y, vx, vy, size, color, life) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.size = size; this.color = color;
    this.life = life; this.maxLife = life; this.alive = true;
  }
  update(dt) {
    this.x += this.vx; this.y += this.vy;
    this.vx *= 0.97; this.vy *= 0.97;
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
    this.x += this.vx; this.y += this.vy;
    this.vy += this.gravity;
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
    ctx.font = `bold ${this.size}px "Times New Roman", serif`;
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
    if (d > 1) { const speed = rand(4, 8); this.x += (dx / d) * speed; this.y += (dy / d) * speed; }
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
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, -this.arc / 2, this.arc / 2);
    ctx.lineWidth = 12 * alpha;
    ctx.strokeStyle = this.color;
    ctx.shadowBlur = 15;
    ctx.shadowColor = this.color;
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
    ctx.beginPath();
    ctx.moveTo(this.x1, this.y1);
    ctx.lineTo(this.x2, this.y2);
    ctx.lineWidth = this.width * alpha;
    ctx.strokeStyle = this.color;
    ctx.shadowBlur = 10;
    ctx.shadowColor = this.color;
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
  }
  update(dt) {
    if (this.target) {
      const dx = this.target.x - this.x;
      const dy = this.target.y - this.y;
      this.x += dx * 0.08; this.y += dy * 0.08;
      this.size = Math.max(4, this.size - 0.3);
    } else {
      this.y += this.vy;
      this.vy *= 0.92;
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
    ctx.font = `${this.isCrit ? 'bold ' : ''}${this.size}px "Times New Roman", serif`;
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
    this.rotation += this.rotSpeed;
    this.floatDir += 0.001;
    this.x += Math.cos(this.floatDir) * this.floatSpeed;
    this.y += Math.sin(this.floatDir) * this.floatSpeed;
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
    ctx.font = `${this.size}px "Times New Roman", serif`;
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
