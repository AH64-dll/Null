import { describe, it, expect, beforeEach, vi } from 'vitest';
import { state } from '../state.js';

beforeEach(() => {
  localStorage.clear();
  state.epilogueShown = false;
  state.endless = false;
});

describe('state', () => {
  it('has all required fields', () => {
    expect(state.player).toBeNull();
    expect(state.enemies).toEqual([]);
    expect(state.projectiles).toEqual([]);
    expect(state.particles).toEqual([]);
    expect(state.floatingTexts).toEqual([]);
    expect(state.pickups).toEqual([]);
    expect(state.powerups).toEqual([]);
    expect(state.mathSymbols).toEqual([]);
    expect(state.clone).toBeNull();
    expect(state.score).toBe(0);
    expect(state.kills).toBe(0);
    expect(state.gameTime).toBe(0);
    expect(state.combo).toBe(0);
    expect(state.comboTimer).toBe(0);
    expect(state.comboMilestones).toBeInstanceOf(Set);
    expect(state.modifiers).toEqual([]);
    expect(state.zoomHold).toBe(0);
    expect(state.screenShake).toBe(0);
    expect(state.screenShakeX).toBe(0);
    expect(state.screenShakeY).toBe(0);
    expect(state.hitstop).toBe(0);
    expect(state.flashAlpha).toBe(0);
    expect(state.vignetteAlpha).toBe(0);
    expect(state.wave).toBe(0);
    expect(state.waveTimer).toBe(0);
    expect(state.waveState).toBe('idle');
    expect(state.bossActive).toBe(false);
    expect(state.bossesDefeated).toBe(0);
    expect(state.waveSpawnCount).toBe(0);
    expect(state.spawnTimer).toBe(0);
    expect(state.difficulty).toBe(1);
    expect(state.maxEnemies).toBe(5);
    expect(state.gameRunning).toBe(false);
    expect(state.gameOver).toBe(false);
    expect(state.epilogueShown).toBe(false);
    expect(state.endless).toBe(false);
    expect(state.selectedChar).toBe('0');
    expect(state.gameMode).toBe('normal');
    expect(state.restDuration).toBe(2);
    expect(state.fragmentsPickedUp).toBeNull();
    expect(state.unlockedAchievements).toBeNull();
  });

  it('declares the hazard-system state (contract)', () => {
    expect(state._pillarTimer).toBe(0);
    expect(state.pillarZones).toEqual([]);
    expect(state._gridTimer).toBe(0);
    expect(state.gridState).toEqual([]);
    expect(state._gravityTimer).toBe(0);
    expect(state.gravityWells).toEqual([]);
    expect(state._arenaTimer).toBe(0);
    expect(state._arenaPhase).toBe('expanding');
    expect(state._arenaMargin).toBe(0);
    expect(state._heartbeatTimer).toBe(0);
  });

  it('declares the expansion state keys: run-modifier stack and zoomHold default to empty/0', () => {
    expect(state.modifiers).toEqual([]);
    expect(state.zoomHold).toBe(0);
  });

  it('has numeric highScore', () => {
    expect(state.highScore).toBeTypeOf('number');
  });

  it('has numeric bestWave from localStorage', () => {
    expect(state.bestWave).toBeTypeOf('number');
    expect(state.bestWave).toBe(0);
  });

  it('loads bestWave from localStorage when set', async () => {
    localStorage.setItem('nzBestWave', '15');
    vi.resetModules();
    const fresh = await import('../state.js');
    expect(fresh.state.bestWave).toBe(15);
  });

  it('defaults to bestWave 0 when localStorage is unavailable', async () => {
    const origGet = window.localStorage.getItem;
    window.localStorage.getItem = () => { throw new Error('denied'); };
    try {
      vi.resetModules();
      const fresh = await import('../state.js');
      expect(fresh.state.bestWave).toBe(0);
    } finally {
      window.localStorage.getItem = origGet;
      vi.resetModules();
      await import('../state.js');
    }
  });

  it('declares the flow-control keys epilogueShown and endless as booleans', () => {
    expect(state.epilogueShown).toBe(false);
    expect(state.endless).toBe(false);
  });
});

