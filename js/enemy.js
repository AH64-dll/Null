import { ctx, W, H } from './canvas.js';
import { rand, randInt, dist, clamp, rng } from './utils.js';
import { Particle, DigitGlyph, FloatingText, AbsorbParticle, BombProjectile, BlackHoleZone } from './effects.js';
import { EnemyProjectile } from './enemy-projectile.js';
import { NUMBER_FONTS, ANOMALY_MODIFIERS, ENEMY_TYPES } from '../data/enemies.js';
import { BARKS, SHAKE_MAP, LEDGER_FRAGMENTS } from '../data/lore.js';
import { playHit, playKill, playBlock, playExplosion } from './audio.js';
import { state } from './state.js';
import { Pickup, Powerup, LedgerFragmentPickup } from './powerups.js';
import { INFINITY_MAX_GENERATIONS, MAX_ENEMIES_HARD_CAP, getClass, getHpMult, getDamageMult, pickEnemyType } from './enemy-utils.js';
export { getHpMult };
export class Enemy {
  constructor(value, x, y, forcedType) {
    this.x = x; this.y = y;
    this.value = value;
    this.type = forcedType || pickEnemyType(state.wave);
    this.anomaly = null;
    this.origType = this.type;
    const def = ENEMY_TYPES.find((t) => t.id === this.type) || ENEMY_TYPES[0];
    this.hp = value * def.hpMult + def.hpFlat;
    this.speed = def.speedMin + Math.min(value * def.speedScale, def.speedCap);
    this.size = def.sizeBase + Math.min(value * def.sizeScale, def.sizeCap);
    if (this.type === 'shooter' || this.type === 'kRanged') {
      this.shootTimer = def.shootInterval + rand(0, def.shootIntervalRand);
      this.preferredDist = def.preferredDistMin + rand(0, def.preferredDistRange);
    } else if (this.type === 'splitter' || this.type === 'fraction') {
      this.splitThreshold = def.splitThreshold;
      this.splitCount = def.splitCount;
    } else if (this.type === 'negative') {
      this.drainRadius = def.drainRadius;
      this.drainRate = def.drainRateMin + Math.min(value * def.drainRateScale, def.drainRateCap);
    } else if (this.type === 'imaginary') {
      this.phaseInterval = def.phaseInterval;
      this.phaseTimer = 0;
    } else if (this.type === 'prime') {
      this.comboRequired = def.comboRequired;
      this.comboCount = 0;
      this.vulnerableTimer = 0;
      this.primeHitBy = new Set();
      this.primeTimer = 0;
    } else if (this.type === 'exponent') {
      this.growthTimer = 0;
      this.growthInterval = def.growthInterval;
      this.growthFactor = def.growthFactor;
      this.growthCount = 0;
    } else if (this.type === 'infinity') {
      this.splitGenerations = INFINITY_MAX_GENERATIONS;
      this.generation = 0;
    } else if (this.type === 'shield') {
      this.shieldHp = def.shieldHpMin + value * def.shieldHpScale;
      this.maxShieldHp = this.shieldHp;
    } else if (this.type === 'dasher') {
      this.dashTimer = def.dashTimerMin + rand(0, def.dashTimerRand);
      this.dashWindup = 0;
      this.dashing = false;
      this.dashRange = def.dashRange;
    } else if (this.type === 'bomber') {
      this.bombTimer = def.bombTimerMin + rand(0, def.bombTimerRand);
    } else if (this.type === 'voidcaller') {
      this.voidTimer = def.voidTimerMin + rand(0, def.voidTimerRand);
    } else if (this.type === 'explosive') {
      this.fuseTimer = def.fuseTimer;
      this.ticking = false;
    } else if (this.type === 'kMelee') {
      this.meleeTimer = 0;
      this.meleeCooldown = def.meleeCooldown;
    }
    this.maxHp = this.hp;
    this.damage = (3 + value * 1.2) * 5;
    this._class = getClass(this.type);
    if (this._class !== 'fodder') {
      const hpMult = getHpMult();
      this.hp = Math.floor(this.hp * hpMult);
      this.maxHp = this.hp;
      this.damage = Math.floor(this.damage * getDamageMult());
    }
    if ((state ? state.wave : 0) >= 5 && rng() < 0.10 && this.type !== 'boss') {
      this.anomaly = ANOMALY_MODIFIERS[randInt(0, ANOMALY_MODIFIERS.length - 1)];
      this.hp = Math.floor(this.hp * 1.3);
      this.maxHp = this.hp;
    }
    // Triple HP
    this.hp = Math.floor(this.hp * 3);
    this.maxHp = this.hp;
    this.skillTimer = rand(3, 6);
    this.skillCooldown = 0;
    if (this.type === 'tank') {
      this.ledgerStacks = 0;
      this.lastHitTimer = 0;
    }
    if (this.type === 'shield') {
      this.fractureStacks = 3;
      this.maxFractureStacks = 3;
    }
    if (this.type === 'shooter') {
      this.splitFireCount = 0;
    }
    if (this.type === 'elite') {
      this.surgeCharge = 0;
      this.surgeCharging = false;
    }
    this.font = NUMBER_FONTS[randInt(0, NUMBER_FONTS.length - 1)];
    this.angle = rand(0, Math.PI * 2);
    this.wobble = rand(0, 100);
    this.hitFlash = 0;
    this.flashTimer = 0;
    this.dead = false;
    this.spawnTimer = 0.3;
    this.damageFlash = 0;
    this.dissolveTimer = 0;
    this.approachTimer = 0;
    this.contactCd = 0;
    this.displayNumber = this.generateDisplayNumber();
  }

