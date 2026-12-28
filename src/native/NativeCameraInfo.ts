import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `CameraInfo`. Reads Camera2 characteristics only: the camera
 * is never opened, so no camera permission is needed. Typed shapes live in ./cameraInfo.ts.
 */
export interface Spec extends TurboModule {
  getCameras(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('CameraInfo');
