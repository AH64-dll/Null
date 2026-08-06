const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const W = 1000, H = 700;

if (canvas) {
  canvas.width = W;
  canvas.height = H;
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