  generateDisplayNumber() {
    if (this.value <= 9) return String(this.value);
    const symbols = ['∑', 'π', '√', '∞', 'Δ'];
    if (this.value >= 50 && rng() < 0.3) return symbols[randInt(0, symbols.length - 1)];
    if (this.value >= 20) {
      const parts = [];
      let v = this.value;
      while (v > 0 && parts.length < 3) {
        if (v >= 10 && rng() < 0.4) {
          const tens = Math.floor(v / 10) * 10;
          parts.push(tens);
          v -= tens;
        } else {
          parts.push(Math.floor(v));
          v = 0;
        }
      }
      return parts.join('+');
    }
    return String(this.value);
  }

  takeDamage(dmg, playerRef) {
    if (this.dead || this.dissolveTimer > 0) return false;
    playerRef = playerRef || state.player;

    if (this.type === 'prime') {
      if (this.vulnerableTimer > 0) {
      } else {
        if (!this.primeHitBy.has(playerRef)) {
          this.comboCount = 0;
          this.primeHitBy = new Set([playerRef]);
        }
        this.comboCount++;
        if (this.comboCount < this.comboRequired) {
          this.primeTimer = 1;
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `${this.comboCount}/${this.comboRequired}`, '#888', 0.5, null, 12));
          return false;
        }
        this.vulnerableTimer = 0.7;
        this.comboCount = 0;
        this.primeTimer = 1;
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'BREACH', '#111', 0.8, null, 16));
      }
    }

    if (this.type === 'shield' && this.shieldHp > 0) {
      this.shieldHp -= dmg;
      if (this.shieldHp > 0) {
        playBlock();
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, '🛡️ BLOCKED', '#00d2ff', 0.5, null, 12));
        for (let i = 0; i < 4; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(this.x, this.y, Math.cos(a) * 3, Math.sin(a) * 3, 3, '#00d2ff', 0.2));
        }
        return false;
      } else {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'SHIELD BROKEN!', '#00e5ff', 0.8, null, 16, true));
      }
    }

    if (this.type === 'imaginary' && this.phaseTimer > this.phaseInterval * 0.5) {
      return false;
    }

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      const reduction = 1 - this.ledgerStacks * 0.12;
      dmg = Math.floor(dmg * Math.max(0.25, reduction));
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `STACK −${this.ledgerStacks}`, '#555', 0.4, null, 10));
      this.ledgerStacks = 0;
    }
    if (this.type === 'shield' && this.fractureStacks > 0) {
      const reduction = 1 - this.fractureStacks * 0.12;
      dmg = Math.floor(dmg * Math.max(0.4, reduction));
      this.fractureStacks--;
      if (this.fractureStacks > 0) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `GUARD ${this.fractureStacks}/${this.maxFractureStacks}`, '#666', 0.4, null, 10));
      }
    }
    this.hp -= dmg;
    this.hitFlash = 0.3;
    this.flashTimer = 0.1;
    this.damageFlash = 0.08;
    state.hitstop = 0.03;

    if (this.origType === 'fraction' && this.hp <= this.maxHp * this.splitThreshold && this.hp > 0 && !this.fractionTriggered) {
      this.fractionTriggered = true;
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < this.splitCount; i++) {
        const e = new Enemy(halfVal, this.x + rand(-20, 20), this.y + rand(-20, 20), 'normal');
        e.size *= 0.5;
        e.hp = Math.max(2, Math.floor(this.maxHp * 0.25));
        e.maxHp = e.hp;
        state.enemies.push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, 'FRACTURE!', '#888', 0.8, null, 14));
    }

    for (let i = 0; i < 5; i++) {
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        rand(-3, 3), rand(-3, 3),
        rand(2, 5), '#555', rand(0.2, 0.5)
      ));
    }

    state.particles.push(new DigitGlyph(
      this.x + rand(-8, 8), this.y + rand(-8, 8),
      Math.floor(dmg), 16 + Math.min(Math.floor(dmg / 5), 8),
      '#c44', 0.8
    ));

    playHit();
    if (this.hp <= 0) {
      this.die(playerRef);
    }
    return true;
  }

  die(playerRef) {
    if (this.dead) return;
    this.dead = true;
    playerRef = playerRef || state.player;

    const shakeVal = SHAKE_MAP[this.origType] || 1;
    state.screenShake = Math.min(this.value * 0.05 * shakeVal, 3);
    playKill(playerRef ? playerRef.value : 0);

    if (this.origType === 'explosive') {
      playExplosion();
    }

    if (this.origType === 'splitter' && this.value > 3) {
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < 2; i++) {
        const e = new Enemy(halfVal, this.x + rand(-30, 30), this.y + rand(-30, 30), 'normal');
        e.size *= 0.65;
        e.hp = Math.max(3, Math.floor(e.hp * 0.6));
        e.maxHp = e.hp;
        state.enemies.push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, 'SPLIT!', '#666', 0.8, null, 16));
    }

    if (this.origType === 'infinity' && this.generation < this.splitGenerations
        && state.enemies.length < MAX_ENEMIES_HARD_CAP) {
      const childVal = Math.max(1, Math.floor(this.value * 0.6));
      for (let i = 0; i < 2; i++) {
        const e = new Enemy(childVal, this.x + rand(-25, 25), this.y + rand(-25, 25), 'infinity');
        e.size *= 0.7;
        e.generation = this.generation + 1;
        e.splitGenerations = this.splitGenerations;
        e.hp = Math.max(4, Math.floor(this.maxHp * 0.4));
        e.maxHp = e.hp;
        state.enemies.push(e);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - 30, '∞ ∞', '#555', 0.8, null, 16));
    }

    if (this.origType === 'fraction' && this.fractionTriggered === undefined) {
      this.fractionTriggered = true;
      const halfVal = Math.max(1, Math.floor(this.value / 2));
      for (let i = 0; i < 3; i++) {
        const e = new Enemy(halfVal, this.x + rand(-20, 20), this.y + rand(-20, 20), 'normal');
        e.size *= 0.55;
        e.hp = Math.max(2, Math.floor(e.maxHp * 0.3));
        e.maxHp = e.hp;
        state.enemies.push(e);
      }
    }

    if (this.anomaly === 'recursive') {
      const copyVal = Math.max(1, Math.floor(this.value * 0.3));
      const e = new Enemy(copyVal, this.x + rand(-15, 15), this.y + rand(-15, 15), this.origType);
      e.size *= 0.65;
      e.hp = Math.max(3, Math.floor(e.hp * 0.5));
      e.maxHp = e.hp;
      state.enemies.push(e);
    }

    if (!state.fragmentsPickedUp) state.fragmentsPickedUp = [];
    const uncollectedIds = LEDGER_FRAGMENTS.filter(f => !state.fragmentsPickedUp.includes(f.id)).map(f => f.id);
    if (uncollectedIds.length > 0) {
      const dropChance = (state.wave >= 5 && state.wave % 5 === 0) ? 0.15 : 0.03;
      if (rng() < dropChance) {
        const fragId = uncollectedIds[randInt(0, uncollectedIds.length - 1)];
        state.pickups.push(new LedgerFragmentPickup(this.x + rand(-10, 10), this.y + rand(-10, 10), fragId));
      }
    }

    let absorbed = state.comboMilestones.has(10) ? Math.floor(this.value * 2) : this.value;
    if (playerRef.charCfg && playerRef.charCfg.absorbMult) absorbed = Math.floor(absorbed * playerRef.charCfg.absorbMult);
    playerRef.value += absorbed;
    playerRef.maxHp += absorbed * 0.1;
    if (playerRef.lifestealPct > 0) {
      playerRef.hp = Math.min(playerRef.maxHp, playerRef.hp + playerRef.maxHp * playerRef.lifestealPct);
    }
    state.score += absorbed * 10;
    state.kills++;
    state.combo++;
    state.comboTimer = Math.max(state.comboTimer, 2);

    if (this.anomaly) {
      // Bounded anomaly kill feedback: no full-screen flash, 50ms hitstop tick,
      // shake capped at 4, and a compact dark burst (was 68 particles).
      state.screenShake = Math.min(this.value * 0.08, 4);
      state.hitstop = Math.max(state.hitstop || 0, 0.05);
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2);
        const spd = rand(5, 15);
        state.particles.push(new Particle(
          this.x + rand(-8, 8), this.y + rand(-8, 8),
          Math.cos(a) * spd, Math.sin(a) * spd,
          rand(3, 10), ['#222','#444','#666','#888','#111'][randInt(0, 4)], rand(0.8, 2.0)
        ));
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        state.particles.push(new Particle(
          this.x + Math.cos(a) * 5, this.y + Math.sin(a) * 5,
          Math.cos(a) * rand(8, 16), Math.sin(a) * rand(8, 16),
          rand(5, 12), '#111', rand(0.6, 1.5)
        ));
      }
    }

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * (1 + this.value * 0.1),
        Math.sin(a) * (1 + this.value * 0.1),
        rand(2, 4), '#888', rand(0.3, 0.6)
      ));
    }

    for (let i = 0; i < 8; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(2, 8);
      state.particles.push(new Particle(
        this.x + rand(-5, 5), this.y + rand(-5, 5),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 8),
        ['#222', '#444', '#666', '#888'][randInt(0, 3)],
        rand(0.5, 1.2)
      ));
    }

    const numParts = this.displayNumber.split('');
    for (let i = 0; i < numParts.length; i++) {
      state.floatingTexts.push(new FloatingText(
        this.x + rand(-20, 20), this.y + rand(-20, 20),
        numParts[i], '#333', rand(0.8, 1.5), playerRef
      ));
    }

    if (BARKS[this.origType]) {
      state.floatingTexts.push(new FloatingText(
        this.x, this.y - this.size - 10,
        BARKS[this.origType], '#999', 2.0, null, 12
      ));
    }

    // Only the two most significant absorbed digits (a couple of glyphs is
    // enough to read the absorb — was one glyph per digit, up to 6).
    const digits = String(absorbed).split('').slice(0, 2);
    for (let i = 0; i < digits.length; i++) {
      const glyph = new DigitGlyph(
        this.x + rand(-10, 10), this.y + rand(-20, -10) - i * 2,
        digits[i], rand(22, 30), '#222', rand(1.0, 1.5)
      );
      glyph.vx = rand(-2, 2);
      glyph.vy = rand(-5, -2) - i * 0.5;
      state.particles.push(glyph);
    }

    for (let i = 0; i < 4; i++) {
      state.particles.push(new AbsorbParticle(
        this.x + rand(-10, 10), this.y + rand(-10, 10), playerRef
      ));
    }

    playerRef.hp = Math.min(playerRef.maxHp, playerRef.hp + 0.5);
    playerRef.killCounter++;

    if (rng() < 0.15) {
      state.pickups.push(new Pickup(
        this.x + rand(-30, 30), this.y + rand(-30, 30),
        rng() < 0.5 ? 'hp' : 'value'
      ));
    }
    if (rng() < 0.1) {
      state.pickups.push(new Pickup(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        'medkit'
      ));
    }
    if (rng() < 0.05) {
      state.powerups.push(new Powerup(
        this.x + rand(-20, 20), this.y + rand(-20, 20),
        ['dmg', 'speed', 'shield'][randInt(0, 2)]
      ));
    }

    this.dissolveTimer = 0.4;
  }

  explode() {
    if (this.dead) return;
    this.dead = true;
    this.dissolveTimer = 0;
    const range = 160;
    const player = state.player;
    if (player && Math.hypot(player.x - this.x, player.y - this.y) < range + player.size * 0.5) {
      player.takeDamage(this.damage * 2);
    }
    state.screenShake = Math.min(state.screenShake + 4, 8);
    state.flashAlpha = Math.max(state.flashAlpha || 0, 0.2);
    for (let i = 0; i < 20; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        this.x, this.y,
        Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 7), '#c44', rand(0.3, 0.7)
      ));
    }
    state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, 'DETONATE', '#c44', 0.8, null, 16));
  }

  update(dt) {
    if (this.dead && this.dissolveTimer <= 0) return false;
    if (this.dissolveTimer > 0) {
      this.dissolveTimer -= dt;
      if (this.dissolveTimer <= 0) this.dissolveTimer = 0;
      return true;
    }
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    if (this.flashTimer > 0) this.flashTimer -= dt;
    if (this.spawnTimer > 0) this.spawnTimer -= dt;
    if (this.damageFlash > 0) this.damageFlash -= dt;
    this.wobble += dt * 2;
    this.contactCd = Math.max(0, (this.contactCd || 0) - dt);
    this.approachTimer += dt;

    const wobbleAmp = this.type === 'shooter' || this.type === 'tank' ? 0.1 : 0.2;
    this.x += Math.sin(this.wobble) * wobbleAmp * dt * 60;
    this.y += Math.cos(this.wobble * 0.7) * wobbleAmp * dt * 60;

    const player = state.player;
    if (!player) return true;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);

    const _origSpd = this.speed;
    if (this.slowTimer > 0) { this.slowTimer -= dt; this.speed = _origSpd * (this.slowFactor || 0.5); }

    this.useSkills(dt, player, d);

    if (this.type === 'shooter') {
      this.shootTimer -= dt;
      if (d > 0) {
        if (d > this.preferredDist) {
          this.x += (dx / d) * this.speed * 0.8 * dt * 60;
          this.y += (dy / d) * this.speed * 0.8 * dt * 60;
        } else if (d < this.preferredDist * 0.5) {
          this.x -= (dx / d) * this.speed * 0.6 * dt * 60;
          this.y -= (dy / d) * this.speed * 0.6 * dt * 60;
        }
        this.angle = Math.atan2(dy, dx);
      }
      if (this.shootTimer <= 0 && d < 500) {
        const count = this.splitFireCount > 0 ? 3 : 1;
        this.shootTimer = 2.0 + rand(0, 0.5);
        if (this.splitFireCount > 0) this.splitFireCount--;
        const baseAngle = Math.atan2(player.y - this.y, player.x - this.x);
        for (let i = 0; i < count; i++) {
          const angle = count === 1 ? baseAngle : baseAngle + (i - 1) * 0.25;
          state.projectiles.push(new EnemyProjectile(this.x, this.y, angle, this.value));
        }
      }
    } else if (this.type === 'negative') {
      if (d < this.drainRadius && player.value > 0) {
        const drainAmt = this.drainRate * dt;
        player.value = Math.max(0, player.value - drainAmt);
        state.score = Math.max(0, state.score - drainAmt * 5);
        for (let i = 0; i < 2; i++) {
          state.particles.push(new Particle(
            player.x + rand(-5, 5), player.y + rand(-5, 5),
            rand(-1, 1), rand(-1, 1),
            rand(2, 4), 'rgba(100,100,100,0.3)', rand(0.3, 0.6)
          ));
        }
        this._drainTick = (this._drainTick || 0) - dt;
        if (this._drainTick <= 0) {
          this._drainTick = 0.25;
          state.floatingTexts.push(new FloatingText(player.x, player.y - player.size - 12, `−${Math.round(drainAmt * 4)}`, 'rgba(100,100,100,0.85)', 0.5, null, 12));
        }
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'imaginary') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phaseTimer = this.phaseInterval;
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.8;
    } else if (this.type === 'prime') {
      this.vulnerableTimer -= dt;
      this.primeTimer -= dt;
      if (this.primeTimer <= 0) {
        this.comboCount = 0;
        this.primeHitBy = new Set();
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'exponent') {
      this.growthTimer -= dt;
      if (this.growthTimer <= 0) {
        this.growthTimer = this.growthInterval;
        this.growthCount++;
        this.size *= this.growthFactor;
        this.maxHp = Math.floor(this.maxHp * this.growthFactor);
        this.hp = Math.min(this.hp + Math.floor(this.maxHp * 0.1), this.maxHp);
        this.speed *= 1.05;
        if (this.growthCount <= 3) {
          state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `×${this.growthFactor.toFixed(2)}`, '#888', 0.8, null, 14));
        }
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'infinity') {
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.2;
    } else if (this.type === 'dasher') {
      this.dashTimer -= dt;
      if (this.dashWindup > 0) {
        this.dashWindup -= dt;
        if (this.dashWindup <= 0) {
          this.dashing = true;
          this.dashSpeed = this.dashRange / 0.15;
          const pdx = player.x - this.x;
          const pdy = player.y - this.y;
          const pd = Math.hypot(pdx, pdy);
          if (pd > 0) {
            this.dashTargetX = this.x + (pdx / pd) * this.dashRange;
            this.dashTargetY = this.y + (pdy / pd) * this.dashRange;
          } else {
            this.dashTargetX = this.x;
            this.dashTargetY = this.y;
          }
          for (let i = 0; i < 8; i++) {
            state.particles.push(new Particle(this.x, this.y, rand(-6, 6), rand(-6, 6), rand(2, 4), '#666', rand(0.2, 0.4)));
          }
        }
      } else if (this.dashing) {
        const ddx = this.dashTargetX - this.x;
        const ddy = this.dashTargetY - this.y;
        const dd = Math.hypot(ddx, ddy);
        const step = this.dashSpeed * dt * 60;
        if (dd <= step) {
          this.x = this.dashTargetX;
          this.y = this.dashTargetY;
          this.dashing = false;
          this.dashTimer = rand(3, 5);
        } else {
          this.x += (ddx / dd) * step;
          this.y += (ddy / dd) * step;
        }
        this.angle += dt * 0.5;
      } else {
        if (this.dashTimer <= 0) {
          this.dashTimer = rand(3, 5);
          this.dashWindup = 0.6;
        }
        if (d > 0) {
          this.x += (dx / d) * this.speed * dt * 60;
          this.y += (dy / d) * this.speed * dt * 60;
        }
      }
    } else if (this.type === 'bomber') {
      this.bombTimer -= dt;
      if (this.bombTimer <= 0) {
        this.bombTimer = rand(4, 6);
        state.projectiles.push(new BombProjectile(this.x, this.y, this.value));
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'voidcaller') {
      this.voidTimer -= dt;
      if (this.voidTimer <= 0) {
        this.voidTimer = rand(6, 8);
        const targetX = player.x + rand(-100, 100);
        const targetY = player.y + rand(-100, 100);
        state.projectiles.push(new BlackHoleZone(clamp(targetX, 30, W - 30), clamp(targetY, 30, H - 30), this.value));
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else if (this.type === 'elite') {
      if (this.surgeCharging) {
        this.surgeCharge -= dt;
        if (this.surgeCharge <= 0) {
          this.surgeCharging = false;
          state.screenShake = Math.min(state.screenShake + 2, 6);
          for (let i = 0; i < 20; i++) {
            const a = rand(0, Math.PI * 2);
            state.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(3, 8), Math.sin(a) * rand(3, 8), rand(3, 6), '#666', rand(0.3, 0.7)));
          }
          const surgeD = this.size * 3;
          const sd = Math.hypot(player.x - this.x, player.y - this.y);
          if (sd < surgeD && !(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
            player.takeDamage(this.damage * 0.6);
            const pushAngle = Math.atan2(player.y - this.y, player.x - this.x);
            player.x += Math.cos(pushAngle) * 30;
            player.y += Math.sin(pushAngle) * 30;
            state.floatingTexts.push(new FloatingText(player.x, player.y - 20, 'SURGE', '#c44', 0.6, null, 14));
          }
        }
      } else {
        if (this.skillTimer <= 0 && d < this.size * 4) {
          this.skillTimer = rand(4, 7);
          this.surgeCharging = true;
          this.surgeCharge = 0.6;
        }
        if (d > 0) {
          this.x += (dx / d) * this.speed * dt * 60;
          this.y += (dy / d) * this.speed * dt * 60;
        }
        this.angle += dt * 0.5;
      }
    } else if (this.type === 'kMelee') {
      this.meleeCooldown -= dt;
      if (this.meleeTimer > 0) this.meleeTimer -= dt;
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
      const reach = this.size + player.size * 0.5 + 6;
      if (d < reach) {
        if (this.meleeCooldown <= 0) {
          this.meleeTimer = 0.18;
          player.takeDamage(this.damage * 0.4);
          this.meleeCooldown = 0.8;
          const pushA = Math.atan2(dy, dx);
          this.x -= Math.cos(pushA) * 6;
          this.y -= Math.sin(pushA) * 6;
        }
      }
    } else if (this.type === 'kRanged') {
      this.shootTimer -= dt;
      if (d > 0) {
        if (d > this.preferredDist) {
          this.x += (dx / d) * this.speed * 0.8 * dt * 60;
          this.y += (dy / d) * this.speed * 0.8 * dt * 60;
        } else if (d < this.preferredDist * 0.5) {
          this.x -= (dx / d) * this.speed * 0.6 * dt * 60;
          this.y -= (dy / d) * this.speed * 0.6 * dt * 60;
        }
        this.angle = Math.atan2(dy, dx);
      }
      if (this.shootTimer <= 0 && d < 500) {
        const angle = Math.atan2(player.y - this.y, player.x - this.x);
        state.projectiles.push(new EnemyProjectile(this.x, this.y, angle, this.value));
        this.shootTimer = this.shootInterval || 1.8;
      }
      this.angle += dt * 0.3;
    } else if (this.type === 'explosive') {
      this.fuseTimer -= dt;
      if (this.fuseTimer <= 0) {
        this.explode();
        return true;
      }
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    } else {
      if (d > 0) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
      this.angle += dt * 0.5;
    }

    this.x = clamp(this.x, -20, W + 20);
    this.y = clamp(this.y, -20, H + 20);

    // Edge redirect: if at clamped edge, nudge toward player
    if (player) {
      if ((this.x <= -15 || this.x >= W + 15) || (this.y <= -15 || this.y >= H + 15)) {
        const pdx = player.x - this.x;
        const pdy = player.y - this.y;
        const pd = Math.hypot(pdx, pdy);
        if (pd > 0) {
          this.x += (pdx / pd) * this.speed * 0.5 * dt * 60;
          this.y += (pdy / pd) * this.speed * 0.5 * dt * 60;
        }
      }
    }

    const finalD = Math.hypot(player.x - this.x, player.y - this.y);
    if (finalD < this.size * 0.5 + player.size * 0.5 && this.contactCd <= 0) {
      if (!(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        player.takeDamage(this.damage * 0.3);
        if (this.type === 'negative') {
          player.ledgerDeficit = 3.0;
        }
        this.contactCd = 0.5;
      }
    }

    this.speed = _origSpd;
    return true;
  }

  useSkills(dt, player, d) {
    this.skillTimer -= dt;
    if (this.skillTimer > 0) return;

    if (this.type === 'normal') {
      this.skillTimer = rand(4, 7);
      const count = rng() < 0.5 ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const fx = this.x + rand(-40, 40);
        const fy = this.y + rand(-40, 40);
        const fodder = new Enemy(1, fx, fy, 'fast');
        fodder.size = 14;
        fodder.hp = 1;
        fodder.maxHp = 1;
        fodder.displayNumber = String(this.value % 10 + 1);
        state.enemies.push(fodder);
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '+1', '#888', 0.6, null, 12));
    }

    if (this.type === 'tank') {
      this.skillTimer = rand(3, 5);
      this.ledgerStacks = Math.min(5, (this.ledgerStacks || 0) + 1);
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `LEDGER ×${this.ledgerStacks}`, '#555', 0.5, null, 11));
    }

    if (this.type === 'shooter') {
      this.skillTimer = rand(5, 8);
      this.splitFireCount = 3;
    }
  }

  draw() {
    if (this.dead && this.dissolveTimer <= 0) return;
    ctx.save();
    ctx.translate(this.x, this.y);

    if (this.spawnTimer > 0) {
      const spawnProgress = 1 - (this.spawnTimer / 0.3);
      ctx.globalAlpha = spawnProgress;
      const spawnScale = 0.5 + spawnProgress * 0.5;
      ctx.scale(spawnScale, spawnScale);
    }

    if (this.type === 'elite') {
      const eliteGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, this.size * 1.5);
      eliteGrad.addColorStop(0, 'rgba(180, 150, 50, 0.12)');
      eliteGrad.addColorStop(1, 'rgba(180, 150, 50, 0)');
      ctx.fillStyle = eliteGrad;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.hitFlash > 0) ctx.globalAlpha = 0.5;

    const bgSize = this.size * 0.9;
    ctx.strokeStyle = `rgba(0,0,0,${this.hitFlash > 0 ? 0.15 : 0.06})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
    ctx.stroke();

    if (this.type === 'fast') {
      ctx.strokeStyle = 'rgba(0,0,0,0.04)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'tank') {
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'fraction') {
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'negative') {
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 1.1, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'imaginary') {
      if (this.phaseTimer > this.phaseInterval * 0.5) {
        ctx.globalAlpha = 0.3;
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.05)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'prime') {
      const primePulse = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + primePulse * 0.08})`;
      ctx.lineWidth = this.vulnerableTimer > 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 3, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'exponent') {
      const growthRing = Math.min(this.growthCount, 3);
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + growthRing * 0.02})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + growthRing * 4, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'infinity') {
      const infPulse = Math.sin(Date.now() * 0.004) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + infPulse * 0.06})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.65, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'shooter') {
      // Wind-up telegraph before Split Fire triggers, so the spread is dodgeable on read.
      if (this.shootTimer < 0.5) {
        const tp = 1 - this.shootTimer / 0.5;
        ctx.strokeStyle = `rgba(180,80,40,${0.08 + tp * 0.22})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 6 + tp * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'splitter') {
      // Hairline cracks that grow as it takes damage, so the split reads ahead of time.
      const dmgPct = 1 - this.hp / this.maxHp;
      const cracks = Math.floor(dmgPct * 4);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      for (let i = 0; i < cracks; i++) {
        const a = (i / 4) * Math.PI * 2 + this.size;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * bgSize, Math.sin(a) * bgSize);
        ctx.stroke();
      }
    } else if (this.type === 'bomber') {
      if (this.bombTimer < 1.0) {
        const bp = 1 - this.bombTimer / 1.0;
        ctx.strokeStyle = `rgba(136,68,68,${0.1 + bp * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3 + bp * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      const bombPulse = Math.sin(Date.now() * 0.008) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(136,68,68,${0.05 + bombPulse * 0.08})`;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (this.type === 'explosive') {
      const fz = Math.sin(Date.now() * 0.01) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(200,40,40,${0.08 + fz * 0.25})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + fz * 4, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'dasher') {
      if (this.dashWindup > 0) {
        const wp = 1 - this.dashWindup / 0.6;
        ctx.strokeStyle = `rgba(100,100,100,${0.1 + wp * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, bgSize + 3 + wp * 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.type === 'voidcaller') {
      const vp = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(20,20,20,${0.06 + vp * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(20,20,20,${0.04 + vp * 0.06})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (this.type === 'elite') {
      const ep = Math.sin(Date.now() * 0.006) * 0.5 + 0.5;
      ctx.strokeStyle = `rgba(150,40,40,${0.06 + ep * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.type === 'kMelee') {
      // Jagged double ring + crosshair tick to signal a sword enemy (dark, no new palette).
      ctx.strokeStyle = 'rgba(0,0,0,0.10)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 8, 0, Math.PI * 2);
      ctx.stroke();
      const tick = 3 + (this.meleeTimer > 0 ? 3 : 0);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -(bgSize + 8));
      ctx.lineTo(0, -(bgSize + 8 - tick));
      ctx.moveTo(bgSize + 8, 0);
      ctx.lineTo(bgSize + 8 - tick, 0);
      ctx.stroke();
    } else if (this.type === 'kRanged') {
      // Subtle always-on sight ring + tick to signal a gunner (dark palette only).
      ctx.strokeStyle = 'rgba(0,0,0,0.07)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.20)';
      ctx.lineWidth = 1;
      const sight = bgSize + 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(this.angle) * sight, Math.sin(this.angle) * sight);
      ctx.lineTo(Math.cos(this.angle) * (sight + 4), Math.sin(this.angle) * (sight + 4));
      ctx.stroke();
    }

    if (this.anomaly) {
      const glitch = rng() < 0.1 ? 2 : 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.08 + glitch * 0.04})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([glitch > 0 ? 1 : 3, glitch > 0 ? 2 : 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + glitch, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      ctx.strokeStyle = `rgba(0,0,0,${0.03 * this.ledgerStacks})`;
      ctx.lineWidth = this.ledgerStacks;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 4 + this.ledgerStacks * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.type === 'shield' && this.fractureStacks < this.maxFractureStacks) {
      ctx.strokeStyle = `rgba(100,100,100,${0.04 * (this.maxFractureStacks - this.fractureStacks)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (this.type === 'elite' && this.surgeCharging) {
      const surgePct = 1 - this.surgeCharge / 0.6;
      ctx.strokeStyle = `rgba(180,60,60,${0.08 + surgePct * 0.12})`;
      ctx.lineWidth = 2 + surgePct * 3;
      ctx.beginPath();
      ctx.arc(0, 0, bgSize + 5 + surgePct * this.size * 2, 0, Math.PI * 2 * surgePct);
      ctx.stroke();
    }

    if (this.flashTimer > 0) {
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = Math.min(this.flashTimer * 6, 0.8);
      ctx.beginPath();
      ctx.arc(0, 0, this.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (this.dissolveTimer > 0) {
      const progress = 1 - this.dissolveTimer / 0.4;
      ctx.save();
      ctx.globalAlpha = 1 - progress;
      ctx.scale(1 - progress * 0.5, 1 - progress * 0.5);
      ctx.fillStyle = `rgba(255,255,255,${progress * 0.6})`;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1 + progress * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const hpW = this.size * 1.2;
    const hpH = 3;
    const hpY = -this.size * 0.8;
    ctx.fillStyle = '#ddd';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = this.type === 'tank' ? '#555' : '#333';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);

    const fontSize = Math.max(14, this.size * 0.5);
    ctx.font = `${fontSize * (state.textScale || 1)}px ${this.font}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = this.hitFlash > 0 ? '#c44' : '#333';
    ctx.fillText(this.displayNumber, 0, 1);

    if (this.damageFlash > 0) {
      ctx.globalAlpha = this.damageFlash / 0.08 * 0.6;
      ctx.fillStyle = '#fff';
      ctx.fillText(this.displayNumber, 0, 1);
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = '#999';
    ctx.font = `${fontSize * 0.4 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(`(${this.value})`, 0, this.size * 0.2);

    if (this.type === 'tank' && this.ledgerStacks > 0) {
      const dr = Math.min(this.ledgerStacks * 15, 60);
      ctx.fillStyle = '#555';
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`−${dr}%`, 0, hpY - 3);
    }
    if (this.type === 'prime' && this.vulnerableTimer > 0) {
      ctx.fillStyle = '#a40';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${this.comboRequired - this.comboCount} more`, 0, hpY - 3);
    }

    ctx.restore();
  }
}


