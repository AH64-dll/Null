import { W, H } from './canvas.js';
import { randInt, rng, clamp } from './utils.js';
import { FloatingText } from './effects.js';
import { RELICS, CHOICE_POOL, SPECIALIZATION_TREES } from '../data/relics.js';
import { EPILOGUE_LINES, LEDGER_FRAGMENTS } from '../data/lore.js';
import { OPERATORS } from '../data/operators.js';
import { CHARACTERS, isCharacterUnlocked } from '../data/characters.js';
import { getHpMult } from './enemy.js';
import { playMilestone } from './audio.js';
import { state } from './state.js';

export function updateHUD() {
  const p = state.player;
  const hud = document.getElementById('hud');
  if (hud) {
    if (state.gameRunning && !state.gameOver) {
      hud.classList.remove('hidden');
    } else {
      hud.classList.add('hidden');
      return;
    }
  }
  if (!p) return;

  // 1. Stage Badge & Name
  const stageElem = document.getElementById('player-stage-badge');
  if (stageElem) {
    if (p.value >= 200) stageElem.textContent = 'VOID BREACH — UNLIMITED';
    else if (p.value >= 50) stageElem.textContent = 'ANOMALY — UNFILED';
    else if (p.value >= 10) stageElem.textContent = 'CITIZEN — RECORDED';
    else stageElem.textContent = 'NOTATION — NON-VALUE';
  }

  // 2. HP & Shield Bars
  const hpElem = document.getElementById('player-hp');
  if (hpElem) hpElem.textContent = `HP: ${Math.max(0, Math.floor(p.hp))}/${Math.floor(p.maxHp)}`;
  const hpBar = document.getElementById('hp-bar');
  if (hpBar) hpBar.style.width = `${clamp((p.hp / p.maxHp) * 100, 0, 100)}%`;

  const shieldBar = document.getElementById('shield-bar');
  if (shieldBar) {
    if (p.shieldHp > 0) {
      shieldBar.style.width = `${clamp((p.shieldHp / p.maxHp) * 100, 0, 100)}%`;
    } else {
      shieldBar.style.width = '0%';
    }
  }

  // 3. Value & Power Level
  const valElem = document.getElementById('player-value');
  if (valElem) valElem.textContent = `VALUE: ${Math.floor(p.value)}`;
  const valBar = document.getElementById('value-bar');
  if (valBar) {
    let nextThreshold = 10;
    if (p.value >= 200) nextThreshold = 1000;
    else if (p.value >= 50) nextThreshold = 200;
    else if (p.value >= 10) nextThreshold = 50;
    valBar.style.width = `${clamp((p.value / nextThreshold) * 100, 0, 100)}%`;
  }

  // 4. Wave, Enemies, Score
  const modeTag = state.gameMode === 'normal' ? '' : ` [${state.gameMode.toUpperCase()}]`;
  const waveElem = document.getElementById('wave-display');
  if (waveElem) waveElem.textContent = `WAVE ${state.wave}${modeTag}`;
  const enemyElem = document.getElementById('enemy-count');
  if (enemyElem) enemyElem.textContent = state.enemies.length;
  const scoreElem = document.getElementById('score');
  if (scoreElem) scoreElem.textContent = state.score;

  // 5. Telemetry: DPS, Kills, Multiplier, Threat
  const dpsElem = document.getElementById('dps-counter');
  if (dpsElem) dpsElem.textContent = (state.dps || 0).toFixed(1);
  const killElem = document.getElementById('kill-count');
  if (killElem) killElem.textContent = state.kills || 0;
  const killCounterK = document.getElementById('kill-counter-k');
  if (killCounterK) {
    const tier = Math.floor((state.kills || 0) / 10);
    const mult = getHpMult();
    killCounterK.textContent = `K${tier} ×${mult.toFixed(2)}`;
  }

  const multElem = document.getElementById('multiplier-display');
  if (multElem) {
    const totalMult = ((p.dmgBuff || 1) * (p.overflowActive ? 2 : 1)).toFixed(1);
    multElem.textContent = `×${totalMult}`;
  }

  const threatElem = document.getElementById('threat-level');
  if (threatElem) {
    const threatLvl = Math.min(10, Math.floor(state.wave / 3) + 1);
    threatElem.textContent = `LVL ${threatLvl}`;
  }

  // 6. Buffs & Operator Sub-Bar
  let buffText = '';
  if (p.dmgBuff > 1) buffText += `×DMG ${p.dmgBuffTimer.toFixed(1)}s `;
  if (p.speedBuff > 1) buffText += `→SPD ${p.speedBuffTimer.toFixed(1)}s `;
  if (p.shieldHp > 0) buffText += `⊡SHD ${Math.floor(p.shieldHp)} `;
  if (p.ledgerDeficit > 0) buffText += `⟐DEFICIT ${p.ledgerDeficit.toFixed(1)}s `;
  const buffElem = document.getElementById('buff-indicators');
  if (buffElem) buffElem.textContent = buffText;

  const op = OPERATORS[p.operators[p.activeOpIndex]];
  const opElem = document.getElementById('operator-indicator');
  if (opElem && op) {
    const allOps = p.operators.map((k, i) => i === p.activeOpIndex ? `[${OPERATORS[k].symbol}]` : OPERATORS[k].symbol).join(' ');
    opElem.textContent = `STANCE: ${allOps}`;
  }

  // 7. Bottom Skills Bar
  const gunStatus = document.getElementById('gun-status');
  if (gunStatus) {
    if (p.gunCooldown > 0) gunStatus.textContent = `${p.gunCooldown.toFixed(1)}s`;
    else gunStatus.textContent = 'READY';
  }

  const swordStatus = document.getElementById('sword-combo-step');
  if (swordStatus) {
    const step = (p.swordComboStep || 0) + 1;
    swordStatus.textContent = `COMBO ${step}/3`;
  }

  const dodgeStatus = document.getElementById('dodge-status');
  if (dodgeStatus) {
    if (p.dashCooldown > 0) dodgeStatus.textContent = `${p.dashCooldown.toFixed(1)}s`;
    else dodgeStatus.textContent = 'READY';
  }

  const pdInd = document.getElementById('perfect-dodge-indicator');
  if (pdInd) {
    if (p.perfectDodgeWindow > 0 || state.perfectDodgeTimeDilation > 0) {
      pdInd.classList.remove('hidden');
    } else {
      pdInd.classList.add('hidden');
    }
  }

  const infinityStatus = document.getElementById('infinity-status');
  const infinityFill = document.getElementById('infinity-bar-fill');
  const infinityPct = p.infinityCharged ? 100 : Math.floor((p.infinityMeter / p.infinityMax) * 100);
  if (infinityStatus) infinityStatus.textContent = p.infinityCharged ? 'READY!' : `${infinityPct}%`;
  if (infinityFill) infinityFill.style.width = `${infinityPct}%`;

  const overflowStatus = document.getElementById('overflow-status');
  if (overflowStatus) {
    if (p.overflowActive) overflowStatus.textContent = `${p.overflowTimer.toFixed(1)}s`;
    else overflowStatus.textContent = 'READY';
  }

  // 8. Combo Counter Widget
  const comboWidget = document.getElementById('combo-widget');
  const comboNumber = document.getElementById('combo-number');
  const comboLabel = document.getElementById('combo-label');
  const comboFill = document.getElementById('combo-timer-fill');

  if (comboWidget) {
    if (state.combo > 1) {
      comboWidget.classList.remove('hidden');
      if (comboNumber) comboNumber.textContent = `${state.combo}×`;
      if (comboLabel) {
        if (state.combo >= 50) comboLabel.textContent = 'INFINITY BREACH';
        else if (state.combo >= 25) comboLabel.textContent = 'HYPER MATRIX';
        else if (state.combo >= 10) comboLabel.textContent = 'COMBINATORIAL SURGE';
        else comboLabel.textContent = 'COMBO STREAK';
      }
      if (comboFill) {
        const pct = clamp((state.comboTimer / 3.0) * 100, 0, 100);
        comboFill.style.width = `${pct}%`;
      }
    } else {
      comboWidget.classList.add('hidden');
    }
  }

  // 9. Perfect Dodge Banner
  const pdBanner = document.getElementById('perfect-dodge-banner');
  if (pdBanner) {
    if (state.perfectDodgeTimeDilation > 0) {
      pdBanner.classList.remove('hidden');
    } else {
      pdBanner.classList.add('hidden');
    }
  }

  updateRelicTray();
  updateCooldownRadials(p);
}

