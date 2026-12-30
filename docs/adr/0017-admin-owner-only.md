# ADR 0017: Admin Is for the Owner Only and Counts Without Content

- **Status:** Accepted
- **Date:** 2026-12-25

The owner of the Duck Bot service has one web page, `/admin`. It shows analytics and manages the catalogs of Skills and ready-made Bots.

This decision has three parts:

1. **One account has access.** The server compares the signed-in User ID with one Worker setting. There are no invitations and no roles.
2. **Duck Bot counts events itself.** Admin reads daily numbers from D1. It never reads chat, Memory, Profile, Vault, or files.
3. **The owner can stop a dangerous Skill for all Users.** The other catalog actions never change what a User already has.

| Option | Decision | Reason |
|---|---|---|
| **One User ID in a Worker setting** | Adopt | A change needs a deploy, so a stolen session cannot add a second owner. An email address can change, but the ID does not |
| **An owner role in the database** | Reject | One write error could give access to a User |
| **Own daily numbers in D1** | Adopt | The numbers stay in one place. The data model has no field for content |
| **PostHog as the source for Admin** | Reject | Admin would depend on a second vendor. PostHog keeps its work from [M31](../roadmap/phase-3-observability.md): flags and Model metrics |
| **Remove a dangerous Skill from each account** | Reject | The User could not see what happened. A stop keeps the files and shows the reason |

## Current State

- The Worker checks `ADMIN_OWNER_ID` for each Admin request. Web and Desktop have the Admin sidebar.
- D1 stores one UTC date per active User and day. Each Run has a digest, a date, a User ID and a failure flag. The digest prevents duplicate counts. Account removal deletes both sets of rows.
- D1 stores each Skill stop by repository and folder. A stop keeps the files in R2.
- The Bot checks the stop list before it loads a Skill and before each later Model or tool call.
- Duck Bot checks the stop list again when it installs or updates a Skill.

[M48](../roadmap/phase-3-admin.md) contains the work.

## Consequences

- All other accounts get the normal `404` page and a `404` from the API. The answer does not say that Admin exists.
- Without the setting, Admin is off for each account.
- Each `/admin` API request checks the ID again. A hidden button is not a control.
- Active Users and returning Users need one row for each account and day. This row has only the User ID and the date. [Account deletion](../roadmap/phase-3-account.md) removes it.
- A Bot checks the stop list each time it loads a Skill. If Duck Bot cannot read the list, the Bot does not load the Skill.
- A User's own server ([ADR 0013](./0013-self-hosting-and-push-relay.md)) reads the catalogs and the stop list from the Duck Bot server. It sends no User data and keeps the last copy when Duck Bot does not answer. A Bot on that server checks the saved copy.
- [ADR 0006](./0006-single-user-accounts.md) stays valid. Admin gives no access to the records of a User.
