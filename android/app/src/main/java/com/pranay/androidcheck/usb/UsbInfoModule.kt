package com.pranay.androidcheck.usb

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeUsbInfoSpec
import java.util.concurrent.atomic.AtomicBoolean

/**
 * USB and OTG diagnostics for the USB analyzer.
 *
 * Privacy and lifecycle rules, all enforced here:
 *  - Devices are only LISTED, using descriptor information Android already holds (ids, classes, interface and endpoint
 *    counts, and the manufacturer / product strings). The serial number is never read. No device is ever opened
 *    (UsbManager.openDevice is never called), no interface is claimed, nothing is sent or read, and storage contents
 *    are never touched.
 *  - The attach / detach receiver exists only between startMonitoring() and stopMonitoring(); the host pausing or
 *    being destroyed and invalidate() also remove it. One session at a time. There is no service and no polling.
 *  - UsbManager.requestPermission() is called only from requestPermission(), which JavaScript calls only after the user
 *    taps a button for one chosen device. One request at a time, resolved exactly once, and resolved as deviceGone if the
 *    device is detached while the dialog is open.
 */
class UsbInfoModule(private val reactContext: ReactApplicationContext) :
    NativeUsbInfoSpec(reactContext), LifecycleEventListener {

    override fun getName(): String = NAME

    private val main = Handler(Looper.getMainLooper())
    private val sdk = Build.VERSION.SDK_INT

    @Volatile private var sessionId = 0L
    private var monitorReceiver: BroadcastReceiver? = null

    private var permReceiver: BroadcastReceiver? = null
    private var pendingKey: Int? = null
    private var pendingPromise: Promise? = null
    private var pendingDone: AtomicBoolean? = null

    init {
        reactContext.addLifecycleEventListener(this)
    }

    private val manager: UsbManager?
        get() = try {
            reactContext.getSystemService(Context.USB_SERVICE) as? UsbManager
        } catch (e: Exception) {
            null
        }

    private fun hasFeature(name: String): Boolean = try {
        reactContext.packageManager.hasSystemFeature(name)
    } catch (e: Exception) {
        false
    }

    private fun deviceList(): Map<String, UsbDevice>? = try {
        manager?.deviceList
    } catch (e: Exception) {
        null
    }

    /** Which source is plugged into the phone, from the sticky battery broadcast (no receiver is registered). */
    private fun plugged(): String = try {
        val i = reactContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        when (i?.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1)) {
            null, -1 -> "unknown"
            0 -> "none"
            BatteryManager.BATTERY_PLUGGED_USB -> "usb"
            BatteryManager.BATTERY_PLUGGED_AC -> "ac"
            BatteryManager.BATTERY_PLUGGED_WIRELESS -> "wireless"
            else -> if (i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) == 8) "dock" else "unknown"
        }
    } catch (e: Exception) {
        "unknown"
    }

    override fun getStatus(promise: Promise) {
        try {
            val out = Arguments.createMap()
            out.putInt("sdk", sdk)
            out.putBoolean("featureHost", hasFeature(PackageManager.FEATURE_USB_HOST))
            out.putBoolean("featureAccessory", hasFeature(PackageManager.FEATURE_USB_ACCESSORY))
            out.putBoolean("managerAvailable", manager != null)
            val list = deviceList()
            if (list == null) out.putNull("deviceCount") else out.putInt("deviceCount", list.size)
            out.putString("plugged", plugged())
            out.putBoolean("monitoring", monitorReceiver != null)
            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_USB_STATUS", "Could not read USB state")
        }
    }

    override fun getDevices(promise: Promise) {
        val out = Arguments.createMap()
        try {
            if (manager == null) {
                out.putString("status", "unsupported")
                promise.resolve(out)
                return
            }
            val list = deviceList()
            if (list == null) {
                out.putString("status", "error")
                promise.resolve(out)
                return
            }
            val arr = Arguments.createArray()
            for (d in list.values.sortedBy { it.deviceId }) arr.pushMap(describe(d))
            out.putString("status", "ok")
            out.putArray("devices", arr)
            promise.resolve(out)
        } catch (e: Exception) {
            out.putString("status", "error")
            promise.resolve(out)
        }
    }

    /** Descriptor information only. Never getSerialNumber(), never openDevice(). */
    private fun describe(d: UsbDevice): WritableMap {
        val m = Arguments.createMap()
        m.putInt("key", d.deviceId)
        m.putInt("vendorId", d.vendorId)
        m.putInt("productId", d.productId)
        m.putInt("deviceClass", d.deviceClass)
        m.putInt("deviceSubclass", d.deviceSubclass)
        m.putInt("deviceProtocol", d.deviceProtocol)
        m.putInt("interfaceCount", d.interfaceCount)
        val ifs = Arguments.createArray()
        for (i in 0 until minOf(d.interfaceCount, MAX_INTERFACES)) {
            try {
                val itf = d.getInterface(i)
                val im = Arguments.createMap()
                im.putInt("cls", itf.interfaceClass)
                im.putInt("subclass", itf.interfaceSubclass)
                im.putInt("protocol", itf.interfaceProtocol)
                im.putInt("endpoints", itf.endpointCount)
                ifs.pushMap(im)
            } catch (e: Exception) {
                // an interface that cannot be read is simply left out; interfaceCount still says how many exist
            }
        }
        m.putArray("interfaces", ifs)
        putStringOrNull(m, "manufacturer") { d.manufacturerName }
        putStringOrNull(m, "product") { d.productName }
        try {
            m.putBoolean("hasPermission", manager?.hasPermission(d) ?: false)
        } catch (e: Exception) {
            m.putNull("hasPermission")
        }
        return m
    }

    private fun putStringOrNull(m: WritableMap, key: String, read: () -> String?) {
        val v = try { read()?.trim()?.take(64) } catch (e: Exception) { null }
        if (v.isNullOrEmpty()) m.putNull(key) else m.putString(key, v)
    }

    // ---------------------------------------------------------------- attach / detach monitoring

    override fun startMonitoring(sessionId: Double, promise: Promise) {
        val result = Arguments.createMap()
        main.post {
            try {
                stopMonitoringInternal()
                if (manager == null || !hasFeature(PackageManager.FEATURE_USB_HOST)) {
                    result.putString("status", "unsupported")
                    promise.resolve(result)
                    return@post
                }
                val id = sessionId.toLong()
                this.sessionId = id
                val r = object : BroadcastReceiver() {
                    override fun onReceive(context: Context?, intent: Intent?) {
                        if (id != this@UsbInfoModule.sessionId || intent == null) return // stale receiver
                        val kind = when (intent.action) {
                            UsbManager.ACTION_USB_DEVICE_ATTACHED -> "attached"
                            UsbManager.ACTION_USB_DEVICE_DETACHED -> "detached"
                            else -> return
                        }
                        val e = Arguments.createMap()
                        e.putString("type", "changed")
                        e.putDouble("sessionId", id.toDouble())
                        e.putString("kind", kind)
                        val key = deviceFrom(intent)?.deviceId
                        if (key == null) e.putNull("deviceKey") else e.putInt("deviceKey", key)
                        emit(e)
                    }
                }
                val f = IntentFilter().apply {
                    addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
                    addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
                }
                register(r, f)
                monitorReceiver = r
                result.putString("status", "started")
                promise.resolve(result)
            } catch (e: Exception) {
                stopMonitoringInternal()
                result.putString("status", "failed")
                promise.resolve(result)
            }
        }
    }

    override fun stopMonitoring() {
        main.post { stopMonitoringInternal() }
    }

    /** Unregisters the attach / detach receiver and invalidates its session. Idempotent. */
    @Synchronized
    private fun stopMonitoringInternal() {
        sessionId = 0
        val r = monitorReceiver
        monitorReceiver = null
        if (r != null) {
            try {
                reactContext.unregisterReceiver(r)
            } catch (e: Exception) {
                // already unregistered
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun deviceFrom(intent: Intent): UsbDevice? = try {
        if (sdk >= 33) intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
        else intent.getParcelableExtra(UsbManager.EXTRA_DEVICE) as? UsbDevice
    } catch (e: Exception) {
        null
    }

    private fun register(r: BroadcastReceiver, f: IntentFilter) {
        // Not exported: only the system (which sends these) can reach it, never another app.
        if (sdk >= 33) reactContext.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED) else reactContext.registerReceiver(r, f)
    }

    // ---------------------------------------------------------------- permission for one chosen device

    override fun requestPermission(deviceKey: Double, promise: Promise) {
        val result = Arguments.createMap()
        main.post {
            try {
                val um = manager
                if (um == null || !hasFeature(PackageManager.FEATURE_USB_HOST)) {
                    result.putString("status", "unsupported")
                    promise.resolve(result)
                    return@post
                }
                if (pendingPromise != null) {
                    result.putString("status", "busy")
                    promise.resolve(result)
                    return@post
                }
                val key = deviceKey.toInt()
                val device = deviceList()?.values?.firstOrNull { it.deviceId == key }
                if (device == null) {
                    result.putString("status", "deviceGone")
                    promise.resolve(result)
                    return@post
                }
                if (um.hasPermission(device)) {
                    result.putString("status", "granted")
                    promise.resolve(result)
                    return@post
                }
                val done = AtomicBoolean(false)
                pendingKey = key
                pendingPromise = promise
                pendingDone = done
                val r = object : BroadcastReceiver() {
                    override fun onReceive(context: Context?, intent: Intent?) {
                        if (intent == null || done.get()) return
                        when (intent.action) {
                            ACTION_PERMISSION -> {
                                val d = deviceFrom(intent)
                                if (d != null && d.deviceId != key) return
                                val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                                finishPermission(done, if (granted) "granted" else "denied")
                            }
                            UsbManager.ACTION_USB_DEVICE_DETACHED -> {
                                if (deviceFrom(intent)?.deviceId == key) finishPermission(done, "deviceGone")
                            }
                        }
                    }
                }
                permReceiver = r
                register(r, IntentFilter().apply {
                    addAction(ACTION_PERMISSION)
                    addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
                })
                // Android fills in the result extras, so the PendingIntent must be mutable on 31+. It is explicit
                // (limited to this app), which Android 14 also requires.
                val intent = Intent(ACTION_PERMISSION).setPackage(reactContext.packageName)
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (sdk >= 31) PendingIntent.FLAG_MUTABLE else 0)
                val pi = PendingIntent.getBroadcast(reactContext, 0, intent, flags)
                um.requestPermission(device, pi)
            } catch (e: Exception) {
                val d = pendingDone
                if (d != null) finishPermission(d, "failed") else {
                    result.putString("status", "failed")
                    promise.resolve(result)
                }
            }
        }
    }

    /** Resolves the pending request exactly once (a second callback is ignored) and releases the receiver. */
    @Synchronized
    private fun finishPermission(done: AtomicBoolean, status: String) {
        if (!done.compareAndSet(false, true)) return
        val p = pendingPromise
        val r = permReceiver
        pendingPromise = null
        pendingKey = null
        pendingDone = null
        permReceiver = null
        if (r != null) {
            try {
                reactContext.unregisterReceiver(r)
            } catch (e: Exception) {
                // already unregistered
            }
        }
        try {
            val out = Arguments.createMap()
            out.putString("status", status)
            p?.resolve(out)
        } catch (e: Exception) {
            // promise already settled
        }
    }

    // ---------------------------------------------------------------- lifecycle

    override fun onHostResume() {}

    /** The foreground analyzer is leaving: stop listening. (A pending permission dialog is not cancelled by the pause it causes.) */
    override fun onHostPause() {
        stopMonitoringInternal()
    }

    override fun onHostDestroy() {
        stopMonitoringInternal()
        pendingDone?.let { finishPermission(it, "failed") }
    }

    override fun invalidate() {
        try {
            reactContext.removeLifecycleEventListener(this)
        } catch (e: Exception) {
            // already removed
        }
        stopMonitoringInternal()
        pendingDone?.let { finishPermission(it, "failed") }
        super.invalidate()
    }

    private fun emit(map: WritableMap) {
        try {
            reactContext.emitDeviceEvent(EVENT_NAME, map)
        } catch (e: Exception) {
            // JS side is gone; stopMonitoring()/invalidate() will clean up
        }
    }

    companion object {
        const val NAME = "UsbInfo"
        const val EVENT_NAME = "AndriodCheckUsb"
        const val ACTION_PERMISSION = "com.pranay.androidcheck.USB_PERMISSION"
        const val MAX_INTERFACES = 32
    }
}