function updateCooldownRadials(p) {
  const cooldowns = {
    gun: p.gunCooldown > 0 ? (1 - p.gunCooldown / 0.5) * 100 : 100,
    dodge: p.dashCooldown > 0 ? (1 - p.dashCooldown / 1.2) * 100 : 100,
    overflow: p.overflowActive ? (1 - p.overflowTimer / 4) * 100 : 100,
    infinity: p.infinityCharged ? 100 : p.infinityMeter,
  };
  for (const [id, pct] of Object.entries(cooldowns)) {
    const card = document.getElementById(`skill-${id}`);
    if (!card) continue;
    const overlay = card.querySelector('.cooldown-overlay');
    if (!overlay) continue;
    if (pct >= 99.5) {
      overlay.className = 'cooldown-overlay ready';
    } else {
      overlay.className = 'cooldown-overlay';
      overlay.style.background = `conic-gradient(rgba(0,0,0,0.15) ${pct}%, transparent ${pct}%)`;
    }
  }
}

export function updateRelicTray() {
  const tray = document.getElementById('relic-tray');
  if (!tray) return;
  const p = state.player;
  let html = '';
  if (p && p.relics.length > 0) {
    for (const r of p.relics) {
      html += `<span class="relic-slot" title="${r.name}: ${r.desc}">${r.symbol}</span>`;
    }
  }
  tray.innerHTML = html || '<span style="color:#ddd">⌷ ⌷ ⌷ ⌷</span>';
}

