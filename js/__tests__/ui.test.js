import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import mainSource from '../main.js?raw';
import indexSource from '../../index.html?raw';
import { Boss } from '../boss.js';
import { state } from '../state.js';
import { Player } from '../player.js';
import { showBossNameplate, hideBossNameplate, updateHUD, renderCodex, renderAchievements, renderCharacterSelect, showEpilogue, renderExchange, renderBestiary, renderLeaderboard, renderTheoremSelect, updateDailyLine } from '../ui.js';
import { getMasterVolume } from '../audio.js';
import { CHARACTERS } from '../../data/characters.js';
import '../main.js';

function fireClick(el) {
  el.dispatchEvent(new Event('click'));
}

describe('B8: boss nameplate lifecycle', () => {
  beforeEach(() => {
    state.enemies = [];
    state.player = new Player('0');
    state.bossActive = true;
    document.getElementById('boss-nameplate').classList.add('hidden');
  });

  it('hideBossNameplate keeps the plate while a boss copy is alive', () => {
    const boss = new Boss(50, 100, 100, 15);
    const copy = new Boss(50, 300, 300, 15);
    state.enemies.push(boss, copy);
    showBossNameplate('×', 'Multiplier Court');

    boss.dead = true;
    hideBossNameplate();
    expect(document.getElementById('boss-nameplate').classList.contains('hidden')).toBe(false);

    copy.dead = true;
    hideBossNameplate();
    expect(document.getElementById('boss-nameplate').classList.contains('hidden')).toBe(true);
  });

  it('Boss.die() no longer hides the plate while a split copy lives', () => {
    const boss = new Boss(50, 100, 100, 15);
    boss.hp = 50;
    boss.maxHp = 100;
    const copy = new Boss(50, 300, 300, 15);
    copy.hp = 40;
    copy.maxHp = 40;
    state.enemies.push(boss, copy);
    showBossNameplate('×', 'Multiplier Court');

    boss.die();
    expect(document.getElementById('boss-nameplate').classList.contains('hidden')).toBe(false);

    copy.die();
    expect(document.getElementById('boss-nameplate').classList.contains('hidden')).toBe(true);
  });
});

describe('B8: boss HP bar wiring', () => {
  beforeEach(() => {
    state.enemies = [];
    state.player = new Player('0');
    state.gameRunning = true;
    state.gameOver = false;
    document.getElementById('boss-hp-container').classList.add('hidden');
  });

  it('shows the container and fills the bar to the live boss hp %', () => {
    const boss = new Boss(50, 100, 100, 5);
    boss.hp = 25;
    boss.maxHp = 100;
    state.enemies.push(boss);

    updateHUD();

    expect(document.getElementById('boss-hp-container').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('boss-hp-bar').style.width).toBe('25%');
  });

  it('hides the container when no boss is alive', () => {
    updateHUD();
    expect(document.getElementById('boss-hp-container').classList.contains('hidden')).toBe(true);
  });

  it('tracks the surviving copy after a split boss dies', () => {
    const boss = new Boss(50, 100, 100, 15);
    boss.hp = 50;
    boss.maxHp = 100;
    const copy = new Boss(50, 300, 300, 15);
    copy.hp = 40;
    copy.maxHp = 40;
    state.enemies.push(boss, copy);

    boss.die();
    updateHUD();
    expect(document.getElementById('boss-hp-container').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('boss-hp-bar').style.width).toBe('100%');

    copy.die();
    updateHUD();
    expect(document.getElementById('boss-hp-container').classList.contains('hidden')).toBe(true);
  });
});

