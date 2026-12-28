import { useEffect, useState } from 'react';

/** True once `ms` have passed without any reading (`hasReading` still false). Resets when a reading arrives. */
export function useWaitingHint(hasReading: boolean, ms = 3000): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (hasReading) {
      setWaited(false);
      return;
    }
    const id = setTimeout(() => setWaited(true), ms);
    return () => clearTimeout(id);
  }, [hasReading, ms]);
  return waited && !hasReading;
}
