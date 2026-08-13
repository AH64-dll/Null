const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const W = 1000, H = 700;

// HiDPI backing store (QA audit 2026-08-11): the canvas was a fixed 1000×700
// bitmap stretched to the display, so it rendered soft on 1.5×/2× screens.
// Scale the backing store by the device pixel ratio (capped at 2 — the game
// is paper-flat; beyond 2× is imperceptible and only burns fill rate).
// main.js sets the DPR-scaled base transform every frame. In test
// environments devicePixelRatio is undefined → DPR 1 → byte-identical.
export const DPR = (typeof window !== 'undefined' && window.devicePixelRatio)
  ? Math.min(window.devicePixelRatio, 2)
  : 1;

if (canvas) {
  canvas.width = W * DPR;
  canvas.height = H * DPR;
}

// Track save/restore balance so a leaked save anywhere can never accumulate
// across frames. restore() on an empty stack is a spec no-op — safe to call.
export function wrapCtxDepth(c) {
  if (!c || c.__nzDepth !== undefined) return;
  c.__nzDepth = 0;
  if (typeof c.save === 'function') {
    const origSave = c.save;
    c.save = function() {
      c.__nzDepth = (c.__nzDepth || 0) + 1;
      return origSave.call(c);
    };
  }
  if (typeof c.restore === 'function') {
    const origRestore = c.restore;
    c.restore = function() {
      if (c.__nzDepth > 0) c.__nzDepth--;
      return origRestore.call(c);
    };
  }
}

if (ctx) wrapCtxDepth(ctx);

export function flushCtxDepth(c) {
  if (!c || !c.__nzDepth) return;
  let guard = 0;
  while (c.__nzDepth > 0 && guard++ < 100) {
    try {
      if (typeof c.restore !== 'function') {
        c.__nzDepth = 0;
        break;
      }
      c.restore();
    } catch (e) {
      c.__nzDepth = 0;
      break;
    }
  }
}

export { canvas, ctx, W, H };
