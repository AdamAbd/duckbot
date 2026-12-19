# Phase 3 — Observability, Crashes, and Feature Flags (M30–M33)

**Status:** Proposal (synchronized with Figma `Development Plan` board `12 · Phase 3 · Observability, Crashes, and Feature Flags`).

**Goal:** Monitor edge Workers, Durable Objects, Desktop Rust daemons, mobile native runtimes, and Model loops with zero duplicate log billing and zero privacy leaks.

```mermaid
flowchart LR
  M30[M30 Cloudflare Obs & Issues] --> M31[M31 PostHog Flags & Metrics]
  M31 --> M32[M32 Sentry Crashes & APM]
  M32 --> M33[M33 Uptime & Privacy CI]
```

---

## Validated Observability Stack

Duck Bot runs on **Cloudflare Workers Paid** with Observability and Issues enabled. Paying for third-party backend log aggregation (such as paid Better Stack Logs) duplicates Cloudflare Workers Logs (`50 GB` included per billing cycle) and native Issues. Duck Bot adopts a layered stack with minimal overlap:

| Layer | Tool | Exact Responsibility |
|---|---|---|
| **Edge and Durable Objects** | **Cloudflare Workers Observability + Issues + AI Gateway** | Worker and Durable Object logs, traces (`head_sampling_rate: 0.05`), 5xx responses, native Issues (`observability.issues.enabled: true`, zero SDK overhead), webhook automations, and `15m` Workers Logs threshold monitors for runaway alarms |
| **Cross-Platform Crashes and Agent APM** | **Sentry** | Native and JS crash reporting on Web (`@sentry/tanstackstart-react`), Desktop (`tauri-plugin-sentry` + Rust `sentry` crate with `minidump`), and Mobile (`@sentry/react-native`), plus distributed AI traces via TanStack AI `otelMiddleware` and optional `@sentry/cloudflare` (`instrumentAgentWithSentry`, SDK `10.69.0+`) |
| **Product, Feature Flags, and Model Metrics** | **PostHog** | User funnels, retention, feature flags for safe Model, prompt, and tool rollouts, and privacy-safe AI Observability tied to User cohorts |
| **External Uptime and Status** | **Better Stack (Free tier only)** | One public status page plus external HTTP uptime checks and heartbeat monitors (up to 10 monitors and 10 heartbeats at US$0) |

### Lean Early-Stage Path (US$0 Beyond Cloudflare)

Before commercial multi-User traffic begins, Duck Bot can run at US$0 beyond Cloudflare Paid:

- **Cloudflare Observability + Issues + AI Gateway:** Source of truth for all Worker, Durable Object, and Model gateway logs and errors.
- **PostHog (Free tier):** `1M` analytics events, `1M` feature flag requests, `100K` error tracking exceptions, and `100K` AI Observability events per month with unlimited seats. Set billing limits to US$0 to prevent surprise overages.
- **Better Stack (Free tier):** One public status page and external uptime or heartbeat pings.
- **Upgrade trigger to Sentry:** Enable Sentry when Desktop Rust panics, native minidumps, mobile ANR or OOM crashes, or multi-step agent latency waterfalls require native crash symbolication and distributed tracing.

---

## M30 — Cloudflare Native Edge Observability

| Area | Work |
|---|---|
| Wrangler config | Enable `observability.issues.enabled: true` (Wrangler `4.134.0+`), `observability.redact_query_string: true`, `logs.enabled: true`, `traces.enabled: true` (`head_sampling_rate: 0.05`), and `upload_source_maps: true` |
| Handled failures | Route caught runtime errors to `console.error()` so Cloudflare Issues groups them automatically without an SDK |
| Runaway alarms | Create a `15m` Workers Logs threshold monitor for runaway Durable Object alarms and budget-exhaustion warnings |
| Automations | Configure Cloudflare Issues webhook automations (up to 50 per account). Remove paid Better Stack Logpush or Tail Worker log forwarding |

**Exit criteria:** Unhandled Worker exceptions and 5xx responses appear with source-mapped stacks in Cloudflare Issues and trigger a webhook automation.

---

## M31 — PostHog Feature Flags and Privacy-Safe Model Metrics

| Area | Work |
|---|---|
| Workers flushing | Use `posthog-node` (`5.55.0+`, native `workerd` export). Wrap `posthog.captureImmediate()` and `posthog.shutdown()` inside `ctx.waitUntil()` so isolates never drop events on freeze |
| Durable Object safety | Set `featureFlagsPollingInterval: null` inside `BotAgent` and `UserHub` DOs. On Cloudflare compatibility dates `2026-10-01` and later, pending polling timers prevent idle Durable Object eviction (`durable_object_io_tasks_prevent_eviction`) and increase billable duration. Refresh flag definitions via a shared Cloudflare KV cache or explicit `reloadFeatureFlags()` |
| AI Observability privacy | Set `privacyMode: true` on `posthog-node` so AI Observability strips prompts, outputs, and tool payloads (`$ai_input`, `$ai_output_choices`) while retaining model ID, token counts, latency, and trace IDs |
| Session Replay safety | Disable PostHog Session Replay on chat, Memory, Desk, and Vault routes. Mask any remaining sensitive views with `PostHogMaskView` and `ph-no-capture` |

**Exit criteria:** Feature flags evaluate inside `BotAgent` DO with `featureFlagsPollingInterval: null` without blocking idle DO eviction, and AI Observability records zero prompt or output text.

---

## M32 — Sentry Cross-Platform Crashes and Agent Tracing

| Area | Work |
|---|---|
| Client SDKs | Add `@sentry/tanstackstart-react` on Web, `tauri-plugin-sentry` + Rust `sentry` crate (`features = ["minidump"]`) on Desktop, and `@sentry/react-native` on Mobile (Android and iOS) |
| Avoid double-counting | Keep Cloudflare Issues as the primary source of truth for Worker runtime crashes. Wrap `BotAgent` DO with `Sentry.instrumentAgentWithSentry()` (`@sentry/cloudflare` `10.69.0+`) only when end-to-end distributed traces (Client -> Worker -> `BotAgent` DO -> tools) are needed |
| Agent waterfalls | Wire TanStack AI `otelMiddleware` (`@tanstack/ai/middlewares/otel`) into `chat()` so Sentry renders prompt -> tool call -> output latency waterfalls |
| Privacy guard | Set `recordInputs: false`, `recordOutputs: false`, and `sendDefaultPii: false` in Sentry and `otelMiddleware` |

**Exit criteria:** A simulated Desktop Rust panic (minidump) and Mobile native crash appear symbolicated in Sentry, and agent waterfalls connect Client -> Worker -> `BotAgent` DO spans with zero chat content.

---

## M33 — External Uptime and Privacy Scrubbing CI

| Area | Work |
|---|---|
| External uptime | Provision Better Stack Free tier for one public status page, 3-minute HTTP uptime monitors, and heartbeat pings for scheduled health endpoints |
| Privacy CI | Add automated canary scrubbing tests that inject synthetic Secret and chat strings through work turns, tool calls, and errors, asserting zero hits across Cloudflare Workers Logs, PostHog, and Sentry |

**Exit criteria:** The public status page reports live edge health and CI fails immediately if any telemetry sink receives chat text, Memory, Profile, or Secret values.
