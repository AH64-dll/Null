import { ctx, W, H } from './canvas.js';
import { rand, clamp, rng, effectiveValue } from './utils.js';
import { Particle, FloatingText, MathSymbol } from './effects.js';
import { KatanaPlayer } from './katana-player.js';
import { Clone, LedgerFragmentPickup } from './powerups.js';
import { initAudio, initMusic, startMusic, stopMusic, updateMusic, playHeartbeat, suspendAudio, resumeAudio } from './audio.js';
import { state } from './state.js';
import { startWave, endWave, spawnEnemy } from './wave.js';
import { updateHUD, showEpilogue, renderCodex, renderAchievements, renderCharacterSelect } from './ui.js';
import { initHazards, updateHazards, drawHazards } from './hazards.js';
import { REST_FLAVOR } from '../data/lore.js';
import { Camera } from './camera.js';
import { DEFAULT_KEYS, KEY_LABELS } from '../data/keys.js';

window.keys = {};
let keyBindings = JSON.parse(localStorage.getItem('nz_keys_v2'));
if (!keyBindings) {
  keyBindings = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    keyBindings[action] = [...keys];
  }
}
window.keyBindings = keyBindings;
let mouseX = 0, mouseY = 0;
window.mouseX = mouseX;
window.mouseY = mouseY;

let seededRand = null;
function srand(seed) {
  let s = seed | 0;
  seededRand = function() {
    s |= 0; s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function rngFn() { return seededRand ? seededRand() : Math.random(); }
window.rng = rngFn;

const BIOMES = [
  { waveMin: 0,  bg: '#ffffff', tint: '#f8f8f8', name: 'Origin',       accent: '#e8e8e8' },
  { waveMin: 5,  bg: '#ffffff', tint: '#f2f5fa', name: 'Prime Field',  accent: '#dce6f0' },
  { waveMin: 10, bg: '#ffffff', tint: '#faf5f2', name: 'Imaginary',    accent: '#f0e6dc' },
  { waveMin: 15, bg: '#ffffff', tint: '#f2faf5', name: 'Transcendent', accent: '#dcf0e6' },
  { waveMin: 20, bg: '#ffffff', tint: '#faf2f5', name: '∞',            accent: '#f0dce6' },
];

function getBiome() {
  let biome = BIOMES[0];
  for (const b of BIOMES) {
    if (state.wave >= b.waveMin) biome = b;
  }
  return biome;
}

const ACHIEVEMENTS = [
  { id: 'firstKill',   name: 'First Blood',     desc: 'Kill your first enemy',                     check: () => state.kills >= 1 },
  { id: 'value10',     name: 'Value',           desc: 'Reach absorbed value 10',                   check: () => state.player && state.player.value >= 10 },
  { id: 'value50',     name: 'Milestone',       desc: 'Reach absorbed value 50',                   check: () => state.player && state.player.value >= 50 },
  { id: 'value200',    name: 'Crowned',         desc: 'Reach absorbed value 200',                  check: () => state.player && state.player.value >= 200 },
  { id: 'wave5',       name: 'Survivor',        desc: 'Reach wave 5',                              check: () => state.wave >= 5 },
  { id: 'wave10',      name: 'Veteran',         desc: 'Reach wave 10',                             check: () => state.wave >= 10 },
  { id: 'wave15',      name: 'Overflow',        desc: 'Reach wave 15',                             check: () => state.wave >= 15 },
  { id: 'wave20',      name: 'Unstoppable',     desc: 'Reach wave 20',                             check: () => state.wave >= 20 },
  { id: 'wave25',      name: 'The Void',        desc: 'Reach wave 25',                             check: () => state.wave >= 25 },
  { id: 'bossKill',    name: 'Warden Slayer',   desc: 'Defeat a boss',                             check: () => state.bossesDefeated > 0 },
  { id: 'combo25',     name: 'Combo King',      desc: 'Reach a 25 combo streak',                   check: () => state.comboMilestones.has(25) },
  { id: 'combo50',     name: 'Masterstroke',    desc: 'Reach a 50 combo streak',                   check: () => state.comboMilestones.has(50) },
  { id: 'frag10',      name: 'Collector',       desc: 'Collect 10 Ledger Fragments',               check: () => { try { return JSON.parse(localStorage.getItem('nz_fragments') || '[]').length >= 10; } catch(e) { return false; } } },
  { id: 'fragAll',     name: 'Archivist',       desc: 'Collect all 20 Ledger Fragments',           check: () => { try { return JSON.parse(localStorage.getItem('nz_fragments') || '[]').length >= 20; } catch(e) { return false; } } },
  { id: 'charHalf',    name: 'Double Trouble',  desc: 'Reach wave 10 as ½ (Half)',                 check: () => state.selectedChar === 'h' && state.wave >= 10 },
  { id: 'charImag',    name: 'Imaginary Friend',desc: 'Reach wave 10 as i (Imaginary)',            check: () => state.selectedChar === 'i' && state.wave >= 10 },
  { id: 'charNeg',     name: 'Negative Thinking',desc: 'Reach wave 10 as −1 (Negative One)',       check: () => state.selectedChar === '-1' && state.wave >= 10 },
];

export function checkAchievements() {
  if (!state.unlockedAchievements) {
    try {
      const stored = JSON.parse(localStorage.getItem('nz_achievements') || '[]');
      state.unlockedAchievements = Array.isArray(stored) ? stored : [];
    } catch (e) {
      state.unlockedAchievements = [];
    }
  }
  for (const a of ACHIEVEMENTS) {
    if (!state.unlockedAchievements.includes(a.id) && a.check()) {
      state.unlockedAchievements.push(a.id);
      localStorage.setItem('nz_achievements', JSON.stringify(state.unlockedAchievements));
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 + 30, `🏆 ${a.name}`, '#b8953a', 3.0, null, 28));
    }
  }
}

