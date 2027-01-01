# Phase 3 baseline: task times and frame times

This record shows the application before the Phase 3 visual changes. M24 repeats the [same command](../../testing.md#task-times-and-frame-times) and compares its result with these numbers.

| Item | Value |
|---|---|
| Application commit | `462677d` with the tag `phase-3-baseline` |
| Script commit | `9500846` |
| Date | 2026-12-27 |
| Device | Instabox box, template `agent-browser`: AMD EPYC, 4 cores, 8 GB, linux x64 6.18.60-instabox. No GPU. |
| System | Debian 13, Node.js v26.15.1 |
| Stolen CPU time | web 23.9%, Desktop 18.7% |
| Window | 1440 × 900 px, scale 1 |
| Web build | vp build --mode e2e (production React), vp preview |
| Web browser | Chrome/154.0.8037.57 (headless) |
| Desktop build | tauri build --debug --no-bundle (production React, debug Rust) |
| Desktop WebView | WebKitGTK 2.54.5, wry 0.58.2 (Tauri window), in an Xvfb display |
| Data | Alex Doe, Chief of Staff, Research Bot, Code Bot, duckbot-echo (Echo Model), 40 exchanges in the long chat |
| Services | Local only: the Echo Model, `emulate`, and an empty local database. No paid service. |

The JSON files contain each round: [web](./measurements/web.json) and [Desktop](./measurements/desktop-linux.json).

## What the numbers mean

- Each cell shows the median of five rounds, with the lowest and the highest value.
- **A script did the tasks.** The times are not the times of a person. Use them only to compare two builds on the same box type.
- `Total ms` starts before the first action and ends at the first frame with the result. It includes the speed of the script. The script types faster on web than on Desktop.
- `Wait ms` is the part in which the script waited for the application. Work of the application during an action is not in this number.
- `Actions` counts filled fields, sent messages, and selected controls.
- A script does not select a wrong control. `Retried actions` counts typed text that the application lost. `Error messages` counts the errors on the screen at the end of a task. A task without its control or result is not completed.
- Wrong actions of a person are **Not measured**. Use the [steps for a person](#steps-for-a-person).
- Before each task, web loads the page again and Desktop changes the page without a load. Desktop starts again before each sign-in.
- `Notice shows` includes a delay of 1.5 seconds that the application adds. `Connection returns` includes the wait before the application connects again.
- A frame time is the interval between two calls of `requestAnimationFrame`. A 60 Hz screen has 16.7 ms for each frame. A frame of more than 25 ms missed at least one refresh.
- `Still page` shows the noise of the machine. The other tests cannot be better than it.
- `Streamed reply` goes from the first `Working` line to the complete reply of about 6,600 characters. A second client of the same User sends the message.
- `Text steps` counts the different text lengths on the screen, read four times each second.
- `Scroll` moves at 3,000 px each second in a chat with 40 exchanges: four seconds up, then four seconds down. Chrome corrects the position when a hidden message gets its real height. These corrections are not in `Distance px`.
- The box has no GPU, so the CPU draws each frame. Frame times on a normal computer are different. Compare them only with a box of the same type.

## Web

| Task | Completed | Actions | Retried actions | Error messages | Total ms | Wait ms |
|---|---|---|---|---|---|---|
| Sign-in | 5 of 5 | 3 | 0 | 0 | 212 (153 to 244) | 162 (128 to 176) |
| Reply | 5 of 5 | 2 | 0 | 0 | 218 (154 to 274) | 157 (102 to 222) |
| Approval | 5 of 5 | 3 | 0 | 0 | 538 (516 to 1020) | 459 (437 to 882) |
| Approval: Request shows |  |  |  |  |  | 145 (138 to 387) |
| Approval: Result shows |  |  |  |  |  | 314 (280 to 495) |
| Routine | 5 of 5 | 3 | 0 | 0 | 527 (442 to 630) | 439 (371 to 545) |
| Failed connection | 5 of 5 | 2 | 0 | 0 | 2033 (2016 to 2167) | 1987 (1971 to 2085) |
| Failed connection: Notice shows |  |  |  |  |  | 1515 (1511 to 1523) |
| Failed connection: Connection returns |  |  |  |  |  | 274 (270 to 298) |

| Frame test | Frames | Median ms | p95 ms | p99 ms | Longest ms | Over 25 ms | Over 50 ms | Text steps | Distance px |
|---|---|---|---|---|---|---|---|---|---|
| Still page | 181 (180 to 181) | 16.7 (16.7 to 16.7) | 16.7 (16.7 to 16.8) | 16.8 (16.8 to 16.8) | 16.8 (16.8 to 16.8) | 0 (0 to 0) | 0 (0 to 0) |  |  |
| Streamed reply | 375 (362 to 395) | 16.7 (16.7 to 16.7) | 16.8 (16.7 to 33.3) | 16.8 (16.8 to 66.7) | 33.3 (16.8 to 100.1) | 1 (0 to 23) | 0 (0 to 6) | 26 (25 to 30) |  |
| Scroll | 481 (471 to 481) | 16.7 (16.7 to 16.7) | 16.7 (16.7 to 16.8) | 16.8 (16.8 to 33.3) | 16.8 (16.8 to 100) | 0 (0 to 10) | 0 (0 to 1) |  | 23995 (23995 to 23995) |

## Desktop on Linux

| Task | Completed | Actions | Retried actions | Error messages | Total ms | Wait ms |
|---|---|---|---|---|---|---|
| Sign-in | 5 of 5 | 3 | 0 | 0 | 311 (283 to 409) | 175 (169 to 201) |
| Reply | 5 of 5 | 2 | 0 | 0 | 275 (222 to 331) | 110 (90 to 138) |
| Approval | 5 of 5 | 3 | 0 | 0 | 699 (575 to 819) | 484 (397 to 549) |
| Approval: Request shows |  |  |  |  |  | 177 (139 to 219) |
| Approval: Result shows |  |  |  |  |  | 290 (231 to 330) |
| Routine | 5 of 5 | 3 | 0 | 0 | 884 (725 to 1033) | 419 (365 to 454) |
| Failed connection | 5 of 5 | 2 | 0 | 0 | 2070 (2049 to 2088) | 1924 (1882 to 1934) |
| Failed connection: Notice shows |  |  |  |  |  | 1517 (1512 to 1522) |
| Failed connection: Connection returns |  |  |  |  |  | 294 (287 to 309) |

| Frame test | Frames | Median ms | p95 ms | p99 ms | Longest ms | Over 25 ms | Over 50 ms | Text steps | Distance px |
|---|---|---|---|---|---|---|---|---|---|
| Still page | 186 (157 to 186) | 16 (16 to 17) | 17 (17 to 30) | 18 (17 to 36) | 20 (17 to 37) | 0 (0 to 22) | 0 (0 to 0) |  |  |
| Streamed reply | 133 (115 to 157) | 48 (41 to 55) | 65 (54 to 86) | 79 (62 to 111) | 92 (68 to 136) | 128 (113 to 139) | 55 (21 to 67) | 25 (24 to 26) |  |
| Scroll | 450 (398 to 478) | 17 (16 to 17) | 29 (24 to 37) | 37 (26 to 54) | 42 (33 to 72) | 44 (8 to 70) | 0 (0 to 6) |  | 23973 (23961 to 23991) |

Desktop on macOS and Windows is **Not measured**.

## Differences between runs

The table shows the median of each valid run of the baseline commit on this box on the same day. The last value is the published run.

| Number | Web, 2 runs | Desktop, 5 runs |
|---|---|---|
| Stolen CPU time | 31.5%, 23.9% | Not recorded, not recorded, 34.3%, 30.2%, 18.7% |
| Sign-in, wait ms | 153, 162 | 216, 232, 205, 255, 175 |
| Reply, wait ms | 171, 157 | 153, 159, 136, 192, 110 |
| Approval, wait ms | 542, 459 | 505, 519, 478, 615, 484 |
| Routine, wait ms | 541, 439 | 490, 506, 468, 512, 419 |
| Failed connection, wait ms | 1970, 1987 | 1957, 2010, 1982, 2030, 1924 |
| Streamed reply, median ms | 16.7, 16.7 | 45, 48, 55, 48, 48 |
| Scroll, median ms | 16.7, 16.7 | 16, 24, 18, 17 |
| Streamed reply, p95 ms | 16.8, 16.8 | 61, 66, 93, 68, 65 |
| Scroll, p95 ms | 16.7, 16.7 | 26, 49, 40, 29 |
| Streamed reply, p99 ms | 16.8, 16.8 | 73, 93, 107, 86, 79 |
| Scroll, p99 ms | 16.8, 16.8 | 30, 64, 53, 37 |

- A change in M24 has a meaning only if it is larger than these differences.
- `Scroll` on Desktop has four values, because the first run used an older version of the scroll test.
- Earlier web runs are not in this table. Their build had development React, so their numbers are not valid. The script now stops if the build has development React.

The host does not always give the box its full CPU. This table shows the same commit in two periods:

| Desktop, commit `c779f1e` | Normal period | Slow period |
|---|---|---|
| Stolen CPU time | 17.4% | 66.5% |
| Reply, wait ms | 203 | 382 |
| Approval, wait ms | 629 | 957 |
| Still page, median ms | 16 | 16 |
| Streamed reply, median ms | 49 | 297 |
| Scroll, median ms | 17 | 68 |

- `Still page` did not show the slow period. Always compare `stolenCpu` first.

## Mobile

| Task | Completed | Wrong actions | Time |
|---|---|---|---|
| Sign-in | Not measured | Not measured | Not measured |
| Reply | Not measured | Not measured | Not measured |
| Approval | Not measured | Not measured | Not measured |
| Routine | Not measured | Not measured | Not measured |
| Failed connection | Not measured | Not measured | Not measured |

| Frame test | Result |
|---|---|
| Streamed reply | Not measured |
| Scroll | Not measured |

Mobile needs a person and one physical Android device. Keep the device for M24. Follow the [steps for mobile](#steps-for-mobile).

### Physical Android follow-up

On 1 January 2027, the test uses a Redmi 2312DRA50G with Android 16 and a 120 Hz display.
The standalone QA release uses `68025ed6` with the server address repair. It connects to the local Echo Model through USB.
This sample comes after the baseline commit. Keep the original baseline fields above for the manual test.

The times include input, accessibility queries, and network delays on the shared test server.
They cover completed attempts only. The driver retries some actions after the keyboard moves.
It does not count wrong actions. The first Routine timer stops at details before the list check.
The connection test removes the reverse port and stops its tunnel because existing sockets survive port removal.

| Task | Round 1 (s) | Round 2 (s) | Round 3 (s) | Round 4 (s) | Round 5 (s) | Median (s) |
|---|---|---|---|---|---|---|
| Sign-in | 20.04 | 19.90 | 19.72 | 16.92 | 21.29 | 19.90 |
| Reply | 5.89 | 10.62 | 20.55 | 35.00 | 18.15 | 18.15 |
| Approval | 16.63 | 35.86 | 57.48 | 24.61 | 51.44 | 35.86 |
| Routine | 24.01 | 50.51 | 79.41 | 34.27 | 49.89 | 49.89 |
| Failed connection | 19.93 | 27.38 | 39.15 | 30.12 | 36.43 | 30.12 |

Android reports these frame times with `dumpsys gfxinfo`. Each scroll direction uses ten swipes of 400 ms each.

| Test | Round | Total frames rendered | Janky frames | 50th percentile (ms) | 95th percentile (ms) | 99th percentile (ms) |
|---|---|---|---|---|---|---|
| Streamed reply | 1 | 1344 | 0 | 12 | 21 | 27 |
| Streamed reply | 2 | 1574 | 0 | 13 | 21 | 26 |
| Streamed reply | 3 | 1138 | 0 | 15 | 31 | 42 |
| Streamed reply | 4 | 1110 | 0 | 16 | 25 | 36 |
| Streamed reply | 5 | 1104 | 0 | 17 | 27 | 38 |
| Scroll | 1 | 1994 | 0 | 17 | 25 | 29 |
| Scroll | 2 | 2054 | 0 | 16 | 23 | 27 |
| Scroll | 3 | 2076 | 0 | 16 | 24 | 27 |
| Scroll | 4 | 2060 | 0 | 16 | 24 | 28 |
| Scroll | 5 | 2022 | 0 | 17 | 26 | 29 |

### Android emulator follow-up

On 1 January 2027, the test uses pixel_play, Android emulator, API 36, at 60 Hz.
The display uses 1024 × 2216 pixels at 420 dpi.
The arm64 debug APK loads development JavaScript from Metro. The frame sample uses source `d9a00dfd` with local timing probes.
The test uses Alex Adams and the local Echo Model. The server runs on Instabox through port 3377.

The task sample uses the same stand with the Android input changes for #41 and #215.
The script uses the round 1 text in [Steps for a person](#steps-for-a-person).
It starts each timer before the first action. It stops at the accessibility result or a screenshot that shows the result.
For the connection test, remove the port forward. Leave the app and return to it.
Restore the port forward after the notice. Send the recovery message.

| Task | Completed | Wrong actions in the recorded attempt | Total ms | Result |
|---|---|---|---|---|
| Sign-in | Yes | 0 | 26876 | The Chief of Staff Composer shows. |
| Reply | Yes | 0 | 22102 | Echo answers the message. |
| Approval | Yes | 0 | 18193 | You approved and Done show. |
| Routine | Yes | 0 | 25496 | Morning brief 1 shows in Routines. |
| Failed connection | Yes | 0 | 20667 | The notice shows. Echo answers after the connection returns. |

Each task has one complete sample. The script includes waits for input, screenshots, the keyboard and the tunnel.
These times include the wait between the first visible result and the next observation.
Setup attempts include a missed button and a declined Routine. They do not count as completed samples.
The script cannot measure wrong actions by a person. The physical device and the standalone build remain untested here.

The test resets Android graphics counters before each round and reads them directly after it.
A second session sends `longReply(1)` to Research Bot. The first three setup attempts do not show the full stream.
The table uses the next five attempts with the chat open.
Code Bot has 40 exchanges. Ten 400 ms swipes move 1200 pixels each way per swipe.
The first scroll includes the cost of loading earlier messages.
Compare only with the same emulator and build type. These values cannot predict phone performance.

| Test | Round | Total frames rendered | Janky frames | 50th percentile (ms) | 95th percentile (ms) | 99th percentile (ms) |
|---|---|---|---|---|---|---|
| Streamed reply | 1 | 382 | 13 | 24 | 36 | 69 |
| Streamed reply | 2 | 488 | 4 | 23 | 32 | 42 |
| Streamed reply | 3 | 490 | 2 | 22 | 28 | 34 |
| Streamed reply | 4 | 210 | 12 | 22 | 32 | 48 |
| Streamed reply | 5 | 198 | 25 | 24 | 48 | 150 |
| Scroll | 1 | 466 | 115 | 36 | 97 | 150 |
| Scroll | 2 | 540 | 30 | 29 | 46 | 61 |
| Scroll | 3 | 535 | 8 | 26 | 38 | 44 |
| Scroll | 4 | 531 | 13 | 27 | 40 | 48 |
| Scroll | 5 | 519 | 5 | 25 | 31 | 40 |

## Findings

- Web and Desktop both showed the text of a reply while it arrived. The median of `Text steps` was 26 on web and 25 on Desktop. An earlier version of this record said that web did not. That measurement used development React by mistake. PR #143 repairs the development build.
- On Desktop, the median frame during a streamed reply was much longer than on a still page. The User sees fewer than 60 frames each second during a long reply.
- At the baseline, a Bot creates a Routine without a question. Later versions ask the User first, so the Routine task has one more action.
- WebKitGTK stopped the Desktop page two times when the script signed out after a chat: one time after a reload and one time after `Log out`. The script now starts the application again. Without the test driver, `Log out` on `main` did not stop the page in [74 tries](#log-out-without-the-test-driver).
- `Approval` on Desktop is slower on `main` than at the baseline. The cause is not known. `Reply` is possibly slower. See [Approval and Reply on Desktop](#approval-and-reply-on-desktop).

## Checks on Desktop after the baseline

These checks are for issue #142, on 2026-12-28, on the same box. `main` is commit `8adf502c`, if the text does not name a different commit.

### Log out without the test driver

A script used the real mouse and keyboard events of the X server. The application ran without WebDriver and without its automation flags. Two copies of the application ran at the same time, each with its own User, display, and Secret Service.

One try is: sign in, open the chat, get a reply, and log out. A try is correct if the server gets the sign-out request and the process of the page stays the same. Then the same page must sign in again. This proves that the page is not empty or stopped.

| Way to log out | Tries | Page stopped |
|---|---|---|
| User Menu, after a reply | 18 | 0 |
| Settings, after a reply | 19 | 0 |
| User Menu, while a long reply arrives | 19 | 0 |
| User Menu, after a new start of the application | 18 | 0 |
| **Total** | **74** | **0** |

- With 0 stops in 74 tries, a stop in more than about 4% of the tries is not probable (95% confidence).
- An earlier run of this script typed too fast, so many sign-ins failed. It is not in the table. Its 16 completed tries also had no stop.
- With WebDriver, `main` had no stop in 35 tries: 18 with the User Menu and 17 with a reload.
- With WebDriver, the baseline lost the page in 2 of 2 tries with a reload. The driver got no more answers, and the log had no crash message. The cause is not known. The application does not load the page again when the User logs out.

### Text steps on Desktop

In four runs of `main`, each streamed reply showed 24 to 30 different text lengths. The medians were 28, 25, 27, and 25. So Desktop shows the text while it arrives (#141).

### Approval and Reply on Desktop

See [Approval speed on Linux Desktop](approval-speed.md) for the later comparison and repair in issue #404.

The complete measurement ran four times for each commit, in the order baseline, `main`, baseline, `main`. The table shows the median of five rounds, with the lowest and the highest value.

| Pair | Commit | Stolen CPU time | Approval, wait ms | Request shows | Result shows | Reply, wait ms |
|---|---|---|---|---|---|---|
| 1, not valid | Baseline | 67.3% | 1835 (1750 to 2084) | 776 | 1085 | 506 (425 to 593) |
| 1, not valid | `main` | 35.9% | 846 (518 to 1248) | 342 | 521 | 354 (154 to 436) |
| 2 | Baseline | 32.2% | 552 (505 to 612) | 233 | 323 | 178 (124 to 262) |
| 2 | `main` | 18.4% | 749 (648 to 1194) | 379 | 374 | 223 (176 to 273) |
| 3 | Baseline | 18.1% | 506 (409 to 566) | 192 | 314 | 130 (95 to 153) |
| 3 | `main` | 26.8% | 734 (624 to 874) | 357 | 415 | 214 (123 to 257) |
| 4 | Baseline | 22.5% | 563 (455 to 877) | 239 | 333 | 189 (136 to 250) |
| 4 | `main` | 18.5% | 739 (652 to 795) | 380 | 357 | 235 (182 to 260) |

- **`Approval` is slower.** The medians of the valid runs are 506 to 563 ms at the baseline and 734 to 749 ms on `main`. They do not overlap. The largest part is the time until the request shows.
- **`Reply` is possibly slower.** The medians are 130 to 189 ms and 214 to 235 ms, but the rounds overlap. The shorter test below shows no clear difference.

To find the commit, a shorter test measured 14 commits with 12 rounds of `Reply` and `Approval`. Its times are lower than in the complete measurement, so compare them only with each other. The table has only runs with a stolen CPU time of 35% or less.

| Commit | Approval, median ms of each run | Reply, median ms of each run |
|---|---|---|
| Baseline | 470, 462 | 169, 136 |
| `822845f0` (#95) | 509 | 164 |
| `f76d9213` (#115) | 471 | 160 |
| `fa9bbba3` (#127) | 523 | 140 |
| `ec731db3` (#139) | 519 | 145 |
| `f70b34a8` (#146) | 461 | 123 |
| `35dc2939` (#152) | 502 | 141 |
| `6f8081ee` (#156) | 492 | 97 |
| `6e35e9cc` (#157) | 445, 513, 568 | 83, 142, 143 |
| `88f81231` (#163) | 505, 563 | 129, 96 |
| `c56e6765` (#167) | 610, 604, 638, 547 | 111, 138, 149, 99 |
| `e8764892` (#176) | 565, 665 | 91, 119 |
| `8adf502c` (#179) | 592, 630, 676 | 166, 172, 175 |
| `985ffcc0` (#242) | 649 | 177 |

- The increase is between `6f8081ee` and `8adf502c`. No single merge causes it clearly. `c56e6765` looked slower than `88f81231`, but the two runs directly after each other gave 563 and 547 ms.
- Runs of the same commit differ by up to 123 ms. This is almost as large as the increase, so this box cannot show a small step.
- The time on the server, without a window, shows no clear step.
- One `Approval` makes 25 API requests at the baseline and 41 on `985ffcc0`. The new requests are for `/api/conversations`, `/api/desk`, and the read mark. This can be a part of the cause, but it is not proved: this count was not done for the commits between them.

**Not repaired.** The cause is not known, so a repair is only a guess. The owner must decide if about 0.2 seconds more for each Approval is acceptable. If it is not, first count the requests for each commit in the range. The load of the box does not change that number.

## The same measurement on `main`

This table shows that the script also works on newer code. It used commit `c779f1e` on the same box, on the same day. It is not part of the baseline. The stolen CPU time was 22.2% on web and 17.4% on Desktop.

| Task | Web wait ms | Desktop wait ms |
|---|---|---|
| Sign-in | 190 (134 to 208) | 202 (171 to 213) |
| Reply | 169 (139 to 209) | 203 (150 to 273) |
| Approval | 610 (456 to 692) | 629 (562 to 894) |
| Routine | 309 (269 to 372) | 372 (256 to 625) |
| Failed connection | 2032 (1970 to 2578) | 1972 (1963 to 2090) |

| Frame test | Surface | Median ms | p95 ms | p99 ms | Over 25 ms | Over 50 ms |
|---|---|---|---|---|---|---|
| Still page | Web | 16.7 (16.7 to 16.7) | 16.8 (16.7 to 16.8) | 16.8 (16.8 to 16.8) | 0 (0 to 0) | 0 (0 to 0) |
| Streamed reply | Web | 16.7 (16.7 to 16.7) | 16.8 (16.7 to 16.8) | 16.8 (16.8 to 66.6) | 3 (2 to 17) | 0 (0 to 4) |
| Scroll | Web | 16.7 (16.7 to 16.7) | 16.7 (16.7 to 16.8) | 16.8 (16.8 to 33.4) | 0 (0 to 15) | 0 (0 to 3) |
| Still page | Desktop | 16 (16 to 16) | 17 (17 to 17) | 18 (17 to 19) | 0 (0 to 0) | 0 (0 to 0) |
| Streamed reply | Desktop | 49 (49 to 59) | 73 (66 to 103) | 99 (75 to 131) | 116 (101 to 124) | 54 (51 to 79) |
| Scroll | Desktop | 17 (17 to 23) | 29 (26 to 91) | 34 (31 to 210) | 44 (27 to 129) | 0 (0 to 36) |

## Steps for a person

Use a new account on a local server with the Echo Model. Do not use a real account.

1. Check out the commit. Start `vp run web#emulate` and `vp run web#dev` in two terminals.
2. Open `http://localhost:3000`. Create an account for `Alex Doe`. Save any text as the OpenAI key: no service receives it.
3. The application has no control for the Echo Model. Run this code in the browser console, then load the page again:

   ```js
   const model = { vendor: "openai", model: "duckbot-echo" };
   await fetch("/api/settings/models", {
     method: "PUT",
     headers: { "content-type": "application/json" },
     body: JSON.stringify({ main: { model, effort: "medium" }, background: { model, effort: "low" }, backup: null }),
   });
   ```

   In the Policy of Chief of Staff, select `Ask for changes`.
4. Give the person only the task from the table. Do not help. Start a clock at the first action and stop it at the result.
5. Record the completion, the wrong actions, and the time in seconds.

A wrong action is a click, a key, or a page that does not bring the person nearer to the result. A corrected typing error is not a wrong action.

| Task | Start | Task text | Result |
|---|---|---|---|
| Sign-in | Signed out, on `/sign-in` | Sign in with this email and password. | The chat with Chief of Staff shows. |
| Reply | The chat | Send `Hello from round 1` and wait for the answer. | `Echo: Hello from round 1` shows and Stop is gone. |
| Approval | The chat | Send `/send dana@example.com Launch note 1`. Let the Bot send it. | `You approved` and `Done:` show. |
| Routine | The chat | Send the text below. Then find the Routine in the list of Routines. | `Morning brief 1` shows on the Routines page. |
| Failed connection | The chat | The connection stops. Send `Back in round 1` when it returns. | `Echo: Back in round 1` shows. |

The text for the Routine task:

```text
/tool create_routine {"title":"Morning brief 1","prompt":"Write my morning brief","schedule":"0 7 * * *"}
```

For the failed connection, stop the web server. Start it again when the person reads the notice. On a phone, use airplane mode.

## Steps for mobile

1. Connect one physical Android device. Write down its model, Android version, and screen refresh rate.
2. Check out the commit. Build and install the standalone APK for the local server:

   ```sh
   EXPO_PUBLIC_API_URL=http://localhost:3000 vp run mobile#apk:standalone
   adb install -r <apk>
   adb reverse tcp:3000 tcp:3000
   ```

3. Prepare the account and do the five tasks with the [steps for a person](#steps-for-a-person). The `adb reverse` connection uses the cable, so airplane mode does not stop it. For the failed connection, run `adb reverse --remove tcp:3000`, then add it again.
4. For the streamed reply, send the text of [`longReply(1)`](../../../apps/web/e2e/measure/data.ts) from the web application with the same account. Keep the chat open on the phone.
5. For the scroll, use a chat with 40 messages of `exchange(n)`. Scroll up for four seconds, then down for four seconds.
6. Record each frame test five times. Reset the counter directly before the test, and read it directly after:

   ```sh
   adb shell dumpsys gfxinfo app.duckbot.mobile reset
   adb shell dumpsys gfxinfo app.duckbot.mobile
   ```

7. Copy `Total frames rendered`, `Janky frames`, and the 50th, 95th, and 99th percentile to this page. These numbers show the time to draw a frame. Do not compare them with the numbers of web or Desktop.