describe('B8: key-capture listener leak', () => {
  let panel;

  beforeEach(() => {
    panel = document.getElementById('key-bindings-panel');
    panel.style.display = 'none';
  });

  it('registers at most one document keydown listener and cleans up on close', () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const adds = () => addSpy.mock.calls.filter(c => c[0] === 'keydown').length;
    const removes = () => removeSpy.mock.calls.filter(c => c[0] === 'keydown').length;

    fireClick(document.getElementById('show-key-bindings'));
    const btns = document.querySelectorAll('.key-binding-btn');
    expect(btns.length).toBeGreaterThan(0);

    fireClick(btns[0]);
    expect(adds()).toBe(1);

    fireClick(btns[1]);
    expect(adds()).toBe(1);

    fireClick(document.getElementById('close-keys-btn'));
    expect(removes()).toBe(1);
    expect(adds() - removes()).toBe(0);

    fireClick(document.getElementById('show-key-bindings'));
    const btns2 = document.querySelectorAll('.key-binding-btn');
    fireClick(btns2[0]);
    expect(adds()).toBe(2);
    fireClick(document.getElementById('close-keys-btn'));
    expect(adds() - removes()).toBe(0);
  });

  it('removes its listeners after a key is captured', () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const adds = () => addSpy.mock.calls.filter(c => c[0] === 'keydown').length;
    const removes = () => removeSpy.mock.calls.filter(c => c[0] === 'keydown').length;

    fireClick(document.getElementById('show-key-bindings'));
    const btns = document.querySelectorAll('.key-binding-btn');
    fireClick(btns[0]);
    expect(adds()).toBe(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    expect(removes()).toBe(1);
    expect(adds() - removes()).toBe(0);
  });
});

describe('Dodge slow-mo: cheap CRT overlay (no canvas filter)', () => {
  it('never sets a ctx.filter — the world pass stays filter-free', () => {
    const src = mainSource;
    const drawIdx = src.indexOf('    draw();');
    expect(src.indexOf('ctx.filter = ')).toBe(-1);
    // the overlay gate wraps the tint + scanline loop in the screen pass
    const gateIdx = src.indexOf('!state.accessibilityMode && state.perfectDodgeTimeDilation > 0');
    const blueIdx = src.indexOf('rgba(80, 140, 255, 0.06)');
    const flashIdx = src.indexOf('rgba(255,255,255,${state.flashAlpha})');
    expect(gateIdx).toBeGreaterThan(-1);
    expect(blueIdx).toBeGreaterThan(gateIdx);
    expect(drawIdx).toBeLessThan(blueIdx);
    expect(blueIdx).toBeGreaterThan(flashIdx);
    expect(src).toContain('ctx.fillRect(0, y, W, 2)');
  });

  it('gameLoop draws the blue-tint + scanlines while dilation is active and never touches ctx.filter', async () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const originalRaf = window.requestAnimationFrame;
    const filterHistory = [];
    const fillStyles = [];
    let fillRectCalls = 0;
    const fakeCtx = {
      get filter() { return 'none'; },
      set filter(v) { filterHistory.push(v); },
      set fillStyle(v) { fillStyles.push(v); },
      get fillStyle() { return ''; },
      strokeStyle: '', lineWidth: 1, globalAlpha: 1,
      font: '', textAlign: 'left', textBaseline: 'alphabetic',
      shadowBlur: 0, shadowColor: '', setLineDash() {},
      save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
      beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
      fillRect() { fillRectCalls++; }, arc() {}, closePath() {}, fill() {},
      fillText() {}, strokeText() {},
      createRadialGradient() { return { addColorStop() {} }; },
    };
    let rafCallback = null;
    try {
      window.requestAnimationFrame = (cb) => { rafCallback = cb; return 0; };
      HTMLCanvasElement.prototype.getContext = () => fakeCtx;

      vi.resetModules();
      await import('../main.js');
      const { state: freshState } = await import('../state.js');
      expect(rafCallback).toBeTypeOf('function');

      freshState.perfectDodgeTimeDilation = 0.4;
      rafCallback(16);

      // the filter is never written; the overlay tints + scanlines the frame
      expect(filterHistory).toHaveLength(0);
      expect(fillStyles).toContain('rgba(80, 140, 255, 0.06)');
      expect(fillStyles).toContain('rgba(0, 0, 0, 0.12)');
      expect(fillRectCalls).toBeGreaterThan(100); // H/4 scanline rects
    } finally {
      window.requestAnimationFrame = originalRaf;
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });
});

