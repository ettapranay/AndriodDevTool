import { useCallback, useEffect, useRef, useState } from 'react';
import { durationMs, MAX_PLAY_MS, resumeIndex, Segment, timelineToMs, toTimeline } from '../core/morse';
import { onMorseEvent, Outputs, playSegments, stopPlayback } from '../native/morsePlayer';
import { useMorseStore } from '../store/morseStore';

export type PlayerStatus = 'idle' | 'playing' | 'paused';

/**
 * Plays Morse text on the chosen outputs with play / pause / resume / stop. The speed (and tone) come
 * from the saved Morse settings; changing the speed while playing continues from the current symbol at
 * the new speed. Playback is always stopped when the screen goes away.
 */
export function useMorsePlayer() {
  const wpm = useMorseStore(s => s.wpm);
  const toneHz = useMorseStore(s => s.toneHz);
  const sound = useMorseStore(s => s.sound);
  const vibrate = useMorseStore(s => s.vibrate);
  const flash = useMorseStore(s => s.flash);

  const [status, setStatus] = useState<PlayerStatus>('idle');
  const [index, setIndex] = useState(0);
  const [total, setTotal] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const timeline = useRef<Segment[]>([]);
  const outputs = useRef<Outputs>({ sound, vibrate, flash });
  const statusRef = useRef<PlayerStatus>('idle');
  const indexRef = useRef(0);
  const base = useRef(0); // timeline index where the current native run started
  const run = useRef(0); // identifies the current native run; events from older runs are ignored
  const live = useRef({ wpm, toneHz });
  live.current = { wpm, toneHz };
  const mounted = useRef(true);

  const set = useCallback((s: PlayerStatus) => {
    statusRef.current = s;
    if (mounted.current) setStatus(s);
  }, []);
  const setIdx = useCallback((i: number) => {
    indexRef.current = i;
    if (mounted.current) setIndex(i);
  }, []);

  const startFrom = useCallback(
    async (from: number) => {
      const me = ++run.current;
      const segs = timelineToMs(timeline.current.slice(from), live.current.wpm);
      if (!segs.length) {
        set('idle');
        return;
      }
      base.current = from;
      set('playing');
      const res = await playSegments(segs, live.current.toneHz, outputs.current);
      if (me !== run.current) return; // stopped or restarted while starting
      if (res.status === 'failed') {
        setMessage(res.message ?? 'Playback could not start.');
        set('idle');
        return;
      }
      if (res.unsupported?.length) {
        setMessage(`This phone has no ${res.unsupported.join(' or ')}, so that output was skipped.`);
      }
    },
    [set],
  );

  useEffect(() => {
    mounted.current = true;
    const sub = onMorseEvent(e => {
      if (statusRef.current !== 'playing') return;
      if (e.event === 'segment') setIdx(base.current + e.index);
      else {
        run.current += 1;
        setIdx(timeline.current.length);
        set('idle');
      }
    });
    return () => {
      mounted.current = false;
      run.current += 1;
      sub.remove();
      if (statusRef.current !== 'idle') stopPlayback();
    };
  }, [set, setIdx]);

  // Speed or tone changed while playing: carry on from the current symbol at the new setting.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (statusRef.current === 'playing') startFrom(resumeIndex(indexRef.current));
  }, [wpm, toneHz, startFrom]);

  const play = useCallback(
    (morse: string, only?: Partial<Outputs>) => {
      setMessage(null);
      const tl = toTimeline(morse);
      if (!tl.length) {
        setMessage('There is nothing to play. Enter some text first.');
        return;
      }
      if (durationMs(tl, live.current.wpm) > MAX_PLAY_MS) {
        setMessage('This is too long to play (limit 5 minutes). Shorten it or raise the speed.');
        return;
      }
      timeline.current = tl;
      outputs.current = only ? { sound: false, vibrate: false, flash: false, ...only } : { sound, vibrate, flash };
      setTotal(tl.length);
      setIdx(0);
      startFrom(0);
    },
    [sound, vibrate, flash, setIdx, startFrom],
  );

  const pause = useCallback(() => {
    if (statusRef.current !== 'playing') return;
    run.current += 1;
    stopPlayback();
    set('paused');
  }, [set]);

  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return;
    const from = resumeIndex(indexRef.current);
    if (from >= timeline.current.length) {
      setIdx(timeline.current.length);
      set('idle');
      return;
    }
    startFrom(from);
  }, [set, setIdx, startFrom]);

  const stop = useCallback(() => {
    run.current += 1;
    stopPlayback();
    setIdx(0);
    set('idle');
  }, [set, setIdx]);

  return { status, index, total, message, play, pause, resume, stop, wpm };
}
