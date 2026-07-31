// katana-player.js — Workstream 1 Katana-Zero-style gameplay refactor.
// Replaces the old Player (commented out by another workstream). Top-down game:
// no global gravity. Movement/feel values are PLACEHOLDERs flagged for tuning.

import { ctx, W, H } from './canvas.js';
import { rand, clamp, lerp, rng, effectiveValue } from './utils.js';
import { Particle, SlashTrail, LaserTracer, ExpandingRing, FloatingText } from './effects.js';
import { playDash, playGun, playPerfectDodge, playCounter, playCounterStinger, playHit, playKill, playSlash, playHitConfirm } from './audio.js';
import { state } from './state.js';
import { CHARACTERS } from '../data/characters.js';

export class KatanaPlayer {
  // ── PLACEHOLDER tuning constants — tune later ──
  static JUMP_VZ = 620;          // initial upward velocity (px/s)
  static GRAVITY_RISE = 1400;    // gravity while rising (px/s^2)
  static GRAVITY_FALL = 2400;    // gravity while falling (px/s^2)
  static DASH_DIST = 150;        // dash travel distance (px)
  static DASH_TIME = 0.12;       // dash duration (s)
  static DASH_CD = 0.9;          // dash cooldown (s)
  static DASH_IFRAME = 0.18;     // i-frames granted by dash (s)
  static JUMP_IFRAME = 0.12;     // i-frames while airborne (s)
  static PISTOL_CD = 0.18;       // pistol cooldown (s)
  static SWORD_CD = 0.5;         // sword cooldown (s) — 360° area attack, slower to reuse
  static PISTOL_DMG = 14;        // base pistol damage (scaled by effectiveValue)
  static SWORD_DMG = 14;         // base sword damage — same as the pistol (scaled by effectiveValue)
  static COUNTER_BASE = 45;      // counter base damage
  static COUNTER_SCALE = 3.5;    // counter damage per effectiveValue
  static SLASH_RADIUS = 120;     // melee hit radius — big area, full 360°
  static MOVE_SPEED = 3.4;       // top-down move speed
  static PERFECT_DODGE_WINDOW = 1.2;
  static DASH_NEAR_DIST = 65;    // enemy.size + this = perfect-dodge trigger range

  constructor(charId) {
    const charCfg = CHARACTERS[charId] || CHARACTERS['0'];
    this.charCfg = charCfg;
    this.size = 40;
    this.baseSize = 40;
    this.x = W / 2;
    this.y = H / 2;
    this.value = charCfg.startValue || 0;
    this.maxHp = 85;
    this.hp = 85;

    // Movement feel (PLACEHOLDER — keep property name `speed` for wasd.test)
    this.speed = KatanaPlayer.MOVE_SPEED;

    // Cooldowns / timers read by other modules
    this.invincible = 0;
    this.perfectDodgeWindow = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.pistolCooldown = 0;
    this.swordCooldown = 0;
    this.attackDuration = 0;
    this.killCounter = 0;
    this.lifestealPct = 0;        // default 0
    this.phaseIntangible = false; // default false

    // Aim + slash visuals
    this.angle = 0;
    this.slashAngle = 0;
    this.slashRadius = KatanaPlayer.SLASH_RADIUS;
    this.slashActive = false;
    this.dashing = false;
    this.dashDir = { x: 0, y: 0 };
    this.nearEnemyDuringDash = null;

    // Z-axis hop (top-down, no global gravity)
    this.z = 0;
    this.vz = 0;
    this.jumping = false;

    // Visual trail state (reused by draw())
    this.trail = [];
    this.dashTrail = [];

    // Buffs kept minimal (no relics/skills in this workstream)
    this.dmgBuff = 1;
    this.dmgBuffTimer = 0;
    this.speedBuff = 1;
    this.speedBuffTimer = 0;
    this.shieldHp = 0;
    this.dashHitSet = new Set();
  }

