package com.pranay.androidcheck.camerapreview

import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManagerDelegate
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.viewmanagers.AndriodCameraPreviewManagerDelegate
import com.facebook.react.viewmanagers.AndriodCameraPreviewManagerInterface

@ReactModule(name = CameraPreviewManager.NAME)
class CameraPreviewManager : SimpleViewManager<CameraPreviewView>(),
    AndriodCameraPreviewManagerInterface<CameraPreviewView> {

    private val delegate = AndriodCameraPreviewManagerDelegate(this)

    override fun getDelegate(): ViewManagerDelegate<CameraPreviewView> = delegate
    override fun getName(): String = NAME
    override fun createViewInstance(context: ThemedReactContext) = CameraPreviewView(context)

    @ReactProp(name = "active")
    override fun setActive(view: CameraPreviewView, value: Boolean) = view.setActive(value)

    override fun onDropViewInstance(view: CameraPreviewView) {
        view.shutdown()
        super.onDropViewInstance(view)
    }

    override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
        mapOf("topStatus" to mapOf("registrationName" to "onStatus"))

    companion object {
        const val NAME = "AndriodCameraPreview"
    }
}
