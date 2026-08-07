import { ctx, W, H } from './canvas.js';
import { rand, dist, clamp } from './utils.js';
import { Particle, FloatingText } from './effects.js';
import { getDamageMult } from './enemy-utils.js';
import { state } from './state.js';

export class EnemyProjectile {
  // W3 lim Converger homing (contract with Task A): the optional 5th arg is
  // `opts = { turnRate, guaranteed }` — `new EnemyProjectile(x, y, angle,
  // value, { turnRate: 1.5, guaranteed: false })`. Backward-compatible: all
  // existing 4-arg call sites get turnRate 0 and behave exactly as before.
  constructor(x, y, angle, value, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * (4 + value * 0.08);
    this.vy = Math.sin(angle) * (4 + value * 0.08);
    this.size = 5 + Math.min(value * 0.1, 5);
    this.value = value;
    this.alive = true;
    this.life = 3;
    this.trail = [];
    // Homing: turnRate is rad/s toward the player; `guaranteed: true` forces
    // the lock-on rate 25 (rad/s) and paints a 0.5s target reticle on the
    // player (reticleT). Internally stored as rad/s — update() converts.
    this.turnRate = opts.guaranteed ? 25 : (opts.turnRate || 0);
    this.guaranteed = !!opts.guaranteed;
    this.reticleT = this.guaranteed ? 0.5 : 0;
    // E2/E3: reflect and graze flags (falsy until set). reflectTarget is the
    // enemy a reflected shot homes into — EnemyProjectile never keeps a
    // shooter ref, so it is re-acquired as the nearest live enemy.
    this.reflected = false;
    this.grazed = false;
    this.reflectTarget = null;
    this.damage = 0;
  }
  // Nearest live enemy within maxDist, else null. Read-only scan of
  // state.enemies — no mutation, safe mid-frame.
  _acquireReflectTarget(maxDist) {
    let best = null;
    let bestD = maxDist;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const d = dist(this, e);
      if (d < bestD) { bestD = d; best = e; }
    }
    this.reflectTarget = best;
    if (!best) this.alive = false;
  }
  update(dt) {
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 5) this.trail.shift();

    // W3 homing: rotate velocity toward the player at `turnRate` rad/s,
    // dt-normalized. turnRate is rad/s → (turnRate / 60) rad/frame at the
    // codebase's 60fps reference → `* dt * 60` keeps it frame-rate
    // independent (net effect: turnRate * dt radians per frame). Reflected
    // shots never steer back at the player — their own flight takes over.
    if (this.turnRate > 0 && !this.reflected) {
      const player = state.player;
      if (player) {
        let cur = Math.atan2(this.vy, this.vx);
        const desired = Math.atan2(player.y - this.y, player.x - this.x);
        let diff = desired - cur;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = (this.turnRate / 60) * dt * 60;
        cur += clamp(diff, -maxTurn, maxTurn);
        const spd = Math.hypot(this.vx, this.vy);
        this.vx = Math.cos(cur) * spd;
        this.vy = Math.sin(cur) * spd;
      }
    }

    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.reticleT > 0) this.reticleT = Math.max(0, this.reticleT - dt);
    if (this.life <= 0 || this.x < -30 || this.x > W + 30 || this.y < -30 || this.y > H + 30) {
      this.alive = false;
    }
    if (!this.alive) return;
    const player = state.player;

    // E2: counter reflection — a projectile caught inside the perfect-dodge
    // window is flipped back at an enemy and becomes harmless to the player.
    // Budget (3/window, Task A) caps how many shots a single dash can bounce.
    if (!this.reflected && player && player.perfectDodgeWindow > 0 &&
        player.nearEnemyDuringDash && (player.reflectionBudget || 0) > 0 &&
        dist(this, player) < 90) {
      this.reflected = true;
      this.vx = -this.vx; this.vy = -this.vy;
      this.damage = this.value * 2;
      player.reflectionBudget -= 1;
      this._steerDelay = 1 / 60; // fly one frame along the exact flipped vector
      this._acquireReflectTarget(300);
      if (state.floatingTexts) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - 14, '÷', '#00e5ff', 0.5, null, 14));
      }
    }

    // E3: dash-through graze refund — skimming a bullet mid-dash shaves the
    // dash cooldown (once per projectile).
    if (!this.grazed && player && player.dashTimer > 0 && dist(this, player) < 60) {
      this.grazed = true;
      player.dashCooldown = Math.max(0, player.dashCooldown - 0.45);
      if (state.floatingTexts) {
        state.floatingTexts.push(new FloatingText(this.x, this.y + 14, '√', '#9a9a9a', 0.4, null, 11));
      }
    }

    // Reflected shots home into their target (or fizzle if it dies); they
    // never damage the player — the collision check below is gated.
    if (this.reflected) {
      const t = this.reflectTarget;
      if (t && !t.dead) {
        const dx = t.x - this.x;
        const dy = t.y - this.y;
        const d = Math.hypot(dx, dy);
        const hitDist = this.size + (t.size || 10) * 0.5;
        if (d < hitDist + 2) {
          t.takeDamage(this.damage, player, 'reflect');
          for (let i = 0; i < 5; i++) {
            state.particles.push(new Particle(this.x, this.y, rand(-3, 3), rand(-3, 3), rand(2, 4), '#666', rand(0.2, 0.4)));
          }
          this.alive = false;
        } else if (this._steerDelay > 0) {
          this._steerDelay -= dt;
        } else {
          const spd = Math.hypot(this.vx, this.vy);
          this.vx += (dx / d) * 140 * dt * 60;
          this.vy += (dy / d) * 140 * dt * 60;
          const ns = Math.hypot(this.vx, this.vy);
          if (ns > 0 && spd > 0) { this.vx *= spd / ns; this.vy *= spd / ns; }
        }
      } else {
        this._acquireReflectTarget(300);
      }
      return;
    }

    if (player && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible) &&
        dist(this, player) < this.size + player.size * 0.5) {
      player.takeDamage(this.value * 5.0 * getDamageMult(), 'bolt');
      for (let i = 0; i < 6; i++) {
        state.particles.push(new Particle(this.x, this.y, rand(-3, 3), rand(-3, 3), rand(2, 4), '#666', rand(0.2, 0.4)));
      }
      this.alive = false;
    }
  }
  draw() {
    for (let i = 0; i < this.trail.length; i++) {
      // E2 (Task E): reflected shots tint their trail cyan (draw-time only —
      // the reflected flag is set by update(), never rng-dependent here).
      const alpha = (i / this.trail.length) * 0.5;
      ctx.fillStyle = this.reflected ? `rgba(0,229,255,${alpha * 0.8})` : `rgba(0,0,0,${alpha})`;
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
    // E2 (Task E): reflected shots glow cyan so the bounce reads at a glance;
    // regular shots keep the black core.
    ctx.fillStyle = this.reflected ? '#00e5ff' : '#222';
    ctx.beginPath();
    ctx.arc(this.x, this.y, Math.max(3, this.size * 0.6), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#888';
    ctx.font = `${9 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText(this.value, this.x, this.y - this.size - 2);

    // W3: guaranteed lim shots paint a 0.5s target reticle on the player —
    // red circle + crosshair, tracked at the player's live position. Fades
    // and shrinks as reticleT expires. The 0.005 gate kills the sub-frame
    // float remainder (alpha < 1% there) so the reticle cleanly vanishes.
    if (this.guaranteed && this.reticleT > 0.005) {
      const p = state.player;
      if (p) {
        const alpha = clamp(this.reticleT / 0.5, 0, 1);
        const r = 14 + (1 - alpha) * 6;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ff4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x - r - 5, p.y); ctx.lineTo(p.x + r + 5, p.y);
        ctx.moveTo(p.x, p.y - r - 5); ctx.lineTo(p.x, p.y + r + 5);
        ctx.stroke();
        ctx.restore();
        ctx.globalAlpha = 1;
      }
    }
  }
}
