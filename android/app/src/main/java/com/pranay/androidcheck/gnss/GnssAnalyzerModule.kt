package com.pranay.androidcheck.gnss

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.GnssStatus
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeGnssAnalyzerSpec

/**
 * GPS and GNSS diagnostics for the GPS analyzer.
 *
 * Privacy and lifecycle rules, all enforced here:
 *  - Nothing is registered until JavaScript calls startSession(), which only happens after the user taps Start.
 *  - stopSession() (and invalidate(), when the module is destroyed) unregisters BOTH listeners. At most one session exists.
 *  - Only the GPS provider is used (no network or fused location) and no cached "last known" location is ever read,
 *    so every location handed to JavaScript is a new GNSS-derived one.
 *  - Latitude, longitude and altitude are NEVER put in an event. Only accuracy, age and timing leave this class.
 *  - Foreground only: there is no service, and no background permission is used.
 */
class GnssAnalyzerModule(private val reactContext: ReactApplicationContext) : NativeGnssAnalyzerSpec(reactContext) {

    override fun getName(): String = NAME

    private val lm get() = reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private val handler = Handler(Looper.getMainLooper())

    private var statusCallback: GnssStatus.Callback? = null
    private var locationListener: LocationListener? = null
    private var sessionId = 0L
    private var startElapsedMs = 0.0

