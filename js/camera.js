import { state } from './state.js';
import { W, H } from './canvas.js';

export const Camera = {
  update(dt) {
    if (state.accessibilityMode) {
      state.screenShake = 0;
      state.cameraZoom = 0;
      state.flashAlpha = 0;
      return;
    }
    if (state.screenShake > 0) {
      state.screenShakeX = (Math.random() - 0.5) * state.screenShake * 2;
      state.screenShakeY = (Math.random() - 0.5) * state.screenShake * 2;
      state.screenShake *= 0.85;
      if (state.screenShake < 0.1) state.screenShake = 0;
    } else {
      state.screenShakeX = 0;
      state.screenShakeY = 0;
    }
    if (state.cameraZoom > 0) {
      state.cameraZoom *= 0.9;
      if (state.cameraZoom < 0.001) state.cameraZoom = 0;
    }
    if (state.flashAlpha > 0) {
      state.flashAlpha *= 0.9;
      if (state.flashAlpha < 0.01) state.flashAlpha = 0;
    }
  },
  apply(ctx) {
    ctx.save();
    ctx.translate(state.screenShakeX || 0, state.screenShakeY || 0);
    if (state.cameraZoom) {
      const cx = 500, cy = 350;
      ctx.translate(cx, cy);
      ctx.scale(1 + state.cameraZoom, 1 + state.cameraZoom);
      ctx.translate(-cx, -cy);
    }
    if (state.flashAlpha > 0) {
      ctx.fillStyle = `rgba(255,255,255,${state.flashAlpha})`;
      ctx.fillRect(0, 0, W, H);
    }
  },
  reset(ctx) {
    ctx.restore();
  }
};
