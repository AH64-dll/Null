import { clamp } from './utils.js';
import { EPILOGUE_LINES, LEDGER_FRAGMENTS, BARKS } from '../data/lore.js';
import { CHARACTERS, isCharacterUnlocked } from '../data/characters.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { THEOREMS } from '../data/theorems.js';
import { SHOP_ITEMS } from '../data/shop.js';
import { ACHIEVEMENTS } from '../data/achievements.js';
import { getOperator } from '../data/operators.js';
import { state } from './state.js';

let lastDisplayedWave = 0;
let lastKillCount = 0;

// W3 event banner DOM node (created lazily — ui.js is self-contained and does
// not require new index.html markup; main.js only writes state.eventBanner).
let _eventBannerEl = null;

// Module-scope cached DOM lookups for updateHUD (lazy, populated on first run).
const _hudCache = {
  hud: null,
  hpText: null,
  hpBar: null,
  hpContainer: null,
  shieldBar: null,
  valueText: null,
  valueBar: null,
  enemiesLeft: null,
  bossHpContainer: null,
  bossHpBar: null,
  waveText: null,
  scoreText: null,
  killsText: null,
  stanceIndicator: null,
  panels: [],
};
let _hudCacheReady = false;
// Guard so the hidden panels are toggled exactly once per play session.
let _panelsHidden = false;

// The value readout was hidden by the minimal-HUD workstream; the design
// audit (2026-08-11) flagged "value invisible during play" as a core
// comprehension problem — value IS the progression fantasy (damage, maxHp
// growth, absorbs). Keep the once-per-session hide mechanism for rollback,
// but with an EMPTY panel list: nothing is hidden during play anymore.
const _PANEL_IDS = [];

// Track last written values so we only touch the DOM when something changed.
let _lastHpText = null;
let _lastHpPct = null;
let _lastShieldPct = null;
let _lastLowHp = null;
let _lastWaveText = null;
let _lastScoreText = null;
let _lastKillsText = null;
let _lastStanceText = null;
let _lastValueText = null;
let _lastValPct = null;
let _lastEnemiesLeft = null;
// W6 (Task D): high-contrast class mirror of state.highContrast (declared in
// state.js; SET + reset by main.js Task E from #high-contrast-toggle).
let _lastHc = false;

function _initHudCache() {
  _hudCache.hud = document.getElementById('hud');
  _hudCache.hpText = document.getElementById('player-hp');
  _hudCache.hpBar = document.getElementById('hp-bar');
  _hudCache.hpContainer = document.getElementById('hp-bar-container');
  _hudCache.shieldBar = document.getElementById('shield-bar');
  _hudCache.valueText = document.getElementById('player-value');
  _hudCache.valueBar = document.getElementById('value-bar');
  _hudCache.enemiesLeft = document.getElementById('hud-enemies-left');
  _hudCache.bossHpContainer = document.getElementById('boss-hp-container');
  _hudCache.bossHpBar = document.getElementById('boss-hp-bar');
  _hudCache.waveText = document.getElementById('hud-wave');
  _hudCache.scoreText = document.getElementById('hud-score');
  _hudCache.killsText = document.getElementById('hud-kills');
  _hudCache.stanceIndicator = document.getElementById('stance-indicator');
  _hudCache.panels = _PANEL_IDS.map(id => document.getElementById(id));
  _hudCacheReady = true;
}

let _waveBannerEl = null;

// Wave-start banner: an ink-stamp "WAVE N" that stamps in and fades out
// purely via the CSS `wave-stamp` animation (no JS timer — the animation
// ends opacity:0 forwards). Same self-contained pattern as the event banner:
// created lazily so ui.js needs no index.html markup changes.
// Restart/quit flow (critic QACritic 2026-08-11): the gate below compares
// state.wave to the last displayed wave (module-level lastDisplayedWave);
// without a per-run reset, a run that dies on wave N suppresses the banner
// for wave N on the very next run.
export function resetWaveBanner() {
  lastDisplayedWave = 0;
}