export function initGame() {
  const modeKey = 'nzHighScore_' + (state.gameMode || 'normal');
  state.highScore = parseInt(localStorage.getItem(modeKey) || '0');
  state.player = new KatanaPlayer(state.selectedChar || '0');
  state.clone = null;
  if (state.player.charCfg && state.player.charCfg.clone) {
    state.clone = new Clone(state.player);
  }
  state.enemies = [];
  state.projectiles = [];
  state.particles = [];
  state.floatingTexts = [];
  state.pickups = [];
  state.powerups = [];
  state.score = 0;
  state.kills = 0;
  state.gameTime = 0;
  state.spawnTimer = 0;
  state.difficulty = 1;
  state.maxEnemies = 5;
  state.combo = 0;
  state.comboTimer = 0;
  state.comboMilestones = new Set();
  state.wave = 0;
  state.waveTimer = 0;
  state.waveState = 'idle';
  state.bossActive = false;
  state.bossesDefeated = 0;
  state.waveSpawnCount = 0;
  state.hitstop = 0;
  state.flashAlpha = 0;
  state.screenShake = 0;
  state.screenShakeX = 0;
  state.screenShakeY = 0;
  state.cameraZoom = 0;
  state.vignetteAlpha = 0;
  state.perfectDodgeTimeDilation = 0;
  state.paused = false;
  state.restCount = 0;

  state.fragmentsPickedUp = JSON.parse(localStorage.getItem('nz_fragments') || '[]');

  state.mathSymbols = [];
  for (let i = 0; i < 20; i++) {
    state.mathSymbols.push(new MathSymbol());
  }
  state.accessibilityMode = document.getElementById('accessibility-toggle').checked;
  initHazards();
}

