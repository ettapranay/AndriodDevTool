package com.pranay.androidcheck.camerapreview

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.os.Handler
import android.os.HandlerThread
import android.util.Size
import android.view.Surface
import android.view.TextureView
import android.widget.FrameLayout
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event

/**
 * Shows the live picture of the back camera and nothing else: no photo, video or frame is captured,
 * stored or sent. The camera is opened only while `active` is true and the app is in the foreground,
 * and is always released when the view is hidden, dropped or the app is paused.
 */
class CameraPreviewView(private val rc: ThemedReactContext) : FrameLayout(rc),
    TextureView.SurfaceTextureListener, LifecycleEventListener {

    private val texture = TextureView(rc)
    private var active = false
    private var device: CameraDevice? = null
    private var session: CameraCaptureSession? = null
    private var thread: HandlerThread? = null
    private var handler: Handler? = null
    @Volatile private var opening = false
    private var shutdownDone = false

    init {
        addView(texture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        texture.surfaceTextureListener = this
        rc.addLifecycleEventListener(this)
    }

    fun setActive(value: Boolean) {
        active = value
        if (value) openIfReady() else closeCamera()
    }

    fun shutdown() {
        if (shutdownDone) return
        shutdownDone = true
        active = false
        closeCamera()
        rc.removeLifecycleEventListener(this)
    }

    private class StatusEvent(surfaceId: Int, viewId: Int, private val status: String, private val message: String) :
        Event<StatusEvent>(surfaceId, viewId) {
        override fun getEventName() = "topStatus"
        override fun getEventData(): WritableMap = Arguments.createMap().apply {
            putString("status", status); putString("message", message)
        }
    }

    private fun emit(status: String, message: String = "") {
        val id = id
        if (id == NO_ID) return
        UIManagerHelper.getEventDispatcherForReactTag(rc, id)
            ?.dispatchEvent(StatusEvent(UIManagerHelper.getSurfaceId(rc), id, status, message))
    }

    private fun backCameraId(cm: CameraManager): String? = cm.cameraIdList.firstOrNull {
        cm.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
    }

    /** Largest 4:3 size up to 1280 wide: it shows the whole sensor, which the measurement maths relies on. */
    private fun pickPreviewSize(cm: CameraManager, id: String): Size? {
        val sizes = cm.getCameraCharacteristics(id)
            .get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
            ?.getOutputSizes(SurfaceTexture::class.java) ?: return null
        return sizes.filter { it.width * 3 == it.height * 4 && it.width <= 1280 }.maxByOrNull { it.width }
            ?: sizes.filter { it.width <= 1280 }.minByOrNull { Math.abs(it.width.toDouble() / it.height - 4.0 / 3.0) }
    }

    private fun openIfReady() {
        if (!active || !texture.isAvailable || device != null || opening || !isAttachedToWindow) return
        if (rc.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            emit("permissionRequired"); return
        }
        opening = true
        try {
            val cm = rc.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val id = backCameraId(cm) ?: run { opening = false; emit("failed", "This phone has no back camera."); return }
            val size = pickPreviewSize(cm, id) ?: run { opening = false; emit("failed", "No preview size available."); return }
            texture.surfaceTexture?.setDefaultBufferSize(size.width, size.height)
            val th = HandlerThread("AndriodCheckPreview").also { it.start() }
            thread = th
            val h = Handler(th.looper)
            handler = h
            cm.openCamera(id, object : CameraDevice.StateCallback() {
                override fun onOpened(camera: CameraDevice) {
                    opening = false
                    if (!active || shutdownDone) { camera.close(); return }
                    device = camera
                    startSession(camera, h)
                }
                override fun onDisconnected(camera: CameraDevice) {
                    opening = false; camera.close(); device = null; emit("failed", "The camera was disconnected.")
                }
                override fun onError(camera: CameraDevice, error: Int) {
                    opening = false; camera.close(); device = null
                    emit("failed", if (error == ERROR_CAMERA_IN_USE) "The camera is in use by another app." else "The camera could not be opened (error $error).")
                }
            }, h)
        } catch (e: SecurityException) {
            opening = false; emit("permissionRequired")
        } catch (e: CameraAccessException) {
            opening = false; emit("failed", e.message ?: "Camera access failed.")
        } catch (e: Throwable) {
            opening = false; emit("failed", e.message ?: "The camera could not be started.")
        }
    }

    @Suppress("DEPRECATION")
    private fun startSession(camera: CameraDevice, h: Handler) {
        try {
            val st = texture.surfaceTexture ?: return
            val surface = Surface(st)
            val req = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                addTarget(surface)
                set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
            }
            camera.createCaptureSession(listOf(surface), object : CameraCaptureSession.StateCallback() {
                override fun onConfigured(s: CameraCaptureSession) {
                    if (device !== camera) { s.close(); return }
                    session = s
                    try { s.setRepeatingRequest(req.build(), null, h); emit("started") }
                    catch (e: Throwable) { emit("failed", e.message ?: "Preview failed.") }
                }
                override fun onConfigureFailed(s: CameraCaptureSession) { emit("failed", "The preview could not be configured.") }
            }, h)
        } catch (e: Throwable) {
            emit("failed", e.message ?: "Preview failed.")
        }
    }

    private fun closeCamera() {
        try { session?.close() } catch (_: Throwable) {}
        try { device?.close() } catch (_: Throwable) {}
        session = null
        device = null
        opening = false
        thread?.quitSafely()
        thread = null
        handler = null
    }

    override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) = openIfReady()
    override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {}
    override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean { closeCamera(); return true }
    override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {}

    override fun onAttachedToWindow() { super.onAttachedToWindow(); openIfReady() }
    override fun onDetachedFromWindow() { closeCamera(); super.onDetachedFromWindow() }

    override fun onHostResume() { openIfReady() }
    override fun onHostPause() { closeCamera() }
    override fun onHostDestroy() { shutdown() }
}
