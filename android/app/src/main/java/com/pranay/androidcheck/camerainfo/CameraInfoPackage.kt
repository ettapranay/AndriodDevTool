package com.pranay.androidcheck.camerainfo

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/** Registers the CameraInfo TurboModule with React Native. */
class CameraInfoPackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
        if (name == CameraInfoModule.NAME) CameraInfoModule(reactContext) else null

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(
            CameraInfoModule.NAME to ReactModuleInfo(
                CameraInfoModule.NAME, CameraInfoModule.NAME, false, false, false, true,
            ),
        )
    }
}
