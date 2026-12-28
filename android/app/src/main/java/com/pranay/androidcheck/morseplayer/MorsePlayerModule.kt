package com.pranay.androidcheck.morseplayer

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeMorsePlayerSpec
import kotlin.math.PI
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Plays Morse on the speaker, the vibration motor and the camera flash.
 *
 * Timing: the speaker sound is rendered into ONE audio buffer from the exact millisecond durations, and
 * the vibration is ONE waveform, so both are timed by Android itself and cannot drift. The flash is
 * switched by a thread that waits for absolute times measured from the moment playback starts.
 * Safety: everything is switched off by stop(), when playback ends, and when the app goes to the
 * background. Nothing is recorded, saved or sent.
 */
class MorsePlayerModule(private val reactContext: ReactApplicationContext) :
    NativeMorsePlayerSpec(reactContext), LifecycleEventListener {

    override fun getName(): String = NAME

    private val camMgr get() = reactContext.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    private val lock = Any()
    private var generation = 0 // bumped by every play / stop so an old timeline thread knows to quit
    @Volatile private var track: AudioTrack? = null
    @Volatile private var runner: Thread? = null
    private var torchId: String? = null
    @Volatile private var torchOn = false

    init {
        reactContext.addLifecycleEventListener(this)
    }

    private inline fun <T> safe(block: () -> T): T? = try { block() } catch (_: Throwable) { null }

    private fun vibrator(): Vibrator? =
        if (Build.VERSION.SDK_INT >= 31) {
            (reactContext.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? android.os.VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            reactContext.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }

    private fun findTorchCamera(): String? = safe {
        camMgr.cameraIdList.firstOrNull { id ->
            val c = camMgr.getCameraCharacteristics(id)
            c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true &&
                c.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
        } ?: camMgr.cameraIdList.firstOrNull { id ->
            camMgr.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
        }
    }

    private fun setTorch(on: Boolean) {
        val id = torchId ?: return
        if (torchOn == on) return
        if (safe { camMgr.setTorchMode(id, on) } != null) torchOn = on
    }

    private fun fail(promise: Promise, message: String) {
        val out = Arguments.createMap()
        out.putString("status", "failed")
        out.putString("message", message)
        promise.resolve(out)
    }

    // ---- sequence playback -----------------------------------------------------------------------------

    override fun play(segmentsMs: ReadableArray, frequencyHz: Double, sound: Boolean, vibrate: Boolean, flash: Boolean, promise: Promise) {
        try {
            stopInternal()
            val n = segmentsMs.size()
            if (n == 0) return fail(promise, "There is nothing to play.")
            if (n > MAX_SEGMENTS) return fail(promise, "The message is too long to play.")
            val segs = LongArray(n) { segmentsMs.getDouble(it).toLong().coerceAtLeast(1L) }
            if (segs.sum() > MAX_TOTAL_MS) return fail(promise, "The message is too long to play (limit 5 minutes).")

            val unsupported = Arguments.createArray()
            val vib = if (vibrate) vibrator()?.takeIf { it.hasVibrator() } else null
            if (vibrate && vib == null) unsupported.pushString("vibration")
            if (flash && torchId == null) torchId = findTorchCamera()
            val useTorch = flash && torchId != null
            if (flash && !useTorch) unsupported.pushString("flashlight")
            if (!sound && vib == null && !useTorch) return fail(promise, "None of the chosen outputs is available on this phone.")

            val gen = synchronized(lock) { ++generation }
            val audio = if (sound) buildSequenceTrack(segs, frequencyHz) else null
            track = audio
            audio?.play()
            if (vib != null) {
                val timings = LongArray(n + 1)
                for (i in 0 until n) timings[i + 1] = segs[i]
                vib.vibrate(VibrationEffect.createWaveform(timings, -1))
            }
            val t0 = SystemClock.elapsedRealtime()
            val thread = Thread { runTimeline(gen, segs, t0, useTorch) }
            runner = thread
            thread.start()

            val out = Arguments.createMap()
            out.putString("status", "started")
            out.putArray("unsupported", unsupported)
            promise.resolve(out)
        } catch (e: Throwable) {
            stopInternal()
            fail(promise, e.message ?: "Playback could not start.")
        }
    }

    private fun runTimeline(gen: Int, segs: LongArray, t0: Long, useTorch: Boolean) {
        try {
            var at = 0L
            for (i in segs.indices) {
                val wait = t0 + at - SystemClock.elapsedRealtime()
                if (wait > 0) Thread.sleep(wait)
                if (gen != generation) return
                if (useTorch) setTorch(i % 2 == 0)
                emit("segment", i)
                at += segs[i]
            }
            val wait = t0 + at - SystemClock.elapsedRealtime()
            if (wait > 0) Thread.sleep(wait)
            if (gen != generation) return
            emit("done", segs.size)
            synchronized(lock) { if (gen == generation) releaseOutputs() }
        } catch (_: InterruptedException) {
            // stop() interrupted the wait; it already switched everything off
        }
    }

    private fun emit(event: String, index: Int) {
        val m: WritableMap = Arguments.createMap()
        m.putString("event", event)
        m.putInt("index", index)
        reactContext.emitDeviceEvent(EVENT_NAME, m)
    }

    /** One mono buffer for the whole message: a sine tone with 5 ms fades (no clicks) and silence in the gaps. */
    private fun buildSequenceTrack(segs: LongArray, frequencyHz: Double): AudioTrack {
        val rate = SAMPLE_RATE
        val freq = frequencyHz.coerceIn(200.0, 2000.0)
        val frames = (segs.sum() * rate / 1000).toInt() + 1
        val data = ShortArray(frames)
        val ramp = (rate * 0.005).toInt().coerceAtLeast(1)
        var startMs = 0L
        for (i in segs.indices) {
            if (i % 2 == 0) {
                val s0 = (startMs * rate / 1000).toInt()
                val s1 = ((startMs + segs[i]) * rate / 1000).toInt().coerceAtMost(frames)
                val len = s1 - s0
                for (k in 0 until len) {
                    val env = minOf(1.0, k / ramp.toDouble(), (len - k) / ramp.toDouble())
                    data[s0 + k] = (sin(2.0 * PI * freq * k / rate) * env * 0.6 * Short.MAX_VALUE).toInt().toShort()
                }
            }
            startMs += segs[i]
        }
        return staticTrack(data)
    }

    private fun staticTrack(data: ShortArray): AudioTrack {
        val t = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
            )
            .setAudioFormat(
                AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(SAMPLE_RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(),
            )
            .setBufferSizeInBytes(data.size * 2)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build()
        t.write(data, 0, data.size)
        return t
    }

    // ---- hand key --------------------------------------------------------------------------------------

    override fun keyDown(frequencyHz: Double, sound: Boolean, vibrate: Boolean, flash: Boolean, promise: Promise) {
        try {
            stopInternal()
            val unsupported = Arguments.createArray()
            val vib = if (vibrate) vibrator()?.takeIf { it.hasVibrator() } else null
            if (vibrate && vib == null) unsupported.pushString("vibration")
            if (flash && torchId == null) torchId = findTorchCamera()
            val useTorch = flash && torchId != null
            if (flash && !useTorch) unsupported.pushString("flashlight")
            if (!sound && vib == null && !useTorch) return fail(promise, "None of the chosen outputs is available on this phone.")

            if (sound) {
                // Exactly one second holding a whole number of cycles, looped, so the loop point is seamless.
                val hz = frequencyHz.coerceIn(200.0, 2000.0).roundToInt()
                val data = ShortArray(SAMPLE_RATE) { k -> (sin(2.0 * PI * hz * k / SAMPLE_RATE) * 0.6 * Short.MAX_VALUE).toInt().toShort() }
                val t = staticTrack(data)
                t.setLoopPoints(0, data.size, -1)
                track = t
                t.play()
            }
            vib?.vibrate(VibrationEffect.createOneShot(MAX_KEY_MS, VibrationEffect.DEFAULT_AMPLITUDE))
            if (useTorch) setTorch(true)

            val out = Arguments.createMap()
            out.putString("status", "started")
            out.putArray("unsupported", unsupported)
            promise.resolve(out)
        } catch (e: Throwable) {
            stopInternal()
            fail(promise, e.message ?: "The key could not start.")
        }
    }

    override fun keyUp() = stopInternal()

    override fun stop() = stopInternal()

    // ---- clipboard (plain text only; read only when the user taps Paste) -----------------------------

    override fun copyText(text: String): Boolean = try {
        val cm = reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("Morse", text))
        true
    } catch (_: Throwable) {
        false
    }

    override fun pasteText(): String? = try {
        val cm = reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(reactContext)?.toString()
    } catch (_: Throwable) {
        null
    }

    // ---- shutdown ----------------------------------------------------------------------------------------

    private fun stopInternal() {
        synchronized(lock) {
            generation++
            runner?.interrupt()
            runner = null
            releaseOutputs()
        }
    }

    private fun releaseOutputs() {
        val t = track
        track = null
        if (t != null) {
            safe { t.stop() }
            safe { t.release() }
        }
        safe { vibrator()?.cancel() }
        setTorch(false)
    }

    override fun onHostResume() {}
    override fun onHostPause() = stopInternal()
    override fun onHostDestroy() = stopInternal()

    override fun invalidate() {
        stopInternal()
        reactContext.removeLifecycleEventListener(this)
        super.invalidate()
    }

    companion object {
        const val NAME = "MorsePlayer"
        const val EVENT_NAME = "AndriodCheckMorse"
        private const val SAMPLE_RATE = 22050
        private const val MAX_SEGMENTS = 20000
        private const val MAX_TOTAL_MS = 300_000L
        private const val MAX_KEY_MS = 60_000L
    }
}
