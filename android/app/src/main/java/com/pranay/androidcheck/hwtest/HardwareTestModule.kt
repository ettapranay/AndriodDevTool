package com.pranay.androidcheck.hwtest

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.pranay.androidcheck.NativeHardwareTestSpec
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Drives the output/input hardware for the interactive tests: torch, vibration motor, speaker tone
 * and microphone level. Safety rules: the torch is turned off, the tone stopped and the microphone
 * released whenever the app is paused or the module is destroyed. Microphone audio is reduced to
 * a loudness number in memory and is never saved or sent anywhere.
 */
class HardwareTestModule(private val reactContext: ReactApplicationContext) :
    NativeHardwareTestSpec(reactContext), LifecycleEventListener {

    override fun getName(): String = NAME

    private val main = Handler(Looper.getMainLooper())
    private val camMgr get() = reactContext.getSystemService(Context.CAMERA_SERVICE) as CameraManager

    private var torchId: String? = null
    private var torchOn = false
    /** Set only by Alfred's flashlight command: the user asked for the light to stay on, so pausing the app does not switch it off. */
    private var torchHold = false
    @Volatile private var track: AudioTrack? = null
    @Volatile private var record: AudioRecord? = null
    @Volatile private var micThread: Thread? = null

    init {
        reactContext.addLifecycleEventListener(this)
    }

    private inline fun <T> safe(block: () -> T): T? = try { block() } catch (_: Throwable) { null }

    @Suppress("DEPRECATION")
    private fun vibrator(): Vibrator? =
        if (Build.VERSION.SDK_INT >= 31) {
            val vm = reactContext.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? android.os.VibratorManager
            vm?.defaultVibrator
        } else reactContext.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator

    private fun findTorchCamera(): String? = safe {
        camMgr.cameraIdList.firstOrNull { id ->
            val c = camMgr.getCameraCharacteristics(id)
            c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true &&
                c.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
        } ?: camMgr.cameraIdList.firstOrNull { id ->
            camMgr.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
        }
    }

    override fun getCapabilities(promise: Promise) {
        try {
            val pm = reactContext.packageManager
            val am = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val out = Arguments.createMap()
            out.putBoolean("vibrator", safe { vibrator()?.hasVibrator() } ?: false)
            out.putBoolean("flash", findTorchCamera() != null)
            out.putBoolean("speaker", pm.hasSystemFeature(PackageManager.FEATURE_AUDIO_OUTPUT))
            out.putBoolean("microphone", pm.hasSystemFeature(PackageManager.FEATURE_MICROPHONE))
            out.putBoolean("earpiece", safe {
                am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type == android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
            } ?: false)
            val max = safe { am.getStreamMaxVolume(AudioManager.STREAM_MUSIC) } ?: 0
            val cur = safe { am.getStreamVolume(AudioManager.STREAM_MUSIC) } ?: 0
            out.putInt("mediaVolume", cur)
            out.putInt("mediaVolumeMax", max)
            out.putBoolean("headphonesConnected", safe {
                am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
                    it.type == android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                        it.type == android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                        it.type == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                }
            } ?: false)
            promise.resolve(out)
        } catch (e: Throwable) {
            promise.reject("E_HWTEST", e.message, e)
        }
    }

    // ---- torch ---------------------------------------------------------------------------------
    override fun setTorch(on: Boolean, promise: Promise) = applyTorch(on, false, promise)

    /** Like setTorch, but the torch stays on while the app is in the background (the user asked Alfred for a flashlight). */
    override fun setTorchHold(on: Boolean, promise: Promise) = applyTorch(on, on, promise)

    /**
     * Reads the real torch state from Android (not from a variable): a TorchCallback reports the current state as soon as it
     * is registered. Resolves { supported, state: 'on' | 'off' | 'unavailable' | 'unknown' }.
     */
    override fun getTorchState(promise: Promise) {
        val id = torchId ?: findTorchCamera().also { torchId = it }
        val out = Arguments.createMap()
        if (id == null) {
            out.putBoolean("supported", false); out.putString("state", "unknown")
            promise.resolve(out); return
        }
        out.putBoolean("supported", true)
        var done = false
        val finish = { state: String, cb: CameraManager.TorchCallback? ->
            if (!done) {
                done = true
                if (cb != null) safe { camMgr.unregisterTorchCallback(cb) }
                out.putString("state", state)
                promise.resolve(out)
            }
        }
        val cb = object : CameraManager.TorchCallback() {
            override fun onTorchModeChanged(cameraId: String, enabled: Boolean) {
                if (cameraId == id) finish(if (enabled) "on" else "off", this)
            }
            override fun onTorchModeUnavailable(cameraId: String) {
                if (cameraId == id) finish("unavailable", this)
            }
        }
        try {
            camMgr.registerTorchCallback(cb, main)
            main.postDelayed({ finish("unknown", cb) }, 800)
        } catch (e: Throwable) {
            finish("unknown", cb)
        }
    }

    private fun applyTorch(on: Boolean, hold: Boolean, promise: Promise) {
        val id = torchId ?: findTorchCamera().also { torchId = it }
        val out = Arguments.createMap()
        if (id == null) {
            out.putBoolean("ok", false); out.putBoolean("systemConfirmed", false)
            out.putString("message", "No camera with a flash unit was found.")
            promise.resolve(out); return
        }
        var done = false
        val cb = object : CameraManager.TorchCallback() {
            override fun onTorchModeChanged(cameraId: String, enabled: Boolean) {
                if (cameraId == id && enabled == on && !done) {
                    done = true
                    camMgr.unregisterTorchCallback(this)
                    torchOn = on; torchHold = hold
                    out.putBoolean("ok", true); out.putBoolean("systemConfirmed", true)
                    promise.resolve(out)
                }
            }
            override fun onTorchModeUnavailable(cameraId: String) {
                if (cameraId == id && !done) {
                    done = true
                    camMgr.unregisterTorchCallback(this)
                    out.putBoolean("ok", false); out.putBoolean("systemConfirmed", false)
                    out.putString("message", "The flash is in use by another app.")
                    promise.resolve(out)
                }
            }
        }
        try {
            camMgr.registerTorchCallback(cb, main)
            camMgr.setTorchMode(id, on)
            // If the state already matched, no callback fires; resolve after a short wait.
            main.postDelayed({
                if (!done) {
                    done = true
                    camMgr.unregisterTorchCallback(cb)
                    torchOn = on; torchHold = hold
                    out.putBoolean("ok", true); out.putBoolean("systemConfirmed", false)
                    promise.resolve(out)
                }
            }, 1200)
        } catch (e: Throwable) {
            done = true
            safe { camMgr.unregisterTorchCallback(cb) }
            out.putBoolean("ok", false); out.putBoolean("systemConfirmed", false)
            out.putString("message", e.message ?: "Could not switch the flash.")
            promise.resolve(out)
        }
    }

    // ---- vibration -----------------------------------------------------------------------------
    @Suppress("DEPRECATION")
    override fun vibrate(durationMs: Double, promise: Promise) {
        val out = Arguments.createMap()
        val v = vibrator()
        if (v == null || !v.hasVibrator()) {
            out.putBoolean("ok", false); out.putString("message", "This device has no vibration motor.")
            promise.resolve(out); return
        }
        try {
            val ms = durationMs.toLong().coerceIn(50, 2000)
            v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
            out.putBoolean("ok", true)
        } catch (e: Throwable) {
            out.putBoolean("ok", false); out.putString("message", e.message)
        }
        promise.resolve(out)
    }

    override fun cancelVibration() { safe { vibrator()?.cancel() } }

    // ---- speaker tone --------------------------------------------------------------------------
    override fun playTone(channel: String, frequencyHz: Double, durationMs: Double, promise: Promise) {
        stopToneInternal()
        Thread {
            val out = Arguments.createMap()
            try {
                val rate = 44100
                val frames = (rate * durationMs / 1000.0).toInt().coerceIn(rate / 10, rate * 5)
                val data = ShortArray(frames * 2)
                val fade = rate / 50 // 20 ms fade in/out avoids clicks
                for (i in 0 until frames) {
                    var a = sin(2.0 * PI * frequencyHz * i / rate)
                    val env = minOf(1.0, i / fade.toDouble(), (frames - i) / fade.toDouble())
                    a *= env * 0.6
                    val s = (a * Short.MAX_VALUE).toInt().toShort()
                    data[2 * i] = if (channel == "right") 0 else s
                    data[2 * i + 1] = if (channel == "left") 0 else s
                }
                val t = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build(),
                    )
                    .setAudioFormat(
                        AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build(),
                    )
                    .setBufferSizeInBytes(data.size * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC).build()
                track = t
                t.write(data, 0, data.size)
                t.play()
                Thread.sleep(durationMs.toLong().coerceIn(100, 5000) + 80)
                out.putBoolean("ok", true)
            } catch (e: Throwable) {
                out.putBoolean("ok", false); out.putString("message", e.message)
            } finally {
                stopToneInternal()
            }
            promise.resolve(out)
        }.start()
    }

    /**
     * Plays a tone meant for the call earpiece. Android is asked to route it there, then asked which
     * output device it really used; the result says so honestly (routedToEarpiece), because the
     * system may refuse (for example when headphones are connected).
     */
    override fun playEarpieceTone(frequencyHz: Double, durationMs: Double, promise: Promise) {
        stopToneInternal()
        Thread {
            val out = Arguments.createMap()
            try {
                val am = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val earpiece = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
                    .firstOrNull { it.type == android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
                if (earpiece == null) {
                    out.putBoolean("ok", false); out.putBoolean("routedToEarpiece", false)
                    out.putString("message", "Android reports no earpiece on this device.")
                    promise.resolve(out); return@Thread
                }
                val rate = 44100
                val frames = (rate * durationMs / 1000.0).toInt().coerceIn(rate / 10, rate * 5)
                val data = ShortArray(frames)
                val fade = rate / 50
                for (i in 0 until frames) {
                    val env = minOf(1.0, i / fade.toDouble(), (frames - i) / fade.toDouble())
                    data[i] = (sin(2.0 * PI * frequencyHz * i / rate) * env * 0.4 * Short.MAX_VALUE).toInt().toShort()
                }
                val t = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build(),
                    )
                    .setAudioFormat(
                        AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(),
                    )
                    .setBufferSizeInBytes(data.size * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC).build()
                track = t
                t.setPreferredDevice(earpiece)
                t.write(data, 0, data.size)
                t.play()
                Thread.sleep(250) // let routing settle before asking where it went
                val routed = safe { t.routedDevice?.type == android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE } ?: false
                Thread.sleep(durationMs.toLong().coerceIn(100, 5000) + 80)
                out.putBoolean("ok", true); out.putBoolean("routedToEarpiece", routed)
            } catch (e: Throwable) {
                out.putBoolean("ok", false); out.putBoolean("routedToEarpiece", false); out.putString("message", e.message)
            } finally {
                stopToneInternal()
            }
            promise.resolve(out)
        }.start()
    }

    private fun stopToneInternal() {
        val t = track
        track = null
        safe { t?.stop() }
        safe { t?.release() }
    }

    override fun stopTone() = stopToneInternal()

    // ---- microphone ----------------------------------------------------------------------------
    override fun startMic(promise: Promise) {
        val out = Arguments.createMap()
        if (reactContext.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            out.putString("status", "permissionRequired"); out.putString("permission", Manifest.permission.RECORD_AUDIO)
            promise.resolve(out); return
        }
        stopMicInternal()
        try {
            val rate = 16000
            val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min <= 0) throw IllegalStateException("Microphone buffer unavailable")
            val rec = AudioRecord(MediaRecorder.AudioSource.MIC, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, min * 2)
            if (rec.state != AudioRecord.STATE_INITIALIZED) {
                rec.release()
                throw IllegalStateException("The microphone is in use by another app or unavailable.")
            }
            record = rec
            rec.startRecording()
            val th = Thread {
                val buf = ShortArray(rate / 10) // 100 ms windows
                while (!Thread.currentThread().isInterrupted && record === rec) {
                    val n = rec.read(buf, 0, buf.size)
                    if (n <= 0) continue
                    var peak = 0
                    var sum = 0.0
                    for (i in 0 until n) {
                        val s = buf[i].toInt()
                        peak = maxOf(peak, abs(s))
                        sum += s.toDouble() * s
                    }
                    val m = Arguments.createMap()
                    m.putDouble("peak", peak / 32768.0)
                    m.putDouble("rms", sqrt(sum / n) / 32768.0)
                    reactContext.emitDeviceEvent(MIC_EVENT, m)
                }
            }
            micThread = th
            th.start()
            out.putString("status", "started")
        } catch (e: Throwable) {
            stopMicInternal()
            out.putString("status", "failed"); out.putString("message", e.message)
        }
        promise.resolve(out)
    }

    private fun stopMicInternal() {
        val r = record
        record = null
        micThread?.interrupt()
        micThread = null
        safe { r?.stop() }
        safe { r?.release() }
    }

    override fun stopMic() = stopMicInternal()

    // ---- lifecycle: never leave hardware running in the background -----------------------------
    private fun releaseAll(keepHeldTorch: Boolean = false) {
        stopMicInternal()
        stopToneInternal()
        safe { vibrator()?.cancel() }
        val id = torchId
        if (keepHeldTorch && torchHold) return // the user asked Alfred for a flashlight; leave it on until they ask for off
        if (torchOn && id != null) safe { camMgr.setTorchMode(id, false) }
        torchOn = false
        torchHold = false
    }

    override fun onHostResume() {}
    override fun onHostPause() = releaseAll(keepHeldTorch = true)
    override fun onHostDestroy() = releaseAll()

    override fun invalidate() {
        releaseAll()
        reactContext.removeLifecycleEventListener(this)
        super.invalidate()
    }

    companion object {
        const val NAME = "HardwareTest"
        const val MIC_EVENT = "AndriodCheckMic"
    }
}
