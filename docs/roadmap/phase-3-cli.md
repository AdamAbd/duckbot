# Phase 3 proposal: Command Line, Folder Access, and Coding Agents

[Computers flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180786) · Code check 24 December 2026

**Status:** The owner approved the Settings layout and the decisions below on 24 December 2026. The layout is in the Figma library and in lanes 06.01 to 06.14. The milestones are still a proposal. No Development Plan board exists yet. The private `duckbot` package supplies help and version options. Its [deploy command](server-release.md) checks a server release. It has no Bridge commands yet.

**Goal:** The User adds a computer that has no screen. The User also manages folders and Coding Agents without a trip to that computer.

## Milestone summary

| Item | Result for the User | Depends on |
|---|---|---|
| M38 | The User pairs a server with one command. | Platform name fix from [M13](./phase-3-computers.md), EG-03, EG-08, EG-09 |
| M39 | The User adds and removes folders from each Surface. | EG-08 and protocol v2 from [M16](./phase-3-computers.md) |
| M40 | The User adds, turns off, updates, and removes Coding Agents for each computer. | M39 for the request on the Desktop, [M36](./phase-3-models.md) for Model options and computer colors |

## Settings layout

Settings → Computers has two groups: `Desktops` and `Cloud computers`.

- **Empty:** A picture card tells the User how to add a Desktop. After the first Desktop, one line replaces the card.
- **Row:** The line under the name shows a problem or a state, for example `Offline since 8:15` or `Waking up`. If all is well, it shows the logos of the Coding Agents that can work. Problems come first and have a button.
- **Icon:** A provider shows its logo. A provider without a logo shows a cloud. The color identifies the computer in Models too.
- **Name and color:** This dialog opens after Pairing or a cloud connection. Duck Bot selects a color that no other computer uses. The User can select one of eight colors. The dialog tells the User if a different computer has the same color. In the details, the pencil on the icon and `Name and color` in the menu open it again.
- **Updates:** If a Coding Agent has an update, this group is at the top of the main page. It has one row and one `Update` button for each Coding Agent on each computer. `Update all` appears for two or more updates.
- **Refresh:** The button is left of Close on desktop, and at the top right on mobile. It checks all computers again.
- **Details:** The page shows `Running now` with the Duckvatar of each Bot, `Folders`, `Coding agents`, and `Information`.

## Decisions

| ID | Decision | Result |
|---|---|---|
| OD-16.1 | Who confirms a new folder on a Desktop? | The User, on that Desktop or on a trusted phone. The phone part starts after M16 |
| OD-16.2 | How does the User install the command line tool? | Use `npx duckbot` with Node.js. Each system has an optional Bridge package. No install script runs |
| OD-16.3 | Where does a server without a keyring store the device key? | In a file that only the system account can read. An administrator of the server can also read it |
| OD-16.4 | Which systems come first? | Linux only |
| OD-16.5 | How does Duck Bot install a Coding Agent on a Desktop? | It runs the official installer after a yes on that Desktop |
| Items in use | Can the User remove an item that a Bot uses now? | No. This rule applies to a folder and a Coding Agent. OD-16.6 has the rule for a Desktop and a Computer |
| OD-16.6 | How does the User remove a Desktop or a Computer that has an active Run, for example a stolen laptop? | With `Stop Runs and remove`. The removal never waits for the Runs |

### Owner decisions of 2 January 2027

- The npm package and the command use the name `duckbot`. The owner must approve the first release.
- The installer runs in Node.js without the Bridge. Help shows each group only when it has commands.
- The launcher selects an optional package by operating system and processor. Linux x64 comes first.
- On a server without a screen, the yes for an installation and the vendor sign-in happen in a terminal on that server, for example through SSH. Duck Bot shows the command and the owner runs it there.
- An administrator must create a separate system account for Runs. The account for Runs cannot read the device key.

### Items in use

An item is in use when an active Run uses it. A Run that waits for an Approval is also active.