describe('D4: in-run HUD ledger strip', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.gameRunning = true;
    state.gameOver = false;
  });

  it('updateHUD writes wave, score and absorbed counts', () => {
    state.wave = 7;
    state.score = 1234;
    state.kills = 42;
    updateHUD();
    // normal mode shows the campaign goal: WAVE N/25 (design audit 2026-08-11)
    expect(document.getElementById('hud-wave').textContent).toBe('WAVE 7/25');
    expect(document.getElementById('hud-score').textContent).toBe('1234');
    expect(document.getElementById('hud-kills').textContent).toBe('42');
  });

  it('updateHUD refreshes the strip when values change', () => {
    state.wave = 1;
    state.score = 5;
    state.kills = 1;
    updateHUD();
    expect(document.getElementById('hud-wave').textContent).toBe('WAVE 1/25');

    state.wave = 2;
    state.score = 500;
    state.kills = 25;
    updateHUD();
    expect(document.getElementById('hud-wave').textContent).toBe('WAVE 2/25');
    expect(document.getElementById('hud-score').textContent).toBe('500');
    expect(document.getElementById('hud-kills').textContent).toBe('25');
  });

  it('campaign /25 suffix mirrors the win-at-25 gate across modes (GoUI 2026-08-11)', () => {
    // main.js wins at wave 25 for every mode except endless/gauntlet; the
    // HUD goal display must match, or daily/weekly players never learn the
    // finish line exists (Judge challenge 3).
    for (const mode of ['normal', 'daily', 'weekly']) {
      state.gameMode = mode;
      state.wave = 5;
      updateHUD();
      expect(document.getElementById('hud-wave').textContent).toBe('WAVE 5/25');
    }
    for (const mode of ['endless', 'gauntlet']) {
      state.gameMode = mode;
      state.wave = 5;
      updateHUD();
      expect(document.getElementById('hud-wave').textContent).toBe('WAVE 5');
    }
    state.gameMode = 'normal';
  });

  it('volume slider mirrors the master volume and applies changes', () => {
    const slider = document.getElementById('volume-slider');
    slider.value = '30';
    slider.dispatchEvent(new Event('input'));
    expect(getMasterVolume()).toBe(0.3);
    expect(window.localStorage.getItem('nz_volume')).toBe('0.3');

    slider.value = '100';
    slider.dispatchEvent(new Event('input'));
    expect(getMasterVolume()).toBe(1);
    window.localStorage.removeItem('nz_volume');
  });
});

// ── W5: best endless wave display (Task D) ──
// renderCharacterSelect shows the persisted nzBestWaveEndless (written by
// main.js Task E) next to the classic best-wave line. The display node is
// lazily created beside #best-wave-display, so these tests run before or
// after setup.js / index.html changes and in any order.
describe('W5: best endless wave display', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows the persisted best endless wave on the character-select screen', () => {
    localStorage.setItem('nzBestWaveEndless', '42');
    renderCharacterSelect();
    const el = document.getElementById('best-endless-display');
    expect(el).toBeTruthy();
    expect(el.textContent).toBe('Best Endless Wave: 42');
  });

  it('defaults to 0 when no endless record exists', () => {
    renderCharacterSelect();
    const el = document.getElementById('best-endless-display');
    expect(el).toBeTruthy();
    expect(el.textContent).toBe('Best Endless Wave: 0');
  });

  it('survives localStorage getItem throwing (privacy mode)', () => {
    const orig = window.localStorage.getItem;
    window.localStorage.getItem = () => { throw new Error('denied'); };
    try {
      expect(() => renderCharacterSelect()).not.toThrow();
      const el = document.getElementById('best-endless-display');
      expect(el.textContent).toBe('Best Endless Wave: 0');
    } finally {
      window.localStorage.getItem = orig;
    }
  });
});