function _showWaveBanner(text) {
  if (!_waveBannerEl) {
    _waveBannerEl = document.createElement('div');
    _waveBannerEl.id = 'wave-banner';
    const hud = _hudCache.hud || document.getElementById('hud');
    (hud || document.body).appendChild(_waveBannerEl);
  }
  _waveBannerEl.textContent = text;
  _waveBannerEl.classList.remove('stamp-in');
  // Force a reflow so a repeat banner (same class re-add) restarts the
  // animation instead of being a no-op.
  void _waveBannerEl.offsetWidth;
  _waveBannerEl.classList.add('stamp-in');
}

// Lazily create the W3 event banner: an absolutely-positioned ledger-style
// strip near the top of the HUD. Inline styles keep this out of index.html /
// style.css (both are other agents' files). #hud is pointer-events:none, so
// the banner never blocks input.
function _getEventBannerEl() {
  if (!_eventBannerEl) {
    _eventBannerEl = document.createElement('div');
    _eventBannerEl.id = 'event-banner';
    _eventBannerEl.style.cssText =
      'position:absolute;top:14%;left:50%;transform:translateX(-50%);' +
      'font-size:30px;font-weight:bold;letter-spacing:8px;color:#111111;' +
      'text-align:center;pointer-events:none;z-index:30;' +
      'text-shadow:0 0 14px rgba(255,255,255,0.95),0 2px 0 rgba(255,255,255,0.6);';
    const hud = _hudCache.hud || document.getElementById('hud');
    (hud || document.body).appendChild(_eventBannerEl);
  }
  return _eventBannerEl;
}

