package com.pranay.androidcheck.storageinfo

import android.app.usage.StorageStatsManager
import android.content.Context
import android.os.Environment
import android.os.StatFs
import android.os.storage.StorageManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeStorageInfoSpec
import java.io.File

/**
 * Storage sizes from official APIs. Whatever cannot be read is sent as null; nothing is estimated.
 *
 * It never lists, opens or measures the user's files. The only folders it adds up are this app's OWN private
 * folders, and only when Android's per-package statistics are refused. It needs no permission: it does not use
 * PACKAGE_USAGE_STATS, MANAGE_EXTERNAL_STORAGE or media access, and it never sends the user to Settings.
 */
class StorageInfoModule(private val reactContext: ReactApplicationContext) :
    NativeStorageInfoSpec(reactContext) {

    override fun getName(): String = NAME

    override fun getStorageInfo(promise: Promise) {
        try {
            val out = Arguments.createMap()
            out.put("data", pair { StatFs(Environment.getDataDirectory().path).let { it.totalBytes to it.availableBytes } })

            // StorageStatsManager (API 26+) reports the storage the way Android Settings counts it.
            out.put("statsManager", pair {
                val ssm = reactContext.getSystemService(Context.STORAGE_STATS_SERVICE) as StorageStatsManager
                ssm.getTotalBytes(StorageManager.UUID_DEFAULT) to ssm.getFreeBytes(StorageManager.UUID_DEFAULT)
            })

            val fs = filesystemOfData()
            if (fs == null) out.putNull("filesystem") else out.putString("filesystem", fs)

            val removable = Arguments.createArray()
            try {
                reactContext.getExternalFilesDirs(null).filterNotNull().forEach { dir ->
                    val isRemovable = try { Environment.isExternalStorageRemovable(dir) } catch (e: Exception) { false }
                    if (isRemovable) {
                        try {
                            val s = StatFs(dir.path)
                            val m = Arguments.createMap()
                            m.putDouble("totalBytes", s.totalBytes.toDouble())
                            m.putDouble("availableBytes", s.availableBytes.toDouble())
                            removable.pushMap(m)
                        } catch (e: Exception) {
                            // unreadable volume: skipped, not guessed
                        }
                    }
                }
            } catch (e: Exception) {
                // no external folders reported
            }
            out.putArray("removable", removable)

            val app = ownAppStorage()
            if (app.first == null) out.putNull("app") else out.putMap("app", app.first)
            if (app.second == null) out.putNull("appReason") else out.putString("appReason", app.second)

            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_STORAGE", e.message, e)
        }
    }

    private fun WritableMap.put(key: String, value: WritableMap?) {
        if (value == null) putNull(key) else putMap(key, value)
    }

    /** (total, available) as a map, or null when the read fails or gives nothing usable. */
    private fun pair(read: () -> Pair<Long, Long>): WritableMap? = try {
        val (total, available) = read()
        if (total <= 0L || available < 0L) {
            null
        } else {
            Arguments.createMap().also {
                it.putDouble("totalBytes", total.toDouble())
                it.putDouble("availableBytes", available.toDouble())
            }
        }
    } catch (e: Exception) {
        null
    }

    /** Filesystem type of the partition that holds /data, from /proc/mounts. Null when the file is not readable. */
    private fun filesystemOfData(): String? = try {
        var best: Pair<Int, String>? = null
        File("/proc/mounts").forEachLine { line ->
            val parts = line.split(' ')
            if (parts.size >= 3) {
                val mount = parts[1]
                if ((mount == "/data" || mount == "/data/") && (best == null || mount.length >= best!!.first)) {
                    best = mount.length to parts[2]
                }
            }
        }
        best?.second?.takeIf { it.isNotBlank() }
    } catch (e: Exception) {
        null
    }

    /** This app only. Returns the map, or null plus the reason. */
    private fun ownAppStorage(): Pair<WritableMap?, String?> {
        var reason: String? = null
        try {
            val ssm = reactContext.getSystemService(Context.STORAGE_STATS_SERVICE) as StorageStatsManager
            val stats = ssm.queryStatsForPackage(
                StorageManager.UUID_DEFAULT,
                reactContext.packageName,
                android.os.Process.myUserHandle(),
            )
            val m = Arguments.createMap()
            m.putString("source", "storageStats")
            m.putDouble("codeBytes", stats.appBytes.toDouble())
            m.putDouble("dataBytes", stats.dataBytes.toDouble())
            m.putDouble("cacheBytes", stats.cacheBytes.toDouble())
            return m to null
        } catch (e: SecurityException) {
            reason = "Android refused to share this app's statistics."
        } catch (e: Exception) {
            reason = "Android could not provide this app's statistics."
        }
        // Fallback: add up this app's own private folders (never anyone else's files).
        return try {
            val cache = folderSize(reactContext.cacheDir) + (reactContext.externalCacheDir?.let { folderSize(it) } ?: 0L)
            val dataRoot = reactContext.filesDir.parentFile
            val total = if (dataRoot != null) folderSize(dataRoot) else folderSize(reactContext.filesDir)
            val m = Arguments.createMap()
            m.putString("source", "appDirectories")
            m.putNull("codeBytes")
            m.putDouble("dataBytes", (total - folderSize(reactContext.cacheDir)).coerceAtLeast(0L).toDouble())
            m.putDouble("cacheBytes", cache.toDouble())
            m to null
        } catch (e: Exception) {
            null to reason
        }
    }

    /** Sum of file sizes under one of THIS APP's folders. Stops at a sane limit so a huge folder cannot stall the app. */
    private fun folderSize(dir: File?, limit: Int = 50_000): Long {
        if (dir == null || !dir.exists()) return 0L
        var total = 0L
        var seen = 0
        val stack = ArrayDeque<File>()
        stack.add(dir)
        while (stack.isNotEmpty() && seen < limit) {
            val f = stack.removeLast()
            val children = f.listFiles()
            if (children == null) {
                total += f.length()
                seen++
                continue
            }
            for (c in children) {
                seen++
                if (c.isDirectory) stack.add(c) else total += c.length()
            }
        }
        return total
    }

    companion object {
        const val NAME = "StorageInfo"
    }
}
