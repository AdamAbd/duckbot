# OpenOrange incremental replication and automatic recovery

Test date 16 December 2026. See the [previous loss drill](openorange-4g.md) and the [measurements](openorange-replication.json).

## Scope

Each drill used three ComputeSDK Promigence medium instances with separate disks, two CPUs and 4 GiB of RAM each.
One instance ran Duck Bot. One stored encrypted files. One waited with the software and test credentials available.
The trial reused the previous Duck Bot test bundle, Node 26.15.0, OpenOrange 1.0.9 and Rivet Engine 3.1.2.
A temporary controller ran outside the instances. No production data or public ingress participated.

The controller implemented periodic incremental snapshots. This experiment did not use native log streaming, synchronous replication or a managed object store.
The external disk survived the loss of the source. Its own failure would remove the only recovery chain.
A separate encrypted transfer supplied test credentials to the target. Only the target held the private decryption key.

## Replication procedure

1. Create 500 synthetic Bot markers and one Task. Read each result before recording success.
2. Pause the standalone Engine and copy its local log and object files. Resume the Engine immediately after the copy.
3. Split files into 128 KiB blocks. Record their SHA-256 hashes and file order in a complete manifest.
4. Compress new blocks and the manifest. Encrypt each generation with AES-256-GCM and wrap its key with RSA-OAEP.
5. Transfer the encrypted file through the controller. Check its digest on the storage host.
6. Flush the files and publish the latest generation number. Only then update the source block index.
7. Add 25 markers and one Task per batch. Wait three seconds before each subsequent snapshot.
8. Destroy the source after the fourth additional batch. Omit the final shutdown and backup.

The writer waited for each previous transfer. The test did not measure overlapping writes during snapshots or sustained replication throughput.
The Engine pause does not guarantee application consistency. No application flush preceded the copies.

| Generation | Saved markers | Encrypted bytes | Engine pause | Capture to storage confirmation |
|---|---:|---:|---:|---:|
| Base | 500 | 13,376,575 | 21 ms | 43.13 s |
| 1 | 525 | 5,200,167 | 19 ms | 13.35 s |
| 2 | 550 | 1,203,584 | 20 ms | 6.31 s |
| 3 | 575 | 932,661 | 24 ms | 6.60 s |

Base timing includes controller setup. The pause only measures the local copy window.
These timings do not establish a guaranteed replication interval.

## Recovery from incremental snapshots

An independent controller polled ComputeSDK for confirmed source destruction. It did not start a second writer on a timeout.
It selected generation 3 and verified the entire chain on the storage host and target.
The transfer included 20,725,760 bytes. The controller held no persistent copy of the chain.

| Milestone | First drill from destroy request | Repeat from controller start |
|---|---:|---:|
| Controller observed source destruction | 4.7 s | 1.7 s |
| Download finished | 30.2 s | 30.7 s |
| Files assembled | 31.3 s | 32.0 s |
| Readiness endpoint succeeded | 64.6 s | 65.5 s |
| D1, KV and R2 probe passed | 110.7 s with manual retry | 113.9 s automatically |
| Application checks passed | No separate timestamp | 115.8 s |
| Marker audit finished | 154.1 s | 153.6 s |

The first application check timed out after 30 seconds. A manual retry succeeded without a service restart.
The repeat used the same archive and an empty data path. The source was already gone.
The updated controller waited for a data probe. Eight attempts failed before the probe passed.
The readiness endpoint preceded successful data access by 48.4 seconds in the repeat.
Engine logs reported a storage lease wait. They also reported a delayed Actor and an expired gateway request.
The checks covered session reuse, fresh login, Vault access, the default Bot and Task reads and writes.

Both audits found all 575 saved markers and four saved Tasks. Neither found the last 25 markers or the fifth Task.
The final snapshot started 9.3 seconds before the destroy request. The last batch passed source checks 0.7 seconds before destruction started.
A snapshot can lose a confirmed write even when its age is below the recovery point objective.

## Per-write journal and automatic replay

A new source used a small, clean backup with one account and one Task.
The target retained its software and decryption key. The controller used empty application and storage paths.
Each operation set a distinct Bot marker and changed the same Task title through the authenticated API.
The driver verified the marker and Task on the source. It then appended a sequence number on the external host.
The driver acknowledged the operation only after a disk flush and a record count check.
The journal stored only synthetic sequence numbers. The test generated each operation from its number.

Eight operations received this external confirmation. A ninth passed source readback only.
The test deliberately omitted the ninth journal entry before source destruction.
Duck Bot itself still acknowledged local requests before the journal write. The test driver provided the extra confirmation.

| Milestone | Seconds from destroy request |
|---|---:|
| Controller observed source destruction | 5.7 |
| Backup and journal downloaded | 13.1 |
| Readiness endpoint succeeded | 15.9 |
| Data probe succeeded | 16.0 |
| Replay and validation finished | 16.9 |

The controller restored the backup and replayed the eight operations in order without manual intervention.
All eight markers matched. The original Task had the eighth title. The ninth marker was absent.
A new write and readback also passed after recovery.
The driver took 1.31 to 1.59 seconds per confirmed operation, including two ComputeSDK calls.
The small archive contained 819,200 bytes. Its recovery time cannot predict recovery for 600 Bots.

## Release decision

See the [Cloudflare R2 drill](openorange-r2.md) for authenticated mutations, duplicate replay and conflict checks.

Keep OpenOrange in preview. The journal covered only deterministic marker and Task updates.
The trial cannot guarantee zero loss for ordinary API responses, alarms, arbitrary database changes or external effects.
The storage host had one disk. The controller required ComputeSDK to report destruction.
A network partition, an unresponsive host or a failed controller needs separate tests.
Times exclude provisioning, public traffic changes and client reconnection. They use wall clocks from the controller and hosts.

1. Require a successful data probe before routing traffic. Retain bounded retries for transient failures.
2. Test a durable journal with stable operation identifiers and duplicate suppression. Include interrupted replay and unavailable storage.
3. Verify behavior under concurrent writes and measure latency with a direct storage connection.
4. Test independent storage redundancy, incomplete chains, key recovery and rejection of a stale writer.
5. Test alarms, external effects, public traffic changes and client reconnection before release.

## Measurement fields

The JSON uses Unix milliseconds for event times. Durations use milliseconds.
The first drill uses `events`, `faulttime`, `watchlog` and `first`. The repeat uses `watchlog2` and `second`.
The journal drill uses `writes`, `jcut`, `jwatch` and `journal`.
Both destroy arrays record the request and command completion. The independent watcher can observe destruction before command completion.
The field `ack` records batch readback. The field `externalAck` records journal confirmation.
The field `bytes` includes the uncompressed manifest and new block records. The field `encryptedBytes` gives the transfer size.
Marker ranges exclude the upper bound. Each audit row covers the interval since the previous upper bound.
