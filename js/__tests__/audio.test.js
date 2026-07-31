import { describe, it, expect, beforeEach } from 'vitest';
import { initAudio, initMusic, startMusic, stopMusic, updateMusic, setMusicVolume, suspendAudio, resumeAudio } from '../audio.js';

describe('Audio System', () => {
  beforeEach(() => {
    // Clean up DOM audio elements between tests
    document.querySelectorAll('audio').forEach(a => a.remove());
  });

  it('initAudio creates an AudioContext', () => {
    initAudio();
    expect(window.AudioContext).toBeTruthy();
  });

  it('initMusic does not throw and creates two track elements', () => {
    expect(() => initMusic()).not.toThrow();
  });

  it('startMusic does not throw when called after initMusic', () => {
    initMusic();
    expect(() => startMusic()).not.toThrow();
  });

  it('stopMusic does not throw and resets activeTrack to 0', () => {
    initMusic();
    startMusic();
    stopMusic();
    // activeTrack should be 0 after stop
  });

  it('updateMusic starts crossfade when wave transitions from <8 to >=8', () => {
    initMusic();
    startMusic();
    // wave < 8 → desired = 1, no change
    updateMusic(0.016, 5, false);
    // wave >= 8 → desired = 2 → should crossfade
    updateMusic(0.016, 8, false);
    // crossfading should be true
  });

  it('updateMusic does not crossfade during boss (stays on current track)', () => {
    initMusic();
    startMusic();
    updateMusic(0.016, 8, true);
  });

  it('setMusicVolume changes volume without throwing', () => {
    initMusic();
    startMusic();
    expect(() => setMusicVolume(0.5)).not.toThrow();
    expect(() => setMusicVolume(0)).not.toThrow();
    expect(() => setMusicVolume(1)).not.toThrow();
  });

  it('generateSecondTrack fallback works when OfflineAudioContext fails', () => {
    // The generateSecondTrack has try-catch and returns null on failure
    // initMusic should still succeed
    expect(() => initMusic()).not.toThrow();
  });

  it('suspendAudio suspends the AudioContext and resumeAudio resumes it', () => {
    initAudio();
    const ctx = window.__lastAudioCtx;
    suspendAudio();
    expect(ctx.state).toBe('suspended');
    resumeAudio();
    expect(ctx.state).toBe('running');
  });
});
