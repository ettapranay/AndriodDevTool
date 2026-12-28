package com.pranay.androidcheck.batteryinfo

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeBatteryInfoSpec

/**
 * Battery data from official APIs only: the sticky ACTION_BATTERY_CHANGED broadcast (no permission,
 * no receiver registration) and BatteryManager properties.
 *
 * Values are passed through RAW where manufacturers disagree (current units/sign);
 * the JS layer normalises and labels them as approximate. Anything unsupported is null.
 */
class BatteryInfoModule(private val reactContext: ReactApplicationContext) :
    NativeBatteryInfoSpec(reactContext) {

    override fun getName(): String = NAME

    override fun getBatteryInfo(promise: Promise) {
        try {
            val bm = reactContext.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
            val intent: Intent? =
                reactContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val out = Arguments.createMap()

            // ---- from the broadcast -------------------------------------------------------
            val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            if (level >= 0 && scale > 0) out.putInt("percent", level * 100 / scale) else out.putNull("percent")

            val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
            out.putString(
                "status",
                when (status) {
                    BatteryManager.BATTERY_STATUS_CHARGING -> "charging"
                    BatteryManager.BATTERY_STATUS_DISCHARGING -> "discharging"
                    BatteryManager.BATTERY_STATUS_FULL -> "full"
                    BatteryManager.BATTERY_STATUS_NOT_CHARGING -> "notCharging"
                    else -> "unknown"
                },
            )

            // This is Android's own health report, NOT a capacity measurement.
            val health = intent?.getIntExtra(BatteryManager.EXTRA_HEALTH, -1) ?: -1
            out.putString(
                "health",
                when (health) {
                    BatteryManager.BATTERY_HEALTH_GOOD -> "good"
                    BatteryManager.BATTERY_HEALTH_OVERHEAT -> "overheat"
                    BatteryManager.BATTERY_HEALTH_DEAD -> "dead"
                    BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE -> "overVoltage"
                    BatteryManager.BATTERY_HEALTH_UNSPECIFIED_FAILURE -> "failure"
                    BatteryManager.BATTERY_HEALTH_COLD -> "cold"
                    else -> "unknown"
                },
            )

            val plugged = intent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
            val sources = Arguments.createArray()
            if (plugged and BatteryManager.BATTERY_PLUGGED_AC != 0) sources.pushString("ac")
            if (plugged and BatteryManager.BATTERY_PLUGGED_USB != 0) sources.pushString("usb")
            if (plugged and BatteryManager.BATTERY_PLUGGED_WIRELESS != 0) sources.pushString("wireless")
            if (plugged and 8 != 0) sources.pushString("dock") // BATTERY_PLUGGED_DOCK (API 33)
            out.putArray("chargingSources", sources)

            out.putString("technology", intent?.getStringExtra(BatteryManager.EXTRA_TECHNOLOGY)?.ifBlank { null })

            val voltage = intent?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, -1) ?: -1
            if (voltage > 0) out.putInt("voltageMv", voltage) else out.putNull("voltageMv")

            // EXTRA_TEMPERATURE is tenths of a degree Celsius.
            val temp = intent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
            if (temp != Int.MIN_VALUE) out.putDouble("temperatureC", temp / 10.0) else out.putNull("temperatureC")

            // Charger limits are undocumented-but-stable extras; absent on many devices.
            putPositiveInt(out, "maxChargingCurrentUa", intent, "max_charging_current")
            putPositiveInt(out, "maxChargingVoltageUv", intent, "max_charging_voltage")

            // Cycle count in the broadcast exists from Android 14 (API 34).
            if (Build.VERSION.SDK_INT >= 34) {
                val cycles = intent?.getIntExtra(BatteryManager.EXTRA_CYCLE_COUNT, -1) ?: -1
                if (cycles >= 0) out.putInt("cycleCount", cycles) else out.putNull("cycleCount")
            } else {
                out.putNull("cycleCount")
            }

            // ---- from BatteryManager properties (Int.MIN_VALUE / Long.MIN_VALUE = unsupported) -
            putPropertyLong(out, "chargeCounterUah", bm, BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER)
            putPropertyLong(out, "currentNowRaw", bm, BatteryManager.BATTERY_PROPERTY_CURRENT_NOW)
            putPropertyLong(out, "currentAverageRaw", bm, BatteryManager.BATTERY_PROPERTY_CURRENT_AVERAGE)
            putPropertyLong(out, "energyCounterNwh", bm, BatteryManager.BATTERY_PROPERTY_ENERGY_COUNTER)

            // State-of-health percentage property exists from API 34 and is rarely implemented.
            val soh = if (Build.VERSION.SDK_INT >= 34) {
                safe { bm.getIntProperty(BATTERY_PROPERTY_STATE_OF_HEALTH) }
            } else {
                null
            }
            if (soh != null && soh > 0 && soh != Int.MIN_VALUE) out.putInt("stateOfHealthPercent", soh) else out.putNull("stateOfHealthPercent")

            // computeChargeTimeRemaining() needs the signature-level BATTERY_STATS permission on
            // many builds; a SecurityException is treated as "not available to apps", not an error.
            val remainingMs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                safe { bm.computeChargeTimeRemaining() } // -1 when unknown / not charging
            } else {
                null
            }
            if (remainingMs != null && remainingMs > 0) out.putDouble("chargeTimeRemainingMs", remainingMs.toDouble()) else out.putNull("chargeTimeRemainingMs")

            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_BATTERY", e.message, e)
        }
    }

    private fun putPositiveInt(out: WritableMap, key: String, intent: Intent?, extra: String) {
        val v = intent?.getIntExtra(extra, -1) ?: -1
        if (v > 0) out.putInt(key, v) else out.putNull(key)
    }

    private fun putPropertyLong(out: WritableMap, key: String, bm: BatteryManager, id: Int) {
        val v = safe { bm.getLongProperty(id) }
        // Unsupported properties return Long.MIN_VALUE; 0 for current/energy means "not measured".
        if (v == null || v == Long.MIN_VALUE) out.putNull(key) else out.putDouble(key, v.toDouble())
    }

    /** Runs one optional read; a blocked or failing value becomes null instead of failing everything. */
    private inline fun <T> safe(block: () -> T): T? = try {
        block()
    } catch (e: Exception) {
        null // SecurityException (permission only the system holds), or the HAL threw
    }

    companion object {
        const val NAME = "BatteryInfo"
        private const val BATTERY_PROPERTY_STATE_OF_HEALTH = 10 // BatteryManager constant, API 34
    }
}
