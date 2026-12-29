package com.pranay.androidcheck.networkinfo

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.NetworkCapabilities
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.provider.Settings
import android.telephony.TelephonyManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeNetworkInfoSpec
import java.net.Inet4Address
import java.net.InetAddress

/**
 * Network facts from ConnectivityManager, WifiManager and TelephonyManager.
 *
 * Privacy: this module never reads or returns the device MAC address, IMEI, phone number or
 * subscriber id, and never makes a network request (there is no public-IP lookup). SSID and BSSID
 * are only returned by getWifiIdentity(), and only after the user granted location permission.
 * Anything Android withholds is returned as null.
 */
class NetworkInfoModule(private val reactContext: ReactApplicationContext) :
    NativeNetworkInfoSpec(reactContext) {

    override fun getName(): String = NAME

    private val cm get() = reactContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val wm get() = reactContext.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager

    override fun getNetworkInfo(promise: Promise) {
        try {
            val out = Arguments.createMap()
            val net = cm.activeNetwork
            val caps = net?.let { cm.getNetworkCapabilities(it) }
            val lp = net?.let { cm.getLinkProperties(it) }

            out.putBoolean("airplaneMode", airplaneMode())
            out.putBoolean("wifiEnabled", safe { wm.isWifiEnabled } ?: false)
            out.putBoolean("connected", caps != null)
            // Android's id of the active network. It only lets the app notice that the network CHANGED; it is never stored.
            if (net != null) out.putString("networkId", net.toString()) else out.putNull("networkId")

            // ---- transports and capability flags ------------------------------------------
            val transports = Arguments.createArray()
            if (caps != null) {
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) transports.pushString("wifi")
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) transports.pushString("cellular")
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) transports.pushString("ethernet")
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH)) transports.pushString("bluetooth")
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) transports.pushString("vpn")
            }
            out.putArray("transports", transports)

            if (caps != null) {
                out.putBoolean("hasInternet", caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET))
                out.putBoolean("validated", caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))
                // Android found a sign-in page (hotel/cafe Wi-Fi) instead of the real internet.
                out.putBoolean("captivePortal", caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL))
                out.putBoolean("metered", !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED))
                // NOT_ROAMING only exists from Android 9 (API 28); on older versions roaming is simply not reported.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    out.putBoolean("roaming", !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING))
                }
                // These are the system's ESTIMATE of link capacity, not a speed test.
                putPositive(out, "estDownKbps", caps.linkDownstreamBandwidthKbps)
                putPositive(out, "estUpKbps", caps.linkUpstreamBandwidthKbps)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val s = caps.signalStrength
                    if (s != Int.MIN_VALUE) out.putInt("signalDbm", s) else out.putNull("signalDbm")
                } else {
                    out.putNull("signalDbm")
                }
            }

            // ---- IP configuration -----------------------------------------------------------
            putLink(out, lp)

            // ---- Wi-Fi link (works without location permission; SSID/BSSID do not) -----------
            val onWifi = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
            out.putBoolean("onWifi", onWifi)
            if (onWifi) putWifi(out) else out.putNull("wifi")

            // ---- Mobile operator ------------------------------------------------------------
            putCellular(out)

            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_NETWORK", e.message, e)
        }
    }

    override fun getWifiIdentity(promise: Promise) {
        val out = Arguments.createMap()
        try {
            if (reactContext.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) !=
                PackageManager.PERMISSION_GRANTED
            ) {
                out.putString("status", "permissionRequired")
                out.putString("permission", Manifest.permission.ACCESS_FINE_LOCATION)
                promise.resolve(out)
                return
            }
            val lm = reactContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
            val locationOn = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) lm.isLocationEnabled else true
            if (!locationOn) {
                out.putString("status", "locationOff")
                promise.resolve(out)
                return
            }
            @Suppress("DEPRECATION")
            val info = wm.connectionInfo
            val ssid = info?.ssid?.trim('"')?.takeUnless { it.isBlank() || it == WifiManager.UNKNOWN_SSID }
            // Android returns this placeholder when it hides the real access-point address.
            val bssid = info?.bssid?.takeUnless { it == "02:00:00:00:00:00" }
            if (ssid == null && bssid == null) {
                out.putString("status", "unavailable")
            } else {
                out.putString("status", "ok")
                out.putString("ssid", ssid)
                out.putString("bssid", bssid)
            }
            promise.resolve(out)
        } catch (e: Exception) {
            out.putString("status", "unavailable")
            promise.resolve(out)
        }
    }

    // ---- helpers ---------------------------------------------------------------------------

    private fun putLink(out: WritableMap, lp: LinkProperties?) {
        if (lp == null) {
            out.putNull("link")
            return
        }
        val link = Arguments.createMap()
        link.putString("interfaceName", lp.interfaceName)

        val v4 = Arguments.createArray()
        val v6 = Arguments.createArray()
        var v4Prefix = -1
        for (la in lp.linkAddresses) {
            val host = hostOf(la.address)
            if (la.address is Inet4Address) {
                v4.pushString(host)
                if (v4Prefix < 0) v4Prefix = la.prefixLength
            } else {
                v6.pushString(host)
            }
        }
        link.putArray("ipv4", v4)
        link.putArray("ipv6", v6)
        if (v4Prefix >= 0) link.putInt("ipv4Prefix", v4Prefix) else link.putNull("ipv4Prefix")

        val dns = Arguments.createArray()
        lp.dnsServers.forEach { dns.pushString(hostOf(it)) }
        link.putArray("dns", dns)

        val defaultRoutes = lp.routes.filter { it.isDefaultRoute && it.gateway != null }
        link.putString("gatewayV4", defaultRoutes.firstOrNull { it.gateway is Inet4Address }?.gateway?.let { hostOf(it) })
        link.putString("gatewayV6", defaultRoutes.firstOrNull { it.gateway !is Inet4Address }?.gateway?.let { hostOf(it) })

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && lp.mtu > 0) link.putInt("mtu", lp.mtu) else link.putNull("mtu")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            link.putBoolean("privateDnsActive", lp.isPrivateDnsActive)
            link.putString("privateDnsName", lp.privateDnsServerName)
        } else {
            link.putNull("privateDnsActive")
            link.putNull("privateDnsName")
        }
        link.putBoolean("hasProxy", lp.httpProxy != null)
        out.putMap("link", link)
    }

    @Suppress("DEPRECATION")
    private fun putWifi(out: WritableMap) {
        val wifi = Arguments.createMap()
        val info = safe { wm.connectionInfo }
        if (info == null) {
            out.putNull("wifi")
            return
        }
        val rssi = info.rssi
        if (rssi in -127..0) wifi.putInt("rssiDbm", rssi) else wifi.putNull("rssiDbm") // -127 = invalid
        if (info.linkSpeed > 0) wifi.putInt("linkSpeedMbps", info.linkSpeed) else wifi.putNull("linkSpeedMbps")
        if (info.frequency > 0) wifi.putInt("frequencyMhz", info.frequency) else wifi.putNull("frequencyMhz")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            if (info.txLinkSpeedMbps > 0) wifi.putInt("txSpeedMbps", info.txLinkSpeedMbps) else wifi.putNull("txSpeedMbps")
            if (info.rxLinkSpeedMbps > 0) wifi.putInt("rxSpeedMbps", info.rxLinkSpeedMbps) else wifi.putNull("rxSpeedMbps")
        } else {
            wifi.putNull("txSpeedMbps")
            wifi.putNull("rxSpeedMbps")
        }
        // Security type of the CURRENT connection (Android 12+). Never a password or any credential.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) wifi.putString("security", securityId(info.currentSecurityType)) else wifi.putNull("security")
        // WifiInfo.getWifiStandard: 0 unknown, 1 legacy, 4 n, 5 ac, 6 ax, 7 ad, 8 be.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) wifi.putInt("standard", info.wifiStandard) else wifi.putNull("standard")

        // DHCP lease details (only meaningful for a DHCP-configured Wi-Fi network).
        val dhcp = safe { wm.dhcpInfo }
        if (dhcp != null && dhcp.serverAddress != 0) {
            wifi.putString("dhcpServer", intToIpv4(dhcp.serverAddress))
            if (dhcp.leaseDuration > 0) wifi.putInt("dhcpLeaseSeconds", dhcp.leaseDuration) else wifi.putNull("dhcpLeaseSeconds")
        } else {
            wifi.putNull("dhcpServer")
            wifi.putNull("dhcpLeaseSeconds")
        }
        out.putMap("wifi", wifi)
    }

    private fun putCellular(out: WritableMap) {
        val hasTelephony = reactContext.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)
        if (!hasTelephony) {
            out.putNull("cellular")
            return
        }
        val tm = reactContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        if (tm == null) {
            out.putNull("cellular")
            return
        }
        val c = Arguments.createMap()
        c.putInt("simState", tm.simState)
        c.putString("operatorName", tm.networkOperatorName?.ifBlank { null })
        c.putString("simOperatorName", tm.simOperatorName?.ifBlank { null })
        val op = tm.networkOperator // "MCCMNC", e.g. "40445"; empty when not registered
        if (op != null && op.length >= 5) {
            c.putString("mcc", op.substring(0, 3))
            c.putString("mnc", op.substring(3))
        } else {
            c.putNull("mcc")
            c.putNull("mnc")
        }
        c.putString("countryIso", tm.networkCountryIso?.ifBlank { null })
        c.putBoolean("roaming", tm.isNetworkRoaming)
        // 2G/3G/4G/5G generation needs READ_PHONE_STATE, which this app deliberately does not request.
        c.putBoolean("generationNeedsPermission", true)

        // Cell signal: optional; some builds require READ_PHONE_STATE and throw.
        // TelephonyManager.getSignalStrength() needs Android 9 (API 28); older versions report no level.
        val level = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) safe { tm.signalStrength?.level } else null
        if (level != null) c.putInt("signalLevel", level) else c.putNull("signalLevel")
        out.putMap("cellular", c)
    }

    private fun securityId(type: Int): String? = when (type) {
        WifiInfo.SECURITY_TYPE_OPEN -> "open"
        WifiInfo.SECURITY_TYPE_WEP -> "wep"
        WifiInfo.SECURITY_TYPE_PSK -> "wpa-psk"
        WifiInfo.SECURITY_TYPE_EAP -> "enterprise"
        WifiInfo.SECURITY_TYPE_SAE -> "wpa3-sae"
        WifiInfo.SECURITY_TYPE_OWE -> "owe"
        WifiInfo.SECURITY_TYPE_WAPI_PSK, WifiInfo.SECURITY_TYPE_WAPI_CERT -> "wapi"
        WifiInfo.SECURITY_TYPE_EAP_WPA3_ENTERPRISE, WifiInfo.SECURITY_TYPE_EAP_WPA3_ENTERPRISE_192_BIT -> "wpa3-enterprise"
        else -> null // unknown, passpoint, OSEN, DPP...: not named rather than guessed
    }

    private fun airplaneMode(): Boolean =
        safe { Settings.Global.getInt(reactContext.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) == 1 } ?: false

    private fun putPositive(out: WritableMap, key: String, v: Int) {
        if (v > 0) out.putInt(key, v) else out.putNull(key)
    }

    /** Address text without the "%wlan0" scope suffix IPv6 link-local addresses carry. */
    private fun hostOf(a: InetAddress): String = (a.hostAddress ?: "").substringBefore('%')

    /** DhcpInfo stores IPv4 addresses as little-endian ints. */
    private fun intToIpv4(i: Int): String =
        "${i and 0xff}.${(i shr 8) and 0xff}.${(i shr 16) and 0xff}.${(i shr 24) and 0xff}"

    private inline fun <T> safe(block: () -> T): T? = try {
        block()
    } catch (e: Exception) {
        null // SecurityException or a vendor-specific failure: treat as "not available to apps"
    }

    companion object {
        const val NAME = "NetworkInfo"
    }
}
