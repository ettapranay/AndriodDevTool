package com.pranay.androidcheck.camerainfo

import android.content.Context
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.MediaRecorder
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.pranay.androidcheck.NativeCameraInfoSpec

/**
 * Camera2 characteristics only. The camera is never opened, so no camera permission is needed and
 * nothing is captured. Values the HAL does not report are returned as null.
 */
class CameraInfoModule(private val reactContext: ReactApplicationContext) :
    NativeCameraInfoSpec(reactContext) {

    override fun getName(): String = NAME

    private inline fun <T> safe(block: () -> T): T? = try { block() } catch (_: Throwable) { null }

    private fun floats(a: FloatArray?) = Arguments.createArray().also { arr -> a?.forEach { arr.pushDouble(it.toDouble()) } }
    private fun ints(a: IntArray?) = Arguments.createArray().also { arr -> a?.forEach { arr.pushInt(it) } }

    private fun size(m: WritableMap, key: String, w: Int?, h: Int?) {
        if (w != null && h != null && w > 0 && h > 0) {
            val s = Arguments.createMap(); s.putInt("width", w); s.putInt("height", h); m.putMap(key, s)
        } else m.putNull(key)
    }

    override fun getCameras(promise: Promise) {
        try {
            val mgr = reactContext.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val list = Arguments.createArray()
            for (id in mgr.cameraIdList) {
                val c = safe { mgr.getCameraCharacteristics(id) } ?: continue
                val m = Arguments.createMap()
                m.putString("id", id)
                m.putInt("facing", c.get(CameraCharacteristics.LENS_FACING) ?: -1) // 0 front 1 back 2 external
                m.putInt("sensorOrientation", c.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: -1)
                m.putInt("hardwareLevel", c.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL) ?: -1)

                val px = c.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE)
                size(m, "pixelArray", px?.width, px?.height)
                val phys = c.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE)
                if (phys != null) {
                    val s = Arguments.createMap()
                    s.putDouble("width", phys.width.toDouble()); s.putDouble("height", phys.height.toDouble())
                    m.putMap("sensorSizeMm", s)
                } else m.putNull("sensorSizeMm")

                m.putArray("focalLengths", floats(c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)))
                m.putArray("apertures", floats(c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES)))
                m.putArray("oisModes", ints(c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)))
                m.putArray("afModes", ints(c.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES)))
                m.putArray("capabilities", ints(c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)))
                m.putBoolean("flash", c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) ?: false)
                val zoom = c.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM)
                if (zoom != null) m.putDouble("maxDigitalZoom", zoom.toDouble()) else m.putNull("maxDigitalZoom")
                val minFocus = c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE)
                if (minFocus != null) m.putDouble("minFocusDiopters", minFocus.toDouble()) else m.putNull("minFocusDiopters")

                // Largest JPEG still and largest video size the camera advertises.
                val map = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
                val jpeg = safe { map?.getOutputSizes(ImageFormat.JPEG)?.maxByOrNull { it.width.toLong() * it.height } }
                size(m, "maxJpeg", jpeg?.width, jpeg?.height)
                val video = safe { map?.getOutputSizes(MediaRecorder::class.java)?.maxByOrNull { it.width.toLong() * it.height } }
                size(m, "maxVideo", video?.width, video?.height)

                val physIds = Arguments.createArray()
                // Physical sub-cameras of a logical camera exist from Android 9 (API 28).
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    safe { c.physicalCameraIds.forEach { physIds.pushString(it) } }
                }
                m.putArray("physicalIds", physIds)
                list.pushMap(m)
            }
            val out = Arguments.createMap()
            out.putArray("cameras", list)
            promise.resolve(out)
        } catch (e: Throwable) {
            promise.reject("E_CAMERA", e.message, e)
        }
    }

    companion object {
        const val NAME = "CameraInfo"
    }
}
