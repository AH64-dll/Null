import { ctx, W, H } from './canvas.js';
import { rand, randInt, dist, lerp, clamp, rng, effectiveValue } from './utils.js';
import { Particle, DigitGlyph, FloatingText, AbsorbParticle, SlashTrail, LaserTracer, ExpandingRing, OperatorMissile, OperatorMagicMissile, OperatorShotgunPellet } from './effects.js';
import { OPERATORS } from '../data/operators.js';
import { NUMBER_FONTS } from '../data/enemies.js';
import { Enemy } from './enemy.js';
import { playSlash, playDash, playMilestone, playOperatorAdd, playOperatorMul, playOperatorSub, playOperatorDiv, playOperatorEq, playGun, playPerfectDodge, playCounter } from './audio.js';
import { state } from './state.js';

export const CHARACTERS = {
  '0':  { symbol: '0',  name: 'Zero',          desc: 'The void. Standard start, balanced growth.',                   absorbMult: 1,    startValue: 0,  unlock: 'always' },
  '1':  { symbol: '1',  name: 'One',           desc: 'Head start (value 10), but absorbs 50% slower.',                absorbMult: 0.5,  startValue: 10, unlock: 'wave5' },
  '-1': { symbol: '−1', name: 'Negative One',  desc: '2× damage, but damage reduces value instead of HP.',            absorbMult: 1,    startValue: 0,  unlock: 'wave10', doubleDmg: true, valueHp: true },
  'h':  { symbol: '½',  name: 'Half',          desc: 'A clone mirrors your moves with delay. Both must survive.',      absorbMult: 1,    startValue: 0,  unlock: 'wave20', clone: true },
  'i':  { symbol: 'i',  name: 'Imaginary',     desc: 'Phases solid/intangible; dash grants extended pass-through.',   absorbMult: 1,    startValue: 0,  unlock: 'allFragments', phasing: true }
};

export function isCharacterUnlocked(id) {
  if (id === '0') return true;
  const ch = CHARACTERS[id];
  if (!ch) return false;
  if (ch.unlock === 'always') return true;
  if (ch.unlock === 'wave5') return state.bestWave >= 5;
  if (ch.unlock === 'wave10') return state.bestWave >= 10;
  if (ch.unlock === 'wave20') return state.bestWave >= 20;
  if (ch.unlock === 'allFragments') {
    const collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
    return collected.length >= 20;
  }
  return false;
}

export class Player {
  constructor(charId) {
    const charCfg = CHARACTERS[charId] || CHARACTERS['0'];
    this.x = W / 2;
    this.y = H / 2;
    this.value = charCfg.startValue || 0;
    this.charCfg = charCfg;
    this.maxHp = 70;
    this.hp = 70;
    this.speed = 3.5;
    this.size = 40;
    this.baseSize = 40;
    this.attackCooldown = 0;
    this.attackDuration = 0;
    this.attackAngle = 0;
    this.dashCooldown = 0;
    this.dashTimer = 0;
    this.dashDir = { x: 0, y: 0 };
    this.invincible = 0;
    this.fontIndex = 0;
    this.angle = 0;
    this.slashAngle = 0;
    this.slashActive = false;
    this.slashRadius = 60;
    this.hitEnemies = new Set();
    this.dmgBuff = 1;
    this.dmgBuffTimer = 0;
    this.speedBuff = 1;
    this.speedBuffTimer = 0;
    this.shieldHp = 0;
    this.relics = [];
    this.specializations = [];
    this.lastDamageTime = -Infinity;
    this.contradictionNovaTimer = 0;
    this.operators = ['add'];
    this.activeOpIndex = 0;
    this.overflowCharges = 0;
    this.attackCooldownReduction = 0;
    this.parryWindow = 0;
    this.killCounter = 0;
    this.operatorSwapCooldown = 0;
    this.slashRadiusBonus = 0;
    this.reachBonus = 0;
    this.phaseTimer = 0;
    this.phaseIntangible = false;
    this.overflowActive = false;
    this.overflowTimer = 0;
    this.overflowDuration = 4;
    this.infinityMeter = 0;
    this.infinityMax = 100;
    this.infinityCharged = false;
    this.gunCooldown = 0;
    this.swordComboStep = 0;
    this.swordComboTimer = 0;
    this.hitCounter = 0;
    this.momentumStacks = 0;
    this.momentumEnemy = null;
    this.momentumTimer = 0;
    this.noDamageTimer = 0;
    this.contradictionArmed = false;
    this.offByOneAvailable = true;
    this.lastWaveSeen = state.wave || 0;
    this.afterimageTick = 0;
    this.dashTrail = false;
    this.lifestealPct = 0;
    this.gunSplit = false;
    this.gunPierce = 0;
    this.gunCdMult = 1;
    this.critExplode = false;
    this.comboShield = false;
    this.swordComboCount = 0;
    this.swordComboWindow = 0;
    this.dashIframe = false;
    this.tree = null;
    this.perfectDodgeWindow = 0;
    this.perfectDashWindow = 0.1;
    this.dashRangeBonus = 0;
    this.dashing = false;
    this.nearEnemyDuringDash = null;
    this.perfectDashCooldowns = new Map();
    if (charCfg.phasing) {
      this.phaseInterval = 0.9;
      this.phaseDuration = 0.45;
    } else {
      this.phaseInterval = 0;
      this.phaseDuration = 0;
    }
  }

