# Duck Bot transaction recovery with Cloudflare R2

Trial date 16 December 2026. See the [measurements](openorange-r2.json) and [previous replication trial](openorange-replication.md).

## Test boundary

Two ComputeSDK Promigence medium instances used separate disks, two CPUs and 4 GiB of RAM each.
The source ran the previous Duck Bot test bundle with OpenOrange 1.0.9, Rivet Engine 3.1.2 and Node 26.15.0.
The target had the same software and an empty application data directory.
The controller used a separate Cloudflare R2 Standard bucket in APAC through the authenticated local Cloudflare CLI.
The controller used remote R2 operations. No Cloudflare credentials entered the instances.
An independent binary upload and download preserved all 4,096 bytes.

The trial used synthetic data and actual Duck Bot stores. The driver used an authenticated User session.
Task creation, Task edits, Bot settings, Approval denial and Vault writes used the application HTTP API.
A temporary loopback route selected the Chief of Staff from the authenticated session.
It invoked the existing BotAgent message writer, ApprovalStore and Routine engine directly.
The route also compared a digest of the resolved Secret. The evidence contains no Secret values or message bodies.
The trial did not run a Model, execute an approved tool, deliver a message externally or fire a Routine.

## Recovery chain

1. Create a User, session, default Bot and Task. Seed test records in D1, KV and the application object store.
2. Save the initial Engine files and two incremental snapshots. Pause the Engine only for the local file copy.
3. Store encrypted data blocks and file manifests in R2. Download each object and verify its SHA-256 digest.
4. Write three more changes through authenticated APIs. Read each result, encrypt the operation and verify its R2 round trip.
5. Publish the six object digests in a manifest. Keep its digest on the independent controller.
6. Create and read one more Task without replication. Destroy the source without an application shutdown.
7. Wait for ComputeSDK to report source destruction. Fetch the manifest and all six objects again from R2.
8. Rebuild the application files, start the services and wait for a successful data probe.
9. Validate the snapshot, replay the journal and repeat the replay.

The target held the private decryption key. A separate encrypted transfer supplied test credentials, session state and expected identifiers.
The data chain used AES-256-GCM and RSA-OAEP. It excluded the keys and client verification file.
The test stored the Engine files in R2. Duck Bot still used the OpenOrange binding for its own object operations.
The controller did not use native Rivet log replication.

| Snapshot | Encrypted bytes | Engine pause | Upload and readback |
|---|---:|---:|---:|
| Initial state | 102,120 | 8 ms | 6.49 s |
| First writes | 159,526 | 8 ms | 5.34 s |
| Updates and rotation | 71,072 | 7 ms | 6.96 s |

## Journal timing

| Operation | Encrypted bytes | Source readback to verified R2 copy |
|---|---:|---:|
| Task title edit | 540 | 8.37 s |
| Bot settings change | 513 | 7.60 s |
| Approval denial | 511 | 8.35 s |

The timings include ComputeSDK transfers, local CLI startup, upload, download and verification.
The source API acknowledged each write before the controller confirmed its R2 copy.
A source failure in this interval can lose a successful API write.

## Automatic recovery

| Event | Seconds after the destroy request |
|---|---:|
| Controller observed source destruction | 5.6 |
| Controller verified the R2 chain | 13.3 |
| Transfer to the target finished | 16.2 |
| Target rebuilt the files | 17.0 |
| Readiness endpoint succeeded | 50.2 |
| Data probe succeeded after eight failed attempts | 98.5 |
| Authentication and Task checks passed | 102.5 |
| Snapshot audit passed | 102.7 |
| Journal replay finished | 103.1 |
| Repeated replay finished | 103.4 |

The readiness endpoint preceded successful data access by 48.2 seconds.
Engine logs reported a storage lease wait and an Actor startup timeout.
The controller waited for source destruction and data access before it ran application checks.
The times exclude provisioning, public traffic changes, failure detection outside ComputeSDK and client reconnection.

| Check | Observed result |
|---|---|
| Auth and base records | The previous session, fresh login, Chief of Staff, original Task and a new Task passed. |
| Task state | Both additional Task IDs returned the expected titles, including the edited title. |
| Chat | Both message IDs, contents and order matched. |
| Approvals | The saved denial and pending Approval matched their original IDs. Replay denied the pending item. |
| Routine | The ID, title and schedule matched. The test did not verify execution or alarm delivery. |
| Vault | The digest of the recovered value matched the replacement and differed from the original. |
| Settings | The saved instructions matched before replay. The journal applied the later value. |
| Loss control | The source returned a new Task by ID and in the list. The recovered list omitted that Task. |
| Duplicate replay | The driver read all three expected values and issued no second mutation. |
| Conflict | The driver rejected an old settings entry after a new edit. A separate read confirmed the new value. |
| Corruption | The target rejected a one-byte change to a copy of the encrypted journal before writing plaintext. |

## Release decision

Keep OpenOrange in preview. Snapshot recovery preserved the tested records. The journal protected only three selected mutations.
The driver compared current and expected values before each write. Concurrent transactions can change a value between these requests.
The trial did not establish atomic replication, protection for every API response or exactly-once external effects.
The driver used a prepared target and a trusted controller. Loss of both requires a separate recovery procedure.

1. Persist each change and its replication record in the same transaction where the store permits this.
2. Use durable operation IDs and version checks in the write path. Test concurrent edits and interrupted replay.
3. Measure replication lag during an R2 outage. Test recovery with a missing generation and a failed controller.
4. Verify overdue Routine execution, external effects and client reconnects before production use.

The controller removed the eight test objects and the bucket. ComputeSDK confirmed destruction of both instances.

## Evidence format

The JSON uses Unix milliseconds for timestamps. The field `pauseMs` records the Engine pause in milliseconds.
The `events` array records snapshots. The field `size` records encrypted bytes. The field `bytes` includes uncompressed block records and the manifest.
The `written` array records source readback, upload and verification times. The `cut` array records the destroy request and command completion.
The controller can observe destruction before command completion. The `first` and `second` arrays record replay decisions.
