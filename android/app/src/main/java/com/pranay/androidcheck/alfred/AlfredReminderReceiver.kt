package com.pranay.androidcheck.alfred

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Delivers one Alfred reminder when its alarm goes off. Not exported: only this app's own alarm can reach it. */
class AlfredReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != AlfredReminderCore.ACTION_FIRE) return
        val id = intent.getStringExtra(AlfredReminderCore.EXTRA_ID) ?: return
        AlfredReminderCore.fire(context.applicationContext, id)
    }
}