export function renderCodex() {
  const collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
  const container = document.getElementById('codex-entries');
  let html = `<div class="codex-count">${collected.length} / ${LEDGER_FRAGMENTS.length} fragments recovered</div>`;
  for (const frag of LEDGER_FRAGMENTS) {
    const isCollected = collected.includes(frag.id);
    html += `<div class="codex-entry ${isCollected ? 'collected' : 'uncollected'}">`;
    html += `<div class="codex-title">${frag.title}</div>`;
    html += `<div class="codex-text">${isCollected ? frag.text : '— ??? —'}</div>`;
    html += `</div>`;
  }
  container.innerHTML = html;
}

export function renderAchievements() {
  const unlocked = JSON.parse(localStorage.getItem('nz_achievements') || '[]');
  const container = document.getElementById('achievement-list');
  const ACHIEVEMENTS = [
    { id: 'firstKill',   name: 'First Blood',     desc: 'Kill your first enemy' },
    { id: 'value10',     name: 'Value',           desc: 'Reach absorbed value 10' },
    { id: 'value50',     name: 'Milestone',       desc: 'Reach absorbed value 50' },
    { id: 'value200',    name: 'Crowned',         desc: 'Reach absorbed value 200' },
    { id: 'wave5',       name: 'Survivor',        desc: 'Reach wave 5' },
    { id: 'wave10',      name: 'Veteran',         desc: 'Reach wave 10' },
    { id: 'wave15',      name: 'Overflow',        desc: 'Reach wave 15' },
    { id: 'wave20',      name: 'Unstoppable',     desc: 'Reach wave 20' },
    { id: 'wave25',      name: 'The Void',        desc: 'Reach wave 25' },
    { id: 'bossKill',    name: 'Warden Slayer',   desc: 'Defeat a boss' },
    { id: 'combo25',     name: 'Combo King',      desc: 'Reach a 25 combo streak' },
    { id: 'combo50',     name: 'Masterstroke',    desc: 'Reach a 50 combo streak' },
    { id: 'frag10',      name: 'Collector',       desc: 'Collect 10 Ledger Fragments' },
    { id: 'fragAll',     name: 'Archivist',       desc: 'Collect all 20 Ledger Fragments' },
    { id: 'relic3',      name: 'Relic Hoarder',   desc: 'Hold 3 relics at once' },
    { id: 'charHalf',    name: 'Double Trouble',  desc: 'Reach wave 10 as ½ (Half)' },
    { id: 'charImag',    name: 'Imaginary Friend',desc: 'Reach wave 10 as i (Imaginary)' },
    { id: 'charNeg',     name: 'Negative Thinking',desc: 'Reach wave 10 as −1 (Negative One)' },
    { id: 'parry10',     name: 'Parry Master',    desc: 'Successfully parry 10 times' },
  ];
  document.querySelector('.achievement-count').textContent = `${unlocked.length} / ${ACHIEVEMENTS.length}`;
  let html = '';
  for (const a of ACHIEVEMENTS) {
    const isUnlocked = unlocked.includes(a.id);
    html += `<div class="achievement-item ${isUnlocked ? 'unlocked' : 'locked'}">`;
    html += `<div class="achievement-icon">${isUnlocked ? '🏆' : '○'}</div>`;
    html += `<div class="achievement-info">`;
    html += `<div class="achievement-name">${a.name}</div>`;
    html += `<div class="achievement-desc">${isUnlocked ? a.desc : '???'}</div>`;
    html += `</div></div>`;
  }
  container.innerHTML = html;
}