export function updateHUD() {
  if (!_hudCacheReady) _initHudCache();

  const hud = _hudCache.hud;

  // W6 (Task D): X2 high-contrast — mirror state.highContrast onto #hud as a
  // class (CSS in index.html: thicker text/borders). Guarded read: only the
  // strict `=== true` value flips it, so an unset/stale key keeps the default
  // look. Cheap: written only when the value changes, before the play-gate
  // early-returns so the class persists on the menu screens too.
  const hc = state.highContrast === true;
  if (hc !== _lastHc) {
    if (hud) hud.classList.toggle('high-contrast', hc);
    _lastHc = hc;
  }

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

  // W3 event banner: render state.eventBanner while its timer is live; the
  // last 0.5s fades out. The timer is owned by main.js (Task E) — it sets
  // {text, t} on wave start and decrements t per frame (or clears the banner
  // on wave clear); ui.js is purely presentational here.
  const ev = state.eventBanner;
  if (ev && ev.text && ev.t > 0) {
    const banner = _getEventBannerEl();
    banner.textContent = ev.text;
    banner.style.opacity = String(clamp(ev.t / 0.5, 0, 1));
    banner.style.display = '';
  } else if (_eventBannerEl) {
    _eventBannerEl.style.display = 'none';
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

  // Value readout (restored 2026-08-11): the absorbed-value number and a bar
  // showing progress to the next 50-value milestone — value drives damage,
  // maxHp growth and the whole absorb fantasy, and it was invisible during
  // play before. Written only on change, like every other HUD widget.
  const valueText = `VALUE: ${Math.floor(p.value)}`;
  if (valueText !== _lastValueText) {
    if (_hudCache.valueText) _hudCache.valueText.textContent = valueText;
    _lastValueText = valueText;
  }
  const VAL_TIER = 50;
  const valRaw = p.value % VAL_TIER;
  const valPct = clamp((valRaw < 0 ? 0 : valRaw) / VAL_TIER * 100, 0, 100);
  if (valPct !== _lastValPct) {
    if (_hudCache.valueBar) _hudCache.valueBar.style.width = `${valPct}%`;
    _lastValPct = valPct;
  }

  // Task D: in-run ledger strip (wave / score / absorbed / enemies left) —
  // top-right, written only when values change. The campaign goal (wave 25)
  // is now visible in normal mode ("WAVE 5/25") so players know the run is
  // a climb to a finish line, not a flat endless slog (design audit
  // 2026-08-11: the wave-25 campaign goal was never communicated).
  // (GoUI 2026-08-11): campaign modes end at wave 25 — main.js's win gate is
  // `gameMode !== 'endless' && gameMode !== 'gauntlet'`, so normal, DAILY and
  // WEEKLY all climb to the finish line. The suffix must mirror that gate,
  // or daily/weekly players never learn the goal exists (Judge challenge 3).
  const campaign = state.gameMode !== 'endless' && state.gameMode !== 'gauntlet';
  const waveText = `WAVE ${state.wave}${campaign ? '/25' : ''}`;
  if (waveText !== _lastWaveText) {
    if (_hudCache.waveText) _hudCache.waveText.textContent = waveText;
    _lastWaveText = waveText;
  }
  const scoreText = String(state.score);
  if (scoreText !== _lastScoreText) {
    if (_hudCache.scoreText) _hudCache.scoreText.textContent = scoreText;
    _lastScoreText = scoreText;
  }
  const killsText = String(state.kills);
  if (killsText !== _lastKillsText) {
    if (_hudCache.killsText) _hudCache.killsText.textContent = killsText;
    _lastKillsText = killsText;
  }
  // Enemies left in the current wave: alive on screen + not-yet-spawned
  // quota. Lets the player read the wave's end instead of waiting on dead
  // air (design audit N2: no enemy-remaining readout anywhere).
  const alive = state.enemies.filter(e => !e.dead && !e.dying).length;
  const toSpawn = Math.max(0, state.maxEnemies - state.waveSpawnCount);
  const enemiesLeft = alive + toSpawn;
  if (enemiesLeft !== _lastEnemiesLeft) {
    if (_hudCache.enemiesLeft) _hudCache.enemiesLeft.textContent = String(enemiesLeft);
    _lastEnemiesLeft = enemiesLeft;
  }

  // Wave-start ink-stamp banner (design audit 2026-08-11): "WAVE N" stamps in
  // on the first frame of each active wave. Purely presentational, driven
  // off state.wave — no timers, no rng. Skipped in accessibilityMode
  // (reduce-motion; the canvas floating text remains as the fallback).
  if (state.wave !== lastDisplayedWave && state.waveState === 'active' && state.wave > 0) {
    lastDisplayedWave = state.wave;
    if (!state.accessibilityMode) _showWaveBanner(`WAVE ${state.wave}`);
  }

  // OPERATORS stance indicator (2026-08-06): all OWNED operator symbols with
  // the active bracketed — `[+] − ×` — in the player's unlock order.
  const stanceText = (p.operators || ['add']).map((id, i) => {
    const op = getOperator(id);
    const sym = op ? op.symbol : id;
    return i === (p.activeOpIndex || 0) ? `[${sym}]` : sym;
  }).join(' ');
  if (stanceText !== _lastStanceText) {
    if (_hudCache.stanceIndicator) _hudCache.stanceIndicator.textContent = stanceText;
    _lastStanceText = stanceText;
  }

  // Boss HP bar: track the live boss (type 'boss' is unique to Boss
  // instances; a dying boss is mid-death-animation, not a live boss).
  const liveBoss = state.enemies.find(e => e.type === 'boss' && !e.dead && !e.dying);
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
  let collected = [];
  try {
    collected = JSON.parse(localStorage.getItem('nz_fragments') || '[]');
  } catch (e) { /* privacy mode / corrupt data: fall back to empty */ }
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
  // W4: the Warden's Index (bestiary) lives in the same codex viewer.
  renderBestiary();
}

export function renderAchievements() {
  let unlocked = [];
  try {
    unlocked = JSON.parse(localStorage.getItem('nz_achievements') || '[]');
  } catch (e) { /* privacy mode / corrupt data: fall back to empty */ }
  const container = document.getElementById('achievement-list');
  // MED-2 (FlowAudit 2026-08-11): this renderer used to hand-roll its own
  // 17-item list while main.js's runtime set had 18 — Ledger Complete was
  // unlockable but never shown, and the count capped at 17/17. One list now:
  // data/achievements.js.
  document.querySelector('.achievement-count').textContent = `${unlocked.length} / ${ACHIEVEMENTS.length}`;
  let html = '';
  for (const a of ACHIEVEMENTS) {
    const isUnlocked = unlocked.includes(a.id);
    html += `<div class="achievement-item ${isUnlocked ? 'unlocked' : 'locked'}">`;
    html += `<div class="achievement-icon">${isUnlocked ? '★' : '○'}</div>`;
    html += `<div class="achievement-info">`;
    html += `<div class="achievement-name">${a.name}</div>`;
    html += `<div class="achievement-desc">${isUnlocked ? a.desc : '???'}</div>`;
    html += `</div></div>`;
  }
  container.innerHTML = html;
}

// ── W4: guarded persistence helpers (privacy mode / corrupt data) ──
function _safeGet(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function _safeSet(key, val) {
  try { localStorage.setItem(key, String(val)); } catch (e) { /* privacy mode */ }
}

// ── W4: THE EXCHANGE (shop) ──
// Renders the digits balance and every SHOP_ITEMS row (data/shop.js). BUY is
// disabled when state.digits < price; owned items show OWNED. Purchases
// deduct state.digits, bump state.digitsSpent, set the nz_{id} flag (guarded)
// and persist the new balance. main.js (Task E) syncs state.digits from
// nz_digits at startup and wires #exchange-btn / #exchange-close-btn.
export function renderExchange() {
  const digitsEl = document.getElementById('exchange-digits');
  if (digitsEl) digitsEl.textContent = `DIGITS: ${state.digits}`;
  const list = document.getElementById('exchange-list');
  if (!list) return;
  let html = '';
  for (const item of SHOP_ITEMS) {
    const owned = !!_safeGet('nz_' + item.id);
    const affordable = state.digits >= item.price;
    html += `<div class="codex-entry collected" style="display:flex;justify-content:space-between;align-items:center;gap:12px;border-left:2px solid #b8953a;">`;
    html += `<div><div class="codex-title">${item.name} — ${item.price} DIGITS</div>`;
    html += `<div class="codex-text">${item.desc}</div></div>`;
    if (owned) {
      if (item.id === 'epitaph') {
        // sweep-flows 2026-08-11: the shop promises "Set a custom game-over
        // line" but the purchase granted only a hardcoded default with no
        // way to type one — owned epitaph rows now render an inline input
        // persisted live to nz_epitaph (guarded).
        // (GoUI 2026-08-11): the purchase stores DEFAULT_EPITAPH as the
        // stored value; a value still equal to it means "bought but never
        // customized" — start the input blank so typing REPLACES instead of
        // appending to the default sentence.
        const current = _safeGet('nz_epitaph') || '';
        const inputValue = current !== DEFAULT_EPITAPH ? current : '';
        html += `<span style="display:flex;align-items:center;gap:8px;white-space:nowrap;">
          <input id="epitaph-input" type="text" maxlength="120" value="${inputValue.replace(/"/g, '&quot;').replace(/</g, '&lt;')}"
            style="width:220px;padding:4px 8px;border:1px solid #ccc;font:13px 'Times New Roman',serif;color:#333;background:#fff;"
            placeholder="your line, serif." aria-label="Custom epitaph text" />
          <span style="font-size:11px;letter-spacing:2px;color:#887755;font-style:italic;">OWNED</span>
        </span>`;
      } else {
        html += `<span style="font-size:11px;letter-spacing:2px;color:#887755;font-style:italic;white-space:nowrap;">OWNED</span>`;
      }
    } else {
      html += `<button class="buy-btn codex-btn" data-item="${item.id}" style="margin:0;white-space:nowrap;" ${affordable ? '' : 'disabled'}>BUY</button>`;
    }
    html += `</div>`;
  }
  list.innerHTML = html;
  const epitaphInput = document.getElementById('epitaph-input');
  if (epitaphInput) {
    epitaphInput.addEventListener('input', () => {
      _safeSet('nz_epitaph', epitaphInput.value);
    });
  }
  list.querySelectorAll('.buy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = SHOP_ITEMS.find(i => i.id === btn.dataset.item);
      if (!item || _safeGet('nz_' + item.id) || state.digits < item.price) return;
      state.digits -= item.price;
      state.digitsSpent += item.price;
      _safeSet('nz_' + item.id, item.id === 'epitaph' ? DEFAULT_EPITAPH : '1');
      _safeSet('nz_digits', state.digits);
      _safeSet('nz_digitsSpent', state.digitsSpent);
      renderExchange();
    });
  });
}

