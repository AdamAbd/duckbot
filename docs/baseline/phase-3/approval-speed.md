# Approval speed on Linux Desktop

[Issue #404](https://github.com/AdamAbd/duckbot/issues/404) sets a limit of 30 ms above the baseline.
The repair meets this limit for the click and for the two waits together.

## Results

Each cell shows the median and range of 18 rounds in milliseconds.
The last column counts Sidebar renders between the click and the next frame after the result.

| Build | Reply | Request shows | Click to result | Sum of both waits | Sidebar renders |
| --- | --- | --- | --- | --- | --- |
| Baseline `462677d3` | 114.5 (88–180) | 137.5 (106–183) | 220 (203–239) | 357.5 (312–407) | 28 (25–31) |
| Main `a9fe7280` | 125 (68–181) | 213 (167–308) | 238 (213–293) | 463.5 (383–601) | 28 (25–33) |
| Main with the Sidebar change | 117.5 (87–180) | 164 (124–211) | 216.5 (167–282) | 381.5 (311–460) | 3.5 (3–7) |

The [earlier measurement](measurements.md#approval-and-reply-on-desktop) adds the waits before and after the click.
This session shows a 106 ms difference in that sum on main.
The larger difference comes before the click.
The click alone already meets the limit on main.
The repair reduces the combined median by 82 ms and leaves a 24 ms difference.
Each sum uses the two waits from one round.

## Cause

Each chat update makes `AppPage` render the Sidebar again, even when the Sidebar shows the same data.
The baseline also does this.
Commit `cfc396f6` puts the main navigation in the Sidebar.
Commit `0743c1f3` adds conversation updates for unread counts and Approval status.
Commit `c831d55e` adds the creation menu.
All this work repeats during a Turn.
The comparison isolates repeated Sidebar work on main. It does not identify a single historical merge that explains the full earlier difference.

Only the repair wraps `Sidebar` in React `memo`.
The active destination, navigation, Desk and conversation subscriptions still update the Sidebar.
The server checks and saves the decision as before.
The test in `approval-requests.test.tsx` counts three unnecessary renders for the pending Approval on main and zero with the repair.
It also checks the answer, the subsequent Sidebar changes and the same 20 API requests as issue #246.

## Method

On 2027-01-01, one locked Linux box runs all nine blocks with WebKitGTK 2.54.5 and wry 0.58.2.
Each build uses its own production interface, local Worker, Echo Model and empty database with the same sample Bots.
The Tauri shell uses the Rust code from main with debug symbols off.
The window measures 1440 × 900 pixels.
The driver checks for production React.

1. Use the [Linux setup](../../testing.md#run-the-measurement-on-a-linux-box) and the measurement driver from main.
2. Start each block with a new session and sign in once.
3. Run Reply and Approval from `e2e/measure/tasks.ts` seven times. Exclude the first pair for warm-up.
4. Record the wait after sending the message until the Approve button appears.
5. Start the page clock immediately before the Approve button click.
6. Observe the new saved decision and the new `Done:` text with a mutation observer.
7. Stop at the first animation frame with both results and no Stop button.
8. Record the next frame as a check for a paint opportunity. It cannot confirm the physical display time.
9. Count calls to `ChatThread` and `Sidebar` during the click and through that next frame.

Temporary probes record timing and counts. The standard five-task command stays unchanged.
Each row gives six rounds. All blocks stay below the 35% limit for CPU time lost.

| Order | Build | CPU lost | Request median | Click median | Sum median |
| --- | --- | --- | --- | --- | --- |
| 1 | Baseline | 2.2% | 140 | 219.5 | 361.5 |
| 2 | Main | 4.1% | 222.5 | 238 | 466 |
| 3 | Repair | 5.6% | 170 | 222.5 | 391 |
| 4 | Main | 10.5% | 222.5 | 256.5 | 484.5 |
| 5 | Repair | 3.1% | 141 | 216 | 345 |
| 6 | Baseline | 2.9% | 144 | 221.5 | 366.5 |
| 7 | Repair | 3.0% | 159 | 204 | 368 |
| 8 | Baseline | 13.7% | 135 | 217.5 | 356.5 |
| 9 | Main | 0.8% | 176.5 | 223.5 | 405.5 |

## Events after the click

Times are median offsets in milliseconds. Fetch includes the wait for the interface to process the response headers.
The first socket event can belong to earlier work.

| Build | Fetch starts | First socket event | Decision shows in the document | Fetch headers | Done text | Next frame |
| --- | --- | --- | --- | --- | --- | --- |
| Baseline | 6 | 31 | 43 | 74.5 | 100.5 | 253 |
| Main | 7.5 | 30 | 46 | 124.5 | 159 | 285 |
| Repair | 5 | 28.5 | 40.5 | 85 | 118 | 264 |

Main and the repair both start a median of 11 requests during the probe.
The median number of chat renders changes from 28.5 to 36.
The Sidebar skips the repeated work even when the chat renders more often.
Only the scroll fade runs at the result frame in all 54 measured rounds. The repair keeps it.

## Separate server check

A second session measures the Approval POST at the local proxy, from the request to the first response bytes.
After one warm-up, main takes 50, 58 and 63 ms.
The repair takes 92, 69 and 82 ms. The baseline takes 93, 45 and 36 ms.
These small samples show no server speed improvement. They do not enter the nine blocks above.

Two short diagnostics also record click times. Each uses one block of three measured rounds per build.
The first gives 207 ms at baseline, 228 ms on main and 203 ms with the repair.
The proxy check gives 238 ms at baseline, 273 ms on main and 289 ms with the repair.
The latter misses the limit. Its baseline ranges from 236 to 559 ms.
These checks show why the comparison uses repeated blocks with different build orders.
