import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { KatanaPlayer } from '../katana-player.js';
import { Player } from '../player.js';
import { Enemy } from '../enemy.js';
import { state } from '../state.js';
import { DEFAULT_KEYS, KEY_LABELS } from '../../data/keys.js';

// BLINK (SPACE) — 2026-08-06: replaces the removed Z-hop jump. Instant
// teleport toward the held movement direction (else the aim), clamped to the
// arena; fail-fast clamp penalty cooldown; i-frames; no collision; buffered
// while another action is active. All assertions are pure position/timer
// math — deterministic, no rng.

function resetState() {
  state.player = null;
  state.enemies = [];
  state.particles = [];
  state.floatingTexts = [];
  state.pickups = [];
  state.projectiles = [];
  state.gameOver = false;
  state.gameTime = 0;
  state.hitstop = 0;
  window.keys = {};
  window.keyBindings = null;
  window.mouseX = 500;
  window.mouseY = 350;
}

function freshPlayer() {
  const p = new Player('0');
  p.x = 500;
  p.y = 350;
  p.invincible = 0;
  state.player = p;
  return p;
}

describe('blink: teleport toward aim', () => {
  beforeEach(resetState);

  it('teleports exactly BLINK_RANGE toward the aim angle, instantly', () => {
    const p = freshPlayer();
    expect(p.blink(0)).toBe(true);
    // instant: position is set at call time, no waiting on the cast
    expect(p.x).toBe(500 + KatanaPlayer.BLINK_RANGE);
    expect(p.y).toBe(350);
    // visual cast telegraph state is recorded for draw()
    expect(p.blinkCast).toBe(KatanaPlayer.BLINK_CAST);
    expect(p.blinkOrigin).toEqual({ x: 500, y: 350 });
    expect(p.blinkDest).toEqual({ x: 500 + KatanaPlayer.BLINK_RANGE, y: 350 });
  });

  it('teleports along a diagonal aim', () => {
    const p = freshPlayer();
    p.blink(Math.PI / 4);
    const d = Math.hypot(p.x - 500, p.y - 350);
    expect(d).toBeCloseTo(KatanaPlayer.BLINK_RANGE, 5);
    expect(p.x).toBeCloseTo(500 + KatanaPlayer.BLINK_RANGE * Math.SQRT1_2, 5);
    expect(p.y).toBeCloseTo(350 + KatanaPlayer.BLINK_RANGE * Math.SQRT1_2, 5);
  });
});

describe('blink: movement-direction preference', () => {
  beforeEach(resetState);

  it('a held movement key wins over the aim (Dead Cells precedent)', () => {
    const p = freshPlayer();
    window.keys = { w: true }; // aim is east (angle 0), movement is up
    p.blink(0);
    expect(p.x).toBe(500);
    expect(p.y).toBe(350 - KatanaPlayer.BLINK_RANGE);
  });

  it('rebound movement keys still steer the blink', () => {
    const p = freshPlayer();
    window.keyBindings = { moveUp: ['i'], moveDown: ['s'], moveLeft: ['a'], moveRight: ['d'] };
    window.keys = { i: true };
    p.blink(0);
    expect(p.y).toBe(350 - KatanaPlayer.BLINK_RANGE);
    expect(p.x).toBe(500);
  });

  it('no movement keys held falls back to the aim', () => {
    const p = freshPlayer();
    p.blink(Math.PI / 2); // aim straight down
    expect(p.x).toBe(500);
    expect(p.y).toBe(350 + KatanaPlayer.BLINK_RANGE);
  });
});

describe('blink: i-frames and cooldown', () => {
  beforeEach(resetState);

  it('grants exactly BLINK_IFRAME of invincibility', () => {
    const p = freshPlayer();
    p.blink(0);
    expect(p.invincible).toBe(KatanaPlayer.BLINK_IFRAME);
  });

  it('BLINK_CD (2.2s) blocks a second blink, then allows one', () => {
    const p = freshPlayer();
    expect(p.blink(0)).toBe(true);
    expect(p.blinkCooldown).toBe(KatanaPlayer.BLINK_CD);
    // blocked right away (cast telegraph still up) and after it settles
    expect(p.blink(0)).toBe(false);
    p.update(0.11);
    expect(p.blinkCast).toBe(0);
    expect(p.blink(0)).toBe(false); // still on cooldown
    p.update(KatanaPlayer.BLINK_CD);
    expect(p.blinkCooldown).toBe(0);
    expect(p.blink(0)).toBe(true);
  });
});