- A folder in use shows the Duckvatar of the Bot and has no menu.
- The menu of a computer in use shows `Remove` with the effect, for example `Stops 2 Runs`. A dialog shows each Run. `Stop Runs and remove` first ends the access of the computer, then stops its Runs. It does not wait for an answer from the computer.
- For a folder or a Coding Agent, the User stops the Run on the same page. `Remove` is then available.
- The server checks again when the User confirms the removal of a folder or a Coding Agent. If a new Run started, it refuses the removal and shows the Bot.
- `Turn off` is available for a Coding Agent in use. A dialog shows each affected Bot first. The active Run finishes. A Bot that uses it by default needs a different Coding Agent.
- If no Run uses a Coding Agent, but a Bot has it as its default, the Remove dialog also shows that Bot.
- An offline Desktop has no reachable Run. The User can remove it immediately. This is necessary for a lost computer.

## Current behavior

| Area | Today |
|---|---|
| Desktop: add | Only in the Desktop app, with the folder picker of the system. The limit is 64 folders. The app refuses the full disk. It refuses the full home folder on macOS and Linux. On Windows, the check reads only `HOME`, so it can miss the home folder. |
| Desktop: change | Not available. The User removes one folder and adds a different one. |
| Desktop: remove | Only in the Desktop app. |
| Desktop on web and mobile | The list is read-only. The User can select one allowed folder as the default. |
| Subfolders | An allowed folder also gives access to all folders inside it. |
| Remove during a Run | Allowed. The Desktop stops the affected Runs. |
| Coding Agents | Duck Bot finds the installed ones. No switch, install, or update control exists. |
| Computer | One Working folder for each Instabox account. The User changes it from each Surface. A Bot can have its own folder. |

The rule for Desktops is in [bridge.md](../architecture/bridge.md) and [ADR 0012](../adr/0012-interactive-agent-brain.md). It protects personal files. A person who steals a web session cannot give a Bot access to the full disk.

---

## M38: Command line

**Result:** The User runs one command on a server, types the code in Settings, and sees the server under `Desktops`.

**Scope**

- Use the shared Rust crate in `packages/bridge` for Desktop and the command line tool. The Desktop app keeps the Tauri adapter.
- Keep the same Pairing code, Ed25519 key, closed command list, and relay. M38 adds no new relay command.
- Read the computer name on each system. The current code reads it only on macOS.
- Run as a service that starts with the system and connects again after a restart.
- Support these commands. The names are examples:

| Command | Result |
|---|---|
| `duckbot pair` | Shows the Pairing code for 10 minutes |
| `duckbot folders add <path>` | Allows a folder. Also `list` and `remove` |
| `duckbot status` | Shows the connection, Coding Agents, and Runs |
| `duckbot stop` | Stops all Runs |
| `duckbot unpair` | Removes the key and the folder list |