// ── Character picker cards (GoCharSel 2026-08-11) ──
// The user complaint "char-select looks bad" was mostly layout (clipping —
// CSS), but the card content contract is worth pinning: one card per digit
// with glyph, name, stat strip and desc; the stat strip is the new
// "starting value / absorb" readout. Pure jsdom — no layout assertions.
describe('character picker cards', () => {
  beforeEach(() => {
    localStorage.clear();
    state.bestWave = 0;
    state.selectedChar = '0';
  });

  it('renders one card per character, each with glyph/name/stat/desc', () => {
    renderCharacterSelect();
    const cards = document.querySelectorAll('#character-cards .char-card');
    expect(cards.length).toBe(Object.keys(CHARACTERS).length);
    cards.forEach(card => {
      expect(card.querySelector('.char-card-symbol')).toBeTruthy();
      expect(card.querySelector('.char-card-name')).toBeTruthy();
      expect(card.querySelector('.char-card-stat')).toBeTruthy();
      expect(card.querySelector('.char-card-desc')).toBeTruthy();
      expect(card.dataset.char).toBeTruthy();
    });
  });

  it('stat strip surfaces starting value and absorb multiplier', () => {
    renderCharacterSelect();
    const one = document.querySelector('.char-card[data-char="1"]');
    expect(one.querySelector('.char-card-stat').textContent).toBe('VALUE 10 · ABSORB ×0.5');
    const zero = document.querySelector('.char-card[data-char="0"]');
    expect(zero.querySelector('.char-card-stat').textContent).toBe('VALUE 0 · ABSORB ×1');
    const phi = document.querySelector('.char-card[data-char="phi"]');
    expect(phi.querySelector('.char-card-stat').textContent).toContain('HP 70');
  });

  it('locked cards show the unlock requirement and cannot be selected', () => {
    renderCharacterSelect();
    const one = document.querySelector('.char-card[data-char="1"]');
    expect(one.classList.contains('locked')).toBe(true);
    expect(one.querySelector('.char-card-unlock').textContent).toContain('Reach wave 5');
    one.click();
    expect(state.selectedChar).toBe('0');
  });

  it('clicking an unlocked card moves .selected and updates state', () => {
    state.bestWave = 5; // unlocks '1' (wave5 gate)
    renderCharacterSelect();
    const one = document.querySelector('.char-card[data-char="1"]');
    one.click();
    expect(state.selectedChar).toBe('1');
    const fresh = document.querySelector('.char-card[data-char="1"]');
    expect(fresh.classList.contains('selected')).toBe(true);
    expect(document.querySelector('.char-card[data-char="0"]').classList.contains('selected')).toBe(false);
  });
});

describe('localStorage failures fall back gracefully', () => {
  let origGet;
  let origSet;

  beforeEach(() => {
    origGet = window.localStorage.getItem;
    origSet = window.localStorage.setItem;
  });

  afterEach(() => {
    window.localStorage.getItem = origGet;
    window.localStorage.setItem = origSet;
  });

  it('renderCodex falls back to an empty collection when getItem throws', () => {
    window.localStorage.getItem = () => { throw new Error('denied'); };
    expect(() => renderCodex()).not.toThrow();
    expect(document.getElementById('codex-entries').innerHTML).toContain('0 / 20 fragments recovered');
  });

  it('renderAchievements falls back to empty when getItem throws', () => {
    window.localStorage.getItem = () => { throw new Error('denied'); };
    expect(() => renderAchievements()).not.toThrow();
    // MED-2 (FlowAudit 2026-08-11): the unlockable set is 18 — ui.js hand-
    // rolled a 17-item copy that hid ledgerComplete behind a fake 17/17 cap.
    expect(document.querySelector('.achievement-count').textContent).toBe('0 / 18');
  });

  it('renderCharacterSelect survives getItem throwing (allFragments unlock check)', () => {
    window.localStorage.getItem = () => { throw new Error('denied'); };
    expect(() => renderCharacterSelect()).not.toThrow();
  });

  it('showEpilogue survives getItem and setItem throwing', () => {
    state.player = new Player('0');
    state.gameMode = 'normal';
    state.score = 10;
    state.wave = 3;
    state.kills = 1;
    state.bestWave = 0;
    window.localStorage.getItem = () => { throw new Error('denied'); };
    window.localStorage.setItem = () => { throw new Error('denied'); };
    expect(() => showEpilogue()).not.toThrow();
  });
});

// ── W3: event-wave banner (Task D) ──
// ui.js renders state.eventBanner into a lazily-created #event-banner DOM
// node; main.js (Task E) owns the {text, t} timer. Tests are written to be
// order-independent (the module-level banner node persists once created).
describe('W3: event-wave banner', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.gameRunning = true;
    state.gameOver = false;
    state.eventBanner = { text: '', t: 0 };
  });

  it('renders the active event banner text at full opacity', () => {
    state.eventBanner = { text: 'FIBONACCI', t: 3 };
    updateHUD();
    const el = document.getElementById('event-banner');
    expect(el).toBeTruthy();
    expect(el.textContent).toBe('FIBONACCI');
    expect(el.style.display).not.toBe('none');
    expect(parseFloat(el.style.opacity)).toBe(1);
  });

  it('fades the banner over the last 0.5s of its timer', () => {
    state.eventBanner = { text: 'DIVISION', t: 0.25 };
    updateHUD();
    const el = document.getElementById('event-banner');
    expect(el.textContent).toBe('DIVISION');
    expect(parseFloat(el.style.opacity)).toBeCloseTo(0.5, 3);
  });

  it('hides the banner element once the timer expires', () => {
    state.eventBanner = { text: 'PRIME LOCKDOWN', t: 3 };
    updateHUD();
    const el = document.getElementById('event-banner');
    expect(el).toBeTruthy();
    expect(el.style.display).not.toBe('none');
    state.eventBanner = { text: 'PRIME LOCKDOWN', t: 0 };
    updateHUD();
    expect(el.style.display).toBe('none');
  });

  it('never shows the banner for an empty eventBanner', () => {
    updateHUD();
    const el = document.getElementById('event-banner');
    if (el) expect(el.style.display).toBe('none');
  });
});