export function renderCharacterSelect() {
  document.getElementById('best-wave-display').textContent = state.bestWave;
  const container = document.getElementById('character-cards');
  let html = '';
  for (const [id, ch] of Object.entries(CHARACTERS)) {
    const unlocked = isCharacterUnlocked(id);
    const selected = state.selectedChar === id;
    let unlockText = '';
    if (!unlocked) {
      if (ch.unlock === 'wave5') unlockText = 'Reach wave 5';
      else if (ch.unlock === 'wave10') unlockText = 'Reach wave 10';
      else if (ch.unlock === 'wave20') unlockText = 'Reach wave 20';
      else if (ch.unlock === 'allFragments') unlockText = 'Collect all 20 fragments';
    }
    html += `<div class="char-card ${unlocked ? '' : 'locked'} ${selected ? 'selected' : ''}" data-char="${id}">`;
    html += `<div class="char-card-symbol">${ch.symbol}</div>`;
    html += `<div class="char-card-name">${ch.name}</div>`;
    html += `<div class="char-card-desc">${ch.desc}</div>`;
    if (!unlocked) html += `<div class="char-card-unlock">🔒 ${unlockText}</div>`;
    html += `</div>`;
  }
  container.innerHTML = html;

  container.querySelectorAll('.char-card:not(.locked)').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.dataset.char;
      state.selectedChar = id;
      renderCharacterSelect();
    });
  });
}

