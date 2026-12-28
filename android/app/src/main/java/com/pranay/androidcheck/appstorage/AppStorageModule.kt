package com.pranay.androidcheck.appstorage

import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeAppStorageSpec

/**
 * Private on-device storage for settings and the last test results. Data lives in this app's own
 * SharedPreferences file, is not backed up (allowBackup is false) and is removed on uninstall or
 * "Clear data". Nothing here is ever sent anywhere.
 */
class AppStorageModule(private val reactContext: ReactApplicationContext) :
    NativeAppStorageSpec(reactContext) {

    override fun getName(): String = NAME

    private val prefs by lazy { reactContext.getSharedPreferences(FILE, Context.MODE_PRIVATE) }

    override fun getItem(key: String): String? = prefs.getString(key, null)

    override fun setItem(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    override fun removeItem(key: String) {
        prefs.edit().remove(key).apply()
    }

    @Suppress("DEPRECATION")
    override fun getAppInfo(): WritableMap {
        val out = Arguments.createMap()
        val pm = reactContext.packageManager
        val pkg = reactContext.packageName
        val info = pm.getPackageInfo(pkg, 0)
        val app = reactContext.applicationInfo
        out.putString("versionName", info.versionName ?: "unknown")
        out.putDouble("versionCode", (if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()).toDouble())
        out.putString("packageName", pkg)
        out.putInt("targetSdk", app.targetSdkVersion)
        out.putInt("minSdk", app.minSdkVersion)
        out.putBoolean("debuggable", (app.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0)
        return out
    }

    companion object {
        const val NAME = "AppStorage"
        const val FILE = "andriodcheck_store"
    }
}
