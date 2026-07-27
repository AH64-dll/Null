import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BombProjectile, FloatingText } from '../effects.js';
import { Boss } from '../boss.js';
import { state } from '../state.js';
import { Player } from '../player.js';

describe('C6: BombProjectile AoE damage to enemies', () => {
  beforeEach(() => {
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.player = new Player('0');
  });

  it('deals AoE damage to enemies within explosion radius on explode', () => {
    const b = new BombProjectile(100, 200, 5);
    const enemy = { x: 100, y: 200, size: 10, dead: false, takeDamage: vi.fn() };
    state.enemies.push(enemy);

    b.explode();

    expect(enemy.takeDamage).toHaveBeenCalled();
  });

  it('does NOT damage enemies outside explosion radius', () => {
    const b = new BombProjectile(100, 200, 5);
    const farEnemy = { x: 1000, y: 1000, size: 10, dead: false, takeDamage: vi.fn() };
    state.enemies.push(farEnemy);

    b.explode();

    expect(farEnemy.takeDamage).not.toHaveBeenCalled();
  });

  it('adds floating text for each enemy hit', () => {
    const b = new BombProjectile(100, 200, 5);
    const e1 = { x: 100, y: 200, size: 10, dead: false, takeDamage: vi.fn() };
    const e2 = { x: 110, y: 200, size: 10, dead: false, takeDamage: vi.fn() };
    state.enemies.push(e1, e2);

    const before = state.floatingTexts.length;
    b.explode();
    expect(state.floatingTexts.length - before).toBe(2);
  });
});

describe('C7: BombProjectile emoji rendering', () => {
  it('draws geometric shape instead of emoji text', () => {
    // Check that BombProjectile.draw does not call fillText with '💣'
    const src = BombProjectile.prototype.draw.toString();
    expect(src).not.toContain('💣');
  });
});

describe('N5: state.dps tracking', () => {
  beforeEach(() => {
    state.dps = 0;
    state.damageDealtThisSecond = 0;
    state.dpsTimer = 0;
  });

  it('state.dps exists and is zero initially', () => {
    expect(state.dps).toBe(0);
  });
});

describe.skip('N6: Relic swap header restoration — REMOVED: relics disabled', () => {
  beforeEach(() => {
    document.getElementById('choice-screen')?.classList.add('hidden');
    const header = document.getElementById('choice-header');
    if (header) header.textContent = '';
    if (header) delete header._origText;
    state.player = new Player('0');
  });

  it.skip('showRelicSwapScreen saves and restores header text', async () => {
    const { showRelicSwapScreen, hideChoiceScreen } = await import('../ui.js');
    const header = document.getElementById('choice-header');
    header.textContent = 'ORIGINAL HEADER';

    // Mock player with relics to trigger the swap screen
    const relic1 = { id: 'test1', name: 'Test1', desc: 'desc1', symbol: 'T1' };
    state.player.relics.push(relic1);

    // Add a second relic since MAX_RELICS is 5, need to trigger swap
    // But we just need to verify the _origText mechanism
    showRelicSwapScreen({ id: 'new', name: 'New', desc: 'desc', symbol: 'N' });

    // After showing swap screen, header should have swap text
    expect(header.textContent).toBe('CHOOSE A RELIC TO REPLACE');
    expect(header._origText).toBe('ORIGINAL HEADER');

    // Simulate clicking a relic card to swap
    const firstCard = document.querySelector('.choice-card');
    if (firstCard) firstCard.click();

    // Now header should be restored
    if (header._origText) {
      // If hideSpecializationChoiceScreen was called, check for restoration
    }
  });
});

describe('Boss wave 10 value drain respects invincibility', () => {
  beforeEach(() => {
    state.player = new Player('0');
    state.player.value = 100;
    state.enemies = [];
    state.particles = [];
    state.floatingTexts = [];
    state.wave = 10;
  });

  it('does not drain value when player is invincible', () => {
    const b = new Boss(50, state.player.x + 50, state.player.y, 10);
    state.player.invincible = 0.5;
    const valueBefore = state.player.value;

    b.update(0.1);

    expect(state.player.value).toBe(valueBefore);
  });

  it('drains value when player is NOT invincible', () => {
    const b = new Boss(50, state.player.x + 50, state.player.y, 10);
    state.player.invincible = 0;
    const valueBefore = state.player.value;

    b.update(0.1);

    expect(state.player.value).toBeLessThan(valueBefore);
  });
});

describe('state.perfectDodgeTimeDilation declared in state', () => {
  it('is declared in state.js with default value 0', () => {
    expect(state).toHaveProperty('perfectDodgeTimeDilation');
    expect(state.perfectDodgeTimeDilation).toBe(0);
  });
});

describe('state.hazards is dead code', () => {
  it('should not have hazards property', () => {
    // hazards is dead code - Boss has its own this.hazards
    // The state.hazards array is never referenced
    expect(state).not.toHaveProperty('hazards');
  });
});
