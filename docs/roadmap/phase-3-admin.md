# Phase 3 proposal: Admin

[Admin flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2456-36027) · Code check 25 December 2026

**Status:** The owner approved the layout on 25 December 2026. It is in lanes 15.01 to 15.04. Cases 15.01 to 15.04 show the problems. Cases 19.02 and 19.03 show a stopped Skill to the User. The milestone is still a proposal. No Development Plan board exists yet. The owner can open Overview and Users on web and Desktop.

**Goal:** The owner sees how Duck Bot is used, and manages the catalogs without a deploy.

[ADR 0017](../adr/0017-admin-owner-only.md) has the decision on access and data. [routes.md](../architecture/routes.md#admin) has the addresses.

## Current behavior

| Area | Today |
|---|---|
| Access | Only the account in `ADMIN_OWNER_ID` can open Admin. |
| Analytics | Overview and Users show counts from D1. |
| Skills | Each User installs from GitHub. Duck Bot has no catalog and cannot stop a Skill. |
| Bots | The owner can edit, test and publish ready-made Bots. |

## Decisions

The owner made these decisions on 25 December 2026.

- Admin is a separate web page with its own sidebar. It is not a tab in Settings.
- Only the owner has access. There are no invitations and no roles.
- Analytics has four topics: User growth, Skills and Bots, feature use, and system health.
- Admin never shows chat, Memory, or Secrets. It never lists a person.
- `Turn off` stops new installations. Users who have the Skill or Bot keep it.
- `Stop for everyone` is for a dangerous Skill. All Bots stop using it immediately.
- The catalog shows the installs from skills.sh at first. The owner enters them by hand (OD-18.4). When Duck Bot has more Users, the owner changes all Skills to the number that Duck Bot counts. The list never mixes the two numbers.
- OD-20.1: A User's own server ([M10](./phase-3.md)) gets the catalogs and the stops from the Duck Bot server. It sends no User data.

No open decision is left in this document.

---

## M48: Admin

**Result for the owner:** The owner finds a problem, publishes a Skill or Bot, and stops a dangerous Skill from any device.

**Depends on:** The catalogs of [M45](./phase-3-skills.md) and [M46](./phase-3-ready-made-bots.md). The privacy tests start with this milestone and continue in [M33](./phase-3-observability.md).

### Analytics

| Page | Content |
|---|---|
| Overview | The most important problem, then active Users, new Users, Runs, and failed Runs. One chart and the most added Skills and Bots |
| Users | All, active this week, active today, and returned after one week. New Users each day, and who comes back for each week of sign-up |
| Features | The number of Users for each feature, what starts a Run, and the most connected Apps |
| Health | Failed Runs each day, the reasons, and the state of Chat, Routines, Email, and Notifications. `Open logs` goes to Cloudflare |

- The period is 7, 30, or 90 days. The page shows when the numbers were updated.
- An active User sent a message or had a Run on that day.
- Count each event one time, also after a retry.
- Use UTC dates. Count each Run on its start date.
- Activity counts start on the date of D1 migration `0021_admin_activity`. The first day can be incomplete.
- Keep earlier signup counts. Compare activity only when both periods have data. Omit groups with an incomplete first return week.
- If D1 fails, the Bot, Group or Channel tries again. The `syncActivity` alarm keeps the date and optional Run digest and failure flag.
- Group Users by the Monday of the week they joined. Week 1 covers days 7 to 13 after signup.
- Show a return week only after it ends for all Users in that group.
- Show no money amounts.
- Features counts each active User once per feature in the period. Run origins apply to the same Runs as Overview.
- The UserHub updates connected App counts after connection changes and when the User opens the App catalog.
- D1 stores only known App IDs, fixed feature labels and public Skill IDs for these counts.
- The Skill list groups versions by repository and folder. Added and Removed count distinct Users. Used this week covers seven UTC dates.
- Admin must omit the number of Users who can update a Skill. The counts combine versions and cannot identify eligible installations.
- Failed Runs counts Runs that use the Skill. Overview lists live Skills by new Users in the period.
- The owner can select Duck Bot counts for all public installs. The default uses the numbers the owner enters.

### Health

D1 migration `0027_admin_health` adds a fixed failure code and one measurement per service.
The Bot selects a code before it queues a failed Run. Unknown codes and earlier failures appear as `Other`.
Each reason shows its share of all failed Runs in the selected period.

The latest measurement within 24 hours sets the service state. Otherwise, Health shows `No data yet`.
The period selector changes the Run counts only.
A service shows `Slow` at or above its limit. The largest ratio of delay to limit appears first.
These provisional limits for NEW-13 are in `slowAfter` in `apps/web/src/server/admin-analytics.ts`.

| Service | Measurement | Limit |
|---|---|---|
| Chat | Start of a direct Turn to the first text | 10 seconds |
| Routines | Scheduled time to the alarm callback | 60 seconds |
| Email | Start of an approved send to acceptance by the provider | 60 seconds |
| Notifications | Start of a push batch to completion with an accepted push or a Web Push timeout | 5 seconds |

These measurements exclude delivery to the device or inbox. The service times contain no User ID or content.

### Skills

| Step | Work |
|---|---|
| Add | Paste a GitHub link. Duck Bot shows each Skill in the repository and saves a draft |
| Draft | The owner writes the name and description, selects the topic and the place, and enters the installs and the check results |
| Publish | A failed check prevents it. A missing result shows a warning and permits it |
| New version | Show each changed line. The check results start empty. Users keep their version until they select `Update` |
| Turn off | For new Users only. The owner can turn the Skill on again |

Open a live Skill and select `Review` when a new version is available.
Read the added and removed lines. Admin identifies binary files by name.
Enter new safety results. Select `Publish` to offer the version to Users.
A User must select `Update` to install it.

### Stop for everyone

- The dialog `Turn off` has two choices. `Turn off for new Users` is the default. `Stop for everyone` needs a reason, and Users read that reason.
- A stop applies to each version of the Skill from the same repository and folder. A User cannot install one from a GitHub link.
- A Bot does not load the Skill and does not run its scripts. A Run that already uses the Skill stops before its next step with the Skill. The reply says why.
- The files stay. In Settings, the Skill is first in the installed list under `Stopped by Duck Bot`. Its page shows the reason and `Remove`. The User cannot turn it on.
- `Turn on` works only after all checks pass. The Skill then works again for the Users who still have it.
- The owner can also publish a safe version. The User selects `Update` to install it. Earlier unsafe versions stay blocked. Each safe version stays available to its Users until the next stop.
- A ready-made Bot that uses the Skill continues without it.

### A User's own server

- The server reads the catalogs and the stop list from the Duck Bot server at least one time each hour. It saves a copy.
- The request contains no User, Bot, or Skill name, and no count. The Duck Bot server still sees the network address of the server.
- If the Duck Bot server does not answer, the last copy stays valid. A new stop then arrives later.
- Admin does not count the Users of these servers.
- `/admin` is off on these servers.

### Bots

Apply D1 migrations through `0029_ready_bot_updates` before the Worker update.
The migration counts existing copies from their creation dates. It cannot recover copies that Users already removed.
Added and Removed count distinct Users across versions. Used this week counts Users with a message in the last seven UTC dates.
Overview uses the first Add date of each User. The publication dialog counts Users who still have a copy.
Turn off hides the Bot and blocks new copies. A new publication makes the Bot available again.
Set `ADMIN_OWNER_ID` and configure the main BYOK Model for that account.
Enter sample text from test accounts only. Never enter personal data or Secrets.
Read the [test rules](../architecture/harness.md#tests-of-ready-made-bots) before publication.

| Step | Work |
|---|---|
| Edit | The owner changes a draft. Users keep the live version |
| Test | Run the example questions with the keys and test data of the owner. Never use the data of a User |
| Publish | All questions must pass, and each Skill must pass its checks. The owner writes what changed |
| Update | No copy changes on its own. The User selects `Update` ([M28](./phase-3-expansion.md#m28-shared-bots)) |
| Turn off | For new Users only. Copies continue to work |

### Mobile

The same address opens a short list first. The owner can read all analytics pages, manage Skills, and stop a dangerous Skill. The owner can also edit and test Bots in a narrow browser.

**Not in scope:** A list of Users, access to an account, roles, messages to Users, billing, and Bots that Users share.

**Acceptance**

- [ ] Another account, a signed-out visitor, and a server without the owner setting get the normal `404` page. Each Admin API route returns `404`.
- [ ] A test with known chat, Memory, Profile, and Secret values finds none of them in the Admin data or responses.
- [ ] The counts for one test day match the test events. A repeated event does not change them.
- [ ] Account deletion removes the daily rows of that User.
- [ ] The server refuses to publish a Skill with a failed check, also for a direct request.
- [ ] After `Stop for everyone`, the next use of the Skill by a Bot fails, and the reply shows the reason. The test covers `/`, a selection by the Bot, a Routine, and a script.
- [ ] A stopped Skill cannot be installed or updated from the catalog or a GitHub link.
- [ ] If Duck Bot cannot read the stop list, a Bot does not load the Skill.
- [ ] A stop reaches a User's own server in one hour or less. The request contains no User data.
- [ ] `Turn off for new Users` changes nothing for a User who has the Skill.
- [ ] A Bot version with a failed question cannot be published.
- [ ] If the numbers do not load, Skills and Bots still open.

## Evidence limits

- All numbers in the screens are examples. We did not measure the cost of the daily counts.
- A stop finds a Skill by its repository and folder. It does not find a copy that a User uploaded or that has a different repository.