export function update(dt, playerDt = dt) {
  state.gameTime += dt;

  updateMusic(dt, state.wave, state.bossActive);

  // Low HP heartbeat
  if (state.player && state.player.hp / state.player.maxHp < 0.25) {
    if (!state._heartbeatTimer) state._heartbeatTimer = 0;
    state._heartbeatTimer -= dt;
    if (state._heartbeatTimer <= 0) {
      playHeartbeat();
      state._heartbeatTimer = 0.8;
    }
  } else {
    state._heartbeatTimer = 0;
  }

  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.combo = 0;
      state.comboMilestones.clear();
    }
  }

  const p = state.player;
  if (p && p.ledgerDeficit > 0) {
    p.ledgerDeficit -= dt;
    if (p.invincible <= 0 && p.dashTimer <= 0) {
      p.hp -= 1.5 * dt;
      if (p.hp <= 0) {
        p.hp = 0;
        state.gameOver = true;
      }
    }
    if (p.ledgerDeficit <= 0) {
      p.ledgerDeficit = 0;
    }
  }

  if (state.combo >= 10 && !state.comboMilestones.has(10)) {
    state.comboMilestones.add(10);
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 80, 'CARRY THE ONE', '#111', 1.5, null, 28));
    state.screenShake = 3;
  }
  if (state.combo >= 25 && !state.comboMilestones.has(25)) {
    state.comboMilestones.add(25);
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 20);
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, 'ROUND UP +20 HP', '#111', 1.5, null, 28));
    state.screenShake = 3;
  }
  if (state.combo >= 50 && !state.comboMilestones.has(50)) {
    state.comboMilestones.add(50);
    for (const e of state.enemies) {
      if (Math.hypot(state.player.x - e.x, state.player.y - e.y) < 200) {
        e.takeDamage(30, state.player);
      }
    }
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 50, 'SIGNIFICANT FIGURES', '#111', 2.0, null, 32));
    state.screenShake = 5;
    state.flashAlpha = 0.3;
  }

  if (state.waveState === 'idle') {
    startWave();
  } else if (state.waveState === 'rest') {
    state.waveTimer += dt;
    if (state.waveTimer > 2) {
      startWave();
    }
  } else if (state.waveState === 'active') {
    const enemiesPerWave = 4 + state.wave * 2;
    state.difficulty = 1 + state.wave * 1.5;
    state.maxEnemies = enemiesPerWave;

    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0 && state.enemies.length < state.maxEnemies && state.waveSpawnCount < state.maxEnemies) {
      const spawnCount = Math.min(1 + Math.floor(state.wave / 3), 3);
      for (let i = 0; i < spawnCount; i++) {
        if (state.enemies.length < state.maxEnemies && state.waveSpawnCount < state.maxEnemies) {
          spawnEnemy();
          state.waveSpawnCount++;
        }
      }
      state.spawnTimer = Math.max(1.2 - state.wave * 0.03, 0.3);
    }

    if (state.waveSpawnCount >= state.maxEnemies && state.enemies.length === 0 && !state.bossActive) {
      endWave();
    }
  }

  state.player.update(playerDt);

  state.enemies = state.enemies.filter(e => {
    const alive = e.update(dt);
    return alive && (!e.dead || e.dissolveTimer > 0);
  });

  state.particles = state.particles.filter(p => { p.update(dt); return p.alive; });
  state.floatingTexts = state.floatingTexts.filter(f => { f.update(dt); return f.alive; });

  state.pickups = state.pickups.filter(p => {
    p.update(dt);
    if (p.alive && state.player && Math.hypot(p.x - state.player.x, p.y - state.player.y) < p.size + state.player.size * 0.3) {
      if (p instanceof LedgerFragmentPickup) {
        const frag = p.getFragment();
        if (frag) {
          if (!state.fragmentsPickedUp) state.fragmentsPickedUp = [];
          if (!state.fragmentsPickedUp.includes(frag.id)) {
            state.fragmentsPickedUp.push(frag.id);
            localStorage.setItem('nz_fragments', JSON.stringify(state.fragmentsPickedUp));
          }
          state.floatingTexts.push(new FloatingText(p.x, p.y - 20, `📖 ${frag.text}`, '#887755', 3.5, null, 12));
          state.score += 100;
        }
        for (let i = 0; i < 6; i++) {
          state.particles.push(new Particle(p.x, p.y, rand(-2, 2), rand(-2, 2), rand(2, 4), '#c8b88a', rand(0.4, 0.7)));
        }
        return false;
      }
      if (p.type === 'medkit') {
        if (state.player.hp >= state.player.maxHp) return true;
        const heal = state.player.maxHp * 0.3;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, `+${Math.floor(heal)} HP`, '#00ff66', 1.0, null, 18));
        for (let i = 0; i < 10; i++) {
          state.particles.push(new Particle(p.x, p.y, rand(-3, 3), rand(-3, 3), rand(2, 5), '#00ff66', rand(0.3, 0.6)));
        }
        return false;
      }
      if (p.type === 'hp') {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + 30);
      } else {
        state.player.value += 5;
        state.score += 50;
      }
      for (let i = 0; i < 10; i++) {
        state.particles.push(new Particle(p.x, p.y, rand(-3, 3), rand(-3, 3), rand(2, 5), '#888', rand(0.3, 0.6)));
      }
      return false;
    }
    return p.alive;
  });

  if (state.clone) state.clone.update(dt);

  state.projectiles = state.projectiles.filter(p => { p.update(dt); return p.alive; });

  state.powerups = state.powerups.filter(p => {
    p.update(dt);
    if (p.alive && state.player && Math.hypot(p.x - state.player.x, p.y - state.player.y) < p.size + state.player.size * 0.3) {
      if (p.type === 'dmg') {
        state.player.dmgBuff = 2.0;
        state.player.dmgBuffTimer = p.duration || 5;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'DAMAGE UP!', '#333', 1.0, null, 18));
      } else if (p.type === 'speed') {
        state.player.speedBuff = 2.0;
        state.player.speedBuffTimer = p.duration || 5;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'SPEED UP!', '#333', 1.0, null, 18));
      } else if (p.type === 'shield') {
        state.player.shieldHp = 30;
        state.floatingTexts.push(new FloatingText(p.x, p.y - 20, 'SHIELD!', '#333', 1.0, null, 18));
      }
      for (let i = 0; i < 12; i++) {
        state.particles.push(new Particle(p.x, p.y, rand(-4, 4), rand(-4, 4), rand(3, 7), '#888', rand(0.3, 0.7)));
      }
      return false;
    }
    return p.alive;
  });

  for (const s of state.mathSymbols) s.update(dt);
  updateHazards(dt);

  if (rng() < 0.3) {
    state.particles.push(new Particle(
      rand(0, W), H + 5,
      rand(-0.2, 0.2), rand(-1.0, -0.3),
      rand(1, 3), 'rgba(0,0,0,0.04)', rand(3, 8)
    ));
  }

  if (state.player.dashTimer > 0) {
    const player = state.player;
    if (!player.dashHitSet) player.dashHitSet = new Set();
    for (const enemy of state.enemies) {
      if (enemy.dead || player.dashHitSet.has(enemy)) continue;
      if (Math.hypot(player.x - enemy.x, player.y - enemy.y) < player.size * 0.5 + enemy.size * 0.5) {
        player.dashHitSet.add(enemy);
        enemy.takeDamage(5 + effectiveValue(player.value) * 0.3, player);
        if (player.dashHitSet.size === 1) state.hitstop = 0.03;
      }
    }
  }

  checkAchievements();

  if (state.gameOver) {
    stopMusic();
    showEpilogue();
    return;
  }

  updateHUD();
}

