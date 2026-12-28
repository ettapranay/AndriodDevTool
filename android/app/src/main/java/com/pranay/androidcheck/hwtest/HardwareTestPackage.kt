package com.pranay.androidcheck.hwtest

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/** Registers the HardwareTest TurboModule with React Native. */
class HardwareTestPackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
        if (name == HardwareTestModule.NAME) HardwareTestModule(reactContext) else null

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(
            HardwareTestModule.NAME to ReactModuleInfo(
                HardwareTestModule.NAME, HardwareTestModule.NAME, false, false, false, true,
            ),
        )
    }
}