// Default epitaph line granted by the Epitaph purchase (nz_epitaph).
const DEFAULT_EPITAPH = 'you were filed. the case remains open.';

// ── W4: WARDEN'S INDEX (bestiary codex section) ──
// Per-type glyphs for the codex ledger (serif/math aesthetic — enemy bodies
// draw value-derived numbers, so the index uses a fixed glyph per type).
const BESTIARY_GLYPHS = {
  normal: '1', fast: '2', tank: '8', shooter: '5', splitter: '½',
  fraction: '¼', negative: '−', imaginary: 'i', prime: 'P', exponent: 'x²',
  infinity: '∞', shield: '≡', dasher: '»', bomber: '⊕', voidcaller: '∅',
  explosive: 'Δ', elite: 'Ω', kMelee: 'K', kRanged: 'K̄', factorial: '!',
  amicable: '⨯', radix: '√', lim: 'ε', phi: 'φ', pi: 'π', canceller: '✕',
  summation: 'Σ', inverse: 'f⁻¹', denominator: 'p/q', mirror: 'e', modulus: '|x|',
  matrix: '3×3', zero: '0', epsilon: 'ε', vector: 'î', plotter: 'f(x)', tangent: 'tan'
};

// Renders the bestiary section of the codex (#bestiary-entries): one entry
// per ENEMY_TYPES (currently 37), reading state.bestiary (typeId → {kills,
// firstWave, seen}). Seen types show glyph, id, kills, first-seen wave and BARKS
// flavor (data/lore.js) when one exists; unseen types render "— — —".
// Completion note at n / total. Called at the end of renderCodex, exported for main.js
// (Task E) and tests.
export function renderBestiary() {
  const container = document.getElementById('bestiary-entries');
  if (!container) return;
  const total = ENEMY_TYPES.length;
  let seenCount = 0;
  for (const type of ENEMY_TYPES) {
    const rec = state.bestiary[type.id];
    if (rec && rec.seen) seenCount++;
  }
  const complete = seenCount === total;
  let html = `<div class="codex-count">${seenCount} / ${total}${complete ? ' — THE LEDGER IS COMPLETE' : ''}</div>`;
  for (const type of ENEMY_TYPES) {
    const rec = state.bestiary[type.id];
    if (rec && rec.seen) {
      const flavor = BARKS[type.id];
      const glyph = BESTIARY_GLYPHS[type.id] || type.id;
      html += `<div class="codex-entry collected">`;
      html += `<div class="codex-title">${glyph} — ${type.id}</div>`;
      html += `<div class="codex-text">kills: ${rec.kills} · first seen: wave ${rec.firstWave}${flavor ? ' · ' + flavor : ''}</div>`;
      html += `</div>`;
    } else {
      html += `<div class="codex-entry uncollected"><div class="codex-title">— — —</div><div class="codex-text">— — —</div></div>`;
    }
  }
  container.innerHTML = html;
}

