const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const W = 1000, H = 700;

if (canvas) {
  canvas.width = W;
  canvas.height = H;
}

export { canvas, ctx, W, H };
