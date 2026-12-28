package com.pranay.androidcheck.appstorage

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/** Registers the AppStorage TurboModule with React Native. */
class AppStoragePackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
        if (name == AppStorageModule.NAME) AppStorageModule(reactContext) else null

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        mapOf(
            AppStorageModule.NAME to ReactModuleInfo(
                AppStorageModule.NAME, AppStorageModule.NAME, false, false, false, true,
            ),
        )
    }
}
