# Phase 3 baseline: task times and frame times

This record shows the application before the Phase 3 visual changes. M24 repeats the [same command](../../testing.md#task-times-and-frame-times) and compares its result with these numbers.

| Item | Value |
|---|---|
| Application commit | `462677d` with the tag `phase-3-baseline` |
| Script commit | `f9922cc` |
| Date | 2026-12-27 |
| Device | Instabox box, template `agent-browser`: AMD EPYC, 4 cores, 8 GB, linux x64 6.18.60-instabox. No GPU. |
| System | Debian 13, Node.js v26.15.1 |
| Stolen CPU time | web 35%, Desktop 34.3% |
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
| Sign-in | 5 of 5 | 3 | 0 | 0 | 298 (258 to 414) | 256 (223 to 362) |
| Reply | 5 of 5 | 2 | 0 | 0 | 301 (241 to 402) | 238 (130 to 302) |
| Approval | 5 of 5 | 3 | 0 | 0 | 822 (667 to 1001) | 696 (579 to 866) |
| Approval: Request shows |  |  |  |  |  | 356 (304 to 473) |
| Approval: Result shows |  |  |  |  |  | 340 (275 to 399) |
| Routine | 5 of 5 | 3 | 0 | 0 | 751 (647 to 860) | 544 (376 to 697) |
| Failed connection | 5 of 5 | 2 | 0 | 0 | 2153 (2115 to 3164) | 2051 (2034 to 2572) |
| Failed connection: Notice shows |  |  |  |  |  | 1580 (1547 to 1626) |
| Failed connection: Connection returns |  |  |  |  |  | 287 (279 to 442) |

| Frame test | Frames | Median ms | p95 ms | p99 ms | Longest ms | Over 25 ms | Over 50 ms | Text steps | Distance px |
|---|---|---|---|---|---|---|---|---|---|
| Still page | 181 (181 to 181) | 16.7 (16.7 to 16.7) | 16.7 (16.7 to 16.8) | 16.8 (16.8 to 16.8) | 16.8 (16.8 to 16.8) | 0 (0 to 0) | 0 (0 to 0) |  |  |
| Streamed reply | 382 (329 to 415) | 16.7 (16.7 to 16.7) | 16.8 (16.8 to 16.8) | 66.7 (33.4 to 100) | 100 (50 to 133.4) | 14 (6 to 15) | 5 (0 to 9) | 1 (1 to 1) |  |
| Scroll | 389 (319 to 392) | 16.7 (16.7 to 16.7) | 33.4 (33.4 to 50) | 116.6 (100 to 133.3) | 166.5 (116.6 to 316.7) | 48 (40 to 73) | 11 (10 to 14) |  | 23997 (23996 to 23999) |

## Desktop on Linux

| Task | Completed | Actions | Retried actions | Error messages | Total ms | Wait ms |
|---|---|---|---|---|---|---|
| Sign-in | 5 of 5 | 3 | 0 | 0 | 381 (307 to 1241) | 205 (174 to 331) |
| Reply | 5 of 5 | 2 | 0 | 0 | 321 (294 to 334) | 136 (97 to 161) |
| Approval | 5 of 5 | 3 | 0 | 0 | 753 (670 to 859) | 478 (430 to 527) |
| Approval: Request shows |  |  |  |  |  | 184 (159 to 223) |
| Approval: Result shows |  |  |  |  |  | 294 (267 to 306) |
| Routine | 5 of 5 | 3 | 0 | 0 | 937 (878 to 1133) | 468 (403 to 523) |
| Failed connection | 5 of 5 | 2 | 0 | 0 | 2132 (2074 to 2220) | 1982 (1896 to 1988) |
| Failed connection: Notice shows |  |  |  |  |  | 1517 (1515 to 1528) |
| Failed connection: Connection returns |  |  |  |  |  | 303 (286 to 308) |

| Frame test | Frames | Median ms | p95 ms | p99 ms | Longest ms | Over 25 ms | Over 50 ms | Text steps | Distance px |
|---|---|---|---|---|---|---|---|---|---|
| Still page | 185 (178 to 185) | 16 (16 to 16) | 18 (17 to 24) | 20 (19 to 28) | 23 (19 to 28) | 0 (0 to 6) | 0 (0 to 0) |  |  |
| Streamed reply | 125 (118 to 137) | 55 (49 to 70) | 93 (72 to 126) | 107 (77 to 165) | 112 (79 to 196) | 121 (108 to 128) | 79 (58 to 93) | 27 (26 to 32) |  |
| Scroll | 295 (251 to 428) | 24 (17 to 26) | 49 (31 to 64) | 64 (37 to 105) | 72 (52 to 146) | 125 (60 to 133) | 12 (1 to 34) |  | 23958 (23892 to 23982) |

Desktop on macOS and Windows is **Not measured**.

## Differences between runs

The baseline commit was measured three times on this box on the same day. The table shows the median of each run. The last value is the published run. The first two runs did not record the stolen CPU time.

| Number | Web | Desktop |
|---|---|---|
| Sign-in, wait ms | 221, 177, 256 | 216, 232, 205 |
| Reply, wait ms | 228, 169, 238 | 153, 159, 136 |
| Approval, wait ms | 586, 582, 696 | 505, 519, 478 |
| Routine, wait ms | 408, 388, 544 | 490, 506, 468 |
| Failed connection, wait ms | 2031, 1969, 2051 | 1957, 2010, 1982 |
| Streamed reply, median ms | 16.7, 16.7, 16.7 | 45, 48, 55 |
| Scroll, median ms | Not valid, 16.7, 16.7 | 17, 16, 24 |
| Streamed reply, p95 ms | 16.8, 16.8, 16.8 | 61, 66, 93 |
| Scroll, p95 ms | Not valid, 33.3, 33.4 | 29, 26, 49 |
| Streamed reply, p99 ms | 66.7, 50, 66.7 | 73, 93, 107 |
| Scroll, p99 ms | Not valid, 100, 116.6 | 36, 30, 64 |

- A change in M24 has a meaning only if it is larger than these differences.
- The first web scroll is not valid, because an older version of the script scrolled differently.
- The host does not always give the box its full CPU. In the published runs, the box did not get about one third of the CPU time that it wanted. In a slow period on the same day, this part was about 60%. Then `Reply` and `Approval` took three to four times longer with the same commit.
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

## Findings

- **The web application did not stream the reply.** In Chrome, only `Working` showed until the reply was complete. Then the full text appeared at one time, so `Text steps` is 1. Desktop showed the text while it arrived. Commit `1c7de3b` of `main` has the same behavior. After a repair, the web numbers of `Streamed reply` describe different work.
- On Desktop, the median frame during a streamed reply was much longer than on a still page. The User sees fewer than 60 frames each second during a long reply.
- At the baseline, a Bot creates a Routine without a question. Later versions ask the User first, so the Routine task has one more action.
- WebKitGTK stopped the Desktop page two times when the script signed out after a chat: one time after a reload and one time after `Log out`. The script now starts the application again. A person must check `Log out` on Linux, because the test driver can be the cause.
- `Approval` and `Reply` on Desktop waited longer on two later commits of `main` than in all three baseline runs. The cause is not known. M24 must look at this again.

## The same measurement on `main`

This table shows that the script also works on newer code. It used commit `1c7de3b` on the same box, on the same day. It is not part of the baseline. The stolen CPU time was 32% on web and 24.8% on Desktop.

| Task | Web wait ms | Desktop wait ms |
|---|---|---|
| Sign-in | 202 (191 to 323) | 198 (187 to 347) |
| Reply | 290 (212 to 375) | 254 (219 to 297) |
| Approval | 952 (607 to 2467) | 808 (704 to 891) |
| Routine | 567 (467 to 729) | 441 (365 to 648) |
| Failed connection | 2109 (2015 to 2832) | 2057 (1984 to 2115) |

| Frame test | Surface | Median ms | p95 ms | p99 ms | Over 25 ms | Over 50 ms |
|---|---|---|---|---|---|---|
| Still page | Web | 16.7 (16.7 to 16.7) | 16.7 (16.7 to 16.8) | 16.8 (16.8 to 16.8) | 0 (0 to 0) | 0 (0 to 0) |
| Streamed reply | Web | 16.7 (16.7 to 16.7) | 16.8 (16.8 to 33.4) | 83.4 (33.4 to 116.6) | 17 (8 to 19) | 9 (2 to 14) |
| Scroll | Web | 16.7 (16.7 to 16.7) | 33.4 (33.4 to 100) | 100 (100 to 283.3) | 40 (30 to 81) | 9 (9 to 26) |
| Still page | Desktop | 16 (16 to 16) | 17 (17 to 18) | 19 (17 to 20) | 0 (0 to 1) | 0 (0 to 0) |
| Streamed reply | Desktop | 58 (49 to 85) | 93 (64 to 287) | 114 (74 to 432) | 105 (88 to 120) | 79 (54 to 87) |
| Scroll | Desktop | 17 (17 to 26) | 32 (26 to 63) | 38 (33 to 76) | 80 (28 to 144) | 1 (0 to 23) |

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
