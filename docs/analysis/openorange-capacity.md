# OpenOrange capacity and VPS recovery

Test date 16 December 2026. See the [compatibility trial](openorange.md) and [Phase 3 proposal](../roadmap/phase-3.md).
The [measurements](openorange-capacity.json) contain no credentials, Bot content or raw runtime logs.

## Test conditions

Two ComputeSDK Promigence xlarge sandboxes used separate Linux boots and separate disks.
Each provided eight CPUs and approximately 16 GiB of RAM. Only one host served requests at a time.
The lab used Node 26.15.0, OpenOrange 1.0.9 and Rivet Engine 3.1.2.
One standalone Engine stored its log and object files on local disk.
One OpenOrange runner used `orange serve` with production bindings on loopback.
The test reused the compiled Duck Bot bundle from the previous trial with deferred authentication initialization.
A temporary wrapper provided test operations. No public URL or live Model was used.

Each synthetic Bot had a distinct BotAgent identity, a SQLite schema, default settings and a unique instruction marker.
The driver initialized six Bots concurrently and checked each marker. It kept the same runner across all stages.
The fixtures had no message history, active Turns, Model requests or scheduled workload.
The trial did not create 500 separate User accounts. One separate account tested application recovery.

## Idle memory

The driver read Linux `smaps_rollup` for the Engine, OpenOrange and its child process.
Proportional set size (PSS) divides shared pages between processes. Resident set size (RSS) counts shared pages in each process.
All values use MiB. Totals use unrounded measurements. The table excludes the driver and operating system.

| Bots | PSS after creation | Engine after 15 s | Runner after 15 s | Total PSS after 15 s | RSS after 15 s |
|---:|---:|---:|---:|---:|---:|
| 1 | 483.6 | 167.6 | 301.4 | 469 | 538.1 |
| 10 | 434.9 | 179.2 | 247.1 | 426.3 | 497.9 |
| 50 | 548.9 | 237.7 | 289.6 | 527.3 | 598.9 |
| 100 | 630.8 | 275.2 | 319 | 594.2 | 666 |
| 250 | 1070.4 | 432.4 | 375.6 | 808 | 880.7 |
| 500 | 1314.5 | 518.8 | 440.4 | 959.3 | 1031.9 |

The timing starts when each batch finishes. Earlier Bots have more idle time.
The observed increase from 1 to 500 Bots was 490.3 MiB after 15 seconds.
This is a single increasing load trial. Do not extrapolate a fixed cost per Bot.

## Restart and WebSocket tests

The ComputeSDK command limit stopped the first Engine after the 500 Bot measurement at 15 seconds.
The Engine logged a service shutdown. The trial restarted the Engine and runner with the same disk.
All 500 unique instruction markers matched. A separate driver opened WebSockets to 100 distinct Bots and waited for their greetings.

| After restart | Total PSS in MiB | Interpretation |
|---|---:|---|
| Before reading the Bots | 487.0 | Warm service with data on disk |
| After reading 500 Bots | 1,535.1 | Six concurrent requests. The sweep took about six seconds |
| After 45 idle seconds | 1,052.2 | No client sockets |
| After 45 seconds with 100 sockets | 1,088.9 | All 100 connections stayed open |
| 45 seconds after closing all sockets | 959.5 | This sample cannot establish a memory leak |

The difference between the two 45-second samples was 36.7 MiB. Allocator behavior and cache changes also affect that difference.
No sampled process used swap. Short spikes between samples remain possible.
The first initialization produced 3,000 SQLite error records from six schema checks per Bot.
The Agents SDK uses a zero-row query to detect missing legacy tables. No other runner errors occurred during this load test.
Classify the specific schema checks separately from database failures. Keep other SQLite errors visible.

## Replacement host drill

The target had a separate boot identity, an empty data path and the same Worker bundle.
The source and target never served the workload together.
The single-host test used synthetic records and a fixed loopback origin. It did not exercise DNS, TLS or a load balancer.


The driver stopped the runner and Engine before it copied the data.
The source contained 208,163,581 bytes of data. The encrypted test archive contained 22,364,160 bytes.
The archive included separate encrypted parts for data, test Secrets and test client state.
Only the target had the private decryption key. The archive and all part checksums matched.
Keep production Secrets and client credentials separate from data backups.

| Milestone | Seconds from shutdown request | Seconds from target restore |
|---|---:|---:|
| Both source processes stopped | 12 | — |
| Archive ready | 13 | — |
| Target started restoration | 81 | 0 |
| Readiness endpoint returned success | 83 | 2 |
| Application checks passed | 84 | 3 |
| All 500 Bot markers matched | 108 | 27 |

The 68-second interval includes two ComputeSDK transfers through the controller, checksum verification and manual coordination.
The target already had the binaries and bundle. These times exclude VPS provisioning and traffic changes.
The checks covered D1, KV, R2, Vault access, the previous session, a new login and the Chief of Staff.
The driver read an existing Task, created another Task and read it again.
The target used 1,223.5 MiB PSS after the sweep and 916.3 MiB 37 seconds later.
Both sandboxes reported destroyed after the test.

## Release decision

Keep OpenOrange in preview. A planned stop preserved the tested records. The trial cannot establish a recovery point after sudden disk loss.
See the [4 GiB stress test and source loss drill](openorange-4g.md) for the follow-up results. The 16 GiB results cannot establish a minimum VPS size.
Include the operating system, ingress and backup processes in the next memory budget.

1. Run 500 Bots for 24 hours with message history, repeated socket cycles, concurrent Turns and scheduled work.
2. Record memory growth, request latency, process restarts and out-of-memory events under a 4 GiB limit.
3. Remove the source without a clean stop. Restore the latest independent backup and count missing or repeated writes.
4. Test public ingress, session renewal, reconnects and overdue alarms. Verify each external effect occurs once.
5. Measure provisioning and traffic changes before setting a recovery time objective.