// ── W4: THE EXCHANGE / BESTIARY / LEADERBOARD / THEOREMS (Task C) ──
// The W4 DOM nodes live in index.html; setup.js gets them from Task E. These
// tests create-if-missing so they run in any order and before E lands.
const W4_IDS = [
  'exchange-viewer', 'exchange-digits', 'exchange-list', 'exchange-close-btn',
  'leaderboard-viewer', 'leaderboard-table', 'leaderboard-close-btn',
  'bestiary-entries', 'theorem-cards', 'theorem-slot-display',
  'daily-theorem-line', 'epilogue-digits', 'epilogue-epitaph'
];

function ensureEl(id) {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
  }
  return el;
}

function ensureW4Dom() {
  W4_IDS.forEach(ensureEl);
}

function clickCard(el) {
  el.dispatchEvent(new Event('click'));
}

describe('W4: THE EXCHANGE', () => {
  beforeEach(() => {
    ensureW4Dom();
    localStorage.clear();
    state.digits = 500;
    state.digitsSpent = 0;
  });

  it('renderExchange shows the balance and every shop item', () => {
    renderExchange();
    expect(document.getElementById('exchange-digits').textContent).toBe('DIGITS: 500');
    const rows = document.querySelectorAll('#exchange-list .codex-entry');
    expect(rows.length).toBe(3);
    expect(document.getElementById('exchange-list').innerHTML).toContain('Borrowed Zero');
    expect(document.getElementById('exchange-list').innerHTML).toContain('150 DIGITS');
  });

  it('BUY is disabled when digits are insufficient', () => {
    state.digits = 10;
    renderExchange();
    const buttons = document.querySelectorAll('#exchange-list .buy-btn');
    expect(buttons.length).toBe(3);
    buttons.forEach(b => expect(b.disabled).toBe(true));
  });

  it('BUY is enabled when affordable', () => {
    state.digits = 25;
    renderExchange();
    const epitaph = [...document.querySelectorAll('#exchange-list .buy-btn')]
      .find(b => b.dataset.item === 'epitaph');
    expect(epitaph).toBeTruthy();
    expect(epitaph.disabled).toBe(false);
  });

  it('purchase deducts digits, persists and re-renders as OWNED', () => {
    state.digits = 30;
    renderExchange();
    const epitaph = [...document.querySelectorAll('#exchange-list .buy-btn')]
      .find(b => b.dataset.item === 'epitaph');
    clickCard(epitaph);
    expect(state.digits).toBe(5);
    expect(state.digitsSpent).toBe(25);
    expect(window.localStorage.getItem('nz_digits')).toBe('5');
    expect(window.localStorage.getItem('nz_digitsSpent')).toBe('25');
    expect(window.localStorage.getItem('nz_epitaph')).toBeTruthy();
    expect(document.getElementById('exchange-digits').textContent).toBe('DIGITS: 5');
    expect(document.getElementById('exchange-list').textContent).toContain('OWNED');
    const still = [...document.querySelectorAll('#exchange-list .buy-btn')]
      .find(b => b.dataset.item === 'epitaph');
    expect(still).toBeUndefined();
  });

  it('owned items render OWNED without a BUY button', () => {
    window.localStorage.setItem('nz_pocketTheorem', '1');
    renderExchange();
    const buttons = [...document.querySelectorAll('#exchange-list .buy-btn')]
      .map(b => b.dataset.item);
    expect(buttons).not.toContain('pocketTheorem');
    expect(document.getElementById('exchange-list').textContent).toContain('OWNED');
  });

  it('epitaph input starts blank on a fresh purchase (typing replaces the default)', () => {
    // (GoUI 2026-08-11) the purchase grants DEFAULT_EPITAPH as the stored
    // value; the input must not pre-fill with it, or typing appends to the
    // default sentence ("my line.you were filed. the case remains open.").
    state.digits = 25;
    renderExchange();
    const buy = [...document.querySelectorAll('#exchange-list .buy-btn')]
      .find(b => b.dataset.item === 'epitaph');
    clickCard(buy);
    const input = document.getElementById('epitaph-input');
    expect(input).toBeTruthy();
    expect(input.value).toBe('');
    // typing replaces the default and persists
    input.value = 'the ink ran out.';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(window.localStorage.getItem('nz_epitaph')).toBe('the ink ran out.');
    // a genuinely customized value round-trips through re-render
    renderExchange();
    expect(document.getElementById('epitaph-input').value).toBe('the ink ran out.');
  });

  it('survives localStorage getItem throwing (privacy mode)', () => {
    const orig = window.localStorage.getItem;
    window.localStorage.getItem = () => { throw new Error('denied'); };
    try {
      expect(() => renderExchange()).not.toThrow();
    } finally {
      window.localStorage.getItem = orig;
    }
  });
});

