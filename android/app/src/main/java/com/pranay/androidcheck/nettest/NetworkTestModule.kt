package com.pranay.androidcheck.nettest

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.SystemClock
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeNetworkTestSpec
import java.io.Closeable
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.net.URL
import java.util.Collections
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicLong

/**
 * The user-started network tests of the Network analyzer. Nothing here runs by itself: every call is one explicit test
 * the user chose, started from JavaScript, and each returns a plain result (it never throws to the caller).
 *
 * Privacy and safety:
 *  - It sends no personal data. Latency opens a TCP connection and sends nothing. DNS resolves one fixed hostname.
 *    The speed test moves a fixed number of meaningless bytes. No cookies, no identifiers and no request body besides zeros.
 *  - Every transfer is capped in bytes AND in time, and can be cancelled at any moment (sockets are closed).
 *  - Traffic goes through the active network (Network.socketFactory / openConnection), not around it.
 *  - It needs the INTERNET permission, and only this module uses it.
 */
class NetworkTestModule(private val reactContext: ReactApplicationContext) :
    NativeNetworkTestSpec(reactContext) {

    override fun getName(): String = NAME

    /** Runs with an id up to this value are cancelled. */
    private val cancelledUpTo = AtomicLong(-1)
    private val open = Collections.synchronizedSet(mutableSetOf<Closeable>())
    private val pool: ExecutorService = Executors.newCachedThreadPool { r -> Thread(r, "NetworkTest").apply { isDaemon = true } }

    private val cm get() = reactContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private fun cancelled(runId: Long) = runId <= cancelledUpTo.get()
    private fun nowMs(): Double = SystemClock.elapsedRealtimeNanos() / 1_000_000.0

    override fun cancelTests(runId: Double) {
        cancelledUpTo.accumulateAndGet(runId.toLong()) { a, b -> maxOf(a, b) }
        synchronized(open) { open.toList() }.forEach { try { it.close() } catch (e: Exception) { /* already closed */ } }
    }

    /** Runs `body` off the main thread and always resolves with a map. */
    private fun run(runId: Double, promise: Promise, body: (Long, Network) -> WritableMap) {
        val id = runId.toLong()
        pool.execute {
            val out: WritableMap = try {
                if (cancelled(id)) {
                    result(false, "cancelled").also { it.putBoolean("cancelled", true) }
                } else {
                    val net = cm.activeNetwork
                    if (net == null) result(false, "noNetwork") else body(id, net)
                }
            } catch (e: SecurityException) {
                result(false, "permission")
            } catch (e: Exception) {
                if (cancelled(id)) result(false, "cancelled").also { it.putBoolean("cancelled", true) } else result(false, "failed")
            }
            if (!out.hasKey("cancelled")) out.putBoolean("cancelled", cancelled(id))
            promise.resolve(out)
        }
    }

    private fun result(ok: Boolean, error: String?): WritableMap = Arguments.createMap().also {
        it.putBoolean("ok", ok)
        if (error == null) it.putNull("error") else it.putString("error", error)
    }

    override fun dnsTest(runId: Double, host: String, timeoutMs: Double, promise: Promise) = run(runId, promise) { id, net ->
        val t0 = nowMs()
        val future = pool.submit(Callable { net.getAllByName(host).size })
        try {
            val count = future.get(timeoutMs.toLong(), TimeUnit.MILLISECONDS)
            result(true, null).also {
                it.putDouble("durationMs", nowMs() - t0)
                it.putInt("addressCount", count)
            }
        } catch (e: TimeoutException) {
            future.cancel(true)
            result(false, "timeout")
        } catch (e: ExecutionException) {
            if (cancelled(id)) result(false, "cancelled") else result(false, if (e.cause is java.net.UnknownHostException) "unknownHost" else "failed")
        }
    }

    override fun latencyTest(runId: Double, ip: String, port: Double, count: Double, timeoutMs: Double, promise: Promise) =
        run(runId, promise) { id, net ->
            val addr = InetAddress.getByName(ip) // a literal IP: no DNS is used
            val samples = Arguments.createArray()
            val n = count.toInt().coerceIn(1, 10)
            for (i in 0 until n) {
                if (cancelled(id)) break
                val s = net.socketFactory.createSocket()
                open.add(s)
                try {
                    val t0 = nowMs()
                    s.connect(InetSocketAddress(addr, port.toInt()), timeoutMs.toInt())
                    samples.pushDouble(nowMs() - t0)
                } catch (e: Exception) {
                    samples.pushNull() // this probe got no answer
                } finally {
                    open.remove(s)
                    try { s.close() } catch (e: Exception) { /* ignore */ }
                }
                if (i < n - 1 && !cancelled(id)) Thread.sleep(250)
            }
            result(true, null).also { it.putArray("samples", samples) }
        }

    override fun gatewayTest(runId: Double, ip: String, timeoutMs: Double, promise: Promise) = run(runId, promise) { _, _ ->
        val addr = InetAddress.getByName(ip) // a literal IP from the link properties
        val t0 = nowMs()
        val reachable = addr.isReachable(timeoutMs.toInt())
        result(true, null).also {
            it.putBoolean("reachable", reachable)
            it.putDouble("durationMs", nowMs() - t0)
        }
    }

    override fun downloadTest(runId: Double, url: String, maxBytes: Double, maxMs: Double, promise: Promise) = run(runId, promise) { id, net ->
        val conn = net.openConnection(URL(url)) as HttpURLConnection
        open.add(Closeable { conn.disconnect() })
        val closer = open.last()
        try {
            conn.connectTimeout = 5000
            conn.readTimeout = 5000
            conn.useCaches = false
            conn.requestMethod = "GET"
            conn.instanceFollowRedirects = false
            val t0 = nowMs()
            val status = conn.responseCode
            if (status != 200) return@run result(false, "http$status")
            val ttfb = nowMs() - t0
            val buf = ByteArray(64 * 1024)
            var total = 0L
            var measured = 0L
            var firstAt = -1.0
            val limit = maxBytes.toLong()
            conn.inputStream.use { input ->
                while (total < limit && nowMs() - t0 < maxMs && !cancelled(id)) {
                    val n = input.read(buf)
                    if (n < 0) break
                    if (firstAt < 0) firstAt = nowMs() else measured += n // the first chunk starts the clock
                    total += n
                }
            }
            val end = nowMs()
            result(true, null).also {
                it.putDouble("totalBytes", total.toDouble())
                it.putDouble("measuredBytes", measured.toDouble())
                it.putDouble("measuredMs", if (firstAt < 0) 0.0 else end - firstAt)
                it.putDouble("ttfbMs", ttfb)
            }
        } catch (e: SocketTimeoutException) {
            result(false, "timeout")
        } finally {
            open.remove(closer)
            conn.disconnect()
        }
    }

    override fun uploadTest(runId: Double, url: String, bytes: Double, maxMs: Double, promise: Promise) = run(runId, promise) { id, net ->
        val size = bytes.toLong()
        val conn = net.openConnection(URL(url)) as HttpURLConnection
        open.add(Closeable { conn.disconnect() })
        val closer = open.last()
        try {
            conn.connectTimeout = 5000
            conn.readTimeout = 8000
            conn.useCaches = false
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Content-Type", "application/octet-stream")
            conn.setFixedLengthStreamingMode(size)
            conn.connect() // the connection set-up (including TLS) is not part of the measured time
            val chunk = ByteArray(64 * 1024)
            var sent = 0L
            val t0 = nowMs()
            conn.outputStream.use { out ->
                while (sent < size && nowMs() - t0 < maxMs && !cancelled(id)) {
                    val n = minOf(chunk.size.toLong(), size - sent).toInt()
                    out.write(chunk, 0, n)
                    sent += n
                }
                out.flush()
            }
            if (sent < size) {
                // stopped early (time cap or cancel): the body is incomplete, so no response is waited for
                return@run result(true, null).also {
                    it.putDouble("measuredBytes", sent.toDouble())
                    it.putDouble("measuredMs", nowMs() - t0)
                    it.putBoolean("complete", false)
                }
            }
            val status = conn.responseCode // the server confirming it received everything
            val ms = nowMs() - t0
            if (status !in 200..299) return@run result(false, "http$status")
            result(true, null).also {
                it.putDouble("measuredBytes", sent.toDouble())
                it.putDouble("measuredMs", ms)
                it.putBoolean("complete", true)
            }
        } catch (e: SocketTimeoutException) {
            result(false, "timeout")
        } finally {
            open.remove(closer)
            conn.disconnect()
        }
    }

    override fun invalidate() {
        cancelTests(Long.MAX_VALUE.toDouble())
        pool.shutdownNow()
        super.invalidate()
    }

    companion object {
        const val NAME = "NetworkTest"
    }
}
