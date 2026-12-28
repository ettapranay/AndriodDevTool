import { useEffect, useState } from 'react';
import { getCapabilities, TestCapabilities } from '../native/hardwareTest';

/** Which test hardware exists. undefined while loading. */
export function useCapabilities() {
  const [caps, setCaps] = useState<TestCapabilities | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    getCapabilities()
      .then(c => !cancelled && setCaps(c))
      .catch(() => !cancelled && setCaps(null));
    return () => {
      cancelled = true;
    };
  }, []);
  return caps;
}
