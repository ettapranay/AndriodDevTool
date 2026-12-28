package com.pranay.androidcheck.sensorinfo

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.pranay.androidcheck.NativeSensorInfoSpec

/**
 * Lists every sensor and streams live values to JS.
 *
 * Lifecycle: all listeners are unregistered when the app goes to the background
 * (onHostPause) and the ones that were running are re-registered on onHostResume,
 * so no sensor keeps draining the battery while the app is not visible.
 */
class SensorInfoModule(private val reactContext: ReactApplicationContext) :
    NativeSensorInfoSpec(reactContext), LifecycleEventListener {

    private class Active(val sensor: Sensor, val intervalMs: Long) {
        var listener: SensorEventListener? = null
        var lastEmitMs = 0L
        /** Gyroscope only: rotation (radians) added up per axis since registration, from hardware timestamps. */
        val integral = DoubleArray(3)
        val lastRate = DoubleArray(3)
        var lastTsNs = 0L
    }

    private val sensorManager =
        reactContext.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val active = HashMap<Int, Active>() // sensorId -> state; guarded by `lock`
    private val lock = Any()
    private var thread: HandlerThread? = null
    private var handler: Handler? = null
    private var paused = false

    init {
        reactContext.addLifecycleEventListener(this)
    }

    override fun getName(): String = NAME

    // ---- listing ---------------------------------------------------------------------------

    override fun getSensors(promise: Promise) {
        try {
            val list = Arguments.createArray()
            sensorManager.getSensorList(Sensor.TYPE_ALL).forEachIndexed { index, s ->
                val m = Arguments.createMap()
                // Sensor.getId() is 0 for most built-in sensors (only dynamic sensors get real ids),
                // so the position in the system's sensor list is the identifier. It is stable
                // while the app runs, which is all the JS layer needs.
                m.putInt("id", index)
                m.putString("name", s.name)
                m.putString("vendor", s.vendor)
                m.putInt("version", s.version)
                m.putInt("type", s.type)
                m.putString("stringType", s.stringType)
                m.putDouble("maxRange", s.maximumRange.toDouble())
                m.putDouble("resolution", s.resolution.toDouble())
                m.putDouble("powerMa", s.power.toDouble())
                m.putDouble("minDelayUs", s.minDelay.toDouble()) // 0 = on-change, <0 = one-shot
                m.putDouble("maxDelayUs", s.maxDelay.toDouble())
                m.putInt("reportingMode", s.reportingMode)
                m.putBoolean("isWakeUp", s.isWakeUpSensor)
                m.putBoolean("isDynamic", s.isDynamicSensor)
                m.putInt("fifoMaxEventCount", s.fifoMaxEventCount)
                m.putInt("fifoReservedEventCount", s.fifoReservedEventCount)
                list.pushMap(m)
            }
            val out = Arguments.createMap()
            out.putArray("sensors", list)
            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_SENSORS", e.message, e)
        }
    }

    // ---- streaming -------------------------------------------------------------------------

    override fun startSensor(sensorId: Double, intervalMs: Double, promise: Promise) {
        val out = Arguments.createMap()
        try {
            val id = sensorId.toInt()
            val sensor = sensorManager.getSensorList(Sensor.TYPE_ALL).getOrNull(id) // id = list index
            if (sensor == null) {
                out.putString("status", "failed")
                out.putString("message", "Sensor not found")
                promise.resolve(out)
                return
            }
            // One-shot (trigger) sensors fire once and need a different API; no live stream exists.
            if (sensor.reportingMode == Sensor.REPORTING_MODE_ONE_SHOT) {
                out.putString("status", "notStreamable")
                promise.resolve(out)
                return
            }
            val permission = requiredPermission(sensor)
            if (permission != null && reactContext.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
                out.putString("status", "permissionRequired")
                out.putString("permission", permission)
                promise.resolve(out)
                return
            }

            synchronized(lock) {
                stopLocked(id)
                active[id] = Active(sensor, intervalMs.toLong().coerceAtLeast(0L))
                if (!paused) registerLocked(id)
            }
            out.putString("status", "started")
            promise.resolve(out)
        } catch (e: Exception) {
            out.putString("status", "failed")
            out.putString("message", e.message)
            promise.resolve(out)
        }
    }

    override fun stopSensor(sensorId: Double) {
        synchronized(lock) { stopLocked(sensorId.toInt()) }
    }

    override fun stopAll() {
        synchronized(lock) {
            active.keys.toList().forEach { stopLocked(it) }
        }
        quitThreadIfIdle()
    }

    /** Permission the platform requires before it delivers events for this sensor, if any. */
    private fun requiredPermission(sensor: Sensor): String? = when (sensor.type) {
        Sensor.TYPE_STEP_COUNTER, Sensor.TYPE_STEP_DETECTOR ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Manifest.permission.ACTIVITY_RECOGNITION else null
        else -> null
    }

    private fun ensureHandler(): Handler {
        var h = handler
        if (h == null) {
            val t = HandlerThread("androidcheck-sensors").also { it.start() }
            thread = t
            h = Handler(t.looper)
            handler = h
        }
        return h
    }

    /** Must hold `lock`. */
    private fun registerLocked(id: Int) {
        val a = active[id] ?: return
        if (a.listener != null) return
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                // Continuous sensors are throttled to the requested rate; on-change and
                // special-trigger sensors (steps, proximity...) are rare, so none are dropped.
                val isGyro = a.sensor.type == Sensor.TYPE_GYROSCOPE && event.values.size >= 3
                if (isGyro) {
                    // Add up every event, not only the ones passed on to JS, so fast turns are not under-counted.
                    // Trapezoid rule on the sensor's own timestamps; gaps over 1 s (sensor paused) are skipped.
                    if (a.lastTsNs != 0L) {
                        val dt = (event.timestamp - a.lastTsNs) / 1e9
                        if (dt > 0.0 && dt < 1.0) {
                            for (i in 0..2) a.integral[i] += 0.5 * (a.lastRate[i] + event.values[i]) * dt
                        }
                    }
                    for (i in 0..2) a.lastRate[i] = event.values[i].toDouble()
                    a.lastTsNs = event.timestamp
                }
                val now = SystemClock.elapsedRealtime()
                if (a.sensor.reportingMode == Sensor.REPORTING_MODE_CONTINUOUS && now - a.lastEmitMs < a.intervalMs) return
                a.lastEmitMs = now
                val values = Arguments.createArray()
                event.values.forEach { values.pushDouble(it.toDouble()) }
                val map = Arguments.createMap()
                map.putInt("sensorId", id)
                map.putArray("values", values)
                map.putInt("accuracy", event.accuracy)
                if (isGyro) {
                    val integral = Arguments.createArray()
                    a.integral.forEach { integral.pushDouble(it) }
                    map.putArray("integral", integral)
                }
                map.putDouble("timestampMs", now.toDouble())
                reactContext.emitDeviceEvent(EVENT_NAME, map)
            }

            override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit
        }
        // 20 Hz request (100 Hz for the gyroscope, whose rotation is added up natively); the system raises
        // it if the sensor cannot go that slow, and we throttle what reaches JS anyway.
        val periodUs = if (a.sensor.type == Sensor.TYPE_GYROSCOPE) 10_000 else 50_000
        val registered = sensorManager.registerListener(listener, a.sensor, periodUs, ensureHandler())
        if (registered) a.listener = listener
    }

    /** Must hold `lock`. */
    private fun stopLocked(id: Int) {
        val a = active.remove(id) ?: return
        a.listener?.let { sensorManager.unregisterListener(it) }
        a.listener = null
    }

    private fun quitThreadIfIdle() {
        synchronized(lock) {
            if (active.isEmpty()) {
                thread?.quitSafely()
                thread = null
                handler = null
            }
        }
    }

    // ---- app lifecycle -----------------------------------------------------------------------

    override fun onHostPause() {
        synchronized(lock) {
            paused = true
            active.values.forEach { a ->
                a.listener?.let { sensorManager.unregisterListener(it) }
                a.listener = null
            }
        }
    }

    override fun onHostResume() {
        synchronized(lock) {
            paused = false
            active.keys.toList().forEach { registerLocked(it) }
        }
    }

    override fun onHostDestroy() {
        stopAll()
    }

    override fun invalidate() {
        reactContext.removeLifecycleEventListener(this)
        stopAll()
        super.invalidate()
    }

    companion object {
        const val NAME = "SensorInfo"
        const val EVENT_NAME = "AndriodCheckSensor"
    }
}