// ── W3 event-wave state keys (Task D) ──
// Declared by Task D in state.js, SET/cleared by Tasks B (wave.js event roll)
// and E (main.js banner/multiplier/lockdown wiring, initGame resets).
describe('W3 event-wave state keys', () => {
  it('declares eventType null, an empty banner, zero lockdown kills and scoreMult 1', () => {
    expect(state.eventType).toBeNull();
    expect(state.eventBanner).toEqual({ text: '', t: 0 });
    expect(state.primeLockdownKills).toBe(0);
    expect(state.scoreMult).toBe(1);
  });

  it('accepts every event-wave type and back to null', () => {
    for (const t of ['fibonacci', 'primeLockdown', 'division']) {
      state.eventType = t;
      expect(state.eventType).toBe(t);
    }
    state.eventType = null;
    expect(state.eventType).toBeNull();
  });

  it('accepts a fresh banner object and reads back its fields', () => {
    state.eventBanner = { text: 'PRIME LOCKDOWN', t: 2.5 };
    expect(state.eventBanner.text).toBe('PRIME LOCKDOWN');
    expect(state.eventBanner.t).toBe(2.5);
    state.eventBanner = { text: '', t: 0 };
  });
});

// ── W4 meta-progression state keys (Task B) ──
// digits/digitsSpent/theorems/bestiary/gauntletIndex declared here with
// defaults; runtime resets in initGame by Task E (main.js). Persistence-only
// keys (nz_*) are documented in state.js comments, not declared as fields.
describe('W4 meta-progression state keys', () => {
  it('declares digits and digitsSpent defaulting to 0', () => {
    expect(state.digits).toBe(0);
    expect(state.digitsSpent).toBe(0);
  });

  it('declares theorems as an empty array (active run mutators)', () => {
    expect(state.theorems).toEqual([]);
    state.theorems = ['primeDirective', 'noRest'];
    expect(state.theorems).toEqual(['primeDirective', 'noRest']);
    state.theorems = [];
  });

  it('declares bestiary as an empty object (Warden\'s Index codex)', () => {
    expect(state.bestiary).toEqual({});
    state.bestiary = { normal: { kills: 3, firstWave: 1, seen: true } };
    expect(state.bestiary.normal.kills).toBe(3);
    state.bestiary = {};
  });

  it('declares gauntletIndex defaulting to 0 (boss gauntlet rotation)', () => {
    expect(state.gauntletIndex).toBe(0);
    state.gauntletIndex = 3;
    expect(state.gauntletIndex).toBe(3);
    state.gauntletIndex = 0;
  });

  it('declares permanentShrink defaulting to false (UNDEFINED BLEED)', () => {
    expect(state.permanentShrink).toBe(false);
    state.permanentShrink = true;
    expect(state.permanentShrink).toBe(true);
    state.permanentShrink = false;
  });
});

// ── W6 accessibility state keys (Task D) ──
// highContrast declared here (false) + documented (X2 HIGH-CONTRAST contract);
// accessibilityMode (also false) documented alongside. SET + reset by Task E
// (main.js) from the #high-contrast-toggle / #accessibility-toggle checkboxes.
describe('W6 accessibility state keys', () => {
  it('declares highContrast defaulting to false', () => {
    expect(state.highContrast).toBe(false);
  });

  it('accepts a highContrast toggle write and reads it back', () => {
    state.highContrast = true;
    expect(state.highContrast).toBe(true);
    state.highContrast = false;
    expect(state.highContrast).toBe(false);
  });

  it('declares accessibilityMode defaulting to false (reduce motion)', () => {
    expect(state.accessibilityMode).toBe(false);
  });
});
