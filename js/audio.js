let audioCtx = null;

export function initAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
}

function playTone(freq, duration, type, volume) {
  try {
    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(volume || 0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch(e) {}
}

export function playSlash() { playTone(800, 0.06, 'square', 0.04); playTone(1200, 0.04, 'sawtooth', 0.02); }
export function playHit() { playTone(200, 0.1, 'square', 0.06); }
export function playKill(value) {
  const baseFreq = 400 + Math.min((value || 0) * 2, 800);
  playTone(baseFreq, 0.08, 'square', 0.05);
  setTimeout(() => playTone(baseFreq * 1.5, 0.1, 'sine', 0.04), 50);
}
export function playDash() { playTone(300, 0.15, 'sawtooth', 0.03); playTone(150, 0.2, 'sine', 0.02); }
export function playMilestone() { playTone(523, 0.12, 'sine', 0.06); setTimeout(() => playTone(659, 0.12, 'sine', 0.06), 100); setTimeout(() => playTone(784, 0.2, 'sine', 0.06), 200); }
export function playBossAppear() { playTone(110, 0.3, 'sawtooth', 0.08); setTimeout(() => playTone(220, 0.3, 'sawtooth', 0.06), 150); setTimeout(() => playTone(440, 0.4, 'sine', 0.05), 300); }
export function playWave() { playTone(440, 0.1, 'sine', 0.04); setTimeout(() => playTone(660, 0.15, 'sine', 0.04), 80); }
export function playOperatorAdd() { playTone(800, 0.06, 'sine', 0.04); setTimeout(() => playTone(1000, 0.04, 'sine', 0.02), 30); }
export function playOperatorSub() { playTone(200, 0.1, 'sawtooth', 0.05); }
export function playOperatorMul() { playTone(400, 0.08, 'triangle', 0.04); setTimeout(() => playTone(600, 0.06, 'triangle', 0.03), 40); }
export function playOperatorDiv() { playTone(300, 0.06, 'square', 0.05); setTimeout(() => playTone(150, 0.08, 'sawtooth', 0.03), 30); }
export function playGun() { playTone(950, 0.04, 'sawtooth', 0.04); playTone(450, 0.05, 'square', 0.03); }
export function playPerfectDodge() { playTone(1200, 0.2, 'sine', 0.08); setTimeout(() => playTone(600, 0.3, 'sine', 0.06), 80); }
export function playOperatorEq() { playTone(600, 0.08, 'sine', 0.05); setTimeout(() => playTone(900, 0.06, 'square', 0.03), 40); }
export function playCounter() { playTone(150, 0.25, 'sawtooth', 0.09); setTimeout(() => playTone(880, 0.15, 'square', 0.07), 50); }

