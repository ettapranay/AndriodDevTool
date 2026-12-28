package com.pranay.androidcheck.hardwareinfo

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.os.SystemClock
import android.util.DisplayMetrics
import android.view.WindowManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeHardwareInfoSpec

/**
 * Reads device information from official Android APIs only.
 * Anything Android does not report is sent to JS as null (never a made-up value);
 * the JS layer turns null into "Unavailable" with a reason.
 */
class HardwareInfoModule(private val reactContext: ReactApplicationContext) :
    NativeHardwareInfoSpec(reactContext) {

    override fun getName(): String = NAME

    override fun getStaticInfo(promise: Promise) {
        try {
            val map = Arguments.createMap()

            map.putString("manufacturer", Build.MANUFACTURER)
            map.putString("brand", Build.BRAND)
            map.putString("model", Build.MODEL)
            map.putString("codename", Build.DEVICE)
            map.putString("product", Build.PRODUCT)
            map.putString("board", Build.BOARD)
            map.putString("hardware", Build.HARDWARE)

            map.putString("androidVersion", Build.VERSION.RELEASE)
            map.putInt("apiLevel", Build.VERSION.SDK_INT)
            map.putString("securityPatch", Build.VERSION.SECURITY_PATCH.ifBlank { null })
            map.putString("buildId", Build.DISPLAY)

            // SOC_MODEL / SOC_MANUFACTURER exist from API 31 only.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                map.putString("socManufacturer", Build.SOC_MANUFACTURER.takeUnless { it == Build.UNKNOWN })
                map.putString("socModel", Build.SOC_MODEL.takeUnless { it == Build.UNKNOWN })
            } else {
                map.putNull("socManufacturer")
                map.putNull("socModel")
            }

            val abis = Arguments.createArray()
            Build.SUPPORTED_ABIS.forEach { abis.pushString(it) }
            map.putArray("supportedAbis", abis)
            map.putBoolean("is64Bit", Build.SUPPORTED_64_BIT_ABIS.isNotEmpty())
            map.putInt("cpuCores", Runtime.getRuntime().availableProcessors())

            val mem = ActivityManager.MemoryInfo()
            (reactContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(mem)
            map.putDouble("totalRamBytes", mem.totalMem.toDouble())

            putDisplay(map)
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("E_STATIC_INFO", e.message, e)
        }
    }

    override fun getLiveStatus(promise: Promise) {
        try {
            val map = Arguments.createMap()

            val mem = ActivityManager.MemoryInfo()
            (reactContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(mem)
            map.putDouble("totalRamBytes", mem.totalMem.toDouble())
            map.putDouble("availableRamBytes", mem.availMem.toDouble())

            val stat = StatFs(Environment.getDataDirectory().path)
            map.putDouble("storageTotalBytes", stat.totalBytes.toDouble())
            map.putDouble("storageAvailableBytes", stat.availableBytes.toDouble())

            map.putDouble("uptimeMs", SystemClock.elapsedRealtime().toDouble())
            // uptimeMillis() excludes deep sleep; the difference is time spent in deep sleep.
            map.putDouble("awakeMs", SystemClock.uptimeMillis().toDouble())

            putBattery(map)
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("E_LIVE_STATUS", e.message, e)
        }
    }

    /** Sticky ACTION_BATTERY_CHANGED needs no permission and no receiver registration. */
    private fun putBattery(map: WritableMap) {
        val intent: Intent? =
            reactContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val temp = intent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1

        if (level >= 0 && scale > 0) map.putInt("batteryPercent", level * 100 / scale) else map.putNull("batteryPercent")
        // EXTRA_TEMPERATURE is tenths of a degree Celsius.
        if (temp != Int.MIN_VALUE) map.putDouble("batteryTempC", temp / 10.0) else map.putNull("batteryTempC")
        map.putString(
            "batteryStatus",
            when (status) {
                BatteryManager.BATTERY_STATUS_CHARGING -> "charging"
                BatteryManager.BATTERY_STATUS_DISCHARGING -> "discharging"
                BatteryManager.BATTERY_STATUS_FULL -> "full"
                BatteryManager.BATTERY_STATUS_NOT_CHARGING -> "notCharging"
                else -> "unknown"
            },
        )
    }

    @Suppress("DEPRECATION")
    private fun putDisplay(map: WritableMap) {
        val wm = reactContext.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val metrics = DisplayMetrics()
        // getRealMetrics gives the full panel size including system bars.
        wm.defaultDisplay.getRealMetrics(metrics)
        map.putInt("screenWidthPx", metrics.widthPixels)
        map.putInt("screenHeightPx", metrics.heightPixels)
        map.putInt("densityDpi", metrics.densityDpi)
        map.putDouble("refreshRateHz", wm.defaultDisplay.refreshRate.toDouble())
    }

    companion object {
        const val NAME = "HardwareInfo"
    }
}