export function showChoiceScreen() {
  if (!state.gameRunning || state.gameOver) return;
  const screen = document.getElementById('choice-screen');
  const cardsContainer = document.getElementById('choice-cards');
  cardsContainer.innerHTML = '';

  // Draw 3 distinct build-defining cards from the pool. Non-repeatable picks
  // (gameplay-changing unlocks) are removed once taken; repeatable ones
  // (stat bumps, relic) stay available every rest wave. Tree-exclusive
  // upgrades only appear for the player's chosen specialization tree.
  state.restCount = (state.restCount || 0) + 1;
  const pool = CHOICE_POOL.filter(c =>
    (c.repeatable || !state.takenChoices.has(c.id)) &&
    (!c.reqTree || state.player?.tree === c.reqTree));
  const bag = pool.slice();
  const choices = [];
  for (let i = 0; i < 3 && bag.length > 0; i++) {
    const idx = randInt(0, bag.length - 1);
    choices.push(bag.splice(idx, 1)[0]);
  }

  for (const choice of choices) {
    const card = document.createElement('div');
    card.className = 'choice-card';
    card.innerHTML = `
      <div class="choice-card-symbol">${choice.symbol}</div>
      <div class="choice-card-label">${choice.label}</div>
      <div class="choice-card-desc">${choice.desc}</div>
    `;
    card.addEventListener('click', () => applyChoice(choice));
    cardsContainer.appendChild(card);
  }

  screen.classList.remove('hidden');
}

export function hideChoiceScreen() {
  document.getElementById('choice-screen').classList.add('hidden');
  state.specializationChoiceActive = false;
}

export function applyChoice(choice) {
  hideChoiceScreen();
  const p = state.player;
  if (!p) return;
  if (!choice.repeatable) state.takenChoices.add(choice.id);
  switch (choice.type) {
    case 'lifesteal':
      p.lifestealPct += 0.02;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'VAMPIRIC', '#800', 1.5, null, 28));
      break;
    case 'gunSplit':
      p.gunSplit = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'SPLIT SHOT', '#7c4dff', 1.5, null, 28));
      break;
    case 'comboShield':
      p.comboShield = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'WARD ON COMBO', '#111', 1.5, null, 28));
      break;
    case 'dashTrail':
      p.dashTrail = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'PHANTOM TRAIL', '#111', 1.5, null, 28));
      break;
    case 'magnitude':
      p.maxHp += 15;
      p.hp = Math.min(p.maxHp, p.hp + 15);
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'MAX HP +15', '#111', 1.5, null, 28));
      break;
    case 'velocity':
      p.speedBuff = Math.min(p.speedBuff + 0.08, 1.6);
      p.speedBuffTimer = 9999;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'SPEED +8%', '#111', 1.5, null, 28));
      break;
    case 'tempo':
      p.attackCooldownReduction = (p.attackCooldownReduction || 0) + 0.04;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'FASTER ATTACK', '#111', 1.5, null, 28));
      break;
    case 'relic':
      grantRandomRelic();
      break;
    case 'reaperVamp':
      p.lifestealPct += 0.02;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'DRAINING', '#800', 1.5, null, 28));
      break;
    case 'reaperBomb':
      p.critExplode = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'DETONATE', '#ff5500', 1.5, null, 28));
      break;
    case 'gunnerSplit':
      p.gunSplit = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'WIDE BARREL', '#7c4dff', 1.5, null, 28));
      break;
    case 'gunnerRapid':
      p.gunCdMult = Math.max((p.gunCdMult || 1) * 0.8, 0.5);
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'RAPID FIRE', '#7c4dff', 1.5, null, 28));
      break;
    case 'phantomTrail':
      p.dashTrail = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'WAKING VOID', '#111', 1.5, null, 28));
      break;
    case 'phantomIframe':
      p.dashIframe = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'PHASE DASH', '#111', 1.5, null, 28));
      break;
    case 'mageDmg':
      p.specializationDmgBuff = (p.specializationDmgBuff || 0) + 0.15;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'AMPLIFY', '#7c4dff', 1.5, null, 28));
      break;
    case 'mageValue':
      p.specializationDmgBuff = (p.specializationDmgBuff || 0) + 0.2;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'MAGNIFY', '#7c4dff', 1.5, null, 28));
      break;
  }
  updateRelicTray();
}

// Hard cap on equipped relics — without it a build degrades into "own all of
// them", which removes the decision. Once full, a new relic forces a swap.
const MAX_RELICS = 5;

