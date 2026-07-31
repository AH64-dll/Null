import { ctx, W, H } from './canvas.js';
import { rand, randInt, rng } from './utils.js';
import { Particle, FloatingText } from './effects.js';
import { Enemy } from './enemy.js';
import { NUMBER_FONTS } from '../data/enemies.js';
import { BOSS_ENCOUNTER_LINES, BOSS_DEFEAT_LINES } from '../data/lore.js';
import { playKill, playBossPhaseStinger } from './audio.js';
import { state } from './state.js';
import { hideBossNameplate } from './ui.js';

export const BOSS_IDENTITIES = {
  5:  { symbol: '+', name: 'The Adder',         symbolLabel: '+ ADDER' },
  10: { symbol: '−', name: 'The Subtractor',    symbolLabel: '− SUBTRACTOR' },
  15: { symbol: '×', name: 'Multiplier Court',  symbolLabel: '× MULTIPLIER' },
  20: { symbol: '÷', name: 'The Divider',       symbolLabel: '÷ DIVIDER' },
  25: { symbol: '?', name: 'UNDEFINED',         symbolLabel: '? UNDEFINED' }
};

export class Boss {
  constructor(value, x, y, wave) {
    this.x = x; this.y = y;
    this.value = value;
    this.wave = wave;
    const bossWave = wave - (wave % 5) || 5;
    this.identity = BOSS_IDENTITIES[bossWave] || BOSS_IDENTITIES[5];
    this.hp = value * 10;
    this.maxHp = this.hp;
    this.size = 60 + Math.min(value * 0.3, 40);
    this.speed = 0.4 + Math.min(value * 0.005, 0.6);
    this.damage = (5 + value * 0.5) * 5;
    this.type = 'boss';
    this.font = NUMBER_FONTS[randInt(0, NUMBER_FONTS.length - 1)];
    this.angle = 0;
    this.wobble = rand(0, 100);
    this.hitFlash = 0;
    this.dead = false;
    this.phase = 1;
    this.attackTimer = 2.0 + rand(0, 1);
    this.displayNumber = this.identity.symbol;
    this.chargeDir = 0;
    this.charging = false;
    this.chargeTimer = 0;
    this.summonTimer = 0;
    this.splitTriggered = false;
    this.hazardTimer = 0;
    this.hazards = [];
    this.undefinedTimer = 0;
    this.undefinedTarget = randInt(10, 100);
    this.undefinedInvulnTimer = 0;
    this.transitioning = false;
    this.phaseTransitionTimer = 0;
    this.telegraphTimer = 0;
  }