  update(dt) {
    // Decay timers
    this.pistolCooldown = Math.max(0, this.pistolCooldown - dt);
    this.swordCooldown = Math.max(0, this.swordCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invincible = Math.max(0, this.invincible - dt);
    this.perfectDodgeWindow = Math.max(0, this.perfectDodgeWindow - dt);
    this.attackDuration = Math.max(0, this.attackDuration - dt);

    // Powerup buff decay
    if (this.dmgBuffTimer > 0) {
      this.dmgBuffTimer -= dt;
      if (this.dmgBuffTimer <= 0) {
        this.dmgBuffTimer = 0;
        this.dmgBuff = 1;
      }
    }
    if (this.speedBuffTimer > 0) {
      this.speedBuffTimer -= dt;
      if (this.speedBuffTimer <= 0) {
        this.speedBuffTimer = 0;
        this.speedBuff = 1;
      }
    }
    if (this.charCfg && this.charCfg.phasing && this.dashTimer <= 0) {
      this.phaseIntangible = false;
    }

    // Z-hop physics
    if (this.jumping) {
      const g = this.vz > 0 ? KatanaPlayer.GRAVITY_RISE : KatanaPlayer.GRAVITY_FALL;
      this.vz -= g * dt;
      this.z += this.vz * dt;
      this.invincible = Math.max(this.invincible, KatanaPlayer.JUMP_IFRAME);
      if (this.z <= 0) {
        this.z = 0;
        this.vz = 0;
        this.jumping = false;
      }
    }

    // Dash movement
    if (this.dashTimer > 0) {
      const dashSpd = KatanaPlayer.DASH_DIST / KatanaPlayer.DASH_TIME;
      this.x += this.dashDir.x * dashSpd * dt;
      this.y += this.dashDir.y * dashSpd * dt;
      this.dashTimer -= dt;
      this.invincible = Math.max(this.invincible, KatanaPlayer.DASH_IFRAME);
      this.dashTrail.push({ x: this.x, y: this.y, alpha: 0.5 });
      if (this.dashTimer <= 0) {
        this.dashing = false;
        this.nearEnemyDuringDash = null;
      }
    } else {
      // WASD movement (identical semantics to old Player for wasd.test)
      this.dashing = false;
      const kb = (window.keyBindings) || {};
      const moveUp = kb.moveUp || ['w', 'arrowup'];
      const moveDown = kb.moveDown || ['s', 'arrowdown'];
      const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
      const moveRight = kb.moveRight || ['d', 'arrowright'];
      let dx = 0, dy = 0;
      if (moveUp.some(k => window.keys && window.keys[k])) dy = -1;
      if (moveDown.some(k => window.keys && window.keys[k])) dy = 1;
      if (moveLeft.some(k => window.keys && window.keys[k])) dx = -1;
      if (moveRight.some(k => window.keys && window.keys[k])) dx = 1;
      if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }
      this.x += dx * this.speed * (this.speedBuff || 1) * dt * 60;
      this.y += dy * this.speed * (this.speedBuff || 1) * dt * 60;
    }

    // Clamp to arena
    this.x = clamp(this.x, this.size / 2, W - this.size / 2);
    this.y = clamp(this.y, this.size / 2, H - this.size / 2);

    // Optional natural HP regen
    if (this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 0.02);

    // Aim toward mouse when not dashing
    if (!this.dashing) {
      this.angle = Math.atan2(
        (window.mouseY || H / 2) - this.y,
        (window.mouseX || W / 2) - this.x
      );
    }

    // Value-based size growth
    this.size = this.baseSize + Math.min(this.value * 0.3, 60);

    // Slash visual active flag
    this.slashActive = this.attackDuration > 0;

    // Fade dash trail
    this.dashTrail = this.dashTrail.filter(g => { g.alpha -= dt * 3; return g.alpha > 0; });
  }

  // ── Combat ──────────────────────────────────────────────────────────────

  shootPistol(angle) {
    if (this.perfectDodgeWindow > 0) {
      if (this.executeCounter(angle)) return true;
    }
    if (this.pistolCooldown > 0) return false;
    this.pistolCooldown = KatanaPlayer.PISTOL_CD;

    const muzzleLen = this.size * 0.3;
    const muzzleX = this.x + Math.cos(angle) * muzzleLen;
    const muzzleY = this.y + Math.sin(angle) * muzzleLen;

    // muzzle flash (cyan)
    for (let i = 0; i < 4; i++) {
      const a = angle + rand(-0.3, 0.3);
      state.particles.push(new Particle(
        muzzleX, muzzleY,
        Math.cos(a) * rand(4, 8), Math.sin(a) * rand(4, 8),
        rand(2, 5), '#00e5ff', rand(0.1, 0.3)
      ));
    }

    // hitscan to first enemy along angle
    const range = 600;
    let nearest = null, nearestProj = Infinity;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const dx = enemy.x - muzzleX;
      const dy = enemy.y - muzzleY;
      const proj = dx * Math.cos(angle) + dy * Math.sin(angle);
      if (proj > 0 && proj < range) {
        const perp = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
        if (perp < enemy.size * 0.6 + 6 && proj < nearestProj) {
          nearestProj = proj;
          nearest = enemy;
        }
      }
    }

