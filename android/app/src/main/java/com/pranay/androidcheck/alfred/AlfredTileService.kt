package com.pranay.androidcheck.alfred

import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.pranay.androidcheck.MainActivity

/**
 * Quick Settings tile "Alfred". Tapping it only OPENS the app on Alfred's voice screen (androidcheck://alfred). It never starts the
 * microphone: listening begins only when the user then taps the mic button inside the app. The tile holds no state, runs no
 * background work and needs no permission beyond the system's BIND_QUICK_SETTINGS_TILE on the service declaration.
 */
class AlfredTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        qsTile?.let {
            it.state = Tile.STATE_INACTIVE
            it.label = "Alfred"
            if (Build.VERSION.SDK_INT >= 29) it.subtitle = "Voice assistant"
            it.updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(ALFRED_URI), this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        // On a locked phone Android asks for the unlock first; the tile never bypasses the lock screen.
        if (Build.VERSION.SDK_INT >= 34) {
            val pi = PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            startActivityAndCollapse(pi)
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }

    companion object {
        const val ALFRED_URI = "androidcheck://alfred"
    }
}
