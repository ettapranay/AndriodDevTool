package com.pranay.androidcheck.alfred

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeAlfredVoiceSpec
import java.util.Locale

/**
 * Speech recognition and Text-to-Speech for Alfred.
 *
 *  - Recognition runs only between startListening() and a result / error / stop / cancel / pause / destroy. It is OFFLINE ONLY: it uses
 *    SpeechRecognizer.createOnDeviceSpeechRecognizer (Android 13+) and only when isOnDeviceRecognitionAvailable() is true. There is no
 *    fallback to the default (possibly cloud) recognizer: if the on-device recognizer or its language pack is missing, startListening()
 *    answers "offlineUnavailable". This app never records, saves or uploads audio.
 *  - There is no hotword and no background service: leaving the foreground cancels listening and stops speech.
 *  - Text-to-Speech uses the engine installed on the phone and reports the language it actually accepted.
 */
class AlfredVoiceModule(private val reactContext: ReactApplicationContext) :
    NativeAlfredVoiceSpec(reactContext), LifecycleEventListener {

    override fun getName(): String = NAME

    private val main = Handler(Looper.getMainLooper())

    private var recognizer: SpeechRecognizer? = null
    private var sessionId = 0L

    private var tts: TextToSpeech? = null
    private var ttsState = "idle" // idle | initializing | ready | failed | unavailable
    private var ttsLanguageSupported = false
    private var ttsLanguageTag: String? = null
    private val ttsWaiting = mutableListOf<Promise>()
    @Volatile private var speaking = false

    init {
        reactContext.addLifecycleEventListener(this)
    }

    private fun granted(p: String) = reactContext.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private inline fun <T> safe(block: () -> T): T? = try { block() } catch (_: Throwable) { null }

    private fun emit(map: WritableMap) {
        try {
            reactContext.emitDeviceEvent(EVENT_NAME, map)
        } catch (_: Exception) {
            // JS side is gone; lifecycle cleanup will release everything
        }
    }

    private fun sessionEvent(type: String, id: Long): WritableMap =
        Arguments.createMap().apply { putString("type", type); putDouble("sessionId", id.toDouble()) }

    // ---- status ----------------------------------------------------------------------------------------
    override fun getStatus(promise: Promise) {
        val out = Arguments.createMap()
        out.putBoolean("recognitionAvailable", safe { SpeechRecognizer.isRecognitionAvailable(reactContext) } ?: false)
        out.putBoolean(
            "onDeviceAvailable",
            if (Build.VERSION.SDK_INT >= 31) safe { SpeechRecognizer.isOnDeviceRecognitionAvailable(reactContext) } ?: false else false,
        )
        out.putBoolean("offlineReady", offlineSupported())
        out.putBoolean("micGranted", granted(Manifest.permission.RECORD_AUDIO))
        out.putBoolean("listening", recognizer != null)
        out.putBoolean("speaking", speaking)
        promise.resolve(out)
    }

    /** True only when Android 13+ reports an on-device recognizer. Nothing else counts as offline. */
    private fun offlineSupported(): Boolean =
        Build.VERSION.SDK_INT >= 33 && (safe { SpeechRecognizer.isOnDeviceRecognitionAvailable(reactContext) } ?: false)

    /** Asks the recognition provider which languages it supports. Many providers answer nothing; then the list is empty. */
    override fun getRecognitionLanguages(promise: Promise) {
        var done = false
        val finish = { languages: List<String>, preferred: String? ->
            if (!done) {
                done = true
                val out = Arguments.createMap()
                val arr = Arguments.createArray()
                languages.distinct().forEach { arr.pushString(it) }
                out.putArray("languages", arr)
                if (preferred != null) out.putString("preferred", preferred) else out.putNull("preferred")
                promise.resolve(out)
            }
        }
        try {
            val i = RecognizerIntent.getVoiceDetailsIntent(reactContext)
            if (i == null) { finish(emptyList(), null); return }
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(context: Context?, intent: Intent?) {
                    val extras = getResultExtras(false)
                    val langs = extras?.getStringArrayList(RecognizerIntent.EXTRA_SUPPORTED_LANGUAGES) ?: arrayListOf()
                    finish(langs, extras?.getString(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE))
                }
            }
            reactContext.sendOrderedBroadcast(i, null, receiver, main, Activity.RESULT_OK, null, null)
            main.postDelayed({ finish(emptyList(), null) }, 1500)
        } catch (_: Throwable) {
            finish(emptyList(), null)
        }
    }

    // ---- recognition -----------------------------------------------------------------------------------
    private fun errorName(code: Int): String = when (code) {
        SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "networkTimeout"
        SpeechRecognizer.ERROR_NETWORK -> "network"
        SpeechRecognizer.ERROR_AUDIO -> "audio"
        SpeechRecognizer.ERROR_SERVER -> "server"
        SpeechRecognizer.ERROR_CLIENT -> "client"
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "speechTimeout"
        SpeechRecognizer.ERROR_NO_MATCH -> "noMatch"
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "busy"
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
        10 -> "tooManyRequests"
        11 -> "serverDisconnected"
        12 -> "languageNotSupported"
        13 -> "languageUnavailable"
        else -> "other"
    }

    private fun releaseRecognizer() {
        val r = recognizer
        recognizer = null
        if (r != null) {
            safe { r.setRecognitionListener(null) }
            safe { r.cancel() }
            safe { r.destroy() }
        }
    }

    private var lastRms = 0L

    private fun listener(id: Long) = object : RecognitionListener {
        private fun current() = id == sessionId && recognizer != null
        override fun onReadyForSpeech(params: Bundle?) { if (current()) emit(sessionEvent("ready", id)) }
        override fun onBeginningOfSpeech() { if (current()) emit(sessionEvent("speechStart", id)) }
        override fun onRmsChanged(rmsdB: Float) {
            if (!current()) return
            val now = SystemClock.uptimeMillis()
            if (now - lastRms < 60) return // at most ~16 events per second
            lastRms = now
            // typical range of the recogniser's level is about -2 (silence) to 10 (loud speech) dB
            val level = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
            emit(sessionEvent("rms", id).apply { putDouble("level", level.toDouble()) })
        }
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() { if (current()) emit(sessionEvent("processing", id)) }
        override fun onPartialResults(partialResults: Bundle?) {
            if (!current()) return
            val text = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: return
            emit(sessionEvent("partial", id).apply { putString("text", text) })
        }
        override fun onResults(results: Bundle?) {
            if (!current()) return
            val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
            releaseRecognizer()
            if (text.isNullOrBlank()) {
                emit(sessionEvent("error", id).apply { putString("code", "noMatch") })
            } else {
                emit(sessionEvent("result", id).apply { putString("text", text) })
                emit(sessionEvent("end", id).apply { putString("reason", "done") })
            }
        }
        override fun onError(error: Int) {
            if (!current()) return
            releaseRecognizer()
            emit(sessionEvent("error", id).apply { putString("code", errorName(error)) })
        }
        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    override fun startListening(sessionId: Double, languageTag: String, promise: Promise) {
        main.post {
            val out = Arguments.createMap()
            try {
                if (!granted(Manifest.permission.RECORD_AUDIO)) {
                    out.putString("status", "permissionRequired"); promise.resolve(out); return@post
                }
                if (!offlineSupported()) {
                    // never fall back to the default recognizer: it may send audio to a server
                    out.putString("status", "offlineUnavailable")
                    out.putString("message", "Offline speech recognition is unavailable.")
                    promise.resolve(out); return@post
                }
                if (recognizer != null) {
                    out.putString("status", "busy"); promise.resolve(out); return@post
                }
                stopSpeakingInternal() // never let the recogniser hear Alfred's own voice
                val id = sessionId.toLong()
                this.sessionId = id
                val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(reactContext)
                r.setRecognitionListener(listener(id))
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                    putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, reactContext.packageName)
                    putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                    if (languageTag.isNotBlank()) putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
                }
                recognizer = r
                r.startListening(intent)
                out.putString("status", "started")
            } catch (e: Throwable) {
                releaseRecognizer()
                out.putString("status", "failed"); out.putString("message", e.message ?: "Could not start listening.")
            }
            promise.resolve(out)
        }
    }

    override fun stopListening() {
        main.post {
            val r = recognizer ?: return@post
            val id = sessionId
            // Ask for the result of what was already heard; a result, an error or the timeout below ends the session.
            safe { r.stopListening() }
            emit(sessionEvent("processing", id))
            main.postDelayed({
                if (recognizer === r && sessionId == id) {
                    releaseRecognizer()
                    emit(sessionEvent("error", id).apply { putString("code", "speechTimeout") })
                }
            }, 6000)
        }
    }

    override fun cancelListening() {
        main.post {
            if (recognizer == null) return@post
            val id = sessionId
            releaseRecognizer()
            emit(sessionEvent("end", id).apply { putString("reason", "cancelled") })
        }
    }

    // ---- text to speech --------------------------------------------------------------------------------
    private fun resolveInit(promise: Promise) {
        val out = Arguments.createMap()
        when (ttsState) {
            "ready" -> {
                out.putString("status", "ready")
                out.putBoolean("languageSupported", ttsLanguageSupported)
                if (ttsLanguageTag != null) out.putString("languageTag", ttsLanguageTag) else out.putNull("languageTag")
                out.putBoolean("offlineVoice", currentVoiceOffline())
            }
            "unavailable" -> { out.putString("status", "unavailable"); out.putString("message", "No Text-to-Speech engine is installed.") }
            else -> { out.putString("status", "failed"); out.putString("message", "The Text-to-Speech engine did not start.") }
        }
        promise.resolve(out)
    }

    /** True when the voice Android is using does not need a network connection. Unknown voices count as not offline. */
    private fun currentVoiceOffline(): Boolean {
        val v = tts?.let { safe { it.voice } } ?: return false
        return !v.isNetworkConnectionRequired
    }

    private fun finishInit(state: String) {
        ttsState = state
        val waiting = ttsWaiting.toList()
        ttsWaiting.clear()
        waiting.forEach { resolveInit(it) }
    }

    override fun initSpeech(promise: Promise) {
        main.post {
            when (ttsState) {
                "ready", "unavailable" -> resolveInit(promise)
                "initializing" -> ttsWaiting.add(promise)
                else -> {
                    ttsWaiting.add(promise)
                    ttsState = "initializing"
                    try {
                        var created: TextToSpeech? = null
                        created = TextToSpeech(reactContext) { status ->
                            main.post {
                                val engine = created
                                if (ttsState != "initializing" || engine == null) {
                                    if (engine != null && tts !== engine) safe { engine.shutdown() }
                                    return@post
                                }
                                if (status != TextToSpeech.SUCCESS) {
                                    safe { engine.shutdown() }
                                    finishInit("failed"); return@post
                                }
                                tts = engine
                                val lang = safe { engine.setLanguage(Locale.getDefault()) } ?: TextToSpeech.LANG_NOT_SUPPORTED
                                ttsLanguageSupported = lang >= TextToSpeech.LANG_AVAILABLE
                                ttsLanguageTag = Locale.getDefault().toLanguageTag()
                                safe {
                                    engine.setAudioAttributes(
                                        AudioAttributes.Builder()
                                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                            .setUsage(AudioAttributes.USAGE_ASSISTANT)
                                            .build(),
                                    )
                                }
                                // prefer an installed (offline) voice for the current language when the default one needs a network
                                safe {
                                    val cur = engine.voice
                                    if (cur != null && cur.isNetworkConnectionRequired) {
                                        val alt = engine.voices?.firstOrNull { v ->
                                            !v.isNetworkConnectionRequired &&
                                                v.locale.language == Locale.getDefault().language &&
                                                !v.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
                                        }
                                        if (alt != null) engine.voice = alt
                                    }
                                }
                                engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                                    private fun idOf(u: String?) = u?.removePrefix("u")?.toLongOrNull()
                                    override fun onStart(utteranceId: String?) {
                                        speaking = true
                                        idOf(utteranceId)?.let { emit(utteranceEvent("ttsStart", it)) }
                                    }
                                    override fun onDone(utteranceId: String?) {
                                        speaking = false
                                        idOf(utteranceId)?.let { emit(utteranceEvent("ttsDone", it)) }
                                    }
                                    @Deprecated("Deprecated in Java")
                                    override fun onError(utteranceId: String?) {
                                        speaking = false
                                        idOf(utteranceId)?.let { emit(utteranceEvent("ttsError", it)) }
                                    }
                                    override fun onError(utteranceId: String?, errorCode: Int) {
                                        speaking = false
                                        idOf(utteranceId)?.let { emit(utteranceEvent("ttsError", it)) }
                                    }
                                })
                                finishInit("ready")
                            }
                        }
                        main.postDelayed({
                            if (ttsState == "initializing") {
                                safe { created?.shutdown() }
                                finishInit("failed")
                            }
                        }, 5000)
                    } catch (e: Throwable) {
                        finishInit("failed")
                    }
                }
            }
        }
    }

    /** Installed voices that work without a network: { voices: [{ name, language, offline }], current }. */
    override fun getVoices(promise: Promise) {
        main.post {
            val out = Arguments.createMap()
            val arr = Arguments.createArray()
            val engine = tts
            if (engine != null) {
                safe {
                    engine.voices?.filter { !it.isNetworkConnectionRequired && !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }
                        ?.sortedBy { it.name }
                        ?.take(60)
                        ?.forEach { v ->
                            arr.pushMap(Arguments.createMap().apply {
                                putString("name", v.name)
                                putString("language", v.locale.toLanguageTag())
                            })
                        }
                }
                val cur = safe { engine.voice }
                if (cur != null) out.putString("current", cur.name) else out.putNull("current")
            } else out.putNull("current")
            out.putArray("voices", arr)
            promise.resolve(out)
        }
    }

    /** Selects one of the installed offline voices by name. Network voices are refused. */
    override fun setVoice(name: String, promise: Promise) {
        main.post {
            val out = Arguments.createMap()
            val engine = tts
            val v = if (engine != null) safe { engine.voices?.firstOrNull { it.name == name } } else null
            if (engine == null || v == null || v.isNetworkConnectionRequired) {
                out.putString("status", "failed")
            } else {
                val r = safe { engine.setVoice(v) }
                out.putString("status", if (r == TextToSpeech.SUCCESS) "ok" else "failed")
            }
            promise.resolve(out)
        }
    }

    private fun utteranceEvent(type: String, id: Long): WritableMap =
        Arguments.createMap().apply { putString("type", type); putDouble("utteranceId", id.toDouble()) }

    override fun speak(utteranceId: Double, text: String, rate: Double, volume: Double, promise: Promise) {
        main.post {
            val out = Arguments.createMap()
            val engine = tts
            if (ttsState != "ready" || engine == null) {
                out.putString("status", if (ttsState == "unavailable") "unavailable" else "failed")
                out.putString("message", "Text-to-Speech is not ready.")
                promise.resolve(out); return@post
            }
            try {
                engine.setSpeechRate(rate.toFloat().coerceIn(0.5f, 2.0f))
                val max = TextToSpeech.getMaxSpeechInputLength()
                val clipped = if (text.length > max) text.substring(0, max) else text
                val params = Bundle().apply {
                    putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume.toFloat().coerceIn(0f, 1f))
                }
                val r = engine.speak(clipped, TextToSpeech.QUEUE_FLUSH, params, "u${utteranceId.toLong()}")
                if (r == TextToSpeech.SUCCESS) out.putString("status", "started")
                else { out.putString("status", "failed"); out.putString("message", "Android did not accept the text.") }
            } catch (e: Throwable) {
                out.putString("status", "failed"); out.putString("message", e.message ?: "Could not speak.")
            }
            promise.resolve(out)
        }
    }

    private fun stopSpeakingInternal() {
        val engine = tts
        val was = speaking
        speaking = false
        if (engine != null) safe { engine.stop() }
        if (was) emit(Arguments.createMap().apply { putString("type", "ttsStopped") })
    }

    override fun stopSpeaking() {
        main.post { stopSpeakingInternal() }
    }

    // ---- lifecycle: no microphone and no speech in the background ---------------------------------------
    private fun releaseAll(reason: String) {
        val had = recognizer != null
        val id = sessionId
        releaseRecognizer()
        if (had) emit(sessionEvent("end", id).apply { putString("reason", reason) })
        stopSpeakingInternal()
    }

    override fun onHostResume() {}
    override fun onHostPause() { main.post { releaseAll("background") } }
    override fun onHostDestroy() {
        main.post {
            releaseAll("background")
            shutdownTts()
        }
    }

    private fun shutdownTts() {
        val engine = tts
        tts = null
        ttsState = "idle"
        speaking = false
        if (engine != null) {
            safe { engine.stop() }
            safe { engine.shutdown() }
        }
        ttsWaiting.clear()
    }

    override fun invalidate() {
        main.post {
            releaseRecognizer()
            shutdownTts()
        }
        reactContext.removeLifecycleEventListener(this)
        super.invalidate()
    }

    companion object {
        const val NAME = "AlfredVoice"
        const val EVENT_NAME = "AndriodCheckAlfredVoice"
    }
}
