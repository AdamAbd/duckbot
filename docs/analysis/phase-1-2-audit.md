# Phase 1 and Phase 2 Audit

Audit date 22 December 2026. The audit covers `main` at commit `9a850a7`.
**Update:** Commit `62bc666` closed the 12 Entry Gate defects (EG-01 to EG-12) on 23 December 2026. The text below shows the state before this commit.

Four read-only audits compared the [Phase 1](../roadmap/phase-1.md) and [Phase 2](../roadmap/phase-2.md) plans with the code.

## Method

- Each deliverable gets one point for Done, half a point for Partial, and zero points for Missing.
- A documented change of plan counts as Done.
- The score measures presence. It does not measure reliability.
- No test used a live vendor account, a real Android device, or a paired physical Desktop.

## Scores

| Milestone | Scope | Exit criteria |
|---|---:|---:|
| M1 Foundation | 42.5 of 48 (89%) | 4.5 of 6 (75%) |
| M2 Harness | 32.5 of 39 (83%) | 6 of 7 (86%) |
| M3 Computer and Coding Agents | 21.5 of 26 (83%) | 4.5 of 6 (75%) |
| **Phase 1** | **96.5 of 113 (85%)** | **15 of 19 (79%)** |
| M4 to M8 without Desktop builds | 36.5 of 41 (89%) | 6.5 of 8 (81%) |
| M8 Desktop builds and notification actions | 3 of 4 (75%) | 0.5 of 1 (50%) |
| **Phase 2** | **39.5 of 45 (88%)** | **7 of 9 (78%)** |

## Test Results

| Check | Result on 22 December 2026 |
|---|---|
| `vp check` | 0 errors and 25 warnings |
| `vp test` | 624 of 624 tests pass |
| Web E2E on macOS, 11 files | 9 files pass. `f1.e2e.ts` and `f2.e2e.ts` fail. |
| CI on `main` | The run of 19 December fails in `f2.e2e.ts`. |

- `f1.e2e.ts` failed in a different test on each of two runs. The test is not stable.
- `f2.e2e.ts` failed twice at line 179. The test presses `Control+a`, which does not select all text on macOS.
- The CI failure in `f2.e2e.ts` is a different test. It sets the Model slots.

Repair these tests before the Entry Gate work. A failed CI run can hide a new defect.

## Entry Gate

Repair these defects before a Phase 3 release. Add one regression test for each defect.
The Source column shows how the audit confirmed the defect.

| ID | Defect | Code | Required result | Source |
|---|---|---|---|---|
| EG-01 | Auto-Review can approve an email. It ignores `alwaysAsk`. | `packages/harness/src/bot/bot-agent.ts:1138` | Only the User can approve a tool that has `alwaysAsk`. | Code |
| EG-02 | The App classifier tests read verbs first. `TRELLO_CREATE_LIST` becomes `read`. | `packages/domain/src/tools.ts:35` | A write verb always has priority over a read verb. | Code and a direct test |
| EG-03 | Claude Code can run a sandboxed shell command without an Approval. | `apps/desktop/src-tauri/src/bridge/vendors.rs:72` | Each shell command follows the Policy of the Bot. | Code and vendor documentation |
| EG-04 | The email check accepts SPF or DKIM from a different domain. | `packages/domain/src/email.ts:142` | The authenticated domain must match the `From` domain. | Code |
| EG-05 | An invalid vendor policy in KV permits new Runs. | `packages/harness/src/coding/vendor-gate.ts:22` | An invalid value or a read error stops new Runs. | Code |
| EG-06 | A new message denies a background Approval. The Desk card stays open. | `packages/harness/src/bot/bot-agent.ts:580` | A background Approval stays open. Each decision updates Desk. | Code |
| EG-07 | A restart during a Group reply leaves the Group in the `working` state. | `packages/harness/src/bot/bot-agent.ts:148` | The Group receives the failed state and accepts the next message. | Code |
| EG-08 | Folder access stays on the Desktop after a removal on the web. | `apps/desktop/src-tauri/src/bridge/service.rs:275` | Each removal deletes the folder list. Pairing starts at `No access`. | Code |
| EG-09 | Stop during startup can leave an active Coding Agent. | `apps/desktop/src-tauri/src/bridge/runner.rs:359` | Stop ends the Run within 5 seconds in each state. | Code |
| EG-10 | New Users get the UTC timezone. No client sends the device timezone. | `packages/domain/src/user.ts:20` | Sign-up saves the IANA timezone of the device. | Code |
| EG-11 | Duck Bot drops Effort for most Models. | `packages/harness/src/turn/model-router.ts:59` | The vendor request contains the selected Effort. | Code |
| EG-12 | Duck Bot does not disable prompt storage in AI Gateway logs. | `packages/harness/src/turn/model-router.ts` | Each AI Gateway request sets `cf-aig-collect-log-payload` to `false`. | Code |

## Other Gaps

- Triggers need manual setup. Duck Bot does not register them with Composio, and no screen shows the webhook URL.
- Routine and Task tools have Action Class `read`. Text from an email can cause a Routine change without an Approval.
- Two Bots can open Channel Threads for each other until the daily Run budget stops them.
- These functions have no screen: edit, pause, and delete a Bot, `Pause all Runs`, launch at login, and report removal.
- The Desktop and mobile apps contain one fixed server address. A different server needs a new build.
- FCM push works only with one Google project.
- D1 rows, Durable Object names, and Vault encryption use the User ID as their key.
- The Bridge sends JSON text only. It has no binary channel and no terminal channel.

## Limits

- The audit confirmed most defects from the code. It did not reproduce them in a live system.
- Real Android devices, macOS notification buttons, live email, and live OAuth need a manual check.