describe('blink: fail-fast out-of-bounds clamp', () => {
  beforeEach(resetState);

  it('aiming at the east wall clamps the destination and sets the 0.5s fail cd', () => {
    const p = freshPlayer();
    p.x = 900;
    p.blink(0); // raw dest 900+230=1130 > 980 → clamped
    expect(p.x).toBe(1000 - p.size / 2); // clamped to the arena edge
    expect(p.blinkCooldown).toBe(KatanaPlayer.BLINK_FAIL_CD);
  });

  it('aiming at the north wall clamps and applies the fail cd too', () => {
    const p = freshPlayer();
    p.y = 40;
    p.blink(-Math.PI / 2); // raw dest 40-230=-190 < 20 → clamped
    expect(p.y).toBe(p.size / 2);
    expect(p.blinkCooldown).toBe(KatanaPlayer.BLINK_FAIL_CD);
  });

  it('a clamped fail blink still grants i-frames and still moves', () => {
    const p = freshPlayer();
    p.x = 900;
    p.blink(0);
    expect(p.invincible).toBe(KatanaPlayer.BLINK_IFRAME);
    expect(p.x).toBe(1000 - p.size / 2);
  });
});

describe('blink: passes through enemies', () => {
  beforeEach(resetState);

  it('an enemy between start and destination is not blocked or damaged', () => {
    const p = freshPlayer();
    const e = new Enemy(10, 615, 350, 'normal'); // exactly on the path
    state.enemies = [e];
    const hp0 = e.hp;
    p.blink(0);
    expect(p.x).toBe(500 + KatanaPlayer.BLINK_RANGE);
    expect(e.x).toBe(615);
    expect(e.y).toBe(350);
    expect(e.hp).toBe(hp0);
    expect(e.dead).toBeFalsy();
  });
});

describe('blink: buffered during another action', () => {
  beforeEach(resetState);

  it('SPACE during a sword swing queues the blink for action end', () => {
    const p = freshPlayer();
    p.swingSword(0);
    expect(p.attackDuration).toBeGreaterThan(0);
    expect(p.blink(0)).toBe(true); // accepted — queued, not executed
    expect(p.bufferedBlink).toBe(true);
    expect(p.x).toBe(500); // no teleport while the action is active
    p.update(0.05);
    expect(p.x).toBe(500);
    // swing (0.26s) and step lock (0.5s) both clear → the blink executes
    p.update(0.6);
    expect(p.bufferedBlink).toBe(false);
    expect(p.x).toBe(500 + KatanaPlayer.BLINK_RANGE);
    expect(p.blinkCooldown).toBe(KatanaPlayer.BLINK_CD);
  });

  it('SPACE during a dash queues the blink for dash end', () => {
    const p = freshPlayer();
    p.dash();
    expect(p.dashTimer).toBeGreaterThan(0);
    expect(p.blink(0)).toBe(true);
    expect(p.bufferedBlink).toBe(true);
    p.update(KatanaPlayer.DASH_TIME);
    p.update(0.02); // dashing clears one frame after the timer
    expect(p.bufferedBlink).toBe(false);
    expect(p.blinkCooldown).toBe(KatanaPlayer.BLINK_CD);
  });

  it('blink on cooldown does not buffer', () => {
    const p = freshPlayer();
    p.blink(0);
    p.blinkCooldown = 0.5;
    p.attackDuration = 0.3;
    expect(p.blink(0)).toBe(false);
    expect(p.bufferedBlink).toBe(false);
  });
});

describe('blink: jump is fully removed', () => {
  beforeEach(resetState);

  it('the player has no z/vz/jumping fields and no jump method', () => {
    const p = freshPlayer();
    expect(p.z).toBeUndefined();
    expect(p.vz).toBeUndefined();
    expect(p.jumping).toBeUndefined();
    expect('z' in p).toBe(false);
    expect('vz' in p).toBe(false);
    expect('jumping' in p).toBe(false);
    expect(p.jump).toBeUndefined();
  });

  it('DEFAULT_KEYS and KEY_LABELS have no jump binding, only blink', () => {
    expect(DEFAULT_KEYS.jump).toBeUndefined();
    expect(DEFAULT_KEYS.blink).toEqual([' ']);
    expect(KEY_LABELS.jump).toBeUndefined();
    expect(KEY_LABELS.blink).toBe('Blink (Teleport)');
  });

  it('index.html controls screen no longer mentions Jump', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html.includes('Jump')).toBe(false);
    expect(html.includes('Blink (Teleport)')).toBe(true);
  });
});
