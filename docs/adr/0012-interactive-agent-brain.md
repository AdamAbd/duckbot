# ADR 0012 — Interactive Coding Agent Brain

Status — Accepted on 2026-12-12. This decision changes ADR 0010 for direct User chat.

The User can select a Coding Agent as the global Main model. A Bot can override this choice.
The User must keep a BYOK Main Model for unattended work and failover.
A Coding Agent uses its official CLI. Duck Bot never reads vendor login tokens.

- Select the Coding Agent and its computer together in the Model picker ([Computer of a Coding Agent](#computer-of-a-coding-agent)). Duck Bot cloud cannot run a CLI.
- Desktop requires an online Pairing, an installed CLI and a valid sign-in or API key.
- Instabox uses its own credentials. Antigravity requires Desktop.
- The Bot checks Policy, vendor eligibility and Computer availability before dispatch.
- The agent receives Bot instructions and recent conversation text. It does not receive hidden tool results or Memory.
- The existing execution gate checks Approval before a Run. The Desktop checks project access again at startup.
- If the agent is unavailable, the Bot tries Backup, Background and then Main. Duplicate BYOK Models run once.
- Never replay an action automatically after dispatch. Show the Run result or failure.
- Unattended work uses BYOK Models. This decision replaces the scheduled Coding Agent rules in ADR 0005.

This decision does not enable a raw Model proxy or change sign-up requirements.

## Computer of a Coding Agent

Changed on 29 December 2026 for [M36](../roadmap/phase-3-models.md#computer-of-a-coding-agent).

- The Model Slot saves the Coding Agent and its computer, for all Bots or for one Bot.
- A Run starts only on that computer. Duck Bot never selects a different one.
- The server checks that the computer belongs to the User, when it saves the slot and when a Run starts.
- The User can turn off a Coding Agent on one computer. Active Runs continue.
- Check the switch before each new Run. If it is off, ask the User to select another Coding Agent.
- Do not use failover for this choice. Do not send the previous message again.
- If that computer is offline or not in the account, the order of the BYOK Models above applies.
- A slot without a computer uses `Runs on` in the Bot Panel, as before. Duck Bot does not add a computer to it.
- A project folder belongs to one computer. On a different computer, the Coding Agent uses the folder that the User saved for that computer, or the private Bot folder.

The Model picker changes the Model and its options, never access:

- `Read only` is an access choice, not a Model option. It stays in the project picker of the chat, and it is not in the Model picker.
- The Policy of each Bot controls actions. The allowed folders of each Desktop control files.

## Execution and authentication

- [Claude Code](https://code.claude.com/docs/en/legal-and-compliance) uses the official CLI on Desktop. The User selects local login or an API key.
- Existing configurations keep the API key. Only the API key path uses bare mode.
- For local login, the User signs in through the CLI. Desktop checks the login status before each Run.
- Duck Bot must not inject credentials into a local Claude Code session. The CLI manages authentication and billing.
- Instabox uses its own API key. It cannot use a Desktop login.
- Choose Sonnet, Opus or Haiku. Sonnet and Opus support Low, Medium, High, Extra and Max Effort in Duck Bot.
- [Codex](https://developers.openai.com/codex/app-server/) manages its own sign-in on Desktop.
- [Antigravity](https://antigravity.google/docs/cli/acp/) runs only through the official Desktop CLI. Never share entitlements or proxy inference.
- A Routine uses the original prompt. Duck Bot ignores legacy Coding Agent assignments.
- Each [Instabox account](https://instabox.sh/docs/keys-sdk) uses a separate Vault Secret and one Sandbox.
- D1 migration 0005 assigns existing machines to PRIMARY. The original Secret name stays the same.
- Select a relative Sandbox folder under the Bot directory. Only Desktop can grant local folder access.
- The Desktop allowlist grants access. Only an explicit project selection sets a Working folder.

## Direct chat and project selection

Agent mode uses Codex App Server or Antigravity ACP over local standard input and output.
Desktop opens a new session for each Run. The Worker sends recent visible text.
Codex checks the local account before it receives the prompt.
The Worker relays Approval requests. Desktop accepts only single-use decisions.
Model mode uses the Duck Bot BYOK loop.

- Use the private Bot folder for chat. Desktop creates it on demand without Git.
- Select a Working folder in the Bot Panel or use `/project` with a message.
- Use `Read only` with Codex for documents or source files. It is a choice in the project picker of the chat.
- Select Remember for this Bot to save a project on this Computer.
- Start a new coding task to get a new branch for the same project.
- Desktop removes clean worktrees. The next Run uses the same task branch.
- Review changes before a manual fast-forward merge. Duck Bot never merges automatically.
- Each Bot can override the relative folder for each Sandbox.
- Set CODEX_API_KEY or OPENAI_API_KEY in the Sandbox. Check agents again after a change.

## 2 January 2027 — Desktop folder requests

A User can request a folder from any Surface. Only the paired Desktop can extend its local allowlist.
A Bot, a web session and a phone cannot give permission. The User must select `Allow` on that Desktop.
A subfolder needs no new permission if Desktop verifies that access already applies.
Each request expires after 24 hours. To change a folder, remove it and request another folder.
