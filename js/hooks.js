// hooks.js — synchronous event bus (Task E, Wave 0 foundation).
//
// PURPOSE
//   A minimal, pure, synchronous pub/sub for gameplay events. Systems that
//   want to react to events (audio staircases, camera FX, UI, analytics)
//   subscribe with on(); gameplay code emits with emit(). Emitting into an
//   event with no listeners is a no-op, so emit calls are safe anywhere.
//
// CONTRACT
//   - Synchronous: listeners run immediately, in subscription order, on the
//     frame that emits. No scheduling, no queueing, no async.
//   - Pure: no RNG, no Date.now(), no state import. Emitting never changes
//     simulation results, so seeded playthroughs stay deterministic.
//   - Listener exceptions propagate to the emitter (nothing is swallowed).
//   - off() only removes the exact function reference (identity match).
//   - Subscribing the same fn twice registers it twice (two emits per event);
//     call off() with the same reference to remove one registration.
//
// EVENTS (splice points: Task B enemy.js/boss.js/wave.js, Task E main.js)
//   kill(enemy)      — an Enemy died (enemy.js die()).
//   hit(enemy, dmg)  — an Enemy took damage (enemy.js takeDamage).
//   bossDefeat(boss) — a Boss was defeated (boss.js die()).
//   waveStart(wave)  — a wave began (wave.js startWave).
//   waveClear(wave)  — a wave was cleared (wave.js endWave / wave clear path).
//   pickup(pickup)   — a Pickup was collected (main.js pickup filter).
//   finisherKill({ enemy, dmg }) — an Enemy was killed by the katana step-3
//                     finisher swing (katana-player.js kill block). W6 Task C.
//
// USAGE
//   import { hooks } from './hooks.js';
//   hooks.on('kill', e => { /* ... */ });
//   hooks.emit('kill', e);
export const hooks = {
  _l: {},
  on(event, fn) { (this._l[event] ||= []).push(fn); },
  off(event, fn) { const a = this._l[event]; if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
  emit(event, ...args) { for (const fn of this._l[event] || []) fn(...args); },
};
