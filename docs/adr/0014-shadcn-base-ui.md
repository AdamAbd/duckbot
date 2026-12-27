# ADR 0014: Move shadcn/ui from Radix to Base UI

- **Status:** Accepted
- **Date:** 2026-12-22

Duck Bot uses shadcn/ui on [Base UI](https://base-ui.com/) (`base-nova` for UI, `base-rhea` for chat). Base UI replaces Radix in web and Desktop components. Duck Bot does not add UI SDK (`@ui-sdk/*`) now.

The owner prefers Base UI because its maintenance is more active. This decision closes OD-10.9 in the Phase 3 plan. It changes the Radix base in [ADR 0011](./0011-chat-components-shadcn-ai-elements.md).

| Option | Decision | Reason |
|---|---|---|
| **shadcn/ui on Base UI** | Adopt | It is stable, actively maintained, and the shadcn default |
| **shadcn/ui on Radix** | Replace step by step | It still works, but it had a long period without a stable release |
| **shadcn/ui on UI SDK** | Review later | It is in beta (`0.1.0-beta.26`) and has no React Native support |
| **UI SDK without shadcn/ui** | Reject | Duck Bot would have to build and maintain every component style |

## Evidence (checked on 2026-12-22)

| Fact | Base UI | Radix |
|---|---|---|
| Commits in the last 90 days | 440 | 136 |
| Latest stable version | 1.10.0 (18 December) | 1.9.1 (17 December) |
| Longest recent release gap | None found in 2026 | 13 August 2025 to 6 June 2026 |

- shadcn/ui selects [Base UI for new projects](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) since July 2026.
- Radix is not deprecated, and its releases started again in 2026. shadcn/ui still supports it and does not require a migration.
- A gallery trial on the Phase 3 branch (16 December) passed the same Switch and Dialog tests with Radix, Base UI, and UI SDK. It did not cover screen readers, hydration, or bundle size.

## Current State

The migration started on 27 December 2026. Dialog, Alert Dialog, Sheet, Dropdown Menu, Popover, Tooltip, Select and Combobox use Base UI. Switch, Checkbox, Radio Group, Tabs, Toggle, Toggle Group, Progress, Collapsible, Avatar and Separator use it too. Label is a plain `<label>`, because Base UI has none. Button and eight other parts use the Base UI `useRender` to render as a link. The [comparison](../analysis/settings-dialog-base-ui.md) has the results and the rules.

8 files in `packages/ui/src` still import `radix-ui`. Drawer (`vaul`) and Command (`cmdk`) stay on their libraries. A [test](../../scripts/radix-imports.test.ts) stops new imports. On 22 December, 77 lines used `asChild`, 14 of them outside `packages/ui`.

## Consequences

- Build each new shadcn component on Base UI. Do not add new `radix-ui` imports.
- Migrate one component and its usage at a time. Radix and Base UI can coexist during the migration, with the [shared layer](../analysis/settings-dialog-base-ui.md#how-the-two-libraries-work-together).
- Use the official [shadcn migration skill](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default#when-youre-ready-to-migrate). Base UI uses `render`, not `asChild`, and different state attributes and CSS variables.
- Test focus, focus return, nested popups, form reset, hydration, and screen reader output for each component.
- Keep the 14 / 12 / 24 text sizes, props, and look of each component ([ADR 0004](./0004-shared-ui-platform-files.md)).
- Native files (`.native.tsx`) do not change. They use React Native Reusables.
- Remove the `radix-ui` dependency after the last import is gone.
- `vaul` (Drawer) and `cmdk` (Command) install `@radix-ui/*` packages themselves. Some Radix code stays until Duck Bot replaces these two libraries.

## When to Review UI SDK

Review UI SDK when it has a stable release, when it supports React Native, or when a Bot must operate Duck Bot screens through its [agent bridge](https://ui-sdk.dev/docs/agents/connect-an-agent). An agent must never operate an Approval control ([ADR 0002](./0002-agents-sdk-host-tanstack-ai-loop.md)).
