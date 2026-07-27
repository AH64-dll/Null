import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RELICS } from '../../data/relics.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { showChoiceScreen, grantRandomRelic, applyChoice, showSpecializationChoiceScreen, applySpecializationChoice } from '../ui.js';
import { state } from '../state.js';

function setupDom() {
  ['choice-screen', 'choice-cards', 'choice-header'].forEach(id => {
    if (!document.getElementById(id)) {
      const el = document.createElement('div');
      el.id = id;
      document.body.appendChild(el);
    }
  });
}

describe.skip('choice screen draws 3 distinct cards — REMOVED: rest-wave choice screen disabled', () => {
  beforeEach(() => {
    setupDom();
    state.player = new Player('0');
    state.gameRunning = true;
    state.gameOver = false;
    state.takenChoices = new Set();
    state.restCount = 0;
    window.rng = () => 0;
  });

  it.skip('renders exactly 3 distinct choice cards', () => {
    showChoiceScreen();
    const cards = document.getElementById('choice-cards');
    expect(cards.children.length).toBe(3);
    const labels = [...cards.children].map(c => c.querySelector('.choice-card-label').textContent);
    expect(new Set(labels).size).toBe(3);
  });
});

describe.skip('build-defining picks change the player — REMOVED: specialization/relic choices disabled', () => {
  beforeEach(() => {
    setupDom();
    state.player = new Player('0');
    state.takenChoices = new Set();
  });

  it.skip('Vampiric grants stacking lifesteal', () => {
    applyChoice({ id: 'lifesteal', type: 'lifesteal' });
    expect(state.player.lifestealPct).toBeGreaterThan(0);
  });

  it.skip('Split Shot enables gun split', () => {
    applyChoice({ id: 'gunSplit', type: 'gunSplit' });
    expect(state.player.gunSplit).toBe(true);
  });

  it.skip('Ward on Combo enables the combo shield', () => {
    applyChoice({ id: 'comboShield', type: 'comboShield' });
    expect(state.player.comboShield).toBe(true);
  });

  it.skip('Phantom Trail enables the dash damage trail', () => {
    applyChoice({ id: 'dashTrail', type: 'dashTrail' });
    expect(state.player.dashTrail).toBe(true);
  });
});

describe('Vampiric heals on kill', () => {
  beforeEach(() => {
    setupDom();
    state.player = new Player('0');
    state.player.lifestealPct = 0.05;
    state.player.maxHp = 100;
    state.player.hp = 10;
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.pickups = [];
    state.projectiles = [];
  });

  it('heals a % of max HP when an enemy dies', () => {
    const e = new Enemy(10, 100, 100, 'normal');
    e.die(state.player);
    expect(state.player.hp).toBeGreaterThan(10);
  });
});

describe('relic slot cap', () => {
  beforeEach(() => {
    setupDom();
    state.enemies = [];
    state.floatingTexts = [];
    state.wave = 6;
    state.player = new Player('0');
    window.rng = () => 0;
  });

  it('does not exceed the slot cap; offers a swap instead', () => {
    state.player.relics = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }));
    expect(state.player.relics).toHaveLength(5);
    grantRandomRelic();
    expect(state.player.relics).toHaveLength(5);
    const cards = document.getElementById('choice-cards');
    expect(cards.children.length).toBeGreaterThan(0);
  });
});

describe('Rare relics gated to wave 5+', () => {
  beforeEach(() => {
    setupDom();
    state.player = new Player('0');
    window.rng = () => 0;
    state.wave = 1;
  });

  it('never grants a rare relic before wave 5', () => {
    for (let i = 0; i < 20; i++) {
      state.player.relics = [];
      grantRandomRelic();
      if (state.player.relics.length > 0) {
        expect(RELICS[state.player.relics[0].id].rarity).not.toBe('rare');
      }
    }
  });
});

describe.skip('specialization trees — REMOVED: specializations disabled', () => {
  beforeEach(() => {
    setupDom();
    state.player = new Player('0');
    state.gameRunning = true;
    state.gameOver = false;
    state.takenChoices = new Set();
    window.rng = () => 0;
  });

  it.skip('first milestone offers the 4 trees', () => {
    showSpecializationChoiceScreen(10);
    const cards = document.getElementById('choice-cards');
    expect(cards.children.length).toBe(4);
    const labels = [...cards.children].map(c => c.querySelector('.choice-card-label').textContent);
    expect(labels).toEqual(['Reaper', 'Gunner', 'Phantom', 'Battlemage']);
  });

  it.skip('choosing a tree locks it and applies its base bonus', () => {
    applySpecializationChoice('reaper', 10);
    expect(state.player.tree).toBe('reaper');
    expect(state.player.lifestealPct).toBeGreaterThan(0);
  });

  it.skip('a tree only sees its own exclusive upgrades in the choice pool', () => {
    state.player.tree = 'gunner';
    window.rng = Math.random;
    let sawReaperExclusive = false;
    for (let i = 0; i < 40; i++) {
      showChoiceScreen();
      const labels = [...document.getElementById('choice-cards').children]
        .map(c => c.querySelector('.choice-card-label').textContent);
      if (labels.includes('Detonate')) sawReaperExclusive = true;
    }
    expect(sawReaperExclusive).toBe(false);
    // And the Gunner-exclusive "Rapid Fire" does appear eventually.
    let sawGunnerExclusive = false;
    for (let i = 0; i < 40; i++) {
      showChoiceScreen();
      const labels = [...document.getElementById('choice-cards').children]
        .map(c => c.querySelector('.choice-card-label').textContent);
      if (labels.includes('Rapid Fire')) sawGunnerExclusive = true;
    }
    expect(sawGunnerExclusive).toBe(true);
  });
});
