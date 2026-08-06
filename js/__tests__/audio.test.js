import { describe, it, expect, beforeEach, vi } from 'vitest';
import { initAudio, initMusic, startMusic, stopMusic, updateMusic, setMusicVolume, setMasterVolume, getMasterVolume, suspendAudio, resumeAudio, playHit, playKill, playSpecial, playDivide, playPowerupPickup, playEventStart, playEventEnd, playBuy, playSelect, playGauntletStart, playBestiaryComplete, playZoneDetonate, playBossTick, getMusicDebug, resetMusic } from '../audio.js';
import { state } from '../state.js';

describe('Audio System', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetMusic();
    // Clean up DOM audio elements between tests
    document.querySelectorAll('audio').forEach(a => a.remove());
  });

  it('initAudio creates an AudioContext', () => {
    initAudio();
    expect(window.AudioContext).toBeTruthy();
    expect(window.__lastAudioCtx).toBeTruthy();
    expect(window.__lastAudioCtx.state).toBe('running');
  });

  it('initMusic creates two track elements at zero volume', () => {
    initMusic();
    const dbg = getMusicDebug();
    expect(dbg.track1Volume).toBe(0);
    expect(dbg.track2Volume).toBe(0);
    expect(dbg.activeTrack).toBe(0);
  });

  it('startMusic activates track 1', () => {
    initMusic();
    startMusic();
    expect(getMusicDebug().activeTrack).toBe(1);
  });

  it('stopMusic resets activeTrack to 0 and zeroes both track volumes', () => {
    initMusic();
    startMusic();
    expect(getMusicDebug().activeTrack).toBe(1);
    stopMusic();
    expect(getMusicDebug().activeTrack).toBe(0);
    expect(getMusicDebug().crossfading).toBe(false);
    expect(getMusicDebug().track1Volume).toBe(0);
    expect(getMusicDebug().track2Volume).toBe(0);
  });

  it('updateMusic crossfades from track 1 to track 2 when the wave reaches 8', () => {
    initMusic();
    startMusic();
    updateMusic(0.016, 5, false);
    expect(getMusicDebug().activeTrack).toBe(1);
    expect(getMusicDebug().crossfading).toBe(false);

    updateMusic(0.016, 8, false);
    expect(getMusicDebug().crossfading).toBe(true);
    expect(getMusicDebug().activeTrack).toBe(1); // old track still active mid-fade

    updateMusic(2.0, 8, false);
    expect(getMusicDebug().crossfading).toBe(false);
    expect(getMusicDebug().activeTrack).toBe(2);
    expect(getMusicDebug().track1Volume).toBe(0);
    expect(getMusicDebug().track2Volume).toBeCloseTo(0.25, 3);
  });

  it('updateMusic forces the boss track during boss fights and fades back after', () => {
    initMusic();
    startMusic();
    // boss at wave 3 (below the 8 threshold) still forces track 2
    updateMusic(0.016, 3, true);
    expect(getMusicDebug().crossfading).toBe(true);
    updateMusic(2.0, 3, true);
    expect(getMusicDebug().activeTrack).toBe(2);

    // boss ends -> fade back to track 1
    updateMusic(0.016, 3, false);
    expect(getMusicDebug().crossfading).toBe(true);
    updateMusic(2.0, 3, false);
    expect(getMusicDebug().activeTrack).toBe(1);
  });

  it('setMusicVolume scales the playing music track', () => {
    initMusic();
    startMusic();
    setMusicVolume(0.5);
    expect(getMusicDebug().track1Volume).toBeCloseTo(0.5, 3);
    setMusicVolume(0);
    expect(getMusicDebug().track1Volume).toBe(0);
    setMusicVolume(1);
    expect(getMusicDebug().track1Volume).toBe(1);
  });

  it('setMasterVolume scales the playing music track immediately', () => {
    initMusic();
    startMusic();
    setMusicVolume(0.25);
    setMasterVolume(0.5);
    expect(getMusicDebug().track1Volume).toBeCloseTo(0.125, 3); // 0.25 music volume * 0.5 master
    setMasterVolume(1);
    expect(getMusicDebug().track1Volume).toBeCloseTo(0.25, 3);
  });

  it('master volume clamps corrupt stored values and persists valid ones', async () => {
    vi.resetModules();
    window.localStorage.setItem('nz_volume', '1e999');
    const fresh = await import('../audio.js');
    expect(fresh.getMasterVolume()).toBe(1); // Infinity -> fall back to default

    window.localStorage.setItem('nz_volume', '0.5');
    fresh.setMasterVolume(0.5);
    expect(window.localStorage.getItem('nz_volume')).toBe('0.5');
    expect(fresh.getMasterVolume()).toBe(0.5);
    window.localStorage.removeItem('nz_volume');
  });

  it('suspendAudio suspends the AudioContext and resumeAudio resumes it', () => {
    initAudio();
    const ctx = window.__lastAudioCtx;
    suspendAudio();
    expect(ctx.state).toBe('suspended');
    resumeAudio();
    expect(ctx.state).toBe('running');
  });

  it('suspendAudio pauses the background music tracks', () => {
    initMusic();
    const pauseSpy = vi.spyOn(HTMLAudioElement.prototype, 'pause');
    suspendAudio();
    expect(pauseSpy).toHaveBeenCalledTimes(2);
  });

  it('resumeAudio replays the active music track', () => {
    initMusic();
    startMusic();
    suspendAudio();
    const playSpy = vi.spyOn(HTMLAudioElement.prototype, 'play');
    resumeAudio();
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it('playTone is a no-op while audio is suspended', () => {
    initAudio();
    const ctx = window.__lastAudioCtx;
    const oscSpy = vi.spyOn(ctx, 'createOscillator');
    suspendAudio();
    playHit();
    expect(oscSpy).not.toHaveBeenCalled();
    expect(ctx.state).toBe('suspended');
  });

  it('initAudio does not throw when the AudioContext constructor fails', async () => {
    const orig = window.AudioContext;
    window.AudioContext = () => { throw new Error('no audio device'); };
    window.webkitAudioContext = window.AudioContext;
    try {
      vi.resetModules();
      const fresh = await import('../audio.js');
      expect(() => fresh.initAudio()).not.toThrow();
    } finally {
      window.AudioContext = orig;
      window.webkitAudioContext = orig;
    }
  });
});

