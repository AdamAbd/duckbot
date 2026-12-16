# OpenOrange compatibility trial

Research date 16 December 2026. See [Phase 3, M12](../roadmap/phase-3.md#m12--test-a-second-provider).
This proposal keeps the Cloudflare deployment and the current package boundaries.
Test a new installation before any data transfer. No production deployment or migration took place.

## Evidence

The trial uses the working tree based on `f696b51`. Local edits were present.
The installed Agents SDK is 0.35.1. The web package uses cf 1.1.0 and Cloudflare Vite plugin 2.0.3.
The local trial uses [OpenOrange 1.0.9](https://www.npmjs.com/package/open-orange/v/1.0.9) and Node 26.15.0.
The [source review](https://github.com/rivet-dev/open-orange/tree/a1e9654f283f1a34ca8b1d7e849b36192fa07cd6) covers 1.0.10-rc.1. Treat its documentation separately from the installed release.

## Promigence integration results

On 16 December 2026, the adapted web suites passed 126 checks across 11 files.
This total combines the latest results per suite. It excludes extra experiments and superseded runs.
The [sanitized test report](openorange-promigence.json) includes test names and results from each attempt.
The first pass had 119 passes, six failures and one skipped screenshot test.

| Suite | Final passes | Coverage |
|---|---:|---|
| slice | 3 | Sign-up, Vault, streaming with emulate, cookie, bearer and single-use tickets |
| m2 | 18 | Approval, Stop, redaction, integration fakes and native authentication callbacks |
| m3 | 13 | Desktop Pairing, relay and simulated Computer and Coding Agent work |
| f1, f2, f3 | 14 + 10 + 11 | Browser onboarding, chat, Skills, settings, Memory, Routine and Dreaming |
| p2a, p2a-browser | 20 + 6 | Multiple Bots, Group, Channel, Handoff and isolation |
| p2b, p2b-browser | 14 + 10 | MCP OAuth, PKCE, consent, revocation, Task claims and Lease expiry |
| p2c as emaildev | 7 | Email sender rules, Approval, duplicate delivery, limits and Theme |

### Test environment and adaptations

ComputeSDK CLI 2.7.15 provisioned one managed Promigence xlarge sandbox with Debian 12 on x86-64.
The trial used Node 26.15.0, OpenOrange 1.0.9, Vitest 4.1.12 and headless Chrome 159.
The sandbox was destroyed after the tests. No production account, paid Model or live third-party integration participated.

The web build ran in a temporary workspace copy with deferred Better Auth initialization.
The sandbox ran the compiled bundle through orange dev with a generated Wrangler manifest and six D1 migrations.
The temporary test launcher replaced the original workerd server startup. It used development bindings and fresh local Secrets.
The browser suites used agent-browser. The tests used emulate, the Echo Model and the existing service fakes.
The repository retains the Cloudflare launcher. The temporary launcher and test-only instrumentation are outside the product.

- F1 timed out on the Save button for a masked Secret. An unchanged retry passed. The cause remains unknown.
- F2 expected a plain log line. Decode the OpenOrange JSON log envelope before checking the Skill event.
- The F2 repeat enabled the optional screenshot test. All ten tests passed.
- P2C sent mail to the workerd path. Four tests failed. Use the OpenOrange path `/cdn-cgi/handler/email` for the fixture.
- With strict sender checks, the original unsigned fixture failed as expected. Two dependent tests also failed.
- The standard development configuration passed all seven checks. A separate strict run passed eight checks with synthetic authentication results.
- The strict run included rejection of a missing authentication result. No live sender verification took place.
- Production must authenticate the inbound gateway and trust only authentication results that the gateway supplies.

### Lifecycle experiments

| Experiment | Observation | Limit |
|---|---|---|
| Idle WebSocket | After 16 seconds, the in-memory BotAgent instance ID changed. The connection ID stayed the same | This proves instance replacement. It does not prove that the Rivet Actor released its resources |
| Overdue alarm | The test scheduled a callback 12 seconds ahead and killed the process group after 1.8 seconds. The server returned 3.710 seconds after the deadline | One callback wrote to SQLite 6.873 seconds after the deadline. The count stayed at one through the final check |
| Transient callback failure | In a separate run the server restarted 8.083 seconds before the deadline. The first callback wrote a row and threw | Two attempts wrote rows 2.801 and 2.885 seconds after the deadline. Deduplicate external effects across attempts |
| Authentication restart | Cookie and bearer requests returned 200 before logout after a forced restart. Both returned 401 after logout | Same encryption keys and disk. No key rotation or host replacement |
| Pending Approval | After 15.5 idle seconds, an authenticated socket started a simulated send. The test killed the runtime while the Approval was pending | After reconnect, the same Approval remained. One action completed. The second answer returned 409 |

The alarm tests used an instrumented BotAgent with an isolated callback and a real wall clock.
They did not inject failures into fireRoutine, heartbeat or dream. Keep fake clocks for their timezone and daylight saving tests.
The Approval experiment ran one selected M2 test. Its other 17 tests ran in the standard suite.
The strict Email and Approval experiments do not add nine distinct tests to the reported total.

### Release decision

Continue with preview only. Require the independent Cloudflare KV Policy check for scheduled Coding Agent Runs.
The [capacity trial](openorange-capacity.md) verified a planned restore on a separate VPS with `orange serve`.
The [4 GiB trial](openorange-4g.md) recovered the backup after source destruction. All later test writes were lost.
The [replication trial](openorange-replication.md) recovered all eight updates that the external journal confirmed.
The test driver controlled confirmation. Production requests still lack this protection.
The [Cloudflare R2 drill](openorange-r2.md) recovered application data and replayed three authenticated mutations in 103.1 seconds.
The test driver skipped repeated writes. One Task outside the recovery chain was lost.
Test sustained memory use, concurrent writes and public ingress separately.
Test a crash between an external effect and its durable receipt. A successful retry can repeat an earlier effect.
Add the verified launcher changes to a maintained test target before using these results as a release gate.

## Initial local trial

Continue the compatibility trial before rewriting the Bot host. Keep this deployment in preview.
The main risks are startup order, socket recovery, alarm delivery and Policy enforcement.

A temporary wrapper called the built classes on loopback with synthetic identities. It provided no public endpoints.
The trial used a temporary Wrangler manifest, fresh test keys and local storage. Email and Vectorize were absent.
The trial did not use a live Model or a production account. The wrapper and generated configuration are not part of the product.

| Local check | Observed result | Scope |
|---|---|---|
| Web build and startup | The production bundle started with a translated manifest and test Secrets | The original cf manifest was not used directly |
| HTTP | The root page and one CSS asset returned 200. Anonymous access to /api/me returned 401 | No signed-in browser or native client test |
| D1 | All six migrations from 0000 through 0005 applied. A scalar query returned 1 | Empty local database only |
| KV and R2 | Both returned the stored test value | No expiration, concurrency or multipart test |
| BotAgent, UserHub and DesktopRelay | listMessages, listVendors and listDesktops returned successfully | One read per class |
| GroupDO and ChannelDO | Both rejected missing records. Both returned state after configuration | Synthetic records without active members |
| BotAgent WebSocket | Upgrade returned 101. The Bot sent hello and rejected an invalid frame after 12.5 idle seconds | Direct fixture connection. No proof of Actor sleep, authenticated upgrade or restart recovery |
| Better Auth and MCP | Startup resource creation failed before the Durable Object registry was ready, even after migrations | The session endpoint still returned 200. This alone cannot verify MCP readiness |

### Startup experiment

[Authentication](../../apps/web/src/server/auth.ts) initializes Better Auth when the module loads.
A second isolated build deferred Better Auth initialization until first use. The Worker bundle still loaded normally.
The startup error disappeared. The oauth_resource row count changed from zero to one after the first session request.
The HTTP and class checks passed again. This experiment did not change application code in the workspace.

Use a cached auth factory after bindings become available. Test concurrent first requests and confirm one resource per issuer.
Verify MCP discovery, authorization, token exchange and revocation before release.
Keep Desktop and mobile callback validation. Test the existing Cloudflare target for regressions.

## Required changes in order

### 1. Generate a second deployment manifest

Keep [cloudflare.config.ts](../../apps/web/cloudflare.config.ts) and [Vite](../../apps/web/vite.config.ts) as the source for both builds.
The production build writes `.cloudflare/output/v1/workers/default/worker.config.json`, a bundle and static assets.
The bundle exports the Worker and all five classes. OpenOrange expects Wrangler configuration.
Generate a separate manifest from the output. Do not maintain a second manual resource list.

- Map the bundle entry, assets directory, compatibility date, flags and text values.
- Map each class to a binding and a SQLite class migration. Keep the class names stable.
- Map DB, KV and R2. Apply the six D1 migrations in order on an empty database.
- Inject authentication, Vault, push and OAuth Secrets separately. Never copy production Secrets into the build.
- Omit VECTORIZE for the SQLite trial. Fail the build on an unknown binding.
- Compare output after every cf upgrade. Verify SSR, static asset paths, route errors and OAuth callbacks.

### 2. Verify the host before changing the harness

[OpenOrange](https://openorange.dev/docs/bindings/durable-objects/) maps each Durable Object to a Rivet Actor.
The upstream [Agents example](https://github.com/rivet-dev/open-orange/blob/a1e9654f283f1a34ca8b1d7e849b36192fa07cd6/packages/cloudflare-conformance/real-projects/agents/result.json) passed SQL, RPC, schedules and restart tests on an earlier revision.
One sleep test failed because an Actor stayed awake. This result does not establish Duck Bot compatibility.

| Duck Bot component | Dependency | Test that must pass |
|---|---|---|
| [BotAgent](../../packages/harness/src/bot/bot-agent.ts) | Agent initialization, SQLite, WebSocket frames and keepAliveWhile | Stream a fake Turn, disconnect, resume, steer and Stop. Preserve the same thread and Approval |
| [UserHub](../../packages/harness/src/hub/user-hub.ts) | Agent RPC, Vault and Desk | Restart and read a synthetic encrypted record. Check isolation between Users |
| [GroupDO](../../packages/harness/src/groups/group-do.ts) and [ChannelDO](../../packages/harness/src/channels/channel-do.ts) | Agent RPC, broadcasts and background work | Reconnect two clients during a round. Check message order and duplicate delivery |
| [DesktopRelay](../../packages/harness/src/relay/desktop-relay.ts) | Raw Durable Object, socket tags, attachments and automatic replies | Test ping, Pairing, reconnect and pending execution after restart |
| [Web socket handler](../../apps/web/src/server/ws.ts) | Better Auth session, KV ticket and forwarded upgrade | Test expiry and concurrent redemption. Derive identity only from the authenticated session |

OpenOrange emulates WebSocket hibernation inside a running Actor. Idle instance eviction does not imply that the Actor sleeps.
Check the socket after more than ten idle seconds. Measure resident memory separately.
Force runner replacement and verify reconnection after close code 1012.
Preserve the Agent message protocol and server ApprovalStore. Do not replace the Agent host without an ADR.

[Alarm storage and dispatch](https://github.com/rivet-dev/open-orange/blob/a1e9654f283f1a34ca8b1d7e849b36192fa07cd6/docs/modules/durable-objects.mdx) use separate commits. Startup repairs stale schedules.
Test a crash between these steps. Preserve fireRoutine, heartbeat and dream. Include expireApproval and expireLeases.
Use fake clocks for daylight saving changes. Reconcile uncertain external effects before retrying.
Do not transfer native Rivet retry assumptions to the OpenOrange alarm adapter.

### 3. Select data and service adapters

| Area | Smallest trial change | Production requirement |
|---|---|---|
| [D1](https://openorange.dev/docs/bindings/d1/) | Keep Drizzle and the D1 binding | Verify Better Auth, batches, constraints and migration rollback. Read replicas are unavailable |
| [KV](https://openorange.dev/docs/bindings/kv/) | Use local KV for temporary tickets and integration mappings | Keep an independent Cloudflare KV Policy check. Test expiration and concurrent access |
| [R2](https://openorange.dev/docs/bindings/r2/) | Use the local bucket for small fixtures | Test private S3 storage, metadata, paging, batch deletion and large attachments |
| [Memory](../../packages/harness/src/memory/vector-index.ts) | Use the existing SqliteMemoryIndex when VECTORIZE is absent | Rebuild from source records. Compare recall, latency and Bot isolation before adding pgvector |
| [Email](https://openorange.dev/docs/bindings/email/) | Leave Email off | Verify the sender, signed inbound delivery and replay protection. Configure SMTP or the existing Resend path |
| Model and integrations | Keep the TanStack AI loop and BYOK | Test provider calls with emulate. Check webhook origins, OAuth redirects and push delivery separately |

The [vendor gate](../../packages/harness/src/coding/vendor-gate.ts) returns launch defaults for missing, invalid or unreadable KV records.
A local namespace cannot prove that the Cloudflare Policy allows a scheduled Coding Agent Run.
Disable these Runs on this target until a trusted Policy check succeeds. Test an outage and a blocked vendor.
Keep chat, Memory and Secrets out of deployment logs.

### 4. Treat migration as a separate release

The [migration guide](https://github.com/rivet-dev/open-orange/blob/a1e9654f283f1a34ca8b1d7e849b36192fa07cd6/docs/migrate.mdx) covers SQLite Durable Objects and D1. D1 requires downtime.
It excludes KV, R2, Vectorize and Secrets. Reissue temporary tickets. Restore durable mappings and copy files with checksums.
Recover encryption keys separately. Rebuild Memory indexes and check pending Approvals.
Pause dispatch on the source before cutover. Resume one scheduler only. Test rollback with isolated data.
A code rollback alone cannot reverse a completed D1 transfer.
