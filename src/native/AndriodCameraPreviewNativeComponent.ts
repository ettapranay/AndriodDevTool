import { codegenNativeComponent } from 'react-native';
import type { CodegenTypes as CT, HostComponent, ViewProps } from 'react-native';

/** Fired when the preview starts, stops or cannot start. */
type StatusEvent = Readonly<{ status: string; message: string }>;

export interface NativeProps extends ViewProps {
  /** The back camera preview runs only while this is true. Nothing is recorded or saved. */
  active: boolean;
  onStatus?: CT.DirectEventHandler<StatusEvent>;
}

export default codegenNativeComponent<NativeProps>('AndriodCameraPreview') as HostComponent<NativeProps>;