function draw() {
  for (const s of state.mathSymbols) s.draw();
  drawHazards(ctx);
  for (const p of state.pickups) p.draw();
  for (const p of state.powerups) p.draw();
  for (const e of state.enemies) e.draw();
  for (const p of state.projectiles) p.draw();
  for (const p of state.particles) p.draw();
  if (state.player) state.player.draw();
  if (state.clone) state.clone.draw();
  for (const f of state.floatingTexts) f.draw();

  for (let x = 0; x < W; x += 50) {
    const edgeDist = Math.min(x, W - x) / (W * 0.5);
    const gridAlpha = 0.02 * edgeDist;
    ctx.strokeStyle = `rgba(0,0,0,${gridAlpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 50) {
    const edgeDist = Math.min(y, H - y) / (H * 0.5);
    const gridAlpha = 0.02 * edgeDist;
    ctx.strokeStyle = `rgba(0,0,0,${gridAlpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(30, H - 20);
  ctx.lineTo(W - 30, H - 20);
  ctx.stroke();
  for (let x = 50; x < W - 30; x += 60) {
    ctx.beginPath(); ctx.moveTo(x, H - 16); ctx.lineTo(x, H - 24); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.font = `${8 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(String(Math.floor(x / 60)), x, H - 22);
  }
}

function drawScreenUI() {
  if (state.gameRunning && state.combo > 1 && state.comboTimer > 0) {
    const comboAlpha = clamp(state.comboTimer / 2, 0, 0.6);
    const comboPulse = Math.sin(Date.now() * 0.01) * 0.5;
    const comboGlow = Math.min(state.combo / 25, 1);
    ctx.save();
    ctx.translate(W / 2, 60);
    const scale = 1 + Math.min(state.combo * 0.02, 0.2);
    ctx.scale(scale, scale);

    if (state.combo >= 10) {
      ctx.shadowColor = `rgba(0,0,0,${0.1 + comboGlow * 0.15})`;
      ctx.shadowBlur = 10 + comboGlow * 20;
    }

    ctx.fillStyle = `rgba(0,0,0,${comboAlpha})`;
    const comboSize = 28 + Math.min(state.combo, 20);
    ctx.font = `bold ${(comboSize + comboPulse) * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(`${state.combo}x COMBO`, 0, 0);
    ctx.shadowBlur = 0;

    if (state.combo >= 10) {
      ctx.fillStyle = `rgba(0,0,0,${comboAlpha * 0.3 + comboGlow * 0.4})`;
      ctx.fillRect(-comboSize * 1.5, comboSize * 0.4, comboSize * 3, 1 + comboGlow * 2);
    }

    if (state.combo >= 10 && state.comboTimer > 0.5) {
      ctx.fillStyle = `rgba(0,0,0,${comboAlpha * 0.3})`;
      ctx.font = `${10 * (state.textScale || 1)}px "Times New Roman", serif`;
      ctx.textBaseline = 'top';
      const labels = [];
      if (state.comboMilestones.has(10)) labels.push('✓ Carry');
      if (state.comboMilestones.has(25)) labels.push('✓ Round');
      if (state.comboMilestones.has(50)) labels.push('✓ SigFig');
      if (labels.length > 0) ctx.fillText(labels.join(' '), 0, comboSize * 0.7);
    }
    ctx.restore();
  }

  if (state.waveState === 'rest' && state.player) {
    const val = Math.floor(state.player.value);
    let flavor = REST_FLAVOR[REST_FLAVOR.length - 1].text;
    for (const entry of REST_FLAVOR) {
      if (val >= entry.min) { flavor = entry.text; break; }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.font = `${13 * (state.textScale || 1)}px "Times New Roman", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(flavor, W / 2, H / 2 + 80);

    const restDuration = state.restDuration;
    const remaining = Math.max(0, restDuration - state.waveTimer);
    const barW = 120;
    const barH = 3;
    const barX = W / 2 - barW / 2;
    const barY = H / 2 + 105;
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(barX, barY, barW * (remaining / restDuration), barH);
  }
}

let lastTime = 0;
let dilationFilterSupported = true;

function gameLoop(time) {
  const rawDt = Math.min((time - lastTime) / 1000, 0.05);
  lastTime = time;

  let dt = rawDt;
  if (!state.accessibilityMode && state.hitstop > 0) {
    dt = 0;
    state.hitstop -= rawDt;
    if (state.hitstop < 0) state.hitstop = 0;
  }

  if (state.perfectDodgeTimeDilation > 0) {
    state.perfectDodgeTimeDilation -= rawDt;
    if (state.perfectDodgeTimeDilation < 0) state.perfectDodgeTimeDilation = 0;
  }

  const worldDt = state.perfectDodgeTimeDilation > 0 ? dt * 0.2 : dt;

  Camera.update(dt);

  const biome = getBiome();
  if (ctx) {
    if (ctx.createRadialGradient) {
      const bgGrad = ctx.createRadialGradient(W/2, H/2, 0, W/2, H/2, W * 0.7);
      bgGrad.addColorStop(0, '#fdfcfa');
      bgGrad.addColorStop(0.7, '#f8f6f2');
      bgGrad.addColorStop(1, '#f0ece4');
      ctx.fillStyle = bgGrad;
    } else {
      ctx.fillStyle = biome.bg || '#ffffff';
    }
    Camera.apply(ctx);
    ctx.fillRect(-40, -40, W + 80, H + 80);

    if (state.wave >= 5) {
      ctx.fillStyle = biome.tint;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }

    if (ctx.createRadialGradient) {
      const vigGrad = ctx.createRadialGradient(W/2, H/2, W * 0.3, W/2, H/2, W * 0.7);
      vigGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vigGrad.addColorStop(1, 'rgba(0,0,0,0.06)');
      ctx.fillStyle = vigGrad;
      ctx.fillRect(0, 0, W, H);
    }
  }

  if (state.gameRunning && !state.gameOver && !state.paused) {
    update(worldDt, dt);
  }

  if (ctx) {
    let dilationGrayscale = false;
    if (state.perfectDodgeTimeDilation > 0 && dilationFilterSupported) {
      try {
        ctx.filter = 'grayscale(1)';
        dilationGrayscale = typeof ctx.filter === 'string';
        if (!dilationGrayscale) dilationFilterSupported = false;
      } catch (e) {
        dilationFilterSupported = false;
      }
    }
    draw();
    Camera.reset(ctx);
    if (dilationGrayscale) ctx.filter = 'none';

    if (state.flashAlpha > 0) {
      ctx.fillStyle = `rgba(255,255,255,${state.flashAlpha})`;
      ctx.fillRect(0, 0, W, H);
    }

    drawScreenUI();

    if (state.perfectDodgeTimeDilation > 0 && !dilationFilterSupported) {
      // CRT fallback for environments without ctx.filter: cool tint + scanlines
      ctx.fillStyle = 'rgba(80, 140, 255, 0.06)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 2);
    }

    if (state.player && state.gameRunning && !state.gameOver) {
      const hpPct = state.player.hp / state.player.maxHp;
      state.vignetteAlpha = hpPct < 0.3 ? (0.3 - hpPct) * 1.5 : 0;
      if (state.vignetteAlpha > 0) {
        let fill = 'rgba(0,0,0,0.1)';
        if (ctx.createRadialGradient) {
          const grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.7);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, `rgba(0,0,0,${state.vignetteAlpha * 0.5})`);
          fill = grad;
        }
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, W, H);
        if (Math.sin(Date.now() * 0.005) > 0) {
          ctx.fillStyle = `rgba(0,0,0,${state.vignetteAlpha * 0.3})`;
          ctx.font = `${14 * (state.textScale || 1)}px "Times New Roman", serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText('⚠ LOW HP', W / 2, H - 40);
        }
      }
    }
  }

  requestAnimationFrame(gameLoop);
}

function findActionForKey(key) {
  for (const [action, keys] of Object.entries(keyBindings)) {
    if (keys.includes(key)) return action;
  }
  return null;
}

function handleAction(action) {
  if (!state.player || !state.gameRunning || state.gameOver) return;
  switch (action) {
    case 'dash': state.player.dash(); break;
    case 'jump': state.player.jump(); break;
  }
}

document.addEventListener('keydown', e => {
  const key = e.key ? e.key.toLowerCase() : '';
  window.keys[key] = true;
  
  if (e.key === 'Escape' || key === 'p') {
    if (state.gameRunning && !state.gameOver) {
      state.paused = !state.paused;
      if (state.paused) suspendAudio(); else resumeAudio();
      const ps = document.getElementById('pause-screen');
      if (ps) ps.classList.toggle('hidden', !state.paused);
      e.preventDefault();
      return;
    }
  }

  if (state.paused) return;

  const p = state.player;
  if (!p || !state.gameRunning || state.gameOver) return;
  const action = findActionForKey(key);
  if (action) {
    e.preventDefault();
    handleAction(action);
  }
});

document.addEventListener('keyup', e => {
  window.keys[e.key.toLowerCase()] = false;
});

function safeAddListener(id, event, cb) {
  const el = document.getElementById(id);
  if (el) el.addEventListener(event, cb);
}

const canvasEl = document.getElementById('gameCanvas');
if (canvasEl) {
  canvasEl.addEventListener('mousemove', e => {
    const rect = e.target.getBoundingClientRect();
    mouseX = e.clientX - rect.left;
    mouseY = e.clientY - rect.top;
    window.mouseX = mouseX;
    window.mouseY = mouseY;
  });

  canvasEl.addEventListener('contextmenu', e => {
    e.preventDefault();
  });

  canvasEl.addEventListener('mousedown', e => {
    if (!state.gameRunning || state.gameOver || state.paused || !state.player) return;
    const rect = e.target.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const angle = Math.atan2(my - state.player.y, mx - state.player.x);
    const btnKey = 'mouse' + (e.button + 1);
    if (keyBindings.gun && keyBindings.gun.includes(btnKey)) { state.player.shootPistol(angle); }
    if (keyBindings.sword && keyBindings.sword.includes(btnKey)) { state.player.swingSword(angle); }
  });
}

document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.gameMode = btn.dataset.mode;
    const seedDisplay = document.getElementById('daily-seed-display');
    if (seedDisplay) {
      if (state.gameMode === 'daily') {
        const today = new Date().toISOString().slice(0, 10);
        seedDisplay.textContent = `Seed: ${today}`;
        seedDisplay.classList.remove('hidden');
      } else {
        seedDisplay.classList.add('hidden');
      }
    }
  });
});