  update(dt) {
    this.gunCooldown = Math.max(0, this.gunCooldown - dt);
    this.perfectDodgeWindow = Math.max(0, this.perfectDodgeWindow - dt);

    this.noDamageTimer += dt;
    if (this.noDamageTimer >= 8) this.contradictionArmed = true;

    if (this.momentumTimer > 0) {
      this.momentumTimer -= dt;
      if (this.momentumTimer <= 0) { this.momentumStacks = 0; this.momentumEnemy = null; }
    }

    if (this.swordComboWindow > 0) {
      this.swordComboWindow -= dt;
      if (this.swordComboWindow <= 0) this.swordComboCount = 0;
    }

    if ((state.wave || 0) !== this.lastWaveSeen) {
      this.lastWaveSeen = state.wave || 0;
      this.offByOneAvailable = true;
    }

    if (this.swordComboStep > 0) {
      this.swordComboTimer -= dt;
      if (this.swordComboTimer <= 0) {
        this.swordComboStep = 0;
      }
    }

    if (this.dashTimer > 0) {
      const dashSpd = 12 + (this.dashRangeBonus || 0);
      this.x += this.dashDir.x * dashSpd;
      this.y += this.dashDir.y * dashSpd;
      this.dashTimer -= dt;
      this.invincible = this.dashIframe ? 0.25 : 0.1;
      for (let i = 0; i < 2; i++) {
        state.particles.push(new Particle(
          this.x + rand(-8, 8), this.y + rand(-8, 8),
          rand(-0.5, 0.5), rand(-0.5, 0.5),
          rand(4, 10), 'rgba(0,229,255,0.2)', rand(0.2, 0.4)
        ));
      }
      this.nearEnemyDuringDash = null;

      if (this.hasRelic && (this.hasRelic('afterimage') || this.dashTrail)) {
        this.afterimageTick -= dt;
        if (this.afterimageTick <= 0) {
          this.afterimageTick = 0.06;
          for (const e of state.enemies) {
            if (e.dead) continue;
            if (Math.hypot(e.x - this.x, e.y - this.y) < 50 + e.size) {
              e.takeDamage(effectiveValue(this.value) * 0.1 + 3, this);
              e.slowTimer = Math.max(e.slowTimer || 0, 0.4);
              e.slowFactor = 0.45;
            }
          }
        }
      }

      let nearestDist = 45;
      for (const enemy of state.enemies) {
        if (enemy.dead || this.perfectDashCooldowns.has(enemy)) continue;
        const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
        if (d < nearestDist) {
          nearestDist = d;
          this.nearEnemyDuringDash = enemy;
        }
      }
    } else {
      this.dashing = false;
      this.nearEnemyDuringDash = null;
      let dx = 0, dy = 0;
      if (window.keys['w'] || window.keys['arrowup']) dy = -1;
      if (window.keys['s'] || window.keys['arrowdown']) dy = 1;
      if (window.keys['a'] || window.keys['arrowleft']) dx = -1;
      if (window.keys['d'] || window.keys['arrowright']) dx = 1;
      if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }
      this.x += dx * this.speed;
      this.y += dy * this.speed;
    }