- Release an npm package for Linux first.
- Store the device key in the keyring of the system. If the server has no keyring, use a file with mode `0600`. If the User removes the computer in Settings, its key stops working.
- Start at `No access`. Pairing gives no folder access.
- Send the `Run started` alert to the phone and web. A server cannot show a Desktop notification. The alert obeys the cards, the device switches, and quiet hours ([Notifications](../architecture/harness.md#notifications)).
- Never read or send the login of a Coding Agent.
- Run each Coding Agent so that it cannot read the device key and cannot use `duckbot` to add or approve a folder. File mode `0600` is not sufficient if both use one system account.

**Not in scope:** screen control, a remote shell, and a chat in the terminal.

**Exit criteria**

- [ ] A Linux server without a screen completes Pairing and one Run.
- [ ] The service connects again within 2 minutes after a restart.
- [ ] `duckbot stop` stops a Run in 5 seconds or less.
- [ ] A Run outside the allowed folders fails with `folder_not_allowed`.
- [ ] The Desktop app passes its current Bridge tests with the shared crate.
- [ ] On a server without a keyring, a different normal account cannot read the key file.
- [ ] A removed server cannot connect again with its old key.
- [ ] `Stop Runs and remove` ends the connection immediately, also when the computer does not answer. No later output of its Runs reaches a Bot.
- [ ] A Run on a server cannot read the key file, add a folder, or approve a folder.
- [ ] Logs contain no key, prompt, or output.

## M39: Folder access from each Surface

**Result:** The User manages folders in Settings → Computers on web, Desktop, and mobile.

| Action | Computer | Desktop |
|---|---|---|
| Add | Immediate | Needs a yes on that Desktop or a trusted phone |
| Add a folder inside an allowed folder | Immediate | Immediate. The Bots already have access |
| Change | Immediate | Remove, then add |
| Remove | Immediate, if not in use | Immediate, if not in use. It only reduces access |

**Scope**

- Add protocol v2 commands for a folder request and a folder removal. Use the version from M16. Do not make a second version.
- Show the request on the Desktop with the path, the Surface, and the time. On a server, a person approves it with `duckbot folders approve`. A server has no trusted phones.
- A trusted phone needs a separate permission to approve folders. The User gives this permission on the Desktop. Permission to view or control the screen is not sufficient.
- Check the path on the Desktop. Keep the current limits: no full disk, no full home folder, and no symlink outside the folder.
- Let the request expire after 24 hours. The Bot has no access before the confirmation.
- Refuse a removal from Settings during a Run. If the User removes a folder in the Desktop app, stop the affected Runs as today. If the Desktop is offline, the relay blocks the folder immediately. The Desktop removes it on the next connection.
- Never send folder names from outside the allowed folders to the cloud. The User types the path of a new folder.
- Keep more than one folder for each Computer. All folders stay under the Bot directory.
- Update [bridge.md](../architecture/bridge.md), [bridge-protocol.md](../architecture/bridge-protocol.md), [routes.md](../architecture/routes.md), and ADR 0012 before the code. This milestone changes an accepted rule.

**Exit criteria**

- [ ] A copied web session cannot add a folder on a Desktop.
- [ ] An expired or repeated confirmation gives no access.
- [ ] A removal from the phone blocks the next Run, also when the Desktop is offline.
- [ ] A folder in use cannot be removed from Settings. A race between a new Run and a removal also refuses.
- [ ] A new Computer folder works on web, Desktop, and mobile without a confirmation.

## M40: Coding Agents for each computer

**Result:** The User manages the Coding Agents of one computer on its page.

| Action | Result |
|---|---|
| Add | Duck Bot lists the installed Coding Agents first, then the others with `Install` |
| Turn off | Bots start no new Runs with it. An active Run continues. The account stays. If a Bot uses it, a dialog shows that Bot first |
| Change account | The sign-in of the vendor opens on that Desktop. Duck Bot never sees the login ([ADR 0010](../adr/0010-coding-agent-is-tool-never-brain.md)) |
| Update | Runs the official updater of the vendor, from the main page or the details. A Coding Agent in use updates after its Run |
| Remove | Removes it from Duck Bot only. The app stays on the computer |

**Scope**

- Save the switch for each Coding Agent on each computer. Check it before each Run.
- Show the row states `In use by <Bot>`, `Signed in`, `Not signed in`, and `Off`.
- Link to the Model options in Settings → Models. Do not copy them here.
- Use the install, update, and sign-in commands from the protocol v2 list in [M16](./phase-3-computers.md). The command names only a known Coding Agent. It never carries a shell command or a URL.
- Ask for a yes on the Desktop before an install. An update of an installed Coding Agent needs no yes, because it uses only the official updater. A Computer needs no yes.
- Let the User change the name and color. M36 saves them in the account, so that all Surfaces show the same color.
- Show the update states `Updating`, `After this Run`, and `Update failed`. A failed update keeps the old version. An offline computer shows its updates after it connects.
- If the User turns off or removes the default Coding Agent of a Bot, do not select a different one silently. Ask the User before its next Run. The failover in [ADR 0012](../adr/0012-interactive-agent-brain.md) applies only when the Coding Agent is offline or fails.
- Antigravity needs a Desktop. Do not offer it on a Computer.
- On a Computer, use the API key from Vault. A Desktop login never goes to a Computer.
- If a Bot uses a removed Coding Agent as its Main model, ask the User to select a different one first.

**Exit criteria**

- [ ] A Coding Agent that is off starts no Run, also from a saved Bot setting.
- [ ] The switch on one computer does not change another computer.
- [ ] A Coding Agent in use cannot be removed. An update waits for its Run.
- [ ] `Turn off` and `Remove` show each Bot that uses the Coding Agent.
- [ ] A new color appears in Computers and Models on all Surfaces.
- [ ] A copied web session cannot install software on a Desktop.
- [ ] Logs and the cloud contain no vendor login.

## Next steps

Create the Development Plan board.
