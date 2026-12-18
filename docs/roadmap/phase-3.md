# Phase 3 proposal — Deploy on your cloud

[Development Plan board 08](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2276-349959) · Research date 16 December 2026

Recommend Cloudflare for a new installation. Offer an existing installation URL on every Surface.
Test Rivet Actors with Neon. Compare installation through Railway and Docker Compose. Keep one User per installation for this proposal.
Keep the [other expansion items](phase-2.md#phase-3-backlog) in the backlog.
This proposal changes no accepted architecture decision.

## Related Phase 3 proposal

[Model Effort, Surfaces, and Workspaces](phase-3-expansion.md) covers native Effort adapters, the 4-layer Model catalog, and M25–M29 (Push Relay, iOS, messaging Surfaces, Workspaces, and Cloud Browser). See also [ADR 0013](../adr/0013-self-hosting-and-push-relay.md).

[Liquid Glass](phase-3-ui.md) covers M19–M24 for Web, Desktop and mobile.

[View and control](phase-3-computers.md) covers M13–M18 for Computers and paired Desktops.
[M16](phase-3-computers.md#m16--connect-to-a-personal-desktop) covers trusted devices and access limits on macOS, Windows and Linux.
[M17](phase-3-computers.md#m17--wake-a-desktop-from-sleep) adds Wake & Connect through a local Wake Relay.
[M18](phase-3-computers.md#m18--connect-to-a-locked-desktop) tests remote login and access to an existing session.

## What the User owns

The User owns the cloud account, resources, domain, data, recovery keys and service charges.
The installer can stop after setup. A Bot must continue to work when the installer is offline.
The User can install a pinned release locally without granting a hosted installer access.

Show the selected region or placement policy for each service where available.
Explain which requests leave the account before the User enables a service.
Model vendors receive Model requests. Composio, Instabox and Infisical receive data for their selected functions.
Keep BYOK for these services. Keep the Phase 2 Email exception.
Cloud ownership does not guarantee data residency.

## Evidence and product choices

The [author discussion on X](https://x.com/search?q=from%3Afayazara%20coworkers&src=typed_query) gives product context.
The [Coworkers repository](https://github.com/fayazara/coworkers) describes a web installer and a CLI.
The [installer design](https://github.com/fayazara/coworkers/tree/main/installer) separates authorization, resource creation, upload and access configuration.
The installer can resume a failed step. Its authors identify several API steps that still need live verification.

Adopt the recovery flow. Keep Better Auth, the Agents SDK host and the TanStack AI loop.
Keep heavy work on Desktop or Computer. Do not copy the preview runtime or a blanket webhook exception.
Use the [Cloudflare deploy button](https://developers.cloudflare.com/workers/platform/deploy-buttons/) as a provisioning experiment.
The documented flow reads Wrangler configuration. Duck Bot uses [cf configuration](../../apps/web/cloudflare.config.ts).
Test generated configuration against the bindings before offering the button. Keep one source of configuration.

## Minimum service requirements

| Capability | Cloudflare baseline | Proposed server equivalent | Failure behavior |
|---|---|---|---|
| Web, HTTP API and WebSocket | Worker, public HTTPS origin, Better Auth and trusted callbacks | TLS proxy and persistent application service | Refuse access until the owner and origin match |
| State and live events | SQLite in BotAgent, UserHub, DesktopRelay, GroupDO and ChannelDO | PostgreSQL transactions per identity, durable event log and reconnect cursor | Derive identity from the session. Reject replay across Users |
| Routine, Trigger, Heartbeat and Dreaming | Agent schedules and Durable Object alarms | Persistent job table and separate worker with expiring leases | Retry safe work. Reconcile uncertain external effects before retry |
| Shared records | D1 and versioned migrations | PostgreSQL and equivalent migrations | Stop on schema mismatch |
| Skills, attachments and archives | Private R2 bucket | Private S3 bucket | Reject unauthorized reads. Verify checksums on restore |
| Memory | Vectorize with 384 dimensions and cosine distance | Test pgvector with the same embedding format | Rebuild from source records. Test isolation per Bot |
| Policy and Approval | KV vendor flags and server ApprovalStore | Retain the KV check and persist Approval records | Block scheduled Coding Agent Runs if KV is unavailable |
| Vault and login | Worker Secrets and encrypted UserHub records | Protected host Secrets and encrypted records | Stop on missing keys. Never generate replacements during updates |
| Model | One User BYOK Model for background work and failover | Same vendor interface | Request a key after owner sign-in. Keep AI Gateway optional |
| Operations | Scrubbed logs, health checks and export | Scrubbed logs, health checks and off-host backups | Report failing steps without chat, Memory or Secret values |

The production configuration declares VAPID values. Check them during setup until push bindings become optional.
Enable Google or GitHub only with matching credentials and callbacks.
Email needs domain verification, routing and a sender. Keep Email off without these dependencies.
Offer Composio, Infisical, Computer and Desktop Pairing separately. Each unavailable integration must show its own status.

## Provider selection

| Choice | Best fit | Cost and operations | Release decision |
|---|---|---|---|
| Cloudflare | User wants the current Bot Runtime without server maintenance | Account plan, compute, storage and index usage | Recommended first release |
| Railway | User wants one guided installation | Usage charges for all services | First template trial after the runtime test |
| Existing VPS | User already operates a server | Spare capacity, TLS, backups and updates | Test Compose directly and through Coolify |
| DigitalOcean and Hetzner | User wants a new VPS | Compare region, price and availability | Test the same Compose file on both hosts when available |
| AWS Lightsail | User already uses AWS | Bundle, snapshots, transfer and patching | Support through Compose. No separate installer |
| Render | User prefers separate service prices | Application, worker and database | Compare with Railway if Users prefer fixed charges |
| Vercel and Supabase | User knows web publishing and managed databases | Separate hosting, storage and scheduling | Test familiar setup patterns. Defer a split installation |
| Google Cloud Run | User needs managed scaling | Runtime, shared storage, events and scheduled work | Defer until reconnect and worker tests pass across instances |
| AWS ECS on Fargate | User already operates AWS services | Tasks, load balancer, database, storage and network | Defer until the single-server pilot proves portability |

[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) lists a USD 5 monthly account minimum for Workers Paid at review time.
This amount excludes other charges. Check [Vectorize allowances](https://developers.cloudflare.com/vectorize/platform/pricing/) and all account quotas before setup.
Do not promise a free installation. Show provider billing links during setup. Keep costs out of Bot Usage.

[Docker Compose](https://docs.docker.com/compose/how-tos/production/) supports a single server.
[Lightsail](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-instances-virtual-private-servers-in-amazon-lightsail.html) provides the virtual machine.
One host failure can stop every Bot. Require an off-host restore test.
[Railway volume limits](https://docs.railway.com/reference/volumes) affect updates and replicas.
[Cloud Run WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets) require reconnects after request timeouts. Session affinity provides no guarantee.
[ECS load balancing](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-load-balancing.html) distributes requests. It cannot ensure exclusive Bot ownership.

### Monthly price comparison

Prices reflect the review on 16 December 2026. Check current prices for the selected region before purchase.
The table compares advertised capacity. It does not specify minimum requirements for Duck Bot.
Allow for taxes, backups, storage, traffic above allowances, domains and external services.
Keep original currencies to avoid an implied exchange rate.

| VPS | Monthly price | CPU, RAM and disk | Purchase conditions |
|---|---|---|---|
| [Hetzner CX23](https://www.hetzner.com/cloud/cost-optimized/) | EUR 5.99 in the indexed listing | 2 vCPU, 4 GB, 40 GB | The live page showed no stock. Verify location, tax and IPv4. Do not assume Singapore pricing |
| [DigitalOcean Basic](https://www.digitalocean.com/pricing/droplets) | USD 24 | 2 vCPU, 4 GiB, 80 GiB | USD 12 buys 1 vCPU, 2 GiB and 50 GiB |
| [Lightsail Linux with public IPv4](https://aws.amazon.com/lightsail/pricing/) | USD 24 | 2 vCPU, 4 GB, 80 GB | USD 12 buys 2 vCPU, 2 GB and 60 GB |
| [Hostinger Indonesia KVM 1](https://www.hostinger.com/id/vps-hosting) | IDR 116,900 | 1 vCPU, 4 GB, 50 GB | Pay IDR 2,805,600 for 24 months. Renewal costs IDR 193,900 monthly for 24 months |
| [Hostinger Indonesia KVM 2](https://www.hostinger.com/id/vps-hosting) | IDR 155,900 | 2 vCPU, 8 GB, 100 GB | Pay IDR 3,741,600 for 24 months. Renewal costs IDR 232,900 monthly for 24 months |

Lightsail provides a predictable bundle. The 4 GB plan has no price advantage over DigitalOcean.
Use one [Compose file with Coolify](https://coolify.io/docs/knowledge-base/docker/compose) or run it directly.
Offer the existing server first to avoid another subscription.

### Managed service estimates

[Railway Hobby](https://docs.railway.com/pricing/plans) includes USD 5 of usage in the monthly minimum.
For one month, assume all services together average 1 GB RAM and 0.1 vCPU.
Add 4 GB of volume storage and 10 GB of outbound traffic.
The [published rates](https://railway.com/pricing) give USD 10 + 2 + 0.60 + 0.50 = USD 13.10.
At 2 GB average RAM, this estimate becomes USD 23.10. Do not add the minimum twice.

[Render](https://render.com/pricing) lists USD 7 each for a 512 MB web service and a 512 MB worker.
A 256 MB PostgreSQL instance adds USD 6. The subtotal is USD 20 before storage.
These examples use different capacities and billing models. Measure the same workload before ranking total cost.

### Familiarity and setup

The [Stack Overflow 2025 platform question](https://survey.stackoverflow.co/2025/technology/#most-popular-technologies-platform-platform-learn-ai) includes 1,249 learners who use AI.
Reported use includes Cloudflare (22.7%), Vercel (20.1%), Firebase (18.1%), Netlify (11.6%), Supabase (8.3%), DigitalOcean (6.7%) and Railway (2.8%).
Respondents can select multiple tools. The survey does not identify vibe coders separately.
The AWS percentage covers all AWS services. It cannot establish Lightsail adoption.

Community discussions cover [deployment choices](https://www.reddit.com/r/vibecoding/comments/1uutmsd/where_are_you_all_deployingpublishing_your_vibe/) and [Render versus Railway](https://www.reddit.com/r/vibecoding/comments/1s2x6a3/render_or_railway_what_do_people_prefer/).
Use these examples for interviews only. They cannot establish market share.
[Railway templates](https://docs.railway.com/guides/templates) can package several services together.
[Vercel WebSockets](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections) close when the function reaches its duration limit.
A separate web deployment still needs durable Bot state and scheduling.

Show Cloudflare first. Place Railway and Your server under other options after validation.
Keep Connect to existing installation visible. Hide database choices during normal setup.
Test with first-time Users who know Vercel, Supabase or a VPS.
Compare time to first chat, completion without help, manual Secret transfers and correct identification of recurring charges.
Ask each User to reconnect from mobile and recover an interrupted installation.
Promote a second option only after the recovery tests and a review of these results.

### M12 runtime candidate — Rivet Actors with Neon

Separate runtime selection from hosting. [Rivet Cloud](https://www.rivet.dev/pricing) can host Actor Nodes or use external compute.
Railway can host application services. A VPS can host a Compose installation.
Keep Cloudflare as the default. Test this option under the M12 ADR gate before changing the Bot Runtime.

| Service | Proposed responsibility | Test before release |
|---|---|---|
| [Rivet Actors](https://www.rivet.dev/docs/actors) | One Actor per Bot with SQLite, live WebSocket connections and schedules | Derive Actor keys from the session. Test concurrent Turns, sleep, reconnect and pending Approval recovery |
| [Neon Postgres](https://neon.com/docs/extensions/pgvector) | Shared records and a 384-dimension cosine index for Memory | Test a cold query and rebuild the index after an interrupted write |
| [Upstash QStash](https://upstash.com/docs/qstash/features/deduplication) | Optional HTTP delivery with retries | Sign and verify delivery. Send an opaque event ID only. Reject repeats after the deduplication window |
| [Upstash Redis](https://upstash.com/pricing/redis) | Optional cache or rate limits after measurement | Flush the cache. Verify that Policy, Approval and schedules remain correct |

Keep authoritative Bot records in Actor SQLite. Use a durable outbox for index updates.
Store the event ID and record version in Neon. Ignore older versions during replay.
Keep shared login records in PostgreSQL. Use one private object store for attachments and Skills.
Keep Vault encryption and the Cloudflare KV check for scheduled Coding Agent Runs.
A deployment without KV must disable these Runs. Do not require Redis or QStash during initial setup.

[Rivet schedules](https://rivet.dev/docs/actors/schedule/) survive sleep and restarts. A failed action receives no automatic retry.
Keep one scheduler for each job. Record due work before dispatch and reconcile overdue work after a restart.
Test a failure after an external action succeeds but before the Bot records success.
Use the external operation ID to verify the result. Request reconciliation when the result is unknown.
Compare recovery with the PostgreSQL worker on the same workload. Keep the TanStack AI loop in both trials.

#### Example budget for one installation

| Service | Prototype allowance | Paid example per month |
|---|---|---|
| [Rivet Cloud](https://www.rivet.dev/pricing) | One eligible Actor Node on Free | Hobby control plane USD 18 plus one R-5 at USD 18 |
| [Neon](https://neon.com/pricing) | 100 CU-hours and 1 GB per project | Launch at 100 CU-hours × USD 0.106 plus 1 GB-month × USD 0.35 gives USD 10.95 |
| [QStash](https://upstash.com/pricing/qstash) | 1,000 messages daily | USD 1 for 100,000 billable messages including retries |
| [Redis](https://upstash.com/pricing/redis) | 500,000 commands monthly and 250 MB | USD 0.20 for 100,000 billable commands before storage |

The paid example totals USD 46.95 without Upstash and USD 48.15 with both optional usage examples.
The estimate excludes separate web hosting, file storage, transfer, backups, taxes and Model usage.
At 0.25 CU for 730 hours, Neon uses 182.5 CU-hours. With 1 GB, the combined Rivet and Neon subtotal reaches USD 55.70.
Measure how often Heartbeat wakes Neon. Keep idle checks local when possible.
For external compute, add the compute bill to the selected control plane price. See the [VPS comparison](#rivet-on-a-vps).
Count accounts, grants, billing pages and manual steps during onboarding. Test revocation of each grant separately.

### Rivet on a VPS

[Board 08, sections 07 and 08](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2276-349959) compare deployment options.
Keep Cloudflare as the default. Test hybrid hosting first for a User with an existing VPS.
Ask whether Actor data can leave the VPS provider. Hide hybrid hosting when the User requires local control of Actor data.

| Design | Data and operations | Recommendation |
|---|---|---|
| [One VPS with Compose](https://rivet.dev/docs/deploy/self-host/control-plane/docker-compose/) | Run the engine and application together. Persist recent writes and object data on separate volumes | Lab only. A single disk failure can destroy both copies |
| [User-operated Actor Node](https://rivet.dev/docs/deploy/self-host/nodes/) | The application connects outbound to Rivet Cloud. Rivet manages routing, schedules and Actor storage | First hybrid trial. Keep the public web endpoint separate from the private node connection |
| [Self-hosted cluster](https://rivet.dev/docs/deploy/self-host/control-plane/) | The User operates the control plane, disks, object storage, Actor Nodes, upgrades and recovery | Advanced option after a successful recovery drill |

Rivet itself needs no PostgreSQL or Redis service for this control plane.
Duck Bot still needs shared records, Memory search and private files. Test local PostgreSQL with pgvector or Neon.
Keep Upstash optional. Preserve the Cloudflare KV requirement for scheduled Coding Agent Runs.

#### Capacity and recovery

The Compose guide requires at least 10 percent free disk space and at least 4 GiB free.
These limits do not specify the RAM or CPU requirements for Duck Bot.
A bucket reduces disk loss exposure. [Recent writes can still be lost](https://rivet.dev/docs/deploy/self-host/control-plane/storage/) before upload on a single instance.

Follow the [production checklist](https://rivet.dev/docs/deploy/self-host/control-plane/production-checklist/) for a cluster.
Use three or more machines with one private persistent disk of at least 100 GiB each.
Add a shared object bucket, private peer network, TLS load balancer, monitoring and independent backups.
Three containers on one machine share the same failure risk.

The [Hetzner guide](https://rivet.dev/docs/deploy/self-host/control-plane/hetzner/) disables bucket versioning because conditional writes require this setting there.
The general checklist requires versioning. Verify conditional writes and independent backup recovery before offering Hetzner Object Storage.
Keep the bucket near the cluster. Verify regional availability separately for Singapore.

The [Rivet recovery guide](https://rivet.dev/docs/deploy/self-host/control-plane/backups/) reports no validated fresh cluster restore for the reviewed release.
Keep the original disks and bucket until an isolated recovery passes.
Compare Actor keys, SQLite rows, pending Approvals, scheduled work and file checksums against known records.
Test process restart, disk loss and bucket loss separately. Record recovery time and the latest recovered write.
Never use a successful health check as the only recovery test.

#### Monthly infrastructure examples

[Rivet pricing](https://rivet.dev/pricing/) charges only the control plane fee when the User supplies Actor Nodes.
Hobby uses one availability zone. The managed Team plan uses three zones and starts at USD 156 before compute.
The examples compare specific components. They do not establish equal capacity or availability.

| Configuration | Monthly calculation in USD | Subtotal |
|---|---|---|
| Existing VPS with spare capacity and Hobby | 18 plus the existing bill | 18 extra |
| Hobby and one new 2 GiB [Droplet](https://www.digitalocean.com/pricing/droplets) | 18 + 12 | 30 |
| Hobby and one Rivet R-5 | 18 + 18 | 36 |
| Single host lab with one 4 GiB Droplet | 24 for the host | 24 |
| Three 4 GiB Droplets, three [100 GiB volumes](https://www.digitalocean.com/pricing/volumes) and one [Spaces subscription](https://www.digitalocean.com/pricing/spaces-object-storage) | 3 × 24 + 3 × 10 + 5 | 107 |

The cluster example excludes load balancing and separate Actor Nodes. Verify bucket compatibility before purchase.
All examples exclude extra web hosting, shared database, file storage, backups, network charges, taxes and Model usage.
Add USD 10.95 for the Neon example above when applicable. No server size has passed a Duck Bot benchmark.

### Additional managed options

| Provider | Role and monthly example | Decision |
|---|---|---|
| [Fly.io](https://fly.io/docs/about/pricing/) | One 1 GB shared Machine costs USD 6.70 for 30 days in Ashburn or Secaucus. Hobby brings this to USD 24.70 | Compare with Railway for regional placement. Keep one node running and confirm regional rates |
| [DigitalOcean App Platform](https://www.digitalocean.com/pricing/app-platform) | One fixed 1 GiB service costs USD 10. Hobby brings this to USD 28 | Good for existing accounts. Keep state off the [temporary filesystem](https://docs.digitalocean.com/products/app-platform/details/limits/) |
| [Restate Cloud](https://www.restate.dev/pricing/) | Free includes 100,000 durable actions. Starter includes five million for USD 75 | Alternative execution service. Budget separately for application hosting and live connections |
| [Convex](https://www.convex.dev/pricing) | Free and Starter include one million function calls with separate resource limits | Alternative backend. Defer until the benefits justify changes to data access and live updates |

Keep Railway as the first guided template trial. Compare deployment time, missing permissions and idle cost against Fly.io and App Platform.
Test whether [exclusive Restate handlers](https://github.com/restatedev/docs-restate/blob/main/docs/develop/ts/durable-timers.mdx) delay Stop or Approval during long waits.
[Convex scheduled actions](https://docs.convex.dev/api/interfaces/server.Scheduler) can fail without retries. Keep external actions safe to repeat.

#### Compatibility trial before a rewrite

The [local OpenOrange trial](../analysis/openorange.md) passed basic RPC checks on all five classes and applied six D1 migrations.
Better Auth initialized before the registry was ready. Deferred initialization fixed the local resource creation test.
The [Promigence tests](../analysis/openorange.md#promigence-integration-results) passed 126 web checks after test adaptations and retries.
The idle socket survived instance replacement. A pending Approval survived restart. A failed alarm callback repeated a write.
The [capacity trial](../analysis/openorange-capacity.md) measured 959.3 MiB PSS for 500 synthetic idle Bots after 15 seconds.
A planned VPS replacement preserved 500 markers. Verification took 108 seconds from shutdown and 27 seconds from target restoration.
The [4 GiB trial](../analysis/openorange-4g.md) passed 3,000 reads with 500 open sockets and 1,000 synthetic Bots.
After source destruction, all 500 saved markers returned. All 500 later markers and ten later Tasks were absent.
The [replication trial](../analysis/openorange-replication.md) restored 575 of 600 markers from incremental snapshots.
A separate test recovered eight of eight operations after external journal confirmation. The test driver supplied this confirmation.
The [Cloudflare R2 drill](../analysis/openorange-r2.md) restored the tested records and replayed three mutations in 103.1 seconds.
The controller skipped all three repeated mutations. A Task outside the chain was lost.
Test atomic change capture and version checks before promising recovery of confirmed writes.
Require a data probe before routing traffic. Test concurrent writes, duplicate replay and storage failure.
Verify public ingress, external effect deduplication and the independent Policy check before release.

[OpenOrange](https://github.com/rivet-dev/open-orange) maps Durable Objects to Rivet Actors. Durable Object support is partial. Vectorize has no implementation.
Test the current cf configuration, Agents SDK, hibernation, WebSocket frames, SQLite migrations and alarm retries with synthetic data.
Check the actual Cloudflare KV Policy before each scheduled Coding Agent Run. A local KV substitute cannot authorize a Run.
Compare Memory isolation and search results with the proposed pgvector adapter.
Stop this trial if required host behavior fails. Continue the native Actor and PostgreSQL comparison.

## Delivery sequence

### M9 — Check the account and release

1. Offer Deploy on your cloud and Connect to existing installation.
2. Show required permissions, service limits, data destinations and billing links before authorization.
3. Verify the release signature. Show the target account, origin and resource changes.
4. Replace fixed production resource names with installation-specific names. Preserve existing names on upgrades.
5. Record the installation ID, account ID, resource IDs, release digest, migration version and completed steps.
6. Keep Secrets out of this record. Reject a conflicting account or an unverified existing resource.

Exit when two installations in one account share no data. A repeated check must create no resources.

### M10 — Install on Cloudflare and connect

1. Build the local CLI path first. Use the same installation steps in the web flow.
2. Use short-lived authorization with minimal permissions. Remove installer credentials on completion, cancellation or expiry.
3. Provision resources with public access closed. Save the D1 ID before remote migrations.
4. Create the authentication and Vault keys once. Give the User a separate secure recovery procedure.
5. Apply migrations. Verify bindings, Vectorize dimensions, HTTPS, OAuth callbacks and WebSocket upgrades.
6. Bind the intended owner through a verified identity or a single-use setup code. Disable open registration.
7. Ask the owner to add a Model BYOK Key in Vault. Test chat and a Routine.
8. Show a connection URL and QR code without credentials. Confirm the origin before sign-in.
9. Scope tokens, caches, push subscriptions and Pairing to the installation. Clear old connections on a switch.

Exit when web, Desktop and mobile reach the same Bot. Reject a second owner and an invalid callback.
Interrupt each step and resume it. Verify that no step duplicates resources or replaces keys.

### M11 — Update, recover and remove

1. Check resource identity and schema compatibility. Pause writes and scheduled dispatch before a consistent export.
2. Export D1, object state, files, Policy settings and pending Approvals. Keep key recovery material separate.
3. Test restoration in an isolated target with outbound actions disabled. Compare record counts and file checksums.
4. Apply compatible migrations before traffic changes. Roll back code only when the old release supports the schema.
5. Otherwise restore the verified backup. Resume one scheduler only after checks pass.
6. Separate disconnect, uninstall and data deletion. List retained resources and charges. Require explicit confirmation for deletion.

Exit when a failed upgrade preserves chat, Memory, Vault access, files and pending Approvals.
Replay a scheduled event after recovery. Verify one external effect or a visible request for reconciliation.

### M12 — Test a second provider

First approve an ADR for changes to [Bot ownership](../adr/0001-bot-durable-object-schedules-computer-executes.md) and [the host](../adr/0002-agents-sdk-host-tanstack-ai-loop.md).
Keep current package boundaries until approval. Run the [compatibility trial](#compatibility-trial-before-a-rewrite) first.
Compare one [Rivet Actor with Neon](#m12-runtime-candidate--rivet-actors-with-neon) against one PostgreSQL worker before porting all five classes.
Package the same release as a Railway template and a Compose file.
Test Compose on DigitalOcean and repeat on Hetzner when capacity permits.
Keep the worker active without incoming HTTP requests. Verify scheduled work after an idle period.

Use [alarm delivery guarantees](https://developers.cloudflare.com/durable-objects/api/alarms/) as the baseline for duplicate delivery tests.
Test [PostgreSQL row locks](https://www.postgresql.org/docs/current/sql-select.html) for job claims only.
Use a lease, a unique event ID and a durable result record. Never hold a database lock during a Model call.

Stop the worker during a Run. Restart the host during a pending Approval. Force two workers to claim one job.
Measure idle and peak memory, CPU, disk growth, wake delay and reconnect time with identical workloads.
Publish minimum server sizes only after measurement. Document feature gaps before offering the preview.
Keep the preview label until M10 and M11 tests pass on the second provider.

## Verification limits

Use fake clocks for timezone and daylight saving tests. Use fakeText for unit tests and emulate for end-to-end tests.
Test expired grants, missing permissions, wrong accounts, quota exhaustion and scrubbed logs in CI.
Keep live Cloudflare tests below USD 1 per service. This research includes no live deployment or performance benchmark.
