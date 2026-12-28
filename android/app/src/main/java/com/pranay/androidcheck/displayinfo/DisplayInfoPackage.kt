package com.pranay.androidcheck.displayinfo

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/** Registers the DisplayInfo TurboModule with React Native. */
class DisplayInfoPackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
        if (name == DisplayInfoModule.NAME) DisplayInfoModule(reactContext) else null

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(
            DisplayInfoModule.NAME to ReactModuleInfo(
                DisplayInfoModule.NAME, DisplayInfoModule.NAME, false, false, false, true,
            ),
        )
    }
}
