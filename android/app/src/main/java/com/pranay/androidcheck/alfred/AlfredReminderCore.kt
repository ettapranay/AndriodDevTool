package com.pranay.androidcheck.alfred

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONObject
import com.pranay.androidcheck.R

/**
 * Shared reminder logic used by the React Native module and by the two receivers (alarm and boot).
 *
 * Each reminder is one inexact, idle-friendly alarm (no exact-alarm special access). The scheduled reminders are also kept in a
 * private SharedPreferences file so they can be set again after a restart or an app update. A reminder is removed from that file
 * the moment it fires, which is what prevents a second notification for the same reminder.
 */
object AlfredReminderCore {
    const val CHANNEL_ID = "alfred_reminders"
    const val ACTION_FIRE = "com.pranay.androidcheck.ALFRED_REMINDER"
    const val EXTRA_ID = "reminderId"
    private const val PREFS = "alfred_reminders"
    private const val FIRED_PREFS = "alfred_reminders_fired"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun firedPrefs(ctx: Context) = ctx.getSharedPreferences(FIRED_PREFS, Context.MODE_PRIVATE)

    /** Reminders whose alarm went off since the app last read this list: id -> "firedAtMs,shown". Cleared by the app once saved. */
    fun fired(ctx: Context): Map<String, String> = firedPrefs(ctx).all.mapValues { it.value.toString() }

    fun clearFired(ctx: Context, ids: List<String>) {
        val e = firedPrefs(ctx).edit()
        ids.forEach { e.remove(it) }
        e.apply()
    }

    private fun pendingFor(ctx: Context, id: String): PendingIntent {
        val i = Intent(ctx, AlfredReminderReceiver::class.java).apply {
            action = ACTION_FIRE
            data = Uri.parse("alfred://reminder/" + Uri.encode(id))
            putExtra(EXTRA_ID, id)
        }
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun ids(ctx: Context): List<String> = prefs(ctx).all.keys.toList()

    /** Returns false when the alarm could not be set. */
    fun schedule(ctx: Context, id: String, title: String, body: String, atMs: Long): Boolean {
        return try {
            val entry = JSONObject().put("t", title).put("b", body).put("at", atMs)
            prefs(ctx).edit().putString(id, entry.toString()).apply()
            val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            // Inexact on purpose: Android may deliver it a little late, but no special "exact alarm" access is needed.
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pendingFor(ctx, id))
            true
        } catch (_: Throwable) {
            prefs(ctx).edit().remove(id).apply()
            false
        }
    }

    fun cancel(ctx: Context, id: String) {
        try {
            val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val pi = pendingFor(ctx, id)
            am.cancel(pi)
            pi.cancel()
        } catch (_: Throwable) {
        }
        prefs(ctx).edit().remove(id).apply()
        try {
            (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(notificationId(id))
        } catch (_: Throwable) {
        }
    }

    fun cancelAll(ctx: Context) {
        ids(ctx).forEach { cancel(ctx, it) }
    }

    /** Called by the alarm. A missing entry means it was cancelled or already delivered, so nothing is shown. */
    fun fire(ctx: Context, id: String, missed: Boolean = false) {
        val raw = prefs(ctx).getString(id, null) ?: return
        prefs(ctx).edit().remove(id).apply()
        try {
            val o = JSONObject(raw)
            val shown = notify(ctx, id, o.optString("t", "Reminder"), o.optString("b", ""), missed)
            // Remember that the alarm really went off, and whether Android was allowed to show it, so the app can say so truthfully.
            firedPrefs(ctx).edit().putString(id, "${System.currentTimeMillis()},$shown").apply()
        } catch (_: Throwable) {
        }
    }

    /** After a restart or app update: set future reminders again and show the ones that came due while the phone was off. */
    fun restoreAll(ctx: Context, nowMs: Long) {
        for (id in ids(ctx)) {
            val raw = prefs(ctx).getString(id, null) ?: continue
            try {
                val o = JSONObject(raw)
                val at = o.optLong("at", 0L)
                if (at > nowMs) schedule(ctx, id, o.optString("t", "Reminder"), o.optString("b", ""), at)
                else fire(ctx, id, missed = true)
            } catch (_: Throwable) {
                prefs(ctx).edit().remove(id).apply()
            }
        }
    }

    fun notificationId(id: String): Int = 0x41000000 or (id.hashCode() and 0x00FFFFFF)

    private fun ensureChannel(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            val ch = NotificationChannel(CHANNEL_ID, "Alfred reminders", NotificationManager.IMPORTANCE_DEFAULT)
            ch.description = "Reminders for the tasks you ask Alfred to remember"
            nm.createNotificationChannel(ch)
        }
    }

    private fun notify(ctx: Context, id: String, title: String, body: String, missed: Boolean): Boolean {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        // Without the Notifications permission (Android 13+) or with notifications switched off, Android drops the notification.
        if (!nm.areNotificationsEnabled()) return false
        ensureChannel(ctx)
        val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val content = if (open != null) PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) else null
        val text = when {
            missed && body.isNotBlank() -> "$body (it came due while the phone was off)"
            missed -> "It came due while the phone was off"
            body.isNotBlank() -> body
            else -> "Reminder from Alfred"
        }
        val n = Notification.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_alfred)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .apply { if (content != null) setContentIntent(content) }
            .build()
        return try {
            nm.notify(notificationId(id), n)
            true
        } catch (_: Throwable) {
            false
        }
    }
}
