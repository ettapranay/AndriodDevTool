import { deriveWaveState, IDLE_AMPLITUDE, waveLook, waveNeedsLoop, wavePath, waveSize } from '../src/screens/alfred/waveModel';

describe('Sky Blue Wave model', () => {
  it('idle is calm and nearly still', () => {
    const l = waveLook('idle', null, false);
    expect(l.amplitude).toBe(IDLE_AMPLITUDE);
    expect(l.reactive).toBe(false);
    expect(l.pulse).toBe(false);
  });
  it('listening reacts to a REAL microphone level, louder = taller', () => {
    const quiet = waveLook('listening', 0.1, false);
    const loud = waveLook('listening', 0.9, false);
    expect(quiet.reactive && loud.reactive).toBe(true);
    expect(loud.amplitude).toBeGreaterThan(quiet.amplitude);
    expect(loud.decorative).toBe(false);
  });
  it('listening without a real level is labelled decorative and never pretends to react', () => {
    const l = waveLook('listening', null, false);
    expect(l.reactive).toBe(false);
    expect(l.decorative).toBe(true);
  });
  it('a bad level is clamped, not trusted', () => {
    expect(waveLook('listening', 5, false).amplitude).toBeLessThanOrEqual(1);
    expect(waveLook('listening', Number.NaN, false).amplitude).toBeGreaterThan(0);
  });
  it('processing pulses; speaking is decorative (no audio-level feed from Text-to-Speech)', () => {
    expect(waveLook('processing', null, false).pulse).toBe(true);
    const s = waveLook('speaking', 0.9, false);
    expect(s.decorative).toBe(true);
    expect(s.reactive).toBe(false);
  });
  it('error is subtle and warning-coloured; cancelled returns to the idle look', () => {
    const e = waveLook('error', null, false);
    expect(e.tone).toBe('warning');
    expect(e.amplitude).toBeLessThan(0.2);
    expect(waveLook('cancelled', null, false).amplitude).toBe(IDLE_AMPLITUDE);
  });
  it('reduced motion makes every state fully still', () => {
    for (const s of ['idle', 'listening', 'processing', 'speaking', 'error', 'cancelled'] as const) {
      const l = waveLook(s, 0.8, true);
      expect(l.speed).toBe(0);
      expect(l.pulse).toBe(false);
      expect(waveNeedsLoop(l)).toBe(false);
    }
  });
  it('inactive states with no drift need no animation loop at all after reduced motion; error needs none ever', () => {
    expect(waveNeedsLoop(waveLook('error', null, false))).toBe(false);
    expect(waveNeedsLoop(waveLook('listening', 0.5, false))).toBe(true);
  });
  it('derives the state from what the voice hook knows', () => {
    const base = { listenState: 'idle' as const, speaking: false, busy: false, error: false, cancelled: false };
    expect(deriveWaveState(base)).toBe('idle');
    expect(deriveWaveState({ ...base, listenState: 'listening' })).toBe('listening');
    expect(deriveWaveState({ ...base, listenState: 'processing' })).toBe('processing');
    expect(deriveWaveState({ ...base, busy: true })).toBe('processing');
    expect(deriveWaveState({ ...base, speaking: true })).toBe('speaking');
    expect(deriveWaveState({ ...base, error: true })).toBe('error');
    expect(deriveWaveState({ ...base, cancelled: true })).toBe('cancelled');
    expect(deriveWaveState({ ...base, error: true, speaking: true })).toBe('speaking');
  });
  it('builds paths and sizes that fit the window without clipping', () => {
    expect(wavePath(200, 50, 20, 2).startsWith('M0.0')).toBe(true);
    for (const [w, h] of [[360, 300], [1000, 500], [100, 50], [800, 2000]] as const) {
      const s = waveSize(w, h);
      expect(s.width).toBeGreaterThanOrEqual(160);
      expect(s.height).toBeLessThanOrEqual(h);
      expect(s.height).toBeLessThanOrEqual(Math.floor(s.width * 0.55));
    }
  });
});