safeAddListener('start-btn', 'click', () => {
  initAudio();
  initMusic();
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  if (state.gameMode === 'daily') {
    const today = new Date().toISOString().slice(0, 10);
    let seed = 0;
    for (let i = 0; i < today.length; i++) seed = seed * 31 + today.charCodeAt(i);
    srand(seed);
  } else {
    seededRand = null;
  }
  initGame();
  state.gameRunning = true;
  startMusic();
});

safeAddListener('achievements-btn', 'click', () => {
  renderAchievements();
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  const viewer = document.getElementById('achievements-viewer');
  if (viewer) viewer.classList.remove('hidden');
});

safeAddListener('achievements-close-btn', 'click', () => {
  const viewer = document.getElementById('achievements-viewer');
  if (viewer) viewer.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
});

safeAddListener('accessibility-toggle', 'change', () => {
  const toggle = document.getElementById('accessibility-toggle');
  if (state && toggle) state.accessibilityMode = toggle.checked;
});

const tsSelect = document.getElementById('text-scale');
const savedTs = localStorage.getItem('nz_textScale') || '1';
state.textScale = parseFloat(savedTs);
if (tsSelect) {
  tsSelect.value = savedTs;
  tsSelect.addEventListener('change', () => {
    state.textScale = parseFloat(tsSelect.value);
    localStorage.setItem('nz_textScale', tsSelect.value);
  });
}