// ── W4: FILING CABINET (local leaderboard) ──
// Renders the top-10 records of nz_board_{mode} as a serif table. Entries are
// {score, wave, kills, char, date, theorems, seed} (written by main.js Task
// E at the epilogue). Sorted defensively by score desc; empty/corrupt boards
// fall back to a "NO RECORDS FILED." row.
export function renderLeaderboard(mode) {
  const table = document.getElementById('leaderboard-table');
  if (!table) return;
  mode = mode || state.gameMode || 'normal';
  let board = [];
  try {
    const raw = localStorage.getItem(`nz_board_${mode}`);
    if (raw) board = JSON.parse(raw);
  } catch (e) { /* privacy mode / corrupt data: fall back to empty */ }
  if (!Array.isArray(board)) board = [];
  const sorted = [...board].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 10);
  const cell = 'padding:6px 10px;border-bottom:1px solid #e5e5e5;text-align:left;font-size:12px;';
  const head = 'padding:6px 10px;border-bottom:2px solid #333;text-align:left;font-size:11px;letter-spacing:2px;color:#666;';
  let html = `<table style="width:100%;border-collapse:collapse;font-family:'Times New Roman',serif;"><thead><tr>`;
  for (const h of ['#', '', 'SCORE', 'WAVE', 'KILLS', 'DATE', 'THEOREMS', 'SEED']) {
    html += `<th style="${head}">${h}</th>`;
  }
  html += `</tr></thead><tbody>`;
  if (sorted.length === 0) {
    html += `<tr><td colspan="8" style="${cell}font-style:italic;color:#aaa;text-align:center;padding:18px;">NO RECORDS FILED.</td></tr>`;
  } else {
    for (let i = 0; i < sorted.length; i++) {
      const entry = sorted[i];
      const rune = (CHARACTERS[entry.char] && CHARACTERS[entry.char].symbol) || entry.char || '0';
      let th = '—';
      if (Array.isArray(entry.theorems) && entry.theorems.length > 0) {
        th = entry.theorems.map(id => {
          const t = THEOREMS.find(x => x.id === id);
          return t ? t.name : id;
        }).join(' + ');
      }
      html += `<tr>`;
      html += `<td style="${cell}color:#aaa;">${i + 1}</td>`;
      html += `<td style="${cell}font-size:15px;">${rune}</td>`;
      html += `<td style="${cell}font-weight:bold;">${entry.score ?? 0}</td>`;
      html += `<td style="${cell}">${entry.wave ?? 0}</td>`;
      html += `<td style="${cell}">${entry.kills ?? 0}</td>`;
      html += `<td style="${cell}">${entry.date || '—'}</td>`;
      html += `<td style="${cell}">${th}</td>`;
      html += `<td style="${cell}">${entry.seed || '—'}</td>`;
      html += `</tr>`;
    }
  }
  html += `</tbody></table>`;
  table.innerHTML = html;
}

