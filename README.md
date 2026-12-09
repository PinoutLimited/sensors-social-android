# sensors.social — app for Android and iPhone (v0.4.8)

The app for [sensors.social](https://sensors.social), the open air-quality map, and for
Altruist sensors: follow your sensors and the ones around you, see every parameter and its history,
get an alert when the air turns poor, set up a new Altruist step by step, and add photos and a few
words to your sensor's profile. One codebase (`www/`) runs in both apps through Capacitor 8.
Made by [Pinout Limited](https://github.com/PinoutLimited), Cyprus.

## Install

- **Android:** [Google Play](https://play.google.com/store/apps/details?id=social.sensors.app) (Android 7.0+).
  Without Google Play: the signed APK from [Releases](../../releases/latest); updates from Play and from
  Releases are signed with the same key, and the APK build shows a card when a newer release is out.
- **iPhone:** public beta on [TestFlight](https://testflight.apple.com/join/eNeF2BpD) (iOS 15.5+).

Styled by the Brand Family System (Master Prompt V9): sensors.social #007BFF / #004EC4 / #F4F4F2,
Orbitron for measured values, Roboto Flex for everything else — fonts are the brandbook masters
in `www/fonts/`, the approved sensors.social mark and wordmark in `www/img/`. Light and dark themes
follow the phone setting (`prefers-color-scheme`, `values-night/app_colors.xml` for the window).
Filled buttons use #004EC4: white on #007BFF is 3.97:1. Good / Fair / Poor are functional data colours.

## Screens

- **Add a sensor** (`#/add`) — set up a new Altruist, scan a QR code, or paste an address.
- **Choose from the map** (`#/add/list`) — the sensors of the Global region (every country except
  Russia and Belarus, which get their own region later), grouped by country and city.
- **Altruist setup** (`#/setup/1..5`) — steps from the Altruist AI guide v1.13 §10: power →
  join `Altruist-xxxx` (password copy, "Open Wi-Fi settings" via `AlertsPlugin.openWifiSettings`) →
  home Wi-Fi at 192.168.4.1; the user pastes "Copy as text" from CONNECTED and the app pulls the
  IP and the Robonomics address out of it → coordinates ("Use my location", shifted ~100 m by
  default; location permission only on that tap), "Open the sensor page" opens `http://<IP>/`
  in the browser → the sensor is added with alerts on.
  Assumption to confirm on a real device: the Robonomics address on CONNECTED is the sensor_id.
  On iPhone there is no "Open Wi-Fi settings" button: iOS does not let apps open that screen.
- **Saved sensors** (`#/`) — saved sensors and owners; one card per device: the map's type icon
  (Urban / Insight / Dual / DIY), the user's name for it or the id masked `4EEg…wUTr`, PM2.5 and PM10
  with the map's rating, and "updated 2 min ago" (grey "no data for 3 h" after an hour of silence).
  Add by address, owner address, a sensors.social / share.sensors.social link, or a QR code.
- **Device** (`#/s/<id>`) — full id with Copy, a tile per parameter with the map's rating,
  an Alerts switch, Open on map, Rename (name kept on the phone only), Remove, Help and support,
  and the sensor profile card: the owner's photos and words, as on the map.
- **Sensor profile** (`#/s/<id>/profile`) — the owner adds up to 3 photos and a description.
  Photos go to RoSeMAN's IPFS node from the phone (Helia, `p2p/` → `www/vendor/p2p.js`, rebuilt with
  `npm run p2p`), their CIDs and the text are written to the sensor's CPS node on Robonomics. Ownership
  is confirmed with the 12 backup words of the account the sensor is registered to; they are used
  once on the phone and never saved or sent. Location data is stripped from the photos.
- **Parameter** (`#/s/<id>/<key>`) — chart for 24 h / 7 days / 30 days, the line coloured by the
  map's zones and gaps in grey, as on the map; min / average / max; the zone legend.

Ratings come from the sensors.social map only — one source for the site and the app.
`node tools/sync-zones.mjs [path/to/sensors.social]` copies the zones (thresholds, colours, names)
from the map's `src/measurements` into `www/zones.js`; change a threshold on the map, then re-run it.
Alerts use the same zones: unhealthy = above the last calm zone (PM2.5 > 55, PM10 > 100,
CO₂ > 1000 ppm), good again back in the green zone.
Values are raw readings, not corrected for humidity. Pressure: RoSeMAN mmHg × 1.33322 → hPa.

Navigation uses `history.pushState` with a depth counter, so the in-app ‹ and Android Back agree.

## Alerts

Native on both platforms, no server and no push service.

**Android:** `AlertsPlugin.java` (JS bridge: `configure`,
`checkNow`, `requestNotifications`) stores the followed sensors in SharedPreferences and
schedules `AlertsWorker.java` with WorkManager every 15 min (network required). The worker
averages the last 30 min of PM2.5 / PM10 / CO₂ and notifies once when the air turns poor,
once when it is good again, and once when a sensor has been silent for 2 hours.
"Test notification" on the device screen runs one check immediately.

Not used on purpose: `@capacitor/background-runner` (its JS engine `.so` is not 16 KB-aligned
and it adds location and exact-alarm permissions) and `@capacitor/local-notifications`.
Permissions in the APK: internet, notifications, plus WorkManager's wake lock / boot / network state.

**iPhone:** `ios/App/App/AlertsPlugin.swift`, the same bridge; the periodic check is a
`BGAppRefreshTask` asking for every 15 min, and iOS decides when it actually runs.

## QR

Android: Google code scanner (`@capacitor-mlkit/barcode-scanning` `scan()`, Play services UI, no camera
permission). Back in the scanner arrives as "Failed to scan code" and is treated as a cancel.
Phones without Google Play services (GrapheneOS) cannot load it ("ModuleInstall.API is not
available"), so they scan with the app's own camera: `startScan()` with the ML Kit model bundled in
the APK, the preview behind a transparent WebView, our frame and Cancel on top. The CAMERA
permission is asked only then. iPhone: the same ML Kit scanner with the app's own camera view.

## Names instead of addresses

The "Name or address" field takes what the map shows: a sensor's two-word name (Auburn Horseradish)
or an owner's (Slender Scorpion), or a pasted address. Names come from `names.js` (same dictionary and
salt as the map), matched against the sensors seen in the last 24 h; suggestions appear while typing.
`android/variables.gradle` pins ML Kit barcode 17.3.0 and CameraX 1.4.2 — older ones ship `.so`
files not aligned to 16 KB pages, and Android 15+ shows a compatibility warning.

## Build

Capacitor 8. JDK 21, Node 22 and the Android SDK live in the home dir, no root:

    export JAVA_HOME=~/opt/jdk-21.0.13+9 PATH=~/opt/jdk-21.0.13+9/bin:~/opt/node/bin:$PATH ANDROID_HOME=~/Android/Sdk
    npm install
    npm test                 # unit tests and the profile tests
    npm run apk              # debug APK → android/app/build/outputs/apk/debug/app-debug.apk

**Android release:** targetSdk/compileSdk 36, minSdk 24. `npx cap sync android`, then in `android/`
`./gradlew bundleRelease` (AAB for Google Play) or `assembleRelease` (APK for Releases). It is signed
only when `~/.android-keys/sensors-social-release.properties` (storeFile, storePassword, keyAlias,
keyPassword) exists — the key is never in this repo. Every update must be signed with the same key.

**iPhone release:** Xcode 26, deployment target iOS 15.5. `npx cap sync ios`, then archive
`ios/App/App.xcworkspace` (scheme App, Release) and upload to App Store Connect; TestFlight's
internal group gets the build automatically, the Public group after Beta App Review.

**Version:** bump `versionCode` / `versionName` in `android/app/build.gradle` and
`CURRENT_PROJECT_VERSION` / `MARKETING_VERSION` in `ios/App/App.xcodeproj/project.pbxproj` together.

## Licences

Code: AGPL-3.0-only (as sensors.social), see `LICENSE`. Fonts Orbitron and Roboto Flex: SIL Open Font
License 1.1, see `www/fonts/OFL-*.txt`. The sensors.social mark and wordmark in `www/img/` are brand
assets of the Brand Family System and are not covered by the code licence.