const cbSelect = document.getElementById('colorblind-mode');
const savedCb = localStorage.getItem('nz_colorblind') || 'none';
if (cbSelect) {
  cbSelect.value = savedCb;
  cbSelect.addEventListener('change', () => {
    localStorage.setItem('nz_colorblind', cbSelect.value);
    applyColorblindFilter(cbSelect.value);
  });
}

function applyColorblindFilter(mode) {
  const canvas = document.getElementById('gameCanvas');
  if (canvas) canvas.className = mode !== 'none' ? `colorblind-${mode}` : '';
}
applyColorblindFilter(savedCb);

function buildKeyBindingsUI() {
  const list = document.getElementById('key-bindings-list');
  if (!list) return;
  list.innerHTML = '';
  for (const [action, keys] of Object.entries(keyBindings)) {
    const label = KEY_LABELS[action] || action;
    const row = document.createElement('div');
    row.className = 'key-binding-row';
    row.innerHTML = `<span>${label}</span>`;
    const keysContainer = document.createElement('div');
    keysContainer.className = 'key-binding-keys';
    keys.forEach((key, idx) => {
      const btn = document.createElement('button');
      btn.className = 'key-binding-btn';
      btn.textContent = key;
      btn.dataset.action = action;
      btn.dataset.idx = idx;
      btn.addEventListener('click', startKeyCapture);
      keysContainer.appendChild(btn);
    });
    row.appendChild(keysContainer);
    list.appendChild(row);
  }
}

