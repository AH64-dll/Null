let audioCtx = null;
let masterGain = null;
let audioSuspended = false;
const activeVoices = [];
const MAX_VOICES = 16;
import { state } from './state.js';

// Master volume (0..1), persisted under 'nz_volume'. Applies to all SFX
// (through masterGain) and scales the music tracks. Loaded lazily + guarded
// so privacy-mode localStorage never crashes the start path.
let masterVolume = 1;
let _volumeLoaded = false;

export function getMasterVolume() {
  if (!_volumeLoaded) {
    _volumeLoaded = true;
    try {
      const v = parseFloat(localStorage.getItem('nz_volume'));
      if (Number.isFinite(v)) masterVolume = Math.max(0, Math.min(1, v));
    } catch (e) { /* privacy mode */ }
  }
  return masterVolume;
}

export function setMasterVolume(v) {
  masterVolume = Math.max(0, Math.min(1, v));
  try { localStorage.setItem('nz_volume', String(masterVolume)); } catch (e) { /* noop */ }
  if (masterGain) masterGain.gain.value = masterVolume;
  if (MUSIC.track1 && !MUSIC.crossfading && MUSIC.activeTrack !== 0) {
    const el = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
    if (el) el.volume = musicGain();
  }
}

function musicGain() {
  return MUSIC.volume * masterVolume;
}

export function initAudio() {
  getMasterVolume();
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx && audioCtx.createGain) {
        masterGain = audioCtx.createGain();
        masterGain.gain.value = masterVolume;
        if (audioCtx.destination) masterGain.connect(audioCtx.destination);
      }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    audioSuspended = false;
  } catch (e) {
    audioCtx = null;
    masterGain = null;
    audioSuspended = true;
  }
}

export function suspendAudio() {
  audioSuspended = true;
  try {
    if (audioCtx && audioCtx.state === 'running') audioCtx.suspend();
  } catch (e) { /* noop */ }
  try {
    if (MUSIC.track1) MUSIC.track1.pause();
    if (MUSIC.track2) MUSIC.track2.pause();
  } catch (e) { /* noop */ }
}

export function resumeAudio() {
  audioSuspended = false;
  try {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* noop */ }
  try {
    if (MUSIC.activeTrack !== 0) {
      const el = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
      if (el) el.play().catch(() => {});
    }
  } catch (e) { /* noop */ }
}

