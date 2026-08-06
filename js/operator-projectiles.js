// operator-projectiles.js — player-owned projectile classes for the OPERATORS
// stance system (2026-08-06 Wave B2). Each class follows DivideGlyph's
// contract (constructor/update/draw/alive; driven by the state.projectiles
// loop in main.js). ALL of them are friendly: they damage state.enemies via
// enemy.takeDamage(dmg, state.player) with DivideGlyph's hit logic
// (dist < enemy.size*0.5 + proj.size) and handle enemy.dead the way the beam
// does (kill counter + finisher). No unseeded randomness in update — rng()
// draws are seed-deterministic; draw() may use Date.now for pulses.

import { ctx, W, H } from './canvas.js';
import { clamp } from './utils.js';
import { Particle, ExpandingRing } from './effects.js';
import { state } from './state.js';

// Shared homing steer (multiply missiles + equals bolts): acquire the nearest
// live enemy, then rotate the velocity vector toward it at `turnRate` rad/s
// (240°/s = 4.18879). Deterministic — no rng. Returns the target (or null).
// Exported for katana-player.js (the = stance parry reflect aims its bolt at
// the nearest enemy at reflect time).
export function opNearestEnemy(x, y) {
  let best = null;
  let bestD = Infinity;
  for (const e of state.enemies) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function opSteerToward(proj, target, turnRate, dt) {
  let cur = Math.atan2(proj.vy, proj.vx);
  const desired = Math.atan2(target.y - proj.y, target.x - proj.x);
  let diff = desired - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const maxTurn = turnRate * dt;
  cur += clamp(diff, -maxTurn, maxTurn);
  const spd = Math.hypot(proj.vx, proj.vy);
  proj.vx = Math.cos(cur) * spd;
  proj.vy = Math.sin(cur) * spd;
}

// Per-enemy damage chain shared by every operator projectile — mirrors the
// beam path in fireChargedPistol: _damageMult per enemy hit (char buffs /
// chaos hold), lifesteal, ℤ mod-3 counter, ∫ burn queue, ∂ partial second hit
// (once per volley), and the kill counter + finisher on enemy death.
function opDamageEnemy(enemy, dmg, source, volley) {
  const player = state.player;
  const landed = enemy.takeDamage(dmg, player, source, volley ? volley.ignoreShield : undefined);
  if (landed === false) return false;
  if (player) {
    player._healLifesteal(dmg);
    player._trackIntgHit(enemy);
    player._queueBurn(enemy, dmg);
    if (volley && !volley.partialApplied && player.partialHits > 0) {
      enemy.takeDamage(dmg * 0.5, player);
      player.partialHits--;
      volley.partialApplied = true;
    }
    if (enemy.dead) {
      player.killCounter++;
      player.spawnKillFinisher(enemy.x, enemy.y);
    }
  }
  return true;
}

// ÷/× missile: divide fires ONE non-homing missile that explodes on the first
// enemy hit and splits into 3 OperatorFragments (0.4× dmg); multiply fires
// `spellsPerCast` homing missiles (acquire after 0.15s, steer 240°/s, life
// 1.5s) that never split. Speed 420px/s; divide life 1.2s or 600px traveled.
export class OperatorMissile {
  constructor(x, y, angle, dmg, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.speed = 420;
    this.vx = Math.cos(angle) * (this.speed / 60);
    this.vy = Math.sin(angle) * (this.speed / 60);
    this.dmg = dmg;
    this.size = 7;
    this.alive = true;
    this.life = opts.life != null ? opts.life : 1.2;
    this.maxLife = this.life;
    this.maxTravel = opts.maxTravel || 0; // 0 = unlimited
    this.traveled = 0;
    this.age = 0;
    this.homing = !!opts.homing;
    this.split = opts.split !== false;   // divide splits; multiply does not
    this.symbol = opts.symbol || '÷';
    this.target = null;
    this.volley = opts.volley || null;   // shared { partialApplied, ignoreShield }
    this.ignoreShield = opts.ignoreShield || false;
  }
  update(dt) {
    if (!this.alive) return;
    this.age += dt;
    if (this.homing) {
      if (this.age >= 0.15 && (!this.target || this.target.dead)) {
        this.target = opNearestEnemy(this.x, this.y);
      }
      if (this.target && !this.target.dead) {
        opSteerToward(this, this.target, 4.18879, dt);
      }
    }
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.traveled += this.speed * dt;
    this.life -= dt;
    if (this.life <= 0 || (this.maxTravel > 0 && this.traveled >= this.maxTravel)) {
      this.alive = false;
      return;
    }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < (e.size || 10) * 0.5 + this.size) {
        const mult = state.player ? state.player._damageMult(e) : 1;
        if (opDamageEnemy(e, this.dmg * mult, undefined, this.volley)) {
          this._explode();
        }
        this.alive = false;
        return;
      }
    }
  }
  _explode() {
    // Particle burst + ExpandingRing (visual only; the direct hit dealt the
    // damage). Deterministic burst — fixed 45° fan, no rng.
    const dir = Math.atan2(this.vy, this.vx);
    for (let i = 0; i < 8; i++) {
      const a = dir + (i - 3.5) * 0.35;
      state.particles.push(new Particle(
        this.x, this.y, Math.cos(a) * 5, Math.sin(a) * 5, 3,
        i % 2 === 0 ? '#00e5ff' : '#222', 0.3
      ));
    }
    state.particles.push(new ExpandingRing(this.x, this.y, '#00e5ff'));
    if (this.split) {
      // 3 fragments at fixed ±0.5 rad offsets around the flight direction.
      for (let i = 0; i < 3; i++) {
        const a = dir + (i - 1) * 0.5;
        state.projectiles.push(new OperatorFragment(
          this.x, this.y, a, this.dmg * 0.4
        ));
      }
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(this.x, this.y);
    ctx.font = `bold ${18 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#222';
    ctx.fillText(this.symbol, 0, 0);
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// ÷ split fragment / divide sword-kill fragment: small fast-fading projectile,
// 240px/s, life 0.5s, 0.4× the parent's damage. Damage on hit like every
// other operator projectile.
export class OperatorFragment {
  constructor(x, y, angle, dmg, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.speed = 240;
    this.vx = Math.cos(angle) * (this.speed / 60);
    this.vy = Math.sin(angle) * (this.speed / 60);
    this.dmg = dmg;
    this.size = 4;
    this.alive = true;
    this.life = 0.5;
    this.maxLife = this.life;
  }
  update(dt) {
    if (!this.alive) return;
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < (e.size || 10) * 0.5 + this.size) {
        const mult = state.player ? state.player._damageMult(e) : 1;
        opDamageEnemy(e, this.dmg * mult);
        this.alive = false;
        return;
      }
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#00e5ff';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// − lifedrain pellet: 560px/s, life 0.6s. On hit: damage + heal the player 1
// HP, capped at 3 per volley (the counter lives on the player —
// subtractDrainThisVolley — and is reset by the volley fire in
// fireChargedPistol). Small ink particle on hit (deterministic).
export class OperatorPellet {
  constructor(x, y, angle, dmg, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.speed = 560;
    this.vx = Math.cos(angle) * (this.speed / 60);
    this.vy = Math.sin(angle) * (this.speed / 60);
    this.dmg = dmg;
    this.size = 4;
    this.alive = true;
    this.life = 0.6;
    this.maxLife = this.life;
    this.volley = opts.volley || null;
    this.ignoreShield = opts.ignoreShield || false;
  }
  update(dt) {
    if (!this.alive) return;
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < (e.size || 10) * 0.5 + this.size) {
        const player = state.player;
        const mult = player ? player._damageMult(e) : 1;
        if (opDamageEnemy(e, this.dmg * mult, undefined, this.volley)) {
          // Lifedrain: +1 HP per pellet, capped at 3 per volley.
          if (player && player.subtractDrainThisVolley < 3 && player.hp < player.maxHp) {
            player.hp = Math.min(player.maxHp, player.hp + 1);
            player.subtractDrainThisVolley++;
          }
          // Small ink particle on hit (fixed offset, no rng).
          state.particles.push(new Particle(this.x, this.y, -Math.cos(this.angle) * 2, -Math.sin(this.angle) * 2, 3, '#222', 0.25));
        }
        this.alive = false;
        return;
      }
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size + 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// √ black hole: spawns at the true aim point (window.mouseX/Y when available,
// else 320px along the aim ray; clamped to the arena by the caller). Radius
// 180px, life 4s, ticks 10 dmg / 0.5s to enemies inside, and ACCELERATES them
// toward the center: per-enemy velocity accumulation at 1200 px/s² (capped at
// 500 px/s), integrated per frame — so the pull reads as a real suction over
// the well's life. Deterministic — no rng (the per-enemy velocity Map is pure
// sim state). Draw language follows BlackHoleZone (dark fill + dashed ring +
// Date.now pulse, draw-only).
export class OperatorBlackHole {
  constructor(x, y) {
    this.x = x; this.y = y;
    this.radius = 180;
    this.alive = true;
    this.life = 4.0;
    this.tickTimer = 0;
    this.tickDmg = 10;
    // Per-enemy pull velocities (px/s): enemy → { vx, vy }. Accumulated while
    // the enemy stays inside the radius, dropped when it leaves or dies.
    this.pullV = new Map();
    // Creation visual: ExpandingRing + a deterministic 6-particle ring (no
    // rng — fixed hexagon offsets).
    state.particles.push(new ExpandingRing(this.x, this.y, '#222'));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      state.particles.push(new Particle(
        this.x + Math.cos(a) * 12, this.y + Math.sin(a) * 12,
        Math.cos(a) * 2.5, Math.sin(a) * 2.5, 3, '#222', 0.4
      ));
    }
  }
  update(dt) {
    if (!this.alive) return;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    // Pull: velocity accumulation per enemy — accelerate toward the center at
    // 1200 px/s², cap the speed at 500 px/s, then integrate (x += v·dt). An
    // enemy 150px out crosses the center in ~0.6s, so the suction actually
    // reads in play. Enemies that leave the radius (knockback, spawn drift)
    // or die are dropped from the velocity map; dead-map cleanup happens in
    // the same pass. Deterministic — no rng.
    const ACCEL = 1200;   // px/s²
    const MAXV = 500;     // px/s
    for (const e of [...state.enemies]) {
      if (e.dead) { this.pullV.delete(e); continue; }
      const dx = this.x - e.x;
      const dy = this.y - e.y;
      const d = Math.hypot(dx, dy);
      const reach = this.radius + (e.size || 10) * 0.5;
      if (d >= reach || d <= 0.001) {
        this.pullV.delete(e);
        continue;
      }
      const v = this.pullV.get(e) || { vx: 0, vy: 0 };
      v.vx += (dx / d) * ACCEL * dt;
      v.vy += (dy / d) * ACCEL * dt;
      const spd = Math.hypot(v.vx, v.vy);
      if (spd > MAXV) {
        v.vx = (v.vx / spd) * MAXV;
        v.vy = (v.vy / spd) * MAXV;
      }
      this.pullV.set(e, v);
      e.x += v.vx * dt;
      e.y += v.vy * dt;
    }
    // Damage ticks: 10 dmg per 0.5s to every enemy inside. The 1e-9 epsilon
    // absorbs frame-quantization error (60 × 1/60 accumulates to 0.99999… in
    // floating point, which would otherwise drop the 1.0s tick).
    this.tickTimer += dt;
    while (this.tickTimer >= 0.5 - 1e-9) {
      this.tickTimer -= 0.5;
      for (const e of [...state.enemies]) {
        if (e.dead) continue;
        if (Math.hypot(e.x - this.x, e.y - this.y) < this.radius + (e.size || 10) * 0.5) {
          const mult = state.player ? state.player._damageMult(e) : 1;
          opDamageEnemy(e, this.tickDmg * mult);
        }
      }
    }
  }
  draw() {
    const alpha = Math.min(1, this.life / 1.5);
    const pulse = Math.sin(Date.now() * 0.01) * 0.3 + 0.7;
    ctx.save();
    ctx.globalAlpha = 0.2 * alpha * pulse;
    ctx.fillStyle = 'rgba(10,10,10,1)';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.3 * alpha;
    ctx.strokeStyle = 'rgba(40,40,40,1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.15 * alpha;
    ctx.strokeStyle = 'rgba(40,40,40,1)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// = homing bolt (equals): 460px/s, life 1.5s; after 0.15s acquires the nearest
// enemy and steers at 240°/s (4.18879 rad/s). Also used as the parry reflect
// projectile (spawned aimed at the nearest enemy at reflect time).
export class OperatorHomingBolt {
  constructor(x, y, angle, dmg, opts) {
    opts = opts || {};
    this.x = x; this.y = y;
    this.angle = angle;
    this.speed = 460;
    this.vx = Math.cos(angle) * (this.speed / 60);
    this.vy = Math.sin(angle) * (this.speed / 60);
    this.dmg = dmg;
    this.size = 6;
    this.alive = true;
    this.life = opts.life != null ? opts.life : 1.5;
    this.maxLife = this.life;
    this.age = 0;
    this.target = null;
    this.volley = opts.volley || null;
    this.ignoreShield = opts.ignoreShield || false;
  }
  update(dt) {
    if (!this.alive) return;
    this.age += dt;
    if (this.age >= 0.15 && (!this.target || this.target.dead)) {
      this.target = opNearestEnemy(this.x, this.y);
    }
    if (this.target && !this.target.dead) {
      opSteerToward(this, this.target, 4.18879, dt);
    }
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    this.life -= dt;
    if (this.life <= 0) { this.alive = false; return; }
    for (const e of [...state.enemies]) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < (e.size || 10) * 0.5 + this.size) {
        const mult = state.player ? state.player._damageMult(e) : 1;
        opDamageEnemy(e, this.dmg * mult, undefined, this.volley);
        this.alive = false;
        return;
      }
    }
  }
  draw() {
    const alpha = clamp(this.life / this.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(this.x, this.y);
    ctx.font = `bold ${16 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#222';
    ctx.fillText('=', 0, 0);
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}
