package com.pranay.androidcheck.nfc

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.nfc.NdefRecord
import android.nfc.NfcAdapter
import android.nfc.NfcManager
import android.nfc.Tag
import android.nfc.tech.MifareClassic
import android.nfc.tech.Ndef
import android.nfc.tech.NdefFormatable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeNfcInfoSpec
import java.lang.ref.WeakReference

/**
 * NFC diagnostics for the NFC analyzer.
 *
 * Privacy and lifecycle rules, all enforced here:
 *  - NFC is never switched on or off, and nothing is written, formatted, emulated or authenticated.
 *  - Reader mode is enabled only by startScan() (called after the user taps Start NFC scan). stopScan(), the time limit,
 *    NFC being switched off, the host (app) pausing or being destroyed, and invalidate() all disable it. One session at a time.
 *  - A tag's identifier (Tag.getId()), serial number and payload are NEVER read. The tag is not even connected to: only
 *    information Android already cached when it discovered the tag is used (technology names, NDEF type, maximum size,
 *    writable flag, record kinds). No payload byte and no URI is copied. IsoDep (payment and credential cards) is never opened.
 *  - Foreground only: there is no service, no foreground-dispatch intent filter and no background permission.
 */
class NfcInfoModule(private val reactContext: ReactApplicationContext) :
    NativeNfcInfoSpec(reactContext), LifecycleEventListener {

    override fun getName(): String = NAME

    private val main = Handler(Looper.getMainLooper())
    private val sdk = Build.VERSION.SDK_INT

    @Volatile private var scanId = 0L
    private var scanEndsAtMs = 0L
    private var readerActivity: WeakReference<Activity>? = null
    private var callback: NfcAdapter.ReaderCallback? = null
    private var ticker: Runnable? = null

    init {
        reactContext.addLifecycleEventListener(this)
    }

    private val adapter: NfcAdapter?
        get() = try {
            (reactContext.getSystemService(Context.NFC_SERVICE) as? NfcManager)?.defaultAdapter
        } catch (e: Exception) {
            null
        }

    private fun putBoolOrNull(map: WritableMap, key: String, read: () -> Boolean) {
        try {
            map.putBoolean(key, read())
        } catch (e: Exception) {
            map.putNull(key)
        }
    }

    private fun enabled(a: NfcAdapter?): Boolean? = try {
        a?.isEnabled
    } catch (e: Exception) {
        null
    }

    override fun getStatus(promise: Promise) {
        try {
            val pm = reactContext.packageManager
            val a = adapter
            val out = Arguments.createMap()
            out.putInt("sdk", sdk)
            out.putBoolean("featureNfc", pm.hasSystemFeature(PackageManager.FEATURE_NFC))
            out.putBoolean("featureHce", pm.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION))
            out.putBoolean("adapterPresent", a != null)
            val on = enabled(a)
            if (a == null || on == null) out.putNull("enabled") else out.putBoolean("enabled", on)
            // Android's public API gives enabled / disabled only; in-between states are not exposed to apps, so they are never invented.
            val state: String = when {
                a == null -> "unavailable"
                on == null -> "unknown"
                on -> "on"
                else -> "off"
            }
            out.putString("state", state)
            out.putBoolean("activityAvailable", reactContext.currentActivity != null)
            out.putBoolean("scanning", callback != null)
            // Optional capabilities. null = Android does not report it on this version (or the call failed).
            if (a != null && sdk >= 29) putBoolOrNull(out, "secureNfcSupported") { a.isSecureNfcSupported } else out.putNull("secureNfcSupported")
            if (a != null && sdk >= 29 && on == true) putBoolOrNull(out, "secureNfcEnabled") { a.isSecureNfcEnabled } else out.putNull("secureNfcEnabled")
            if (a != null && sdk >= 34) putBoolOrNull(out, "readerOptionSupported") { a.isReaderOptionSupported } else out.putNull("readerOptionSupported")
            if (a != null && sdk >= 34 && on == true) putBoolOrNull(out, "readerOptionEnabled") { a.isReaderOptionEnabled } else out.putNull("readerOptionEnabled")
            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_NFC_STATUS", "Could not read NFC state")
        }
    }

    // ---------------------------------------------------------------- reader mode

    override fun startScan(scanId: Double, maxMs: Double, promise: Promise) {
        val result = Arguments.createMap()
        main.post {
            try {
                stopScanInternal()
                val a = adapter
                val activity = reactContext.currentActivity
                val status = when {
                    !reactContext.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC) || a == null -> "unsupported"
                    enabled(a) != true -> "nfcDisabled"
                    activity == null -> "noActivity"
                    else -> "ok"
                }
                if (status != "ok") {
                    result.putString("status", status)
                    promise.resolve(result)
                    return@post
                }
                val id = scanId.toLong()
                this.scanId = id
                scanEndsAtMs = System.currentTimeMillis() + maxMs.toLong().coerceIn(1000L, 300_000L)
                val cb = NfcAdapter.ReaderCallback { tag ->
                    // Runs on an NFC binder thread. A stale callback (session already ended or replaced) is dropped.
                    if (id != this.scanId) return@ReaderCallback
                    emitTag(id, tag)
                }
                // Technologies A, B, F and V. The platform also does its own NDEF check, which is what makes the Ndef
                // technology visible; the tag is not connected to by this app.
                val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
                    NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V
                try {
                    a!!.enableReaderMode(activity!!, cb, flags, Bundle())
                    callback = cb
                    readerActivity = WeakReference(activity)
                } catch (e: IllegalStateException) {
                    stopScanInternal()
                    result.putString("status", "noActivity")
                    promise.resolve(result)
                    return@post
                }
                startTicker(id)
                result.putString("status", "started")
                result.putDouble("startedAtMs", System.currentTimeMillis().toDouble())
                promise.resolve(result)
            } catch (e: Exception) {
                stopScanInternal()
                result.putString("status", "failed")
                promise.resolve(result)
            }
        }
    }

    /**
     * Builds the event from information Android already cached. It never calls Tag.getId(), never connects, never reads
     * a payload and never opens IsoDep. Record kinds come from the record's TNF and type field only.
     */
    private fun emitTag(id: Long, tag: Tag) {
        try {
            val m = Arguments.createMap()
            m.putString("type", "tag")
            m.putDouble("scanId", id.toDouble())
            m.putDouble("atMs", System.currentTimeMillis().toDouble())
            val techs = Arguments.createArray()
            for (t in tag.techList) techs.pushString(t.substringAfterLast('.'))
            m.putArray("techs", techs)

            val ndef = try { Ndef.get(tag) } catch (e: Exception) { null }
            if (ndef == null) {
                m.putNull("ndef")
            } else {
                val n = Arguments.createMap()
                n.putString("ndefType", ndef.type ?: "")
                n.putInt("maxSize", ndef.maxSize)
                putBoolOrNull(n, "writable") { ndef.isWritable }
                val msg = try { ndef.cachedNdefMessage } catch (e: Exception) { null }
                if (msg == null) {
                    n.putNull("records")
                    n.putNull("usedBytes")
                } else {
                    val kinds = Arguments.createArray()
                    for (r in msg.records) kinds.pushString(recordKind(r))
                    n.putArray("records", kinds)
                    n.putInt("usedBytes", msg.byteArrayLength)
                }
                m.putMap("ndef", n)
            }
            m.putBoolean("formatable", try { NdefFormatable.get(tag) != null } catch (e: Exception) { false })
            val mifare = try { MifareClassic.get(tag)?.size } catch (e: Exception) { null }
            if (mifare == null) m.putNull("mifareClassicSize") else m.putInt("mifareClassicSize", mifare)
            m.putBoolean("isoDep", tag.techList.any { it.endsWith(".IsoDep") })
            emit(m)
        } catch (e: Exception) {
            val m = Arguments.createMap()
            m.putString("type", "error")
            m.putDouble("scanId", id.toDouble())
            m.putString("reason", "tagRead")
            emit(m)
        }
    }

    /** A coarse, content-free label for one NDEF record: its TNF category, and for well-known records the type letters. */
    private fun recordKind(r: NdefRecord): String = when (r.tnf) {
        NdefRecord.TNF_EMPTY -> "empty"
        NdefRecord.TNF_WELL_KNOWN -> when {
            r.type.contentEquals(NdefRecord.RTD_URI) -> "wellKnownUri"
            r.type.contentEquals(NdefRecord.RTD_TEXT) -> "wellKnownText"
            r.type.contentEquals(NdefRecord.RTD_SMART_POSTER) -> "wellKnownSmartPoster"
            else -> "wellKnownOther"
        }
        NdefRecord.TNF_MIME_MEDIA -> "mime"
        NdefRecord.TNF_ABSOLUTE_URI -> "absoluteUri"
        NdefRecord.TNF_EXTERNAL_TYPE -> "external"
        NdefRecord.TNF_UNCHANGED -> "unchanged"
        else -> "unknown"
    }

    /** Every 500 ms: ends the session on the time limit, NFC switched off, or the activity going away. */
    private fun startTicker(id: Long) {
        val tick = object : Runnable {
            override fun run() {
                if (id != scanId || callback == null) return
                val ended = when {
                    System.currentTimeMillis() >= scanEndsAtMs -> "timeLimit"
                    enabled(adapter) != true -> "nfcDisabled"
                    readerActivity?.get() == null -> "activityLost"
                    else -> null
                }
                if (ended != null) {
                    stopScanInternal()
                    val e = Arguments.createMap()
                    e.putString("type", "ended")
                    e.putDouble("scanId", id.toDouble())
                    e.putString("reason", ended)
                    emit(e)
                    return
                }
                main.postDelayed(this, 500L)
            }
        }
        ticker = tick
        main.postDelayed(tick, 500L)
    }

    override fun stopScan() {
        main.post { stopScanInternal() }
    }

    override fun openNfcSettings(promise: Promise) {
        val result = Arguments.createMap()
        main.post {
            var opened = false
            for (action in arrayOf(Settings.ACTION_NFC_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS)) {
                try {
                    val intent = Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    val a = reactContext.currentActivity
                    if (a != null) a.startActivity(intent) else reactContext.startActivity(intent)
                    opened = true
                    break
                } catch (e: ActivityNotFoundException) {
                    // try the next screen
                } catch (e: Exception) {
                    // try the next screen
                }
            }
            result.putString("status", if (opened) "opened" else "unavailable")
            promise.resolve(result)
        }
    }

    // ---------------------------------------------------------------- lifecycle

    override fun onHostResume() {}

    override fun onHostPause() {
        endBecauseHostLeft()
    }

    override fun onHostDestroy() {
        endBecauseHostLeft()
    }

    private fun endBecauseHostLeft() {
        val id = scanId
        if (callback == null) return
        stopScanInternal()
        val e = Arguments.createMap()
        e.putString("type", "ended")
        e.putDouble("scanId", id.toDouble())
        e.putString("reason", "background")
        emit(e)
    }

    override fun invalidate() {
        try {
            reactContext.removeLifecycleEventListener(this)
        } catch (e: Exception) {
            // already removed
        }
        stopScanInternal()
        super.invalidate()
    }

    /** Disables reader mode and drops the callback. Idempotent. */
    @Synchronized
    private fun stopScanInternal() {
        ticker?.let { main.removeCallbacks(it) }
        ticker = null
        scanId = 0
        val cb = callback
        callback = null
        if (cb != null) {
            val activity = readerActivity?.get() ?: reactContext.currentActivity
            try {
                if (activity != null) adapter?.disableReaderMode(activity)
            } catch (e: Exception) {
                // the activity is gone or NFC is off: Android has already released reader mode
            }
        }
        readerActivity = null
    }

    private fun emit(map: WritableMap) {
        try {
            reactContext.emitDeviceEvent(EVENT_NAME, map)
        } catch (e: Exception) {
            // JS side is gone; stopScan()/invalidate() will clean up
        }
    }

    companion object {
        const val NAME = "NfcInfo"
        const val EVENT_NAME = "AndriodCheckNfc"
    }
}