export function grantRandomRelic() {
  const p = state.player;
  if (!p) return;
  const relicKeys = Object.keys(RELICS);
  const owned = new Set(p.relics.map(r => r.id));
  // Rare relics stay gated until after the first boss (wave 5+).
  const available = relicKeys.filter(k =>
    !owned.has(k) && !(RELICS[k].rarity === 'rare' && (state.wave || 0) < 5));
  if (available.length === 0) {
    state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'NO NEW RELICS', '#888', 1.5, null, 24));
    return;
  }
  const key = available[randInt(0, available.length - 1)];
  const relic = { id: key, ...RELICS[key] };
  if (p.relics.length >= MAX_RELICS) {
    showRelicSwapScreen(relic);
    return;
  }
  equipRelic(p, relic);
}

function equipRelic(p, relic) {
  p.relics.push(relic);
  state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, `RELIC: ${relic.name}`, '#111', 2.0, null, 32));
  playMilestone();

  if (relic.id === 'carriedRemainder') p.hitCounter = 0;
  if (relic.id === 'nullSet') p.invincible = Math.max(p.invincible, 2.0);
  updateRelicTray();
}

function showRelicSwapScreen(newRelic) {
  const screen = document.getElementById('choice-screen');
  const header = document.getElementById('choice-header');
  const cardsContainer = document.getElementById('choice-cards');
  if (header) header.textContent = 'CHOOSE A RELIC TO REPLACE';
  cardsContainer.innerHTML = '';
  for (const r of state.player.relics) {
    const card = document.createElement('div');
    card.className = 'choice-card';
    card.innerHTML = `
      <div class="choice-card-symbol">${r.symbol}</div>
      <div class="choice-card-label">${r.name}</div>
      <div class="choice-card-desc">${r.desc}</div>
    `;
    card.addEventListener('click', () => {
      const idx = state.player.relics.indexOf(r);
      if (idx >= 0) state.player.relics.splice(idx, 1);
      hideChoiceScreen();
      equipRelic(state.player, newRelic);
    });
    cardsContainer.appendChild(card);
  }
  screen.classList.remove('hidden');
}

export function showSpecializationChoiceScreen(milestone) {
  if (!state.gameRunning || state.gameOver) return;
  state.specializationChoiceActive = true;
  const screen = document.getElementById('choice-screen');
  const header = document.getElementById('choice-header');
  const cardsContainer = document.getElementById('choice-cards');
  cardsContainer.innerHTML = '';
  header._origText = header.textContent;
  const p = state.player;
  let choices;
  if (!p || !p.tree) {
    header.textContent = 'CHOOSE YOUR TREE';
    choices = Object.keys(SPECIALIZATION_TREES).map(id => ({
      choiceType: 'tree',
      treeId: id,
      label: SPECIALIZATION_TREES[id].name,
      symbol: SPECIALIZATION_TREES[id].symbol,
      desc: `${SPECIALIZATION_TREES[id].desc} — ${SPECIALIZATION_TREES[id].base}`
    }));
  } else {
    header.textContent = `${p.tree.toUpperCase()} ADVANCEMENT`;
    const pool = CHOICE_POOL.filter(c => c.reqTree === p.tree && (c.repeatable || !state.takenChoices.has(c.id)));
    choices = pool.slice(0, 3);
    if (choices.length === 0) {
      state.specializationChoiceActive = false;
      return;
    }
  }
  for (const choice of choices) {
    const card = document.createElement('div');
    card.className = 'choice-card';
    card.innerHTML = `
      <div class="choice-card-symbol">${choice.symbol}</div>
      <div class="choice-card-label">${choice.label}</div>
      <div class="choice-card-desc">${choice.desc}</div>
    `;
    card.addEventListener('click', () => {
      if (choice.choiceType === 'tree') applySpecializationChoice(choice.treeId, milestone);
      else applyChoice(choice);
    });
    cardsContainer.appendChild(card);
  }
  screen.classList.remove('hidden');
}

