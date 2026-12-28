package com.pranay.androidcheck.memoryinfo

import android.app.ActivityManager
import android.content.Context
import android.os.Debug
import android.os.Environment
import android.os.StatFs
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeMemoryInfoSpec
import java.io.File

/**
 * RAM, swap and storage numbers from official APIs and the files Android lets apps read.
 * Whatever cannot be read is sent as null; nothing is estimated here.
 *
 * Not available to normal apps (needs special access), so deliberately NOT attempted:
 * per-category storage (photos, apps, ...) and other apps' memory use.
 */
class MemoryInfoModule(private val reactContext: ReactApplicationContext) :
    NativeMemoryInfoSpec(reactContext) {

    override fun getName(): String = NAME

    override fun getMemoryInfo(promise: Promise) {
        try {
            val out = Arguments.createMap()

            // ---- RAM: ActivityManager (official API) ----------------------------------------
            val am = reactContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val mem = ActivityManager.MemoryInfo()
            am.getMemoryInfo(mem)
            out.putDouble("totalRamBytes", mem.totalMem.toDouble())
            out.putDouble("availableRamBytes", mem.availMem.toDouble())
            out.putDouble("lowMemoryThresholdBytes", mem.threshold.toDouble())
            out.putBoolean("lowMemory", mem.lowMemory)
            out.putBoolean("isLowRamDevice", am.isLowRamDevice)
            out.putInt("appHeapLimitMb", am.memoryClass)
            out.putInt("appLargeHeapLimitMb", am.largeMemoryClass)

            // ---- RAM breakdown + swap: /proc/meminfo (readable on most devices) --------------
            val proc = parseMeminfoKb()
            if (proc == null) {
                out.putNull("procMeminfoKb")
            } else {
                val m = Arguments.createMap()
                proc.forEach { (k, v) -> m.putDouble(k, v.toDouble()) }
                out.putMap("procMeminfoKb", m)
            }

            // ---- This app's own memory (other apps' memory is not readable) -----------------
            val dbg = Debug.MemoryInfo()
            Debug.getMemoryInfo(dbg)
            val rt = Runtime.getRuntime()
            val app = Arguments.createMap()
            app.putDouble("pssKb", dbg.totalPss.toDouble())
            app.putDouble("javaHeapUsedBytes", (rt.totalMemory() - rt.freeMemory()).toDouble())
            app.putDouble("javaHeapMaxBytes", rt.maxMemory().toDouble())
            out.putMap("thisApp", app)

            // ---- Storage volumes ------------------------------------------------------------
            val volumes = Arguments.createArray()
            addVolume(volumes, "internal", Environment.getDataDirectory())
            addVolume(volumes, "system", Environment.getRootDirectory())
            // Removable SD cards appear as extra app-specific dirs; index 0 is the internal one.
            reactContext.getExternalFilesDirs(null).filterNotNull().forEach { dir ->
                val removable = try { Environment.isExternalStorageRemovable(dir) } catch (e: Exception) { false }
                if (removable) addVolume(volumes, "sdcard", dir)
            }
            out.putArray("volumes", volumes)

            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_MEMORY", e.message, e)
        }
    }

    private fun addVolume(list: com.facebook.react.bridge.WritableArray, kind: String, dir: File) {
        try {
            val s = StatFs(dir.path)
            val v: WritableMap = Arguments.createMap()
            v.putString("kind", kind)
            v.putDouble("totalBytes", s.totalBytes.toDouble())
            v.putDouble("availableBytes", s.availableBytes.toDouble())
            list.pushMap(v)
        } catch (e: Exception) {
            // Volume missing or unreadable: skip it rather than report made-up numbers.
        }
    }

    /** "MemTotal:   3885424 kB" -> {"MemTotal": 3885424}. Null if the file is not readable. */
    private fun parseMeminfoKb(): Map<String, Long>? = try {
        val result = LinkedHashMap<String, Long>()
        File("/proc/meminfo").forEachLine { line ->
            val idx = line.indexOf(':')
            if (idx > 0) {
                val num = line.substring(idx + 1).trim().split(' ').firstOrNull()?.toLongOrNull()
                if (num != null) result[line.substring(0, idx).trim()] = num
            }
        }
        if (result.isEmpty()) null else result
    } catch (e: Exception) {
        null // blocked on some devices
    }

    companion object {
        const val NAME = "MemoryInfo"
    }
}
