package com.pranay.androidcheck.bluetooth

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeBluetoothInfoSpec

/**
 * Bluetooth diagnostics for the Bluetooth analyzer.
 *
 * Privacy and lifecycle rules, all enforced here:
 *  - Nothing scans, pairs, connects or changes a Bluetooth setting. Bluetooth is never switched on or off by this module.
 *  - A scan is registered only by startScan() (called after the user taps Start scan). stopScan(), the time limit,
 *    Bluetooth turning off, a lost permission and invalidate() (module destroyed) all unregister it. At most one scan exists.
 *  - Hardware (MAC) addresses never leave this class. Scan results are told apart with a small number that is only
 *    valid for the running scan, held in memory, and dropped when the scan ends.
 *  - Paired devices are listed only on request, with name, bond state, type and category. No address is returned.
 *  - Foreground only: there is no service and no background Bluetooth permission.
 */
class BluetoothInfoModule(private val reactContext: ReactApplicationContext) : NativeBluetoothInfoSpec(reactContext) {

    override fun getName(): String = NAME

    private val main = Handler(Looper.getMainLooper())
    private val sdk = Build.VERSION.SDK_INT

    private val adapter: BluetoothAdapter?
        get() = try {
            (reactContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
        } catch (e: Exception) {
            null
        }

    // Scan state. All access is on the main thread except stopScan()/invalidate(), which are @Synchronized.
    private var scanCallback: ScanCallback? = null
    private var scanId = 0L
    private var scanEndsAtMs = 0L
    private val keys = HashMap<String, Int>() // address -> per-scan number. Memory only, cleared with the scan.
    private val pending = LinkedHashMap<Int, WritableMap>()
    private var flusher: Runnable? = null

    private fun granted(p: String) = reactContext.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    private fun connectGranted() = if (sdk >= Build.VERSION_CODES.S) granted(Manifest.permission.BLUETOOTH_CONNECT) else true

    /** Android 12+: Nearby devices (scan). Android 11 and older: scanning needs location. */
    private fun scanGranted() = if (sdk >= Build.VERSION_CODES.S) {
        granted(Manifest.permission.BLUETOOTH_SCAN)
    } else {
        granted(Manifest.permission.ACCESS_FINE_LOCATION)
    }

    private fun locationServicesOn(): Boolean? = try {
        val lm = reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        if (sdk >= Build.VERSION_CODES.P) lm.isLocationEnabled
        else lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
    } catch (e: Exception) {
        null
    }

    private fun stateName(a: BluetoothAdapter?): String = try {
        when (a?.state) {
            null -> "unavailable"
            BluetoothAdapter.STATE_OFF -> "off"
            BluetoothAdapter.STATE_TURNING_ON -> "turningOn"
            BluetoothAdapter.STATE_ON -> "on"
            BluetoothAdapter.STATE_TURNING_OFF -> "turningOff"
            else -> "unknown"
        }
    } catch (e: Exception) {
        "unknown"
    }

    private fun putBoolOrNull(map: WritableMap, key: String, read: () -> Boolean) {
        try {
            map.putBoolean(key, read())
        } catch (e: Exception) {
            map.putNull(key)
        }
    }

    override fun getStatus(promise: Promise) {
        try {
            val pm = reactContext.packageManager
            val a = adapter
            val out = Arguments.createMap()
            out.putInt("sdk", sdk)
            out.putBoolean("featureBluetooth", pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH))
            out.putBoolean("featureBle", pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE))
            out.putBoolean("adapterPresent", a != null)
            val state = stateName(a)
            out.putString("state", state)
            out.putBoolean("runtimePermissions", sdk >= Build.VERSION_CODES.S)
            out.putBoolean("connectGranted", connectGranted())
            out.putBoolean("scanGranted", scanGranted())
            if (sdk < Build.VERSION_CODES.S) {
                val on = locationServicesOn()
                if (on == null) out.putNull("locationServicesOn") else out.putBoolean("locationServicesOn", on)
            } else {
                out.putNull("locationServicesOn") // not needed on Android 12+
            }
            out.putBoolean("scanning", scanCallback != null)

            // Capability values are only meaningful while the adapter is ON: Android answers "false" when it is off,
            // which would be a wrong "unsupported". So they are reported as null (not measured) unless it is on.
            val caps = Arguments.createMap()
            val live = a != null && state == "on"
            fun cap(key: String, read: (BluetoothAdapter) -> Boolean) {
                if (live) putBoolOrNull(caps, key) { read(a!!) } else caps.putNull(key)
            }
            cap("central") { it.bluetoothLeScanner != null }
            cap("peripheral") { it.bluetoothLeAdvertiser != null }
            cap("multipleAdvertisement") { it.isMultipleAdvertisementSupported }
            cap("extendedAdvertising") { it.isLeExtendedAdvertisingSupported }
            cap("periodicAdvertising") { it.isLePeriodicAdvertisingSupported }
            cap("le2mPhy") { it.isLe2MPhySupported }
            cap("leCodedPhy") { it.isLeCodedPhySupported }
            cap("offloadedFiltering") { it.isOffloadedFilteringSupported }
            out.putMap("capabilities", caps)
            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_BT_STATUS", "Could not read Bluetooth state")
        }
    }

    // ---------------------------------------------------------------- paired devices

    override fun getBondedDevices(promise: Promise) {
        val result = Arguments.createMap()
        try {
            val a = adapter
            if (a == null) {
                result.putString("status", "unavailable")
                promise.resolve(result)
                return
            }
            if (!connectGranted()) {
                result.putString("status", "permissionRequired")
                promise.resolve(result)
                return
            }
            if (stateName(a) != "on") {
                // The bonded list cannot be read reliably while Bluetooth is off, so nothing is claimed.
                result.putString("status", "bluetoothOff")
                promise.resolve(result)
                return
            }
            val bonded: List<BluetoothDevice> = try {
                a.bondedDevices?.toList() ?: emptyList()
            } catch (e: SecurityException) {
                result.putString("status", "permissionRequired")
                promise.resolve(result)
                return
            }
            queryAudioConnections(a) { connected, queried ->
                try {
                    val arr = Arguments.createArray()
                    for (d in bonded) {
                        val m = Arguments.createMap()
                        val name = try { d.name } catch (e: Exception) { null }
                        if (name.isNullOrBlank()) m.putNull("name") else m.putString("name", name)
                        m.putString(
                            "bond",
                            when (d.bondState) {
                                BluetoothDevice.BOND_BONDED -> "bonded"
                                BluetoothDevice.BOND_BONDING -> "bonding"
                                else -> "none"
                            },
                        )
                        m.putInt("type", try { d.type } catch (e: Exception) { BluetoothDevice.DEVICE_TYPE_UNKNOWN })
                        val major = try { d.bluetoothClass?.majorDeviceClass } catch (e: Exception) { null }
                        if (major == null) m.putNull("majorClass") else m.putInt("majorClass", major)
                        // Only "connected" can be proven, and only for audio profiles. "Not connected" is claimed
                        // only when those profiles were really queried; otherwise the state stays unknown (null).
                        when {
                            connected.contains(d.address) -> m.putString("audioConnection", "connected")
                            queried -> m.putString("audioConnection", "notConnected")
                            else -> m.putNull("audioConnection")
                        }
                        arr.pushMap(m)
                    }
                    result.putString("status", "ok")
                    result.putArray("devices", arr)
                    result.putBoolean("connectionChecked", queried)
                    promise.resolve(result)
                } catch (e: Exception) {
                    val r = Arguments.createMap()
                    r.putString("status", "failed")
                    promise.resolve(r)
                }
            }
        } catch (e: Exception) {
            result.putString("status", "failed")
            promise.resolve(result)
        }
    }

    /**
     * Asks the A2DP and Headset profiles which devices they have connected right now. Every proxy is closed again, and a
     * 2 second limit guarantees the callback fires. `queried` is true only if at least one profile really answered.
     */
    private fun queryAudioConnections(a: BluetoothAdapter, done: (Set<String>, Boolean) -> Unit) {
        main.post { queryAudioConnectionsOnMain(a, done) }
    }

    private fun queryAudioConnectionsOnMain(a: BluetoothAdapter, done: (Set<String>, Boolean) -> Unit) {
        val connected = HashSet<String>()
        var answered = 0
        var waiting = 0
        var finished = false
        val proxies = HashMap<Int, BluetoothProfile>()

        fun finish() {
            if (finished) return
            finished = true
            for ((profile, proxy) in proxies) {
                try { a.closeProfileProxy(profile, proxy) } catch (e: Exception) { /* already closed */ }
            }
            proxies.clear()
            done(connected, answered > 0)
        }

        val timeout = Runnable { finish() }
        val profiles = intArrayOf(BluetoothProfile.A2DP, BluetoothProfile.HEADSET)
        for (p in profiles) {
            val listener = object : BluetoothProfile.ServiceListener {
                override fun onServiceConnected(profile: Int, proxy: BluetoothProfile) {
                    if (finished) {
                        try { a.closeProfileProxy(profile, proxy) } catch (e: Exception) { /* ignore */ }
                        return
                    }
                    try {
                        proxies[profile] = proxy
                        for (d in proxy.connectedDevices) connected.add(d.address)
                        answered++
                    } catch (e: Exception) {
                        // this profile could not be read; it is simply not counted as answered
                    }
                    waiting--
                    if (waiting <= 0) { main.removeCallbacks(timeout); finish() }
                }

                override fun onServiceDisconnected(profile: Int) {}
            }
            val ok = try { a.getProfileProxy(reactContext, listener, p) } catch (e: Exception) { false }
            if (ok) waiting++
        }
        if (waiting == 0) {
            finish()
        } else {
            main.postDelayed(timeout, 2000L)
        }
    }

    // ---------------------------------------------------------------- BLE scan

    override fun startScan(scanId: Double, maxMs: Double, promise: Promise) {
        val result = Arguments.createMap()
        main.post {
            try {
                stopScanInternal()
                val pm = reactContext.packageManager
                val a = adapter
                val status = when {
                    a == null || !pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) -> "unsupported"
                    !scanGranted() -> "permissionRequired"
                    stateName(a) != "on" -> "bluetoothOff"
                    sdk < Build.VERSION_CODES.S && locationServicesOn() == false -> "locationOff"
                    else -> "ok"
                }
                if (status != "ok") {
                    result.putString("status", status)
                    promise.resolve(result)
                    return@post
                }
                val scanner = a!!.bluetoothLeScanner
                if (scanner == null) {
                    result.putString("status", "unsupported")
                    promise.resolve(result)
                    return@post
                }
                val id = scanId.toLong()
                this.scanId = id
                scanEndsAtMs = System.currentTimeMillis() + maxMs.toLong().coerceIn(1000L, 120_000L)
                val cb = object : ScanCallback() {
                    override fun onScanResult(callbackType: Int, r: ScanResult) {
                        if (id != this@BluetoothInfoModule.scanId) return
                        collect(r)
                    }

                    override fun onBatchScanResults(results: MutableList<ScanResult>) {
                        if (id != this@BluetoothInfoModule.scanId) return
                        for (r in results) collect(r)
                    }

                    override fun onScanFailed(errorCode: Int) {
                        if (id != this@BluetoothInfoModule.scanId) return
                        val m = Arguments.createMap()
                        m.putString("type", "error")
                        m.putDouble("scanId", id.toDouble())
                        m.putInt("code", errorCode)
                        stopScanInternal()
                        emit(m)
                    }
                }
                // Balanced mode: enough for a diagnostic, much lighter on the battery than low-latency.
                val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_BALANCED).build()
                try {
                    scanner.startScan(null, settings, cb)
                    scanCallback = cb
                } catch (e: SecurityException) {
                    stopScanInternal()
                    result.putString("status", "permissionRequired")
                    promise.resolve(result)
                    return@post
                } catch (e: IllegalStateException) {
                    stopScanInternal()
                    result.putString("status", "bluetoothOff")
                    promise.resolve(result)
                    return@post
                }
                startFlusher(id)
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

    /** Copies only what the diagnostic shows. The address is used as a map key here and nowhere else. */
    @Synchronized
    private fun collect(r: ScanResult) {
        try {
            val address = r.device?.address ?: return
            if (keys.size >= MAX_DEVICES && !keys.containsKey(address)) return
            val key = keys.getOrPut(address) { keys.size + 1 }
            val m = Arguments.createMap()
            m.putInt("key", key)
            val name = try { r.scanRecord?.deviceName } catch (e: Exception) { null }
            if (name.isNullOrBlank()) m.putNull("name") else m.putString("name", name)
            m.putInt("rssi", r.rssi)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) m.putBoolean("connectable", r.isConnectable) else m.putNull("connectable")
            val tx = r.scanRecord?.txPowerLevel
            if (tx == null || tx == Int.MIN_VALUE) m.putNull("txPower") else m.putInt("txPower", tx)
            m.putInt("serviceCount", r.scanRecord?.serviceUuids?.size ?: 0)
            pending[key] = m
        } catch (e: Exception) {
            // one unreadable result must not stop the scan
        }
    }

    @Synchronized
    private fun drainPending(): com.facebook.react.bridge.WritableArray? {
        if (pending.isEmpty()) return null
        val arr = Arguments.createArray()
        for (m in pending.values) arr.pushMap(m)
        pending.clear()
        return arr
    }

    /** Sends the collected results twice a second, and ends the scan on time limit, Bluetooth off or a lost permission. */
    private fun startFlusher(id: Long) {
        val tick = object : Runnable {
            override fun run() {
                if (id != scanId || scanCallback == null) return
                val ended = when {
                    System.currentTimeMillis() >= scanEndsAtMs -> "timeLimit"
                    stateName(adapter) != "on" -> "bluetoothOff"
                    !scanGranted() -> "permissionLost"
                    else -> null
                }
                val batch = drainPending()
                if (batch != null) {
                    val e = Arguments.createMap()
                    e.putString("type", "results")
                    e.putDouble("scanId", id.toDouble())
                    e.putArray("devices", batch)
                    emit(e)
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
        flusher = tick
        main.postDelayed(tick, 500L)
    }

    override fun stopScan() {
        main.post { stopScanInternal() }
    }

    override fun invalidate() {
        stopScanInternal()
        super.invalidate()
    }

    /** Unregisters the scan callback and drops everything held for it. Idempotent. */
    @Synchronized
    private fun stopScanInternal() {
        flusher?.let { main.removeCallbacks(it) }
        flusher = null
        val cb = scanCallback
        scanCallback = null
        scanId = 0
        if (cb != null) {
            try {
                adapter?.bluetoothLeScanner?.stopScan(cb)
            } catch (e: Exception) {
                // permission lost or Bluetooth already off: Android has stopped it
            }
        }
        keys.clear()
        pending.clear()
    }

    private fun emit(map: WritableMap) {
        try {
            reactContext.emitDeviceEvent(EVENT_NAME, map)
        } catch (e: Exception) {
            // JS side is gone; stopScan()/invalidate() will clean up
        }
    }

    companion object {
        const val NAME = "BluetoothInfo"
        const val EVENT_NAME = "AndriodCheckBluetooth"
        private const val MAX_DEVICES = 200
    }
}
