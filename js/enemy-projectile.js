import { ctx, W, H } from './canvas.js';
import { rand, dist } from './utils.js';
import { Particle } from './effects.js';
import { state } from './state.js';

export class EnemyProjectile {
  constructor(x, y, angle, value) {
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * (4 + value * 0.08);
    this.vy = Math.sin(angle) * (4 + value * 0.08);
    this.size = 5 + Math.min(value * 0.1, 5);
    this.value = value;
    this.alive = true;
    this.life = 3;
    this.trail = [];
  }
  update(dt) {
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 5) this.trail.shift();
    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.life <= 0 || this.x < -30 || this.x > W + 30 || this.y < -30 || this.y > H + 30) {
      this.alive = false;
    }
    const player = state.player;
    if (player && dist(this, player) < this.size + player.size * 0.5) {
      const dmgMult = Math.pow(1.15, state.kills / 10) ** 0.4;
      player.takeDamage(this.value * 5.0 * dmgMult);
      for (let i = 0; i < 6; i++) {
        state.particles.push(new Particle(this.x, this.y, rand(-3, 3), rand(-3, 3), rand(2, 4), '#666', rand(0.2, 0.4)));
      }
      this.alive = false;
    }
  }
  draw() {
    for (let i = 0; i < this.trail.length; i++) {
      const alpha = (i / this.trail.length) * 0.5;
      ctx.fillStyle = `rgba(0,0,0,${alpha})`;
      const s = this.size * (i / this.trail.length) * 0.8 + 2;
      ctx.beginPath();
      ctx.arc(this.trail[i].x, this.trail[i].y, s, 0, Math.PI * 2);
      ctx.fill();
    }
    const pulse = Math.sin(Date.now() * 0.01) * 0.15 + 0.85;
    ctx.fillStyle = `rgba(0,0,0,${0.06 * pulse})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size + 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(this.x, this.y, Math.max(3, this.size * 0.6), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#888';
    ctx.font = `${9 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(this.value, this.x, this.y - this.size - 2);
  }
}