    this.x = clamp(this.x, this.size / 2, W - this.size / 2);
    this.y = clamp(this.y, this.size / 2, H - this.size / 2);

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.attackDuration = Math.max(0, this.attackDuration - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invincible = Math.max(0, this.invincible - dt);
    this.parryWindow = Math.max(0, this.parryWindow - dt);

    if (this.overflowActive) {
      this.overflowTimer -= dt;
      if (this.overflowTimer <= 0) {
        this.overflowActive = false;
        state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, 'OVERFLOW ENDED', '#844', 1.5, null, 28));
      }
      for (let i = 0; i < 1; i++) {
        state.particles.push(new Particle(
          this.x + rand(-12, 12), this.y + rand(-12, 12),
          rand(-2, 2), rand(-2, 2),
          rand(3, 7), 'rgba(180,80,80,0.2)', rand(0.3, 0.6)
        ));
      }
    }

    this.perfectDashWindow = Math.max(0, this.perfectDashWindow - dt);
    for (const [enemy, timer] of this.perfectDashCooldowns) {
      const nt = timer - dt;
      if (nt <= 0 || enemy.dead) this.perfectDashCooldowns.delete(enemy);
      else this.perfectDashCooldowns.set(enemy, nt);
    }

    if (this.infinityMeter < this.infinityMax) {
      this.infinityMeter = Math.min(this.infinityMax, this.infinityMeter + dt * 0.5 + this.value * 0.005);
    }
    if (this.infinityMeter >= this.infinityMax && !this.infinityCharged) {
      this.infinityCharged = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 50, '∞ INFINITY CHARGED', '#111', 2.5, null, 32));
    }

    if (this.charCfg && this.charCfg.phasing && this.phaseInterval > 0) {
      this.phaseTimer += dt;
      if (this.phaseTimer >= this.phaseInterval) {
        this.phaseTimer = 0;
        this.phaseIntangible = !this.phaseIntangible;
      }
    }

    if (this.attackDuration > 0) {
      this.slashActive = true;
    } else {
      this.slashActive = false;
      this.hitEnemies.clear();
    }

    if (!this.dashTimer) {
      this.angle = Math.atan2(window.mouseY - this.y, window.mouseX - this.x);
    }

    this.size = this.baseSize + Math.min(this.value * 0.3, 60);
    this.slashRadius = 60 + Math.min(this.value * 0.2, 40) + (this.reachBonus || 0);
    this.speed = (3.5 - Math.min(this.value * 0.003, 1.0) + (this.specializationSpeedMod || 0)) * this.speedBuff;
    this.speed = Math.max(2.5, this.speed);

    this.fontIndex = Math.floor(this.value / 10) % NUMBER_FONTS.length;

    this.dmgBuffTimer = Math.max(0, this.dmgBuffTimer - dt);
    if (this.dmgBuffTimer <= 0 && !(this.charCfg && this.charCfg.doubleDmg)) this.dmgBuff = 1;
    this.speedBuffTimer = Math.max(0, this.speedBuffTimer - dt);
    if (this.speedBuffTimer <= 0) this.speedBuff = 1;

    if (this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + 0.008);
    }

    const milestones = [10, 25, 50, 100, 200, 500, 1000];
    const intVal = Math.floor(this.value);
    for (const m of milestones) {
      if (intVal >= m && !state.announcedMilestones.has(m)) {
        state.announcedMilestones.add(m);
        state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, `VALUE ${m}!`, '#111', 2.0, null, 36));
        state.screenShake = 5;
        playMilestone();
        if (this.hasRelic('nullSet')) {
          this.invincible = Math.max(this.invincible, 2.0);
          state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 20, '∅ NULL SET', '#555', 1.5, null, 20));
        }
        if ([10, 50, 200].includes(m) && !this.specializations.some(s => s.milestone === m)) {
          const evt = new CustomEvent('show-specialization-choice', { detail: { milestone: m } });
          document.dispatchEvent(evt);
        }
      }
    }

    if (this.hasRelic('proofByContradiction')) {
      const timeSinceLastHit = state.gameTime - this.lastDamageTime;
      if (timeSinceLastHit >= 8 && this.contradictionNovaTimer === 0) {
        this.contradictionNovaTimer = 1;
        for (const e of state.enemies) {
          const d = Math.hypot(e.x - this.x, e.y - this.y);
          if (d < 200) e.takeDamage(effectiveValue(this.value) * 0.1 + 5, this);
        }
        for (let i = 0; i < 30; i++) {
          const a = (i / 30) * Math.PI * 2;
          state.particles.push(new Particle(
            this.x + Math.cos(a) * 30, this.y + Math.sin(a) * 30,
            Math.cos(a) * 6, Math.sin(a) * 6,
            rand(3, 6), '#999', rand(0.5, 1.0)
          ));
        }
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, '∴ CONTRADICTION', '#777', 1.5, null, 16));
        state.screenShake = 3;
      }
    }
  }

  shootGun(angle) {
    if (this.perfectDodgeWindow > 0) {
      let target = this.nearEnemyDuringDash;
      if (!target) {
        let minDist = 400;
        for (const e of state.enemies) {
          if (e.dead) continue;
          const d = Math.hypot(e.x - this.x, e.y - this.y);
          if (d < minDist) { minDist = d; target = e; }
        }
      }
      if (target) {
        this.executeCounterStrike(target);
        return true;
      }
    }

    if (this.gunCooldown > 0) return false;
    this.gunCooldown = 0.12 * (this.gunCdMult || 1);
    this.attackDuration = 0; // Animation cancel sword recovery frame

    const totalDmgBuff = this.dmgBuff + (this.specializationDmgBuff || 0);
    const gunDmg = (8 + effectiveValue(this.value) * 0.25) * totalDmgBuff * (this.overflowActive ? 2 : 1);

    const muzzleX = this.x + Math.cos(angle) * (this.size * 0.5);
    const muzzleY = this.y + Math.sin(angle) * (this.size * 0.5);
    for (let i = 0; i < 4; i++) {
      const a = angle + rand(-0.3, 0.3);
      state.particles.push(new Particle(
        muzzleX, muzzleY,
        Math.cos(a) * rand(4, 8), Math.sin(a) * rand(4, 8),
        rand(2, 5), '#00e5ff', rand(0.1, 0.3)
      ));
    }

    const range = 500;
    let hitTarget = null;
    let hitDist = range;

    const ricochet = this.hasRelic && this.hasRelic('ricochet');
    const echoOp = (this.hasRelic && this.hasRelic('operatorEcho')) ? OPERATORS[this.operators[this.activeOpIndex]] : null;

    const hits = [];
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const dx = enemy.x - muzzleX;
      const dy = enemy.y - muzzleY;
      const proj = dx * Math.cos(angle) + dy * Math.sin(angle);
      if (proj > 0 && proj < range) {
        const perpDist = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
        if (perpDist < enemy.size * 0.6) {
          hits.push({ enemy, proj });
        }
      }
    }
    hits.sort((a, b) => a.proj - b.proj);

    let targets = hits.slice(0, (ricochet ? 2 : 1) + (this.gunPierce || 0)).map(h => h.enemy);
    let beamEndX = muzzleX + Math.cos(angle) * range;
    let beamEndY = muzzleY + Math.sin(angle) * range;

    if (targets.length === 0 && ricochet) {
      let best = null, bestD = 150;
      for (const enemy of state.enemies) {
        if (enemy.dead) continue;
        const d = Math.hypot(enemy.x - muzzleX, enemy.y - muzzleY);
        if (d < bestD) { bestD = d; best = enemy; }
      }
      if (best) {
        targets = [best];
        beamEndX = best.x; beamEndY = best.y;
        angle = Math.atan2(best.y - muzzleY, best.x - muzzleX);
      }
    } else if (targets.length > 0) {
      beamEndX = targets[targets.length - 1].x;
      beamEndY = targets[targets.length - 1].y;
    }

    state.particles.push(new LaserTracer(muzzleX, muzzleY, beamEndX, beamEndY, '#00e5ff', 3));
    playGun();

    for (const target of targets) {
      this.hitCounter++;
      const carried = this.hasRelic && this.hasRelic('carriedRemainder') && this.hitCounter % 10 === 0;
      const isCrit = carried || rng() < 0.15;
      const finalDmg = isCrit ? gunDmg * 2.0 : gunDmg;

      state.floatingTexts.push(new FloatingText(
        target.x, target.y - target.size - 10,
        Math.floor(finalDmg).toString(),
        isCrit ? (carried ? '#b14cff' : '#ffea00') : '#00e5ff',
        0.5, null, isCrit ? 20 : 13, isCrit
      ));
      if (carried) {
        state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 28, 'CARRIED!', '#b14cff', 0.7, null, 16));
        this.relicVFX('#b14cff');
        playMilestone();
      }

      target.takeDamage(finalDmg, this);
      state.combo++;
      state.comboTimer = 3.0;

      if (isCrit && this.critExplode && target.hp <= 0) {
        for (const e of state.enemies) {
          if (e === target || e.dead) continue;
          if (Math.hypot(e.x - target.x, e.y - target.y) < 90) {
            e.takeDamage(finalDmg * 0.5, this);
          }
        }
        state.floatingTexts.push(new FloatingText(target.x, target.y - 30, '✸', '#ff5500', 0.6, null, 20));
      }

      if (echoOp) {
        if (echoOp.symbol === '+' && echoOp.knockback) {
          const kbAngle = Math.atan2(target.y - this.y, target.x - this.x);
          target.x += Math.cos(kbAngle) * echoOp.knockback * 0.25;
          target.y += Math.sin(kbAngle) * echoOp.knockback * 0.25;
        } else if (echoOp.symbol === '−' && echoOp.pullForce) {
          const pullAngle = Math.atan2(this.y - target.y, this.x - target.x);
          target.x += Math.cos(pullAngle) * echoOp.pullForce * 0.025;
          target.y += Math.sin(pullAngle) * echoOp.pullForce * 0.025;
        } else if (echoOp.symbol === '÷' && target.hp <= 0) {
          const splitVal = Math.max(1, Math.floor(target.value * 0.4));
          const half = Math.max(1, Math.floor((echoOp.splitCount || 3) / 2));
          for (let i = 0; i < half; i++) {
            const frag = new Enemy(splitVal, target.x + rand(-25, 25), target.y + rand(-25, 25), target.origType || 'normal');
            frag.size = Math.max(8, target.size * 0.45);
            frag.hp = Math.max(2, Math.floor(target.maxHp * 0.25));
            frag.maxHp = frag.hp;
            state.enemies.push(frag);
          }
        }
      }

      for (let i = 0; i < 6; i++) {
        const a = angle + Math.PI + rand(-0.8, 0.8);
        state.particles.push(new Particle(
          beamEndX, beamEndY,
          Math.cos(a) * rand(2, 6), Math.sin(a) * rand(2, 6),
          rand(2, 4), '#00e5ff', rand(0.15, 0.4)
        ));
      }
    }

    if (this.gunSplit && targets.length > 0) {
      const extraHits = new Set();
      for (const t of targets) {
        let best = null, bestD = 75;
        for (const e of state.enemies) {
          if (e.dead || targets.includes(e) || extraHits.has(e)) continue;
          const d = Math.hypot(e.x - t.x, e.y - t.y);
          if (d < bestD) { bestD = d; best = e; }
        }
        if (best) {
          extraHits.add(best);
          const splitDmg = gunDmg * 0.6;
          best.takeDamage(splitDmg, this);
          state.floatingTexts.push(new FloatingText(best.x, best.y - best.size - 8, Math.floor(splitDmg).toString(), '#7c4dff', 0.5, null, 11));
          state.particles.push(new LaserTracer(t.x, t.y, best.x, best.y, 'rgba(124,77,255,0.7)', 2));
        }
      }
    }

    return true;
  }

  fireGun(angle) {
    if (this.attackCooldown > 0) return false;
    const op = OPERATORS[this.operators[this.activeOpIndex]];
    if (!op) return false;

    const baseDmg = (op.dmgScale ? effectiveValue(this.value) * op.dmgScale : (op.dmg || 8) + effectiveValue(this.value) * 0.3) * (this.dmgBuff + (this.specializationDmgBuff || 0));
    const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0005, 0.05);
    this.attackCooldown = Math.max(0.15, cd);

    if (op.gunType === 'burst') {
      const count = 3;
      for (let i = 0; i < count; i++) {
        const spreadAngle = angle + (i - 1) * 0.13;
        const dmg = baseDmg * 0.6;
        this.fireBeam(spreadAngle, dmg);
      }
      playGun();
      return true;
    }
    if (op.gunType === 'missile') {
      const dmg = baseDmg * 1.5;
      state.projectiles.push(new OperatorMissile(this.x, this.y, angle, dmg));
      playGun();
      return true;
    }
    if (op.gunType === 'shotgun') {
      const count = 5;
      for (let i = 0; i < count; i++) {
        const spreadAngle = angle + (i - (count - 1) / 2) * 0.1;
        const vx = Math.cos(spreadAngle) * 8;
        const vy = Math.sin(spreadAngle) * 8;
        state.projectiles.push(new OperatorShotgunPellet(this.x, this.y, vx, vy, baseDmg * 0.5));
      }
      playGun();
      return true;
    }
    if (op.gunType === 'magic') {
      const dmg = baseDmg * 1.2;
      state.projectiles.push(new OperatorMagicMissile(this.x, this.y, angle, dmg));
      playGun();
      return true;
    }

    this.fireBeam(angle, baseDmg);
    playGun();
    return true;
  }

  fireBeam(angle, dmg) {
    const muzzleLen = this.size * 0.3;
    const muzzleX = this.x + Math.cos(angle) * muzzleLen;
    const muzzleY = this.y + Math.sin(angle) * muzzleLen;

    for (let i = 0; i < 4; i++) {
      const a = angle + rand(-0.3, 0.3);
      state.particles.push(new Particle(muzzleX, muzzleY, Math.cos(a) * rand(4, 8), Math.sin(a) * rand(4, 8), rand(2, 5), '#00e5ff', rand(0.1, 0.3)));
    }

    const range = 500;
    const hits = [];
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const dx = enemy.x - muzzleX;
      const dy = enemy.y - muzzleY;
      const proj = dx * Math.cos(angle) + dy * Math.sin(angle);
      if (proj > 0 && proj < range) {
        const perpDist = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
        if (perpDist < enemy.size * 0.6) {
          hits.push({ enemy, proj });
        }
      }
    }
    hits.sort((a, b) => a.proj - b.proj);
    const ricochet = this.hasRelic && this.hasRelic('ricochet');
    const targets = hits.slice(0, (ricochet ? 2 : 1) + (this.gunPierce || 0)).map(h => h.enemy);
    let beamEndX = muzzleX + Math.cos(angle) * range;
    let beamEndY = muzzleY + Math.sin(angle) * range;

    if (targets.length > 0) {
      beamEndX = targets[targets.length - 1].x;
      beamEndY = targets[targets.length - 1].y;
    }

    state.particles.push(new LaserTracer(muzzleX, muzzleY, beamEndX, beamEndY, '#00e5ff', 3));

    for (const target of targets) {
      this.hitCounter++;
      let finalDmg = dmg;
      const carried = this.hasRelic && this.hasRelic('carriedRemainder') && this.hitCounter % 10 === 0;
      const isCrit = carried || rng() < 0.15;
      if (isCrit) finalDmg *= 2.0;

      state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 10, Math.floor(finalDmg).toString(), isCrit ? (carried ? '#b14cff' : '#ffea00') : '#00e5ff', 0.5, null, isCrit ? 20 : 13, isCrit));
      if (carried) {
        state.floatingTexts.push(new FloatingText(target.x, target.y - target.size - 28, 'CARRIED!', '#b14cff', 0.7, null, 16));
        this.relicVFX('#b14cff');
        playMilestone();
      }
      target.takeDamage(finalDmg, this);
      state.combo++;
      state.comboTimer = 3.0;
      if (isCrit && this.critExplode && target.hp <= 0) {
        for (const e of state.enemies) {
          if (e === target || e.dead) continue;
          if (Math.hypot(e.x - target.x, e.y - target.y) < 90) e.takeDamage(finalDmg * 0.5, this);
        }
      }
      for (let i = 0; i < 6; i++) {
        const a = angle + Math.PI + rand(-0.8, 0.8);
        state.particles.push(new Particle(beamEndX, beamEndY, Math.cos(a) * rand(2, 6), Math.sin(a) * rand(2, 6), rand(2, 4), '#00e5ff', rand(0.15, 0.4)));
      }
    }

    if (this.gunSplit && targets.length > 0) {
      const extraHits = new Set();
      for (const t of targets) {
        let best = null, bestD = 75;
        for (const e of state.enemies) {
          if (e.dead || targets.includes(e) || extraHits.has(e)) continue;
          const d = Math.hypot(e.x - t.x, e.y - t.y);
          if (d < bestD) { bestD = d; best = e; }
        }
        if (best) {
          extraHits.add(best);
          const splitDmg = dmg * 0.6;
          best.takeDamage(splitDmg, this);
          state.particles.push(new LaserTracer(t.x, t.y, best.x, best.y, 'rgba(124,77,255,0.7)', 2));
        }
      }
    }
  }

  attackSword(angle) {
    if (this.perfectDodgeWindow > 0) {
      let target = this.nearEnemyDuringDash;
      if (!target) {
        let minDist = 400;
        for (const e of state.enemies) {
          if (e.dead) continue;
          const d = Math.hypot(e.x - this.x, e.y - this.y);
          if (d < minDist) { minDist = d; target = e; }
        }
      }
      if (target) {
        this.executeCounterStrike(target);
        return true;
      }
    }

    this.swordComboStep = (this.swordComboStep || 0);
    this.swordComboTimer = 1.2;

    const res = this.attack(angle);
    if (res) {
      const arc = 1.2;
      const slashColor = this.swordComboStep === 2 ? '#ff9100' : '#00e5ff';
      state.particles.push(new SlashTrail(this.x, this.y, angle, this.slashRadius, arc, slashColor));

      this.swordComboStep = (this.swordComboStep + 1) % 3;
    }
    return res;
  }

  attack(angle) {
    if (this.attackCooldown > 0) return false;
    if (this.dashing && this.nearEnemyDuringDash) {
      this.perfectDash(this.nearEnemyDuringDash);
      return true;
    }
    const op = OPERATORS[this.operators[this.activeOpIndex]];
    if (!op) return false;

    if (op.symbol === '=') {
      const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0003, 0.03);
      this.attackCooldown = Math.max(0.3, cd);
      this.parryWindow = (op.parryWindowMs || 180) / 1000;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '⚡', '#888', this.parryWindow, null, 18));
      playOperatorEq();
      return true;
    }

    const cd = (op.cooldown / 1000) - (this.attackCooldownReduction || 0) - Math.min(this.value * 0.0005, 0.05);
    this.attackCooldown = Math.max(0.15, cd);
    this.attackDuration = 0.2;
    this.attackAngle = angle;
    this.slashAngle = angle;

    for (let i = 0; i < 8; i++) {
      const a = angle + rand(-0.8, 0.8);
      const spd = rand(3, 7);
      state.particles.push(new Particle(
        this.x + Math.cos(angle) * this.size * 0.5,
        this.y + Math.sin(angle) * this.size * 0.5,
        Math.cos(a) * spd, Math.sin(a) * spd,
        rand(3, 6), '#222', rand(0.2, 0.5)
      ));
    }

    state.floatingTexts.push(new FloatingText(
      this.x + Math.cos(angle) * this.size * 0.6,
      this.y + Math.sin(angle) * this.size * 0.6,
      op.symbol, '#444', 0.4, null, 16
    ));

    if (op.symbol === '+') playOperatorAdd();
    else if (op.symbol === '×') playOperatorMul();
    else if (op.symbol === '−') playOperatorSub();
    else if (op.symbol === '÷') playOperatorDiv();

    this.checkSlashHit();
    return true;
  }

  checkSlashHit() {
    const cx = this.x + Math.cos(this.slashAngle) * this.size * 0.3;
    const cy = this.y + Math.sin(this.slashAngle) * this.size * 0.3;
    const op = OPERATORS[this.operators[this.activeOpIndex]];
    if (!op) return;
    const arcRad = (op.arc || 90) * (Math.PI / 180) * 0.5;
    const effectiveRadius = this.slashRadius * (1 + (this.slashRadiusBonus || 0));

    for (const enemy of state.enemies) {
      if (this.hitEnemies.has(enemy)) continue;
      const d = dist({ x: cx, y: cy }, enemy);
      if (d < effectiveRadius + enemy.size * 0.5) {
        const enemyAngle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
        let angleDiff = enemyAngle - this.slashAngle;
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
        if (Math.abs(angleDiff) > arcRad) continue;

        const totalDmgBuff = this.dmgBuff + (this.specializationDmgBuff || 0);
        const ev = effectiveValue(this.value);
        let dmg;
        if (op.dmgScale) dmg = (ev * op.dmgScale) * totalDmgBuff;
        else if (op.dmg) dmg = (op.dmg + ev * 0.3) * totalDmgBuff;
        else dmg = (10 + ev * 0.5) * totalDmgBuff;

        if (this.overflowActive) dmg *= 2;

        // Momentum: chaining hits on the SAME enemy within the window stacks bonus dmg.
        if (this.hasRelic && this.hasRelic('momentum')) {
          if (this.momentumEnemy === enemy && this.momentumTimer > 0) {
            this.momentumStacks = Math.min(this.momentumStacks + 1, 5);
          } else {
            this.momentumStacks = 0;
          }
          this.momentumEnemy = enemy;
          this.momentumTimer = 1.0;
          if (this.momentumStacks > 0) dmg *= (1 + 0.1 * this.momentumStacks);
        }

        this.hitCounter++;
        const carried = this.hasRelic && this.hasRelic('carriedRemainder') && this.hitCounter % 10 === 0;
        if (carried) {
          dmg *= 2.5;
          state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - 30, 'CARRIED!', '#b14cff', 0.6, null, 18));
          this.relicVFX('#b14cff');
          playMilestone();
        }

        state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - enemy.size - 10, Math.floor(dmg).toString(), '#666', 0.5, null, 12));

        if (enemy.takeDamage(dmg, this)) {
          this.hitEnemies.add(enemy);

          if (this.comboShield) {
            this.swordComboCount++;
            this.swordComboWindow = 1.5;
            if (this.swordComboCount >= 5) {
              this.swordComboCount = 0;
              this.invincible = Math.max(this.invincible, 0.4);
              state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, '♛ WARD', '#111', 0.6, null, 18));
            }
          }

          const hitColor = this.swordComboStep === 2 ? '#ff9100' : '#00e5ff';
          for (let i = 0; i < 12; i++) {
            const a = rand(0, Math.PI * 2);
            state.particles.push(new Particle(
              enemy.x, enemy.y,
              Math.cos(a) * rand(3, 9), Math.sin(a) * rand(3, 9),
              rand(2, 5), hitColor, rand(0.2, 0.5)
            ));
          }
          state.particles.push(new ExpandingRing(enemy.x, enemy.y, hitColor));

          if (op.symbol === '÷' && enemy.hp <= 0) {
            const splitVal = Math.max(1, Math.floor(enemy.value * 0.4));
            for (let i = 0; i < (op.splitCount || 3); i++) {
              const frag = new Enemy(splitVal, enemy.x + rand(-25, 25), enemy.y + rand(-25, 25), enemy.origType || 'normal');
              frag.size = Math.max(8, enemy.size * 0.45);
              frag.hp = Math.max(2, Math.floor(enemy.maxHp * 0.25));
              frag.maxHp = frag.hp;
              state.enemies.push(frag);
            }
            state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - 20, '÷ ÷ ÷', '#555', 0.6, null, 14));
          }

          if (op.symbol === '−') {
            const pullForce = op.pullForce || 150;
            const pullAngle = Math.atan2(this.y - enemy.y, this.x - enemy.x);
            enemy.x += Math.cos(pullAngle) * pullForce * 0.05;
            enemy.y += Math.sin(pullAngle) * pullForce * 0.05;
          }

          if (op.knockback) {
            const kbAngle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
            enemy.x += Math.cos(kbAngle) * op.knockback * 0.5;
            enemy.y += Math.sin(kbAngle) * op.knockback * 0.5;
          }
        }
      }
    }
  }

  executeCounterStrike(enemy) {
    this.perfectDodgeWindow = 0;
    state.perfectDodgeTimeDilation = 0;

    const angle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
    this.x = clamp(enemy.x - Math.cos(angle) * 35, this.size, W - this.size);
    this.y = clamp(enemy.y - Math.sin(angle) * 35, this.size, H - this.size);

    const totalDmgBuff = this.dmgBuff + (this.specializationDmgBuff || 0);
    const counterDmg = (45 + effectiveValue(this.value) * 3.5) * totalDmgBuff * 2.5;

    state.particles.push(new LaserTracer(this.x - 120, this.y - 120, this.x + 120, this.y + 120, '#ffd700', 8));
    state.particles.push(new LaserTracer(this.x - 120, this.y + 120, this.x + 120, this.y - 120, '#ffd700', 8));

    state.screenShake = 14;
    state.hitstop = 0.08;
    playCounter();

    state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - enemy.size - 25, '⚡ COUNTER STRIKE!', '#ffd700', 1.5, null, 28, true));

    enemy.takeDamage(counterDmg, this);
    state.combo += 3;
    state.comboTimer = 4.0;

    for (let i = 0; i < 30; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        enemy.x, enemy.y,
        Math.cos(a) * rand(4, 12), Math.sin(a) * rand(4, 12),
        rand(3, 8), '#ffd700', rand(0.3, 0.8)
      ));
    }
  }

  dash() {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return;
    this.dashCooldown = 1.2;
    this.dashTimer = 0.18;

    const keys = window.keys || {};
    let dx = 0, dy = 0;
    if (keys['w'] || keys['arrowup']) dy = -1;
    if (keys['s'] || keys['arrowdown']) dy = 1;
    if (keys['a'] || keys['arrowleft']) dx = -1;
    if (keys['d'] || keys['arrowright']) dx = 1;

    let angle;
    if (dx !== 0 || dy !== 0) {
      angle = Math.atan2(dy, dx);
    } else {
      angle = Math.atan2(window.mouseY - this.y, window.mouseX - this.x);
    }
    this.dashDir = { x: Math.cos(angle), y: Math.sin(angle) };
    playDash();
    this.dashing = true;
    this.invincible = 0.35;

    let closeEnemy = null;
    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      const d = Math.hypot(enemy.x - this.x, enemy.y - this.y);
      if (d < enemy.size + 65) {
        closeEnemy = enemy;
        break;
      }
    }

    if (closeEnemy) {
      this.nearEnemyDuringDash = closeEnemy;
      this.perfectDodgeWindow = 1.2;
      state.perfectDodgeTimeDilation = 1.2;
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

  perfectDash(enemy) {
    if (!enemy || enemy.dead) return;
    this.perfectDashCooldowns.set(enemy, 2.0);
    const dmg = (24 + effectiveValue(this.value) * 0.9) * this.dmgBuff;
    enemy.takeDamage(dmg, this);
    this.nearEnemyDuringDash = null;
    this.dashCooldown = 0;
    state.screenShake = 5;
    state.hitstop = 0.06;
    state.flashAlpha = 0.3;
    state.floatingTexts.push(new FloatingText(enemy.x, enemy.y - enemy.size - 15, '+PERFECT', '#222', 1.0, null, 22));
    for (let i = 0; i < 25; i++) {
      const a = rand(0, Math.PI * 2);
      state.particles.push(new Particle(
        enemy.x + Math.cos(a) * enemy.size * 0.5,
        enemy.y + Math.sin(a) * enemy.size * 0.5,
        Math.cos(a) * rand(4, 10), Math.sin(a) * rand(4, 10),
        rand(3, 7), '#444', rand(0.4, 0.8)
      ));
    }
    for (let i = 0; i < 15; i++) {
      state.particles.push(new Particle(
        this.x + rand(-10, 10), this.y + rand(-10, 10),
        rand(-5, 5), rand(-5, 5),
        rand(3, 8), '#222', rand(0.3, 0.6)
      ));
    }
  }

  swapOperator() {
    this.activeOpIndex = (this.activeOpIndex + 1) % this.operators.length;
    const op = OPERATORS[this.operators[this.activeOpIndex]];
    if (op) {
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, op.symbol, '#444', 0.5, null, 24));
    }
  }

  activateOverflow() {
    if (this.overflowCharges > 0 && !this.overflowActive) {
      this.overflowCharges--;
      this.overflowActive = true;
      this.overflowTimer = this.overflowDuration;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'OVERFLOW ACTIVE', '#844', 1.5, null, 32));
    }
  }

  activateInfinityBurst() {
    if (this.infinityCharged) {
      this.infinityCharged = false;
      this.infinityMeter = 0;
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < 300) e.takeDamage(50 + this.value * 2, this);
      }
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, '∞ INFINITY BURST', '#7c4dff', 1.5, null, 36));
      state.screenShake = 8;
      state.hitstop = 0.1;
    }
  }

  hasRelic(id) {
    return this.relics && this.relics.some(r => r.id === id);
  }

  // Brief visual flourish when a relic fires — a ring at the player plus a
  // soft screen flash, so build-defining effects are legible in the chaos.
  relicVFX(color) {
    state.particles.push(new ExpandingRing(this.x, this.y, color || '#b14cff'));
    state.flashAlpha = Math.max(state.flashAlpha || 0, 0.18);
  }

  takeDamage(dmg) {
    if (this.invincible > 0 || this.dashTimer > 0) return;

    state.combo = 0;
    state.comboTimer = 0;
    state.comboMilestones.clear();

    if (this.parryWindow > 0) {
      this.parryWindow = 0;
      this.invincible = 0.2;
      state.parryCount = (state.parryCount || 0) + 1;
      playOperatorEq();
      const reflectDmg = Math.max(dmg * 2, 10);
      let nearest = null;
      let nearDistP = Infinity;
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - this.x, e.y - this.y);
        if (d < nearDistP && d < 300) { nearDistP = d; nearest = e; }
      }
      if (nearest) {
        nearest.takeDamage(reflectDmg);
        state.floatingTexts.push(new FloatingText(nearest.x, nearest.y - 20, `⇄ ${reflectDmg}`, '#444', 0.6, null, 14));
      }
      for (let i = 0; i < 12; i++) {
        state.particles.push(new Particle(
          this.x + rand(-10, 10), this.y + rand(-10, 10),
          rand(-5, 5), rand(-5, 5), rand(2, 4), '#666', rand(0.2, 0.4)
        ));
      }
      return;
    }

    if (this.hasRelic('roundingError') && rng() < 0.05) {
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, '≈ MISS', '#999', 0.5, null, 14));
      return;
    }

    if (this.hasRelic && this.hasRelic('contradictionResolved') && this.contradictionArmed && dmg > 0) {
      this.contradictionArmed = false;
      this.noDamageTimer = 0;
      const novaDmg = 0.2 * this.maxHp;
      const novaR = 160;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 30, '∴ NOVA!', '#ffd700', 1.0, null, 26));
      this.relicVFX('#ffd700');
      state.screenShake = 10;
      state.hitstop = 0.08;
      state.particles.push(new ExpandingRing(this.x, this.y, '#ffd700'));
      playMilestone();
      for (const e of state.enemies) {
        if (e.dead) continue;
        if (Math.hypot(e.x - this.x, e.y - this.y) < novaR) e.takeDamage(novaDmg, this);
      }
      return;
    }

    if (this.overflowActive) {
      const valueLoss = Math.min(this.value, dmg * 2);
      this.value = Math.max(0, this.value - valueLoss);
      this.invincible = 0.2;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 15, `−${valueLoss} ∞`, '#844', 0.5, null, 14));
      for (let i = 0; i < 6; i++) {
        state.particles.push(new Particle(this.x + rand(-10, 10), this.y + rand(-10, 10), rand(-3, 3), rand(-3, 3), rand(2, 5), '#844', rand(0.2, 0.4)));
      }
      return;
    }

    if (this.shieldHp > 0) {
      this.shieldHp -= dmg;
      if (this.shieldHp < 0) { this.hp += this.shieldHp; this.shieldHp = 0; }
      this.invincible = 0.15;
      return;
    }
    this.lastDamageTime = state.gameTime;
    this.noDamageTimer = 0;
    this.contradictionArmed = false;
    if (this.charCfg && this.charCfg.valueHp) {
      const valueLoss = Math.min(this.value, dmg * 2);
      this.value = Math.max(0, this.value - valueLoss);
      if (this.value <= 0) this.value = 0;
      this.invincible = 0.3;
      state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 10, `−${valueLoss} value`, '#844', 0.6, null, 14));
      for (let i = 0; i < 10; i++) {
        state.particles.push(new Particle(
          this.x + rand(-15, 15), this.y + rand(-15, 15),
          rand(-4, 4), rand(-4, 4),
          rand(2, 5), '#844', rand(0.3, 0.7)
        ));
      }
      if (this.hp <= 0) { this.hp = 0; state.gameOver = true; }
      return;
    }
    this.hp -= dmg;
    this.invincible = 0.3;
    for (let i = 0; i < 10; i++) {
      state.particles.push(new Particle(
        this.x + rand(-15, 15), this.y + rand(-15, 15),
        rand(-4, 4), rand(-4, 4),
        rand(2, 5), '#c44', rand(0.3, 0.7)
      ));
    }
    if (this.hp <= 0) {
      if (this.hasRelic && this.hasRelic('offByOne') && this.offByOneAvailable) {
        this.hp = 1;
        this.offByOneAvailable = false;
        this.relicVFX('#00e5ff');
        state.floatingTexts.push(new FloatingText(this.x, this.y - this.size - 20, 'OFF BY ONE', '#ffd700', 1.0, null, 20));
      } else {
        this.hp = 0;
        state.gameOver = true;
      }
    }
  }

  draw() {
    ctx.save();
    ctx.translate(this.x, this.y);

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

    const fontSize = this.size * 0.7;

    if (this.value > 0) {
      ctx.fillStyle = '#888';
      ctx.font = `${Math.max(10, fontSize * 0.25)}px "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`+${Math.floor(this.value)}`, 0, -this.size * 0.3);
    }

    ctx.font = `bold ${fontSize}px "Times New Roman", "Georgia", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const t = clamp(this.value / 100, 0, 1);
    ctx.fillStyle = `rgb(${lerp(30, 200, t)},${lerp(30, 160, t)},${lerp(30, 50, t)})`;

    if (stage >= 2) {
      ctx.strokeStyle = `rgba(0,0,0,${0.2 + t * 0.3})`;
      ctx.lineWidth = 2;
      ctx.strokeText('0', 0, 2);
    }
    ctx.fillText('0', 0, 2);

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
      ctx.font = `${fontSize * 0.35}px "Times New Roman", serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillText('◊', 0, -this.size * 0.35 + crownPulse);
    }

    ctx.restore();

    if (this.slashActive) {
      ctx.save();
      ctx.translate(this.x, this.y);
      const startA = this.slashAngle - 0.6;
      const endA = this.slashAngle + 0.6;
      ctx.strokeStyle = `rgba(0,0,0,${this.attackDuration * 2})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, this.slashRadius, startA, endA);
      ctx.stroke();

      ctx.strokeStyle = `rgba(0,0,0,${this.attackDuration * 1.5})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, this.slashRadius + 5, startA, endA);
      ctx.stroke();
      ctx.restore();
    }
  }
}