export function hideSpecializationChoiceScreen() {
  hideChoiceScreen();
}

export function applySpecializationChoice(treeId, milestone) {
  hideChoiceScreen();
  const header = document.getElementById('choice-header');
  if (header._origText) header.textContent = header._origText;
  const p = state.player;
  if (!p) { state.specializationChoiceActive = false; return; }
  p.tree = treeId;
  p.specializations.push({ milestone, type: treeId });
  switch (treeId) {
    case 'reaper':
      p.lifestealPct += 0.03;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'REAPER: +3% LIFESTEAL', '#800', 1.5, null, 28));
      break;
    case 'gunner':
      p.gunSplit = true;
      p.specializationDmgBuff = (p.specializationDmgBuff || 0) + 0.1;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'GUNNER: GUN SPLIT + DMG', '#7c4dff', 1.5, null, 28));
      break;
    case 'phantom':
      p.dashRangeBonus = (p.dashRangeBonus || 0) + 30;
      p.dashTrail = true;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'PHANTOM: +30 DASH, TRAIL', '#111', 1.5, null, 28));
      break;
    case 'battlemage':
      p.specializationDmgBuff = (p.specializationDmgBuff || 0) + 0.25;
      state.floatingTexts.push(new FloatingText(W / 2, H / 2 - 30, 'BATTLEMAGE: +0.25 DMG', '#7c4dff', 1.5, null, 28));
      break;
  }
  state.specializationChoiceActive = false;
  playMilestone();
}


export function showBossNameplate(symbol, name) {
  const el = document.getElementById('boss-nameplate');
  if (!el) return;
  document.getElementById('boss-nameplate-symbol').textContent = symbol;
  document.getElementById('boss-nameplate-name').textContent = name;
  el.classList.remove('hidden');
}

export function hideBossNameplate() {
  const el = document.getElementById('boss-nameplate');
  if (el) el.classList.add('hidden');
}

export function showEpilogue() {
  const p = state.player;
  if (!p) return;
  const modeKey = 'nullHighScore_' + (state.gameMode || 'normal');
  const modeHigh = parseInt(localStorage.getItem(modeKey) || '0');
  if (state.score > modeHigh) {
    localStorage.setItem(modeKey, String(state.score));
  }
  state.highScore = Math.max(modeHigh, state.score);
  document.getElementById('final-score').textContent = String(state.score);
  document.getElementById('final-value').textContent = String(Math.floor(p.value));
  document.getElementById('final-kills').textContent = String(state.kills);
  document.getElementById('final-wave').textContent = String(state.wave);
  document.getElementById('high-score').textContent = String(state.highScore);

  const ops = p.operators.map(k => OPERATORS[k].symbol).join(' ');
  const treeName = p.tree ? (SPECIALIZATION_TREES[p.tree] && SPECIALIZATION_TREES[p.tree].name) || p.tree : null;
  const relicSyms = p.relics.map(r => (RELICS[r.id] && RELICS[r.id].symbol) || '◆').join('');

  let buildStr = '';
  if (treeName) buildStr += treeName;
  if (ops) buildStr += (buildStr ? ' · ' : '') + `Ops ${ops}`;
  if (relicSyms) buildStr += (buildStr ? ' · ' : '') + `Relics ${relicSyms}`;
  document.getElementById('final-build').textContent = buildStr || '—';

  const epIdx = Math.min(Math.floor(state.wave / 5), 5);
  document.getElementById('epilogue-text').textContent = EPILOGUE_LINES[epIdx] || '...the counting resumes elsewhere.';

  if (state.wave > state.bestWave) {
    state.bestWave = state.wave;
    localStorage.setItem('nullBestWave', String(state.bestWave));
  }

  document.getElementById('game-over').classList.remove('hidden');
}