// ── W4: THEOREM select (character-select screen) ──
// Toggleable cards for the 10 THEOREMS (data/theorems.js). 0-3 active slots
// (4 with the nz_pocketTheorem upgrade). Toggles write state.theorems + the
// guarded nz_theorems array; cards show name, desc and the ×(1+scoreMult)
// multiplier. In daily/weekly modes the panel is read-only (theorems are
// date/week-derived by main.js Task E — toggling would break determinism).
const THEOREM_SLOTS_BASE = 3;

export function renderTheoremSelect() {
  if (!Array.isArray(state.theorems)) state.theorems = [];
  const container = document.getElementById('theorem-cards');
  if (!container) return;
  const pocket = !!_safeGet('nz_pocketTheorem');
  const slots = THEOREM_SLOTS_BASE + (pocket ? 1 : 0);
  const fixed = state.gameMode === 'daily' || state.gameMode === 'weekly';
  const slotEl = document.getElementById('theorem-slot-display');
  if (slotEl) {
    slotEl.textContent = fixed
      ? `${state.gameMode.toUpperCase()}: ${state.theorems.length} fixed theorem${state.theorems.length === 1 ? '' : 's'}`
      : `Slots: ${state.theorems.length} / ${slots}`;
  }
  let html = '';
  for (const t of THEOREMS) {
    const on = state.theorems.includes(t.id);
    const mult = `×${(1 + (t.scoreMult ?? 0.15)).toFixed(2)}`;
    const locked = fixed && !on;
    html += `<div class="char-card theorem-card ${on ? 'selected' : ''} ${locked ? 'locked' : ''}" data-theorem="${t.id}">`;
    html += `<div class="char-card-name">${t.name} <span style="color:#887755;font-style:italic;">${mult}</span></div>`;
    html += `<div class="char-card-desc">${t.desc}</div>`;
    if (locked) html += `<div class="char-card-unlock">FIXED FOR ${state.gameMode.toUpperCase()}</div>`;
    html += `</div>`;
  }
  container.innerHTML = html;
  container.querySelectorAll('.theorem-card:not(.locked)').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.dataset.theorem;
      if (fixed) return;
      const idx = state.theorems.indexOf(id);
      if (idx >= 0) {
        state.theorems.splice(idx, 1);
      } else {
        if (state.theorems.length >= THEOREM_SLOTS_BASE + (_safeGet('nz_pocketTheorem') ? 1 : 0)) return;
        state.theorems.push(id);
      }
      _safeSet('nz_theorems', JSON.stringify(state.theorems));
      renderTheoremSelect();
    });
  });
}

// ── W4: DAILY/WEEKLY theorem line (start screen) ──
// "TODAY: <theorem names> — ×<mult>" under the seed displays. Reads
// state.theorems (set by main.js Task E: daily/weekly date-hash derivation
// or the persisted nz_theorems for manual modes) and THEOREMS for names.
// main.js calls this whenever state.theorems or gameMode changes.
export function updateDailyLine() {
  const el = document.getElementById('daily-theorem-line');
  if (!el) return;
  const active = (Array.isArray(state.theorems) ? state.theorems : [])
    .filter(id => THEOREMS.some(t => t.id === id));
  const mode = state.gameMode;
  if (active.length === 0 || (mode !== 'daily' && mode !== 'weekly')) {
    el.classList.add('hidden');
    return;
  }
  const names = active.map(id => {
    const t = THEOREMS.find(x => x.id === id);
    return t ? t.name : id;
  });
  let mult = 1;
  for (const id of active) {
    const t = THEOREMS.find(x => x.id === id);
    mult *= 1 + (t && t.scoreMult != null ? t.scoreMult : 0.15);
  }
  el.textContent = `${mode === 'weekly' ? 'THIS WEEK' : 'TODAY'}: ${names.join(' + ')} — ×${mult.toFixed(2)}`;
  el.classList.remove('hidden');
}

