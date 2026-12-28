import { useEffect, useState } from 'react';
import { CameraDevice, getCameras } from '../native/cameraInfo';

/** The back camera's description (Camera2 characteristics only). undefined = loading, null = none / unreadable. */
export function useBackCamera(): CameraDevice | null | undefined {
  const [cam, setCam] = useState<CameraDevice | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    getCameras()
      .then(list => !cancelled && setCam(list.find(c => c.facing === 1) ?? null))
      .catch(() => !cancelled && setCam(null));
    return () => {
      cancelled = true;
    };
  }, []);
  return cam;
}