  takeDamage(dmg, playerRef) {
    if (this.dead) return false;
    playerRef = playerRef || state.player;
    const bossWave = this.wave - (this.wave % 5) || 5;
    if (bossWave === 25 && this.undefinedInvulnTimer <= 0) {
      const val = Math.floor(playerRef ? playerRef.value : 0);
      if (Math.abs(val - this.undefinedTarget) > 5) {
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `≠ ${this.undefinedTarget}`, '#bbb', 0.3, null, 14));
        return true;
      }
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 30, `= ${this.undefinedTarget}`, '#444', 0.5, null, 16));
      this.undefinedInvulnTimer = 1.0;
    }
    this.hp -= dmg * 0.5;
    this.hitFlash = 0.1;
    state.hitstop = 0.05;
    for (let i = 0; i < 8; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-5, 5), rand(-5, 5),
        rand(3, 7), '#444', rand(0.2, 0.5)
      ));
    }
    if (this.hp <= 0) this.die(playerRef);
    return true;
  }

  die(playerRef) {
    if (this.dead) return;
    playerRef = playerRef || state.player;
    this.dead = true;

    const remainingBosses = state.enemies.filter(e => e instanceof Boss && !e.dead && e !== this);
    if (this.splitTriggered) {
      if (remainingBosses.length === 0) {
        state.bossActive = false;
      }
      return;
    }
    if (remainingBosses.length === 0) {
      state.bossActive = false;
    }
    
    state.bossesDefeated = (state.bossesDefeated || 0) + 1;
    state.screenShake = 10;
    state.flashAlpha = 0.6;
    state.hitstop = 0.15;
    state.cameraZoom = 2.0;
    hideBossNameplate();

    const absorbed = this.value * 3;
    playerRef.value += absorbed;
    playerRef.maxHp += absorbed * 0.2;
    state.score += absorbed * 20;
    state.kills++;
    state.combo += 5;
    state.comboTimer = 3;

    for (let i = 0; i < 60; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(3, 12);
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(4, 12),
        ['#222', '#444', '#666', '#888'][randInt(0, 3)],
        rand(0.8, 2.0)
      ));
    }

    const bossWave = state.wave - (state.wave % 5) || 5;
    const defLine = BOSS_DEFEAT_LINES[bossWave] || '...it returns to nothing.';
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 90, defLine, '#777', 3.0, null, 16));
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `ABSORBED! +${absorbed}`, '#111', 2.5, null, 36));
    playKill(playerRef ? playerRef.value : 0);
    setTimeout(() => playKill(playerRef ? playerRef.value : 0), 150);
  }

  update(dt) {
    if (this.dead) return false;
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    if (this.telegraphTimer > 0) this.telegraphTimer -= dt;
    this.wobble += dt * 2;

    const player = state.player;
    if (!player) return true;
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const d = Math.hypot(dx, dy);
    const bossWave = this.wave - (this.wave % 5) || 5;

    if (this.hp <= this.maxHp * 0.5 && this.phase === 1 && !this.transitioning && bossWave !== 15) {
      this.transitioning = true;
      this.phaseTransitionTimer = 1.0;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 40, '⚠ WARNING', '#ff4444', 1.2, null, 32));
    }
    if (this.transitioning) {
      this.phaseTransitionTimer -= dt;
      if (this.phaseTransitionTimer <= 0) {
        this.transitioning = false;
        this.phase = 2;
        playBossPhaseStinger();
        state.screenShake = 15;
        state.flashAlpha = 0.8;
        state.hitstop = 0.12;
        state.floatingTexts.push(new FloatingText(W / 2, H / 2, '⚠ PHASE 2: UNLEASHED', '#ff2222', 1.5, null, 36));
        for (let i = 0; i < 40; i++) {
          const a = rand(0, Math.PI * 2);
          state.particles.push(new Particle(
            this.x, this.y, Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
            rand(3, 8), '#ff4444', rand(0.3, 0.6)
          ));
        }
      }
    }

    if (this.charging) {
      this.x += Math.cos(this.chargeDir) * this.speed * 4 * dt * 60;
      this.y += Math.sin(this.chargeDir) * this.speed * 4 * dt * 60;
      this.chargeTimer -= dt;
      if (this.chargeTimer <= 0) this.charging = false;
    } else {
      this.attackTimer -= dt;
      if (this.attackTimer <= 0 && d < 350) {
        this.chargeDir = Math.atan2(dy, dx);
        this.charging = true;
        this.telegraphTimer = 0.15;
        this.chargeTimer = 0.3 + rand(0, 0.2);
        this.attackTimer = (bossWave === 25 ? 1.5 : 2.5) + rand(0, 1);
        state.cameraZoom = Math.max(state.cameraZoom || 0, 0.6);
        for (let i = 0; i < 10; i++) {
          state.particles.push(new Particle(
            this.x + rand(-10, 10), this.y + rand(-10, 10),
            rand(-1, 1), rand(-1, 1),
            rand(3, 8), '#666', rand(0.4, 0.8)
          ));
        }
      }
      if (d > 0 && !this.charging) {
        this.x += (dx / d) * this.speed * dt * 60;
        this.y += (dy / d) * this.speed * dt * 60;
      }
    }

    if (bossWave === 5) {
      this.summonTimer -= dt;
      if (this.summonTimer <= 0 && state.enemies.length < 12) {
        this.summonTimer = 4.0;
        const minion = new Enemy(Math.max(1, Math.floor(this.value * 0.15)), this.x + rand(-40, 40), this.y + rand(-40, 40), 'normal');
        state.enemies.push(minion);
      }
    }

    if (bossWave === 10) {
      if (d < 150 && player.value > 0 && !(player.invincible > 0)) {
        const drainAmt = 1.5 * dt;
        player.value = Math.max(0, player.value - drainAmt);
        for (let i = 0; i < 3; i++) {
          state.particles.push(new Particle(
            player.x + rand(-8, 8), player.y + rand(-8, 8),
            rand(-1, 1), rand(-1, 1),
            rand(2, 4), 'rgba(100,80,80,0.3)', rand(0.3, 0.6)
          ));
        }
      }
    }

    if (bossWave === 15 && !this.splitTriggered && this.hp <= this.maxHp * 0.5) {
      this.splitTriggered = true;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, '× ×', '#555', 1.0, null, 28));
      for (let i = 0; i < 2; i++) {
        const copy = new Boss(this.value, this.x + rand(-30, 30), this.y + rand(-30, 30), this.wave);
        copy.hp = Math.floor(this.maxHp * 0.3);
        copy.maxHp = copy.hp;
        copy.size = this.size * 0.7;
        copy.speed = this.speed * 1.3;
        copy.splitTriggered = true;
        state.enemies.push(copy);
      }
      this.hp = 0;
      this.dead = true;
      const absorbed = this.value * 3;
      if (player) {
        player.value += absorbed;
        player.maxHp += absorbed * 0.2;
      }
      state.score += absorbed * 20;
      state.kills++;
      state.combo += 5;
      state.comboTimer = 3;
      state.bossesDefeated = (state.bossesDefeated || 0) + 1;
      state.screenShake = 10;
      state.flashAlpha = 0.6;
      state.hitstop = 0.15;
      state.cameraZoom = 2.0;
      hideBossNameplate();
      const defLine = BOSS_DEFEAT_LINES[15] || '...it returns to nothing.';
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 90, defLine, '#777', 3.0, null, 16));
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `ABSORBED! +${absorbed}`, '#111', 2.5, null, 36));
      return true;
    }

    if (bossWave === 20) {
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = 3.0;
        const hx = rand(80, W - 80);
        const hy = rand(80, H - 80);
        this.hazards.push({ x: hx, y: hy, radius: 60, life: 4.0 });
        state.floatingTexts.push(new FloatingText(hx, hy - 20, '÷ ZONE', '#888', 0.8, null, 14));
      }
      this.hazards = this.hazards.filter(h => {
        h.life -= dt;
        if (h.life > 0 && player && Math.hypot(player.x - h.x, player.y - h.y) < h.radius) {
          player.takeDamage(this.damage * 0.3 * dt);
        }
        return h.life > 0;
      });
    }

    if (bossWave === 25) {
      this.undefinedTimer += dt;
      if (this.undefinedTimer > 0.5) {
        this.undefinedTimer = 0;
        this.undefinedTarget = randInt(10, Math.max(20, Math.floor(player.value * 0.5 + 10)));
      }
      this.undefinedInvulnTimer -= dt;
    }

    this.x = Math.max(-60, Math.min(W + 60, this.x));
    this.y = Math.max(-60, Math.min(H + 60, this.y));

    const finalD = Math.hypot(player.x - this.x, player.y - this.y);
    if (finalD < this.size * 0.4 + player.size * 0.5) {
      if (!(player.charCfg && player.charCfg.phasing && player.phaseIntangible)) {
        if (bossWave === 10) {
          if (player.value > 0 && !(player.invincible > 0)) player.value = Math.max(0, player.value - this.damage * 0.5);
        } else {
          player.takeDamage(this.damage * (this.charging ? 2 : 0.5));
        }
      }
    }

    return true;
  }

  draw() {
    if (this.dead) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.hitFlash > 0) ctx.globalAlpha = 0.7;

    const bossWave = this.wave - (this.wave % 5) || 5;
    const pulse = Math.sin(Date.now() * 0.003) * 0.5 + 0.5;

    if (bossWave === 5) {
      for (let i = 0; i < 3; i++) {
        const r = this.size * (0.8 + i * 0.3 + pulse * 0.1);
        ctx.strokeStyle = `rgba(0,0,0,${0.05 + i * 0.025})`;
        ctx.lineWidth = 1.5 + i * 0.5;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (bossWave === 10) {
      ctx.strokeStyle = `rgba(0,0,0,${0.06 + pulse * 0.04})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 0.7, 0, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.0, Math.PI * 0.3, Math.PI * 1.8);
      ctx.stroke();
    } else if (bossWave === 15) {
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + pulse * 0.04})`;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const r = this.size * (0.8 + i * 0.25);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + pulse * 0.03})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-this.size * 0.6, 0); ctx.lineTo(this.size * 0.6, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -this.size * 0.6); ctx.lineTo(0, this.size * 0.6); ctx.stroke();
    } else if (bossWave === 20) {
      ctx.strokeStyle = `rgba(0,0,0,${0.05 + pulse * 0.04})`;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, this.size * (0.7 + i * 0.25), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    } else if (bossWave === 25) {
      const glitch = rng() < 0.15 ? rand(-5, 5) : 0;
      ctx.strokeStyle = `rgba(0,0,0,${0.06 + pulse * 0.06})`;
      ctx.lineWidth = 1.5 + rng() * 2;
      ctx.beginPath();
      ctx.arc(glitch, glitch * 0.5, this.size * (0.7 + pulse * 0.3), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + rng() * 0.05})`;
      ctx.setLineDash([randInt(1, 5), randInt(1, 5)]);
      ctx.beginPath();
      ctx.arc(-glitch * 0.5, glitch, this.size * (0.85 + pulse * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const hpW = this.size * 1.6;
    const hpH = 5;
    const hpY = -this.size - 15;
    ctx.fillStyle = '#ccc';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = bossWave === 25 ? (Math.sin(Date.now() * 0.01) > 0 ? '#555' : '#222') : '#222';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);

    const fontSize = this.size * 0.5;
    ctx.font = `bold ${fontSize * (state.textScale || 1)}px ${this.font}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = this.hitFlash > 0 ? '#c44' : '#111';
    ctx.fillText(this.displayNumber, 0, 2);

    ctx.fillStyle = '#555';
    ctx.font = `${fontSize * 0.3 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(this.identity.symbolLabel, 0, this.size * 0.35);

    if (bossWave === 25 && this.undefinedInvulnTimer <= 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${11 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`? = ${this.undefinedTarget}`, 0, -this.size - 22);
    }

    if (bossWave === 20) {
      for (const h of this.hazards) {
        const hp = Math.sin(Date.now() * 0.005) * 0.5 + 0.5;
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + hp * 0.06})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(h.x - this.x, h.y - this.y, h.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, this.size);
    grad.addColorStop(0, 'rgba(0,0,0,0.06)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();

    if (this.telegraphTimer > 0) {
      const progress = this.telegraphTimer / 0.15;
      ctx.save();
      ctx.strokeStyle = `rgba(255,50,50,${progress * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * (1 + (1 - progress) * 3), 0, Math.PI * 2);
      ctx.stroke();
      if (state.player) {
        const dx = state.player.x - this.x;
        const dy = state.player.y - this.y;
        const angle = Math.atan2(dy, dx);
        const len = this.size * 2;
        ctx.strokeStyle = `rgba(255,50,50,${progress * 0.3})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * this.size, Math.sin(angle) * this.size);
        ctx.lineTo(Math.cos(angle) * len, Math.sin(angle) * len);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (this.transitioning) {
      const pulse = Math.sin(Date.now() * 0.008) * 0.3 + 0.7;
      ctx.strokeStyle = `rgba(255,0,0,${0.5 * pulse})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 2.5 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }
}
