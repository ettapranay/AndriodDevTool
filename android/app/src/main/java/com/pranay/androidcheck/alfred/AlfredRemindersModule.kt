package com.pranay.androidcheck.alfred

import android.Manifest
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.pranay.androidcheck.NativeAlfredRemindersSpec

/** Local reminder notifications for Alfred. See AlfredReminderCore for how a reminder is stored and delivered. */
class AlfredRemindersModule(private val reactContext: ReactApplicationContext) : NativeAlfredRemindersSpec(reactContext) {

    override fun getName(): String = NAME

    override fun getStatus(promise: Promise) {
        try {
            val nm = reactContext.getSystemService(android.content.Context.NOTIFICATION_SERVICE) as NotificationManager
            val sdk = Build.VERSION.SDK_INT
            val out = Arguments.createMap()
            out.putInt("sdk", sdk)
            out.putBoolean("permissionRequired", sdk >= 33)
            out.putBoolean(
                "permissionGranted",
                sdk < 33 || reactContext.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED,
            )
            out.putBoolean("notificationsEnabled", nm.areNotificationsEnabled())
            val ch = nm.getNotificationChannel(AlfredReminderCore.CHANNEL_ID)
            out.putBoolean("channelBlocked", ch != null && ch.importance == NotificationManager.IMPORTANCE_NONE)
            out.putInt("scheduledCount", AlfredReminderCore.ids(reactContext).size)
            promise.resolve(out)
        } catch (e: Throwable) {
            promise.reject("E_ALFRED_REMINDERS", e.message, e)
        }
    }

    override fun schedule(id: String, title: String, body: String, atMs: Double, promise: Promise) {
        val out = Arguments.createMap()
        val at = atMs.toLong()
        if (id.isBlank()) {
            out.putString("status", "failed"); out.putString("message", "Missing reminder id."); promise.resolve(out); return
        }
        if (at <= System.currentTimeMillis()) {
            out.putString("status", "past"); promise.resolve(out); return
        }
        val ok = AlfredReminderCore.schedule(reactContext.applicationContext, id, title, body, at)
        out.putString("status", if (ok) "scheduled" else "failed")
        if (!ok) out.putString("message", "Android would not set the alarm.")
        promise.resolve(out)
    }

    override fun cancel(id: String, promise: Promise) {
        AlfredReminderCore.cancel(reactContext.applicationContext, id)
        promise.resolve(Arguments.createMap().apply { putString("status", "cancelled") })
    }

    override fun cancelAll(promise: Promise) {
        AlfredReminderCore.cancelAll(reactContext.applicationContext)
        promise.resolve(Arguments.createMap().apply { putString("status", "cancelled") })
    }

    override fun getScheduledIds(promise: Promise) {
        val out = Arguments.createMap()
        val arr = Arguments.createArray()
        AlfredReminderCore.ids(reactContext).forEach { arr.pushString(it) }
        out.putArray("ids", arr)
        promise.resolve(out)
    }

    override fun getFired(promise: Promise) {
        val out = Arguments.createMap()
        val arr = Arguments.createArray()
        AlfredReminderCore.fired(reactContext.applicationContext).forEach { (id, v) ->
            val parts = v.split(",")
            val m = Arguments.createMap()
            m.putString("id", id)
            m.putDouble("firedAt", parts.getOrNull(0)?.toDoubleOrNull() ?: 0.0)
            m.putBoolean("shown", parts.getOrNull(1) == "true")
            arr.pushMap(m)
        }
        out.putArray("fired", arr)
        promise.resolve(out)
    }

    override fun clearFired(ids: com.facebook.react.bridge.ReadableArray, promise: Promise) {
        val list = (0 until ids.size()).mapNotNull { ids.getString(it) }
        AlfredReminderCore.clearFired(reactContext.applicationContext, list)
        promise.resolve(Arguments.createMap().apply { putString("status", "cleared") })
    }

    override fun openNotificationSettings(promise: Promise) {
        val out = Arguments.createMap()
        try {
            val i = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactContext.startActivity(i)
            out.putString("status", "opened")
        } catch (_: Throwable) {
            out.putString("status", "unavailable")
        }
        promise.resolve(out)
    }

    companion object {
        const val NAME = "AlfredReminders"
    }
}
