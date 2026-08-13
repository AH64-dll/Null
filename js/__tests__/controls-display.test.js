import { describe, it, expect, beforeEach } from 'vitest';
import { keyLabel, refreshControlsBindings } from '../main.js';

describe('controls column shows LIVE key bindings', () => {
  beforeEach(() => {
    // create the controls rows (main.js's module-load refresh ran without
    // them and was a no-op; we refresh again after creating them)
    ['move', 'gun', 'sword', 'dash', 'blink', 'swap', 'special', 'divide', 'reel'].forEach((id) => {
      let el = document.getElementById('ctrl-' + id);
      if (!el) {
        el = document.createElement('strong');
        el.id = 'ctrl-' + id;
        document.body.appendChild(el);
      }
    });
    refreshControlsBindings();
  });

  it('shows WASD for the default movement bindings', () => {
    expect(document.getElementById('ctrl-move').textContent).toBe('W A S D');
  });

  it('shows friendly labels for mouse/special keys', () => {
    expect(document.getElementById('ctrl-gun').textContent).toBe('LMB');
    expect(document.getElementById('ctrl-sword').textContent).toBe('MMB / RMB'); // binding order is priority order
    expect(document.getElementById('ctrl-dash').textContent).toBe('SHIFT');
    expect(document.getElementById('ctrl-blink').textContent).toBe('SPACE');
    expect(document.getElementById('ctrl-swap').textContent).toBe('TAB');
  });

  it('reflects a rebound movement key immediately', () => {
    window.keyBindings.moveUp = ['arrowup'];
    refreshControlsBindings();
    expect(document.getElementById('ctrl-move').textContent).toBe('UP A S D'); // moveUp rebound to arrowup only
    window.keyBindings.moveUp = ['w', 'arrowup'];
  });

  it('keyLabel maps storage ids to display text', () => {
    expect(keyLabel(['mouse1'])).toBe('LMB');
    expect(keyLabel([' '])).toBe('SPACE');
    expect(keyLabel(['shift'])).toBe('SHIFT');
    expect(keyLabel(['q'])).toBe('Q');
    expect(keyLabel(['arrowright'])).toBe('RIGHT');
    // sweep matrix 2026-08-11: rebinding to an unmapped physical code must
    // show its LETTER, not raw 'KEYX' (the pre-fix controls column read
    // 'KEYX A S D' after a W->X rebind).
    expect(keyLabel(['keyx'])).toBe('X');
    expect(keyLabel(['keyp'])).toBe('P');
    expect(keyLabel([])).toBe('');
  });
});
