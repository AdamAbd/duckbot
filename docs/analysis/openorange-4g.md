# OpenOrange on a 4 GiB VPS

Test date 16 December 2026. See the [previous capacity trial](openorange-capacity.md) and the [measurements](openorange-4g.json).

## Method

Two separate ComputeSDK Promigence medium instances each had two CPUs, 4,003 MiB of usable RAM and 1,023 MiB of swap.
The trial used the same Duck Bot test bundle, Node 26.15.0, OpenOrange 1.0.9 and Rivet Engine 3.1.2.
Each host used local storage. The target had a different boot identity and an empty data directory.
The test used loopback, one synthetic account and separate BotAgent identities with unique SQLite instruction markers.
The driver used 12 concurrent operations. Each creation included a marker check.
It sampled process memory every 500 ms and at stage boundaries.
PSS includes the Engine, runner and runner child. Available host memory also reflects other processes and the operating system.
The driver measured latency from request start through response validation. Each batch has its own 95th percentile.
No live Model, chat history or scheduled workload contributed to this test.

## Independent backup

The source stopped the runner and Engine after the first 500 Bots and one Task.
The controller copied the encrypted 17,233,920-byte archive to a separate host.
The SHA-256 digest matched on all three systems. Only the target held the private decryption key.
The lab archive included encrypted test credentials. Keep production Secrets separate.
The source resumed service, added ten Tasks and verified each Task by ID.
It then added another 500 Bots. No subsequent backup or replication occurred.

## Stress test

| Source stage | PSS in MiB | Duration | Request p95 |
|---|---:|---:|---:|
| Create first 500 Bots | 1,723.6 | 9.111 s | 274 ms |
| Idle for 15 seconds | 972.2 | — | — |
| Read 500 after restart | 1,317.9 | 8.688 s | 277 ms |
| Create another 500 | 1,819.7 | 14.536 s | 545 ms |
| Idle for 15 seconds with 1,000 Bots | 1,208.0 | — | — |
| Open 500 WebSockets and receive greetings | 1,599.9 | About 35 s | — |
| Read 1,000 markers with sockets, first pass | 1,596.7 | 35.643 s | 1,002 ms |
| Second pass | 1,561.0 | 31.075 s | 794 ms |
| Third pass | 1,595.4 | 31.754 s | 810 ms |

All 3,000 reads passed. All 500 sockets remained open through the three passes.
The driver observed a peak of 1,819.8 MiB PSS. The host retained at least 1,856.7 MiB of available memory.
The samples showed no process swap. The kernel reported no out-of-memory kills.
The result does not establish a maximum Bot count or a latency guarantee.

## Source loss

After 30 idle seconds, 500 sockets remained open and PSS reached 1,295.2 MiB.
The driver resumed reads. The controller requested ComputeSDK instance destruction without an application shutdown or final backup.
The controller waited for destruction confirmation before starting the target.
This simulates loss of the source disk. It does not test filesystem repair after a power failure.

| Event | Seconds from destroy request | Seconds from restore start |
|---|---:|---:|
| Provider confirmed destruction | 6.7 | — |
| Restore started | 8.1 | 0 |
| Readiness succeeded | 11.1 | 3.1 |
| Application checks passed | 12.5 | 4.4 |
| All 500 backup markers matched | 21.7 | 13.7 |
| Audit of later markers finished | 35.7 | 27.7 |

Times use controller and host wall clocks. The target already had the software and archive.
These times exclude failure detection, provisioning, backup download, DNS, public ingress and client reconnection.
The application checks covered D1, KV, R2, Vault access, session reuse, fresh login, the default Bot and Task reads and writes.
The original Task survived. All ten later Tasks were absent from the Task list.
All 500 later marker checks returned false without request errors.
The probe initializes missing identities. It checks saved content and can create empty records during the audit.
The target reached 1,869.6 MiB PSS during that audit. Both sandboxes reported destruction after testing.

See the [replication and automatic recovery trial](openorange-replication.md) for subsequent tests with an external storage host.

## Release decision

Keep OpenOrange in preview. The 4 GiB host handled this short workload.
The saved state was about 225 seconds old when the controller requested destruction. All tested changes after the backup were lost.
The test does not establish a guaranteed recovery point or recovery time.

1. Set an acceptable data loss interval. Test independent replication or more frequent backups against that interval.
2. Repeat under active Turns and scheduled work for 24 hours. Measure latency and memory growth.
3. Include failure detection, a fresh VPS, public ingress and client reconnection in the next drill.
4. Check overdue alarms and external effects for duplicates before enabling scheduled work.
