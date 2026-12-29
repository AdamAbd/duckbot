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

## Pictures of every feature group

One command saves a light and a dark picture of each screen in the 21 feature groups of the [UI plan](./roadmap/phase-3-ui.md). It uses 390 px and 1440 px. All services are fakes, and all data is sample data. The command starts its own servers.

| Command | Result |
|---|---|
| `vp run web#screens` | Saves all pictures and `manifest.json`. |
| `vp run web#screens e2e/screens/chat.screens.ts` | Saves only the groups of one file. Pictures of another commit in the folder are removed first. |
| `vp run web#screens:compare <before> <after>` | Compares two folders. Use absolute paths. It lists each different picture. It fails when a file is only in one folder. |

Set `SCREENS_OUT` to an absolute path to select the output folder. The default is `apps/web/test-results/screens`, which Git ignores. The 390 px pictures come from the web application in a narrow window, where the sidebar starts hidden.

The [screen list](../apps/web/e2e/screens/groups.ts) contains each picture and each group that is not in the code. Add a new screen there and in the applicable `*.screens.ts` file.

### Run on a Linux box

Use Linux for each picture that you compare with the baseline. Fonts are different on macOS. The box needs Git, Node.js, Vite+, and `agent-browser` with its Chrome. Give it at least 4 CPU cores and 8 GB of memory. The box needs no account and no `.env` or `.dev.vars` file.

1. Push your branch. Clone the repository on the box, then check out the branch.
2. Run `vp install`.

3. If Chrome runs as root, set its flags:

   ```sh
   export AGENT_BROWSER_ARGS=--no-sandbox,--disable-dev-shm-usage
   ```

4. Save the pictures. This step takes about three minutes:

   ```sh
   SCREENS_OUT=/tmp/screens/after vp run web#screens
   ```

5. Put the folder in one archive on the box:

   ```sh
   tar czf /tmp/after.tar.gz -C /tmp/screens after
   ```

6. Copy the archive to your computer with the copy command of the box service, for example `scp <box>:/tmp/after.tar.gz .`. Do not copy the pictures one by one. Then extract it:

   ```sh
   mkdir -p /tmp/screens
   tar xzf after.tar.gz -C /tmp/screens
   ```

7. Delete the box.

### Compare with the baseline

The [Phase 3 baseline](./baseline/phase-3/README.md) records the application before the visual changes. Download its pictures on your computer, then compare them with the extracted folder:

```sh
mkdir -p /tmp/baseline
gh release download phase-3-baseline --pattern phase-3-baseline-screens.tar.gz --dir /tmp/baseline
tar xzf /tmp/baseline/phase-3-baseline-screens.tar.gz -C /tmp/baseline
vp run web#screens:compare /tmp/baseline/screens /tmp/screens/after
```

The command sets fixed times, durations, and random IDs in the pictures. Dates in Desk, Memory, and Routines change with the day. Two runs on the same commit give the same files, but about 20 pictures can differ by some pixels. Examine each picture that the comparison lists.

## Live AI Gateway test

Only the owner runs this test. It calls paid vendors with real keys, so it is not part of `vp test`, `web#e2e`, or CI. It sends one very small request for each vendor and protocol through AI Gateway, with the code of Duck Bot. It sends no speech request to OpenAI, because OpenAI stops these Models on 6 January 2027. All requests together must cost less than US$1.

