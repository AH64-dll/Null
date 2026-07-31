import { clamp } from './utils.js';
import { EPILOGUE_LINES, LEDGER_FRAGMENTS } from '../data/lore.js';
import { CHARACTERS, isCharacterUnlocked } from '../data/characters.js';
import { state } from './state.js';

let lastDisplayedWave = 0;
let waveBannerTimer = 0;
let lastKillCount = 0;

// Module-scope cached DOM lookups for updateHUD (lazy, populated on first run).
const _hudCache = {
  hud: null,
  hpText: null,
  hpBar: null,
  hpContainer: null,
  shieldBar: null,
  bossHpContainer: null,
  bossHpBar: null,
  panels: [],
};
let _hudCacheReady = false;
// Guard so the 9 hidden panels are toggled exactly once per play session.
let _panelsHidden = false;

const _PANEL_IDS = [
  'player-value',
  'value-bar-wrapper',
];

// Track last written values so we only touch the DOM when something changed.
let _lastHpText = null;
let _lastHpPct = null;
let _lastShieldPct = null;
let _lastLowHp = null;

function _initHudCache() {
  _hudCache.hud = document.getElementById('hud');
  _hudCache.hpText = document.getElementById('player-hp');
  _hudCache.hpBar = document.getElementById('hp-bar');
  _hudCache.hpContainer = document.getElementById('hp-bar-container');
  _hudCache.shieldBar = document.getElementById('shield-bar');
  _hudCache.bossHpContainer = document.getElementById('boss-hp-container');
  _hudCache.bossHpBar = document.getElementById('boss-hp-bar');
  _hudCache.panels = _PANEL_IDS.map(id => document.getElementById(id));
  _hudCacheReady = true;
}

export function updateHUD() {
  if (!_hudCacheReady) _initHudCache();

  const hud = _hudCache.hud;
  if (hud) {
    if (state.gameRunning && !state.gameOver) {
      hud.classList.remove('hidden');
      // WORKSTREAM 3: minimal in-game HUD — show ONLY player health.
      // Hide every other HUD panel/widget during play (kept in DOM for rollback).
      // Only run the 9-panel hide ONCE per play session.
      if (!_panelsHidden) {
        for (const el of _hudCache.panels) {
          if (el) el.classList.add('hidden');
        }
        _panelsHidden = true;
      }
    } else {
      // Not in play: re-arm so panels get re-hidden next play, and leave.
      _panelsHidden = false;
      hud.classList.add('hidden');
      return;
    }
  }

  const p = state.player;
  if (!p) return;

  // NOTE: Per-widget HUD logic (stage badge, value/power bar, wave/enemy/score,
  // telemetry, buffs/operator, bottom skills bar, combo widget, perfect-dodge
  // banner, relic tray, cooldown radials) is intentionally disabled during play
  // for the minimal-HUD workstream. Those DOM nodes are hidden above and remain
  // available for rollback.

  // 2. HP & Shield Bars (the ONLY HUD shown during play).
  // Only write to the DOM when the underlying value actually changed.
  const hpText = `HP: ${Math.max(0, Math.floor(p.hp))}/${Math.floor(p.maxHp)}`;
  if (hpText !== _lastHpText) {
    if (_hudCache.hpText) _hudCache.hpText.textContent = hpText;
    _lastHpText = hpText;
  }

  const hpPct = clamp((p.hp / p.maxHp) * 100, 0, 100);
  if (hpPct !== _lastHpPct) {
    if (_hudCache.hpBar) _hudCache.hpBar.style.width = `${hpPct}%`;
    _lastHpPct = hpPct;
  }

  const shieldPct = p.shieldHp > 0 ? clamp((p.shieldHp / p.maxHp) * 100, 0, 100) : 0;
  if (shieldPct !== _lastShieldPct) {
    if (_hudCache.shieldBar) _hudCache.shieldBar.style.width = `${shieldPct}%`;
    _lastShieldPct = shieldPct;
  }

  const lowHp = p.hp / p.maxHp < 0.3;
  if (lowHp !== _lastLowHp) {
    if (_hudCache.hpContainer) {
      if (lowHp) _hudCache.hpContainer.classList.add('low-hp');
      else _hudCache.hpContainer.classList.remove('low-hp');
    }
    _lastLowHp = lowHp;
  }

  // Boss HP bar: track the live boss (type 'boss' is unique to Boss instances).
  const liveBoss = state.enemies.find(e => e.type === 'boss' && !e.dead);
  if (liveBoss && liveBoss.maxHp > 0) {
    if (_hudCache.bossHpContainer) _hudCache.bossHpContainer.classList.remove('hidden');
    if (_hudCache.bossHpBar) {
      _hudCache.bossHpBar.style.width = `${clamp((liveBoss.hp / liveBoss.maxHp) * 100, 0, 100)}%`;
    }
  } else if (_hudCache.bossHpContainer) {
    _hudCache.bossHpContainer.classList.add('hidden');
  }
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
    { id: 'charHalf',    name: 'Double Trouble',  desc: 'Reach wave 10 as ½ (Half)' },
    { id: 'charImag',    name: 'Imaginary Friend',desc: 'Reach wave 10 as i (Imaginary)' },
    { id: 'charNeg',     name: 'Negative Thinking',desc: 'Reach wave 10 as −1 (Negative One)' },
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

export function showBossNameplate(symbol, name) {
  const el = document.getElementById('boss-nameplate');
  if (!el) return;
  document.getElementById('boss-nameplate-symbol').textContent = symbol;
  document.getElementById('boss-nameplate-name').textContent = name;
  el.classList.remove('hidden');
}

export function hideBossNameplate() {
  const el = document.getElementById('boss-nameplate');
  if (!el) return;
  const anyBossLeft = state.enemies.some(e => e.type === 'boss' && !e.dead && e.hp > 0);
  if (anyBossLeft) return;
  el.classList.add('hidden');
}

export function showEpilogue() {
  const p = state.player;
  if (!p) return;
  document.getElementById('hud').classList.add('hidden');
  const modeKey = 'nzHighScore_' + (state.gameMode || 'normal');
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

  document.getElementById('final-build').textContent = '—';

  const epIdx = Math.min(Math.floor(state.wave / 5), 5);
  document.getElementById('epilogue-text').textContent = EPILOGUE_LINES[epIdx] || '...the counting resumes elsewhere.';

  if (state.wave > state.bestWave) {
    state.bestWave = state.wave;
    localStorage.setItem('nzBestWave', String(state.bestWave));
  }

  document.getElementById('game-over').classList.remove('hidden');
}
