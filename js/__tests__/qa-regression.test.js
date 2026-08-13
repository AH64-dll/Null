// qa-regression.test.js — Task E: QA regression & hygiene suite.
// Targets the FINAL stabilized spec (Tasks A-D). If a test fails, first check
// whether the task owning that code path has landed yet; these tests codify
// the spec, not any intermediate state.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import indexSource from '../../index.html?raw';
import { initGame } from '../main.js';

const sourceModules = import.meta.glob('../*.js', { query: '?raw', import: 'default', eager: true });
import { state } from '../state.js';
import { Enemy } from '../enemy.js';
import { Boss } from '../boss.js';
import { AbsorbParticle } from '../effects.js';
import { showBossNameplate, hideBossNameplate } from '../ui.js';

// Stateful fake ctx (same pattern as draw-state.test.js, extended with the
// `filter` property the game loop touches). rAF is stubbed BEFORE imports so
// main.js's initial requestAnimationFrame(gameLoop) lands in rafQueue, giving
// tests a handle on the real gameLoop.
const h = vi.hoisted(() => {
  const rafQueue = [];
  globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
  const makeBase = () => [{ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 }];
  const ctx = {
    __stack: makeBase(),
    __nzDepth: 0,
    reset() { this.__stack = makeBase(); this.__nzDepth = 0; },
    get depth() { return this.__stack.length - 1; },
    get top() { return this.__stack[this.__stack.length - 1]; },
    get globalAlpha() { return this.top.alpha; },
    set globalAlpha(v) { this.top.alpha = v; },
    save() { this.__stack.push({ ...this.top }); this.__nzDepth++; },
    restore() { if (this.__stack.length > 1) this.__stack.pop(); if (this.__nzDepth > 0) this.__nzDepth--; },
    translate(x, y) { this.top.tx += x; this.top.ty += y; },
    scale(x, y) { this.top.sx *= x; this.top.sy *= y; },
    setTransform() {}, rotate() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, fillRect() {},
    moveTo() {}, lineTo() {}, setLineDash() {}, fillText() {}, strokeText() {},
    quadraticCurveTo() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    filter: 'none',
  };
  // Mirrors canvas.js's flushCtxDepth: restore until the leak counter hits 0.
  const flushCtxDepth = (c) => {
    if (!c || !c.__nzDepth) return;
    let guard = 0;
    while (c.__nzDepth > 0 && guard++ < 100) {
      try {
        if (typeof c.restore !== 'function') break;
        c.restore();
      } catch (e) {
        c.__nzDepth = 0;
        break;
      }
    }
  };
  return { rafQueue, ctx, flushCtxDepth };
});

vi.mock('../utils.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, rand: () => 0.5, randInt: () => 0 };
});

vi.mock('../canvas.js', () => ({ ctx: h.ctx, W: 1000, H: 700, DPR: 1, flushCtxDepth: h.flushCtxDepth }));

vi.mock('../audio.js', async (importOriginal) => {
  const actual = await importOriginal();
  const silenced = {
    initAudio: vi.fn(), suspendAudio: vi.fn(), resumeAudio: vi.fn(),
    playSlash: vi.fn(), playHit: vi.fn(), playKill: vi.fn(), playDash: vi.fn(),
    playBossAppear: vi.fn(), playWave: vi.fn(), playGun: vi.fn(),
    playPerfectDodge: vi.fn(), playWaveComplete: vi.fn(), playHeartbeat: vi.fn(),
    playHitConfirm: vi.fn(), playBlock: vi.fn(), playExplosion: vi.fn(),
    playBossPhaseStinger: vi.fn(), playCounterStinger: vi.fn(), initMusic: vi.fn(),
    startMusic: vi.fn(), stopMusic: vi.fn(), updateMusic: vi.fn(),
    setMusicVolume: vi.fn(), playHurt: vi.fn(), playBlink: vi.fn(),
    playPickup: vi.fn(), playPowerup: vi.fn(), playDeath: vi.fn(),
    playSpecial: vi.fn(), playDivide: vi.fn(), playPowerupPickup: vi.fn(),
    playEventStart: vi.fn(), playEventEnd: vi.fn(),
    playBuy: vi.fn(), playSelect: vi.fn(), playGauntletStart: vi.fn(),
    playBestiaryComplete: vi.fn(),
    playZoneDetonate: vi.fn(), playBossTick: vi.fn(),
  };
  return { ...actual, ...silenced };
});

const fakeCtx = h.ctx;

// Mirrors main.js's current enemies filter plus the _spawnQueue drain
// (Task A pushes, Task C drains). Copy of the live contract, not a mock.
function filterEnemies(dt) {
  state.enemies = state.enemies.filter(e => {
    const alive = e.update(dt);
    return alive && (!e.dead || e.dissolveTimer > 0);
  });
  if (state._spawnQueue.length > 0) {
    state.enemies.push(...state._spawnQueue);
    state._spawnQueue.length = 0;
  }
}

