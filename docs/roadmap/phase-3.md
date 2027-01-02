# Phase 3 proposal — Deploy on your cloud

[Development Plan board 08](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2276-349959) · Research date 16 December 2026 · Plan review 22 December 2026

One User installs Duck Bot in their own Cloudflare account. The same web, Desktop and mobile apps connect to that installation.
This document is a proposal. The owner approves each milestone before work starts.
The plan has four milestones: M9 checks the account, M10 installs, M11 recovers, and M12 tests a second provider.

Read [Decisions](#decisions) and [Delivery sequence](#delivery-sequence) first. The [research](#research) supports them.

## Decisions

### Proposed decisions

| Topic | Proposal | Reason |
|---|---|---|
| First target | Install on Cloudflare | The current Bot Runtime needs no port |
| Ownership | Keep one User for each installation | [ADR 0006](../adr/0006-single-user-accounts.md) defines single-user accounts |
| Installer | Use the command line only. The web page does the owner setup (OD-8.2) | One set of steps needs one set of tests |
| App connection | Select the server address at runtime | One app build must work with each installation |
| Mobile push | Use the Push Relay from [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) | A User needs no Firebase project |
| Existing architecture | Keep Better Auth, the Agents SDK host and the TanStack AI loop | [ADR 0002](../adr/0002-agents-sdk-host-tanstack-ai-loop.md) stays valid |
| Second provider | Keep it in preview | No trial tested production data or a live Model |

### Closed decisions

**OD-8.2, 24 December 2026:** The installer uses the command line only. `npx duckbot` installs, updates, restores, and removes Duck Bot. The web page `/setup` does the owner setup. Settings → Account → `Server` shows the version, the backups, and the commands. There is no deploy button and no hosted installer.

**Owner decisions of 2 January 2027**

- OD-8.1, option B. M10 supplies Web Push only. M25 adds Android push.
- OD-8.3, option B. M11 supplies Vault master key recovery only. It cannot rotate the master key.
- M9 to M11 and M38 use the npm package `duckbot`.
- If a Vectorize permission is missing, `deploy` must name the permission and stop before it makes a change.
- On a self-hosted server, the owner signs in with an email address and a password. The owner creates them in `/setup`. This works without an OAuth app.
- After a lost password, `npx duckbot code` gives a new code. The command needs access to the Cloudflare account. With the code, the owner sets a new password.
- The recovery key opens only Vault. It is not a sign-in. It has 256 random bits and shows in groups of characters.
- Duck Bot makes a backup each night and before each update, and keeps the last 7. The backups are in a separate R2 bucket in the Cloudflare account of the owner. The Bots pause for a short time during a backup. If the account is lost, the backups are lost too.

### Open decisions

The owner must select one option for each item. The plan does not select an option.

| ID | Open decision | Options | Decide before |
|---|---|---|---|
| OD-8.4 | Second runtime | **A.** OpenOrange. **B.** Rivet Actors with Neon. **C.** PostgreSQL with a separate worker. **D.** Stop after M11 | The M12 Architecture Decision Record (ADR) |
| OD-8.5 | Permitted data loss and recovery time on one server | **A.** Periodic backups. **B.** Incremental snapshots. **C.** A journal that confirms each write | The M12 recovery test |

Evidence for each open decision:

- OD-8.4: See [runtime options](#runtime-options-for-m12). Each option needs an approved ADR before a port.
- OD-8.5: See [trial results](#trial-results). The trials measured the data loss of each option.

## Current code

The review compared this plan with `main` at commit `9a850a7` on 22 December 2026.
The [Phase 1 and Phase 2 audit](../analysis/phase-1-2-audit.md) defines Entry Gate (EG) items EG-01 to EG-12.

| Area | Current code | Required change | Milestone |
|---|---|---|---|
| Server address | Desktop and mobile contain one fixed production address. The Desktop content security policy permits only that remote address | Select the address at runtime. Permit only the selected origin | M10 |
| Resource names | The Worker, D1 and Vectorize names are fixed: `duckbot-web`, `duckbot` and `duckbot-memory` | Use names for each installation. Keep existing names on upgrades | M9 |
| Durable Object classes | The Worker exports five classes: BotAgent, UserHub, DesktopRelay, GroupDO and ChannelDO | Check all five classes | M9 |
| Memory index | Production always declares Vectorize. The code can use the SQLite index in BotAgent without it | Check Vectorize permissions before installation | M9 |
| Android push | Firebase Cloud Messaging (FCM) uses the fixed project `duck-bot-a2a70`. Production always declares its bindings | Make the FCM bindings optional. Use the Push Relay | M10 and M25 |
| Web Push | Production declares three VAPID Secrets. Web Push stays off without the two keys | Create one key pair for each installation | M10 |
| Registration | Any person can register with an email and password. A reset link by email works if the server has an email sender ([M41](./phase-3-account.md), #218) | Permit one owner only. Supply an owner recovery procedure | M10 |
| Vault master key | No code rotates `VAULT_MASTER_KEY` | Supply key recovery only | M10 and M11 |
| Coding Agent Policy check | A KV read error or an invalid value stops new Runs. Commit `62bc666` repaired EG-05 | None | Done |
| Health check | `/api/health` reports the release, migrations, bindings, Web Push and Email | Check the installation before you connect | M10 |
| Export and deletion | No account export or account deletion exists | Add export and restore for the owner. [M42](./phase-3-account.md) adds the data download and account deletion for the User | M11 and M42 |
| Tools | The repository uses Bun 1.5.0 and `bun.lock`. The deploy script runs `cf deploy` | Use the same pinned tools in the installer | M9 |

## Design

The owner approved these screens on 24 December 2026. They are in the [Account access flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180751).
The components are in the section `Your own server` in Figma. The application code does not have them.

| Step | Where | Command or route | Lane |
|---|---|---|---|
| Check, install, continue after an error | Terminal | `npx duckbot deploy`, `npx duckbot deploy --resume` | 01.08 |
| Owner setup: code, recovery key, next steps | Browser | `/setup` | 01.09 |
| New setup code | Terminal | `npx duckbot code` | 01.09 |
| Update, automatic return after an error | Terminal | `npx duckbot update` | 01.10 |
| Restore a backup, remove Duck Bot | Terminal | `npx duckbot restore`, `npx duckbot remove` | 01.10 |
| Version, backups, and commands | Settings | `?settings=account&view=server` | 01.10 |

Rules of the design:

- `deploy` shows the account, the address, the permissions, and the new resources. It then asks. The default answer is No.
- A missing permission stops the installation before any change. The terminal names it.
- The last step shows a link, a QR code, and a setup code. The code works once, for 15 minutes. The QR code contains no Secret value.
- The recovery key shows once. The User must confirm that it is saved before `Continue`.
- `update` makes a backup first. After an error, the old version comes back.
- `restore` says which chats and files the User loses, and saves a copy of the current state first.
- `remove` keeps the data by default. It lists each item that stays in the Cloudflare account.
- During an update, the browser shows one short page and opens again on its own.
- Settings shows `Server` only on the User's own server.

[M38](./phase-3-cli.md) uses the same `duckbot` command to pair a Desktop or a server that runs Coding Agents. `duckbot unpair` removes a Pairing. `duckbot remove` removes a full installation. The two commands must not share a name.

## Delivery sequence

| Milestone | Result for the User | Depends on |
|---|---|---|
| M9 | The User sees what an installation needs before any change | Phase 2 |
| M10 | The User owns a working installation and reaches it from each app | M9, M34 and all EG items |
| M11 | The User can update, recover and remove the installation safely | M10 |
| M12 | The User can test Duck Bot on a second provider in preview | M11, OD-8.4 and OD-8.5 |

### M9 — Check the account and release

See [Check a server release](server-release.md) for the signature check and the owner steps.

**Result for the User:** The User sees permissions, limits, data destinations and billing links before authorization.

**Dependencies:** Phase 2. Work can start before the Entry Gate passes. M9 reaches Users only as part of the M10 release.

**Scope:**

1. Run the check as the first step of `npx duckbot deploy`.
2. Check Workers, D1, KV, R2, Vectorize and the five Durable Object classes. Show missing permissions.
3. Verify the release signature. Show the target account, origin and resource changes.
4. Replace fixed production resource names with names for each installation. Preserve existing names on upgrades.
5. Record the installation ID, account ID, resource IDs, release digest, migration version and completed steps.
6. Keep Secrets out of this record. Reject a conflicting account or an unverified existing resource.

**Exit criteria:**

- Two installations in one account share zero records, files and Memory entries.
- A repeated check creates zero resources.
- The check reports each missing permission by name before it changes the account.
- A wrong account, an invalid signature and an unverified resource each stop the installation.
- The installation record contains zero Secret values.

### M10 — Install on Cloudflare and connect

**Result for the User:** The User installs Duck Bot and reaches the same Bot from web, Desktop and mobile.

Set `DUCKBOT_RELEASE_VERSION` to the public version when you build a release.
The Worker uses the web package version if this value is empty.
For an unversioned source build, it adds a development suffix and the Git revision when available.
The oldest supported app version is `0.1.0`.

`GET /api/health` returns HTTP 200 with `ok: true` when the Worker answers.
Check `migrations` and `bindings` separately before you use an installation.
The migration check compares the D1 records with the release journal. It waits at most one second.
The binding check verifies the presence of required resources.
The `push` and `email` fields report the Web Push and Email Surface configuration. They cannot confirm delivery.

**Dependencies:** M9 and [M34](phase-3-apps.md). All 12 items from EG-01 to EG-12 must pass before release.

**Scope:**

1. Build `npx duckbot deploy`. Build the web page `/setup` for the owner setup only.
2. Use short-lived authorization with minimal permissions. Remove installer access on completion, cancellation or expiry.
3. Provision resources with public access closed. Save the D1 ID before remote migrations.
4. Create the authentication, Vault and VAPID keys once. Give the User a separate secure recovery procedure.
5. Apply migrations. Verify bindings, Vectorize dimensions, HTTPS, OAuth callbacks and WebSocket upgrades.
6. Use the terminal code once within 15 minutes. Create the owner with an email address and a password.
   The installer sets `OWNER_SETUP` on the Worker. Keep this binding after setup. It closes registration and social sign-in.
   After five wrong codes, the server refuses each other wrong code without a check of the account. The correct code still works, so a stranger cannot lock the owner out. `npx duckbot code` always gives a new code.
   Use the installation record and a Cloudflare User API token. Grant Account Settings Read, Workers Scripts Read and D1 Edit.
   After setup, open `/setup` with a new code to reset the password. This ends all sessions and Coding Agent access.
   The email address and data stay the same. Sign in again on each device.
7. Ask the owner to add a Model BYOK Key in Vault. Test chat and a Routine.
8. Show a connection URL and QR code without Secret values. Confirm the origin before sign-in.
9. Limit tokens, caches, push subscriptions and Pairing to one installation. Clear old connections on a switch.

**Exit criteria:**

- All 12 EG items pass. Each item has one regression test.
- Web, Desktop and mobile reach the same Bot. The User installs no custom app build.
- The installation rejects a second owner and an invalid callback.
- The test interrupts and resumes each step. It finds zero duplicate resources and zero replaced keys.
- A Routine runs while the installer is offline.
- After a server switch, the app sends zero tokens from the previous installation.
- Only Web Push delivers alerts. Each unavailable push path shows its status.

### M11 — Update, recover and remove

**Result for the User:** A failed update loses no data. The User can remove Duck Bot and see what stays in the account.

**Dependencies:** M10. EG-06 and EG-07 protect pending Approvals and Groups across a restart.

**Scope:**

1. Check resource identity and schema compatibility. Pause writes and scheduled dispatch before a consistent export.
2. Export D1, object state, files, Policy settings and pending Approvals. Keep key recovery material separate.
3. Test restoration in an isolated target with outbound actions disabled. Compare record counts and file checksums.
4. Apply compatible migrations before traffic changes. Roll back code only when the old release supports the schema.
5. Otherwise restore the verified backup. Resume one scheduler only after checks pass.
6. Separate disconnect, uninstall and data deletion. List retained resources and charges.
7. Require explicit confirmation for deletion.

**Exit criteria:**

- After a failed upgrade, all record counts and file checksums match the export.
- Chat, Memory and Vault access work after recovery. Each pending Approval keeps its ID.
- A replayed scheduled event causes one external effect or shows a request for reconciliation.
- The restore test starts zero outbound actions.
- Disconnect removes installer access and deletes zero User records.
- The User can recover the Vault master key. The instructions explain that M11 cannot rotate it.

### M12 — Test a second provider

**Result for the User:** The User can test Duck Bot on Railway or on their own server. The preview shows each missing function.

**Dependencies:** M11, OD-8.4 and OD-8.5. EG-05 must stop scheduled Coding Agent Runs when KV is unavailable.
First approve an ADR for changes to [Bot ownership](../adr/0001-bot-durable-object-schedules-computer-executes.md) and [the host](../adr/0002-agents-sdk-host-tanstack-ai-loop.md).
[ADR 0013](../adr/0013-self-hosting-and-push-relay.md) keeps a release without Cloudflare outside Phase 3. M12 is a test only.

**Scope:**

1. Repeat the [OpenOrange trial](#trial-results) on the current code. Stop it if required host behavior fails.
2. Compare one [Rivet Actor with Neon](#rivet-actors-with-neon) against one PostgreSQL worker before a port of all five classes.
3. Keep current package boundaries until the owner approves the ADR.
4. Package the same release as a Railway template and a Docker Compose file.
5. Test Compose on DigitalOcean. Repeat on Hetzner when capacity permits.
6. Keep the worker active without incoming HTTP requests. Verify scheduled work after an idle period.
7. Stop the worker during a Run. Restart the host during a pending Approval. Force two workers to claim one job.
8. Measure memory, CPU, disk growth, wake delay and reconnect time with identical workloads.
9. Test with first-time Users who know Vercel, Supabase or a server.

**Exit criteria:**

- All five classes and all six D1 migrations work on the target.
- The 126 adapted web checks pass on the target, or a document lists each missing function.
- 500 Bots run for 24 hours on a 4 GiB server with chat history, active Turns and scheduled work.
- Two workers that claim one job cause one external effect.
- Zero scheduled Coding Agent Runs start while the Cloudflare KV check fails.
- Recovery after a sudden server loss stays within the limits from OD-8.5.
- All M10 and M11 exit criteria pass on the target. Until then, keep the preview label.

Publish minimum server sizes only after these measurements.

## Verification rules

- Use fake clocks for timezone and daylight saving tests.
- Use `fakeText` for unit tests and `emulate` for end-to-end tests.
- Test expired grants, missing permissions, wrong accounts, quota exhaustion and scrubbed logs in CI.
- Keep live Cloudflare tests below USD 1 for each service.
- This research includes no live Cloudflare deployment of the installer.

## Data and service rules

The User owns the cloud account, resources, domain, data, recovery keys and service charges.
A Bot must continue to work when the installer is offline.
The User installs a pinned release from the command line. No hosted installer gets access to the account.

Show the selected region or placement policy for each service where available. Cloud ownership does not guarantee data residency.
Explain which requests leave the account before the User enables a service.
Model vendors receive Model requests. Composio, Instabox and Infisical receive data for their selected functions.
Keep BYOK for these services. Email for Bots also uses BYOK ([ADR 0016](../adr/0016-email-for-bots-byok.md)).

- Enable Google or GitHub sign-in only with matching keys and callbacks.
- Keep Email off until the domain, routing and sender are ready.
- Offer Composio, Infisical, Computer and Desktop Pairing separately. Show the status of each unavailable service.

| Capability | Cloudflare baseline | Proposed server equivalent | Failure behavior |
|---|---|---|---|
| Web, HTTP API and WebSocket | Worker, public HTTPS origin, Better Auth and trusted callbacks | TLS proxy and persistent application service | Refuse access until the owner and origin match |
| State and live events | SQLite in the five Durable Object classes | PostgreSQL transactions for each identity, durable event log and reconnect cursor | Derive identity from the session. Reject replay across Users |
| Routine, Trigger, Heartbeat and Dreaming | Agent schedules and Durable Object alarms | Persistent job table and separate worker with expiring leases | Retry safe work. Reconcile uncertain external effects before retry |
| Shared records | D1 and versioned migrations | PostgreSQL and equivalent migrations | Stop on schema mismatch |
| Skills, attachments and archives | Private R2 bucket | Private S3 bucket | Reject unauthorized reads. Verify checksums on restore |
| Memory | Vectorize with 384 dimensions and cosine distance | Test pgvector with the same embedding format | Rebuild from source records. Test isolation of each Bot |
| Policy and Approval | KV vendor flags and server ApprovalStore | Retain the KV check and persist Approval records | Block scheduled Coding Agent Runs if KV is unavailable |
| Vault and login | Worker Secrets and encrypted UserHub records | Protected host Secrets and encrypted records | Stop on missing keys. Never generate replacements during updates |
| Model | One User BYOK Model for background work and failover | Same vendor interface | Request a key after owner sign-in. Keep AI Gateway optional |
| Operations | Scrubbed logs, health checks and export | Scrubbed logs, health checks and off-host backups | Report failing steps without chat, Memory or Secret values |

## Research

The research date is 16 December 2026. Check current prices for the selected region before purchase.

### Installer evidence

The [author discussion on X](https://x.com/search?q=from%3Afayazara%20coworkers&src=typed_query) gives product context.
The [Coworkers repository](https://github.com/fayazara/coworkers) describes a web installer and a command-line installer.
The [installer design](https://github.com/fayazara/coworkers/tree/main/installer) separates authorization, resource creation, upload and access configuration.
The installer can resume a failed step. Its authors identify several API steps that still need live verification.

Adopt the recovery flow. Keep heavy work on Desktop or Computer.
Do not copy the preview runtime or a blanket webhook exception.
OD-8.2 excludes the [Cloudflare deploy button](https://developers.cloudflare.com/workers/platform/deploy-buttons/). Keep one source of configuration.

### Provider selection

| Choice | Best fit | Cost and operations | Proposal |
|---|---|---|---|
| Cloudflare | User wants the current Bot Runtime without server maintenance | Account plan, compute, storage and index usage | Recommended first release |
| Railway | User wants one guided installation | Usage charges for all services | First template trial after the runtime test |
| Existing virtual private server (VPS) | User already operates a server | Spare capacity, TLS, backups and updates | Test Compose directly and through Coolify |
| DigitalOcean and Hetzner | User wants a new VPS | Compare region, price and availability | Test the same Compose file on both hosts when available |
| AWS Lightsail | User already uses AWS | Bundle, snapshots, transfer and patching | Support through Compose. No separate installer |
| Render | User prefers separate service prices | Application, worker and database | Compare with Railway if Users prefer fixed charges |
| Vercel and Supabase | User knows web publishing and managed databases | Separate hosting, storage and scheduling | Test familiar setup patterns. Defer a split installation |
| Google Cloud Run | User needs managed scaling | Runtime, shared storage, events and scheduled work | Defer until reconnect and worker tests pass across instances |
| AWS ECS on Fargate | User already operates AWS services | Tasks, load balancer, database, storage and network | Defer until the single-server pilot proves portability |

Show Cloudflare first. Place Railway and Your server under other options after validation.
Keep Connect to existing installation visible. Hide database choices during normal setup.

[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) lists a USD 5 monthly account minimum for Workers Paid at review time.
This amount excludes other charges. Check [Vectorize allowances](https://developers.cloudflare.com/vectorize/platform/pricing/) and all account quotas before setup.
Do not promise a free installation. Show provider billing links during setup. Keep costs out of Bot Usage.

[Docker Compose](https://docs.docker.com/compose/how-tos/production/) supports a single server.
[Lightsail](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-instances-virtual-private-servers-in-amazon-lightsail.html) provides the virtual machine.
One host failure can stop every Bot. Require an off-host restore test.
[Railway volume limits](https://docs.railway.com/reference/volumes) affect updates and replicas.
[Cloud Run WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets) require reconnects after request timeouts. Session affinity provides no guarantee.
[ECS load balancing](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-load-balancing.html) distributes requests. It cannot guarantee exclusive Bot ownership.
[Vercel WebSockets](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections) close when the function reaches its duration limit.
A separate web deployment still needs durable Bot state and scheduling.

### Monthly price comparison

The table compares advertised capacity. It does not specify minimum requirements for Duck Bot.
Allow for taxes, backups, storage, traffic above allowances, domains and external services.
Keep original currencies to avoid an implied exchange rate.

| VPS | Monthly price | CPU, RAM and disk | Purchase conditions |
|---|---|---|---|
| [Hetzner CX23](https://www.hetzner.com/cloud/cost-optimized/) | EUR 5.99 in the indexed listing | 2 vCPU, 4 GB, 40 GB | The live page showed no stock. Verify location, tax and IPv4. Do not assume Singapore pricing |
| [DigitalOcean Basic](https://www.digitalocean.com/pricing/droplets) | USD 24 | 2 vCPU, 4 GiB, 80 GiB | USD 12 buys 1 vCPU, 2 GiB and 50 GiB |
| [Lightsail Linux with public IPv4](https://aws.amazon.com/lightsail/pricing/) | USD 24 | 2 vCPU, 4 GB, 80 GB | USD 12 buys 2 vCPU, 2 GB and 60 GB |
| [Hostinger Indonesia KVM 1](https://www.hostinger.com/id/vps-hosting) | IDR 116,900 | 1 vCPU, 4 GB, 50 GB with weekly backups | Pay IDR 2,805,600 for 24 months. Renewal costs IDR 193,900 monthly for 24 months |
| [Hostinger Indonesia KVM 2](https://www.hostinger.com/id/vps-hosting) | IDR 155,900 | 2 vCPU, 8 GB, 100 GB | Pay IDR 3,741,600 for 24 months. Renewal costs IDR 232,900 monthly for 24 months |

Lightsail provides a predictable bundle. The 4 GB plan has no price advantage over DigitalOcean.
Use one [Compose file with Coolify](https://coolify.io/docs/knowledge-base/docker/compose) or run it directly.
Offer the existing server first to avoid another subscription.

[Railway Hobby](https://docs.railway.com/pricing/plans) includes USD 5 of usage in the monthly minimum.
For one month, assume all services together average 1 GB RAM and 0.1 vCPU.
Add 4 GB of volume storage and 10 GB of outbound traffic.
The [published rates](https://railway.com/pricing) give USD 10 + 2 + 0.60 + 0.50 = USD 13.10.
At 2 GB average RAM, this estimate becomes USD 23.10. Do not add the minimum twice.

[Render](https://render.com/pricing) lists USD 7 each for a 512 MB web service and a 512 MB worker.
A 256 MB PostgreSQL instance adds USD 6. The subtotal is USD 20 before storage.
These examples use different capacities and billing models. Measure the same workload before you rank total cost.

### Familiarity and setup

The [Stack Overflow 2025 platform question](https://survey.stackoverflow.co/2025/technology/#most-popular-technologies-platform-platform-learn-ai) includes 1,249 learners who use AI.
Reported use includes Cloudflare (22.7%), Vercel (20.1%), Firebase (18.1%) and Netlify (11.6%).
It also includes Supabase (8.3%), DigitalOcean (6.7%) and Railway (2.8%).
Respondents can select multiple tools. The survey does not identify vibe coders separately.
The AWS percentage covers all AWS services. It cannot establish Lightsail adoption.

Community discussions cover [deployment choices](https://www.reddit.com/r/vibecoding/comments/1uutmsd/where_are_you_all_deployingpublishing_your_vibe/) and [Render versus Railway](https://www.reddit.com/r/vibecoding/comments/1s2x6a3/render_or_railway_what_do_people_prefer/).
Use these examples for interviews only. They cannot establish market share.
[Railway templates](https://docs.railway.com/guides/templates) can package several services together.

In the M12 User tests, compare time to first chat, completion without help and manual Secret transfers.
Check that each User identifies the recurring charges.
Ask each User to reconnect from mobile and recover an interrupted installation.
Promote a second option only after the recovery tests and a review of these results.

## Runtime options for M12

Runtime selection and hosting are separate choices. Railway can host application services. A VPS can host a Compose installation.

| Option | Advantage | Main risk |
|---|---|---|
| [OpenOrange](https://github.com/rivet-dev/open-orange) | It keeps the current Worker and five classes | Durable Object support is partial. Vectorize has no implementation |
| [Rivet Actors](https://www.rivet.dev/docs/actors) with Neon | One Actor for each Bot has SQLite, WebSocket connections and schedules | The Bot host needs a rewrite. Failed actions receive no automatic retry |
| PostgreSQL with a separate worker | It uses common server software | The Bot host, live events and scheduling need a rewrite |

Keep the TanStack AI loop, Vault encryption and the Cloudflare KV check in each trial.
A deployment without KV must disable scheduled Coding Agent Runs. A local KV substitute cannot authorize a Run.

### Job delivery rules

- Use [alarm delivery guarantees](https://developers.cloudflare.com/durable-objects/api/alarms/) as the baseline for duplicate delivery tests.
- Test [PostgreSQL row locks](https://www.postgresql.org/docs/current/sql-select.html) for job claims only.
- Use an expiring claim, a unique event ID and a durable result record.
- Never hold a database lock during a Model call.
- Keep one scheduler for each job. Record due work before dispatch.
- Reconcile overdue work after a restart.
- Test a failure after an external action succeeds but before the Bot records success.
- Use the external operation ID to verify the result. Request reconciliation when the result is unknown.

### Rivet Actors with Neon

| Service | Proposed responsibility | Test before release |
|---|---|---|
| [Rivet Actors](https://www.rivet.dev/docs/actors) | One Actor for each Bot with SQLite, live WebSocket connections and schedules | Derive Actor keys from the session. Test concurrent Turns, sleep, reconnect and pending Approval recovery |
| [Neon Postgres](https://neon.com/docs/extensions/pgvector) | Shared records and a 384-dimension cosine index for Memory | Test a cold query and rebuild the index after an interrupted write |
| [Upstash QStash](https://upstash.com/docs/qstash/features/deduplication) | Optional HTTP delivery with retries | Sign and verify delivery. Send an opaque event ID only. Reject repeats after the deduplication window |
| [Upstash Redis](https://upstash.com/pricing/redis) | Optional cache or rate limits after measurement | Flush the cache. Verify that Policy, Approval and schedules remain correct |

Keep authoritative Bot records in Actor SQLite. Use a durable outbox for index updates.
Store the event ID and record version in Neon. Ignore older versions during replay.
Keep shared login records in PostgreSQL. Use one private object store for attachments and Skills.
Do not require Redis or QStash during initial setup.
[Rivet schedules](https://rivet.dev/docs/actors/schedule/) survive sleep and restarts. A failed action receives no automatic retry.

| Service | Prototype allowance | Paid example each month |
|---|---|---|
| [Rivet Cloud](https://www.rivet.dev/pricing) | One eligible Actor Node on Free | Hobby control plane USD 18 plus one R-5 at USD 18 |
| [Neon](https://neon.com/pricing) | 100 CU-hours and 1 GB for each project | Launch at 100 CU-hours × USD 0.106 plus 1 GB-month × USD 0.35 gives USD 10.95 |
| [QStash](https://upstash.com/pricing/qstash) | 1,000 messages daily | USD 1 for 100,000 billable messages including retries |
| [Redis](https://upstash.com/pricing/redis) | 500,000 commands monthly and 250 MB | USD 0.20 for 100,000 billable commands before storage |

A CU is a Neon compute unit.
The paid example totals USD 46.95 without Upstash and USD 48.15 with both optional usage examples.
The estimate excludes separate web hosting, file storage, transfer, backups, taxes and Model usage.
At 0.25 CU for 730 hours, Neon uses 182.5 CU-hours. With 1 GB, the combined Rivet and Neon subtotal reaches USD 55.70.
Measure how often Heartbeat wakes Neon. Keep idle checks local when possible.
Count accounts, grants, billing pages and manual steps during onboarding. Test revocation of each grant separately.

### Rivet on a VPS

Test hybrid hosting first for a User with an existing VPS.
Ask whether Actor data can leave the VPS provider. Hide hybrid hosting when the User requires local control of Actor data.

| Design | Data and operations | Proposal |
|---|---|---|
| [One VPS with Compose](https://rivet.dev/docs/deploy/self-host/control-plane/docker-compose/) | Run the engine and application together. Persist recent writes and object data on separate volumes | Lab only. A single disk failure can destroy both copies |
| [User-operated Actor Node](https://rivet.dev/docs/deploy/self-host/nodes/) | The application connects outbound to Rivet Cloud. Rivet manages routing, schedules and Actor storage | First hybrid trial. Keep the public web endpoint separate from the private node connection |
| [Self-hosted cluster](https://rivet.dev/docs/deploy/self-host/control-plane/) | The User operates the control plane, disks, object storage, Actor Nodes, upgrades and recovery | Advanced option after a successful recovery drill |

Rivet itself needs no PostgreSQL or Redis service for this control plane.
Duck Bot still needs shared records, Memory search and private files. Test local PostgreSQL with pgvector or Neon.

The Compose guide requires at least 10 percent free disk space and at least 4 GiB free.
These limits do not specify the RAM or CPU requirements for Duck Bot.
A bucket reduces disk loss exposure. [Recent writes can still be lost](https://rivet.dev/docs/deploy/self-host/control-plane/storage/) before upload on a single instance.

Follow the [production checklist](https://rivet.dev/docs/deploy/self-host/control-plane/production-checklist/) for a cluster.
Use three or more machines with one private persistent disk of at least 100 GiB each.
Add a shared object bucket, private peer network, TLS load balancer, monitoring and independent backups.
Three containers on one machine share the same failure risk.

The [Hetzner guide](https://rivet.dev/docs/deploy/self-host/control-plane/hetzner/) disables bucket versioning because conditional writes require this setting there.
The general checklist requires versioning. Verify conditional writes and independent backup recovery before you offer Hetzner Object Storage.
Keep the bucket near the cluster. Verify regional availability separately for Singapore.

The [Rivet recovery guide](https://rivet.dev/docs/deploy/self-host/control-plane/backups/) reports no validated fresh cluster restore for the reviewed release.
Keep the original disks and bucket until an isolated recovery passes.
Compare Actor keys, SQLite rows, pending Approvals, scheduled work and file checksums against known records.
Test process restart, disk loss and bucket loss separately. Record recovery time and the latest recovered write.
Never use a successful health check as the only recovery test.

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
Add USD 10.95 for the Neon example above when applicable. No server size has passed a full Duck Bot benchmark.

### Additional managed options

| Provider | Role and monthly example | Proposal |
|---|---|---|
| [Fly.io](https://fly.io/docs/about/pricing/) | One 1 GB shared Machine costs USD 6.70 for 30 days in Ashburn or Secaucus. Hobby brings this to USD 24.70 | Compare with Railway for regional placement. Keep one node running and confirm regional rates |
| [DigitalOcean App Platform](https://www.digitalocean.com/pricing/app-platform) | One fixed 1 GiB service costs USD 10. Hobby brings this to USD 28 | Good for existing accounts. Keep state off the [temporary filesystem](https://docs.digitalocean.com/products/app-platform/details/limits/) |
| [Restate Cloud](https://www.restate.dev/pricing/) | Free includes 100,000 durable actions. Starter includes five million for USD 75 | Alternative execution service. Budget separately for application hosting and live connections |
| [Convex](https://www.convex.dev/pricing) | Free and Starter include one million function calls with separate resource limits | Alternative backend. Defer until the benefits justify changes to data access and live updates |

Compare deployment time, missing permissions and idle cost of Railway against Fly.io and App Platform.
Test whether [exclusive Restate handlers](https://github.com/restatedev/docs-restate/blob/main/docs/develop/ts/durable-timers.mdx) delay Stop or Approval during long waits.
[Convex scheduled actions](https://docs.convex.dev/api/interfaces/server.Scheduler) can fail without retries. Keep external actions safe to repeat.

## Trial results

All trials ran on 16 December 2026 with OpenOrange 1.0.9 and synthetic data.
The trial code used Agents SDK 0.35.1. The current code uses version 0.37. Repeat the trials before a decision.
Memory values use proportional set size (PSS) in MiB.

| Trial | Measured result | Limit |
|---|---|---|
| [Local compatibility](../analysis/openorange.md) | All five classes passed basic remote calls. Six D1 migrations applied. KV and R2 returned the test values | Better Auth started before the registry was ready. Deferred initialization repaired the local test |
| [Web integration](../analysis/openorange.md#promigence-integration-results) | 126 checks passed in 11 suites after adaptations and retries | The first pass had 119 passes, six failures and one skipped test |
| [Idle socket](../analysis/openorange.md#lifecycle-experiments) | After 16 idle seconds, the BotAgent instance changed. The connection ID stayed the same | The test does not prove that the Actor released its resources |
| [Pending Approval](../analysis/openorange.md#lifecycle-experiments) | The Approval survived a forced restart. The action completed once. A second answer returned 409 | The test used a simulated send |
| [Alarm](../analysis/openorange.md#lifecycle-experiments) | An overdue callback ran once, 6.873 seconds after its deadline | A callback that failed after a write wrote again 84 ms later |
| [Authentication](../analysis/openorange.md#lifecycle-experiments) | Sessions survived a restart and returned 401 after logout. MCP OAuth and revocation passed | Email tests used synthetic sender results |
| [500 idle Bots, 16 GiB](../analysis/openorange-capacity.md) | 959.3 MiB after 15 seconds. A read of all Bots after a restart reached 1,535.1 MiB | No chat history and no active Turns |
| [100 WebSockets](../analysis/openorange-capacity.md) | All stayed open for 45 seconds at 1,088.9 MiB. Memory was 959.5 MiB 45 seconds after closure | One cycle cannot exclude memory growth |
| [Planned replacement](../analysis/openorange-capacity.md#replacement-host-drill) | All 500 markers matched. Verification took 108 seconds from shutdown and 27 seconds from restore | The test excluded provisioning and traffic changes |
| [1,000 idle Bots, 4 GiB](../analysis/openorange-4g.md) | 1,208.0 MiB after 15 seconds. The peak was 1,819.8 MiB. All 3,000 reads passed with 500 open sockets | The slowest read pass had a 95th percentile of 1,002 ms |
| [Sudden source loss](../analysis/openorange-4g.md#source-loss) | All 500 saved markers returned in 21.7 seconds. Application checks passed in 12.5 seconds | The backup was about 225 seconds old. All 500 later markers and ten later Tasks were absent |
| [Incremental snapshots](../analysis/openorange-replication.md) | 575 of 600 markers returned | The last 25 markers and one Task were absent |
| [External journal](../analysis/openorange-replication.md#per-write-journal-and-automatic-replay) | Eight of eight confirmed operations returned | The test driver supplied the confirmation. Duck Bot has no such journal |
| [Cloudflare R2 recovery](../analysis/openorange-r2.md) | Recovery and replay of three changes took 103.1 seconds. The repeat made no second change | A Task outside the recovery chain was absent |

### Conclusions

- Keep OpenOrange in preview. The compatibility results permit more tests, not a release.
- Give each external effect one operation ID. A retry can repeat an effect.
- Require a successful data read before you send traffic. A health response came about 48 seconds before data access.
- A backup or snapshot can lose a confirmed write. OD-8.5 must set the permitted loss.

### Remaining tests

1. Repeat all checks on the current code, Agents SDK and cf configuration.
2. Test atomic change capture, concurrent writes, duplicate replay and storage failure.
3. Verify public access, real sign-in callbacks, a trusted mail gateway and key recovery.
4. Verify the actual Cloudflare KV check before each scheduled Coding Agent Run.
5. Compare Memory isolation and search results with the proposed pgvector adapter.
6. Include failure detection, traffic changes and client reconnection in the next recovery test.

## Related Phase 3 proposals

- [View and control](phase-3-computers.md) covers M13 to M18 for Computers and paired Desktops.
- [Solid Layers](phase-3-ui.md) covers M19 to M24 for web, Desktop and mobile.
- [Model Effort, Surfaces, and Shared Bots](phase-3-expansion.md) covers M25 to M29. M25 includes the Push Relay.
- [Observability, Crashes, and Feature Flags](phase-3-observability.md) covers M30 to M33.
- [Direct Apps and App Accounts](phase-3-apps.md) covers M34 and M35. [ADR 0015](../adr/0015-direct-mcp-first.md) sets the connection order.
- [Model Options and Advanced Models](phase-3-models.md) covers M36, M37, and M44.
- [Command Line, Folder Access, and Coding Agents](phase-3-cli.md) covers M38 to M40.
- [Account, Devices, and User Data](phase-3-account.md) covers M41 and M42.
- [Notifications](phase-3-notifications.md) covers M43.
- [Skill catalog](phase-3-skills.md) covers M45.
- [Ready-made Bots](phase-3-ready-made-bots.md) covers M46.
- [Email for Bots](phase-3-email.md) covers M47.
- [Admin](phase-3-admin.md) covers M48. A User's own server gets the catalogs and the stops from the Duck Bot server (OD-20.1).
- [ADR 0013](../adr/0013-self-hosting-and-push-relay.md) covers self-hosting and the Push Relay.

Keep the [other expansion items](phase-2.md#phase-3-backlog) in the backlog.
