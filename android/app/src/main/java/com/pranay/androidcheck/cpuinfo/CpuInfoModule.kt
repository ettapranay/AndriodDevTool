package com.pranay.androidcheck.cpuinfo

import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.pranay.androidcheck.NativeCpuInfoSpec
import java.io.File

/**
 * CPU information from sysfs and /proc files that Android lets normal apps read.
 * Every read is wrapped: if SELinux or the manufacturer blocks a file, the value is
 * sent as null and the UI explains it. Nothing is ever guessed here.
 *
 * Notes from testing on a real device:
 *  - /proc/stat and /sys/class/thermal are blocked for apps (Android 8+), so system CPU load
 *    is estimated in JS from cpuidle residency, and CPU temperature is reported unavailable.
 */
class CpuInfoModule(private val reactContext: ReactApplicationContext) :
    NativeCpuInfoSpec(reactContext) {

    override fun getName(): String = NAME

    private fun read(path: String): String? = try {
        File(path).readText().trim().ifEmpty { null }
    } catch (e: Exception) {
        null // blocked by SELinux, missing on this kernel, or the core is offline
    }

    private fun readLong(path: String): Long? = read(path)?.toLongOrNull()

    private fun cpuDir(i: Int) = "/sys/devices/system/cpu/cpu$i"

    /** "0-7" or "0,2-3" -> number of CPUs. */
    private fun coreCount(): Int {
        val present = read("/sys/devices/system/cpu/present")
        if (present != null) {
            var max = -1
            present.split(',').forEach { part ->
                val bounds = part.split('-').mapNotNull { it.trim().toIntOrNull() }
                if (bounds.isNotEmpty()) max = maxOf(max, bounds.last())
            }
            if (max >= 0) return max + 1
        }
        return Runtime.getRuntime().availableProcessors()
    }

    override fun getStaticInfo(promise: Promise) {
        try {
            val count = coreCount()
            val cpuinfo = parseCpuInfo()

            val cores = Arguments.createArray()
            for (i in 0 until count) {
                val m = Arguments.createMap()
                val f = "${cpuDir(i)}/cpufreq"
                m.putInt("index", i)
                putLongOrNull(m, "minKhz", readLong("$f/cpuinfo_min_freq"))
                putLongOrNull(m, "maxKhz", readLong("$f/cpuinfo_max_freq"))
                m.putString("governor", read("$f/scaling_governor"))
                m.putString("relatedCpus", read("$f/related_cpus"))
                val steps = Arguments.createArray()
                read("$f/scaling_available_frequencies")?.split(' ')
                    ?.mapNotNull { it.toLongOrNull() }?.forEach { steps.pushDouble(it.toDouble()) }
                m.putArray("availableKhz", steps)
                val info = cpuinfo.cores[i]
                m.putString("implementer", info?.get("CPU implementer"))
                m.putString("part", info?.get("CPU part"))
                cores.pushMap(m)
            }

            val abis = Arguments.createArray()
            Build.SUPPORTED_ABIS.forEach { abis.pushString(it) }

            val features = Arguments.createArray()
            cpuinfo.features.forEach { features.pushString(it) }

            val result = Arguments.createMap()
            result.putArray("cores", cores)
            result.putArray("features", features)
            result.putArray("supportedAbis", abis)
            result.putBoolean("is64Bit", Build.SUPPORTED_64_BIT_ABIS.isNotEmpty())
            result.putBoolean("cpuinfoReadable", cpuinfo.readable)
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("E_CPU_STATIC", e.message, e)
        }
    }

    override fun getSample(promise: Promise) {
        try {
            val count = coreCount()
            val cores = Arguments.createArray()
            for (i in 0 until count) {
                val m = Arguments.createMap()
                m.putInt("index", i)
                putLongOrNull(m, "curKhz", readLong("${cpuDir(i)}/cpufreq/scaling_cur_freq"))
                putLongOrNull(m, "idleUs", totalIdleMicros(i))
                cores.pushMap(m)
            }

            val result = Arguments.createMap()
            result.putDouble("timestampUs", SystemClock.elapsedRealtimeNanos() / 1000.0)
            result.putArray("cores", cores)
            putThermal(result)
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("E_CPU_SAMPLE", e.message, e)
        }
    }

    /**
     * Sum of time spent in every cpuidle state of one core, in microseconds (cumulative).
     * JS turns two samples into load: load = 1 - (idle delta / wall-clock delta).
     */
    private fun totalIdleMicros(core: Int): Long? {
        val dirs = File("${cpuDir(core)}/cpuidle").listFiles { f -> f.name.startsWith("state") }
            ?: return null
        var total = 0L
        var any = false
        for (d in dirs) {
            val t = readLong("${d.path}/time")
            if (t != null) {
                total += t
                any = true
            }
        }
        return if (any) total else null
    }

    /** Official thermal API: a coarse status, not a temperature. */
    private fun putThermal(out: com.facebook.react.bridge.WritableMap) {
        val pm = reactContext.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            out.putString(
                "thermalStatus",
                when (pm.currentThermalStatus) {
                    PowerManager.THERMAL_STATUS_NONE -> "none"
                    PowerManager.THERMAL_STATUS_LIGHT -> "light"
                    PowerManager.THERMAL_STATUS_MODERATE -> "moderate"
                    PowerManager.THERMAL_STATUS_SEVERE -> "severe"
                    PowerManager.THERMAL_STATUS_CRITICAL -> "critical"
                    PowerManager.THERMAL_STATUS_EMERGENCY -> "emergency"
                    PowerManager.THERMAL_STATUS_SHUTDOWN -> "shutdown"
                    else -> null
                },
            )
        } else {
            out.putNull("thermalStatus")
        }
        // Headroom is NaN when the device does not support it.
        val headroom = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try { pm.getThermalHeadroom(0) } catch (e: Exception) { Float.NaN }
        } else {
            Float.NaN
        }
        if (headroom.isNaN()) out.putNull("thermalHeadroom") else out.putDouble("thermalHeadroom", headroom.toDouble())
    }

    private fun putLongOrNull(m: com.facebook.react.bridge.WritableMap, key: String, v: Long?) {
        if (v == null) m.putNull(key) else m.putDouble(key, v.toDouble())
    }

    private class ParsedCpuInfo(
        val readable: Boolean,
        val cores: Map<Int, Map<String, String>>,
        val features: List<String>,
    )

    /** Parses /proc/cpuinfo into per-processor key/value maps (ARM) plus the feature list. */
    private fun parseCpuInfo(): ParsedCpuInfo {
        val text = read("/proc/cpuinfo") ?: return ParsedCpuInfo(false, emptyMap(), emptyList())
        val cores = HashMap<Int, MutableMap<String, String>>()
        var current: MutableMap<String, String>? = null
        var features: List<String> = emptyList()
        for (line in text.lineSequence()) {
            val idx = line.indexOf(':')
            if (idx < 0) continue
            val key = line.substring(0, idx).trim()
            val value = line.substring(idx + 1).trim()
            if (key == "processor") {
                val n = value.toIntOrNull() ?: continue
                current = HashMap<String, String>().also { cores[n] = it }
            } else {
                current?.put(key, value)
                if ((key == "Features" || key == "flags") && features.isEmpty()) {
                    features = value.split(' ').filter { it.isNotBlank() }
                }
            }
        }
        return ParsedCpuInfo(true, cores, features)
    }

    companion object {
        const val NAME = "CpuInfo"
    }
}
