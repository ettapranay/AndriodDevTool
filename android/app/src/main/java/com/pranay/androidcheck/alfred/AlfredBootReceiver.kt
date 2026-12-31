package com.pranay.androidcheck.alfred

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Sets Alfred's saved reminders again after the phone restarts, this app is updated, or the clock or time zone is changed. */
class AlfredBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val a = intent?.action
        if (a != Intent.ACTION_BOOT_COMPLETED && a != Intent.ACTION_MY_PACKAGE_REPLACED &&
            a != Intent.ACTION_TIMEZONE_CHANGED && a != Intent.ACTION_TIME_CHANGED
        ) return
        AlfredReminderCore.restoreAll(context.applicationContext, System.currentTimeMillis())
    }
}