    const beamEndX = nearest ? nearest.x : muzzleX + Math.cos(angle) * range;
    const beamEndY = nearest ? nearest.y : muzzleY + Math.sin(angle) * range;
    state.particles.push(new LaserTracer(muzzleX, muzzleY, beamEndX, beamEndY, '#00e5ff', 3));

    playGun();

    if (nearest) {
      const mult = (this.dmgBuff || 1) * (this.charCfg && this.charCfg.doubleDmg ? 2 : 1);
      const dmg = (KatanaPlayer.PISTOL_DMG + effectiveValue(this.value) * 0.3) * mult;
      nearest.takeDamage(dmg, this);
      playHit();
      if (nearest.dead) {
        this.killCounter++;
        this.spawnKillFinisher(nearest.x, nearest.y);
      }
    }
    return true;
  }

  swingSword(angle) {
    if (this.perfectDodgeWindow > 0) {
      if (this.executeCounter(angle)) return true;
    }
    if (this.swordCooldown > 0) return false;
    this.swordCooldown = KatanaPlayer.SWORD_CD;
    this.attackDuration = 0.28;
    this.slashAngle = angle;

    if (typeof playSlash === 'function') playSlash();
    else playHitConfirm(1);

    state.particles.push(new SlashTrail(this.x, this.y, angle, this.slashRadius, 1.2, '#00e5ff'));

    // full 360° hit test: every non-dead enemy within radius, once per swing
    const r = this.slashRadius;
    let hit = false;
    for (const enemy of [...state.enemies]) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < r + enemy.size * 0.5) {
        const mult = (this.dmgBuff || 1) * (this.charCfg && this.charCfg.doubleDmg ? 2 : 1);
        const dmg = (KatanaPlayer.SWORD_DMG + effectiveValue(this.value) * 0.2) * mult;
        enemy.takeDamage(dmg, this);
        playHit();
        hit = true;
        if (enemy.dead) {
          this.killCounter++;
          this.spawnKillFinisher(enemy.x, enemy.y);
        }
      }
    }
    return hit;
  }

  executeCounter(angle) {
    // pick target: the dash-tracked enemy, else nearest
    let target = this.nearEnemyDuringDash;
    if (!target) {
      let minDist = Infinity;
      for (const e of state.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < minDist) { minDist = d; target = e; }
      }
    }
    if (!target) return false;

    this.perfectDodgeWindow = 0;
    state.perfectDodgeTimeDilation = 0;

    const tAngle = Math.atan2(target.y - this.y, target.x - this.x);
    this.x = clamp(target.x - Math.cos(tAngle) * 35, this.size, W - this.size);
    this.y = clamp(target.y - Math.sin(tAngle) * 35, this.size, H - this.size);

    const counterDmg = KatanaPlayer.COUNTER_BASE + effectiveValue(this.value) * KatanaPlayer.COUNTER_SCALE;

    // gold cross lasers
    state.particles.push(new LaserTracer(this.x - 120, this.y - 120, this.x + 120, this.y + 120, '#ffd700', 8));
    state.particles.push(new LaserTracer(this.x - 120, this.y + 120, this.x + 120, this.y - 120, '#ffd700', 8));

    state.screenShake = 14;
    state.hitstop = 0.08;
    state.flashAlpha = 0.5;
    state.vignetteAlpha = 0.3;
    playCounterStinger();

    state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 25, '⚡ COUNTER STRIKE!', '#ffd700', 1.5, null, 28, true));

    target.takeDamage(counterDmg, this);
    state.combo = (state.combo || 0) + 3;
    state.comboTimer = 4.0;

    for (let i = 0; i < 30; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        target.x, target.y,
        Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 8), '#ffd700', rand(0.3, 0.8)
      ));
    }

    if (target.dead) {
      this.killCounter++;
      this.spawnKillFinisher(target.x, target.y);
    }
    return true;
  }

  // ── Kill finisher: built only from existing primitives ──────────────────
  spawnKillFinisher(x, y) {
    state.particles.push(new ExpandingRing(x, y, '#ffd700'));
    state.particles.push(new SlashTrail(x, y, 0, 80, 1.6, '#ffffff'));
    // two crossing laser tracers for extra flourish
    state.particles.push(new LaserTracer(x - 60, y - 60, x + 60, y + 60, '#ffd700', 3));
    state.particles.push(new LaserTracer(x - 60, y + 60, x + 60, y - 60, '#ffd700', 3));
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2);
      const col = rng() < 0.5 ? '#ffd700' : '#ffffff';
      state.particles.push(new Particle(
        x, y,
        Math.cos(a) * rand(3, 10), Math.sin(a) * rand(3, 10),
        rand(3, 7), col, rand(0.3, 0.7)
      ));
    }
    state.floatingTexts.push(new FloatingText(x, y - 30, 'FINISH', '#222', 0.6, null, 18));
  }

  // ── Dash (Spacebar) ───────────────────────────────────────────────────────
  dash() {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return;
    this.dashCooldown = KatanaPlayer.DASH_CD;
    this.dashTimer = KatanaPlayer.DASH_TIME;
    this.dashHitSet = new Set();

    const keys = window.keys || {};
    const kb = window.keyBindings || {};
    const moveUp = kb.moveUp || ['w', 'arrowup'];
    const moveDown = kb.moveDown || ['s', 'arrowdown'];
    const moveLeft = kb.moveLeft || ['a', 'arrowleft'];
    const moveRight = kb.moveRight || ['d', 'arrowright'];
    let dx = 0, dy = 0;
    if (moveUp.some(k => keys[k])) dy = -1;
    if (moveDown.some(k => keys[k])) dy = 1;
    if (moveLeft.some(k => keys[k])) dx = -1;
    if (moveRight.some(k => keys[k])) dx = 1;

    let angle;
    if (dx !== 0 || dy !== 0) {
      angle = Math.atan2(dy, dx);
    } else {
      angle = Math.atan2((window.mouseY || H / 2) - this.y, (window.mouseX || W / 2) - this.x);
    }
    this.dashDir = { x: Math.cos(angle), y: Math.sin(angle) };
    playDash();
    this.dashing = true;
    this.dashTrail.push({ x: this.x, y: this.y, alpha: 0.5 });
    this.invincible = Math.max(this.invincible, KatanaPlayer.DASH_IFRAME);
    if (this.charCfg && this.charCfg.phasing) this.phaseIntangible = true;

    // Perfect dodge check
    let closeEnemy = null;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < enemy.size + KatanaPlayer.DASH_NEAR_DIST) {
        closeEnemy = enemy;
        break;
      }
    }
    if (closeEnemy) {
      this.nearEnemyDuringDash = closeEnemy;
      this.perfectDodgeWindow = KatanaPlayer.PERFECT_DODGE_WINDOW;
      state.perfectDodgeTimeDilation = KatanaPlayer.PERFECT_DODGE_WINDOW;
      playPerfectDodge();
      state.floatingTexts.push(new FloatingText(this.x, this.y - 40, '⚡ PERFECT DODGE!', '#ffd700', 1.0, null, 22, true));
      for (let i = 0; i < 20; i++) {
        const a = rand(0, Math.PI * 2);
        state.particles.push(new Particle(
          this.x, this.y,
          Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8),
          rand(3, 6), '#ffd700', rand(0.3, 0.6)
        ));
      }
    }

    for (let i = 0; i < 12; i++) {
      const a = angle + rand(-1.2, 1.2);
      const spd = rand(2, 6);
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 8), '#00e5ff', rand(0.3, 0.6)
      ));
    }
  }

  // ── Jump (Shift) — Z-axis hop, no global gravity ─────────────────────────
  jump() {
    if (this.jumping || this.z > 0) return; // only if grounded
    this.jumping = true;
    this.vz = KatanaPlayer.JUMP_VZ;
    this.invincible = Math.max(this.invincible, KatanaPlayer.JUMP_IFRAME);
  }

  // ── Damage ────────────────────────────────────────────────────────────────
  takeDamage(dmg) {
    if (this.invincible > 0 || this.dashTimer > 0) return;
    if (this.shieldHp > 0) {
      const absorbed = Math.min(this.shieldHp, dmg);
      this.shieldHp -= absorbed;
      dmg -= absorbed;
      if (dmg <= 0) return;
    }
    if (this.charCfg && this.charCfg.valueHp) {
      this.value -= dmg;
      if (this.value < 0) {
        this.hp += this.value;
        this.value = 0;
        if (this.hp <= 0) {
          this.hp = 0;
          state.gameOver = true;
        }
      }
    } else {
      this.hp -= dmg;
      if (this.hp <= 0) {
        this.hp = 0;
        state.gameOver = true;
      }
    }
    this.invincible = 0.3;
    for (let i = 0; i < 10; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-4, 4), rand(-4, 4),
        rand(2, 5), '#c44', rand(0.3, 0.7)
      ));
    }
  }

  // ── Draw (reuses old Player aesthetic: bold serif '0' glyph + primitives) ─
  draw() {
    ctx.save();
    ctx.translate(this.x, this.y - this.z);

    const fontSize = this.size * 0.7;

    if (this.dashTrail && this.dashTrail.length > 0) {
      for (const ghost of this.dashTrail) {
        ctx.save();
        ctx.globalAlpha = ghost.alpha;
        ctx.fillStyle = '#999';
        ctx.font = `bold ${fontSize}px "Times New Roman", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('0', ghost.x - this.x, ghost.y - this.y);
        ctx.restore();
      }
    }

    for (const t of this.trail) {
      const alpha = t.life / 0.3 * 0.3;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(t.x - this.x, t.y - this.y);
      ctx.fillStyle = '#999';
      ctx.beginPath();
      ctx.arc(0, 0, t.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const stage = this.value < 10 ? 0 : this.value < 50 ? 1 : this.value < 200 ? 2 : 3;

    if (this.value > 0) {
      const glowSize = this.size * 0.4 + Math.min(this.value, 50);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowSize);
      grad.addColorStop(0, `rgba(0,0,0,${Math.min(this.value * 0.003, 0.15)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowSize, 0, Math.PI * 2);
      ctx.fill();
    }

    if (stage >= 1) {
      const auraSize = this.size * (0.6 + stage * 0.2);
      const auraAlpha = 0.03 + stage * 0.02 + Math.sin(Date.now() * 0.003) * 0.01;
      const auraGrad = ctx.createRadialGradient(0, 0, this.size * 0.3, 0, 0, auraSize);
      auraGrad.addColorStop(0, `rgba(0,0,0,${auraAlpha})`);
      auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(0, 0, auraSize, 0, Math.PI * 2);
      ctx.fill();

      const ringPulse = Math.sin(Date.now() * 0.003) * 0.5 + 0.5;
      for (let i = 0; i < stage; i++) {
        const r = this.size * (0.5 + i * 0.25 + ringPulse * 0.05);
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + i * 0.03})`;
        ctx.lineWidth = 1.5 - i * 0.3;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (this.invincible > 0 && Math.floor(this.invincible * 20) % 2 === 0) {
      ctx.globalAlpha = 0.5;
    }

    if (this.value > 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${Math.max(10, fontSize * 0.25) * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`+${Math.floor(this.value)}`, 0, -this.size * 0.3);
    }

    ctx.font = `bold ${fontSize * (state.textScale || 1)}px "Times New Roman", "Georgia", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const t = clamp(this.value / 100, 0, 1);
    ctx.fillStyle = `rgb(${lerp(30, 200, t)},${lerp(30, 160, t)},${lerp(30, 50, t)})`;

    ctx.save();
    if (this.slashActive) {
      // body visibly twists during the 360° spin: squash-stretch wobble
      const wob = Math.sin((1 - this.attackDuration / 0.28) * Math.PI);
      ctx.scale(1 + wob * 0.18, 1 - wob * 0.18);
    } else if (!this.dashing) {
      const breathe = 1 + Math.sin(Date.now() * 0.003) * 0.015;
      ctx.scale(breathe, breathe);
    }

    if (stage >= 2) {
      ctx.strokeStyle = `rgba(0,0,0,${0.2 + t * 0.3})`;
      ctx.lineWidth = 2;
      ctx.strokeText('0', 0, 2);
    }
    ctx.fillText('0', 0, 2);
    ctx.restore();

    if (this.shieldHp > 0) {
      ctx.strokeStyle = `rgba(0,0,0,${0.1 + Math.sin(Date.now() * 0.005) * 0.05})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (this.dmgBuff > 1) {
      ctx.shadowColor = '#666';
      ctx.shadowBlur = 15;
    }

    if (stage >= 3) {
      const crownPulse = Math.sin(Date.now() * 0.005) * 2;
      ctx.fillStyle = '#555';
      ctx.font = `${fontSize * 0.35 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText('◊', 0, -this.size * 0.35 + crownPulse);
    }

    ctx.restore();

    if (this.slashActive) {
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      // spin progress: full 2π over the 0.28s swing
      const progress = 1 - this.attackDuration / 0.28;
      const spin = this.slashAngle + progress * Math.PI * 2;

      // sweep trail: translucent wedge from the swing start to the current blade
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, this.slashRadius, this.slashAngle, spin);
      ctx.fillStyle = 'rgba(0,229,255,0.15)';
      ctx.fill();

      // katana blade: bright steel edge sweeping from the hand (34px) outward
      ctx.save();
      ctx.rotate(spin);
      ctx.lineCap = 'round';
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur = 15;
      ctx.strokeStyle = 'rgba(180,240,255,0.9)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(34, 0);
      ctx.lineTo(89, 0);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(34, 0);
      ctx.lineTo(89, 0);
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }
  }
}
