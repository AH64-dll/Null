import { state } from './state.js';
import { W, H } from './canvas.js';

// Directional kick offsets (gun recoil, sword hits, dash start). Module-local:
// not part of state.js, decay fast, and never exceed a few px.
let kickX = 0;
let kickY = 0;

// Deterministic shake phase (2026-08-11): screen shake used Math.random for
// its per-frame offsets, which silently broke seeded-run determinism ("never
// add rng to gameplay paths" — the canary guard in qa-regression.test.js).
// Two incommensurate sines sampled from a module-local clock give the same
// jittery feel with byte-identical seeded runs.
let shakeTime = 0;

export const Camera = {
  // Push the camera in `angle` direction by `amount` px (decays over ~0.1s).
  kick(amount, angle = 0) {
    kickX += Math.cos(angle) * amount;
    kickY += Math.sin(angle) * amount;
  },
  update(dt) {
    if (state.accessibilityMode) {
      state.screenShake = 0;
      state.screenShakeX = 0;
      state.screenShakeY = 0;
      state.cameraZoom = 0;
      state.flashAlpha = 0;
      state.zoomHold = 0;
      // hitstop: main.js only decrements it when the freeze applies (which
      // accessibilityMode disables), so a set value would linger forever and
      // permanently block the natural HP regen (katana-player.js reads
      // state.hitstop <= 0). Zero it here — the game update that follows may
      // re-set it, but apply()/reset() below re-zero what reaches the draw.
      state.hitstop = 0;
      kickX = 0;
      kickY = 0;
      return;
    }
    if (state.screenShake > 0) {
      shakeTime += dt;
      // pseudo-noise: two incommensurate sinusoids per axis — (0.5a+0.5b)
      // spans [-1,1], so × shake reproduces the old uniform random envelope
      // [-shake, +shake] (the first draft kept a *2 from the old formula and
      // rendered up to 2× stronger than documented — critic QACritic
      // 2026-08-11).
      const a1 = Math.sin(shakeTime * 47.3), a2 = Math.sin(shakeTime * 31.7 + 1.3);
      const b1 = Math.cos(shakeTime * 41.9), b2 = Math.cos(shakeTime * 27.3 + 0.7);
      state.screenShakeX = (a1 * 0.5 + a2 * 0.5) * state.screenShake;
      state.screenShakeY = (b1 * 0.5 + b2 * 0.5) * state.screenShake;
      state.screenShake *= Math.pow(0.85, dt * 60);
      if (state.screenShake < 0.1) state.screenShake = 0;
    } else {
      state.screenShakeX = 0;
      state.screenShakeY = 0;
    }
    kickX *= Math.pow(0.75, dt * 60);
    kickY *= Math.pow(0.75, dt * 60);
    if (Math.abs(kickX) < 0.05) kickX = 0;
    if (Math.abs(kickY) < 0.05) kickY = 0;
    if (state.cameraZoom > 0) {
      state.cameraZoom *= Math.pow(0.9, dt * 60);
      if (state.cameraZoom < 0.001) state.cameraZoom = 0;
    }
    // C1 kill-cam micro-zoom: while the hold (declared in state.js, set by
    // main.js on multi-kills) is active, keep the zoom floored at 0.18; when
    // it expires the normal decay above resumes.
    const zoomHold = state.zoomHold || 0;
    if (zoomHold > 0) {
      state.cameraZoom = Math.max(state.cameraZoom, 0.18);
      state.zoomHold = zoomHold - dt;
    }
    if (state.flashAlpha > 0) {
      state.flashAlpha *= Math.pow(0.9, dt * 60);
      if (state.flashAlpha < 0.01) state.flashAlpha = 0;
    }
  },
  apply(ctx) {
    if (state.accessibilityMode) {
      // Camera.update() zeroed these before the game update ran — but the
      // update itself re-kicks / re-zooms (sword hits, boss windups, death
      // zooms), so re-zero what the draw would otherwise translate/scale by.
      // save() keeps the paired save/restore contract with reset().
      state.screenShakeX = 0;
      state.screenShakeY = 0;
      state.cameraZoom = 0;
      kickX = 0;
      kickY = 0;
      ctx.save();
      return;
    }
    ctx.save();
    ctx.translate((state.screenShakeX || 0) + kickX, (state.screenShakeY || 0) + kickY);
    if (state.cameraZoom) {
      const cx = 500, cy = 350;
      ctx.translate(cx, cy);
      ctx.scale(1 + state.cameraZoom, 1 + state.cameraZoom);
      ctx.translate(-cx, -cy);
    }
  },
  reset(ctx) {
    // The screen-pass white flash (main.js) reads state.flashAlpha after the
    // world draw — the game update re-set it post-zero, so clamp it here too
    // (flashAlpha is a motion-reduction target, not a gameplay input).
    if (state.accessibilityMode) state.flashAlpha = 0;
    ctx.restore();
  }
};
