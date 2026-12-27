# Phase 3 baseline

This record shows the web application before the Phase 3 visual changes. Later tickets run the [same command](../../testing.md#pictures-of-every-feature-group) and compare the result with it.

| Item | Value |
|---|---|
| Application commit | `462677d` with the tag `phase-3-baseline` |
| Command commit | `422ff2448edc7466cf0645e9d190d69a9d6ee483` |
| Date | 2026-12-27 |
| Build | web, `vp dev --mode e2e` |
| Browser | Chrome/159.0.0.0, `agent-browser` 0.41.0 |
| System | linux x64, Node.js v26.15.1 |
| Pictures | 238, light and dark, 390 × 844 px and 1440 × 900 px |

The command is newer than the application commit. No application source changed between the two commits. `manifest.json` contains the command commit.

## Files

- [measurements.md](./measurements.md) records five task times and the frame times.
- [manifest.json](./manifest.json) lists each picture with its SHA-256.
- The [`phase-3-baseline` release](https://github.com/AdamAbd/duckbot/releases/tag/phase-3-baseline) contains the pictures in `phase-3-baseline-screens.tar.gz`. The set is too large for the repository.

## Sample data

| Item | Value |
|---|---|
| User | Alex Doe, `alex@example.test`, Asia/Jakarta |
| Bots | Chief of Staff, Research Bot, Code Bot |
| Model | duckbot-echo (Echo Model) |
| Services | Local fakes of the Model API, Composio, Infisical, GitHub, MCP, Instabox, email, and a Desktop |
| Times | Clock times show 09:41, but Routine times and quiet hours stay. Durations show 3s. Dates are the real dates of the run. |

No picture contains data of a real User. The command needs no paid service.

## Feature groups

| # | Group | Pictures | Source at 390 px | Note |
|---|---|---|---|---|
| 1 | Account access | 12 | Web application in a narrow window | |
| 2 | Chat and replies | 26 | Web application in a narrow window | |
| 3 | Approvals and Secrets | 12 | Web application in a narrow window | |
| 4 | Desk and Memory | 20 | Web application in a narrow window | |
| 5 | Routines | 12 | Web application in a narrow window | |
| 6 | Computers and Coding Agents | 16 | Web application in a narrow window | |
| 7 | Groups and Channels | 20 | Web application in a narrow window | |
| 8 | Tasks | 16 | Web application in a narrow window | |
| 9 | Account settings | 8 | Web application in a narrow window | |
| 10 | Models and providers | 12 | Web application in a narrow window | |
| 11 | Apps and Vault | 20 | Web application in a narrow window | |
| 12 | Bot settings | 24 | Web application in a narrow window | |
| 13 | Notifications | 4 | Web application in a narrow window | |
| 14 | Page recovery | 8 | Web application in a narrow window | |
| 15 | Admin | 0 | None | Not in the code. The code has no owner account, no /admin route, and no Admin page. M48 adds the group. |
| 16 | View and control | 0 | None | Not in the code. The code cannot show or control the screen of a Computer or a Desktop. M15 adds the group. |
| 17 | Email for Bots | 8 | Web application in a narrow window | |
| 18 | Usage | 4 | Web application in a narrow window | |
| 19 | Skills | 16 | Web application in a narrow window | |
| 20 | Bots and sharing | 0 | None | Not in the code. Settings has no Bots tab, and a User cannot share a Bot. M28 and M46 add the group. |
| 21 | Images and voice | 0 | None | Not in the code. A Bot cannot make pictures, and the Composer has no voice. M37 and M44 add the group. |

## Limits

- Desktop and Android have no pictures here. Desktop shows the same shared screens.
- The 390 px pictures use a closed sidebar. `sidebar-open` in Chat and replies shows the default state.
- The pages for 404 and 500 are light in both themes. The application does not have a dark version of them.
- The Usage page cannot load after a direct chat with a Coding Agent. Its picture shows the page before such a chat.
- `sidebar-open` has only 390 px pictures, because the sidebar is open in all 1440 px pictures.
- A second run on the command commit had no network and gave the same 238 files. In 21 of them, at most 21 pixels had a visible difference.
