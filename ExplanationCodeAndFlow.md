# AndriodCheck: Code and Flow Explained Simply

This guide explains the whole **AndriodCheck** app, like a story, for someone who is just starting to code.
Everything here comes from the real project files. If something is not in the project, this guide says so instead of making it up.

> **How to read this:** Start at Part 1 and go down. Each part builds on the one before it.
> Words in `code font` are real names from the project, so you can search for them.

---

## Table of contents

1. [What is this app?](#1-what-is-this-app)
2. [The big picture (architecture)](#2-the-big-picture-architecture)
3. [Folder structure](#3-folder-structure)
4. [Things this app does NOT have (honest list)](#4-things-this-app-does-not-have-honest-list)
5. [The three layers, in kid language](#5-the-three-layers-in-kid-language)
6. [How the app starts (step by step)](#6-how-the-app-starts-step-by-step)
7. [The "I don't know" safety box: `Readable`](#7-the-i-dont-know-safety-box-readable)
8. [One full journey: reading the battery](#8-one-full-journey-reading-the-battery)
9. [The native modules (the Kotlin helpers)](#9-the-native-modules-the-kotlin-helpers)
10. [The pure-logic files (`src/core`)](#10-the-pure-logic-files-srccore)
11. [Hooks: the app's "assistants"](#11-hooks-the-apps-assistants)
12. [Screens and features](#12-screens-and-features)
    - [12.1 One-Tap Full Diagnosis](#121-one-tap-full-diagnosis)
    - [12.2 Device Health History](#122-device-health-history)
    - [12.3 Charging Analyzer](#123-charging-analyzer)
    - [12.4 Storage Analyzer](#124-storage-analyzer)
    - [12.5 Network Analyzer](#125-network-analyzer)
    - [12.6 GPS and GNSS Analyzer](#126-gps-and-gnss-analyzer)
    - [12.7 Bluetooth Analyzer](#127-bluetooth-analyzer)
    - [12.8 NFC Analyzer](#128-nfc-analyzer)
    - [12.9 USB and OTG Analyzer](#129-usb-and-otg-analyzer)
13. [Navigation and the left-side menu](#13-navigation-and-the-left-side-menu)
14. [Live sensors: how streaming works](#14-live-sensors-how-streaming-works)
15. [Hardware tests](#15-hardware-tests)
16. [Tools (compass, leveler, camera ruler, and more)](#16-tools-compass-leveler-camera-ruler-and-more)
17. [Saving data: the "database" of this app](#17-saving-data-the-database-of-this-app)
18. [Permissions, privacy and dependencies](#18-permissions-privacy-and-dependencies)
19. [How frontend, backend and database talk](#19-how-frontend-backend-and-database-talk)
20. [Tests that check the code](#20-tests-that-check-the-code)
21. [How the app is built and released](#21-how-the-app-is-built-and-released)
22. [Glossary](#22-glossary)

---

## 1. What is this app?

Imagine your phone is a little robot. **AndriodCheck is like a doctor for the robot.** It looks inside and shows you:

- what the robot is made of (brain = CPU, memory = RAM, storage, screen, cameras),
- how it feels right now (battery, temperature, network, sensors),
- whether its body parts work (17 hardware tests),
- how it has been doing over days and weeks (a private **health history** of battery, memory and storage readings),
- and it gives you handy tools (compass, level, camera ruler, light meter, and more).

**The most important rule of the project:** *real data only.* The app never makes up numbers. If the phone will not tell it something, the screen says "Unavailable" and explains why.

Facts about the project (from `package.json`, `android/app/build.gradle` and the manifest):

| Thing | Value |
|---|---|
| App name | AndriodCheck (the spelling is on purpose) |
| Package id | `com.pranay.androidcheck` |
| Framework | React Native 0.89.1 (the "CLI" way, **not** Expo) |
| Languages | TypeScript (screens and logic) and Kotlin (talks to Android) |
| Phones supported | Android 8.0 and up (`minSdk 26`), 64-bit ARM only |
| Internet | The INTERNET permission is used **only** by the Network analyzer tests the user starts (DNS, latency, speed test). Nothing runs by itself. |

---

## 2. The big picture (architecture)

The app has two worlds that talk to each other:

- **The JavaScript/TypeScript world**: draws the screens, does the maths, remembers the settings.
- **The Kotlin (native Android) world**: the only part allowed to ask Android real questions ("what's the battery level?").

A **TurboModule** is the bridge between the two worlds, like a telephone line.

```mermaid
flowchart TB
    subgraph JS["JavaScript / TypeScript world (src/)"]
        direction TB
        SCR["Screens<br/>(what you see)"]
        HOOK["Hooks<br/>(ask again and again)"]
        CORE["core/ files<br/>(pure maths, no Android)"]
        STORE["Stores (zustand)<br/>(remember things)"]
        WRAP["native/ wrappers<br/>(typed phone calls)"]
        SCR --> HOOK
        HOOK --> WRAP
        HOOK --> CORE
        SCR --> CORE
        SCR --> STORE
        STORE --> WRAP
    end
    subgraph NAT["Kotlin world (android/app/src/main/java/...)"]
        direction TB
        MOD["Modules<br/>(BatteryInfoModule, SensorInfoModule, ...)"]
    end
    subgraph AND["Android operating system"]
        API["BatteryManager, SensorManager,<br/>Camera2, ConnectivityManager, /proc files ..."]
    end
    WRAP -- "TurboModule bridge" --> MOD
    MOD --> API
    API -- "real values" --> MOD
    MOD -- "answer (or null)" --> WRAP
```

**Why split it this way?**
- Only Kotlin can call Android's official hardware APIs.
- The maths and decisions live in plain TypeScript functions in `src/core`. Because they do not touch Android, they are **easy to test**.
- The screens only show things. They do not do heavy thinking.

---

## 3. Folder structure

Only the important parts are shown. This is the real layout.

```text
AndriodCheckRN/
├── index.js                  # The very first file that runs. Registers the app.
├── App.tsx                   # The root component: theme + navigation.
├── package.json              # The shopping list of libraries + the codegen setup.
├── jest.config.js            # How tests are run.
├── __tests__/                # 26 test files (537 tests).
│
├── src/
│   ├── native/               # The "telephone": TypeScript side of every Kotlin module.
│   │   ├── Native<Name>.ts   #   - the spec (what functions exist). Codegen reads these.
│   │   └── <name>.ts         #   - friendly wrapper with typed results.
│   │
│   ├── core/                 # Pure logic. No Android, no screens. Fully unit tested.
│   │   ├── readable.ts       #   - the "value OR reason" box.
│   │   ├── battery.ts, cpu.ts, memory.ts, network.ts, display.ts, camera.ts
│   │   ├── sensors.ts, hwtests.ts, tools.ts
│   │   ├── diagnosis.ts      #   - the One-Tap Full Diagnosis checks and thresholds.
│   │   ├── health.ts         #   - health history: snapshots, trends, smart findings.
│   │   ├── charging.ts, chargingSession.ts, chargingInsights.ts  #   - charging analyzer logic.
│   │   ├── settings.ts, format.ts, guide.ts
│   │
│   ├── hooks/                # React hooks that fetch data on a timer / stream.
│   ├── store/                # zustand stores: settingsStore, testStore, menuStore, morseStore, healthStore, chargingStore, storageStore.
│   ├── navigation/           # RootNavigator (6 tabs), SensorsStack, navigationRef.
│   ├── components/           # Reusable pieces: Screen, InfoCard, SideMenu, charts ...
│   ├── theme/                # Colours, sizes, light/dark ThemeProvider.
│   └── screens/
│       ├── DashboardScreen.tsx, HardwareScreen.tsx, SensorsScreen.tsx,
│       │   FullDiagnosisScreen.tsx, HealthHistoryScreen.tsx,
│       │   SensorDetailScreen.tsx, TestsScreen.tsx, ToolsScreen.tsx, SettingsScreen.tsx
│       ├── hardware/         # CpuTab, BatteryTab, MemoryTab, NetworkTab, DisplayTab, CameraTab
│       ├── tests/            # TestRunner + the 17 test screens
│       ├── tools/            # ToolRunner + the 21 tools (morse/ holds the Morse code module; ChargingAnalyzerTool.tsx, StorageAnalyzerTool.tsx, NetworkAnalyzerTool.tsx, GpsAnalyzerTool.tsx, BluetoothAnalyzerTool.tsx, NfcAnalyzerTool.tsx, UsbAnalyzerTool.tsx)
│       └── settings/         # AboutScreen (kid guide), PrivacyScreen
│
└── android/app/src/main/java/com/pranay/androidcheck/
    ├── MainApplication.kt    # Registers all our Kotlin modules.
    ├── MainActivity.kt       # The Android "window" that holds the app.
    ├── hardwareinfo/ cpuinfo/ batteryinfo/ memoryinfo/ storageinfo/ sensorinfo/
    ├── networkinfo/ displayinfo/ camerainfo/ hwtest/ appstorage/
    ├── morseplayer/          # Morse sound / vibration / torch playback.
    └── camerapreview/        # A native camera preview view (Camera2).
```

Each Kotlin folder has the same pair of files:
- `XxxModule.kt`: does the real work.
- `XxxPackage.kt`: a small "registration form" that tells React Native the module exists.

---

## 4. Things this app does NOT have (honest list)

You asked for controllers, services, repositories, stored procedures, SQL tables and API integrations. This project is an **on-device app with no server**, so some of those things **do not exist here**. Here is the truth:

| You might expect | What this project really has |
|---|---|
| Backend server | **None.** There is no server code. |
| REST / web APIs | **No backend and no API of its own.** The only network traffic is the Network analyzer tests the user starts and confirms (a DNS lookup of `example.com`, short TCP connections to `1.1.1.1:443`, and a speed test against Cloudflare's public `speed.cloudflare.com`). See [Part 12.5](#125-network-analyzer). Nothing about the user is sent. |
| SQL database, tables, relationships | **None.** There is no SQLite or SQL. Data is saved in a tiny key-value store (see [Part 17](#17-saving-data-the-database-of-this-app)). |
| Stored procedures | **None.** |
| "Controllers", "Services", "Repositories" as classes | Not used by these names. The nearest matches are explained in the table below. |
| User accounts / login | **None.** |

**Nearest equivalents** (so you can connect what you know to what is here):

| Classic idea | What plays that role here |
|---|---|
| Controller (receives a request) | A Kotlin `...Module` class. It receives a call from JavaScript. |
| Service (business rules) | The files in `src/core/` (pure functions). |
| Repository (loads/saves data) | `appStorage` + the zustand stores (`settingsStore`, `testStore`, `morseStore`, `healthStore`, `chargingStore`, `storageStore`). |
| Database | Android `SharedPreferences` file `andriodcheck_store`. |
| Frontend | The React Native screens and components. |
| API call | A call across the TurboModule bridge, for example `getBatteryInfo()`. |

---

## 5. The three layers, in kid language

Think of a restaurant:

| Restaurant | App | Example |
|---|---|---|
| The **waiter** talks to the kitchen | `src/native/*.ts` | `getBatteryInfo()` |
| The **kitchen** (only place with the real ingredients) | Kotlin modules | `BatteryInfoModule.kt` asks Android |
| The **recipe book** (rules, maths) | `src/core/*.ts` | `normalizeCurrent()` |
| The **table** you sit at (what you see) | Screens | `BatteryTab.tsx` |
| The **notepad** that remembers your order | Stores | `settingsStore.ts` |

---

## 6. How the app starts (step by step)

```mermaid
sequenceDiagram
    participant A as Android
    participant MA as MainApplication.kt
    participant RN as React Native
    participant IDX as index.js
    participant APP as App.tsx
    participant NAV as RootNavigator
    A->>MA: onCreate()
    MA->>MA: Add our 11 Kotlin packages to the list
    MA->>RN: loadReactNative()
    RN->>IDX: Run the JavaScript bundle
    IDX->>APP: AppRegistry.registerComponent(name, App)
    APP->>APP: SafeAreaProvider, ThemeProvider
    APP->>NAV: Draw 6 tabs + the side menu
    NAV-->>A: Dashboard appears
```

### Step 1: Kotlin registers its helpers

`MainApplication.kt` (real code):

```kotlin
PackageList(this).packages.apply {
  // Our own native modules (not autolinked because they live inside the app).
  add(com.pranay.androidcheck.hardwareinfo.HardwareInfoPackage())
  add(com.pranay.androidcheck.cpuinfo.CpuInfoPackage())
  add(com.pranay.androidcheck.batteryinfo.BatteryInfoPackage())
  ...
}
```

**What it does:** it takes React Native's normal list of helpers and **adds ours**.
**Why:** if a module is not added here, JavaScript cannot find it and would crash when calling it.

### Step 2: `index.js` registers the app

```js
AppRegistry.registerComponent(appName, () => App);
```

This says "when Android opens the window, show the `App` component."

### Step 3: `App.tsx` wraps everything

```tsx
export default function App() {
  return (
    <SafeAreaProvider>      {/* keeps content away from notches */}
      <ThemeProvider>       {/* light / dark colours */}
        <Shell />           {/* status bar + navigation */}
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
```

`ThemeProvider` reads the user's saved theme choice (light, dark or system) from `settingsStore` and the phone's own setting (`useColorScheme`), then hands the right colours to every screen via `useTheme()`.

### Step 4: `RootNavigator.tsx` makes the tabs

Six bottom tabs: **Dashboard, Hardware, Sensors, Tests, Tools, Settings**. It also draws the `SideMenu` (the left-hand drawer).

---

## 7. The "I don't know" safety box: `Readable`

File: `src/core/readable.ts`

**The problem:** many phones refuse to tell some facts. A lazy app would show `0` or a made-up number. This app must never do that.

**The solution:** every maybe-missing value is put in a box that is either:
- ✅ `{ available: true, value: ... }` a real reading, or
- ❌ `{ available: false, reason: ... }` with a **reason**.

Real code:

```ts
export type Readable<T> =
  | { available: true; value: T }
  | { available: false; reason: UnavailableReason };

export const fromNullable = <T,>(
  value: T | null | undefined,
  reasonIfNull: UnavailableReason = 'notReported',
): Readable<T> => (value == null ? unavailable<T>(reasonIfNull) : available(value));
```

The reasons are real sentences shown to the user:

| Reason code | Message shown |
|---|---|
| `restrictedByAndroid` | Android does not allow apps to read this value on this version. |
| `notSupportedByHardware` | This device's hardware does not provide this value. |
| `blockedByManufacturer` | The device manufacturer does not expose this value. |
| `permissionRequired` | A permission is required to read this value. |
| `requiresNewerAndroid` | This value needs a newer Android version. |
| `needsMoreData` | Not enough data yet. |
| `notReported` | The device did not report a usable value. |

**Example in plain words:** Kotlin sends `cycleCount: null`. The screen calls `fromNullable(...)`, gets "unavailable, notReported", and shows *"Charge cycles: Unavailable. The device did not report a usable value."* You can see exactly this on the Battery tab.

---

## 8. One full journey: reading the battery

This one example shows how **every** hardware reading works. All other readings follow the same recipe.

```mermaid
sequenceDiagram
    participant UI as BatteryTab.tsx
    participant H as useBatteryMonitor
    participant W as native/batteryInfo.ts
    participant S as NativeBatteryInfo.ts (spec)
    participant K as BatteryInfoModule.kt
    participant OS as Android BatteryManager
    participant C as core/battery.ts

    UI->>H: useBatteryMonitor(2000, focused)
    H->>W: getBatteryInfo()
    W->>S: NativeBatteryInfo.getBatteryInfo()
    S->>K: (TurboModule bridge) getBatteryInfo(promise)
    K->>OS: registerReceiver(ACTION_BATTERY_CHANGED), getLongProperty(...)
    OS-->>K: level, status, voltage, raw current ...
    K-->>H: promise.resolve(map). Unknown values are null
    H->>C: normalizeCurrent(raw, status)
    C-->>H: signed milliamps (or null)
    H-->>UI: { info, currentMa, currentHistory }
    UI->>UI: Draw cards and the live chart
    Note over H: repeats every 2 seconds while the screen is open
```

### 8.1 The "menu" of the Kotlin helper: the spec

`src/native/NativeBatteryInfo.ts`

```ts
export interface Spec extends TurboModule {
  getBatteryInfo(): Promise<Object>;
}
export default TurboModuleRegistry.getEnforcing<Spec>('BatteryInfo');
```

**What it does:** lists the functions JavaScript is allowed to call. React Native's **codegen** reads this file when the app is built (set in `package.json` → `codegenConfig`) and **automatically writes** a Kotlin base class called `NativeBatteryInfoSpec`. That is why Kotlin and TypeScript always agree.

### 8.2 The friendly wrapper

`src/native/batteryInfo.ts` describes the answer's shape:

```ts
export type BatteryInfo = {
  percent: number | null;
  status: ChargeStatus;
  health: AndroidHealth;
  voltageMv: number | null;
  temperatureC: number | null;
  currentNowRaw: number | null;   // unit and sign differ between brands!
  ...
};
export const getBatteryInfo = () => NativeBatteryInfo.getBatteryInfo() as Promise<BatteryInfo>;
```

`number | null` means "a number, or nothing". `null` is how the app says "the phone did not tell me."

### 8.3 The Kotlin worker

`BatteryInfoModule.kt` (shortened, real code):

```kotlin
class BatteryInfoModule(private val reactContext: ReactApplicationContext) :
    NativeBatteryInfoSpec(reactContext) {

    override fun getName(): String = NAME

    override fun getBatteryInfo(promise: Promise) {
        try {
            val bm = reactContext.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
            val intent = reactContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val out = Arguments.createMap()

            val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            if (level >= 0 && scale > 0) out.putInt("percent", level * 100 / scale)
            else out.putNull("percent")
            ...
            promise.resolve(out)
        } catch (e: Exception) {
            promise.reject("E_BATTERY", e.message, e)
        }
    }
}
```

**Line by line for a beginner:**
- `getSystemService(BATTERY_SERVICE)`: asks Android for its battery expert.
- `registerReceiver(null, ...ACTION_BATTERY_CHANGED)`: Android keeps the *latest* battery announcement. Passing `null` as the receiver just **reads the last one** without subscribing, so it needs no permission.
- `level * 100 / scale`: Android gives "level 87 out of scale 100"; this turns it into a percent.
- `putNull("percent")`: if the value is missing, send `null`, never `0`.
- `promise.resolve(out)`: send the answer back to JavaScript. `promise.reject` sends an error instead.

A small helper keeps one broken value from breaking everything:

```kotlin
/** Runs one optional read; a blocked or failing value becomes null instead of failing everything. */
private inline fun <T> safe(block: () -> T): T? = try { block() } catch (e: Exception) { null }
```

### 8.4 The registration form

`BatteryInfoPackage.kt` says "I own a module named `BatteryInfo`, and it is a TurboModule":

```kotlin
override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == BatteryInfoModule.NAME) BatteryInfoModule(reactContext) else null
```

### 8.5 The "recipe book" fixes messy values

Different phone brands report battery current in different units and with different signs. `src/core/battery.ts` cleans that up:

```ts
export function normalizeCurrent(raw: number | null, status: ChargeStatus): number | null {
  if (raw == null || !Number.isFinite(raw)) return null;
  if (raw === 0) return status === 'charging' || status === 'discharging' ? null : 0;
  let mA = Math.abs(raw) < 10_000 ? raw : raw / 1000;   // microamps or milliamps?
  if (status === 'charging' && mA < 0) mA = -mA;          // fix inverted sign
  if (status === 'discharging' && mA > 0) mA = -mA;
  return Math.round(mA);
}
```

**In kid words:**
1. No number? Say "unknown" (`null`).
2. A `0` while charging means the gauge did not measure it, so say "unknown", not "zero".
3. A tiny number (under 10,000) must already be milliamps; a big one is microamps, so divide by 1000.
4. If Android says "charging" the current must be flowing **in**, so make it positive.

The screen then labels it *"approx."* because this is a best guess, and the app says so honestly.

Other helpers in that file:

| Function | Purpose |
|---|---|
| `estimateFullCapacityMah` | Estimates full battery size = charge counter ÷ level. Needs at least 15% battery. |
| `capacityHealthPercent` | Only works if **you** typed your battery's design capacity in Settings. The app never guesses it. |
| `sanitizeCycleCount` | Ignores impossible cycle counts (a test phone once reported 109124). |
| `powerWatts` | volts × amps. |

### 8.6 The assistant that asks again and again

`src/hooks/useBatteryMonitor.ts`. A **hook** is a reusable helper for screens.

```ts
const start = () => {
  if (timer) return;
  tick();                                  // read once right now
  timer = setInterval(tick, intervalMs);   // then again every 2 seconds
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };

if (AppState.currentState === 'active') start();
const sub = AppState.addEventListener('change', s => (s === 'active' ? start() : stop()));
return () => { cancelled = true; stop(); sub.remove(); };   // cleanup
```

**Why this design:**
- It only runs while the app is **in front** (`AppState === 'active'`) and the tab is **focused** (the `enabled` flag). A hidden screen does not waste battery.
- The `return () => ...` cleanup runs when you leave the screen, so no timer is left running.
- The history keeps only the last 60 readings (`.slice(-HISTORY)`) so memory does not grow forever.

---

## 9. The native modules (the Kotlin helpers)

There are **19 TurboModules** and **1 native view** (the two newest, `AlfredVoice` and `AlfredReminders`, belong to Alfred and are described in section 22). All are registered in `MainApplication.kt`.

| Module name | Kotlin folder | JS functions | Android things it asks | What you see in the app |
|---|---|---|---|---|
| `HardwareInfo` | `hardwareinfo/` | `getStaticInfo`, `getLiveStatus` | `Build.*`, `ActivityManager`, `StatFs`, `SystemClock` | Dashboard (model, Android version, uptime...) |
| `CpuInfo` | `cpuinfo/` | `getStaticInfo`, `getSample` | `/proc/cpuinfo`, `/proc/stat`, `/sys/devices/system/cpu`, `/sys/class/thermal` | CPU tab |
| `BatteryInfo` | `batteryinfo/` | `getBatteryInfo` | `BatteryManager`, battery broadcast | Battery tab |
| `MemoryInfo` | `memoryinfo/` | `getMemoryInfo` | `/proc/meminfo`, `ActivityManager`, `StatFs`, `Environment` | Memory tab |
| `StorageInfo` | `storageinfo/` | `getStorageInfo` | `StatFs`, `StorageStatsManager` (device totals, and this app's own package only), `/proc/mounts` (file system type), this app's own folders as a fallback | Storage analyzer (see 12.4) |
| `SensorInfo` | `sensorinfo/` | `getSensors`, `startSensor`, `stopSensor`, `stopAll` | `SensorManager` | Sensors tab, tests, tools |
| `NetworkInfo` | `networkinfo/` | `getNetworkInfo`, `getWifiIdentity` | `ConnectivityManager`, `WifiManager`, `TelephonyManager` | Network tab, Network analyzer, Dashboard Network card |
| `GnssAnalyzer` | `gnss/` | `getStatus`, `startSession`, `stopSession` (+ events `AndriodCheckGnss`) | `LocationManager`, `GnssStatus.Callback`, `LocationListener` (GPS provider only), permission checks | GPS and GNSS analyzer (only while a user-started session runs) |
| `BluetoothInfo` | `bluetooth/` | `getStatus`, `getBondedDevices`, `startScan`, `stopScan` (+ events `AndriodCheckBluetooth`) | `BluetoothManager`, `BluetoothAdapter`, `BluetoothDevice`, `BluetoothLeScanner`, `ScanCallback`, A2DP/Headset profile proxies, `PackageManager` feature flags; permissions checked with `checkSelfPermission` |
| `NfcInfo` | `nfc/` | `getStatus`, `startScan`, `stopScan`, `openNfcSettings` (+ events `AndriodCheckNfc`) | `NfcManager`, `NfcAdapter` (`isEnabled`, `isSecureNfcSupported/Enabled`, `isReaderOptionSupported/Enabled`, `enableReaderMode` / `disableReaderMode`), `Tag`, `Ndef`, `NdefFormatable`, `MifareClassic.getSize`, `Settings.ACTION_NFC_SETTINGS`, `PackageManager` feature flags |
| `UsbInfo` | `usb/` | `getStatus`, `getDevices`, `startMonitoring`, `stopMonitoring`, `requestPermission` (+ events `AndriodCheckUsb`) | `UsbManager` (`getDeviceList`, `hasPermission`, `requestPermission`), `UsbDevice`, `UsbInterface` (descriptor getters only), `PackageManager` feature flags (`FEATURE_USB_HOST`, `FEATURE_USB_ACCESSORY`), `BroadcastReceiver` for `ACTION_USB_DEVICE_ATTACHED` / `DETACHED`, the sticky `BatteryManager` plugged extra. **Never** `openDevice`, `getSerialNumber` or any transfer API |
| `NetworkTest` | `nettest/` | `dnsTest`, `latencyTest`, `gatewayTest`, `downloadTest`, `uploadTest`, `cancelTests` | `Network.getAllByName`, `Network.socketFactory`, `InetAddress.isReachable`, `Network.openConnection` (all bound to the active network) | Network analyzer tests (user-started only; the only code that uses INTERNET) |
| `DisplayInfo` | `displayinfo/` | `getDisplayInfo` | `DisplayManager`, `Settings.System` (brightness, timeout) | Display tab |
| `CameraInfo` | `camerainfo/` | `getCameras` | `CameraManager` (Camera2 characteristics only) | Camera tab |
| `HardwareTest` | `hwtest/` | `getCapabilities`, `setTorch`, `vibrate`, `cancelVibration`, `playTone`, `playEarpieceTone`, `stopTone`, `startMic`, `stopMic` | `CameraManager.setTorchMode`, `Vibrator`, `AudioTrack`, `AudioRecord` | Output/mic tests |
| `MorsePlayer` | `morseplayer/` | `play`, `stop`, `keyDown`, `keyUp`, `copyText`, `pasteText` | `AudioTrack`, `Vibrator`, `CameraManager.setTorchMode`, `ClipboardManager` | Morse code tool (see 16.1) |
| `AppStorage` | `appstorage/` | `getItem`, `setItem`, `removeItem`, `getAppInfo` | `SharedPreferences`, `PackageManager` | Saving settings and results; the Settings page |
| `AndriodCameraPreview` (a **view**) | `camerapreview/` | a React component with `active` and `onStatus` | `Camera2`, `TextureView` | Camera measure tool |

### Special things worth knowing

**Sensors and the app lifecycle.** `SensorInfoModule` implements `LifecycleEventListener`. When the app goes to the background, **all sensor listeners are unregistered** (`onHostPause`), and the ones that were running are restarted on `onHostResume`. So no sensor drains the battery in the background.

**Step sensors need permission.** The module checks first:

```kotlin
private fun requiredPermission(sensor: Sensor): String? = when (sensor.type) {
    Sensor.TYPE_STEP_COUNTER, Sensor.TYPE_STEP_DETECTOR ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Manifest.permission.ACTIVITY_RECOGNITION else null
    else -> null
}
```

If the permission is missing, `startSensor` answers `status: "permissionRequired"` rather than failing.

**Gyroscope turn-counting.** For the gyroscope only, the module adds up the spin speed over time (using the hardware timestamps) and sends the total with each event as `integral`. The Rotation meter uses it. *Honest note:* this code compiles and is tested in maths, but it has **never run on a real gyroscope**, because the test phone (Xiaomi Redmi A5 / POCO C71) has none.

**Wi-Fi name is protected.** `NetworkInfoModule.getWifiIdentity` returns the Wi-Fi name (SSID) and router id (BSSID) **only if** the user allowed the Location permission. Without it, the answer is `status: "permissionRequired"`. The Wi-Fi link speed etc. work without it. The app never reads phone numbers or SIM ids and never looks up your public IP.

**The microphone.** `HardwareTestModule.startMic` reads audio with `AudioRecord`, turns each chunk into one number (the loudness, as `rms`) and sends that. The sound is **never saved or sent anywhere**.

```kotlin
m.putDouble("rms", sqrt(sum / n) / 32768.0)
reactContext.emitDeviceEvent(MIC_EVENT, m)
```

**Storage module.** `AppStorageModule` writes to a private file and the file is not backed up (`allowBackup` is `false` in the manifest). Its methods are synchronous (`getItem` returns the value immediately) so saved settings can be applied before the first screen is drawn.

---

## 10. The pure-logic files (`src/core`)

These files contain **only functions**: numbers in, numbers out. They never call Android and never draw anything. That makes them reliable and easy to test.

| File | What it is for | Examples of functions |
|---|---|---|
| `readable.ts` | The "value or reason" box | `available`, `unavailable`, `fromNullable`, `mapReadable` |
| `battery.ts` | Battery maths and labels | `normalizeCurrent`, `estimateFullCapacityMah`, `powerWatts`, `healthLabel` |
| `cpu.ts` | CPU maths | `computeCoreLoads`, `averageLoad`, `buildClusters` (groups cores like "big" and "little"), `khzToMhz` |
| `memory.ts` | RAM and storage breakdown | `buildRamBreakdown`, `buildSwap`, `buildStorage` |
| `network.ts` | Network labels and Wi-Fi maths | `wifiBand`, `wifiChannel`, `signalPercent`, `signalBars`, `prefixToMask`, `connectionLabel` |
| `display.ts` | Display maths | `aspectRatio`, `diagonalInches`, `refreshRates`, `hdrTypeLabel` |
| `camera.ts` | Camera facts | `megapixels`, `equivalentFocalLength`, `hasOis`, `capabilityLabels` |
| `sensors.ts` | Sensor names, units, grouping | `sensorTitle`, `sensorUnit`, `groupSensors`, `missingKeySensors`, `formatSensorValue` |
| `hwtests.ts` | The 17 tests and their pass rules | `TESTS`, `proximityPassed`, `accelPassed`, `multiTouchPassed`, `sanitizeResults`, `summarize` |
| `tools.ts` | Maths for the 13 sensor tools | `headingFromSensors`, `tiltFromAccel`, `realLength`, `gForce`, `pressureTrend` ... |
| `settings.ts` | Defaults and cleaning of saved settings | `DEFAULT_SETTINGS`, `sanitizeSettings`, `formatTemperature` |
| `format.ts` | Pretty text | `formatBytes` (GB or GiB), `formatDuration`, `percent` |
| `morse.ts` | The one Morse table, text⇄Morse, timing, hand-key rules, search | `MORSE_TABLE`, `encodeText`, `decodeMorse`, `toTimeline`, `unitMsFromWpm`, `classifyPress` |
| `qcodes.ts` | The Q-code list and its search | `Q_CODES`, `searchQCodes` |
| `morseLearn.ts` | Learn levels, quiz questions, answer checking, saved preferences | `LEARN_LEVELS`, `makeQuestion`, `checkAnswer`, `sanitizePrefs` |
| `diagnosis.ts` | The nine Full Diagnosis checks and their limits | `CHECKS`, `evaluateBattery`, `evaluateMemory`, `overallResult`, the `BATTERY_WARM_C`-style thresholds |
| `storage.ts`, `storageHistory.ts`, `storageInsights.ts` | The storage brain: usage maths and sources, this-app breakdown, snapshot rules and loading, the careful insights | `buildUsage`, `buildOverview`, `buildBreakdown`, `appendStorageSnapshot`, `sanitizeStorageHistory`, `storageInsights` |
| `charging.ts`, `chargingSession.ts`, `chargingInsights.ts` | The charging brain: reading rules and availability, speed and temperature maths; the session state machine and loading rules; the careful insights | `buildObservation`, `describeElectrical`, `chargingSpeed`, `temperatureView`, `advance`, `sanitizeSessions`, `chargingInsights` |
| `health.ts` | The whole health-history brain: build, clean and add snapshots, trends, chart segments, smart findings | `buildSnapshot`, `sanitizeHealth`, `appendSnapshot`, `summarizeDiagnosis`, `summarizeTrends`, `buildTrendSegments`, `smartFindings` |
| `guide.ts` | The text of the kid-friendly guide | `GUIDE` |

### Example: turning a sensor reading into a compass direction

`headingFromSensors` in `tools.ts` (shortened):

```ts
export function headingFromSensors(accel: number[], mag: number[]): number | null {
  ...
  // East = H x A   (cross product of magnetic field and gravity)
  let ex = hy * az - hz * ay;
  ...
  const deg = Math.atan2(ey, ny) * DEG;
  return (deg + 360) % 360;      // 0 = north, 90 = east
}
```

**In kid words:** gravity tells the phone which way is *down*; the magnetometer tells it where the magnetic field points. With those two arrows, the maths can find north even if the phone is tilted. It returns `null` if the readings cannot give a direction (for example in free fall).

### Example: how the level (leveler) measures tilt

```ts
export function tiltFromAccel(accel: number[], mode: LevelMode): Tilt | null {
  ...
  if (mode === 'flat') {
    const x = Math.atan2(ax, Math.hypot(ay, az)) * DEG;
    const y = Math.atan2(ay, Math.hypot(ax, az)) * DEG;
    return { x, y, total: Math.hypot(x, y) };
  }
  ...
}
```

Gravity pulls straight down. If the phone is flat, gravity points only through the screen. If one side is higher, a little of gravity leaks into the x or y direction, and `atan2` turns that leak into degrees.

### Example: sound level in decibels

```ts
export const DBFS_FLOOR = -90;
export function dbfs(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return DBFS_FLOOR;
  return Math.max(DBFS_FLOOR, Math.min(0, 20 * Math.log10(rms)));
}
```

**Important honesty:** this is **dBFS** (relative to the loudest the microphone can record), **not** a calibrated "dB SPL" like a real sound meter. The app says so on the Sound meter screen.

---

## 11. Hooks: the app's "assistants"

A hook is a small helper a screen "hires" to fetch data and keep it fresh.

| Hook | Job |
|---|---|
| `useDeviceInfo` (`useStaticInfo`, `useLiveStatus`) | Dashboard facts: read once, and live ones repeatedly. |
| `useCpuMonitor` | CPU static info + repeated load samples. |
| `useBatteryMonitor` | Battery every N ms ([Part 8](#8-one-full-journey-reading-the-battery)). |
| `useMemoryMonitor` | RAM and storage every N ms. |
| `useNetworkMonitor` | Connection state every N ms. |
| `useSensorList` | Reads the sensor list once. |
| `useSensorStream` | Streams **one** sensor live ([Part 14](#14-live-sensors-how-streaming-works)). |
| `useTestSensor` | Finds the first sensor of a given type and streams it (for tests). |
| `useCompass` | Mixes accelerometer + magnetometer into a steady heading. |
| `useMicLevel` | Streams microphone loudness. Audio stays in memory only. |
| `useBackCamera` | Back camera's description (focal length, sensor size) for the camera ruler. |
| `useCapabilities` | Which test hardware exists (flash, vibrator, earpiece...). |
| `useBytesFormatter` | Formats bytes following the GB/GiB setting. |
| `useFullDiagnosis` | Runs the nine diagnosis checks one by one, with progress and cancel ([Part 12.1](#121-one-tap-full-diagnosis)). |
| `useStorageInfo` | Reads storage when the Storage analyzer is in front; takes snapshots; optional automatic recording ([Part 12.4](#124-storage-analyzer)). |
| `useChargingTracker` | Reads the battery while the Charging analyzer is in front and follows charging sessions; saves them only if monitoring is on ([Part 12.3](#123-charging-analyzer)). |
| `useHealthSnapshot` | Takes a health snapshot on request, and runs the optional automatic recording ([Part 12.2](#122-device-health-history)). |
| `useLoaded` | Generic "load this when active, and refresh every N ms". |
| `useResettable`, `useWaitingHint` | Small helpers for tests/tools (a resettable tracker, and a "no reading yet" hint after a few seconds). |

**The golden rule used by every monitor hook:** poll **only** when `enabled` (the screen is focused) **and** the app is in the foreground. Screens get this from `useIsFocused()`:

```ts
const focused = useIsFocused();                       // only poll while the Dashboard tab is visible
const { status } = useLiveStatus(refreshMs, focused);
```

`refreshMs` comes from the user's Settings (how often live screens refresh).

---

## 12. Screens and features

```mermaid
flowchart LR
    ROOT["Bottom tabs"] --> D["Dashboard"]
    ROOT --> H["Hardware"]
    ROOT --> S["Sensors (stack)"]
    ROOT --> T["Tests"]
    ROOT --> TL["Tools"]
    ROOT --> ST["Settings"]
    H --> H1["CPU"] & H2["Battery"] & H3["Memory"] & H4["Network"] & H5["Display"] & H6["Camera"]
    S --> S1["Sensor list"] --> S2["Sensor detail"]
    T --> T1["17 tests (full-screen)"]
    TL --> TL1["21 tools (full-screen)"]
    ST --> ST1["About guide"] & ST2["Privacy"]
```

| Screen | File | What it shows |
|---|---|---|
| **Dashboard** | `DashboardScreen.tsx` | A quick summary: device name, Android version, RAM ring gauge, storage, battery, CPU load, plus two cards that open full-screen features: **Full diagnosis** and **Health history**. |
| **Full diagnosis** | `FullDiagnosisScreen.tsx` | Opens from the Dashboard card. Runs nine checks and shows Passed / Warning / Failed / Unavailable for each. |
| **Storage analyzer** | `tools/StorageAnalyzerTool.tsx` | A tool (Tools tab, side menu, or the Dashboard Storage card). Overview, this app's own storage, insights, snapshots, trend charts. See [Part 12.4](#124-storage-analyzer). |
| **Charging analyzer** | `tools/ChargingAnalyzerTool.tsx` | A tool (Tools tab, side menu, or the Dashboard Charging card). Live charging status, electrical values, speed, temperature, charts, insights, session history, monitoring switch. See [Part 12.3](#123-charging-analyzer). |
| **Health history** | `HealthHistoryScreen.tsx` | Opens from the Dashboard card or the side menu. Saved snapshots, four trend charts, smart findings, diagnosis history, optional automatic recording, Clear history. |
| **Hardware → CPU** | `hardware/CpuTab.tsx` | Cores, clusters, live frequency/load per core, temperatures from thermal zones. |
| **Hardware → Battery** | `hardware/BatteryTab.tsx` | Percent, status, temperature, voltage, approx. current chart, health reported by Android, estimated capacity. |
| **Hardware → Memory** | `hardware/MemoryTab.tsx` | RAM breakdown, swap, internal storage, extra volumes. |
| **Hardware → Network** | `hardware/NetworkTab.tsx` | Connection type, Wi-Fi band/channel/speed, signal bars, link addresses; Wi-Fi name only with permission. |
| **Hardware → Display** | `hardware/DisplayTab.tsx` | Resolution, density, refresh rate(s), HDR types, brightness, screen timeout. |
| **Hardware → Camera** | `hardware/CameraTab.tsx` | Each camera's facing, megapixels, focal length, capabilities (autofocus, OIS...). |
| **Sensors** | `SensorsScreen.tsx`, `SensorDetailScreen.tsx` | Every sensor on the phone grouped by category; tap one for live values and chart. Missing key sensors are listed honestly. |
| **Tests** | `TestsScreen.tsx` + `tests/*` | 17 hardware tests, with the last result saved. |
| **Tools** | `ToolsScreen.tsx` + `tools/*` | 13 measuring tools plus the Morse code tool. |
| **Settings** | `SettingsScreen.tsx` | Theme, units (GB/GiB), refresh rate, temperature unit (°C/°F), battery design capacity, reset (settings and test results only), About, Privacy. |

### 12.1 One-Tap Full Diagnosis

The **Run full diagnosis** button on the Dashboard opens `FullDiagnosisScreen` in a full-screen `Modal`. The screen starts the run as soon as it opens, shows a progress bar ("3 of 9 checks finished. Now: Battery"), and a **Cancel** button.

**The nine checks** (`CHECKS` in `src/core/diagnosis.ts`): software and security patch, processor (CPU), battery, memory (RAM), storage, network, display, cameras, sensors.

**Each check gets one of four words** (`CheckStatus`): *Passed*, *Warning*, *Failed*, *Unavailable*. A symbol is shown next to the word (✓ ! ✕ –), so colour is never the only clue. *Unavailable* means the phone would not say, so the app does not guess.

The limits are this app's own, written in `diagnosis.ts` and shown next to the values:

| Limit | Value |
|---|---|
| Battery "warm" / "hot" | 45 °C / 60 °C |
| Storage warning / failure | 90% / 97% used |
| Free RAM low | under 10% available |
| Reported battery state of health low | under 80% |
| Estimated capacity low (vs the design capacity you typed in) | under 70% |

**How it runs** (`src/hooks/useFullDiagnosis.ts`):
- Every check is isolated: if one native read throws, only that check becomes *Unavailable* and the rest carry on.
- The run has a **run id**. Cancel, or leaving the screen, bumps the id, so a late answer from an old run is ignored.
- A cancelled run produces **no report**, and unfinished checks are never counted as passed.
- The report (`DiagnosisReport`) lives in React state only. It is **not** saved, so an old diagnosis cannot be reopened. Only a small summary is saved to the health history (see 12.2).

The screen always shows this honest note: a software check built from readings Android gives apps cannot find every fault, such as dead pixels or a weak speaker, so the Tests tab is still useful.

### 12.2 Device Health History

Health history is a **diary of real numbers**. Each entry is a *snapshot*. It lets you watch how the battery temperature, memory and storage change over days, without the app doing anything in the background.

```mermaid
flowchart LR
    A["Take snapshot button"] --> C
    B["A full diagnosis finishes"] --> C
    D["Automatic recording tick (optional)"] --> C
    C["useHealthSnapshot.capture()"] --> R["Read battery + memory + ONE cpu sample (thermal status only)"]
    R --> BS["buildSnapshot() (core/health.ts)"]
    BS --> ST["healthStore.addSnapshot()"]
    ST --> AP["appendSnapshot(): checks, sorts, keeps newest 200"]
    AP --> SP["persist -> appStorage -> SharedPreferences"]
    ST --> UI["HealthHistoryScreen redraws"]
```

#### Snapshot collection and the data model

`useHealthSnapshot.capture(source, diagnosis?)` reads the **same native wrappers the rest of the app uses** (`getBatteryInfo`, `getMemoryInfo`, `getCpuSample`). No new permission or native code was added. It reads the battery and memory once each, and takes **one** CPU sample only for Android's coarse thermal status (it does not measure CPU load).

`HealthSnapshot` (`src/core/health.ts`) has these fields, all numbers or short words:

| Field | Meaning |
|---|---|
| `at`, `source` | When (epoch ms), and why: `manual`, `diagnosis` or `auto` |
| `batteryPercent`, `chargeStatus` | Level and charging state |
| `batteryHealth` | **Android's own report** (good, overheat...). Not a measurement. |
| `batteryTempC`, `batteryVoltageMv` | Temperature and voltage |
| `sohPercent`, `cycleCount` | Reported by the phone on Android 14+. Not independently verified. |
| `estCapacityMah` | An **estimate** from the charge counter, only when the level is at least 15% |
| `ramAvailablePercent`, `lowMemory` | Free memory, and Android's low-memory flag |
| `storageUsedPercent` | **Internal storage only** (the read-only system partition is always full and is ignored) |
| `thermal` | Android's thermal status word (`none`, `light`, ... `shutdown`). Not a temperature. |
| `diagnosis` | Only for diagnosis snapshots: overall result, counts, each check's status, duration |
| `na` | A reason for every missing value (`requiresNewerAndroid`, `needsMoreData`, `notReported`...) |

Two honesty rules are built into `buildSnapshot()`:
- A value outside its plausible range (for example a 500 °C battery) is stored as **missing with a reason**. It is never clamped to a "nearby" number.
- If nothing at all could be read and there is no diagnosis, **no snapshot is made**.

No names, ids, locations, network names or text are ever stored.

#### Health history persistence

`src/store/healthStore.ts` is a zustand store with its **own storage key**, `andriodcheck-health` (version 1), inside the same `andriodcheck_store` SharedPreferences file. It does not touch the settings, test or Morse entries.

```ts
persist(..., {
  name: 'andriodcheck-health',
  version: 1,
  storage: createJSONStorage(() => appStorage),
  partialize: s => ({ snapshots: s.snapshots }),           // save only the list
  merge: (persisted, current) => ({ ...current, snapshots: sanitizeHealth(persisted?.snapshots) }),
})
```

- **`sanitizeHealth()`** checks every saved record when loading: bad records are dropped, a broken field becomes "missing" (never repaired by guessing), counts in a diagnosis summary are recomputed, and the list is sorted newest first. It never throws, whatever it is given.
- **`appendSnapshot()`** keeps the **newest 200**. A snapshot is refused when it is invalid, has the same timestamp as a saved one, or (manual and automatic only) is within **30 seconds** of another. A refused snapshot changes nothing and causes no write. A diagnosis snapshot always bypasses the 30-second rule.
- The full 200-snapshot history is about **70 KB** of JSON (tests check it stays under 100 KB for a realistic history).
- **Clear history** (with a confirmation) empties the list. "Reset settings and results" in Settings does **not** touch the health history.

#### Automatic monitoring (its restrictions)

Automatic recording is **optional, off by default, and never remembered**: it is off every time the Health history screen opens.

| Restriction | How it is enforced |
|---|---|
| Only two intervals | `AUTO_INTERVALS` = 15 minutes or 1 hour |
| Only while the screen is open | The Modal unmounts the screen when closed, which clears the timer |
| Only while the tab and app are in front | `running = enabled && focused && appActive`. `focused` comes from the Dashboard (`useIsFocused()`), `appActive` from `AppState` |
| Stops the moment any of those stops | The interval is cleared, and each tick re-checks the current state |
| No catch-up when you come back | An immediate snapshot happens only when you switch it on or change the interval, never on resume |
| No background work | No WorkManager, no foreground service, no wake locks, no permissions |

Because only the newest 200 are kept, recording for a long time will eventually **replace older records**. The screen says so.

#### TrendChart and smart findings

`src/components/TrendChart.tsx` draws one chart with `react-native-svg`. It is different from `LiveChart` (which spaces points evenly by position):

- Each reading is placed by its **real time**.
- Two neighbouring readings **more than 24 hours apart are never joined by a line**: the gap stays empty, because the app will not guess what happened in between.
- A reading on its own is drawn as a **dot**, and every reading also has a dot.
- Nothing is interpolated or invented. The drawing maths (`buildChartShapes`) is a plain function with its own tests.
- Every chart has a text description for screen readers, and the screen repeats the numbers as text (latest, lowest, highest, count, how many snapshots had no value).

`smartFindings()` in `core/health.ts` turns the saved readings into careful, explainable hints. There are 13 rules, for example: battery temperature at or above 45 °C (60 °C is "serious"), storage at or above 90% / 97%, storage rising by 5 points over 7 days, free RAM under 10% in at least 60% of 5+ readings, Android's low-memory flag on at least 3 times, repeated or severe heat status, Android's battery health report, a low or falling reported state of health, a changed capacity estimate (medians of the oldest and newest 3 readings, over 14 days, 15% or more), and a diagnosis that failed the same check in at least 2 of the last 3 runs.

Rules about the findings:
- A finding needs enough readings (usually 5 for a pattern, 3 for a change over time). One reading only ever gives facts about that moment.
- Every finding shows its **evidence**, "Based on N readings", the time window, and its **limitations**.
- Severity is shown by a symbol **and** a word (`i Note`, `! Warning`, `✕ Needs attention`). "Needs attention" never means a part is proven broken. No finding claims a hardware failure or predicts when something will fail.
- The thresholds are imported from `diagnosis.ts`, so there is only one copy of each limit.

#### Full Diagnosis integration

When a full diagnosis **finishes all nine checks**, `FullDiagnosisScreen` saves one `diagnosis` snapshot:

```ts
useEffect(() => {
  if (phase !== 'done' || !report || savedReport.current === report) return;
  const summary = summarizeDiagnosis(report);      // null unless all nine checks produced a result
  if (!summary) return;
  savedReport.current = report;
  capture('diagnosis', summary).catch(() => {});   // a failure to save never disturbs the screen
}, [phase, report, capture]);
```

- A **cancelled** run is never saved, and neither is a run you close in the middle.
- The saved summary holds the counts and each check's status, not the readings. The snapshot's own numbers (battery, memory, ...) are read a few milliseconds after the run, with the same readers.
- The diagnosis screen's text and layout are unchanged by this. The history lists diagnosis runs (counts and the names of checks that did not pass), and explains that an old run cannot be reopened in detail.

#### Dashboard and side-menu navigation

- The Dashboard has a **Health history** card (next to Full diagnosis). `HealthHistoryModal` is rendered inside `DashboardScreen` and receives the Dashboard's `focused` value.
- In the side menu, **Dashboard** is now a group with two entries: **Open Dashboard** and **Health history**. Its count reads "1 item" (the menu now uses the singular).
- The menu uses the same *intent* trick as [Part 13.2](#132-the-left-side-menu), with a new kind `'dashboard'`. `DashboardScreen` handles `{ kind: 'dashboard', id: 'health' }` **only while it is in front** (`focused`): if the intent arrives early it waits, and then it opens the screen and clears the note. Intents meant for other tabs are left alone.

#### Why the Dashboard and Health history RAM numbers can differ a little

Both use real readings, but they are **different Android sources**, read at different moments:

| Where | Source of "available" | Shown as |
|---|---|---|
| Dashboard RAM ring | `ActivityManager.MemoryInfo.availMem` (from `getLiveStatus`), used = total − available | **Used**, whole percent (for example 40%) |
| Health history, and the Hardware → Memory tab | `/proc/meminfo` **`MemAvailable`** through `buildRamBreakdown()` (falls back to `availMem` only if `/proc/meminfo` cannot be read) | **Available**, one decimal (for example 60.5%) |

Both share the same total RAM (about 3.98 GB on the test phone). `availMem` and `MemAvailable` are not the same estimate of "free", and free memory also changes every second as apps come and go, so a gap of a point or two is normal. Checked on the test phone: `/proc/meminfo` gave MemTotal 3,885,424 kB and MemAvailable 2,349,144 kB, which is **60.5% available**, exactly what Health history showed; the Dashboard showed about 40% used (about 60% available) in the same minute. Neither number is wrong, and neither is made up.

### Reusable building blocks (`src/components`)

`Screen` (page frame with title and hamburger button), `InfoCard`, `MetricRow`, `LiveChart`, `TrendChart` (time-based chart for the health history), `RingGauge`, `StackedBar`, `SignalBars`, `Chip`, `Segmented`, `SubTabs`, `Button`, `Icon`, `SideMenu`, `ComingSoonCard`.

Using shared pieces means every screen looks consistent, and a fix in one place fixes it everywhere.

### Theme

`src/theme/` holds `colors.ts` (light + dark palettes) and `tokens.ts` (spacing, radius, typography). `ThemeProvider` chooses the palette from the saved theme mode.

---

### 12.3 Charging Analyzer

A tool (it is the 15th entry in **Tools**, so it is also in the left-side menu's Tools group automatically) that watches how the phone charges. It also has a small **Charging** card on the Dashboard and a **Charging** card in Settings. It is **not** a seventh tab.

#### Where the numbers come from (no native code was added)

Everything comes from the existing `getBatteryInfo()` reader ([Part 8](#8-one-full-journey-reading-the-battery)): the sticky battery broadcast plus `BatteryManager` properties. It needs **no new Kotlin, no manifest change and no permission**. Each reading is turned into a `ChargingObservation` by `buildObservation()` in `src/core/charging.ts`:

| Value | Rule |
|---|---|
| Percentage, temperature, voltage | Used only inside a believable range. Out-of-range values become "missing", they are never clamped to a nearby number. |
| Current | Goes through the existing `normalizeCurrent()` (units and sign fixed from Android's own charging state). `0` while charging means "not measured", **not** "not charging". Missing means the phone does not expose it. |
| Power | Only `voltage x current`, and only when both are real. **Never estimated from the percentage.** Always labelled approximate. |
| Battery health | Shown only if Android reports a real value; "unknown" is shown as Unavailable. No percentage is invented. |

Every missing value shows **Unavailable** with a plain reason.

#### Charging speed and "time to full"

`chargingSpeed()` uses only real percentage readings with their real timestamps:

- "Collecting charging data..." until at least **5 minutes** of charging time were observed.
- "Not enough data to calculate charging speed." if the gain is under **2 points**.
- Otherwise the average speed in **percent per hour**, labelled an estimate.
- Time to 100% only after **10 minutes** and **3 points** of gain, only while charging, never when full, and never if it would be more than 24 hours. It always says the end of a charge is slower.
- Charging time counts only the gap between two neighbouring readings that were **both** "charging", so pauses and silent periods are not counted.

#### Sessions (`src/core/chargingSession.ts`)

`advance(active, reading)` is a small pure state machine:

1. A session **starts** when Android says charging, a charger is connected, and the percentage is known and below 100.
2. It **ends complete** when the charger is removed (end time = the first reading seen without a charger) or Android reports Full.
3. If the charger stays connected but Android stops charging, an **interruption** is counted.
4. If no reading arrives for more than **10 minutes** (app closed, screen off, phone restarted) or the clock goes backwards, the session ends **incomplete at its last real reading**. The real end is never guessed, and the missing time is not counted. The app cannot tell "app closed" from "phone restarted"; both are the same gap.
5. Reading the same timestamp twice is ignored, so no duplicates.

Each session stores: id, start and end time, why it ended, start and end percentage, start/highest/end temperature, charger types, charging time, reading count, pauses, up to 48 chart points (thinned if long), and voltage and current min/max/sum. The newest **100** are kept.

#### Automatic monitoring (off by default)

`useChargingTracker(focused)` (`src/hooks/useChargingTracker.ts`) polls the battery every `max(2 s, refresh interval)` **only while the screen is in front and the app is active**; the timer and the AppState listener are removed otherwise.

- **Monitoring OFF (default):** the screen still shows the live reading and the running session (kept in memory, so leaving and returning does not make duplicates), but **nothing is saved**.
- **Monitoring ON:** the running session is saved (at most every 30 seconds or when something real changed) and each finished session is added once. If the app was closed meanwhile, the saved running session is closed as incomplete the next time a reading is taken.
- Turning monitoring off ends a running session as incomplete ("monitoring switched off").
- There is **no background service, receiver or permission**. Charging while the app is closed or the screen is off is not recorded; this is stated in the screen, Settings, the guide and the privacy text.

#### Storage

`src/store/chargingStore.ts` uses its own key `andriodcheck-charging` (version 1) through the same `AppStorage` as the other stores. On load every field is checked: `monitoring` is on only if saved as exactly `true`; each session is sanitized (bad ones dropped, bad numbers become missing, no throwing even from hostile objects), duplicates removed, the list capped at 100, and a running session is restored only if monitoring was on and it truly has no end. Corrupted JSON gives a clean empty store and does not affect the other stores. Writes happen only on real changes. "Reset settings and results" does **not** erase charging data (like the health history); *Clear charging history* does, after a confirmation.

#### Temperature

`temperatureView()` shows the current value, the previous reading and the difference, and a trend (rising or falling by 2 degrees or more, steady within 3 degrees) only with at least 3 readings over 10 minutes. Warm (45 C) and hot (60 C) use the same limits as Smart Diagnostics, and the words never claim damage.

#### Smart insights (`src/core/chargingInsights.ts`)

Same shape and severity words as the Health history findings (note, warning, needs attention; always a symbol plus a word), shown with the shared `FindingCard`. Each finding lists its evidence, how many readings it used, and what it cannot tell you.

| Rule | Severity | Needs |
|---|---|---|
| Very hot while charging | needs attention | highest temperature 60 C or more |
| Warm while charging | warning | 45 C or more |
| Temperature rose | note | 5 C or more, 3 readings over 10 min, below the warm limit |
| Temperature steady | note | 4 readings over 15 min within 3 C, below the warm limit |
| Interrupted / not seen to the end | note | an incomplete end, or a charger-connected pause |
| No percentage increase | warning | 20 min of charging with no gain, below 100% |
| Slower than your earlier sessions | note | 3 or more earlier finished sessions with the same charger type that started below 60% and gained 10+ points; latest is below 60% of their median speed |
| Data unavailable | note | the phone gives no usable battery data right now |

No rule says a battery is damaged, a charger or cable is faulty, or that anything needs replacing.

#### Charts

The percentage and temperature charts reuse `TrendChart` (timestamps on the X axis). It gained an optional `maxGapMs` prop (default unchanged, 24 hours); the analyzer passes 10 minutes so a silent period is left as a gap instead of a joined line. One point is a dot; fewer than two shows an empty-state message.

#### Limits worth knowing

Android does not promise current or power on every phone (current is shown only while Android says charging or discharging, because phones often report a current that contradicts "Full"); the charger itself is never measured; speed depends on how the phone throttles near full; sessions are only seen while the screen is open; the clock is the phone's clock.

### 12.4 Storage Analyzer

A tool (the 16th entry in **Tools**, so it is also in the left-side menu's Tools group automatically), plus a compact **Storage overview** card on the Dashboard and a **Storage history** card in Settings. It is **not** a seventh tab, and it is **not** a cleaner: it only reads sizes. It never opens, lists, scans, moves, uploads or deletes any file.

#### Where the numbers come from

| Shown as | Source | Notes |
|---|---|---|
| Total, used, available, used %, available % | `StatFs` on `Environment.getDataDirectory()` | Same source as the Memory tab and Health history, so the app agrees with itself. If the new reader fails, the internal volume from the existing `MemoryInfo` reading is used and the screen says so. |
| "As Android Settings counts it" | `StorageStatsManager.getTotalBytes/getFreeBytes(UUID_DEFAULT)` (API 26+) | Usually a larger, rounded total that includes system space. Shown separately and never mixed into the main numbers. Needs no permission. |
| File system | `/proc/mounts` line for `/data` | Shown as Unavailable if Android does not let the app read it. |
| Removable storage | `StatFs` on removable app folders | Only if an SD card is present. |
| This app (code, data, cache) | `StorageStatsManager.queryStatsForPackage` for **this package only** (allowed without special access); if refused, this app's own private folders are added up (capped at 50,000 files) | Labelled with which of the two was used. |

A new Kotlin module, `StorageInfo` (`src/native/NativeStorageInfo.ts` + `storageinfo/`), reads these. It adds **no permission**, no `PACKAGE_USAGE_STATS`, no `MANAGE_EXTERNAL_STORAGE`, no media access, and never sends the user to Settings.

#### Calculation rules (`src/core/storage.ts`)

`used = total - available`. Available is capped at the total, so used is never negative and never above the total; a missing, non-numeric, negative or zero-total reading gives "unavailable", not a guess. Percentages have one decimal and add up to 100. Sizes use the user's GB or GiB choice with two decimals. This is persistent storage, never RAM, and cache is never shown as storage use.

#### Breakdown: what is and is not shown

Only **this app's own** storage can be measured by a normal app, so only that is shown. "Other apps and their caches", "Photos, videos, audio and documents" and "System and reserved space" are always listed as **Unavailable with the reason**. The breakdown is explicitly not presented as complete (`complete: false`), and no category totals are compared with the device total.

#### History (`storageHistory.ts`, `storageStore.ts`)

- Key `andriodcheck-storage` (version 1), newest first, at most **100**, oldest dropped.
- A snapshot holds id, time, source (manual or auto), total, used, available, used %, available %, this app's three numbers (each null if not measured), and whether the categories were available with the reason if not. A snapshot is saved only if the internal size was really read.
- Rules: invalid, duplicate (same time or id) or within 30 s of another is refused; an **automatic** record with no meaningful change (total unchanged and available space moved by under 1 MB) is skipped unless the newest saved one is 6 hours old or more; manual snapshots are always kept (after 30 s).
- Loading recomputes used and percentages from the two real numbers, drops bad records, removes duplicates, caps at 100, never throws. Corrupted JSON gives an empty history and does not affect the other stores. Data saved by a different version is discarded (same rule as the health store).
- "Reset settings and results" does not erase it. *Clear storage history* (analyzer or Settings, with confirmation) does.

#### Automatic recording (optional, off every time)

`useStorageInfo(focused)` reads once when the screen is in front (and again on Refresh); it does **not** poll. Automatic recording follows the Health history convention: a switch in the analyzer, **off every time the screen opens and never remembered**, 15 minutes or 1 hour, running only while the switch is on **and** the screen is focused **and** the app is active. The timer is removed the moment any of those stops. There is no background service, worker or permission. There is no Settings switch for it, on purpose, because it could not run while the screen is closed anyway.

#### Insights (`storageInsights.ts`)

Same card and severity words as Smart Diagnostics. Thresholds (informational, this app's own, not Android rules): low = under **15%** free, critical = under **5%** free, moderate = **50%** used or more, change = **1 point** of used space, big increase = **10 points**.

| Rule | Severity | Needs |
|---|---|---|
| Critical free space | needs attention | under 5% free |
| Low free space | warning | under 15% free |
| Usage moderate / usage low | note | 50% used or more / under 50% used (exactly one level finding appears) |
| Usage increased (also says available space fell) | note, or warning at 10+ points | previous snapshot at least 1 minute older, same total size, within 90 days, change of 1+ point |
| Usage decreased / stable | note | same conditions |
| History insufficient | note | no earlier snapshot, or the last one is over 90 days old |
| Data unavailable | note | no usable internal size |

Every finding shows its supporting values and states that free space says nothing about the health of the storage chip. No finding claims damage, failure or tells you to delete anything.

#### Charts

Used storage, available storage and used % use `TrendChart` with `maxGapMs` of 7 days, so a longer silence is a gap, not a joined line. Only real snapshots are drawn, one snapshot is a dot, none shows an empty-state message. Past snapshots can be tapped for details.

#### Limits worth knowing

Android hides other apps, media and system sizes from normal apps; the Settings-style total differs from the partition size by design; the file system type may be unreadable; history exists only if you take snapshots.

### 12.5 Network Analyzer

A tool (the 17th entry in **Tools**, so it appears in the left-side menu's Tools group automatically), a compact **Network status** card on the Dashboard and a **Network history** card in Settings. It is **not** a seventh tab, has no background service, and never scans for nearby networks.

#### Where the numbers come from

- **Connection, Wi-Fi and addresses** come from the existing `NetworkInfo` module (`ConnectivityManager`, `NetworkCapabilities`, `LinkProperties`, `WifiInfo`); Phase L only added three fields: `captivePortal`, an ephemeral `networkId` (used only to notice a change, never stored) and the Wi-Fi `security` type (Android 12+). Reading these touches no network.
- **Tests** come from the new `NetworkTest` module (`nettest/NetworkTestModule.kt`). Each call is bound to the active network, always resolves (errors are short codes, never raw text), is cancellable by `cancelTests(runId)`, and uses a run id so a stale result cannot be mixed into a new run.

#### Honest connection state (`core/networkAnalyzer.ts`)

`reachability()` never turns "connected" into "internet works": *Not connected*, *local network only* (no internet capability), *internet confirmed by Android* (its own validation flag), *connected but not confirmed* (including a sign-in page), *not reported*, or *unreadable*. This Android status is shown separately from the app's own tests.

Wi-Fi signal quality is given only from a real RSSI (between -127 and 0, exclusive): Excellent at or above -50 dBm, Good -60, Fair -70, Weak -80, else Poor. These are the app's own documented bands. Missing values show *Unavailable* with the reason. The SSID stays hidden (it needs location permission, which the analyzer never requests). Addresses are classified by range only (private, shared carrier-grade, link-local, loopback, unique-local, or "not a private or reserved range"), never as "public"; no MAC address is read.

#### The tests (user-started only)

Every run first shows a confirmation naming what is contacted and the data used (and a warning on a metered connection).

| Test | What happens | Data |
|---|---|---|
| DNS | `getAllByName("example.com")` through the active network's DNS server, timed, 4 s limit | tiny |
| Gateway | `isReachable` to the IPv4 gateway, 1.5 s. *No answer* is reported as "no answer", not as a failure, since many routers ignore it | tiny |
| Latency | 5 TCP connects to `1.1.1.1:443` (Cloudflare), no data sent, 3 s each; reports sent, received, lost, min, median, max | well under 10 kB |
| Speed | HTTPS GET of up to 5 MB from, and POST of up to 2 MB to, `speed.cloudflare.com`; time starts after the first byte (download) or after the connection is open (upload); speed = bytes x 8 / time, shown only if at least 100 kB moved over at least 200 ms | at most 7 MB |

Cancel (or leaving the screen, or the app going to the background) stops the run and closes the sockets. A run whose network changed (compared by an ephemeral network key before and after) is flagged. Nothing is retried or repeated automatically.

#### History

`andriodcheck-network` holds up to 100 snapshots (newest first, at least 10 s apart): time, source, connection type, internet status, RSSI, link speed, frequency, latency summary, DNS/gateway result, speed result, a changed-during-run flag and reasons for missing values. It never holds an SSID, BSSID, MAC, IP or DNS address, or browsing. Snapshots are saved only by **Save snapshot** or when a user-started test completes (a cancelled run is not saved). Loading validates every record, drops damaged ones, rejects (not clamps) out-of-range numbers, and a wrong store version is discarded. Charts (Wi-Fi signal, link speed, median latency) use `TrendChart` with a 7-day gap limit.

#### Insights (`core/networkInsights.ts`)

Network unavailable, local-only, not confirmed (with sign-in page), validation not reported, weak/poor/strong signal, restricted information, DNS failed, latency no reply / high (150 ms) / very high (400 ms), changed during test, and not-enough-history. Each carries evidence and limitations, and none claims the router, phone or provider is at fault.

#### Lifecycle

The connection is read by `useNetworkMonitor` (every max(3 s, refresh interval)) only while the screen is focused and the app is active. The Dashboard card uses the same monitor and pauses while the analyzer is open, so there is one poller at a time. There is no native listener, so none can leak.

#### Limits worth knowing

A short test to one server is not a guaranteed speed; TCP connect time is not download speed; Android may withhold RSSI, frequency or security; and the endpoints are third-party public services (Cloudflare) and may be blocked on some networks.

### 12.6 GPS and GNSS Analyzer

A tool (the 18th entry in **Tools**, so it is also in the left-side menu's Tools group automatically), a compact **GPS status** card on the Dashboard and a **GPS history** card in Settings. It is **not** a seventh tab. It adds **no new permission**: it uses the location permissions that were already declared, requests them only after the user taps Start, and never requests background location.

#### Where the numbers come from

The native module `GnssAnalyzer` (`gnss/GnssAnalyzerModule.kt`) has three calls:
- `getStatus()` one read of permission, location-services and GPS-provider state. Registers nothing and needs no permission.
- `startSession(id)` registers `GnssStatus.Callback` (satellites) and a `LocationListener` on the **GPS provider only** (1 s interval). It never reads a cached "last known" location, never uses network or fused location, and copies **no latitude, longitude or altitude** into any event. Events: `status` (satellite rows), `location` (accuracy, age, time since the session started, provider, mock flag) and `provider` (GPS provider on/off).
- `stopSession()` unregisters both listeners; `invalidate()` does the same when the module is destroyed. At most one session exists. The module is looked up with `TurboModuleRegistry.get`, so a build without it shows "unavailable" instead of crashing.

#### Session lifecycle (`hooks/useGpsDiagnostics.ts`)

Opening the screen only makes one `getStatus()` read (again when the app returns to the foreground). **Start** shows an explanation, then asks for permission if needed (a denial shows an explanation and nothing else; a "never ask again" block offers Open app settings; the app never changes the setting itself), then starts the native session. The session stops on Stop, when the screen loses focus, when the app leaves the foreground, when permission is lost, on unmount, and by itself after 10 minutes. The only timer is a 1-second clock while a session runs. The Dashboard card does one read and registers nothing.

#### Satellite data and signal (`core/gps.ts`)

One entry per satellite (constellation + id), merging its frequencies (strongest C/N0, used if any frequency is used). Constellation codes map to GPS, SBAS, GLONASS, QZSS, BeiDou, Galileo, NavIC (IRNSS), Unknown, Other. A C/N0 of 0 or less is "not measured", never shown as 0. Elevation and azimuth must both be in range and not exactly 0/0 (Android's "unknown" value); a satellite without a real position is listed but never drawn. C/N0 bands (this app's own): Strong 40+ dB-Hz, Good 30 to 39, Fair 20 to 29, Weak below 20. C/N0 is not RSSI. The sky plot (`components/SkyPlot.tsx`, react-native-svg) puts the centre at 90 degrees elevation, the rim at the horizon and north at the top; used satellites are filled dots and merely visible ones are rings; labels that would overlap are hidden.

#### Fix, accuracy and time to first fix

A location counts as a **fresh fix** only if it came from the GPS provider, is not a mock location, and its own monotonic timestamp is not older than the moment Start was tapped. **TTFF** is that fix's timestamp minus the Start moment, set once from the first fresh fix. Cached or older locations can never set it. If no fresh fix arrives it shows "Unavailable – a fresh GNSS fix could not be verified." Caveat shown in the app: if another app was already using GPS the phone may start warm, so this is not a cold-start figure. Accuracy is Android's horizontal estimate (68% confidence radius): shown only when valid (above 0), and only for a fresh fix; bands small up to 10 m, moderate up to 30 m, large above.

#### Diagnostics and insights

Nine checks (permission, location services, GPS provider, GNSS status, satellites visible, satellites used, fix, accuracy, signal measurable), each Passed, Warning, Failed or Unavailable. Failed is used only for settings (permission or services off) and says so; waiting-type problems are warnings after 10, 20, 45 and 90 seconds, never failures, and no satellite is ever marked failed. Insights (`core/gpsInsights.ts`): permission needed, services off, provider unavailable, no GNSS information, no satellites, visible but no fix, low signal (average below 25 dB-Hz over at least 4 satellites), few satellites, good visibility, accuracy unavailable, poor accuracy (above 50 m), insufficient history. Each has evidence and limitations and none blames the hardware.

#### History

`andriodcheck-gps`: up to 100 results (newest first, at least 10 s apart), saved **only** when the user taps Save result to history: time, session length, in view, used, average/strongest/weakest C/N0, accuracy, fix obtained, TTFF and reasons for missing values. There is no field for latitude, longitude, address, route or trail, and the sanitizer drops any unknown field. Loading validates every record, rejects (not clamps) out-of-range numbers and discards a wrong store version. Charts (in view, used, average C/N0, accuracy) use `TrendChart` with a 7-day gap limit.

#### Limits worth knowing

Phones differ in which constellations and frequencies they report; indoors there is usually nothing; some phones withhold C/N0 or positions; a first fix can take minutes; and an accuracy estimate is not the true error.

### 12.7 Bluetooth Analyzer

A tool (the 19th entry in **Tools**, so it is also in the left-side menu's Tools group automatically), a compact **Bluetooth status** card on the Dashboard and a **Bluetooth history** card in Settings. It is **not** a seventh tab.

#### What it shows

- **Overview:** hardware (the `android.hardware.bluetooth` feature flag), adapter present, adapter state (On / Off / Turning on / Turning off / Unavailable / Unknown), Android API level, and the last saved diagnostic. The phone's Bluetooth **name** is deliberately not shown (it can identify the owner), and the Bluetooth **version and chipset** are shown as unavailable, because Android does not expose them to apps.
- **Capabilities:** Classic Bluetooth and Low Energy (feature flags), then BLE central, BLE peripheral, multiple advertisements, extended advertising, periodic advertising, LE 2M PHY, LE Coded PHY and offloaded scan filtering, each read from the real adapter API (`bluetoothLeScanner`, `bluetoothLeAdvertiser`, `isMultipleAdvertisementSupported`, `isLeExtendedAdvertisingSupported`, `isLePeriodicAdvertisingSupported`, `isLe2MPhySupported`, `isLeCodedPhySupported`, `isOffloadedFilteringSupported`).
- **Paired devices** (optional), **Diagnostics** (8 checks), **Nearby BLE scan** (optional), **History** and **Insights**.

Every row is exactly one of: Available, Unavailable, Unsupported, Permission required, Bluetooth off, Not measured, Error, and it always carries a word as well as a colour.

#### The "off" trap

Android answers `false` to most capability questions while Bluetooth is off. If the app believed that, a phone with Bluetooth off would look as if it had no 2M PHY, no advertising and so on. So the native module reports every capability as `null` (not measured) unless the adapter state is On, and `capabilityReading()` shows `null` as "Not measured: Bluetooth is off". A capability is shown as unsupported only when Android said false **while Bluetooth was on**, or when the phone does not declare Low Energy at all. The saved history stores them the same way.

#### Paired devices (`getBondedDevices`)

Only when the user taps Show paired devices. On Android 12+ it needs `BLUETOOTH_CONNECT`; the app explains first, asks for that one permission only, and a refusal or "never ask again" is handled (Open app settings). With Bluetooth off the list is not read at all and the screen says so. Each device shows name (or "Name unavailable"), Paired / Pairing in progress, category (from the Bluetooth class) and type (Classic / Low Energy / Dual). **A bonded device is not called connected.** The module asks the A2DP and Headset profiles which devices they have connected right now (the proxies are closed again and a 2 second limit guarantees an answer). "Connected (audio)" is shown only if a profile listed the device; "Not connected to audio" only if a profile really answered; otherwise "Unavailable". Other connection types are not checked, and the screen says so. Names live in memory on the screen only. **No MAC address is ever sent to JavaScript or stored.**

#### BLE scan (`startScan` / `stopScan`)

Only when the user taps Start scan, after an explanation. Permissions: Android 12+ `BLUETOOTH_SCAN` (declared `neverForLocation`, so no location); Android 11 and older the location permission (Android requires it there; the app asks only at that moment, explains it, and never reads the location) plus location services on. The scan uses `SCAN_MODE_BALANCED` and **no filters**, and runs for at most 30 seconds. Results are collected natively and sent to JavaScript twice a second as one batch: name (from the advertisement, so `BLUETOOTH_CONNECT` is not needed), RSSI, connectable flag, advertised TX power and the number of advertised services. Devices are told apart by a small per-scan number; the address is used as a map key inside Kotlin only and dropped when the scan ends. Nothing is saved, nothing is connected or paired, and nothing is sent anywhere.

The scan ends on: Stop, the 30 second limit (checked in JavaScript and, as a backup, natively), leaving the screen, the app leaving the foreground, unmounting, Bluetooth turning off or the permission being removed (both noticed by the native 500 ms flush tick, without a broadcast receiver), an Android `onScanFailed` code (shown in words), and `invalidate()` when the module is destroyed. Each of these calls `stopScan` on the real scanner and removes the event listener. The app never switches Bluetooth on, so a scan with Bluetooth off just tells the user to switch it on.

#### Diagnostics (`core/bluetooth.ts: btChecks`)

Eight checks: hardware, adapter, enabled, BLE support, BLE capabilities, permissions, paired-device access and scan. Results are Passed, Warning, Failed, Unavailable or Not tested, each with the reason. Run diagnostic reads state once and asks for nothing; before it everything is Not tested. **Failed** is used only when the phone itself reports the thing is absent (no Bluetooth feature, no adapter although declared, no Low Energy, no LE scanner, an Android scan error code). Bluetooth switched off, a refused permission, location off (old Android) and "nothing nearby" are warnings, unavailable or not tested, never failures. A scan counts as Passed only when it ran without an Android error for at least 3 seconds (or found something).

#### Insights (`core/bluetoothInsights.ts`)

Hardware unavailable, Bluetooth disabled, Bluetooth on and available, BLE unsupported, permission unavailable, paired-device information unavailable, scan unavailable, no devices discovered, state changed since the last saved diagnostic, diagnostic completed, and "not enough information". Each gives its evidence and its limits. None says Bluetooth is defective.

#### History

`andriodcheck-bluetooth`: up to 100 records (newest first), saved **only** when the user taps Save result to history after Run diagnostic: time, Android API level, hardware flags, adapter state, the eight capability results (true / false / null) and the eight check results. **No device names, no addresses, no scan results.** A record identical to the newest (ignoring id and time) is refused as "unchanged", so repeated saves do not fill the history; a change (for example Bluetooth switched off) is saved. Loading validates every record, rejects (does not clamp) bad ones, drops unknown fields (so an address saved by a bug or a tampered file would be removed), and discards a wrong version. Clear Bluetooth history asks for confirmation (in the analyzer and in Settings). "Reset settings and results" does not touch it.

#### Files

`NativeBluetoothInfo.ts` (codegen spec) and `bluetoothInfo.ts` (typed wrappers that never throw) in `src/native/`; `bluetooth/BluetoothInfoModule.kt` and `BluetoothInfoPackage.kt`; `core/bluetooth.ts`, `bluetoothHistory.ts`, `bluetoothInsights.ts`; `store/bluetoothStore.ts`; `hooks/useBluetoothDiagnostics.ts` (also `useBluetoothStatus` for the Dashboard: one read, no listener, no timer); `screens/tools/BluetoothAnalyzerTool.tsx` (+ `BluetoothAnalyzerModal`).

#### Limits worth knowing

Phones differ in what they report. `neverForLocation` means some beacon-type advertisements may be filtered out by Android on 12+. A device that does not advertise (or advertises rarely) will not appear. RSSI is a rough, noisy guide to distance. Connection state is audio-only. Bluetooth version, chipset, and the phone's own Bluetooth name are not read. A scan cannot test the Bluetooth radio's range or speed.

### 12.8 NFC Analyzer

A tool (the 20th entry in **Tools**, so it is also in the left-side menu's Tools group automatically), a compact **NFC status** card on the Dashboard and an **NFC history** card in Settings. It is **not** another tab.

#### What it shows

- **Overview:** NFC hardware (the `android.hardware.nfc` feature), the adapter, whether NFC is on, the state (On or Off), the Android API level, the scan session state and the last saved diagnostic. The chipset and NFC version are shown as **Unavailable** because Android does not give them to apps; nothing is invented. A phone without NFC is shown as **Unsupported**, which is different from **NFC disabled** (a setting).
- **Capabilities:** reader mode (offered only while NFC is on, and confirmed only when a scan starts), secure NFC (API 29+), the reader option (API 34+), host card emulation (only "declared by the phone"; the app never emulates anything). Tag technologies and NDEF are **Not measured** until a tag is detected, because Android does not list which technologies the controller supports.
- **Tag scan (optional):** see below.
- **Tag details:** the technology names (with a short plain-language note), whether NDEF is present, the NDEF type, its maximum size, the space used, the write state Android reports, the number of records and a coarse kind per record, and capacity only if Android exposes it.
- **Diagnostics, history and insights**, as in the other analyzers.

#### The scan and its lifecycle

Nothing is scanned when the screen opens (one read of state only). Tap Start NFC scan, read the explanation, tap Continue. `NfcInfoModule.kt` then calls `NfcAdapter.enableReaderMode` for NFC-A/B/F/V on the foreground activity **without** `FLAG_READER_SKIP_NDEF_CHECK` (skipping it would hide the Ndef technology). Android's callback reads only already-cached metadata. **The module never calls `Tag.getId()`, never connects to a tag, never reads or writes a payload, never opens ISO-DEP, never authenticates, formats or emulates.** Record kinds come from the TNF and type field only; URI and text content is never read.

One session exists at a time (`scanId`). A second Start while one is starting or running is ignored; events carrying another scan id are dropped in both Kotlin and JavaScript (stale callbacks). The session ends on: Stop, the 60 second limit (JavaScript clock plus a native 500 ms ticker), leaving the screen, the app leaving the foreground (`onHostPause`), unmounting / `onHostDestroy` / `invalidate`, NFC being switched off, or the activity going away. Each calls `disableReaderMode` (idempotent) and removes the event listener. There is no service and no background NFC use.

#### Opening NFC settings

If NFC is off, the app offers **Open NFC settings** (`ACTION_NFC_SETTINGS`, falling back to `ACTION_WIRELESS_SETTINGS`). If neither can be opened it shows manual steps. The app never enables NFC itself, and changes no Android setting.

#### Checks, insights and history

Eight checks: hardware, adapter, enabled, reader mode, scan readiness, tag detection, tag technologies, NDEF. **Failed** means only "the phone reports it does not have this" (no NFC feature, or a declared feature with no adapter, or Android refusing to start reader mode). NFC switched off is a warning, no tag found is a warning (after at least 10 seconds of scanning) and never a fault, a tag without NDEF is Unavailable ("normal for many tags"), and unsupported hardware makes the scan checks Unavailable, never a failed scan. Insights: hardware unavailable, NFC supported and enabled, supported but disabled, reader mode unavailable, no tag detected, tag detected, tag technology information, NDEF unavailable, state changed since the last saved diagnostic, diagnostic completed, not enough information.

`andriodcheck-nfc`: up to 100 records (newest first), saved **only** when the user taps Save result to history after Run diagnostic: time, Android API level, hardware flags, NFC state, secure NFC / reader option / host card emulation flags and the eight check results. **No tag identifiers, serial numbers, technology lists, tag names or payloads: the record has no field that could hold them.** A record identical to the newest (ignoring id and time) is refused as "unchanged". Loading validates every record, rejects bad ones, drops unknown fields, and discards a wrong version. Clear NFC history asks for confirmation (analyzer and Settings). "Reset settings and results" does not touch it.

#### Privacy

Tag identifiers (UID) and payloads are never read, stored or transmitted. Detected tags exist in memory on the screen only. No link on a tag is ever opened. NFC uses no network.

#### Files

`NativeNfcInfo.ts` and `nfcInfo.ts` in `src/native/`; `nfc/NfcInfoModule.kt` and `NfcInfoPackage.kt`; `core/nfc.ts`, `nfcHistory.ts`, `nfcInsights.ts`; `store/nfcStore.ts`; `hooks/useNfcDiagnostics.ts` (also `useNfcStatus` for the Dashboard: one read, no listener, no timer); `screens/tools/NfcAnalyzerTool.tsx` (+ `NfcAnalyzerModal`).

#### Supported versions and limits worth knowing

`minSdk` 26 is enough: reader mode exists since Android 4.4; secure NFC is read on 29+, the reader option on 34+. The adapter state comes from `isEnabled` only (On or Off); Turning on / Turning off are not exposed to apps by a public API, so they are never reported. Phones differ in what they report. The test phone (POCO C71) declares **no NFC**, so on it only the unsupported state can be verified; tag detection, NFC on/off, reader mode, NDEF and the settings button need an NFC phone and a tag.

### 12.9 USB and OTG Analyzer

A tool (the 21st and last entry in **Tools**, so it is also in the left-side menu's Tools group automatically), a compact **USB status** card on the Dashboard and a **USB history** card in Settings. It is **not** another tab.

#### What it shows

- **Overview:** whether the phone declares USB host support (`android.hardware.usb.host`) and USB accessory support, whether Android gave the app a `UsbManager`, whether any peripheral is attached right now and how many, whether monitoring is on, the Android API level and the last saved diagnostic. **Support is kept separate from connection**: host support with nothing attached is "No device detected", never "Disconnected"; a phone without host support is "Unsupported", not a failed connection.
- **OTG capability:** Android has no universal OTG flag. The only conclusive evidence is a peripheral that Android has actually enumerated, which proves the port is acting as a host right now. Without one, the screen says **"OTG capability cannot be confirmed from Android hardware information."** The host feature is explained as necessary but not sufficient, and its absence is not treated as proof either way. The screen explains host support, accessory support, OTG, a physical OTG adapter and peripheral detection.
- **Attached devices and details:** for each device, descriptor information Android already holds: vendor ID and product ID (always shown as `0x` plus four hex digits), device class, subclass and protocol, interface count, per-interface class / subclass / protocol / endpoint count, endpoint total, the manufacturer and product text the device reports (or "Not reported by Android"), and the permission state. The serial number is shown as "Never read by this app".
- **Categories:** from interface class codes only, never from the name: USB storage (class 0x08), keyboard and mouse (HID boot protocols 1 and 2), HID, audio, camera (video class), network adapter (CDC Ethernet / NCM / MBIM), serial (CDC ACM), hub, other, unknown. A device with several interfaces is shown as a **composite device** with every category listed, not forced into one. Vendor-specific interfaces are "Other" because their meaning is not guessable.
- **Power and data:** only the charging source from the battery state (what is plugged into the phone) is shown. Negotiated speed, voltage, current, power and data capability are **"Not reported by Android"**; none is invented, no transfer test is run and nothing is written to any device.

#### Monitoring lifecycle

`UsbInfoModule.kt` registers one `BroadcastReceiver` for `ACTION_USB_DEVICE_ATTACHED` and `ACTION_USB_DEVICE_DETACHED` (not exported, so only the system can reach it) between `startMonitoring(sessionId)` and `stopMonitoring()`. There is no polling and no service. The hook starts monitoring when the screen is focused and the app is active, and stops on blur, on the app going to the background, on unmount, and (natively) on `onHostPause`, `onHostDestroy` and `invalidate()`. When the app becomes active again, the list is re-read and a new session starts. Events carry the session id and are dropped if it is not the current one; list results older than the newest request are dropped; the list is deduplicated by device key. Devices already attached when the screen opens are listed by the first read. A selected device that is detached shows a notice and its details are dropped.

#### Permission for one chosen device

Listing needs no permission. The only Android permission API used is `UsbManager.requestPermission`, reached only from the **Check access to this device** button for the one selected device, after an explanation that the app will not open the device, send anything to it, read anything from it or read its serial number. One request at a time (a second tap is ignored, and the native side answers "busy"); the result is resolved exactly once (a duplicate broadcast is ignored); a detach while the dialog is open resolves as "deviceGone". The `PendingIntent` is explicit (limited to this app) and mutable on Android 12+ so Android can fill in the result. Refusing changes nothing and is never reported as a hardware failure. **The app never calls `openDevice`.**

#### Checks, insights and history

Eight checks: USB host hardware support, accessory support, host API, attachment state, attached-device discovery, device permission, interface information and OTG assessment. **Failed** is used only when the phone reports it does not have the thing (no host feature; host declared but no `UsbManager`). No attached device is "Unavailable"; the device checks are "Not tested" when nothing is attached; a refused permission is a warning; OTG is "Passed" only with an attached peripheral and otherwise "Unavailable" with the cannot-be-confirmed text; unsupported hardware makes the connection checks "Unavailable", never failed. Insights: host supported, host unsupported, accessory unavailable, no peripheral attached, peripheral detected, device information available, permission required, device disconnected during inspection, OTG unconfirmed, power information unavailable, state changed since the last saved diagnostic, diagnostic completed, not enough information. None blames a port or cable.

`andriodcheck-usb`: up to 100 records (newest first), saved **only** when the user taps Save result to history after Run diagnostic: time, Android API level, host / accessory / manager flags, the attached-device **count**, the unique device **categories** (for example "storage"), the charging source and the eight check results. **No vendor or product IDs, serial numbers, device names, manufacturer strings, file names or contents: the record has no field that could hold them.** A record identical to the newest (ignoring id and time) is refused as "unchanged". Loading validates every record, rejects bad ones, drops unknown fields, and discards a wrong version. Clear USB history asks for confirmation (analyzer and Settings). "Reset settings and results" does not touch it.

#### Privacy

The app does not read, copy, modify or upload USB storage contents, and never opens a USB device. Attached-device details live in memory on the screen only. Nothing uses the network.

#### Files

`NativeUsbInfo.ts` and `usbInfo.ts` in `src/native/`; `usb/UsbInfoModule.kt` and `UsbInfoPackage.kt`; `core/usb.ts`, `usbHistory.ts`, `usbInsights.ts`; `store/usbStore.ts`; `hooks/useUsbDiagnostics.ts` (also `useUsbStatus` for the Dashboard: one read, no listener, no timer, no permission request); `screens/tools/UsbAnalyzerTool.tsx` (+ `UsbAnalyzerModal`).

#### Supported versions and limits worth knowing

`minSdk` 26 is enough: `UsbManager` and the descriptor getters exist since Android 3.1 / 5.0, the receiver registration uses the exported-flag overload on Android 13+, and the `PendingIntent` is mutable on 12+. Phones differ: many do not declare host support or accessory support, and a port that supports OTG may still not list a device that needs more power than the phone supplies. Android does not expose negotiated speed or power to apps. Real-device detection needs an OTG adapter and a peripheral; the test phone's results below say what was and was not verified.

## 13. Navigation and the left-side menu

### 13.1 Bottom tabs

In `RootNavigator.tsx`:

```tsx
const Tab = createBottomTabNavigator<RootTabParamList>();
...
<Tab.Screen name="Dashboard" component={DashboardScreen} />
<Tab.Screen name="Hardware"  component={HardwareScreen} />
<Tab.Screen name="Sensors"   component={SensorsStack} />
...
```

The **Sensors** tab is a small stack (`SensorsStack.tsx`): `SensorList` → `SensorDetail` (carries a `sensorId`).

### 13.2 The left-side menu

The user taps the three-line button (top-left of the main screens) and a panel slides in from the left. Groups start **collapsed**, and only one is open at a time.

There is no drawer library. It uses React Native's `Modal` + `Animated` (a drawer library would need extra packages).

**The clever part:** how does tapping "Tools → Compass" make the Tools tab open the Compass? With a **menu intent**: a little note left in a shared store.

`src/store/menuStore.ts` (real code):

```ts
export type MenuIntent = { kind: 'hardware' | 'test' | 'tool' | 'settings' | 'dashboard'; id: string; nonce: number };

export const useMenuStore = create<MenuState>(set => ({
  open: false,
  intent: null,
  setOpen: open => set({ open }),
  go: (kind, id) => set({ intent: { kind, id, nonce: ++nonce } }),
  clearIntent: () => set({ intent: null }),
}));
```

`SideMenu.tsx` → `choose()`:

```ts
const choose = (tab, intent?) => {
  setOpen(false);                       // close the drawer
  if (intent) go(intent.kind, intent.id);  // leave a note: "open tool 'compass'"
  if (navigationRef.isReady()) navigationRef.navigate(tab);  // switch tab
};
```

The target screen reads the note and clears it. From `ToolsScreen.tsx`:

```ts
const intent = useMenuStore(s => s.intent);
useEffect(() => {
  if (intent?.kind === 'tool') {
    if (isToolId(intent.id)) setOpen(intent.id);   // open that tool
    clearIntent();                                 // note consumed
  }
}, [intent, clearIntent]);
```

```mermaid
sequenceDiagram
    participant U as You
    participant SM as SideMenu
    participant MS as menuStore
    participant NAV as navigationRef
    participant TS as ToolsScreen
    U->>SM: Tap "Tools" then "Compass"
    SM->>MS: setOpen(false)
    SM->>MS: go('tool', 'compass')  (intent saved)
    SM->>NAV: navigate('Tools')
    NAV->>TS: Tools tab becomes visible
    TS->>MS: reads intent
    TS->>TS: isToolId('compass')? yes, so open the Compass tool
    TS->>MS: clearIntent()
```

**Why validate with `isToolId`?** Never trust an id blindly; an unknown id is ignored instead of crashing.

`HardwareScreen`, `TestsScreen` and `SettingsScreen` do the same thing with their own `kind`. `DashboardScreen` does it for `'dashboard'` (the Health history item), but only while it is the visible tab (see [Part 12.2](#122-device-health-history)). Dashboard is now a group too (with one item), and its count text says "1 item", not "1 items". The menu itself is **not saved** (UI-only state).

`navigationRef.ts` is a global handle so code outside a screen (like the menu) can switch tabs.

---

## 14. Live sensors: how streaming works

Some data is a **stream** (many values per second), not a single answer. The accelerometer is an example.

```mermaid
sequenceDiagram
    participant S as Screen
    participant H as useSensorStream
    participant W as native/sensorInfo.ts
    participant K as SensorInfoModule.kt
    participant OS as SensorManager
    S->>H: useSensorStream(sensorId, enabled)
    H->>W: onSensorEvent(callback)  (listen)
    H->>W: startSensor(sensorId, 100ms)
    W->>K: startSensor
    K->>K: permission needed? (step sensors)
    K->>OS: registerListener(...)
    loop every reading
        OS-->>K: SensorEvent
        K-->>W: emit event {sensorId, values, ...}
        W-->>H: callback(event)
        H-->>S: latest, history, rateHz
    end
    S->>H: screen closes / loses focus
    H->>W: stopSensor(sensorId)
    W->>K: stopSensor
    K->>OS: unregisterListener
```

Key design points in `useSensorStream.ts`:

```ts
const HISTORY = 80;       // keep only the last 80 values for charts

const sub = onSensorEvent(e => {
  if (e.sensorId !== sensorId || cancelled) return;   // only my sensor
  counter.current += 1;
  setLatest(e);
  setHistory(prev => e.values.map((v, i) => [...(prev[i] ?? []), v].slice(-HISTORY)));
});
```

- `rateHz` is **measured** (events counted per second), not guessed.
- On cleanup it **always stops** the native listener.
- The `status` can be: `idle`, `starting`, `running`, `permissionRequired`, `permissionDenied`, `notStreamable`, `failed`. Each has its own screen message, so the user always knows what happened.
- **One-shot sensors** (that fire once, like significant motion) report `notStreamable` because no live stream exists for them.

---

## 15. Hardware tests

There are **17 tests**, defined in `src/core/hwtests.ts`:

`touch, colour, deadPixel, speaker, earpiece, vibration, flashlight, proximity, accelerometer, gyroscope, microphone, multiTouch, lightSensor, compass, barometer, stepCounter, charging`.

### The honesty rule for tests

There are four possible outcomes:

| Outcome | Meaning |
|---|---|
| `passed` | The **app measured it** from real readings (touch coverage, sensor values, mic level). |
| `confirmed` | **You** saw/heard/felt it. The app cannot measure that itself. |
| `failed` | Measurement or your answer says it does not work. |
| `unsupported` | This phone has no such hardware. |

Each test has a `method`: `'measured'` can earn **Passed**; `'confirm'` can only earn **Confirmed by you**. This is why the app never claims the speaker "passed". It can play a tone, but only you can hear it.

### Example: proximity test logic

```ts
export function updateProximity(s: ProximityState, distanceCm: number, maxRangeCm: number): ProximityState {
  const near = isNear(distanceCm, maxRangeCm);
  if ((near && s.sawNear) || (!near && s.sawFar)) return s;
  return { sawNear: s.sawNear || near, sawFar: s.sawFar || !near };
}
export const proximityPassed = (s: ProximityState) => s.sawNear && s.sawFar;
```

**Kid words:** the test passes only after the sensor has seen **both** "something near" and "nothing near". Covering it once is not enough.

Each measured test follows the same pattern: a small state object + an `update...()` function that folds in each reading + a `...Passed()` function that decides.

### Test flow

```mermaid
flowchart TD
    A["TestsScreen: list of 17 tests<br/>+ saved results"] -->|tap a test| B["TestRunner opens full-screen Modal"]
    B --> C["Right test component runs<br/>(InputTests / OutputTests / ScreenTests / MoreTests)"]
    C --> D{"Measured or confirm?"}
    D -->|measured| E["Hooks stream real readings<br/>update...() functions fold them in"]
    D -->|confirm| F["App plays/shows something<br/>user answers Yes / No"]
    E --> G{"...Passed() true?"}
    G -->|yes| H["setResult(id, 'passed')"]
    G -->|no| I["Keep waiting / user can mark failed"]
    F --> J["setResult(id, 'confirmed' or 'failed')"]
    H --> K["testStore saves to AppStorage"]
    J --> K
    K --> A
```

`TestRunner.tsx` maps each `TestId` to its component:

```ts
const COMPONENTS: Record<TestId, React.ComponentType<{ onClose: () => void }>> = {
  touch: TouchTest,
  colour: ColourTest,
  ...
  charging: ChargingTest,
};
```

Because the type is `Record<TestId, ...>`, TypeScript will **refuse to compile** if someone adds a new test id and forgets its component.

### Where each group of tests lives

| File | Tests |
|---|---|
| `tests/ScreenTests.tsx` | Touch, Colour, Dead pixel |
| `tests/OutputTests.tsx` | Speaker, Earpiece, Vibration, Flashlight |
| `tests/InputTests.tsx` | Proximity, Accelerometer, Gyroscope, Microphone |
| `tests/MoreTests.tsx` | Multi-touch, Light sensor, Compass, Barometer, Step counter, Charging |
| `tests/TestFrame.tsx` | Shared layout and the pass/fail buttons |

If a phone lacks the hardware (for example no barometer), the test shows an "unsupported" screen instead of pretending.

---

## 16. Tools (compass, leveler, camera ruler, and more)

21 tools, listed in `screens/tools/toolList.ts` and opened by `ToolRunner.tsx` in a full-screen modal.

| Tool | Uses | Notes |
|---|---|---|
| Compass | accelerometer + magnetometer | Magnetic north (not true north), shows field strength and Android's accuracy report |
| Leveler | accelerometer | Flat or upright mode. "Set zero" waits 2 seconds so your finger press does not tilt it |
| Camera measure | back camera + camera facts | Shows live preview; you drag two markers. Uses the camera's focal length and sensor size with a distance you type, or a floor-distance method |
| Slope / angle meter | accelerometer | Angle, percent grade |
| Light meter | light sensor | Many cheap phones have a tiny-range sensor; the tool warns about that |
| Sound meter | microphone | dBFS, not calibrated dB |
| Metal detector | magnetometer | Compares to a 25-sample baseline and detects a jump of 5 µT or more |
| G-force meter | accelerometer | Reads close to 1 g at rest; often a few percent off |
| Pedometer | step counter | Needs the Activity Recognition permission |
| Rotation meter | gyroscope | Shows "no gyroscope" if absent |
| Steadiness meter | gyroscope | Shows "no gyroscope" if absent |
| Barometer | pressure sensor | Pressure + trend; "no barometer" if absent |
| Altimeter | pressure sensor | Relative height and floors; you can enter sea-level pressure |
| Morse code | speaker, flashlight, vibration motor (only while you play) | Translate, play, send by hand, learn, look up codes. See 16.1 |

### Camera measure: the maths in one function

`src/core/tools.ts` (the idea): the size of something in the photo grows with the **real distance**. With the camera's focal length `f` (mm), the sensor size and the typed distance, the real length is found with similar triangles:

```
real length = (pixels measured ÷ pixels across the sensor) × sensor size × distance ÷ focal length
```

The real code does it in two small steps:

```ts
// 1. Focal length measured in preview pixels
focalPx = (focalLengthMm * previewWidthPx) / sensorShortSideMm;

// 2. Real length of what lies between your two markers
realLength = (pixelLength * distance) / focalPx;
```

`focalLengthPx` and `realLength` in `tools.ts` are exactly these. It assumes the object faces the camera squarely. The result is only as good as the distance you give it, and the app says it is an estimate. (On the test phone, markers set for 100 cm gave 38.9 cm for a 157 dp gap. That matched a hand calculation, but it has **not** been checked against a real object.)

**Camera permission and privacy:** the native preview view `CameraPreviewView.kt` opens the camera **only while the tool is open**, and releases it when you leave. It **does not save, record or send** anything. Status goes back to JS as an `onStatus` event: `started`, `permissionRequired` or `failed`.

### 16.1 The Morse code tool

Morse code writes letters as short signals (**dot**) and long signals (**dash**). This tool lives in `src/screens/tools/morse/` and is opened from Tools → *Morse code* (or from the side menu). It has four sub-tabs.

| Sub-tab | File | What it does |
|---|---|---|
| **Translate** | `TranslatePanel.tsx` | Text → Morse and Morse → Text as you type. Paste, Clear, Sample, Swap direction, Copy, Share. A "Play it" card plays the result. |
| **Send** | `SendPanel.tsx` | A big press-and-hold key. The phone makes a tone (or torch, or buzz) while you hold, and decodes your timing into letters. |
| **Learn** | `LearnPanel.tsx` | 7 levels, Normal / Silent / Listening modes, a direction, answers by typing, choosing or keying with buttons. A session is 10 questions; finished sessions are saved to History. |
| **Codes** | `ReferencePanel.tsx` | The Morse table and Q-codes, each with a Play button, and a search box (you can search `-.-` or `K` or "frequency"). |

`MorseTool.tsx` is the frame that holds the four tabs. `MorseControls.tsx` has the shared pieces (output chips, speed and pitch steppers, the Play / Pause / Stop bar).

#### How the files fit together

```mermaid
flowchart LR
    UI["Panels (Translate, Send, Learn, Codes)"] --> HOOK["useMorsePlayer hook"]
    UI --> CORE["core/morse.ts<br/>core/qcodes.ts<br/>core/morseLearn.ts"]
    HOOK --> STORE["morseStore<br/>(speed, pitch, outputs, learn settings, history)"]
    HOOK --> WRAP["native/morsePlayer.ts<br/>(never throws)"]
    WRAP --> SPEC["NativeMorsePlayer.ts<br/>(codegen spec)"]
    SPEC --> KT["MorsePlayerModule.kt"]
    KT --> SND["AudioTrack (sound)"]
    KT --> VIB["Vibrator (waveform)"]
    KT --> TOR["Torch thread"]
    STORE --> PREF["appStorage<br/>key andriodcheck-morse"]
```

#### One table, no copies

`core/morse.ts` has a single `MORSE_TABLE`: A–Z, 0–9 and 19 punctuation marks (`. , : ? ' - / ( ) " = + @ ; ! & _ $`). Encoding, decoding, the Codes list and the Learn quiz all read this one table. No letter is typed twice anywhere.

```ts
encodeText('SOS')   // { morse: '... --- ...', skipped: [], empty: false }
decodeMorse('... --- ...')   // { text: 'SOS', invalid: [], empty: false }
```

Rules the code follows:
- Upper and lower case are the same. Letters are separated by one space; words by ` / `.
- A character with no Morse code (for example `~` or an emoji) is **skipped and listed** to the user. If nothing can be converted it says so.
- When decoding, a word break is `/`, `|`, a new line, or 3 or more spaces. Look-alike symbols (`· • ∙ – — −`) are accepted as dot or dash. A group that is not a real code becomes `?` and is listed as invalid.

#### Timing (the international rule)

| Part | Length in "units" |
|---|---|
| dot | 1 |
| dash | 3 |
| gap between dots/dashes inside a letter | 1 |
| gap between letters | 3 |
| gap between words | 7 |

One unit lasts `1200 ÷ wpm` milliseconds (the PARIS standard). At the default 15 wpm that is **80 ms**. Speed can be 5–40 wpm. `toTimeline` turns the Morse text into a list of on/off lengths, and `timelineToMs` multiplies it by the unit. SOS at 15 wpm becomes:

```
[80, 80, 80, 80, 80, 240, 240, 80, 240, 80, 240, 240, 80, 80, 80, 80, 80]
 on  off on  off on  gap   dash gap dash gap dash gap  dot ...
```

(Even positions are "on", odd positions are "off". A test checks exactly this list.) The longest message that can be played is 5 minutes (300,000 ms).

#### Playing: why there is a Kotlin module

JavaScript timers are not exact enough for Morse, so JS sends **one list of lengths** to Kotlin, and Kotlin does the timing:

```mermaid
sequenceDiagram
    participant U as You
    participant P as Translate panel
    participant H as useMorsePlayer
    participant N as MorsePlayerModule.kt
    U->>P: types SOS, presses Play
    P->>H: play("... --- ...")
    H->>N: play(segmentsMs, pitchHz, sound, vibrate, flash)
    N->>N: builds one audio buffer and one vibration waveform, starts a torch thread
    N-->>H: event "segment" (index) as each piece starts
    N-->>H: event "done" at the end
    H-->>P: status idle, progress bar moves
```

- **Sound:** one pre-rendered mono `AudioTrack` (22,050 Hz) with a 5 ms fade at each edge so there are no clicks.
- **Vibration:** one `VibrationEffect.createWaveform` with the same lengths.
- **Torch:** a thread that switches the torch at absolute times from `SystemClock.elapsedRealtime`, so small delays do not add up.
- **Pause** stops the output and remembers the position; **Resume** restarts from the next tone (`resumeIndex`). Changing the speed or pitch while playing carries on from the current symbol at the new speed.
- Playback is stopped when the app goes to the background (`onHostPause`) and when you leave the screen.
- If a phone cannot do an output (for example no flashlight), the tool says so ("This phone has no flashlight") and plays the rest. At least one output always stays on.

The hand key uses `keyDown` (loops a pure tone, vibrates, torch on) and `keyUp`. The press length is measured in JS with `Date.now()`: shorter than 2 units is a dot, longer is a dash; a gap of 3 units ends the letter and a gap of 5 or more units adds a word space.

#### What is saved

`morseStore.ts` is a fourth zustand store (key `andriodcheck-morse`): speed, pitch, which outputs are on, the Learn settings and up to 50 finished Learn sessions (`{ at, level, mode, direction, answer, correct, total }`). Loaded data is cleaned by `sanitizePrefs`, like the other stores. It is the third entry in the same SharedPreferences file (see Part 17).

#### Honest notes
- The **Q-code list is a curated subset of 33 codes**. QRA and QRG–QRS wording follows the reference screenshot; the others were written from general amateur-radio knowledge. It is not the full ITU list.
- Sound, torch and vibration were confirmed by ear and eye on one phone (Redmi A5 / POCO C71). The torch and speaker can differ by a few hundredths of a second.
- No new permission is needed. Clipboard text is only read when you press **Paste**. Nothing is sent anywhere.

### How a tool is picked by the menu or by the list

`ToolRunner.tsx` receives a `ToolId` and renders one of the tools inside `ToolFrame` (common title/back button). `isToolId()` guards against unknown ids.

---

## 17. Saving data: the "database" of this app

### 17.1 What is stored

There is **no SQL database**. Android's `SharedPreferences` file `andriodcheck_store` holds **sixteen** key-value entries (eleven for the tools and five for Alfred, listed in section 22):

| "Table" (storage key) | Saved by | What it holds |
|---|---|---|
| `andriodcheck-settings` | `settingsStore.ts` | `themeMode`, `designCapacityMah`, `unitSystem`, `refreshMs`, `temperatureUnit` |
| `andriodcheck-tests` | `testStore.ts` | `results`: for each test id → `{ outcome, detail, at }` |
| `andriodcheck-morse` | `morseStore.ts` | `wpm`, `toneHz`, `sound`, `vibrate`, `flash`, `learn` settings, `history` (max 50 practice rounds: time, level, mode, direction, answer type, correct/total; the text you type is not saved) |
| `andriodcheck-health` | `healthStore.ts` | `snapshots`: the newest 200 health snapshots (see [Part 12.2](#122-device-health-history)) |
| `andriodcheck-charging` | `chargingStore.ts` | `monitoring` (default `false`), `sessions` (the newest 100 charging sessions), `active` (the running session, saved only while monitoring is on); see [Part 12.3](#123-charging-analyzer) |
| `andriodcheck-storage` | `storageStore.ts` | `snapshots`: the newest 100 storage snapshots (see [Part 12.4](#124-storage-analyzer)) |
| `andriodcheck-network` | `networkStore.ts` | `snapshots`: the newest 100 network snapshots (see [Part 12.5](#125-network-analyzer)) |
| `andriodcheck-bluetooth` | `bluetoothStore.ts` | `snapshots`: the newest 100 Bluetooth diagnostic results (adapter state, capability results, check results), never device names, addresses or scan results (see [Part 12.7](#127-bluetooth-analyzer)) |
| `andriodcheck-nfc` | `nfcStore.ts` | `snapshots`: the newest 100 NFC diagnostic results (NFC state, capability results, check results), never tag identifiers, technologies, names or content (see [Part 12.8](#128-nfc-analyzer)) |
| `andriodcheck-usb` | `usbStore.ts` | `snapshots`: the newest 100 USB diagnostic results (capability flags, attached-device count, device categories, check results), never vendor or product ids, serial numbers, names or contents (see [Part 12.9](#129-usb-and-otg-analyzer)) |
| `andriodcheck-gps` | `gpsStore.ts` | `snapshots`: the newest 100 GPS diagnostic results, measurements only, never coordinates (see [Part 12.6](#126-gps-and-gnss-analyzer)) |

Each is stored as one JSON text. There are no relations, joins or foreign keys, because there is nothing to join.

```mermaid
erDiagram
    SHARED_PREFERENCES_FILE ||--|| SETTINGS_ENTRY : "key andriodcheck-settings"
    SHARED_PREFERENCES_FILE ||--|| TESTS_ENTRY : "key andriodcheck-tests"
    SHARED_PREFERENCES_FILE ||--|| MORSE_ENTRY : "key andriodcheck-morse"
    SHARED_PREFERENCES_FILE ||--|| HEALTH_ENTRY : "key andriodcheck-health"
    SETTINGS_ENTRY {
        string themeMode
        number designCapacityMah
        string unitSystem
        number refreshMs
        string temperatureUnit
    }
    TESTS_ENTRY {
        object results
    }
    MORSE_ENTRY {
        number wpm
        number toneHz
        boolean sound
        boolean vibrate
        boolean flash
        object learn
        array history
    }
    HEALTH_ENTRY {
        array snapshots
    }
    HEALTH_ENTRY ||--o{ HEALTH_SNAPSHOT : "newest 200"
    HEALTH_SNAPSHOT {
        number at
        string source
        number batteryPercent
        number batteryTempC
        number ramAvailablePercent
        number storageUsedPercent
        string thermal
        object diagnosis
        object na
    }
    TESTS_ENTRY ||--o{ TEST_RESULT : "one per test id (max 17)"
    TEST_RESULT {
        string outcome
        string detail
        number at
    }
```

*(This diagram is a picture of the saved JSON, not of SQL tables. `TEST_RESULT` is a part inside the `results` object.)*

The **menu** state (`menuStore`) is **not saved** at all.

### 17.2 How saving works

```mermaid
flowchart LR
    U["You change a setting"] --> Z["settingsStore.set(...)"]
    Z --> P["zustand persist middleware"]
    P --> AS["appStorage.setItem (JS wrapper, never throws)"]
    AS --> NAT["AppStorageModule.setItem (Kotlin)"]
    NAT --> SP["SharedPreferences file"]
    SP -. "next app start" .-> NAT2["getItem (synchronous)"]
    NAT2 --> P2["sanitizeSettings(...) cleans it"]
    P2 --> Z
```

Real code, `settingsStore.ts`:

```ts
export const useSettingsStore = create<SettingsState>()(
  persist(
    set => ({
      ...DEFAULT_SETTINGS,
      setThemeMode: themeMode => set({ themeMode }),
      ...
    }),
    {
      name: 'andriodcheck-settings',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ themeMode: s.themeMode, ... }),   // save only data, not functions
      merge: (persisted, current) => ({ ...current, ...sanitizeSettings(persisted) }),
    },
  ),
);
```

- `persist` = automatically save every change.
- `partialize` = choose what to save (only the data fields).
- `merge` + `sanitizeSettings` = when loading, **check every field**. If the file was corrupted or edited, bad values are replaced with defaults.

```ts
themeMode: r.themeMode === 'light' || r.themeMode === 'dark' || r.themeMode === 'system'
  ? r.themeMode : d.themeMode,
```

`testStore.ts` does the same thing for test results with `sanitizeResults`, `morseStore.ts` with `sanitizePrefs`, `healthStore.ts` with `sanitizeHealth` (record by record), `chargingStore.ts` with `sanitizeSessions` (session by session), and `storageStore.ts` with `sanitizeStorageHistory` (record by record).

`appStorage.ts` wraps every native call in `try/catch`, so a storage failure can never crash the app:

```ts
getItem: (key) => { try { return NativeAppStorage.getItem(key); } catch { return null; } },
```

**Privacy facts:** the file is private to the app, **not backed up** (`allowBackup="false"`, and the data-extraction rules exclude shared preferences from cloud backup and phone-to-phone transfer), removed on uninstall or "Clear data", and nothing is ever sent anywhere. Which button erases what: *Reset settings and results* (Settings) erases settings and hardware-test results; *Clear history* in the Morse Learn tab erases the Morse practice results; *Clear history* in Health history erases the snapshots; *Clear charging history* (Charging analyzer or Settings) erases the charging sessions; *Clear storage history* (Storage analyzer or Settings) erases the storage snapshots; *Clear network history* (Network analyzer or Settings) erases the network snapshots; *Clear GPS history* (GPS analyzer or Settings) erases the GPS results. Each leaves the others alone.

---

## 18. Permissions, privacy and dependencies

### 18.1 Permissions (from `AndroidManifest.xml`)

| Permission | Why |
|---|---|
| `POST_NOTIFICATIONS` | Android 13+: show Alfred's reminder notifications. Asked only when a reminder is saved. |
| `RECEIVE_BOOT_COMPLETED` | Put Alfred's saved reminders back after the phone restarts or the app is updated. |
| `ACCESS_NETWORK_STATE` | Know what kind of connection is active (reads state only). |
| `ACCESS_WIFI_STATE` | Wi-Fi link details (speed, frequency). |
| `INTERNET` | **Only** for the Network analyzer tests the user starts and confirms (DNS lookup, latency, speed test). Added in Phase L; before it the release app had no internet permission. No test starts by itself and nothing uses it in the background. |
| `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` | (1) So Android lets the app read the Wi-Fi name when you tap Show. (3) On Android 11 and older only, for the Bluetooth scan (Android requires it there). (2) For the GPS and GNSS analyzer: precise location is required for GNSS satellite data, asked only when you tap Start, with an explanation first. Foreground only; **no background location permission exists**. Latitude and longitude are never read by the app. No permission was added in Phase M (these two were already declared). |
| `BLUETOOTH_CONNECT` (Android 12+) | Bluetooth analyzer: reading the paired-device list. Runtime ("Nearby devices"), asked only when you tap Show paired devices, after an explanation. |
| `BLUETOOTH_SCAN` with `neverForLocation` (Android 12+) | Bluetooth analyzer: the optional nearby BLE scan. Runtime ("Nearby devices"), asked only when you tap Start scan, after an explanation. `neverForLocation` declares that the scan is not used to find your location, so **no location permission is needed on Android 12 and newer**. |
| `BLUETOOTH`, `BLUETOOTH_ADMIN` (`maxSdkVersion=30`) | Android 11 and older only: the old install-time Bluetooth permissions. On those versions a scan also needs the location permission above, asked only when you tap Start scan. |
| `NFC` | NFC analyzer: using NFC reader mode for the optional tag scan. A *normal* permission, granted at install, so there is **no prompt**. No location, Bluetooth, storage, internet or background permission is used for NFC. The manifest also declares `uses-feature android.hardware.nfc required="false"` so the app still installs on phones without NFC. |
| *(none for USB)* | USB analyzer: listing attached devices and listening for plug / unplug needs **no permission**. The manifest declares `uses-feature android.hardware.usb.host` and `android.hardware.usb.accessory` with `required="false"` so the app still installs on phones without them. Android's own per-device USB access dialog appears only if the user taps Check access for one chosen device. No storage, location, Bluetooth, NFC, internet or background permission is used for USB. |
| `ACTIVITY_RECOGNITION` | The step counter sensor (runtime permission). |
| `VIBRATE` | The vibration test and Morse vibration. |
| `CAMERA` | Camera measure tool (runtime permission). |
| `RECORD_AUDIO` | Microphone test and sound meter (runtime). Audio is reduced to a loudness number in memory. |

- **INTERNET** is now in the main manifest for the Network analyzer tests (see above). The debug build also had it before, for the development server. No location, nearby-device or background permission was added.
- Bluetooth hardware and Low Energy are declared `required="false"`, so a phone without Bluetooth can still install the app. No background Bluetooth permission and no location permission for Bluetooth on Android 12+ were added.
- Camera features are marked `required="false"`, so phones without a camera can still install the app.

### 18.2 What the app deliberately avoids

No IMEI, serial number, phone number, advertising id or account info. No network use except the Network analyzer tests the user starts. No analytics. No public-IP lookup. Health history adds **no permission and no background work**: it only stores numbers the app already reads, only while the app is open.

### 18.3 Dependencies (from `package.json`)

| Package | Why it is used |
|---|---|
| `react`, `react-native` | The UI framework. |
| `@react-navigation/native`, `bottom-tabs`, `native-stack` | Tabs and the Sensors list → detail stack. |
| `react-native-screens`, `react-native-safe-area-context` | Needed by React Navigation (native screens; keeping content out of notches). |
| `react-native-svg` | Draws the ring gauge, charts, compass dial and signal bars. |
| `zustand` | Tiny state library for the stores. |
| `@react-native/new-app-screen` | Comes from the project template. |
| *dev:* `typescript`, `eslint`, `prettier`, `jest`, `react-test-renderer` | Type checking, code style, tests. |

Not used: Expo, Redux, any drawer library, any HTTP library, any database library.

---

## 19. How frontend, backend and database communicate

There is **no remote backend or database**. The "backend" is Kotlin code **inside the same app**, and the "database" is a small local file. The whole communication picture:

```mermaid
flowchart LR
    subgraph PHONE["Everything runs inside the phone"]
        FE["Frontend<br/>React Native screens (TypeScript)"]
        BR{{"TurboModule bridge<br/>(typed, generated by codegen)"}}
        BE["'Backend'<br/>Kotlin modules"]
        OS["Android system services<br/>sensors, battery, camera, /proc"]
        DB[("Local storage<br/>SharedPreferences file")]
        FE <--> BR
        BR <--> BE
        BE <--> OS
        BE <--> DB
    end
    NET["Internet / servers"]
    PHONE -. "only Network analyzer tests the user starts" .- NET
```

Three kinds of calls cross the bridge:

| Kind | JS side | Kotlin side | Example |
|---|---|---|---|
| **Ask and wait** (Promise) | `await getBatteryInfo()` | `promise.resolve(map)` | Battery, CPU, memory, network, display, cameras |
| **Instant answer** (synchronous) | `NativeAppStorage.getItem(key)` | returns a `String?` | Loading settings before the first screen |
| **Events** (Kotlin pushes to JS) | `onSensorEvent(cb)` | `emitDeviceEvent(...)` | Sensor stream, microphone level |

A fourth kind is the **native view** (`AndriodCameraPreview`): React draws it like a normal component, and it sends a `topStatus` event back.

### 19.1 Why "codegen" matters

```mermaid
flowchart LR
    SPEC["src/native/NativeBatteryInfo.ts<br/>(TypeScript spec)"] -->|"build step: codegen<br/>(package.json codegenConfig)"| GEN["Generated Kotlin base class<br/>NativeBatteryInfoSpec"]
    GEN --> IMPL["BatteryInfoModule.kt<br/>extends it"]
    SPEC --> JSUSE["batteryInfo.ts calls it"]
```

If the TypeScript spec and the Kotlin class disagree, the build fails. This is a safety net.

### 19.2 Error handling pattern, every time

1. Kotlin wraps the work in `try/catch`; failure → `promise.reject("E_...")`.
2. Optional values → `null` (never fake numbers).
3. Hooks catch errors and expose `error` text.
4. Screens show `Unavailable` + the reason, or the error.

---

## 20. Tests that check the code

Run with `npm test`. There are **68 test files with 1,579 tests**, all passing at the time of writing. The pure `core/` logic is where most tests are, because it can be tested without a phone.

| File | Checks |
|---|---|
| `readable.test.ts` | The value-or-reason box |
| `battery.test.ts`, `cpu.test.ts`, `memory.test.ts`, `network.test.ts`, `displayCamera.test.ts`, `format.test.ts`, `sensors.test.ts` | The maths and labels |
| `hwtests.test.ts`, `moreTests.test.ts` | Pass/fail rules of the 17 tests |
| `tools.test.ts` | 55 tests of tool maths (compass, tilt, camera ruler...) |
| `settings.test.ts`, `persistence.test.ts` | Cleaning bad saved data, saving/loading (settings, test results, Morse, health, charging and storage stores) |
| `guide.test.ts` | The kid guide content |
| `morse.test.ts`, `morseLearn.test.ts` | Morse table, encode/decode, timing, hand-key rules, search, Learn questions and answers |
| `morseScreens.test.tsx` | The Morse screens with the native player mocked: SOS plays the exact segment times, pause/resume/stop, speed change, hand key, a full Learn session and its history, Codes search |
| `menu.test.tsx` | Side menu: collapsed groups, one open at a time, intents |
| `screens.test.tsx` | Screens render (with native modules mocked) |
| `diagnosis.test.ts`, `fullDiagnosis.test.tsx` | The nine checks and their limits; the diagnosis screen, cancelling, and saving a finished run to the health history |
| `health.test.ts` | Snapshot building and validation, adding and the 200 limit, trends, chart segments, every smart-finding rule at, below and above its limit, diagnosis summaries, hostile input, history size |
| `useHealthSnapshot.test.tsx` | Taking snapshots, the 30-second rule, and automatic recording starting and stopping with focus and app state |
| `healthScreen.test.tsx` | The Health history screen, the chart drawing maths, clearing, automatic recording, and the modal |
| `dashboardHealth.test.tsx` | The Dashboard card and the side-menu route to Health history |
| `privacy.test.tsx` | The privacy text for Health history, Charging history, the Morse history, and no cloud upload |
| `nfcCore.test.ts`, `nfcHistoryInsights.test.ts`, `nfcScreen.test.tsx` | NFC readings (unsupported vs disabled), tag-event cleaning (no ids), the eight checks, history validation/dedupe/limit, insights, and the screen: no auto start, explanation first, start/stop, rapid start/stop, duplicate-session and stale-event guards, stops on leaving/background/unmount/time limit/NFC off, save and confirmed clear |
| `usbCore.test.ts`, `usbHistoryInsights.test.ts`, `usbScreen.test.tsx` | USB readings (host / accessory / OTG assessment never concluded from the host feature alone), device classification and composite devices, list cleaning (no serials), the eight checks, history validation / dedupe / limit, insights, and the screen: attach, detach, multiple devices, permission granted / denied / device gone / duplicate request, stale list and stale session guards, stop on blur / background / unmount, save and confirmed clear |
| `storage.test.ts` | Usage maths, the sources, the breakdown honesty rules, snapshot validation and the 100 limit, chart points, every insight rule at its limits |
| `useStorageInfo.test.tsx` | Reading once, no polling, snapshots and the 30 s rule, automatic recording starting and stopping with focus and app state, cleanup |
| `storageScreen.test.tsx` | The Storage analyzer screen (all states, light, dark, binary units, clear with confirm), the Tools entry, the Dashboard card and the Settings control |
| `charging.test.ts` | Charging readings: status and source wording, voltage/current/power availability, speed and time-to-full limits, temperature trend and warnings |
| `chargingSession.test.ts` | The session engine (start, stop, full, pauses, long gaps, backwards clock, restart recovery), history limit, loading corrupted sessions, the insight rules, chart gaps |
| `useChargingTracker.test.tsx` | Polling and lifecycle: monitoring off saves nothing, on saves one session, focus and background stop the timer, cleanup, restart recovery |
| `chargingScreen.test.tsx` | The Charging analyzer screen (light, dark, °F, unavailable states, history, confirm-to-clear, switch), the Tools entry, the Dashboard card and the Settings control |

Real example of why tests help: the compass test originally let a **flat** phone pass in "upright" mode. A test found that, and `tiltFromAccel` now returns `null` in that case.

**What tests cannot prove:** the unit tests do not run real hardware. Several things were checked **only on one phone** (a Redmi A5 / POCO C71) and some were **never exercised**: the multi-touch test, the light-sensor test passing, walking with the step counter, the microphone-based Sound meter, the gyroscope code, and an Android 8 (API 26) device.

---

## 21. How the app is built and released

1. **Develop:** `npm start` (Metro bundler) + `npm run android`.
2. **Check:** `npx tsc --noEmit` (types), `npm run lint`, `npm test`.
3. **Release build:** in `android/` run `gradlew assembleRelease`.
   - Signed with a private keystore (`androidcheck-release.jks`); the passwords live only in the user's own Gradle properties file, never inside the project.
   - **R8** shrinks and obfuscates the code (with keep rules for our own Kotlin classes and for the TurboModule classes), and `shrinkResources` removes unused resources.
   - **arm64-v8a only**, to keep the file small.
4. **Result:** `AndriodCheck-1.0-arm64.apk` (about 20 MB) with a `.sha256` checksum file.

**Losing the keystore means you can never publish an update that installs over this app. Keep it backed up and private.**

---

## 22. Alfred, the built-in assistant

Alfred is a local voice and chat assistant inside AndriodCheck. It is opened from the top row of the left menu or the "Alfred, your assistant" card on the Dashboard. It is **not** a seventh tab: it is a full-screen layer (`AlfredModal`, mounted in `RootNavigator` beside `SideMenu`).

### 22.1 How a message flows

1. You type, or tap the microphone. Recognised speech is put in the message box so you can edit it before sending (setting "Send spoken text straight away" skips that).
2. `useAlfred` passes the text to the engine in `src/core/alfred/engine.ts` (`createAlfred(deps)`). The engine is plain TypeScript with injected dependencies, so it is tested without a phone.
3. `text.ts` normalises the text (case, punctuation, small speech errors). `intents.ts` holds an ordered table of intent matchers; the engine runs the handler for the first match. Ambiguous or dangerous actions are never run silently: deletes always ask for confirmation, and unclear requests get a question back.
4. Handlers call phone features through `AlfredDeps` (built in `src/hooks/alfredRuntime.ts`): torch, battery, device info, navigation, tasks, notes, reminders.
5. The reply is saved to the chat and, if voice answers are on, spoken.

Anything the engine does not understand gets the fixed fallback sentence. Alfred is not a general chatbot and never claims to use the internet.

### 22.2 Native modules

| Module | What it does |
|---|---|
| `AlfredVoice` | Android `SpeechRecognizer` (only after you tap the mic; stops on Stop, when you leave Alfred, in the background, or on destroy) and `TextToSpeech` (rate, volume, stop). Reports availability and errors honestly. |
| `AlfredReminders` | `AlarmManager.setAndAllowWhileIdle` (inexact alarms, no exact-alarm permission) plus a notification channel. Reminders are mirrored in a private preferences file so `AlfredBootReceiver` can restore them after a reboot. |
| `HardwareTest` (extended) | The existing torch code, now with `setTorchHold` (keep the torch on while the app is in the background) and `getTorchState` (the real state from Android's torch callback). |

### 22.3 Saved data

Five new keys, all validated when loaded (bad records are dropped, never crash): `andriodcheck-alfred-settings`, `-chat` (newest 200 messages only), `-tasks`, `-notes`, `-reminders`. The chat limit never removes tasks, notes or reminders. No audio is stored.

### 22.4 Reminders honestly

Reminders use inexact alarms, so Android may deliver them a little late and delivery is not guaranteed (battery saver, notifications switched off, force-stop). If you force-stop the app, reminders are put back the next time it opens. If notification permission is refused, the reminder is still saved and Alfred says Android may not show it.

### 22.5 Privacy

There is no cloud AI, account or server. Android's speech recognition service (for example Google's) may send speech to its own servers according to its own settings, so voice input is **not necessarily offline**. The Privacy screen says this.

### 22.6 Tests

`alfredDateTime`, `alfredIntents`, `alfredEngine`, `alfredStores`, `alfredManagers`, `alfredService`, `alfredRuntime`, `alfredVoice` and `alfredScreen` test files cover intents, ambiguity, dates, tasks, notes, reminders, permission refusal, corrupt data, the chat limit, voice and speech states, navigation and the screens.

---

## 22b. UI redesign, responsive layout and data integrity (Alfred)

**Design system.** `src/theme/tokens.ts` (spacing, radius, typography, icon sizes, `TOUCH = 48`, elevation) and `src/theme/colors.ts` (light/dark palettes, now with info/success/warning/danger containers, overlay and shadow). Screens read colours only from `useTheme()`, so System/Light/Dark switch instantly.

**Responsive.** `src/theme/responsive.ts` classifies the *window* (not the device): compact < 600 dp, medium 600-839, expanded >= 840, plus landscape, font scale and a column count. Shared pieces live in `src/components/layout.tsx` (ResponsiveContainer, ResponsiveGrid, AdaptiveCard, ResponsiveHeader, TabletSplitView, EmptyState, LoadingState, ErrorState, ActionButton), `ConfirmationDialog.tsx` and `FormField.tsx`. On medium/expanded windows the six tabs become a left navigation rail (`navigation/responsiveNavigation.ts`); Alfred's chat gets a side panel, and tasks and notes become list + editor. Form drafts are kept in the screen, so rotating or resizing never loses typed text.

**Alfred screens.** Home (greeting, status, voice, quick commands, summaries), Chat (message kinds, typing indicator, voice states, waveform), Routine (filters All/Today/Upcoming/Overdue/Completed), Notes, Reminders (Upcoming / Past / Completed groups, snooze, reschedule, cancel, notification status). `core/alfred/uiModel.ts` holds the pure rules behind them.

**ACID.** All writes go through the repository in `core/alfred/service.ts`:
- *Atomicity*: one change builds the next state on a copy; all three lists (tasks, notes, reminders) are committed as one unit through a journal (`andriodcheck-alfred-journal`), rolled forward on the next start if the app died halfway.
- *Consistency*: `checkConsistency` refuses a change that would break a rule (nothing is written); relationships are repaired on start (orphan reminders are cancelled, never deleted).
- *Isolation*: a queue per lane (routine, notes) runs one change at a time; a failed change never blocks the next. A client id makes a double tap create one record.
- *Durability*: data is read back after the commit; unreadable files are quarantined to `<key>.corrupt`, dropped records go to `andriodcheck-alfred-quarantine`, never silently replaced with empties. Reminders store is persist version 2 and writes a `.v1-backup` before migrating.

**Reminders.** Status model pending -> scheduled | failed -> fired / completed / cancelled. The reminder is saved first (outbox), then the Android alarm is requested, then the result is recorded. Android alarms are *not* part of the storage transaction, so `reconcile()` on each start re-sets lost future alarms (quietly, no permission prompt), cancels unwanted ones, and uses the native fired-log to mark reminders that really fired. Rescheduling reuses the id (same PendingIntent identity), so there is never a duplicate alarm. Boot, time-zone and clock changes re-arm alarms. Inexact alarms only.

## 22c. UI polish: one consistent look everywhere

After the redesign, the whole app was given one set of visual rules, so every screen looks like the same product. The rules live in a few shared files and the screens use them instead of their own numbers.

**The rules (`src/theme/tokens.ts`)**
- **Spacing:** one scale, 4 / 8 / 12 / 16 / 20 / 24 / 32 dp (`spacing.xs` ... `spacing.xxl`).
- **Corners:** cards 16 dp (`radius.lg`), controls such as inputs, buttons and inner cards 12 dp (`radius.md`), small tags 8 dp.
- **Borders:** `borderWidth.thin` = 1 dp for every card, input and chip; `borderWidth.selected` = 2 dp for a chosen control; `borderWidth.divider` = the thinnest line, for list dividers only. Before, many borders were Android's thinnest-possible line and looked uneven between screens.
- **Text:** every style has a line height (`display`, `title`, `heading`, `body`, `label`). `typography.value` uses equal-width digits so columns of numbers line up.
- **Shared boxes:** `cardBox` (the card look) and `inputBox` (the 48 dp input look).
- **Side margin:** `screenMargin(width)` in `src/theme/responsive.ts` gives 16 dp on a small phone, 20 on a larger phone (400 dp and up), 24 on a medium window, 32 on a wide one. `Screen` applies it once; Alfred's panels use the `useScreenMargin()` hook so they line up with the other screens.

**The shared parts that carry the rules**
- `Button` (`src/components/Button.tsx`): one 48 dp button with four looks (filled, tonal, outlined, destructive) and a loading state that keeps its size. Alfred's `ActionButton` now uses it.
- `inputStyle(theme, error)` (`src/components/FormField.tsx`): the one text-input look. Alfred's forms and search, the Battery, Morse, step-length and Camera-measure inputs all use it.
- `InfoCard` and `AdaptiveCard`: both draw the standard card. `InfoCard flush` is for cards made of list rows (Tests, Tools), so the top and bottom spacing match.
- `Segmented`, `SubTabs` and the Morse pills are 48 dp tall; the Network SHOW and HIDE buttons keep their look but have a bigger tap area.

**Found by looking at the phone and fixed**
- The Alfred keyboard covered the message box and Send button. Alfred now reads where the keyboard really starts (`useKeyboardPad` in `AlfredScreen.tsx`) and pads only the part still covered, whether or not Android also shrinks the window.
- "Done" chat bubbles and the overdue task card had a thick curved left stripe; they now have a plain 1 dp outline in their status colour.
- The quick-action chips were clipped at the top; the Tests and Tools lists had uneven top and bottom spacing; tool screens let the gesture bar cover the last text lines (they now leave room at the bottom).
- A phone in landscape is wide but only about 360 dp tall, so the six-item navigation rail ran off the bottom. The rail is now used only when the window is at least 480 dp tall (`RAIL_MIN_HEIGHT` in `responsiveNavigation.ts`); a landscape phone keeps the bottom bar.
- The side menu's Alfred row looked selected next to the real current screen; it now has a neutral tint.
- Alfred Settings used a different margin and a system pop-up; it now uses the shared margin and the same confirmation dialog as the other Alfred screens.

**Tests.** `__tests__/designConsistency.test.tsx` checks the spacing scale, radii, borders, line heights, matching light and dark palette names, the input style, the margin at each width, and that buttons and selectors are 48 dp. `uiModelResponsive.test.ts` also covers the rail-versus-bottom-bar choice for a landscape phone.

**What was checked on a real phone (Redmi A5, portrait unless noted):** Dashboard, Hardware (CPU, Battery, Memory, Network, Display, Camera), Sensors, Tests, Tools (menu and Leveler), Settings, About, Privacy, Health history, the side menu, and Alfred (Home, Chat, Routine, Notes, Settings, the keyboard and a dialog). Dark theme was seen on Tests and Alfred Chat; landscape on the Dashboard. **Not checked on a screen:** tablets, foldables, split-screen, most individual tools, the hardware tests and Full diagnosis while running, and dark theme or landscape on most screens.

**Known leftovers.** The history-clearing and reset confirmations in the Settings tab, Health history and the Bluetooth tool still use Android's system dialog, so they look different from Alfred's. The Hardware, Sensors, Tests, Tools, Settings, About, Privacy and Diagnosis screens have only the centred column and margins on wide windows, not their own tablet layouts.

## 22d. Alfred "Sky Blue Wave": offline voice assistant

This section describes the offline voice upgrade of Alfred. Nothing was rebuilt: it extends the existing Alfred, its stores and its engine.

### Rules it follows
- **Offline only.** No cloud AI, no online API, no backend, no analytics. Audio is never sent or saved by the app.
- **The microphone starts only when the user taps the mic button.** No wake word, no background service, no secret listening. It stops on Stop, Cancel, a result, an error, the app going to the background, closing Alfred and unmounting.
- **Honest about limits.** Offline recognition is never claimed to work unless Android reports it. On the test phone (Redmi A5 / POCO C71, Android 15) Android reports **no on-device recognizer**, so voice input is off there and typing works.

### Offline speech recognition
File: `android/app/src/main/java/com/pranay/androidcheck/alfred/AlfredVoiceModule.kt`
- Uses `SpeechRecognizer.createOnDeviceSpeechRecognizer` (Android 13+) and only when `isOnDeviceRecognitionAvailable()` is true, with `EXTRA_PREFER_OFFLINE`.
- It **never** falls back to the default recognizer (that one may use a server). If no on-device recognizer exists, `startListening` answers `offlineUnavailable`.
- `getStatus()` gained `offlineReady`. `onRmsChanged` now emits a throttled `rms` event (level 0..1, about 16 per second) so the wave can follow the real microphone.
- Text to speech: `getVoices()` lists installed voices that need no network, `setVoice(name)` selects one, and `initSpeech` reports `offlineVoice` (whether the current voice works offline). It prefers an installed voice when the default one needs a network.
- Codegen spec: `src/native/NativeAlfredVoice.ts`. Typed wrapper: `src/native/alfredVoice.ts`.

If offline recognition is missing the app shows **"Offline speech recognition is unavailable"**, explains that the offline language pack may be missing, and keeps typed chat and all local commands working (`src/hooks/useAlfredVoice.ts`: `OFFLINE_UNAVAILABLE_TITLE` / `_BODY`). Recognizer errors about language or network are rewritten to point at the missing offline pack.

### The Voice screen
Files: `src/screens/alfred/VoicePanel.tsx`, `SkyWave.tsx`, `waveModel.ts`. It is a new **Voice** tab in Alfred (`AlfredSection` gained `'voice'`).
- Top: name, status, offline badge, Back and Close. Centre: the wave. Bottom: "You said", Alfred's answer, and the buttons mute/unmute, repeat, mic, stop, and type instead.
- Safe areas are respected. On wide landscape windows the wave and the text/buttons sit side by side.
- While this screen is open, recognised words are sent straight away and answers are spoken (unless muted). This is a flag, `setVoiceMode`, in `src/hooks/useAlfred.ts`.
- Theme: new palette fields in `src/theme/colors.ts` (`wave`, `waveAlt`, `waveHighlight`, `waveBg`, `waveSurface`, `waveMuted`, `waveText`). Dark uses `#38BDF8`, `#0EA5E9`, `#7DD3FC`, `#07111F`, `#0B1B2B`, `#9CB5C9`. Light uses softer matching sky-blue values.

### The wave
- `waveModel.ts` is pure: it maps the state and the real mic level to amplitude, speed, pulse and tone. States: idle (calm), listening, processing (pulse), speaking, error (subtle warning colour), cancelled (returns to idle look).
- Listening reacts to a **real** level only when one has arrived. Without one it is marked decorative. Speaking has no audio-level feed from text to speech, so it follows the speaking state and is decorative. Nothing fakes microphone activity.
- `SkyWave.tsx` draws three sine layers once with react-native-svg and animates them with the native driver. The loop is stopped when the state needs no motion, and "remove animations" makes it completely still. The size comes from the measured area so it cannot clip.

### Ways to open Alfred
Files: `AlfredTileService.kt`, `res/xml/shortcuts.xml`, `res/drawable/ic_alfred_tile.xml`, `AndroidManifest.xml`, `src/core/alfred/activation.ts`, `src/hooks/useAlfredLink.ts`.
- **Quick Settings tile "Alfred"** and **app-icon shortcut "Talk to Alfred"**. Both open `androidcheck://alfred`. JavaScript opens the Voice screen and never starts the microphone. A locked phone asks for the unlock first.
- **In-app:** Dashboard "Open Alfred", the side menu, and the Voice tab.
- **Not available:** a lock-screen shortcut (no API for ordinary apps) and the **physical power button**. Android reserves the power button for the system. The only route would be to become the default assistant app, which this app does not do. It uses no root, no Accessibility Service, no Device Owner and no hidden service, and it does not change any power-button setting. The list is shown in Alfred settings under "Ways to open Alfred".
- No permission was added. The tile service uses Android's own binding permission.

### New commands (engine)
Files: `src/core/alfred/intents.ts`, `engine.ts`, `src/hooks/alfredRuntime.ts`.
- **Tasks by voice:** "add a meeting tomorrow at 10 AM" (a date or time must be said), plus the existing add, list, overdue, complete, priority change, move to tomorrow, read aloud and count. Missing information is asked for; dates and times are never invented.
- **No duplicates:** the same task spoken twice within 15 seconds uses one operation id with the existing `createTask({id})`, so it is saved once.
- **Context follow-ups** (a few remembered facts, forgotten after 3 minutes or on reset, no generative AI): "turn on the torch" then "turn it off"; "what about storage" after an information question; "mark it done" after creating a task.
- **Readings:** CPU, sensors, network, USB (loaded only when asked), plus the existing battery, charging, storage, RAM, Bluetooth, NFC, GPS and flashlight. "Full diagnosis" opens its screen.
- **Things Android forbids:** "turn on Bluetooth / Wi-Fi / location / NFC" opens the right settings screen and says apps cannot switch them.
- **Voice controls:** mute, unmute, repeat that, speak faster or slower, and offline voice choice (Alfred settings).
- **Custom commands:** aliases ("when I say start my day do show my tasks for today"), favourites, and command history. They are stored in a new store `useAlfredCommands` (key `andriodcheck-alfred-commands`) in `src/store/alfredStores.ts`. An alias cannot hide a built-in command and must point to a command Alfred understands.
- Existing Alfred data (tasks, notes, reminders, chat, settings) is untouched. Settings gained one field, `voiceName`, with a default.

### Tests
New files in `__tests__/`: `alfredWave.test.ts`, `alfredOfflineVoice.test.tsx`, `alfredVoiceCommands.test.ts`, `alfredActivation.test.tsx`, `alfredVoiceScreen.test.tsx`. They cover the wave model, the missing offline engine and language pack, no internet use, microphone lifecycle and level handling, text-to-speech and stop, the tile/shortcut/deep-link (including that the tile code contains no microphone code), the voice commands, aliases/favourites/history, context follow-ups, theme switching and the Voice screen.

### Still to test on a real device
Spoken recognition on a phone that reports an on-device recognizer, the wave reacting to speech, adding and using the real Quick Settings tile, the icon shortcut, the offline voice picker, dark theme and landscape on the Voice screen.

## 23. Glossary

| Word | Kid-friendly meaning |
|---|---|
| **React Native** | A toolbox for making phone apps with JavaScript/TypeScript. |
| **Component** | A building block of the screen (like a Lego brick). |
| **Hook** | A helper a component hires (names start with `use`). |
| **State** | Things the screen remembers right now (like the current battery %). |
| **Store (zustand)** | A shared notebook that many screens can read and write. |
| **TurboModule** | The telephone line between JavaScript and Kotlin. |
| **Codegen** | A robot that writes the Kotlin "contract" from the TypeScript spec. |
| **Native module** | A Kotlin class that can ask Android real questions. |
| **Promise** | "I'll get back to you with the answer." |
| **Event** | Kotlin shouting "new reading!" many times. |
| **Null** | "Nothing / not told." The app uses it instead of fake numbers. |
| **SharedPreferences** | A tiny private notebook Android gives each app. |
| **Manifest** | The app's ID card: name, permissions. |
| **Permission** | Asking the user's OK before using something private. |
| **R8** | A tool that shrinks and scrambles the release code. |
| **APK** | The installable app file. |
| **Sensor** | A tiny part that feels the world (motion, light, magnetism, pressure). |
| **Snapshot** | One saved entry in the health history: a handful of real numbers and the time they were read. |
| **Thermal status** | Android's own word for how hot the phone is running (none, light, moderate, severe...). It is not a temperature. |
| **Smart finding** | A careful hint made from saved snapshots, with its evidence and limits. It never says a part is broken. |
| **dBFS** | Loudness relative to the microphone's maximum, not true sound-level dB. |
| **µT (microtesla)** | The unit for magnetic field strength. |

---

*This document describes the code as it is now. If you add a feature (for example a server or a database), update Part 4, Part 17 and Part 19 so they stay true.*