1. Set a small spending limit for each key at its vendor.
2. [New gateways need authentication](https://developers.cloudflare.com/ai-gateway/configuration/authentication/). In the settings of the gateway, select `Create token for this gateway`. The token needs only the permission `Individual AI Gateway Run`.
3. Enter the address, the token, and the keys. The terminal does not show the token and the keys. Press Enter to skip a vendor, or the token of a gateway without authentication.

   ```sh
   export AI_GATEWAY_URL=https://gateway.ai.cloudflare.com/v1/<account ID>/<gateway>
   for name in AI_GATEWAY_TOKEN OPENAI_API_KEY ANTHROPIC_API_KEY GOOGLE_API_KEY OPENROUTER_API_KEY ELEVENLABS_API_KEY; do
     printf '%s: ' "$name"; read -rs value; echo; export "$name=$value"
   done
   ```

4. Run `vp run web#gateway:live`. Each vendor with a key must show `200, done`. The output has no key, no token, and no answer. Two more tests send a wrong key and a wrong token, and cost nothing. They must pass: they prove that Duck Bot knows a 401 of the gateway from a 401 of the vendor. If one fails, correct `isVendorAnswer` in `packages/harness/src/turn/ai-gateway.ts`.
5. In the logs of the gateway, open the new requests. They must have token counts, and no prompt and no reply.
6. Close the terminal. Delete the test keys at the vendors, and the token in Cloudflare if no server uses it.

## Decision Model comparison

Only the owner starts this comparison. It sends the [labeled test set](./analysis/decision-model-cases.md) to the Decision Model and the Background Model, with the code of a Group. It calls paid Models, so it is not part of `vp test`, `web#e2e`, or CI. All requests go to OpenRouter with one key. The [rules](./roadmap/phase-3-models.md#rules-for-the-decision-model) define a pass.

1. Check the labels on the page of the test set. Correct a label in `packages/harness/src/testing/decision-set.ts`. Then update the page:

   ```sh
   vp test run -u packages/harness/src/testing/decision-comparison.test.ts
   ```

2. Show the plan. This step sends nothing:

   ```sh
   vp run web#decision:live
   ```

   It shows the two Model IDs, the number of requests, and a high estimate of the cost. The default Background Model is `anthropic/claude-haiku-5.5`. To use a different one, set `DECISION_BACKGROUND` to `openai/gpt-6-luna` or `google/gemini-3.1-flash-lite`.
3. Set a spending limit of US$1 for the key at OpenRouter. Enter the key. The terminal does not show it:

   ```sh
   printf 'OPENROUTER_API_KEY: '; read -rs OPENROUTER_API_KEY; echo; export OPENROUTER_API_KEY
   ```

4. Start the comparison with the number of requests from the plan:

   ```sh
   DECISION_CONFIRM=104 vp run web#decision:live
   ```

   Each question is one request, and nothing sends it again. The run stops when it costs more than US$0.50, when a request of the Background Model fails, or at an HTTP error of the Decisions API. Then it saves nothing. A new run asks all questions again.
5. Format `packages/harness/src/testing/decision-answers.live.json`. It has Bot names, probabilities, and Model IDs. It has no key.

   ```sh
   vp fmt packages/harness/src/testing/decision-answers.live.json
   ```

6. Write the result in the [table of the roadmap](./roadmap/phase-3-models.md#rules-for-the-decision-model).
7. If it shows `PASSED`, set `SURE` in `packages/harness/src/groups/decide-bots.ts` to the limit. Remove `decision` from `UNPROVEN_SLOTS` in `packages/domain/src/brain.ts`. Then change the tests that expect a hidden slot, and the old limit in the roadmap and in [harness.md](./architecture/harness.md). If it shows `FAILED`, change none of this: the slot stays hidden.
8. Commit the live file together with these changes. CI fails when they do not agree.
9. Close the terminal, and delete the key at OpenRouter.

CI repeats the calculation with the saved live answers and calls no Model. The test fails when the limit or the slot is different from the result. It also fails when a message, a Bot, or a prompt changed after the run. Until the live file exists, CI uses synthetic answers. They prove only the calculation.

## Task times and frame times

One command completes five tasks and records the frame times. The tasks are sign-in, a reply, an Approval, a Routine, and a failed connection. M24 repeats the same command and compares the result with the [baseline numbers](./baseline/phase-3/measurements.md). That page also has the steps for a person.

The command is not part of `vp test`, `web#e2e`, or CI, because the result depends on the machine.

| Command | Result |
|---|---|
| `vp run web#measure` | Measures web. |
| `MEASURE_DESKTOP_APP=<application> vp run web#measure` | Measures web, then the real Desktop window on Linux. |
| `vp run web#measure -t desktop-linux` | Measures only one Surface. Desktop also needs `MEASURE_DESKTOP_APP`. |

Set `MEASURE_OUT` to an absolute path to select the output folder. The default is `apps/web/test-results/measure`. Each Surface gets one JSON file with each repeat and one Markdown file with the tables.

- The command makes a production build of the web application and starts it with an empty database. It takes about four minutes for each Surface.
- The Echo Model answers. `emulate` receives all other Model calls. Addresses of other services point to a closed port.
- A proxy between the application and the server cuts the connection for the failed-connection task.
- `Actions` counts filled fields, sent messages, and selected controls. `Retried actions` counts typed text that the application lost. `Error messages` counts the errors on the screen at the end of a task.
- A script does not select a wrong control. Its times are not the times of a person.
- The [fixed data](../apps/web/e2e/measure/data.ts) and the [tasks](../apps/web/e2e/measure/tasks.ts) must not change before M24. If a control gets a new name, change only the name in the script.

### Run the measurement on a Linux box

Compare numbers only between boxes of the same type. The baseline uses an Instabox box with 4 CPU cores, 8 GB of memory, and no GPU. Run no other work on the box.

Look at `stolenCpu` in each result. It is the part of the wanted CPU time that the host did not give to the box. Compare only runs with a value near the baseline value. The baseline has about 20%. If the value is more than 35%, wait and measure again. On 2026-12-27, a run with 67% had a `Streamed reply` median that was six times longer than a run of the same commit with 17%, but `Still page` did not change.

1. Prepare the box as for the [pictures](#run-on-a-linux-box). Check out the commit that you measure.
2. The commit can be older than the command. In that case, copy these files from `main`:

   ```sh
   git checkout origin/main -- apps/web/e2e/measure apps/web/e2e/screens apps/web/vitest.measure.config.ts
   ```

3. For Desktop, install the [Linux build packages](https://v2.tauri.app/start/prerequisites/#linux) and Rust. Then install the test packages:

   ```sh
   sudo apt-get install -y webkit2gtk-driver gnome-keyring xvfb dbus
   ```

4. Build the Desktop application:

   ```sh
   cd apps/desktop
   CI=true bunx tauri build --debug --no-bundle
   cd ../..
   ```

5. Save these lines as `/tmp/measure.sh`. They open an empty Secret Service, because Desktop keeps its session there. They also work on a commit without the `measure` script:

   ```sh
   printf '\n' | gnome-keyring-daemon --unlock --components=secrets
   cd apps/web
   vp test run --config vitest.measure.config.ts
   ```

6. Measure both Surfaces:

   ```sh
   export AGENT_BROWSER_ARGS=--no-sandbox,--disable-dev-shm-usage
   export MEASURE_OUT=/tmp/measure
   export MEASURE_DESKTOP_APP="$PWD/apps/desktop/src-tauri/target/debug/duckbot-desktop"
   xvfb-run -a -s "-screen 0 1600x1000x24" dbus-run-session -- bash /tmp/measure.sh
   ```

7. Copy `/tmp/measure` to your computer. Delete the box, unless other tests use it.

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