describe('W4: Warden\'s Index (bestiary)', () => {
  beforeEach(() => {
    ensureW4Dom();
    state.bestiary = {};
  });

  it('renderBestiary shows glyph, kills, first wave and BARKS flavor when seen', () => {
    state.bestiary = { normal: { kills: 3, firstWave: 2, seen: true } };
    renderBestiary();
    const html = document.getElementById('bestiary-entries').innerHTML;
    expect(html).toContain('1 — normal');
    expect(html).toContain('kills: 3');
    expect(html).toContain('first seen: wave 2');
    expect(html).toContain('—counted.');
  });

  it('unseen types render as — — —', () => {
    renderBestiary();
    const html = document.getElementById('bestiary-entries').innerHTML;
    expect(html).toContain('0 / 37');
    const unseenEntries = html.split('class="codex-entry uncollected"').length - 1;
    expect(unseenEntries).toBe(37);
    expect(html.match(/— — —/g).length).toBe(74);
  });

  it('completion note appears at 37/37', () => {
    for (const id of ['normal', 'fast', 'tank', 'shooter', 'splitter', 'fraction',
      'negative', 'imaginary', 'prime', 'exponent', 'infinity', 'shield', 'dasher',
      'bomber', 'voidcaller', 'explosive', 'elite', 'kMelee', 'kRanged',
      'factorial', 'amicable', 'radix', 'lim', 'phi', 'pi', 'canceller', 'summation',
      'inverse', 'denominator', 'mirror', 'modulus', 'matrix', 'zero', 'epsilon', 'vector', 'plotter', 'tangent']) {
      state.bestiary[id] = { kills: 1, firstWave: 1, seen: true };
    }
    renderBestiary();
    const html = document.getElementById('bestiary-entries').innerHTML;
    expect(html).toContain('37 / 37');
    expect(html).toContain('THE LEDGER IS COMPLETE');
  });

  it('renderCodex appends the bestiary section', () => {
    state.bestiary = { tank: { kills: 2, firstWave: 1, seen: true } };
    renderCodex();
    expect(document.getElementById('bestiary-entries').innerHTML).toContain('1 / 37');
    expect(document.getElementById('bestiary-entries').innerHTML).toContain('8 — tank');
  });
});