    private fun granted(p: String) = reactContext.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    override fun getStatus(promise: Promise) {
        try {
            val out = Arguments.createMap()
            val manager = lm
            out.putBoolean("fineGranted", granted(Manifest.permission.ACCESS_FINE_LOCATION))
            out.putBoolean("coarseGranted", granted(Manifest.permission.ACCESS_COARSE_LOCATION))
            val present = manager.allProviders.contains(LocationManager.GPS_PROVIDER)
            out.putBoolean("gpsProviderPresent", present)
            out.putBoolean(
                "gpsHardware",
                reactContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LOCATION_GPS),
            )
            try {
                val master = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    manager.isLocationEnabled
                } else {
                    manager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                        manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
                }
                out.putBoolean("locationEnabled", master)
            } catch (e: Exception) {
                out.putNull("locationEnabled")
            }
            try {
                if (present) out.putBoolean("gpsProviderEnabled", manager.isProviderEnabled(LocationManager.GPS_PROVIDER))
                else out.putBoolean("gpsProviderEnabled", false)
            } catch (e: Exception) {
                out.putNull("gpsProviderEnabled")
            }
            out.putBoolean("sessionActive", statusCallback != null)
            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_GNSS_STATUS", "Could not read location state")
        }
    }

    override fun startSession(sessionId: Double, promise: Promise) {
        val result = Arguments.createMap()
        try {
            stopInternal()
            if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
                result.putString("status", if (granted(Manifest.permission.ACCESS_COARSE_LOCATION)) "fineRequired" else "permissionRequired")
                promise.resolve(result)
                return
            }
            val manager = lm
            if (!manager.allProviders.contains(LocationManager.GPS_PROVIDER)) {
                result.putString("status", "noGpsProvider")
                promise.resolve(result)
                return
            }
            this.sessionId = sessionId.toLong()
            startElapsedMs = SystemClock.elapsedRealtimeNanos() / 1_000_000.0
            val id = this.sessionId

            val cb = object : GnssStatus.Callback() {
                override fun onSatelliteStatusChanged(status: GnssStatus) {
                    if (id != this@GnssAnalyzerModule.sessionId) return
                    emit(statusEvent(id, status))
                }
            }
            val ll = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    if (id != this@GnssAnalyzerModule.sessionId) return
                    emit(locationEvent(id, location))
                }

                override fun onProviderEnabled(provider: String) = emitProvider(id, provider, true)
                override fun onProviderDisabled(provider: String) = emitProvider(id, provider, false)

                @Deprecated("Required on API levels below 29; never called on newer ones.")
                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
            }
            try {
                manager.registerGnssStatusCallback(cb, handler)
                statusCallback = cb
                manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, ll, Looper.getMainLooper())
                locationListener = ll
            } catch (e: SecurityException) {
                stopInternal()
                result.putString("status", "permissionRequired")
                promise.resolve(result)
                return
            }
            result.putString("status", "started")
            result.putDouble("startedAtMs", System.currentTimeMillis().toDouble())
            promise.resolve(result)
        } catch (e: Exception) {
            stopInternal()
            result.putString("status", "failed")
            promise.resolve(result)
        }
    }

    override fun stopSession() {
        stopInternal()
    }

    override fun invalidate() {
        stopInternal()
        super.invalidate()
    }

    /** Unregisters everything. Idempotent. */
    @Synchronized
    private fun stopInternal() {
        sessionId = 0
        val manager = try { lm } catch (e: Exception) { null }
        statusCallback?.let { try { manager?.unregisterGnssStatusCallback(it) } catch (e: Exception) { /* already gone */ } }
        locationListener?.let { try { manager?.removeUpdates(it) } catch (e: Exception) { /* already gone */ } }
        statusCallback = null
        locationListener = null
    }

    private fun emit(map: WritableMap) {
        try {
            reactContext.emitDeviceEvent(EVENT_NAME, map)
        } catch (e: Exception) {
            // JS side is gone; the session will be stopped by stopSession()/invalidate()
        }
    }

    private fun emitProvider(id: Long, provider: String, enabled: Boolean) {
        if (id != sessionId) return
        val m = Arguments.createMap()
        m.putString("type", "provider")
        m.putDouble("sessionId", id.toDouble())
        m.putString("provider", provider)
        m.putBoolean("enabled", enabled)
        emit(m)
    }

    private fun finiteOrNull(map: WritableMap, key: String, v: Float) {
        if (v.isNaN() || v.isInfinite()) map.putNull(key) else map.putDouble(key, v.toDouble())
    }

    private fun statusEvent(id: Long, status: GnssStatus): WritableMap {
        val sats = Arguments.createArray()
        for (i in 0 until status.satelliteCount) {
            val s = Arguments.createMap()
            s.putInt("constellation", status.getConstellationType(i))
            s.putInt("svid", status.getSvid(i))
            finiteOrNull(s, "cn0", status.getCn0DbHz(i))
            finiteOrNull(s, "elevation", status.getElevationDegrees(i))
            finiteOrNull(s, "azimuth", status.getAzimuthDegrees(i))
            s.putBoolean("used", status.usedInFix(i))
            if (status.hasCarrierFrequencyHz(i)) finiteOrNull(s, "carrierHz", status.getCarrierFrequencyHz(i)) else s.putNull("carrierHz")
            sats.pushMap(s)
        }
        val m = Arguments.createMap()
        m.putString("type", "status")
        m.putDouble("sessionId", id.toDouble())
        m.putDouble("atMs", System.currentTimeMillis().toDouble())
        m.putArray("satellites", sats)
        return m
    }

    /** Deliberately copies no latitude, longitude or altitude. */
    private fun locationEvent(id: Long, loc: Location): WritableMap {
        val m = Arguments.createMap()
        m.putString("type", "location")
        m.putDouble("sessionId", id.toDouble())
        m.putDouble("atMs", System.currentTimeMillis().toDouble())
        m.putString("provider", loc.provider ?: "")
        if (loc.hasAccuracy()) finiteOrNull(m, "accuracyM", loc.accuracy) else m.putNull("accuracyM")
        val fixMs = loc.elapsedRealtimeNanos / 1_000_000.0
        m.putDouble("ageMs", SystemClock.elapsedRealtimeNanos() / 1_000_000.0 - fixMs)
        m.putDouble("sinceStartMs", fixMs - startElapsedMs)
        @Suppress("DEPRECATION")
        val mock = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) loc.isMock else loc.isFromMockProvider
        m.putBoolean("mock", mock)
        return m
    }

    companion object {
        const val NAME = "GnssAnalyzer"
        const val EVENT_NAME = "AndriodCheckGnss"
    }
}