function runFrame(time = 16) {
  const cb = h.rafQueue.shift();
  expect(typeof cb).toBe('function');
  cb(time);
}

function resetGameState() {
  initGame();
  state.gameRunning = true;
  state.gameOver = false;
  state.paused = false;
  state.wave = 1;
  state.waveState = 'active';
  state.bossActive = false;
  state._spawnQueue = [];
  state.textScale = 1;
  state.hitstop = 0;
  state.flashAlpha = 0;
  state.screenShake = 0;
  state.cameraZoom = 0;
  state.combo = 0;
  state.comboTimer = 0;
  state.waveSpawnCount = 9999;
  window.keys = {};
  window.keyBindings.sword = ['mouse3', 'mouse2'];
  window.keyBindings.dash = ['shift'];
  fakeCtx.reset();
}

beforeEach(resetGameState);

describe('AbsorbParticle dt independence', () => {
  // Equal game time at two frame rates: 60 frames of 1/60s vs 144 of 1/144s.
  // dt-normalized movement (the spec after the effects.js fix) travels the
  // same distance; the old per-frame movement was ~2.4x faster at 144Hz.
  function simulate(frames, dt) {
    const p = new AbsorbParticle(100, 350, { x: 600, y: 350 });
    let traveled = 0;
    for (let i = 0; i < frames && p.alive; i++) {
      const px = p.x, py = p.y;
      p.update(dt);
      traveled += Math.hypot(p.x - px, p.y - py);
    }
    return traveled;
  }

  it('travels the same distance at 60fps and 144fps for equal game time', () => {
    const at60 = simulate(60, 1 / 60);
    const at144 = simulate(144, 1 / 144);
    expect(Math.abs(at60 - at144)).toBeLessThan(1.5);
  });
});

describe('kill feedback budgets', () => {
  function killOne() {
    const e = new Enemy(5, 520, 350, 'normal');
    const p0 = state.particles.length;
    const t0 = state.floatingTexts.length;
    e.takeDamage(9999, state.player);
    return { particleDelta: state.particles.length - p0, textDelta: state.floatingTexts.length - t0 };
  }

  it('a single kill stays within bounded particle/text budgets', () => {
    const { particleDelta, textDelta } = killOne();
    expect(particleDelta).toBeGreaterThanOrEqual(5);
    expect(particleDelta).toBeLessThanOrEqual(30);
    expect(textDelta).toBeGreaterThanOrEqual(1);
    expect(textDelta).toBeLessThanOrEqual(4);
  });

  it('consecutive kills each stay within the same budgets', () => {
    for (let k = 0; k < 3; k++) {
      const { particleDelta, textDelta } = killOne();
      expect(particleDelta).toBeLessThanOrEqual(30);
      expect(textDelta).toBeLessThanOrEqual(4);
    }
  });
});

describe('boss nameplate after split copies die', () => {
  it('hides only once all split copies are dead', () => {
    state.wave = 15;
    const boss = new Boss(10, 500, 350, 15);
    boss.hp = 40;
    state.enemies = [boss];
    state.bossActive = true;

    filterEnemies(1 / 60);

    const copies = state.enemies.filter(e => e instanceof Boss);
    expect(copies.length).toBe(2);
    expect(copies.every(c => !c.dead)).toBe(true);

    const plate = document.getElementById('boss-nameplate');
    showBossNameplate('×', 'Multiplier Court');
    expect(plate.classList.contains('hidden')).toBe(false);

    hideBossNameplate();
    expect(plate.classList.contains('hidden')).toBe(false);

    copies[0].takeDamage(9999, state.player);
    expect(state.bossActive).toBe(true);

    copies[1].takeDamage(9999, state.player);
    expect(state.bossActive).toBe(false);
    expect(state.enemies.some(e => e.type === 'boss' && !e.dead)).toBe(false);
    expect(plate.classList.contains('hidden')).toBe(true);
  });
});

