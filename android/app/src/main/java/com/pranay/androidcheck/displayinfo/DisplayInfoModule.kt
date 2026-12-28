package com.pranay.androidcheck.displayinfo

import android.content.Context
import android.hardware.display.DisplayManager
import android.os.Build
import android.provider.Settings
import android.util.DisplayMetrics
import android.view.Display
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.pranay.androidcheck.NativeDisplayInfoSpec

/** Panel facts from the default Display. Every optional read is isolated so one failure leaves nulls, not a crash. */
class DisplayInfoModule(private val reactContext: ReactApplicationContext) :
    NativeDisplayInfoSpec(reactContext) {

    override fun getName(): String = NAME

    private inline fun <T> safe(block: () -> T): T? = try { block() } catch (_: Throwable) { null }

    @Suppress("DEPRECATION")
    override fun getDisplayInfo(promise: Promise) {
        try {
            val dm = reactContext.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
            val d = dm.getDisplay(Display.DEFAULT_DISPLAY)
            val out = Arguments.createMap()
            val real = DisplayMetrics()
            d.getRealMetrics(real)

            out.putString("name", safe { d.name })
            out.putInt("widthPx", real.widthPixels)
            out.putInt("heightPx", real.heightPixels)
            out.putInt("densityDpi", real.densityDpi)
            out.putDouble("density", real.density.toDouble())
            out.putDouble("xdpi", real.xdpi.toDouble())
            out.putDouble("ydpi", real.ydpi.toDouble())
            out.putDouble("fontScale", reactContext.resources.configuration.fontScale.toDouble())
            out.putInt("rotation", safe { d.rotation } ?: 0)
            out.putDouble("refreshRate", d.refreshRate.toDouble())

            // ---- supported modes (resolution x refresh rate) --------------------------------
            val modes = Arguments.createArray()
            safe {
                for (m in d.supportedModes) {
                    val mm = Arguments.createMap()
                    mm.putInt("id", m.modeId)
                    mm.putInt("width", m.physicalWidth)
                    mm.putInt("height", m.physicalHeight)
                    mm.putDouble("refreshRate", m.refreshRate.toDouble())
                    modes.pushMap(mm)
                }
            }
            out.putArray("modes", modes)
            out.putInt("activeModeId", safe { d.mode.modeId } ?: -1)

            // ---- colour and HDR -------------------------------------------------------------
            out.putBoolean("wideColorGamut", safe { d.isWideColorGamut } ?: false)
            val hdrTypes = Arguments.createArray()
            val hdr = safe { d.hdrCapabilities }
            val types: IntArray? = safe {
                if (Build.VERSION.SDK_INT >= 34) d.mode.supportedHdrTypes else hdr?.supportedHdrTypes
            }
            types?.forEach { hdrTypes.pushInt(it) }
            out.putArray("hdrTypes", hdrTypes)
            val maxLum = hdr?.desiredMaxLuminance
            if (maxLum != null && maxLum > 0f) out.putDouble("hdrMaxLuminance", maxLum.toDouble())
            else out.putNull("hdrMaxLuminance")

            // ---- user settings (readable without permission) --------------------------------
            val cr = reactContext.contentResolver
            val brightness = safe { Settings.System.getInt(cr, Settings.System.SCREEN_BRIGHTNESS) }
            if (brightness != null) out.putInt("brightness", brightness) else out.putNull("brightness")
            val auto = safe { Settings.System.getInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE) }
            if (auto != null) out.putBoolean("autoBrightness", auto == 1) else out.putNull("autoBrightness")
            val timeout = safe { Settings.System.getInt(cr, Settings.System.SCREEN_OFF_TIMEOUT) }
            if (timeout != null) out.putInt("screenTimeoutMs", timeout) else out.putNull("screenTimeoutMs")

            promise.resolve(out)
        } catch (e: Throwable) {
            promise.reject("E_DISPLAY", e.message, e)
        }
    }

    companion object {
        const val NAME = "DisplayInfo"
    }
}
