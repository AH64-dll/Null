import { readFileSync } from 'fs';
import { describe, it, expect } from 'vitest';

function strictCtx() {
  const state = {};
  const fail = (msg) => { throw new Error('CANVAS: ' + msg); };
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop !== 'string') return undefined;
      if (prop in t) return t[prop];
      switch (prop) {
        case 'arc': return (x, y, r) => { if (typeof r !== 'number' || r < 0) fail('arc negative/NaN radius ' + r); return state.arcs = (state.arcs||0)+1; };
        case 'ellipse': return (x, y, rx, ry) => { if (rx < 0 || ry < 0) fail('ellipse negative radius'); };
        case 'setLineDash': return (d) => { if (Array.isArray(d) && d.some(v => typeof v !== 'number' || v < 0)) fail('setLineDash negative ' + JSON.stringify(d)); };
        case 'drawImage': return (...a) => { if (a[0] == null) fail('drawImage null source'); };
        case 'fillText': return (t2) => { if (typeof t2 === 'symbol') fail('fillText symbol'); };
        case 'measureText': return (t2) => ({ width: String(t2).length * 7 });
        case 'createRadialGradient': case 'createLinearGradient': return () => ({ addColorStop() {} });
        case 'getImageData': return () => ({ data: new Uint8ClampedArray(4) });
        case 'createPattern': return () => null;
        case 'canvas': return { width: 1000, height: 700 };
        default: return () => {};
      }
    },
    set(t, prop, v) { t[prop] = v; return true; },
  });
}

describe('bundle smoke: full matrix (chars x waves x events x music)', () => {
  it('runs every character through waves 1-9 with events + music, no frame errors', () => {
    const mode = 'async';
      const errors = [];
      const origError = console.error;
      console.error = (...a) => { errors.push(a.map((x) => (x && x.stack) || String(x)).join(' ')); };

      let html = readFileSync(process.cwd() + '/index.html', 'utf8');
      html = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
      document.body.innerHTML = html;
      const canvas = document.getElementById('gameCanvas');
      if (canvas) canvas.getContext = () => strictCtx();

      // Audio element stub matching the browser contract; 'sync-throw' mode
      // makes play() throw synchronously (a real browser edge case).
      globalThis.Audio = class {
        constructor() { this.volume = 0; this.currentTime = 0; this.loop = false; this.paused = true; this.preload = ''; }
        play() { if (mode === 'sync-throw') throw new Error('NotAllowedError: play() denied'); this.paused = false; return Promise.resolve(); }
        pause() { this.paused = true; }
      };

      let rafQueue = [];
      globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };

      const bundle = readFileSync(process.cwd() + '/js/game.js', 'utf8');
      // 2026-08-07 (game-improvement): evaluate through window.eval, not the
      // module-scope eval — the bundle is a classic script in the browser,
      // where top-level function declarations attach to window. Module-scope
      // eval kept them off window, so the W6FX=window fallback (the
      // 2026-08-06 'w6fx is not defined' crash fix) was never exercised.
      window.eval(bundle + '\n;window.__dbg = { initGame, startWave, endWave, startMusic, state, CHARACTERS };');
      const { initGame, startWave, endWave, startMusic, state, CHARACTERS } = window.__dbg;
      // Regression assertion for the w6fx class of bug: the classic-script
      // window resolution must expose the W6 primitives.
      expect(typeof window.CommitFlash).toBe('function');
      expect(typeof window.RunningSum).toBe('function');
      expect(typeof window.WhiteoutWipe).toBe('function');
      expect(typeof window.PrimeFactorBurst).toBe('function');

      const events = ['fibonacci', 'limit', 'zeroHour', 'goldenRatio', null];
      const chars = Object.keys(CHARACTERS);
      let frames = 0;
      outer:
      for (const ch of chars) {
        for (const ev of events) {
          document.body.innerHTML = html;
          if (canvas) canvas.getContext = () => strictCtx();
          initGame();
          state.selectedChar = ch;
          state.gameRunning = true;
          state.gameOver = false;
          state.player.x = 500; state.player.y = 350;
          startMusic(); // activates the wave-8 music crossfade path
          for (let wave = 1; wave <= 9; wave++) {
            startWave();
            if (ev && wave >= 8) state.eventType = ev;
            state.spawnTimer = 0.01;
            for (let f = 0; f < 120 && errors.length === 0; f++) {
              const cb = rafQueue.shift();
              if (!cb) break;
              cb(frames++ * 16);
              if (f === 30) state.player.swingSword(0);
              if (f === 60) state.player.shootPistol(1.2);
              window.mouseX = 200 + (frames % 500); window.mouseY = 150 + (frames % 400);
            }
            if (errors.length > 0) break;
            endWave();
          }
          if (errors.length > 0) break outer;
        }
      }
      console.error = origError;
      if (errors.length) {
        console.log(`MATRIX CRASH [${mode}]:`, errors.length, 'errors');
        console.log(errors[0].slice(0, 1200));
      } else {
        console.log(`matrix [${mode}]: clean`);
      }
      expect(errors.length).toBe(0);
  });
});
