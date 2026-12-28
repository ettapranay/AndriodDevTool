import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/** Codegen spec for the Kotlin module `DisplayInfo`. Typed shapes live in ./displayInfo.ts. */
export interface Spec extends TurboModule {
  getDisplayInfo(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('DisplayInfo');
