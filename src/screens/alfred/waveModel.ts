/**
 * Pure model for Alfred's Sky Blue Wave. No React, no animation: it maps what Alfred is doing (and, while listening, the real
 * microphone level) to how the wave should look. The wave component animates between these numbers.
 *
 * Honesty rules: the wave only moves with the microphone when a real level has arrived from the recogniser. Without one, listening
 * shows a clearly decorative calm motion. While speaking there is no audio-level feed from Text-to-Speech, so the motion follows the
 * speaking *state* (start/stop events) and is decorative.
 */
export type WaveState = 'idle' | 'listening' | 'processing' | 'speaking' | 'error' | 'cancelled';

export type WaveLook = {
  /** 0..1 height of the wave, relative to the available space. */
  amplitude: number;
  /** Horizontal drift: full wave lengths per second. 0 = still. */
  speed: number;
  /** Whole-wave pulse (processing). */
  pulse: boolean;
  /** Which colour family to draw with. */
  tone: 'normal' | 'warning';
  /** True when the motion reflects a real microphone level. */
  reactive: boolean;
  /** True when the motion is decorative only (no real signal behind it). */
  decorative: boolean;
};

export const IDLE_AMPLITUDE = 0.12;

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** `level` is the real microphone level 0..1, or null when none has arrived. `reduced` = the phone's reduce-motion setting. */
export function waveLook(state: WaveState, level: number | null, reduced: boolean): WaveLook {
  const still = (amplitude: number, tone: WaveLook['tone'] = 'normal'): WaveLook => ({ amplitude, speed: 0, pulse: false, tone, reactive: false, decorative: false });
  switch (state) {
    case 'listening': {
      if (level != null) {
        // real signal: never fake it, but keep a small floor so the line stays visible
        return { amplitude: 0.1 + clamp01(level) * 0.9, speed: reduced ? 0 : 0.35 + clamp01(level) * 0.5, pulse: false, tone: 'normal', reactive: true, decorative: false };
      }
      return { amplitude: 0.22, speed: reduced ? 0 : 0.3, pulse: false, tone: 'normal', reactive: false, decorative: true };
    }
    case 'processing':
      return { amplitude: 0.3, speed: reduced ? 0 : 0.5, pulse: !reduced, tone: 'normal', reactive: false, decorative: true };
    case 'speaking':
      return { amplitude: 0.5, speed: reduced ? 0 : 0.6, pulse: false, tone: 'normal', reactive: false, decorative: true };
    case 'error':
      return still(0.08, 'warning');
    case 'cancelled':
    case 'idle':
    default:
      return { ...still(IDLE_AMPLITUDE), speed: reduced ? 0 : 0.08 };
  }
}

/** True when the wave needs a running animation loop at all (so it can be stopped completely when it does not). */
export const waveNeedsLoop = (look: WaveLook): boolean => look.speed > 0 || look.pulse;

/** Which wave state to show from the facts the voice hook knows. Errors and cancellation win briefly, then it returns to idle. */
export function deriveWaveState(f: { listenState: 'idle' | 'starting' | 'listening' | 'processing'; speaking: boolean; busy: boolean; error: boolean; cancelled: boolean }): WaveState {
  if (f.listenState === 'listening' || f.listenState === 'starting') return 'listening';
  if (f.listenState === 'processing' || f.busy) return 'processing';
  if (f.speaking) return 'speaking';
  if (f.error) return 'error';
  if (f.cancelled) return 'cancelled';
  return 'idle';
}

/** Points of a sine wave as an SVG path across `width`, centred on `mid`, `waves` full periods, peak `amp` (px). Covers 2 widths so it can scroll. */
export function wavePath(width: number, mid: number, amp: number, waves: number, phase = 0, steps = 48): string {
  const total = width * 2;
  const pts: string[] = [];
  for (let i = 0; i <= steps * 2; i++) {
    const x = (i / (steps * 2)) * total;
    const y = mid + Math.sin((x / width) * waves * Math.PI * 2 + phase) * amp;
    pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

/** Size of the wave area from the window: wide on tablets, never taller than the space, no clipping. */
export function waveSize(availWidth: number, availHeight: number): { width: number; height: number } {
  const width = Math.max(160, Math.floor(availWidth));
  // never taller than the space it is given, so it cannot be clipped
  const height = Math.max(1, Math.min(Math.floor(availHeight), Math.floor(width * 0.55)));
  return { width, height };
}
