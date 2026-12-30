# Phase 3 proposal: Observability, Crashes, and Feature Flags

[Development Plan board 12](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2336-276577) · First research 19 December 2026 · Code and vendor check 22 December 2026

**Status:** Proposal. The owner did not approve these milestones. See the [Phase 3 Track Map](./phase-3-expansion.md#phase-3-track-map) for the other boards.

**Goal:** Find each failure on the server and in the apps. Store no chat text, Memory, Profile, or Secret values in a monitoring tool.

## Decisions

| Layer | Tool | Responsibility |
|---|---|---|
| Worker and Durable Objects | Cloudflare Observability and Issues | Logs, traces, exceptions, and 5xx responses. This layer is the primary source for server errors |
| Models | Cloudflare AI Gateway | Token counts, status, and duration. It stores no prompts |
| Product and flags | PostHog | Feature flags, funnels, and Model metrics without content |
| App crashes | Sentry | Crashes on web, Desktop, and mobile. Traces across the apps and server are optional |
| Uptime | An external monitor | Public status page and HTTP checks. OD-12.1 selects the service |

- Do not pay for a second log store. Do not forward Workers Logs to Better Stack.
- Add a privacy test with each new tool. Do not wait for M33.
- Keep Session Replay off on chat, Memory, Desk, and Vault screens.
- [Admin](./phase-3-admin.md) (M48) shows the owner daily numbers from D1. It does not replace these tools ([ADR 0017](../adr/0017-admin-owner-only.md)).

## Milestone summary

| Milestone | Result for the User | Depends on |
|---|---|---|
| M30 | The team finds server failures quickly. Prompts stay out of the logs. | None. It completes EG-12 |
| M31 | The User gets new functions in small, reversible steps. | M30 |
| M32 | The team can find and repair app crashes. | M30. M26 for iOS |
| M33 | The User can check the service state on a public page. | M30. M31 and M32 for their privacy tests |

## Open decisions

The owner must select one option for each decision.

| ID | Open decision | Options | Needed before |
|---|---|---|---|
| OD-12.1 | Which uptime service does Duck Bot use? | A: Better Stack Free, after written approval for this use. B: a paid Better Stack plan. C: a different service | M33 |
| OD-12.2 | When does Sentry start? | A: with M32, before the iOS release. B: after the first native crash that the team cannot explain | M32 |
| OD-12.3 | Does a self-hosted server send data to PostHog and Sentry? | A: never. B: only after the User turns it on | M31 |

---

## M30: Cloudflare observability

**Result for the User:** The team finds server failures quickly. Prompts and Memory searches stay out of the logs.

**Depends on:** No milestone. This milestone completes EG-12.

### Current state

- `apps/web/cloudflare.config.ts` already turns on logs, Issues, and traces.
- The configuration sets no trace sampling rate, so Cloudflare traces each request. It does not remove query strings.
- AI Gateway stores [prompts and responses by default](https://developers.cloudflare.com/ai-gateway/observability/logging/). Commit `62bc666` closed EG-12. Duck Bot now sends `cf-aig-collect-log-payload: false` with each AI Gateway request.
- A Memory search puts its text in a GET URL (`packages/data/src/client.ts`, `listLongTerm` and `activityLog`).
- `logEvent` permits only known fields and safe values. An exception without a handler does not use this filter.

### Scope

| Area | Work |
|---|---|
| Model logs | Send `cf-aig-collect-log-payload: false` with each AI Gateway request |
| URLs | Move Memory search text to a POST body. Set `redactQueryString` to `true` |
| Sampling | Set the trace `headSamplingRate` to `0.05`. Keep all logs until the volume needs a limit |
| Issues | Send caught failures through `logEvent("error")`. Upload source maps |
| Exceptions | Remove User text from exception messages before they leave the Worker |
| Alerts | Add one webhook automation for Issues. Add a 15-minute monitor for repeated Durable Object alarms |

### Exit criteria

- One regression test for EG-12 finds the header on each AI Gateway request, including retries and the Backup Model.
- One test exception and one test 5xx response appear in Issues. The webhook sends an alert.
- The stack of the test exception shows the original TypeScript file and line.
- A repeated test alarm causes an alert in 15 minutes or less.
- A test Memory search text appears zero times in URLs, logs, and traces.

---

## M31: PostHog flags and Model metrics

**Result for the User:** The User gets new functions in small steps. The team can turn off a faulty function without a deploy.

**Depends on:** M30. OD-12.3 controls self-hosted servers. The current code contains no PostHog package.

### Scope

| Area | Work |
|---|---|
| Worker events | Use `posthog-node` 5.55.0 or later. Send with `captureImmediate()` inside [`ctx.waitUntil()`](https://posthog.com/docs/libraries/cloudflare-workers) |
| Durable Objects | Set `featureFlagsPollingInterval` to `null`. A timer can keep an idle Durable Object active and increase its cost |
| Flag updates | Store flag definitions in KV. Reload them on a schedule, not on each request |
| Failure | Give each flag a safe default. A PostHog failure must not stop a turn |
| Model metrics | Set [`privacyMode`](https://posthog.com/docs/ai-observability/privacy-mode) to `true`. Send Model ID, token counts, and duration |
| Session Replay | Keep it off on the listed screens. Mask other private fields |

A flag must never change Policy, Approval, or Vault checks.
The timer rule applies to compatibility date `2026-10-01` or later. Duck Bot uses `2026-12-01`.

### Exit criteria

- A flag change reaches `BotAgent` without a deploy. The test records the delay.
- An idle `BotAgent` with flags active hibernates in the same way as one without flags.
- With PostHog unavailable, 100% of test turns complete with the default flag values.
- Test events contain zero prompt, reply, tool input, and tool output text.
- The billing limit of each PostHog product is US$0 during the free stage.

---

## M32: Sentry crashes and traces

**Result for the User:** The team can find the cause of an app crash and repair it.

**Depends on:** M30. The iOS part needs M26. OD-12.2 controls the start.

### Current state

- No app has a crash reporter.
- The Desktop release profile uses `panic = "abort"` and `strip = true`. A crash report cannot show function names without separate symbols.

### Scope

| Area | Work |
|---|---|
| Web and mobile | Add `@sentry/tanstackstart-react` and `@sentry/react-native`. Upload source maps and native symbols |
| Desktop | Test `tauri-plugin-sentry` with minidump support first. Its authors call it [experimental](https://docs.rs/crate/tauri-plugin-sentry/latest/source/README.md) |
| Desktop symbols | Create debug symbols in the release build. Upload them before the build removes them |
| Privacy | Set [`dataCollection.genAI`](https://docs.sentry.io/platforms/javascript/guides/cloudflare/configuration/options/) inputs and outputs to `false`. Set each other category explicitly |
| Minidumps | Check the memory content. A minidump can contain chat text or Secret values |
| Server errors | Keep Cloudflare Issues as the primary source. Do not count one Worker error in two tools |
| Optional traces | Add [`otelMiddleware`](https://github.com/tanstack/ai/blob/main/docs/advanced/otel.md) without `captureContent`. Add `instrumentAgentWithSentry` only for traces across the apps and server |

Sentry JavaScript SDK version 11 collects prompts and replies by default.
It does not have the `sendDefaultPii` option. The earlier plan used that option.

### Exit criteria

- One test crash on web, macOS, Windows, Linux, and Android appears in Sentry with function names and a release tag.
- One iOS test crash meets the same rule after M26.
- The Desktop test uses the signed release build with `panic = "abort"`.
- Test text and a test Secret appear zero times in events, traces, and minidumps.
- If the team adds traces, one trace connects the app, Worker, `BotAgent`, and one tool.

---

## M33: Uptime and privacy tests

**Result for the User:** The User can check the service state on a public page. Tests stop a release that leaks private text.

**Depends on:** M30. M31 and M32 supply the PostHog and Sentry tests. OD-12.1 selects the uptime service.

### Current state

`/api/health` keeps `ok: true` for the existing monitor. It checks D1 migration records and reports the installation configuration.
[M10](./phase-3.md#m10--install-on-cloudflare-and-connect) does not test access to KV or Durable Objects.
Existing tests check redaction in the harness. No test covers an external monitoring tool.

### Scope

| Area | Work |
|---|---|
| Health | Check D1, KV, and one Durable Object in `/api/health`. Extend the M10 health check. Return no private data |
| Status page | Publish one page with web, API, and scheduled work. Send one heartbeat from a scheduled check |
| Privacy tests | Send test chat text, Memory, Profile, and Secret values through turns, tools, and errors |
| Test targets | Capture each outgoing payload with a local fake. CI must not call a paid service |
| Live check | Repeat the test once against real services before a release. Keep the cost below US$1 for each service |

### Exit criteria

- When D1 is unavailable, `/api/health` returns 503 and the status page shows the failure.
- CI checks each active tool: Workers Logs, AI Gateway, PostHog, and Sentry.
- CI finds zero test values in all payloads. An intentional leak makes CI fail.
- The live check finds zero test values in each service.

---

## Vendor facts and limits

Check prices again before a purchase. These facts have the date 22 December 2026.

| Service | Fact |
|---|---|
| [Cloudflare Observability](https://developers.cloudflare.com/observability/pricing/) | Workers Paid includes 50 GB of ingestion and 10 GB-month of storage in each billing cycle |
| Shared allowance | Logs, traces, Issues, and AI Gateway logs share this allowance. Storage charges can start at about 43 GB |
| Extra use | US$0.25 for each GB of ingestion. US$0.10 for each GB-month of storage |
| [Cloudflare Issues](https://developers.cloudflare.com/workers/observability/issues/) | Open beta and free during the beta. An account can have 50 automations |
| [PostHog Free](https://posthog.com/pricing) | Each month: 1 million events, 1 million flag requests, 100,000 exceptions, and [100,000 AI events](https://posthog.com/pricing.md). At a billing limit, PostHog stops data for that product |
| [Better Stack Free](https://betterstack.com/pricing) | 10 monitors and heartbeats in total, and 1 status page. The page describes this plan for personal projects |
| Sentry for Agents SDK | [Support starts](https://docs.sentry.io/platforms/javascript/guides/cloudflare/features/agents-sdk/) at `@sentry/cloudflare` 10.69.0. npm listed 11.29.0 as the latest version |

The research did not confirm a check interval for Better Stack Free.
The research did not confirm that Cloudflare Issues ignores log sampling.