// ── W5: best ENDLESS wave (character-select screen) ──
// "Best Endless Wave: N" next to the classic best-wave line. Reads the
// persisted nzBestWaveEndless key — WRITTEN by main.js (Task E) at the
// endless epilogue (guarded), so this is purely presentational. Lazily
// created DOM node (like the event banner) so ui.js stays self-contained:
// the node is appended beside #best-wave-display (or body if that is
// missing) — no index.html / setup.js changes required.
let _bestEndlessEl = null;
function _getBestEndlessEl() {
  if (!_bestEndlessEl) {
    _bestEndlessEl = document.createElement('div');
    _bestEndlessEl.id = 'best-endless-display';
    _bestEndlessEl.className = 'char-best-wave';
    const anchor = document.getElementById('best-wave-display');
    (anchor && anchor.parentElement ? anchor.parentElement : document.body).appendChild(_bestEndlessEl);
  }
  return _bestEndlessEl;
}

export function renderCharacterSelect() {
  document.getElementById('best-wave-display').textContent = state.bestWave;
  const endlessEl = _getBestEndlessEl();
  const bestEndless = parseInt(_safeGet('nzBestWaveEndless') || '0') || 0;
  endlessEl.textContent = `Best Endless Wave: ${bestEndless}`;
  const container = document.getElementById('character-cards');
  let html = '';
  for (const [id, ch] of Object.entries(CHARACTERS)) {
    const unlocked = isCharacterUnlocked(id);
    const selected = state.selectedChar === id;
    let unlockText = '';
    if (!unlocked) {
      if (ch.unlock === 'wave5') unlockText = 'Reach wave 5';
      else if (ch.unlock === 'wave10') unlockText = 'Reach wave 10';
      else if (ch.unlock === 'wave15') unlockText = 'Reach wave 15';
      else if (ch.unlock === 'wave20') unlockText = 'Reach wave 20';
      else if (ch.unlock === 'wave25') unlockText = 'Reach wave 25';
      else if (ch.unlock === 'allFragments') unlockText = 'Collect all 20 fragments';
    }
    html += `<div class="char-card ${unlocked ? '' : 'locked'} ${selected ? 'selected' : ''}" data-char="${id}">`;
    html += `<div class="char-card-symbol">${ch.symbol}</div>`;
    html += `<div class="char-card-name">${ch.name}</div>`;
    // (GoCharSel 2026-08-11) stat strip: the picker should surface the
    // starting value and absorb multiplier each digit brings, not hide them
    // in the flavor text. Absorb renders ×1 (or ×0.6 etc.); a non-default
    // maxHp (Infinity 80 / Phi 70) is appended so HP trades are visible.
    const statParts = [`VALUE ${ch.startValue ?? 0}`, `ABSORB \u00d7${ch.absorbMult ?? 1}`];
    if (ch.maxHp) statParts.push(`HP ${ch.maxHp}`);
    html += `<div class="char-card-stat">${statParts.join(' \u00b7 ')}</div>`;
    html += `<div class="char-card-desc">${ch.desc}</div>`;
    if (!unlocked) html += `<div class="char-card-unlock">⊘ ${unlockText}</div>`;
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

  // W4: theorem select panel lives on the same screen.
  renderTheoremSelect();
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
  const anyBossLeft = state.enemies.some(e => e.type === 'boss' && !e.dead && !e.dying && e.hp > 0);
  if (anyBossLeft) return;
  el.classList.add('hidden');
}

// 2026-08-11 (presentation audit): lastHitSource carries internal enemy ids
// ("kMelee", "binaryGrid") that read like dev strings in the case-file
// epitaph. Surface the ledger's own names; unknown ids degrade to a prettified
// fallback so the line never shows raw camelCase.
const DEATH_SOURCE_NAMES = {
  kMelee: 'a blade', kRanged: 'a shot', normal: 'a number', fast: 'a quick number',
  tank: 'a heavy number', shooter: 'a marksman', splitter: 'a split number',
  fraction: 'a fraction', negative: 'a negative', imaginary: 'an imaginary',
  prime: 'a prime', exponent: 'a power', elite: 'an elite', bomber: 'a bomber',
  explosive: 'an explosive', voidcaller: 'a voidcaller', factorial: 'a factorial',
  amicable: 'an amicable pair', radix: 'a radix', lim: 'a limit', phi: 'φ',
  pi: 'π', canceller: 'a canceller', summation: 'a summation', inverse: 'an inverse',
  denominator: 'a denominator', mirror: 'a mirror', modulus: 'a modulus',
  matrix: 'a matrix', zero: 'a zero', epsilon: 'ε', vector: 'a vector',
  plotter: 'a plotter', tangent: 'a tangent', ghost: 'a ghost', clone: 'a clone',
  boss: 'the boss', pillar: 'the pillar', binaryGrid: 'the binary grid',
  shardField: 'the shard field', arena: 'the arena',
};
function deathSourceName(id) {
  if (DEATH_SOURCE_NAMES[id]) return DEATH_SOURCE_NAMES[id];
  return String(id)
    .replace(/^k/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
}

export function showEpilogue(isWin = false) {
  const p = state.player;
  if (!p) return;
  document.getElementById('hud').classList.add('hidden');
  const modeKey = 'nzHighScore_' + (state.gameMode || 'normal');
  let modeHigh = 0;
  try {
    modeHigh = parseInt(localStorage.getItem(modeKey) || '0');
  } catch (e) { /* privacy mode: skip persisted high score */ }
  if (state.score > modeHigh) {
    try { localStorage.setItem(modeKey, String(state.score)); } catch (e) { /* noop */ }
  }
  state.highScore = Math.max(modeHigh, state.score);
  document.getElementById('final-score').textContent = String(state.score);
  document.getElementById('final-value').textContent = String(Math.floor(p.value));
  document.getElementById('final-kills').textContent = String(state.kills);
  document.getElementById('final-wave').textContent = String(state.wave);
  document.getElementById('high-score').textContent = String(state.highScore);

  const epIdx = Math.min(Math.floor(state.wave / 5), 5);
  let epilogueLine = EPILOGUE_LINES[epIdx] || '...the counting resumes elsewhere.';
  // 2026-08-07 (game-improvement): death-cause feedback — the ledger records
  // what ended the count. Win runs keep the pure epilogue line.
  if (!isWin && state.lastHitSource) {
    epilogueLine += `\n\nSlain by ${deathSourceName(state.lastHitSource)}.`;
  }
  document.getElementById('epilogue-text').textContent = epilogueLine;

  if (state.wave > state.bestWave) {
    state.bestWave = state.wave;
    try { localStorage.setItem('nzBestWave', String(state.bestWave)); } catch (e) { /* noop */ }
  }

  // Task D: the win epilogue (wave 25 cleared) offers "Continue Endless";
  // death epilogues keep it hidden.
  const contBtn = document.getElementById('continue-btn');
  if (contBtn) contBtn.classList.toggle('hidden', !isWin);

  // W4: digits earned line — main.js (Task E) computes the run's digits via
  // computeDigits and sets state.digitsEarned BEFORE calling showEpilogue
  // (fallback: the total balance on state.digits while digitsEarned is still
  // null — the state.js default; HIGH-2 comment).
  const digitsEl = document.getElementById('epilogue-digits');
  if (digitsEl) {
    const earned = state.digitsEarned != null ? state.digitsEarned : state.digits;
    digitsEl.textContent = `+${earned || 0} DIGITS`;
  }

  // W4: custom game-over line (Epitaph shop item, nz_epitaph).
  const epitaphEl = document.getElementById('epilogue-epitaph');
  if (epitaphEl) {
    const epitaph = _safeGet('nz_epitaph');
    if (epitaph) {
      epitaphEl.textContent = epitaph;
      epitaphEl.classList.remove('hidden');
    } else {
      epitaphEl.classList.add('hidden');
    }
  }

  document.getElementById('game-over').classList.remove('hidden');
}
