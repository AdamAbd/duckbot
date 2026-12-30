# Phase 3 proposal: Skill catalog

[Skills flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937018) · Code and vendor check 25 December 2026

**Status:** The owner approved the layout on 25 December 2026. It is in the Figma library section `Skills` and in lanes 19.01 to 19.06. The first mobile list is still in lane 11.05. Cases 19.01 to 19.03 show the problems and a stopped Skill. The browser and Desktop Linux share the Catalog and review screens. Mobile verification remains open.

**Goal:** The User can find a Skill, review its files and safety checks, or add a private Skill.

[harness.md](../architecture/harness.md) has the rules of the page. This document has the work.

## Current behavior

| Area | Today |
|---|---|
| Sources | GitHub, or an `owner/repo` name from skills.sh. Both read the files from GitHub (`packages/harness/src/skills/github.ts`). |
| Catalog | Settings shows published Skills by topic and rank. The browser and Desktop filter the list locally. |
| Updates | A User with a Catalog version gets the published commit when they select `Update`. A newer GitHub commit stays out of the update. Direct GitHub installations keep their source unless the owner stops the Skill. |
| Safety checks | The server reads results by repository, folder, and commit. It reads them again before installation or update. |
| Upload | The User can review a folder, a ZIP file, or a draft from a Bot. |
| Limits | 50 files, 256 KB for each file, and 1 MB in total. A review expires after 1 hour. |

## Decisions

The owner made these decisions on 25 December 2026.

- The first page has topic cards and a ranked list with short descriptions.
- Each topic card has an icon. `Official` is the first card and `All topics` is the last card.
- A Skill has no logo. It shows its publisher.
- One failed safety check blocks the installation. The User cannot continue.
- OD-18.1: The owner makes the first catalog. Duck Bot does not read the skills.sh API at the start, because the [official API](https://www.skills.sh/docs/api) accepts only the token of a Vercel project.
- OD-18.2: A `warn` result shows an orange notice. The User can install the Skill.
- OD-18.3: The User can install a Skill that has no safety check. The page tells the User to read the files first, and scripts always ask for Approval.
- OD-18.4: The list shows the number of installs. The owner enters each number from skills.sh by hand and saves the date. When Duck Bot has more Users, the owner changes all Skills to the number that Duck Bot counts.
- OD-18.5: The owner saves the safety check results and their date for each fixed version in the catalog.
- The owner enters all of this in [Admin](./phase-3-admin.md) (M48). `Stop for everyone` stops a dangerous Skill for all Users.

A missing result gives no safety guarantee. The User can review the files and install a version that has no results.
If Duck Bot cannot read the results, the installation stops. A catalog outage does not hide installed Skills or disable GitHub links.

---

## M45: Skill catalog and own Skills

**Depends on:** The new Settings layout from [M23](./phase-3-ui.md), EG-01, and EG-02.

**Scope**

| Area | Work |
|---|---|
| Catalog | The owner selects the Skills. Each entry has a source, a fixed version, a topic, a publisher, and a rank |
| Ranked list | Show the Skills with their rank, description, and publisher. Also show the number of installs that the owner entered |
| Descriptions | Write a short description for each entry. Use `SKILL.md` as the source |
| Topics | The owner selects the Skills of each topic. `Official` shows Skills from the company that makes the product |
| Search | One field accepts words or a GitHub link. Words search only the catalog of Duck Bot. A link shows each Skill in that repository |
| Details | Show the safety checks, Action Classes, and files. Show the installs and stars with the date when the owner entered them. `Add` in the list opens this page |
| Safety checks | The owner enters the results for each fixed version. A new version starts without results. A Skill from a GitHub link or an upload has no results. Read the results again on the server at `Install`. A failed check stops the installation, also for a direct request to the server. A warning or no result does not stop it |
| Upload | Accept a folder or a `.zip` file with a `SKILL.md`. Use the current limits. Reject paths outside the folder, links, and archives that become too large. Keep uploads private to the User. Exclude them from Shared Bots |
| Make with a Bot | Open a new chat. The Bot writes the files. The User reviews them before the installation |
| Installed list | Show `By acme`, `Added by you`, or `Made by Chief of Staff` |
| Privacy | Search stays inside Duck Bot. A GitHub link sends only the repository name to GitHub |

**Not in scope:** Publishing a Skill to skills.sh, ratings, and reviews.

**Acceptance**

- [ ] The 12 topics, the ranked list, and search work on web, Desktop, and mobile.
- [ ] A Skill with a failed check cannot be installed from the page or with a direct request.
- [ ] A check that fails after the User opens the page still stops the installation.
- [ ] A GitHub link with three Skills shows three rows.
- [ ] An upload without `SKILL.md`, with more than 50 files, or with more than 1 MB shows the reason and saves nothing.
- [ ] A script in an uploaded Skill always asks for Approval.
- [ ] A Skill with a warning shows an orange notice, and `Install` works.
- [ ] When the catalog does not load, the page says so. Installed Skills and GitHub links continue to work.
- [ ] An expired review asks for the files again.
- [ ] No request to GitHub for a Skill contains the name or ID of a User or a Bot.

## Evidence limits

- We read the API documentation. We did not call the API, because it needs a Vercel token.
- The screens use names and numbers from skills.sh on 25 December 2026. They are examples.
- The checks in the screens come from other companies. A new Skill can have none.
