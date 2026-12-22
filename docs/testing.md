# Duck Bot testing

Use automated tests for repeatable checks. Use mobile devices to verify platform behavior and services such as sign-in and push notifications.

## Repository checks

| Check | Tool and scope |
|---|---|
| Format, lint, and types | Run `vp check` from the repository root. |
| Unit and native rendering tests | Run `vp test`. Use `fakeText()` from `@tanstack/ai/testing` for Model responses. |
| Web and Desktop workflows | Use Playwright and `emulate` from `@emulators/ai`. The root script `vp run e2e` runs the web suite. |
| Model streaming and failures | Set the Model adapter `baseURL` to `emulate`. Cover tool calls, rate limits, stalls, and disconnects. |
| Scheduled behavior | Inject a fake clock into Routine, Heartbeat, and Dreaming tests. Check IANA time zones and daylight saving time changes. |
| Log privacy | Use automated tests to check that logs exclude chat contents, Memory, and Secret values. |

Continuous integration must use fakes for paid third-party services. A live Cloudflare test session must cost at most US$1 per service. See the [monorepo testing notes](./architecture/monorepo.md#testing).

## Mobile test workflow

1. Run `vp run mobile#typecheck` to check the mobile application and shared native components.
2. Run `vp run mobile#apk` to build the Android debug APK.
3. Use Android Studio Emulator or a connected Android device for the standard development workflow.
4. Check navigation, deep links, and Approval actions for the paths that changed.
5. Use a physical device to verify changes that depend on hardware or store services.

See the [mobile instructions](../apps/mobile/AGENTS.md) for Metro, ADB, fake sign-in, and push setup. The [roadmap](./README.md#phase-summary) lists Android in Phase 2 and iOS in Phase 3+.

## Android test environments

| Environment | Use and limits |
|---|---|
| **Android Studio Emulator** | Runs locally at no charge. A Google Play system image includes the Play Store and official Play Services. [Device setup](https://developer.android.com/studio/run/managing-avds) |
| **WasmDroid** | Runs LineageOS on Android 15, 16, or 17 in the browser. Includes microG and Aurora Store. Supports arm64 APKs, saved state, and a private relay. [Demo](https://wasmdroid.dev/) · [Source](https://github.com/Aditya1404Sal/wasmdroid) |
| **Undroid 16** | Runs redroid 16 in the browser. Includes microG and Aurora Store. Device registration and Firebase Cloud Messaging are active by default. Supports UI inspection, screenshots, checkpoints, and an ADB bridge. [Demo](https://undroid.run/) · [Source](https://github.com/Albermonte/undroid) |
| **Undroid 13** | Runs LineageOS 20 in the browser. The public image omits Google apps and Google Play. Supports arm64 APKs. [Demo](https://undroid.dev/) · [Source](https://github.com/PycKamil/undroid) |
| **Android WASM** | Runs Android 16 from the Android Open Source Project in the browser. Its JavaScript interface can install an APK, tap the screen, and take screenshots. The documented demo does not list Google Play Services. [Demo and documentation](https://android-wasm.dev/) |
| **Genymotion SaaS** | Runs Android in the cloud. Its toolbar can install Open GApps. Pay as you go costs US$0.06 per minute per active device. Individuals can request a 60-minute trial. [Google Play setup](https://docs.genymotion.com/features/opengapps/) · [Pricing](https://www.genymotion.com/pricing/) · [Trial](https://support.genymotion.com/hc/en-us/articles/17982644496157-How-do-I-get-the-free-trial-for-Genymotion-Cloud-SaaS) |

The browser runtimes use [Unkernel](https://github.com/pithings/unkernel) to run Linux in WebAssembly. WasmDroid and Undroid 16 use a relay for Android network access.

Use microG for initial compatibility checks. Verify Google sign-in and push delivery in the application under test. Use a certified physical device for tests that depend on Play Integrity verdicts. [microG implementation status](https://github.com/microg/GmsCore/wiki/Implementation-Status) · [Play Integrity verdicts](https://developer.android.com/google/play/integrity/verdicts)

## iOS test environments

| Environment | Use and limits |
|---|---|
| **Xcode Simulator** | Runs Simulator builds locally on a Mac at no charge. Use a physical iPhone for App Store installs and hardware-specific checks. [Apple test guide](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices) |
| **UniOS** | Runs iOS 27.2 in a browser through Unkernel and iDroid. The experimental demo accepts a folder with an `.app` bundle. The first download is about 1.2 GB. The project does not document an App Store workflow. [Demo](https://unios.run/) · [Runtime source](https://unios.run/sources.html) |
| **iDroid** | Runs iOS on supported arm64 Android devices. It also runs in Docker on arm64 Linux or Apple Silicon Macs with a browser viewer. The Android version can install unencrypted `.ipa` files. [Source and requirements](https://github.com/tiann/iDroid) |
| **Appetize** | Streams an iOS Simulator in the browser. Upload a compressed Simulator `.app` bundle. Appetize does not accept distribution `.ipa` files. The free plan includes 30 minutes per month and a three-minute session limit. [Upload format](https://docs.appetize.io/platform/app-management/uploading-apps/ios) · [Pricing](https://appetize.io/pricing) |
| **BrowserStack App Live** | Provides a physical iPhone through the browser. Sign in with an Apple Account to install from App Store or TestFlight. The Individual plan lists US$39 per month with annual billing. [App Store workflow](https://www.browserstack.com/docs/app-live/app-source/app-store) · [TestFlight sign-in](https://www.browserstack.com/docs/app-live/ios-settings/sign-in) · [Pricing](https://www.browserstack.com/pricing?product=app-live) |
| **Corellium** | Provides virtual iOS devices for paid testing. It accepts properly signed, unencrypted `.ipa` files. App Store, TestFlight, and iCloud services are unavailable. [Service limits](https://support.corellium.com/troubleshooting-faqs/general-faqs) |

## Research status

The mobile tool comparison reflects public documentation as of December 17, 2026. Check current vendor prices before purchase. Follow the maintainer updates for [WasmDroid](https://x.com/AdiTechSavvy/status/2130731025118716296), [Undroid 16](https://x.com/Albermonte1/status/2130271880963674429), and [UniOS](https://x.com/Albermonte1/status/2131407970869137481).

The UniOS demo started its image download during research. Full boot and application installation remain unverified. Google sign-in and specific APK compatibility also remain unverified in WasmDroid and Undroid 16.
