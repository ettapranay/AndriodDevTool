package com.pranay.androidcheck

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Our own native modules (not autolinked because they live inside the app).
          add(com.pranay.androidcheck.hardwareinfo.HardwareInfoPackage())
          add(com.pranay.androidcheck.cpuinfo.CpuInfoPackage())
          add(com.pranay.androidcheck.batteryinfo.BatteryInfoPackage())
          add(com.pranay.androidcheck.memoryinfo.MemoryInfoPackage())
          add(com.pranay.androidcheck.storageinfo.StorageInfoPackage())
          add(com.pranay.androidcheck.sensorinfo.SensorInfoPackage())
          add(com.pranay.androidcheck.networkinfo.NetworkInfoPackage())
          add(com.pranay.androidcheck.nettest.NetworkTestPackage())
          add(com.pranay.androidcheck.gnss.GnssAnalyzerPackage())
          add(com.pranay.androidcheck.bluetooth.BluetoothInfoPackage())
          add(com.pranay.androidcheck.nfc.NfcInfoPackage())
          add(com.pranay.androidcheck.usb.UsbInfoPackage())
          add(com.pranay.androidcheck.displayinfo.DisplayInfoPackage())
          add(com.pranay.androidcheck.camerainfo.CameraInfoPackage())
          add(com.pranay.androidcheck.hwtest.HardwareTestPackage())
          add(com.pranay.androidcheck.appstorage.AppStoragePackage())
          add(com.pranay.androidcheck.camerapreview.CameraPreviewPackage())
          add(com.pranay.androidcheck.morseplayer.MorsePlayerPackage())
          add(com.pranay.androidcheck.alfred.AlfredVoicePackage())
          add(com.pranay.androidcheck.alfred.AlfredRemindersPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