describe('W4: FILING CABINET (leaderboard)', () => {
  beforeEach(() => {
    ensureW4Dom();
    localStorage.clear();
  });

  function seedBoard(entries) {
    window.localStorage.setItem('nz_board_normal', JSON.stringify(entries));
  }

  it('renders a ranked table sorted by score desc', () => {
    seedBoard([
      { score: 100, wave: 5, kills: 10, char: '0', date: '2026-08-01', theorems: [], seed: '' },
      { score: 900, wave: 20, kills: 99, char: 'h', date: '2026-07-30', theorems: ['noRest'], seed: 'A1B2' },
      { score: 400, wave: 9, kills: 30, char: '-1', date: '2026-07-31', theorems: [], seed: '' },
    ]);
    renderLeaderboard('normal');
    const html = document.getElementById('leaderboard-table').innerHTML;
    const scores = [...html.matchAll(/<td style="[^"]*font-weight:bold;">(\d+)<\/td>/g)].map(m => parseInt(m[1]));
    expect(scores).toEqual([900, 400, 100]);
    expect(html).toContain('No Rest');
    expect(html).toContain('½');
    expect(html).toContain('A1B2');
  });

  it('caps the table at the top 10', () => {
    const entries = [];
    for (let i = 1; i <= 12; i++) {
      entries.push({ score: i * 10, wave: i, kills: i, char: '0', date: 'd', theorems: [], seed: '' });
    }
    seedBoard(entries);
    renderLeaderboard('normal');
    const html = document.getElementById('leaderboard-table').innerHTML;
    const scores = [...html.matchAll(/<td style="[^"]*font-weight:bold;">(\d+)<\/td>/g)].map(m => parseInt(m[1]));
    expect(scores.length).toBe(10);
    expect(scores[0]).toBe(120);
  });

  it('shows NO RECORDS FILED for an empty board', () => {
    renderLeaderboard('normal');
    expect(document.getElementById('leaderboard-table').innerHTML).toContain('NO RECORDS FILED.');
  });

  it('survives corrupt board JSON', () => {
    window.localStorage.setItem('nz_board_normal', 'not-json{');
    expect(() => renderLeaderboard('normal')).not.toThrow();
  });

  it('survives localStorage getItem throwing', () => {
    const orig = window.localStorage.getItem;
    window.localStorage.getItem = () => { throw new Error('denied'); };
    try {
      expect(() => renderLeaderboard('normal')).not.toThrow();
    } finally {
      window.localStorage.getItem = orig;
    }
  });
});

describe('W4: theorem select', () => {
  beforeEach(() => {
    ensureW4Dom();
    localStorage.clear();
    state.theorems = [];
    state.gameMode = 'normal';
  });

  it('renders one card per theorem (10)', () => {
    renderTheoremSelect();
    expect(document.querySelectorAll('.theorem-card').length).toBe(10);
  });

  it('toggle selects a theorem and persists to nz_theorems', () => {
    renderTheoremSelect();
    const cards = document.querySelectorAll('.theorem-card');
    clickCard(cards[0]);
    const id = cards[0].dataset.theorem;
    expect(state.theorems).toEqual([id]);
    expect(window.localStorage.getItem('nz_theorems')).toBe(JSON.stringify([id]));
    const fresh = [...document.querySelectorAll('.theorem-card')]
      .find(c => c.dataset.theorem === id);
    expect(fresh.classList.contains('selected')).toBe(true);
  });

  it('clicking an active card deselects it', () => {
    state.theorems = ['noRest'];
    renderTheoremSelect();
    const card = [...document.querySelectorAll('.theorem-card')]
      .find(c => c.dataset.theorem === 'noRest');
    clickCard(card);
    expect(state.theorems).toEqual([]);
    expect(window.localStorage.getItem('nz_theorems')).toBe('[]');
  });

  it('caps active theorems at 3 without pocketTheorem', () => {
    renderTheoremSelect();
    const cards = document.querySelectorAll('.theorem-card');
    clickCard(cards[0]);
    clickCard(cards[1]);
    clickCard(cards[2]);
    clickCard(cards[3]);
    expect(state.theorems.length).toBe(3);
    expect(cards[3].classList.contains('selected')).toBe(false);
  });

  it('grants a 4th slot with nz_pocketTheorem', () => {
    window.localStorage.setItem('nz_pocketTheorem', '1');
    renderTheoremSelect();
    const cards = document.querySelectorAll('.theorem-card');
    clickCard(cards[0]);
    clickCard(cards[1]);
    clickCard(cards[2]);
    clickCard(cards[3]);
    expect(state.theorems.length).toBe(4);
  });

  it('daily mode is read-only (fixed theorems)', () => {
    state.gameMode = 'daily';
    state.theorems = ['noRest'];
    renderTheoremSelect();
    const active = [...document.querySelectorAll('.theorem-card')]
      .find(c => c.dataset.theorem === 'noRest');
    expect(active.classList.contains('selected')).toBe(true);
    expect(active.classList.contains('locked')).toBe(false);
    const other = [...document.querySelectorAll('.theorem-card')]
      .find(c => c.dataset.theorem !== 'noRest');
    expect(other.classList.contains('locked')).toBe(true);
    clickCard(other);
    expect(state.theorems).toEqual(['noRest']);
    expect(window.localStorage.getItem('nz_theorems')).toBe(null);
  });

  it('renderCharacterSelect includes the theorem panel', () => {
    renderCharacterSelect();
    expect(document.querySelectorAll('.theorem-card').length).toBe(10);
  });
});

describe('W4: DAILY theorem line', () => {
  beforeEach(() => {
    ensureW4Dom();
    state.theorems = [];
    state.gameMode = 'normal';
  });

  it('updateDailyLine shows TODAY with names and the stacked multiplier', () => {
    state.gameMode = 'daily';
    state.theorems = ['noRest', 'zeroPickups'];
    updateDailyLine();
    const el = document.getElementById('daily-theorem-line');
    expect(el.classList.contains('hidden')).toBe(false);
    expect(el.textContent).toContain('TODAY:');
    expect(el.textContent).toContain('No Rest');
    expect(el.textContent).toContain('Zero Pickups');
    expect(el.textContent).toContain('×1.32');
  });

  it('weekly mode prefixes THIS WEEK', () => {
    state.gameMode = 'weekly';
    state.theorems = ['primeDirective'];
    updateDailyLine();
    expect(document.getElementById('daily-theorem-line').textContent).toContain('THIS WEEK:');
    expect(document.getElementById('daily-theorem-line').textContent).toContain('×1.15');
  });

  it('hides when no theorems are active', () => {
    state.gameMode = 'daily';
    updateDailyLine();
    expect(document.getElementById('daily-theorem-line').classList.contains('hidden')).toBe(true);
  });

  it('hides outside daily/weekly modes', () => {
    state.theorems = ['noRest'];
    updateDailyLine();
    expect(document.getElementById('daily-theorem-line').classList.contains('hidden')).toBe(true);
  });
});

describe('W4: epilogue digits + epitaph', () => {
  beforeEach(() => {
    ensureW4Dom();
    localStorage.clear();
    state.player = new Player('0');
    state.gameMode = 'normal';
    state.score = 10;
    state.wave = 3;
    state.kills = 1;
    state.bestWave = 0;
    state.digits = 42;
  });

  it('showEpilogue shows +N DIGITS from state.digits', () => {
    showEpilogue();
    expect(document.getElementById('epilogue-digits').textContent).toBe('+42 DIGITS');
  });

  it('showEpilogue shows the epitaph line when nz_epitaph is set', () => {
    window.localStorage.setItem('nz_epitaph', 'rest in pieces, anomaly.');
    showEpilogue();
    const el = document.getElementById('epilogue-epitaph');
    expect(el.textContent).toBe('rest in pieces, anomaly.');
    expect(el.classList.contains('hidden')).toBe(false);
  });

  it('showEpilogue hides the epitaph line when unset', () => {
    showEpilogue();
    expect(document.getElementById('epilogue-epitaph').classList.contains('hidden')).toBe(true);
  });
});

// ── W6: X2 high-contrast toggle + HUD class (Task D) ──
// index.html declares #high-contrast-toggle right after #accessibility-toggle
// (Task E wires the checkbox state); ui.js mirrors state.highContrast onto
// #hud as the `high-contrast` class (CSS lives in index.html's style block).
describe('W6: high-contrast HUD', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.gameRunning = true;
    state.gameOver = false;
    state.highContrast = false;
    document.getElementById('hud').classList.remove('high-contrast');
  });

  it('index.html declares the high-contrast toggle right after the accessibility toggle', () => {
    const html = indexSource;
    const a11yIdx = html.indexOf('id="accessibility-toggle"');
    const hcIdx = html.indexOf('id="high-contrast-toggle"');
    expect(a11yIdx).toBeGreaterThan(-1);
    expect(hcIdx).toBeGreaterThan(a11yIdx);
    expect(html.indexOf('High contrast', hcIdx)).toBeGreaterThan(hcIdx);
  });

  it('updateHUD adds the high-contrast class to #hud when state.highContrast is true', () => {
    updateHUD();
    state.highContrast = true;
    updateHUD();
    expect(document.getElementById('hud').classList.contains('high-contrast')).toBe(true);
  });

  it('updateHUD removes the high-contrast class when state.highContrast is false', () => {
    updateHUD();
    state.highContrast = true;
    updateHUD();
    expect(document.getElementById('hud').classList.contains('high-contrast')).toBe(true);
    state.highContrast = false;
    updateHUD();
    expect(document.getElementById('hud').classList.contains('high-contrast')).toBe(false);
  });

  it('only the strict true value enables high contrast (undefined stays default)', () => {
    state.highContrast = undefined;
    updateHUD();
    expect(document.getElementById('hud').classList.contains('high-contrast')).toBe(false);
  });
});
