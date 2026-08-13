import { ctx, W, H } from './canvas.js';
import { rand, randInt, dist, clamp } from './utils.js';
import { Particle, FloatingText } from './effects.js';
import { LEDGER_FRAGMENTS } from '../data/lore.js';
import { state } from './state.js';

export class Pickup {
  constructor(x, y, type) {
    this.x = x; this.y = y;
    this.type = type;
    this.size = 15; this.alive = true; this.life = 8;
    this.bob = rand(0, Math.PI * 2);
  }
  update(dt) {
    this.bob += dt * 3;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const bobY = Math.sin(this.bob) * 3;
    ctx.save();
    ctx.translate(this.x, this.y + bobY);
    ctx.font = `${20 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    if (this.type === 'medkit') {
      const pulse = Math.sin(Date.now() * 0.005) * 0.2 + 0.8;
      ctx.font = `${24 * pulse * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.shadowColor = '#00ff66';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#00ff66';
      ctx.fillText('⊕', 0, 0);
      ctx.shadowBlur = 0;
    } else {
      const pickIcons = { hp: '+', sum: '\u2211', cplus: '+C', pic: '\u03c0' };
      ctx.fillStyle = this.type === 'hp' ? '#c44' : '#444';
      ctx.fillText(pickIcons[this.type] || '\u2211', 0, 0);
    }
    const alpha = clamp(this.life / 2, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}

export class LedgerFragmentPickup {
  constructor(x, y, fragmentId) {
    this.x = x; this.y = y;
    this.fragmentId = fragmentId;
    this.size = 14; this.alive = true; this.life = 10;
    this.bob = rand(0, Math.PI * 2);
    this.rot = 0;
  }
  update(dt) {
    this.bob += dt * 2;
    this.rot += dt * 0.5;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const bobY = Math.sin(this.bob) * 4;
    ctx.save();
    ctx.translate(this.x, this.y + bobY);
    ctx.rotate(this.rot);
    ctx.font = `${16 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // Ledger page glyph (2026-08-11): the 📄 emoji leaked into the
    // monochrome ledger world; replaced with a drawn paper sheet — body,
    // folded corner, and two ledger lines. Deterministic cosmetics.
    ctx.fillStyle = '#8a7a5a';
    const ps = 11 * (state.textScale || 1);
    ctx.beginPath();
    // paper body — moveTo/lineTo only: ctx.rect is missing from several
    // test-probe ctx mocks, and this path needs nothing rect() adds.
    ctx.moveTo(-ps * 0.55, -ps * 0.7);
    ctx.lineTo(ps * 0.55, -ps * 0.7);
    ctx.lineTo(ps * 0.55, ps * 0.7);
    ctx.lineTo(-ps * 0.55, ps * 0.7);
    ctx.fill(); // fill() implicitly closes the subpath — no closePath() call
    // folded top-right corner reads as a lighter triangle
    ctx.beginPath();
    ctx.moveTo(ps * 0.55, -ps * 0.7);
    ctx.lineTo(ps * 0.55, -ps * 0.2);
    ctx.lineTo(ps * 0.15, -ps * 0.7);
    ctx.fillStyle = '#f5f2ec';
    ctx.fill();
    // ledger lines
    ctx.strokeStyle = '#6b5f45';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-ps * 0.35, -ps * 0.15);
    ctx.lineTo(ps * 0.3, -ps * 0.15);
    ctx.moveTo(-ps * 0.35, ps * 0.15);
    ctx.lineTo(ps * 0.3, ps * 0.15);
    ctx.stroke();
    const alpha = clamp(this.life / 3, 0, 1);
    ctx.globalAlpha = alpha * 0.5;
    ctx.fillStyle = '#c8b88a';
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  getFragment() { return LEDGER_FRAGMENTS.find(f => f.id === this.fragmentId); }
}

export class Clone {
  constructor(player) {
    this.player = player;
    this.x = player.x;
    this.y = player.y;
    this.hp = 50;
    this.maxHp = 50;
    this.size = player.size * 0.6;
    this.posHistory = [];
    this.delay = 0.35;
    this.historyInterval = 0;
  }
  update(dt) {
    this.maxHp = Math.max(50, Math.floor(this.player.maxHp * 0.5));
    this.size = this.player.size * 0.6;
    this.historyInterval += dt;
    if (this.historyInterval >= 0.03) {
      this.historyInterval = 0;
      this.posHistory.push({ x: this.player.x, y: this.player.y });
      const maxLen = Math.ceil(this.delay / 0.03);
      if (this.posHistory.length > maxLen) this.posHistory.shift();
      const idx = Math.min(this.posHistory.length - 1, Math.floor(this.posHistory.length * 0.7));
      const target = this.posHistory[idx];
      if (target) { this.x = target.x; this.y = target.y; }
    }
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - this.x, e.y - this.y) < e.size * 0.5 + this.size * 0.4) {
        if (!(this.player.charCfg && this.player.charCfg.phasing && this.player.phaseIntangible)) {
          if (this.contactCd > 0) continue;
          this.contactCd = 0.5;
          this.hp -= e.damage * 0.2;
          if (this.hp <= 0) { this.hp = 0; state.gameOver = true; }
        }
      }
    }
    this.contactCd = Math.max(0, (this.contactCd || 0) - dt);
  }
  draw() {
    if (this.hp <= 0) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.globalAlpha = 0.5;
    const bgSize = this.size * 0.9;
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, bgSize, 0, Math.PI * 2);
    ctx.stroke();
    const hpW = this.size * 1.2;
    const hpH = 3;
    const hpY = -this.size * 0.8;
    ctx.fillStyle = 'rgba(0,0,0,0.1)';
    ctx.fillRect(-hpW / 2, hpY, hpW, hpH);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(-hpW / 2, hpY, hpW * (this.hp / this.maxHp), hpH);
    const fontSize = Math.max(10, this.size * 0.4);
    ctx.font = `${fontSize * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillText('½', 0, 0);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}

export class Powerup {
  constructor(x, y, type) {
    this.x = x; this.y = y;
    this.type = type;
    this.size = 16; this.alive = true; this.life = 6;
    this.duration = 8;
    this.bob = rand(0, Math.PI * 2);
  }
  update(dt) {
    this.bob += dt * 3;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }
  draw() {
    const bobY = Math.sin(this.bob) * 3;
    ctx.save();
    ctx.translate(this.x, this.y + bobY);
    const pulse = Math.sin(Date.now() * 0.005) * 0.15 + 0.85;
    ctx.globalAlpha = clamp(this.life / 2, 0, 1);
    ctx.font = `${22 * pulse * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const icons = {
      dmg: '\u00d7', speed: '\u2192', shield: '\u22a1',
      int: '\u222b', x10: '\u00d710', root: '\u221a', divField: '\u00f7',
      limit: 'lim', partial: '\u2202',
    };
    ctx.fillStyle = '#555';
    ctx.fillText(icons[this.type] || '?', 0, 0);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}