let captureHandlers = null;

function stopKeyCapture() {
  if (!captureHandlers) return;
  document.removeEventListener('keydown', captureHandlers);
  document.removeEventListener('mousedown', captureHandlers);
  captureHandlers = null;
}

function startKeyCapture(e) {
  if (captureHandlers) return;
  const btn = e.target;
  const action = btn.dataset.action;
  const idx = parseInt(btn.dataset.idx);
  btn.textContent = 'Press a key...';
  btn.classList.add('capturing');

  const handler = (ev) => {
    ev.preventDefault();
    const key = ev.key ? ev.key.toLowerCase() : '';
    if (!key && ev.button !== undefined) {
      btn.textContent = 'mouse' + (ev.button + 1);
      btn.classList.remove('capturing');
      keyBindings[action][idx] = 'mouse' + (ev.button + 1);
      localStorage.setItem('nz_keys_v2', JSON.stringify(keyBindings));
      stopKeyCapture();
      return;
    }
    btn.textContent = key || 'mouse' + ev.button;
    btn.classList.remove('capturing');
    keyBindings[action][idx] = key;
    localStorage.setItem('nz_keys_v2', JSON.stringify(keyBindings));
    stopKeyCapture();
  };
  captureHandlers = handler;
  document.addEventListener('keydown', handler);
  document.addEventListener('mousedown', handler);
}