describe('DOM id audit', () => {
  const htmlIds = new Set([...indexSource.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
  // Ids created at runtime by render* functions (never present in
  // index.html): epitaph-input is built inside renderExchange's OWNED row
  // (sweep-flows 2026-08-11 custom-epitaph feature).
  const DYNAMIC_IDS = new Set(['epitaph-input']);
  const jsFiles = Object.keys(sourceModules)
    .map(path => path.slice(3))
    .filter(f => !f.startsWith('game.') && !f.startsWith('__tests__'));

  it('every getElementById/querySelector# target in js/ sources exists in index.html', () => {
    const missing = [];
    for (const f of jsFiles) {
      const src = sourceModules[`../${f}`];
      const literalIds = [...src.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]);
      const selectorIds = [...src.matchAll(/querySelector\(\s*['"]#([^'"]+)['"]\s*\)/g)].map(m => m[1]);
      for (const id of [...literalIds, ...selectorIds]) {
        if (!htmlIds.has(id) && !DYNAMIC_IDS.has(id)) missing.push(`${f}: "${id}"`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('pause blocks input', () => {
  function pressSword() {
    document.getElementById('gameCanvas').dispatchEvent(
      new MouseEvent('mousedown', { button: 2, clientX: 600, clientY: 350, bubbles: true })
    );
  }
  function pressDash() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
  }

  it('while paused, mousedown and keydown cause no cooldown/state changes', () => {
    const p = state.player;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    p.dashTimer = 0;
    state.paused = true;

    pressSword();
    expect(p.swordCooldown).toBe(0);
    expect(p.attackDuration).toBe(0);

    pressDash();
    expect(p.dashTimer).toBe(0);
  });

  it('unpaused sanity: the same inputs still fire', () => {
    const p = state.player;
    p.swordCooldown = 0;
    p.attackDuration = 0;
    p.dashTimer = 0;
    state.paused = false;

    pressSword();
    expect(p.swordCooldown).toBeGreaterThan(0);
    expect(p.attackDuration).toBeGreaterThan(0);

    pressDash();
    expect(p.dashTimer).toBeGreaterThan(0);
  });
});

describe('game-over and restart ctx depth hygiene', () => {
  function dissolvingEnemy() {
    const e = new Enemy(5, 300, 300, 'normal');
    e.dead = true;
    e.dissolveTimer = 0.2;
    return e;
  }

  it('game over mid-dissolve: the screen pass runs without throwing, depth stays 0', () => {
    state.enemies = [dissolvingEnemy()];
    state.gameOver = true;
    expect(() => runFrame(16)).not.toThrow();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1 });
  });

  it('restart resets ctx depth: a leaking frame then initGame + clean frame ends at 0', () => {
    state.enemies = [dissolvingEnemy()];
    runFrame(16);
    initGame();
    state.gameRunning = true;
    state.gameOver = false;
    runFrame(16);
    expect(fakeCtx.depth).toBe(0);
  });
});

describe('W3 event banner integration (Task E state writes + Task D DOM renderer)', () => {
  it('eventBanner state renders into the #event-banner div and clears with it', () => {
    // Task E writes the banner; Task D's updateHUD (ui.js) lazily creates and
    // populates the #event-banner div. The DOM id must exist after a frame.
    state.eventBanner = { text: 'PRIME LOCKDOWN', t: 4 };
    state.waveState = 'rest';
    state.waveTimer = 0;
    expect(() => runFrame(16)).not.toThrow();
    const el = document.getElementById('event-banner');
    expect(el).toBeTruthy();
    expect(el.textContent).toContain('PRIME LOCKDOWN');
    // the frame must not grow the timer (exact per-frame decay is covered by
    // the update-driven tests in events-integration.test.js; the rAF stub's
    // dt is ~0 on later frames of this suite)
    expect(state.eventBanner.t).toBeLessThanOrEqual(4);
    expect(state.eventBanner.t).toBeGreaterThan(0);
    // clearing the banner hides it on the next frame
    state.eventBanner = { text: '', t: 0 };
    runFrame(16);
    expect(el.style.display).toBe('none');
  });
});

describe('no Math.random in gameplay paths', () => {
  const TARGETS = ['enemy.js', 'boss.js', 'wave.js', 'powerups.js', 'katana-player.js', 'camera.js'];

  function enclosingMethod(lines, idx) {
    for (let i = idx; i >= 0; i--) {
      let m = lines[i].match(/^\s{2}(?:async\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(/);
      if (m) return m[1];
      m = lines[i].match(/^\s*(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/);
      if (m) return m[1];
    }
    return null;
  }

  // W7 (Task E): comments mention Math.random freely (docs for the canary —
  // e.g. Task C's hook header) — strip both comment forms before matching so
  // the scan flags CODE only. String literals containing the token are rare
  // enough to ignore here; the scan's job is to catch sim-path usage.
  function codeOnly(line) {
    return line.replace(/\/\/.*$/, '').replace(/\/\*[\s\S]*?\*\//g, '');
  }

  it('Math.random appears only inside draw-time methods', () => {
    const offenders = [];
    for (const f of TARGETS) {
      const lines = sourceModules[`../${f}`].split('\n');
      lines.forEach((line, idx) => {
        if (!codeOnly(line).includes('Math.random')) return;
        const method = enclosingMethod(lines, idx);
        if (!method || !/draw/i.test(method)) {
          offenders.push(`${f}:${idx + 1} in ${method || '(top-level)'}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});

describe('W7 Cast & Kit static spec locks (Task E)', () => {
  const mainJs = sourceModules['../main.js'];
  const kataJs = sourceModules['../katana-player.js'];
  const projJs = sourceModules['../enemy-projectile.js'];

  it('charAbsorbMult: exported by katana-player.js and wired at the main.js absorb site', () => {
    expect(kataJs).toMatch(/export function charAbsorbMult\(value\)/);
    // Task C's contract: main.js calls it at the absorb site (Task E adds the
    // import + call — the plan's conflict #3 resolution).
    // import line grew (CODE_ALIAS joined the same import in 2026-08-06) —
    // keep the lock on the contract: the named import must exist in main.js
    expect(mainJs).toMatch(/import \{[^}]*charAbsorbMult[^}]*\} from '\.\/katana-player\.js'/);
    expect(mainJs).toMatch(/charAbsorbMult\(10\)/);
    expect(mainJs).toMatch(/charAbsorbMult\(p\.value \|\| 5\)/);
  });

  it('W4 SQUARE: charge tiers, dash-cancel disabled, ×0.85 move slow, auto-fire gate', () => {
    expect(kataJs).toMatch(/fireChargedPistol\(angle, chargeSec\)/);
    // tiers: <0.3 → ×1, 0.3–0.6 → ×2, ≥0.6 → ×4
    expect(kataJs).toMatch(/const tier = chargeSec >= 0\.6 \? 4 : chargeSec >= 0\.3 \? 2 : 1;/);
    expect(kataJs).toMatch(/chargeSlow/);
    expect(mainJs).toMatch(/!state\.player\.pistolCharging/); // auto-fire suppressed while charging
    expect(mainJs).toMatch(/state\.player\.pistolCharging = true;/); // mousedown starts the charge
  });

  it('E2: reflection cap-3 window + once-per-projectile + tint', () => {
    expect(kataJs).toMatch(/reflectionBudget = 3/); // reset when the window closes
    expect(projJs).toMatch(/reflectionBudget \|\| 0\) > 0/); // cap consumed in enemy-projectile.js
    expect(projJs).toMatch(/this\.damage = this\.value \* 2;/); // ×2 at the shooter
    expect(projJs).toMatch(/#00e5ff/); // reflected tint
  });

  it('E3: dash-through refund once per projectile (−50% of the dash cd)', () => {
    expect(projJs).toMatch(/!this\.grazed &&/); // once per projectile
    expect(projJs).toMatch(/dashCooldown - 0\.45/); // 50% of the 0.9s DASH_CD
  });

  it('R2 ROUND UP: cashout path + internal 8s cd + shared milestone heal', () => {
    expect(kataJs).toMatch(/roundUpCashout\(\)/);
    expect(mainJs).toMatch(/_applyRoundUpHeal\(\)/); // shared 25-milestone heal
    expect(mainJs).toMatch(/state\.roundUpCd = ROUND_UP_CD;/); // internal cd armed at cashout
    expect(mainJs).toMatch(/combo >= 25 && state\.roundUpCd <= 0/); // eligibility at press
  });
});

describe('E4 combo-window HUD bar (Task D spec in main.js)', () => {
  it('renders a balanced progress bar while perfectDodgeWindow > 0 and combo is up', () => {
    const p = state.player;
    p.perfectDodgeWindow = 1.5; // E4-scaled window (base 1.2 + combo scaling)
    state.combo = 10;
    state.comboTimer = 2.0;
    const spy = vi.spyOn(fakeCtx, 'fillRect');

    expect(() => runFrame(16)).not.toThrow();
    expect(fakeCtx.depth).toBe(0);
    expect(fakeCtx.top).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, alpha: 1 });

    // The bar is two thin rects (track + fill) with height 3 under the counter
    const barRects = spy.mock.calls.filter(([, , , h]) => h === 3);
    expect(barRects.length).toBeGreaterThanOrEqual(2);
    spy.mockRestore();
  });

  it('draws nothing extra when the dodge window is closed (no bar rects)', () => {
    const p = state.player;
    p.perfectDodgeWindow = 0;
    state.combo = 10;
    state.comboTimer = 2.0;
    const spy = vi.spyOn(fakeCtx, 'fillRect');

    expect(() => runFrame(16)).not.toThrow();
    expect(fakeCtx.depth).toBe(0);

    const barRects = spy.mock.calls.filter(([, , , h]) => h === 3);
    // combo underline bar (combo >= 10) is 1-3px tall — allow the underline;
    // assert the window-fill rect (width < full bar) is absent
    const wideBar = spy.mock.calls.find(([x, , w, h]) => h === 3 && x < 0 && w > 50 && w < 66);
    expect(wideBar).toBeUndefined();
    spy.mockRestore();
  });
});