// ── S2 combo audio staircase ──
// Oscillator counting is exact because the setup AudioContext mock creates a
// fresh oscillator per call; fake timers keep the scheduled kill-echo and
// arpeggio notes (setTimeout) from leaking between tests. playKill emits:
//   base kill tone          (immediate, 1 osc)
//   kill echo               (+1 osc at 50ms)
//   milestone arpeggio      (+3 oscs: immediate + 100ms + 200ms) when the
//                           kill lands on combo 10/25/50 (milestone check is
//                           on the post-kill combo, i.e. state.combo + 1)
//   expiring-combo wobble   (+2 oscs: 150Hz carrier + 2Hz AM, immediate)
describe('S2 combo audio staircase', () => {
  beforeEach(() => {
    state.combo = 0;
    state.comboTimer = 1;
  });

  it('playKill pitch rises a whole step (2 semitones) per 5 combo, banded until the next 5', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const freqs = [];
      const origCreate = ctx.createOscillator;
      ctx.createOscillator = () => {
        const osc = origCreate();
        const set = osc.frequency.setValueAtTime;
        osc.frequency.setValueAtTime = (v, t) => { freqs.push(v); return set(v, t); };
        return osc;
      };
      try {
        state.comboTimer = 1; // never wobble in this test
        playKill(1);          // combo 0: base 402, no staircase
        state.combo = 5;      // one whole step up (2 semitones)
        playKill(1);
        state.combo = 8;      // still 1 step: floor(8/5)*2 === floor(5/5)*2 (and below the 10 milestone)
        playKill(1);
        expect(freqs).toHaveLength(3); // base tones only (echoes not advanced)
        expect(freqs[0]).toBeCloseTo(402, 3); // 400 + value*2, semitone 0
        const step = 2 ** (2 / 12);
        expect(freqs[1]).toBeCloseTo((400 + 2 + 0.1 * 200) * step, 3); // combo 5: +20 comboBoost
        expect(freqs[2]).toBeCloseTo((400 + 2 + 0.16 * 200) * step, 3); // combo 8: same step band
      } finally {
        ctx.createOscillator = origCreate;
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('schedules the 3-note C4-E4-G4 arpeggio when a kill crosses milestones 10, 25 and 50', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const oscSpy = vi.spyOn(ctx, 'createOscillator');
      const calls = () => oscSpy.mock.calls.length;
      const fire = () => { vi.advanceTimersByTime(500); };

      // Each playKill with timers advanced produces 2 oscillators (base + 50ms
      // echo); a milestone kill additionally schedules the 3 arpeggio notes.
      state.combo = 0; playKill(0); fire();
      expect(calls()).toBe(2); // streak re-arm: no milestone

      state.combo = 4; playKill(1); fire();
      expect(calls()).toBe(4); // below milestone 10: no arpeggio

      state.combo = 9; playKill(10); fire(); // kill lands on combo 10
      expect(calls()).toBe(9); // +2 base/echo + 3 arpeggio notes

      state.combo = 0; playKill(0); fire(); // streak broke: re-arm
      state.combo = 24; playKill(1); fire(); // kill lands on combo 25
      expect(calls()).toBe(16);

      state.combo = 0; playKill(0); fire();
      state.combo = 49; playKill(1); fire(); // kill lands on combo 50
      expect(calls()).toBe(23);
    } finally {
      vi.useRealTimers();
    }
  });

  it('schedules the descending 150Hz wobble (2Hz AM) when comboTimer < 0.25 at kill time', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const freqs = [];
      const origCreate = ctx.createOscillator;
      ctx.createOscillator = () => {
        const osc = origCreate();
        const set = osc.frequency.setValueAtTime;
        osc.frequency.setValueAtTime = (v, t) => { freqs.push(v); return set(v, t); };
        return osc;
      };
      try {
        state.combo = 5;
        state.comboTimer = 0.2;
        playKill(1);
        // base tone + wobble carrier + 2Hz AM oscillator; the carrier records
        // its sweep start (150Hz) and end (90Hz) via the mock's fallback.
        expect(freqs).toHaveLength(4);
        expect(freqs[0]).toBeCloseTo((400 + 2 + 0.1 * 200) * 2 ** (2 / 12), 3); // base tone at combo 5
        expect(freqs[1]).toBe(150); // wobble carrier starts at 150Hz
        expect(freqs[2]).toBe(90);  // ...and descends to 90Hz
        expect(freqs[3]).toBe(2);   // 2Hz AM rate
      } finally {
        ctx.createOscillator = origCreate;
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('playKill stays silent while audio is suspended, including milestone and wobble paths', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      state.combo = 9;      // would trigger the milestone arpeggio...
      state.comboTimer = 0.2; // ...and the expiring-combo wobble
      suspendAudio();
      const oscSpy = vi.spyOn(ctx, 'createOscillator');
      playKill(10);
      expect(oscSpy).not.toHaveBeenCalled();
      resumeAudio();
      expect(ctx.state).toBe('running');
    } finally {
      vi.useRealTimers();
    }
  });
});