function playTone(freq, duration, type, volume) {
  try {
    if (audioSuspended) return;
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();

    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(volume || 0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(masterGain || audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
    registerVoice(osc, gain);
  } catch(e) {}
}

// Register a voice with the shared pool: evicts the oldest voice at capacity
// and removes the entry from the pool when the oscillator ends.
function registerVoice(osc, gain) {
  while (activeVoices.length >= MAX_VOICES) {
    const oldest = activeVoices.shift();
    try {
      oldest.oscillator.disconnect();
      oldest.gain.disconnect();
    } catch (e) { /* already disconnected */ }
  }
  const entry = { oscillator: osc, gain };
  activeVoices.push(entry);
  osc.onended = () => {
    const idx = activeVoices.indexOf(entry);
    if (idx >= 0) activeVoices.splice(idx, 1);
  };
}

export function playSlash() { playTone(800, 0.06, 'square', 0.04); playTone(1200, 0.04, 'sawtooth', 0.02); }
export function playHit() { playTone(200, 0.1, 'square', 0.06); }
export function playKill(value) {
  const combo = state ? (state.combo || 0) : 0;
  const comboBoost = Math.min(combo * 0.02, 0.5);
  const baseFreq = 400 + Math.min((value || 0) * 2, 800) + comboBoost * 200;
  // S2 combo staircase: pitch climbs a whole step (2 semitones) per 5 combo,
  // applied multiplicatively so the existing value/comboBoost character is
  // preserved (combo 0 is byte-identical to the old formula).
  const semitone = Math.floor(combo / 5) * 2;
  const freq = baseFreq * Math.pow(2, semitone / 12);
  playTone(freq, 0.08, 'square', 0.05);
  setTimeout(() => playTone(freq * 1.5, 0.1, 'sine', 0.04), 50);
  // Milestone fanfare. playKill fires BEFORE the caller's state.combo++ (enemy
  // die → playKill, then combo++), so the milestone check uses combo + 1 — the
  // streak this kill produces. The sounded-set re-arms when the streak resets.
  if (state) celebrateComboMilestone(combo + 1);
  // Combo about to expire: a kill that barely saved the streak gets the wobble.
  if (state && state.combo > 0 && state.comboTimer < 0.25) playWobble();
}

// ── S2 combo milestones (10 / 25 / 50): 3-note C4-E4-G4 arpeggio, ~0.3s,
// scheduled like playWaveComplete. Sounds once per streak; the streak reset
// (state.combo back to 0) re-arms it. Does NOT touch state.comboMilestones —
// main.js owns the milestone rewards and would skip them if audio marked the
// set first.
const COMBO_MILESTONES = [10, 25, 50];
const _comboMilestonesSounded = new Set();
function celebrateComboMilestone(combo) {
  if ((state.combo || 0) === 0) _comboMilestonesSounded.clear();
  for (const m of COMBO_MILESTONES) {
    if (combo >= m && !_comboMilestonesSounded.has(m)) {
      _comboMilestonesSounded.add(m);
      playTone(261.63, 0.1, 'sine', 0.07);                 // C4
      setTimeout(() => playTone(329.63, 0.1, 'sine', 0.07), 100); // E4
      setTimeout(() => playTone(392.0, 0.15, 'sine', 0.07), 200); // G4
      break;
    }
  }
}

// Descending 150Hz wobble: carrier sweeps 150→90Hz over 0.2s while a second
// sine oscillator AMs the gain at 2Hz (peak ~0.04). Silent while suspended.
function playWobble() {
  try {
    if (audioSuspended) return;
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    initAudio();
    const now = audioCtx.currentTime;
    const carrier = audioCtx.createOscillator();
    const carrierGain = audioCtx.createGain();
    const am = audioCtx.createOscillator();
    const amGain = audioCtx.createGain();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(150, now);
    if (typeof carrier.frequency.exponentialRampToValueAtTime === 'function') {
      carrier.frequency.exponentialRampToValueAtTime(90, now + 0.2);
    } else {
      carrier.frequency.setValueAtTime(90, now + 0.2);
    }
    carrierGain.gain.setValueAtTime(0.02, now);
    carrierGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    am.type = 'sine';
    am.frequency.setValueAtTime(2, now);
    amGain.gain.setValueAtTime(0.02, now);
    carrier.connect(carrierGain);
    am.connect(amGain);
    amGain.connect(carrierGain.gain);
    carrierGain.connect(masterGain || audioCtx.destination);
    carrier.start(now);
    am.start(now);
    carrier.stop(now + 0.2);
    am.stop(now + 0.2);
    registerVoice(carrier, carrierGain);
    registerVoice(am, amGain);
  } catch (e) {}
}

export function playDash() { playTone(300, 0.15, 'sawtooth', 0.03); playTone(150, 0.2, 'sine', 0.02); }
export function playBossAppear() { playTone(110, 0.3, 'sawtooth', 0.08); setTimeout(() => playTone(220, 0.3, 'sawtooth', 0.06), 150); setTimeout(() => playTone(440, 0.4, 'sine', 0.05), 300); }
export function playWave() { playTone(440, 0.1, 'sine', 0.04); setTimeout(() => playTone(660, 0.15, 'sine', 0.04), 80); }
export function playGun() { playTone(950, 0.04, 'sawtooth', 0.04); playTone(450, 0.05, 'square', 0.03); }
export function playPerfectDodge() { playTone(1200, 0.2, 'sine', 0.08); setTimeout(() => playTone(600, 0.3, 'sine', 0.06), 80); }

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

// ── Task D: missing SFX (hurt / blink / pickup / powerup / death) ──
export function playHurt() {
  playTone(150, 0.12, 'sawtooth', 0.1);
  playTone(95, 0.18, 'square', 0.06);
}
export function playBlink() {
  // quick whoosh: two descending tones — the second is delayed ~80ms so the
  // arrival lands after the cast telegraph (same playTone style as playJump).
  playTone(700, 0.08, 'sine', 0.04);
  setTimeout(() => playTone(350, 0.06, 'sine', 0.03), 80);
}
export function playPickup() {
  playTone(660, 0.06, 'sine', 0.05);
  setTimeout(() => playTone(880, 0.09, 'sine', 0.04), 60);
}
export function playPowerup() {
  playTone(523, 0.08, 'sine', 0.06);
  setTimeout(() => playTone(659, 0.08, 'sine', 0.06), 80);
  setTimeout(() => playTone(784, 0.12, 'sine', 0.06), 160);
}
export function playDeath() {
  playTone(220, 0.25, 'sawtooth', 0.12);
  setTimeout(() => playTone(110, 0.5, 'sine', 0.12), 150);
  setTimeout(() => playTone(55, 0.8, 'sine', 0.1), 350);
}

// ── W2 expansion SFX (Task D) ──
// Single-oscillator frequency sweep with the same pooled/suspended/master-
// volume handling as playTone: early-return while suspended, resume a
// suspended context, route through masterGain, register with the voice pool.
// Falls back to a flat `to` tone when the context lacks
// exponentialRampToValueAtTime (test mocks) instead of crashing.
function playSweep(from, to, duration, type, volume) {
  try {
    if (audioSuspended) return;
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    initAudio();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(from, now);
    if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
      osc.frequency.exponentialRampToValueAtTime(to, now + duration);
    } else {
      osc.frequency.setValueAtTime(to, now + duration);
    }
    gain.gain.setValueAtTime(volume || 0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(masterGain || audioCtx.destination);
    osc.start();
    osc.stop(now + duration);
    registerVoice(osc, gain);
  } catch (e) { /* noop */ }
}

// W1 "!" Factorial Burst: windup rising sweep (~0.3s, matching the 0.35s
// windup). The burst impact itself reuses playExplosion() at fire time — no
// dedicated burst tone, so the explosion reads as the payoff. Silent while
// audio is suspended.
export function playSpecial() {
  playSweep(120, 440, 0.3, 'sawtooth', 0.05);
}

// W2 "÷" Divide & Conquer throw: short descending blip.

// ── 2026-08-07 (game-improvement): per-stance signature SFX ──────────────
// Each operator stance now has its own fire tone instead of the shared
// playGun, so the six stances READ as six different weapons.

// ADD (+) — beam: crisp single report, bright fundamental.
export function playStanceAdd() { playTone(880, 0.05, 'square', 0.045); playTone(1320, 0.03, 'sine', 0.03); }

// MULTIPLY (×) — 5-missile volley: quick rising chirp (volley feel).
export function playStanceMultiply() { playTone(700, 0.04, 'sawtooth', 0.035); playTone(1050, 0.06, 'sine', 0.03); }

// SUBTRACT (−) — lifedrain pellets: hollow, slightly descending.
export function playStanceSubtract() { playTone(520, 0.07, 'triangle', 0.04); playTone(390, 0.09, 'sine', 0.03); }

// ROOT (√) — black hole: deep low thump + long dark swell.
export function playStanceRoot() { playTone(140, 0.22, 'sine', 0.06); playTone(70, 0.35, 'triangle', 0.04); }

// EQUALS (=) — parry bolt: bright ring, slightly delayed shimmer.
export function playStanceEquals() { playTone(980, 0.06, 'square', 0.04); setTimeout(() => playTone(1470, 0.08, 'sine', 0.025), 60); }

export function playDivide() {
  playSweep(600, 240, 0.1, 'sine', 0.05);
}

// Generic pickup tone for the 9 expansion powerups (distinct from
// playPickup's 2-note value pickup and playPowerup's 3-note buff arpeggio).
export function playPowerupPickup() {
  playTone(660, 0.06, 'triangle', 0.05);
  setTimeout(() => playTone(990, 0.1, 'triangle', 0.045), 60);
}

// ── W3 event-wave stingers (Task D) ──
// playEventStart: rising fanfare when an event wave begins — a G3→G5 sweep
// with a G4→D6 echo 150ms later (~0.45s total, deliberately brighter than the
// W2 playSpecial windup). Built on playSweep, so it inherits the voice-pool /
// suspend / master-volume handling of every other SFX.
export function playEventStart() {
  playSweep(196, 784, 0.4, 'sine', 0.05);
  setTimeout(() => playSweep(392, 1175, 0.3, 'sine', 0.05), 150);
}

// playEventEnd: soft closing tone when the event wave clears — a gentle
// A4→E4 pair, quiet and short so it reads as closure, not fanfare.
export function playEventEnd() {
  playTone(440, 0.25, 'sine', 0.04);
  setTimeout(() => playTone(330, 0.3, 'sine', 0.03), 120);
}

// ── W4 meta-system SFX (Task D) ──
// playBuy: purchase confirm for the Exchange — a pleasant D5→A5 two-tone on
// triangle waves (distinct from playPickup's 660→880 and playPowerupPickup's
// 660→990 pairings so purchases read as a different event).
export function playBuy() {
  playTone(587, 0.09, 'triangle', 0.07);
  setTimeout(() => playTone(880, 0.12, 'triangle', 0.06), 90);
}

// playSelect: theorem-slot toggle — a single short, dry square tick.
export function playSelect() {
  playTone(1000, 0.03, 'square', 0.035);
}

// playGauntletStart: mode-start sting for the Boss Gauntlet — a tense
// two-step rising sawtooth sweep (150→300, then 300→600 130ms later),
// deliberately darker and faster than playSpecial's single windup sweep.
export function playGauntletStart() {
  playSweep(150, 300, 0.15, 'sawtooth', 0.05);
  setTimeout(() => playSweep(300, 600, 0.2, 'sawtooth', 0.05), 130);
}

// playBestiaryComplete: completion fanfare for the fully-filled Warden's
// Index — a bright 5-note C5-E5-G5-C6-E6 arpeggio (one note past
// playWaveComplete, with a longer top note so it reads as a bigger payoff).
export function playBestiaryComplete() {
  playTone(523, 0.12, 'sine', 0.06);
  setTimeout(() => playTone(659, 0.12, 'sine', 0.06), 80);
  setTimeout(() => playTone(784, 0.12, 'sine', 0.06), 160);
  setTimeout(() => playTone(1047, 0.18, 'sine', 0.06), 240);
  setTimeout(() => playTone(1319, 0.3, 'sine', 0.05), 320);
}

// ── W5 boss SFX (Task D) ──
// playZoneDetonate: ∫ ACCUMULATOR's integrate boom — a low, short thump
// (70Hz sine + 45Hz square layer, ~0.25s) that reads as a mass detonation of
// all accumulated zones, distinct from playExplosion's longer rumbling tail.
// Call at the moment the zones detonate (boss.js Task A).
export function playZoneDetonate() {
  playTone(70, 0.25, 'sine', 0.14);
  playTone(45, 0.2, 'square', 0.08);
}

// playBossTick: n! GRANDFACTORIAL's growth tick — a short rising blip
// (400→700Hz sine over 0.08s, via playSweep) that reads as a counter
// increment, not a hit. Call on each factorialize tick (boss.js Task A).
export function playBossTick() {
  playSweep(400, 700, 0.08, 'sine', 0.05);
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
  MUSIC.track2 = new Audio('music/Vector Bloom B.mp3');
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
  MUSIC.track1.volume = musicGain();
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

  // Desired track:
  //   track 1 for waves 1-7 outside boss fights,
  //   track 2 for waves 8+ AND for any boss fight (boss music crossfade).
  let desired;
  if (bossActive) {
    desired = 2;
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
    if (!toEl) { MUSIC.crossfading = false; return; }
    try {
      toEl.volume = 0;
      toEl.currentTime = 0;
      const pr = toEl.play();
      if (pr && typeof pr.catch === 'function') pr.catch(() => {});
    } catch (e) {
      // sync-throw-safe: some browsers throw NotAllowedError synchronously
      // from play(); a crossfade must never take the game loop down.
      MUSIC.crossfading = false;
    }
  }

  // Ramp volumes during crossfade
  if (MUSIC.crossfading) {
    MUSIC.crossfadeProgress += dt;
    const t = Math.min(MUSIC.crossfadeProgress / MUSIC.crossfadeDur, 1);
    const fromEl = MUSIC.crossfadeFrom === 1 ? MUSIC.track1 : MUSIC.track2;
    const toEl = MUSIC.crossfadeTo === 1 ? MUSIC.track1 : MUSIC.track2;
    if (!fromEl || !toEl) { MUSIC.crossfading = false; return; }
    fromEl.volume = musicGain() * (1 - t);
    toEl.volume = musicGain() * t;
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
    if (activeEl && activeEl.paused) {
      try {
        const pr = activeEl.play();
        if (pr && typeof pr.catch === 'function') pr.catch(() => {});
      } catch (e) { /* sync-throw-safe */ }
    }
  }
}

export function setMusicVolume(v) {
  MUSIC.volume = Math.max(0, Math.min(1, v));
  if (!MUSIC.crossfading && MUSIC.activeTrack !== 0) {
    const el = MUSIC.activeTrack === 1 ? MUSIC.track1 : MUSIC.track2;
    if (el) el.volume = musicGain();
  }
}

// Test-facing readout of the internal music state (used by audio.test.js to
// assert real crossfade behavior instead of no-throw smokes).
export function getMusicDebug() {
  return {
    activeTrack: MUSIC.activeTrack,
    crossfading: MUSIC.crossfading,
    track1Volume: MUSIC.track1 ? MUSIC.track1.volume : null,
    track2Volume: MUSIC.track2 ? MUSIC.track2.volume : null,
  };
}

// Test-support reset (mirrors getMusicDebug): audio.test.js re-runs in shuffled
// order, and initMusic() guards on MUSIC.track1 — stale module state between
// tests made the music tests order-dependent. Never called in production.
export function resetMusic() {
  MUSIC.track1 = null;
  MUSIC.track2 = null;
  MUSIC.activeTrack = 0;
  MUSIC.volume = 0.25;
  MUSIC.crossfading = false;
  MUSIC.crossfadeProgress = 0;
  MUSIC.crossfadeFrom = 0;
  MUSIC.crossfadeTo = 0;
}

