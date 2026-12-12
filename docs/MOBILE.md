# Mobile testing (Maestro adapter)

`adapters/mobile/maestro.mjs` (`mobile.maestro`, profile `mobile`) runs the Maestro flows in `<target>/.maestro/*.yaml` on a booted iOS Simulator or Android emulator. Results: `results/mobile.maestro.json`, screenshots in `evidence/mobile/`, then the normal reports.

## Behaviour
- Expo apps: discovery reads every `app.json`/`app.config.json` with an `expo` key (root, `apps/*`, `packages/*`, `mobile/*`) into `inventory.json -> mobileApps` (`dir`, `name`, iOS bundle id, Android package, `flowsDir` when `<dir>/.maestro` exists). With no `config.mobile.flowsDir` and no root `.maestro`, the adapter runs the flows of `config.mobile.app` (else the first Expo app that has `.maestro`).
- No `.maestro` dir: `NOT_APPLICABLE`. No maestro: `BLOCKED` with the install command. No booted device: `BLOCKED` with the boot commands. Both an iOS and an Android device booted and no platform chosen: `BLOCKED` (set `config.mobile.platform`).
- Each flow is one journey item (`JOURNEY-MOB-<flow>`, added to the runtime inventory so coverage counts it) and one test. A failing flow gives a finding (S2, `SUSPECTED_DEFECT`, category android/ios, reproduction command in `steps`) with a screenshot taken from the device right after the failure. A flow over `flowTimeoutMs` is killed and reported as a timeout.
- `config.mobile` (all optional): `platform` (`ios`|`android`), `device` (udid / adb serial), `appPath` (`.app` or `.apk`, relative to the target; installed with `simctl install` / `adb install -r` before the flows, reported as test `mobile.install`), `flowsDir` (default `.maestro`), `app` (Expo app dir such as `apps/resident`, see below), `flowTimeoutMs` (default 180000).
- Maestro's `back` is Android-only; on iOS tap the navigation bar's back button by point.

## Examples (`examples/mobile/`)
`ios-settings` and `android-settings`: launch Settings and assert text, navigate and come back, plus `99-wrong-assertion.yaml`, which fails on purpose to prove failure reporting. Each has a `qa-nexus.config.json` to copy to `<target>/.qa-nexus/config.json`.
```bash
xcrun simctl boot <udid>                                   # or: ~/Library/Android/sdk/emulator/emulator -avd <name> -no-window -no-audio
cp -r examples/mobile/ios-settings /tmp/ios-settings && mkdir /tmp/ios-settings/.qa-nexus && cp /tmp/ios-settings/qa-nexus.config.json /tmp/ios-settings/.qa-nexus/config.json
node bin/qa-nexus.mjs run --profile mobile --target /tmp/ios-settings
```
Test: `node --test tests/integration/mobile-maestro.test.mjs` (skips with a reason when maestro or a booted device is missing).

## Measured on this Mac (2026-12-02; Maestro 2.11.0, Xcode iOS 27.0 simulator iPhone 17 Pro, Android 15 AVD Medium_Phone_API_35 arm64, headless)
| Platform | Flow | Result | Time |
|---|---|---|---|
| iOS | 01-launch | PASSED | 23 s |
| iOS | 02-navigate-general-about | PASSED (after fixing the flow, see below) | ~28 s |
| iOS | 99-wrong-assertion | FAILED as intended, finding + screenshot in reports | 32 s |
| Android | 01-launch | PASSED | 12 s |
| Android | 02-navigate-network-and-back | PASSED | 14 s |
| Android | 99-wrong-assertion | FAILED as intended, finding + screenshot | 25 s |

- Reports confirmed on iOS and Android runs: `findings.json`, `coverage.json` (3/3 journey items), `defect-register`, `mobile.md`, junit/allure were written.
- Bugs found in my own flows: iOS `back` does nothing (Maestro limitation), and the Simulator's General page has no "Software Update" row.
- The first iOS run after boot took about 2.5 minutes (Maestro installs its XCTest driver); later runs 20-40 s per flow. Plan timeouts accordingly.
- Android needed no downloads: the SDK, emulator and one AVD were already installed. Without them: `sdkmanager "system-images;android-35;google_apis;arm64-v8a"` then `avdmanager create avd -n qa -k "system-images;android-35;google_apis;arm64-v8a"` (about 1.5 GB download).

## Real-world case study (owner's app, Nivasto; counts and pass/fail only)
The `ios/Nivasto.app` in the owner's test-builds folder is a device build (`iphoneos`) and cannot be installed on a Simulator. The separate simulator zip for the same app installed in 1 s. A 3-step flow (launch, first screen shows content, screenshot) **PASSED** in 28 s with the app still running afterwards and no crash report written. No sign-in was attempted; no physical device was touched. Not run through the adapter (flow kept outside this repo).

## Limits
Maestro matches visible text, so flows are locale- and OS-version-sensitive. One device per run. Sign-in flows need credentials from env vars (never committed). Physical devices are out of scope.