// ── W2 expansion SFX (Task D) ──
// playSpecial/playDivide use the shared playSweep helper: one oscillator whose
// frequency is set to the sweep start and (via the mock's setValueAtTime
// fallback) the sweep end. playPowerupPickup is a playTone pair like playPickup.
describe('W2 expansion SFX', () => {
  const recordFreqs = (ctx) => {
    const freqs = [];
    const origCreate = ctx.createOscillator;
    ctx.createOscillator = () => {
      const osc = origCreate();
      const set = osc.frequency.setValueAtTime;
      osc.frequency.setValueAtTime = (v, t) => { freqs.push(v); return set(v, t); };
      return osc;
    };
    return { freqs, restore: () => { ctx.createOscillator = origCreate; } };
  };

  it('playSpecial plays the rising windup sweep 120→440Hz', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      const oscSpy = vi.spyOn(ctx, 'createOscillator');
      try {
        playSpecial();
        expect(oscSpy).toHaveBeenCalledTimes(1);
        expect(rec.freqs).toEqual([120, 440]);
      } finally {
        rec.restore();
        oscSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('playDivide plays the short descending blip 600→240Hz', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      const oscSpy = vi.spyOn(ctx, 'createOscillator');
      try {
        playDivide();
        expect(oscSpy).toHaveBeenCalledTimes(1);
        expect(rec.freqs).toEqual([600, 240]);
      } finally {
        rec.restore();
        oscSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('playPowerupPickup plays a two-note pickup tone (660 then 990Hz)', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      try {
        playPowerupPickup();
        expect(rec.freqs).toEqual([660]); // first note only; echo scheduled
        vi.advanceTimersByTime(100);
        expect(rec.freqs).toEqual([660, 990]);
      } finally {
        rec.restore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('all three new SFX stay silent while audio is suspended', () => {
    initAudio();
    const ctx = window.__lastAudioCtx;
    suspendAudio();
    const oscSpy = vi.spyOn(ctx, 'createOscillator');
    playSpecial();
    playDivide();
    playPowerupPickup();
    expect(oscSpy).not.toHaveBeenCalled();
    expect(ctx.state).toBe('suspended');
    resumeAudio();
    expect(ctx.state).toBe('running');
  });
});

// ── W3 event-wave stingers (Task D) ──
// playEventStart is a playSweep pair (G3→G5 sweep, then a G4→D6 echo 150ms
// later); playEventEnd is a soft playTone pair (A4, then E4 at 120ms). Both
// record their frequencies through the mock's setValueAtTime fallback, the
// same way the W2 sweep tests do.
describe('W3 event-wave stingers', () => {
  const recordFreqs = (ctx) => {
    const freqs = [];
    const origCreate = ctx.createOscillator;
    ctx.createOscillator = () => {
      const osc = origCreate();
      const set = osc.frequency.setValueAtTime;
      osc.frequency.setValueAtTime = (v, t) => { freqs.push(v); return set(v, t); };
      return osc;
    };
    return { freqs, restore: () => { ctx.createOscillator = origCreate; } };
  };

  it('playEventStart plays the rising fanfare: G3→G5 sweep with a G4→D6 echo', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      const oscSpy = vi.spyOn(ctx, 'createOscillator');
      try {
        playEventStart();
        expect(oscSpy).toHaveBeenCalledTimes(1);
        expect(rec.freqs).toEqual([196, 784]);
        vi.advanceTimersByTime(200);
        expect(oscSpy).toHaveBeenCalledTimes(2);
        expect(rec.freqs).toEqual([196, 784, 392, 1175]);
      } finally {
        rec.restore();
        oscSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('playEventEnd plays the soft closing A4→E4 pair', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      try {
        playEventEnd();
        expect(rec.freqs).toEqual([440]);
        vi.advanceTimersByTime(200);
        expect(rec.freqs).toEqual([440, 330]);
      } finally {
        rec.restore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('event stingers stay silent while audio is suspended', () => {
    initAudio();
    const ctx = window.__lastAudioCtx;
    suspendAudio();
    const oscSpy = vi.spyOn(ctx, 'createOscillator');
    playEventStart();
    playEventEnd();
    expect(oscSpy).not.toHaveBeenCalled();
    expect(ctx.state).toBe('suspended');
    resumeAudio();
    expect(ctx.state).toBe('running');
  });
});

// ── W4 meta-system SFX (Task D) ──
// playBuy/playSelect use playTone (start freq only, plus a scheduled echo);
// playGauntletStart uses playSweep pairs (start+end freq each via the mock's
// setValueAtTime fallback); playBestiaryComplete is a 5-note playTone
// arpeggio. All record their frequencies the same way as the W2/W3 tests.
describe('W4 meta-system SFX', () => {
  const recordFreqs = (ctx) => {
    const freqs = [];
    const origCreate = ctx.createOscillator;
    ctx.createOscillator = () => {
      const osc = origCreate();
      const set = osc.frequency.setValueAtTime;
      osc.frequency.setValueAtTime = (v, t) => { freqs.push(v); return set(v, t); };
      return osc;
    };
    return { freqs, restore: () => { ctx.createOscillator = origCreate; } };
  };

  it('playBuy plays the two-tone purchase confirm (587 then 880Hz)', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      try {
        playBuy();
        expect(rec.freqs).toEqual([587]);
        vi.advanceTimersByTime(200);
        expect(rec.freqs).toEqual([587, 880]);
      } finally {
        rec.restore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('playSelect plays a single short tick (1000Hz)', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      const oscSpy = vi.spyOn(ctx, 'createOscillator');
      try {
        playSelect();
        expect(oscSpy).toHaveBeenCalledTimes(1);
        expect(rec.freqs).toEqual([1000]);
        vi.advanceTimersByTime(100);
        expect(oscSpy).toHaveBeenCalledTimes(1); // no echo note
      } finally {
        rec.restore();
        oscSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('playGauntletStart plays the tense rising two-step sweep (150→300, 300→600)', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      try {
        playGauntletStart();
        expect(rec.freqs).toEqual([150, 300]);
        vi.advanceTimersByTime(200);
        expect(rec.freqs).toEqual([150, 300, 300, 600]);
      } finally {
        rec.restore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('playBestiaryComplete plays the 5-note C5-E5-G5-C6-E6 completion arpeggio', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      try {
        playBestiaryComplete();
        expect(rec.freqs).toEqual([523]);
        vi.advanceTimersByTime(400);
        expect(rec.freqs).toEqual([523, 659, 784, 1047, 1319]);
      } finally {
        rec.restore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('all four meta SFX stay silent while audio is suspended', () => {
    initAudio();
    const ctx = window.__lastAudioCtx;
    suspendAudio();
    const oscSpy = vi.spyOn(ctx, 'createOscillator');
    playBuy();
    playSelect();
    playGauntletStart();
    playBestiaryComplete();
    expect(oscSpy).not.toHaveBeenCalled();
    expect(ctx.state).toBe('suspended');
    resumeAudio();
    expect(ctx.state).toBe('running');
  });
});

// ── W5 boss SFX (Task D) ──
// playZoneDetonate is a playTone pair (immediate low 70Hz + 45Hz layers);
// playBossTick is a playSweep (400→700Hz). Both record their frequencies
// through the mock's setValueAtTime fallback, like the W2/W3/W4 tests.
describe('W5 boss SFX', () => {
  const recordFreqs = (ctx) => {
    const freqs = [];
    const origCreate = ctx.createOscillator;
    ctx.createOscillator = () => {
      const osc = origCreate();
      const set = osc.frequency.setValueAtTime;
      osc.frequency.setValueAtTime = (v, t) => { freqs.push(v); return set(v, t); };
      return osc;
    };
    return { freqs, restore: () => { ctx.createOscillator = origCreate; } };
  };

  it('playZoneDetonate plays the low two-layer integrate boom (70 then 45Hz)', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      const oscSpy = vi.spyOn(ctx, 'createOscillator');
      try {
        playZoneDetonate();
        expect(oscSpy).toHaveBeenCalledTimes(2);
        expect(rec.freqs).toEqual([70, 45]);
      } finally {
        rec.restore();
        oscSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('playBossTick plays the short rising factorial blip 400→700Hz', () => {
    vi.useFakeTimers();
    try {
      initAudio();
      const ctx = window.__lastAudioCtx;
      const rec = recordFreqs(ctx);
      const oscSpy = vi.spyOn(ctx, 'createOscillator');
      try {
        playBossTick();
        expect(oscSpy).toHaveBeenCalledTimes(1);
        expect(rec.freqs).toEqual([400, 700]);
      } finally {
        rec.restore();
        oscSpy.mockRestore();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('both W5 SFX stay silent while audio is suspended', () => {
    initAudio();
    const ctx = window.__lastAudioCtx;
    suspendAudio();
    const oscSpy = vi.spyOn(ctx, 'createOscillator');
    playZoneDetonate();
    playBossTick();
    expect(oscSpy).not.toHaveBeenCalled();
    expect(ctx.state).toBe('suspended');
    resumeAudio();
    expect(ctx.state).toBe('running');
  });
});
