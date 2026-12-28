# AndriodDevTool

**AndriodCheck** is an Android device-diagnostic app built with React Native (CLI, TypeScript) and Kotlin native modules. It shows real information read from the phone and says so when something is unavailable. It does not show dummy values.

## Features
- Dashboard with a one-tap full diagnosis (9 checks: software patch, CPU, battery, memory, storage, network, display, cameras, sensors)
- Hardware: CPU, battery, memory and storage, network, display, cameras
- Live sensors with charts
- 17 manual hardware tests
- 14 tools: compass, leveler, camera measure, slope, light, sound, metal detector, g-force, pedometer, rotation, steadiness, barometer, altimeter, and Morse code (translate, play with sound/vibration/torch, send by hand, learn, Morse and Q-code reference)
- Settings, privacy page and a plain-language guide

## Stack
React Native 0.89 (new architecture, Hermes), React 19, TypeScript, React Navigation 7, zustand, and Kotlin TurboModules. There is no backend and no database server. Settings are saved on the phone with SharedPreferences. The release build has no internet permission.

## Run it
Requires Node, JDK 17 and the Android SDK.

```sh
npm install
npm test                 # Jest tests
npx tsc --noEmit         # type check
npx eslint .             # lint
npm run android          # debug build on a connected phone
```

Release build: `cd android && ./gradlew assembleRelease`. It needs your own signing key, supplied through `~/.gradle/gradle.properties` (`ANDRIODCHECK_STORE_FILE`, `ANDRIODCHECK_STORE_PASSWORD`, `ANDRIODCHECK_KEY_ALIAS`, `ANDRIODCHECK_KEY_PASSWORD`). Never commit a keystore or these passwords.

See `ExplanationCodeAndFlow.md` for a beginner-friendly walkthrough of the code.
