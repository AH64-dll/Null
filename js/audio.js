let audioCtx = null;
const activeVoices = [];
const MAX_VOICES = 16;
import { state } from './state.js';

export function initAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

function playTone(freq, duration, type, volume) {
  try {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    while (activeVoices.length >= MAX_VOICES) {
      const oldest = activeVoices.shift();
      try {
        oldest.oscillator.disconnect();
        oldest.gain.disconnect();
      } catch (e) { /* already disconnected */ }
    }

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

    const entry = { oscillator: osc, gain };
    activeVoices.push(entry);

    osc.onended = () => {
      const idx = activeVoices.indexOf(entry);
      if (idx >= 0) activeVoices.splice(idx, 1);
    };
  } catch(e) {}
}

export function playSlash() { playTone(800, 0.06, 'square', 0.04); playTone(1200, 0.04, 'sawtooth', 0.02); }
export function playHit() { playTone(200, 0.1, 'square', 0.06); }
export function playKill(value) {
  const comboBoost = state ? Math.min((state.combo || 0) * 0.02, 0.5) : 0;
  const baseFreq = 400 + Math.min((value || 0) * 2, 800) + comboBoost * 200;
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

export function playWaveComplete() {
  playTone(523, 0.1, 'sine', 0.05);
  setTimeout(() => playTone(659, 0.1, 'sine', 0.05), 100);
  setTimeout(() => playTone(784, 0.15, 'sine', 0.06), 200);
  setTimeout(() => playTone(1047, 0.25, 'sine', 0.04), 300);
}

export function playHeartbeat() {
  playTone(50, 0.15, 'sine', 0.12);
  setTimeout(() => playTone(45, 0.12, 'sine', 0.08), 180);
}

export function playHitConfirm(weight = 1) {
  const freq = 200 - weight * 50;
  playTone(freq, 0.08, 'square', 0.08 * weight);
  playTone(freq * 0.5, 0.06, 'sine', 0.04 * weight);
}

export function playBlock() {
  playTone(800, 0.05, 'square', 0.06);
  playTone(600, 0.08, 'sawtooth', 0.03);
}

export function playExplosion() {
  playTone(80, 0.3, 'sawtooth', 0.15);
  playTone(40, 0.5, 'sine', 0.1);
}

export function playBossPhaseStinger() {
  playTone(440, 0.15, 'square', 0.1);
  setTimeout(() => playTone(880, 0.2, 'square', 0.12), 150);
  setTimeout(() => playTone(1320, 0.3, 'square', 0.08), 300);
}

export function playCounterStinger() {
  playTone(1200, 0.05, 'square', 0.12);
  playTone(800, 0.08, 'sawtooth', 0.08);
  playTone(1600, 0.1, 'sine', 0.06);
}

// ── Background music system ──
const MUSIC = {
  track1: null,
  track2: null,
  activeTrack: 0,
  volume: 0.25,
  crossfading: false,
  crossfadeProgress: 0,
  crossfadeFrom: 0,
  crossfadeTo: 0,
  crossfadeDur: 2.0,
};

export function initMusic() {
  if (MUSIC.track1) return;
  MUSIC.track1 = new Audio('music/Vector Bloom.mp3');
  MUSIC.track2 = new Audio('music/Vector Bloom(1).mp3');
  MUSIC.track1.loop = true;
  MUSIC.track2.loop = true;
  MUSIC.track1.volume = 0;
  MUSIC.track2.volume = 0;
  MUSIC.track1.preload = 'auto';
  MUSIC.track2.preload = 'auto';
}

export function startMusic() {
  initMusic();
  MUSIC.activeTrack = 1;
  MUSIC.track1.volume = MUSIC.volume;
  MUSIC.track2.volume = 0;
  MUSIC.track2.pause();
  MUSIC.track2.currentTime = 0;
  MUSIC.track1.currentTime = 0;
  MUSIC.track1.play().catch(() => {});
}

export function stopMusic() {
  if (MUSIC.track1) { MUSIC.track1.pause(); MUSIC.track1.currentTime = 0; MUSIC.track1.volume = 0; }
  if (MUSIC.track2) { MUSIC.track2.pause(); MUSIC.track2.currentTime = 0; MUSIC.track2.volume = 0; }
  MUSIC.activeTrack = 0;
  MUSIC.crossfading = false;
}

export function updateMusic(dt, wave, bossActive) {
  if (!MUSIC.track1) return;

  // Determine desired track:
  //   track 1 for waves 1-7, track 2 for waves 8+
  //   boss fights: placeholder — keeps current track (swap in boss track later)
  let desired;
  if (bossActive) {
    desired = MUSIC.activeTrack || 1;
  } else {
    desired = wave >= 8 ? 2 : 1;
  }

  // Begin crossfade if desired track differs
  if (desired !== MUSIC.activeTrack && !MUSIC.crossfading && MUSIC.activeTrack !== 0) {
    MUSIC.crossfading = true;
    MUSIC.crossfadeProgress = 0;
    MUSIC.crossfadeFrom = MUSIC.activeTrack;
    MUSIC.crossfadeTo = desired;
    MUSIC.crossfadeDur = 2.0;

    const toEl = desired === 1 ? MUSIC.track1 : MUSIC.track2;
    toEl.volume = 0;
    toEl.currentTime = 0;
    toEl.play().catch(() => {});
  }

  // Ramp volumes during crossfade
  if (MUSIC.crossfading) {
    MUSIC.crossfadeProgress += dt;
    const t = Math.min(MUSIC.crossfadeProgress / MUSIC.crossfadeDur, 1);
    const fromEl = MUSIC.crossfadeFrom === 1 ? MUSIC.track1 : MUSIC.track2;
    const toEl = MUSIC.crossfadeTo === 1 ? MUSIC.track1 : MUSIC.track2;
    fromEl.volume = MUSIC.volume * (1 - t);
    toEl.volume = MUSIC.volume * t;
    if (t >= 1) {
      fromEl.pause();
      fromEl.currentTime = 0;
      fromEl.volume = 0;
      MUSIC.activeTrack = MUSIC.crossfadeTo;
      MUSIC.crossfading = false;
    }
  }
  // Ensure the active track is playing at correct volume if not crossfading
  else if (MUSIC.activeTrack !== 0) {
    const activeEl = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
    if (activeEl.paused) activeEl.play().catch(() => {});
  }
}

export function setMusicVolume(v) {
  MUSIC.volume = v;
  if (!MUSIC.crossfading && MUSIC.activeTrack !== 0) {
    const el = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
    if (el) el.volume = v;
  }
}

