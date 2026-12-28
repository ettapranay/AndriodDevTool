import { useCallback, useEffect, useState } from 'react';
import { PermissionsAndroid, Permission } from 'react-native';
import { micInitial, MicState, updateMic } from '../core/hwtests';
import { onMicLevel, startMic, stopMic } from '../native/hardwareTest';

export type MicStatus = 'idle' | 'starting' | 'running' | 'permissionDenied' | 'failed';

/** Streams microphone loudness while mounted. Audio is reduced to a level in memory, never stored. */
export function useMicLevel() {
  const [status, setStatus] = useState<MicStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [state, setState] = useState<MicState>(micInitial);

  const start = useCallback(async () => {
    setStatus('starting');
    setMessage(null);
    try {
      let res = await startMic();
      if (res.status === 'permissionRequired') {
        const r = await PermissionsAndroid.request(res.permission as Permission);
        if (r !== PermissionsAndroid.RESULTS.GRANTED) {
          setStatus('permissionDenied');
          return;
        }
        res = await startMic();
      }
      if (res.status === 'started') setStatus('running');
      else {
        setMessage(res.status === 'failed' ? res.message ?? null : null);
        setStatus('failed');
      }
    } catch (e: any) {
      setMessage(String(e?.message ?? e));
      setStatus('failed');
    }
  }, []);

  useEffect(() => {
    const sub = onMicLevel(l => {
      setLevel(Math.sqrt(Math.min(1, l.peak))); // sqrt makes quiet sounds visible on the bar
      setState(prev => updateMic(prev, l.peak, l.rms));
    });
    return () => {
      sub.remove();
      stopMic();
    };
  }, []);

  return { status, message, level, state, start };
}
