# ADR 0006: Single-User Accounts Through Phase 2

- **Status:** Accepted
- **Date:** 2026-12-06

Duck Bot does not support Workspaces, Teams, or member invitations in Phase 1 or Phase 2. One User owns every record directly. Every Group and Channel contains one User and multiple Bots.

Two reasons drive this decision:

1. Vendor Terms of Service (Anthropic, OpenAI, and Antigravity) prohibit sharing or pooling individual entitlements. Every Coding Agent login and BYOK Key must belong clearly to one person.
2. Single-user tenancy simplifies Permissions, Vault access, and billing.

## Consequences

- Multi-user Workspaces (multiple humans in one Group or Channel) move to Phase 3+.
- Multi-user support requires migrating data ownership from User to Workspace and enforcing entitlement guards across humans. Duck Bot accepts this future migration cost intentionally.

## Update, 24 December 2026

Phase 3 does not add Workspaces. M28 lets a User share a Bot as a copy, and the copy belongs to the User who adds it ([phase-3-expansion.md](../roadmap/phase-3-expansion.md#m28-shared-bots)). One User still owns every record, so this decision stays valid in Phase 3.