safeAddListener('show-key-bindings', 'click', () => {
  const panel = document.getElementById('key-bindings-panel');
  if (panel) {
    if (panel.style.display === 'none') {
      panel.style.display = 'block';
      buildKeyBindingsUI();
    } else {
      stopKeyCapture();
      panel.style.display = 'none';
    }
  }
});

safeAddListener('reset-keys-btn', 'click', () => {
  keyBindings = {};
  for (const [action, keys] of Object.entries(DEFAULT_KEYS)) {
    keyBindings[action] = [...keys];
  }
  localStorage.setItem('nz_keys_v2', JSON.stringify(keyBindings));
  buildKeyBindingsUI();
});

safeAddListener('choose-char-btn', 'click', () => {
  renderCharacterSelect();
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  const select = document.getElementById('character-select');
  if (select) select.classList.remove('hidden');
});

safeAddListener('char-back-btn', 'click', () => {
  const select = document.getElementById('character-select');
  if (select) select.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
});

safeAddListener('codex-btn', 'click', () => {
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.add('hidden');
  renderCodex();
  const viewer = document.getElementById('codex-viewer');
  if (viewer) viewer.classList.remove('hidden');
});

safeAddListener('codex-close-btn', 'click', () => {
  const viewer = document.getElementById('codex-viewer');
  if (viewer) viewer.classList.add('hidden');
  const startScreen = document.getElementById('start-screen');
  if (startScreen) startScreen.classList.remove('hidden');
});

safeAddListener('restart-btn', 'click', () => {
  stopMusic();
  initAudio();
  initMusic();
  const gameOverEl = document.getElementById('game-over');
  if (gameOverEl) gameOverEl.classList.add('hidden');
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  startMusic();
});

safeAddListener('close-keys-btn', 'click', () => {
  stopKeyCapture();
  const panel = document.getElementById('key-bindings-panel');
  if (panel) panel.style.display = 'none';
});

const resumeBtn = document.getElementById('resume-btn');
if (resumeBtn) resumeBtn.addEventListener('click', () => {
  if (state.gameRunning && !state.gameOver) {
    state.paused = false;
    resumeAudio();
    const ps = document.getElementById('pause-screen');
    if (ps) ps.classList.add('hidden');
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    suspendAudio();
  } else if (!state.paused) {
    resumeAudio();
  }
});

requestAnimationFrame(gameLoop);
