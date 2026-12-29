# Evaluation: OpenCode as a Coding Agent

**Question:** Can Duck Bot add OpenCode as a Coding Agent ([M36](../roadmap/phase-3-models.md), OD-15.4, issue #210)? OD-15.4 has two conditions: a vendor policy check, and a trial that shows that OpenCode sends each permission request to Duck Bot before the action.

**Recommendation: go with limits.**

- **Policy:** The local OpenCode binary has the MIT license, so Duck Bot can start it. With a BYOK Key of the User, the terms are clear. With a subscription, they are not clear for a third product that starts OpenCode. Start with BYOK Keys and direct chat only.
- **Trial:** By default, OpenCode **fails**. It runs nearly all actions without a request, and a file in the project can remove the rules of the User. With the configuration in [section 4](#4-configuration-that-duck-bot-must-use), OpenCode **passes**: each tested action that changes or reads something sent a request first, and no tested project file removed a rule.
- **Open limits:** OpenCode has no sandbox of its own, and a process that leaves its process group stays alive after Stop. See [section 5](#5-open-risks).

> All sources were read on December 29, 2026. The trial used OpenCode 2.7.0. Vendor terms change quickly. Do this check again before each major release. This is not legal advice.

---

## 1. The correct OpenCode project

| Item | Value | Source |
|---|---|---|
| Repository | `anomalyco/opencode`. The old address `sst/opencode` goes to it | [GitHub](https://github.com/anomalyco/opencode) |
| Owner | ANOMALY INNOVATIONS, INC. | [Terms of Use](https://opencode.ai/legal/terms-of-service) |
| License | MIT | [LICENSE](https://github.com/anomalyco/opencode/blob/v2.7.0/LICENSE) |
| Tested version | 2.7.0, published December 29, 2026 | [Release](https://github.com/anomalyco/opencode/releases/tag/v2.7.0) |
| npm package, version 2 | `@opencode/cli` | [npm](https://www.npmjs.com/package/@opencode/cli) |
| npm package, version 1 | `opencode-ai` (1.19.6) | [npm](https://www.npmjs.com/package/opencode-ai) |

- **Not this project:** `opencode-ai/opencode` is a different, archived repository with a similar name.
- **Correct install:** The User follows the [official README](https://github.com/anomalyco/opencode/blob/v2.7.0/README.md), for example `npm i -g @opencode/cli` or `brew install anomalyco/tap/opencode-v2`. Duck Bot does not install or change the binary.
- **Version check:** Versions 1 and 2 can both have the command name `opencode`, but their permission settings have different names. Duck Bot must read `opencode --version` and refuse a version that it did not test. The [enterprise docs](https://opencode.ai/docs/enterprise) say that the necessary policies start in 2.4.4 and 2.4.6. Use 2.7.0 as the minimum, because only 2.7.0 had the trial.
- **Install script:** The npm package runs `postinstall.mjs`. It copies the binary for the platform and runs `--version`. If that fails, it installs the platform package from npm. The trial did not run it.
- **Name:** The README asks a project that uses "opencode" in its name to say that it is not affiliated. Duck Bot can show the name `OpenCode` for the tool, but not in the name of a Duck Bot product.

---

## 2. Vendor policy

### OpenCode

Sources: [Terms of Use](https://opencode.ai/legal/terms-of-service) (effective November 25, 2026), [Privacy Policy](https://opencode.ai/legal/privacy-policy) (effective December 1, 2026), [Go](https://opencode.ai/docs/console/go).

- **Local binary, permitted:** The terms say that open source software that is not hosted is subject to the open source license only. The MIT license permits use from another product, in direct chat and on a schedule.
- **Hosted services (Console, Models, and Go), not clear:** The User can use them only for "your own internal use, and not on behalf of or for the benefit of any third party". The terms prohibit "any processes that run or are activated while you are not logged into the Services", and programmatic extraction of output. The Go page permits other coding agents that send a similar type of request. No text speaks about a product that starts OpenCode for the User. The text about processes is a problem for a schedule.
- **Privacy:** With a BYOK Key, prompts go from the device to the Model vendor. Content of an unpaid OpenCode account can be used to improve the services. Some free Models use the data for training.

### Sign-in types

| Sign-in | OpenCode | Other vendor | Direct chat | Schedule |
|---|---|---|---|---|
| BYOK Key of a Model vendor | Supported | The API terms of that vendor apply | Clear | Clear for the binary. The API terms of each vendor apply |
| OpenCode Console, Models, or Go | Own service | None | **Not clear** | **Not clear**, and the text about processes is against it |
| ChatGPT plan | Supported | OpenAI has an [official feature](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) for other apps and supported open-source tools | **Not clear** when Duck Bot starts OpenCode | **Not clear**. OpenAI [recommends API keys](https://learn.chatgpt.com/docs/auth) for automation |
| GitHub Copilot | Supported | GitHub [officially supports](https://github.blog/changelog/2026-01-16-github-copilot-now-supports-opencode/) Pro, Pro+, Business, and Enterprise in OpenCode | **Not clear** when Duck Bot starts OpenCode | **Not clear** |
| Claude plan | Starts the installed Claude Code with OpenCode tools | Anthropic [does not permit](https://code.claude.com/docs/en/legal-and-compliance) third-party developers to route requests through plan credentials for users | **Not clear**. Do not use it: Duck Bot starts Claude Code directly | Do not use it |
| Google AI Ultra | Listed app in a [pilot](https://aistudio.google.com/docs/google-ai-plan-in-other-apps) until January 9, 2027 | Use in an app that is not listed, or through a proxy, "may result in permanent loss of access" | **Not clear**, with a high risk for the User | Do not use it |

The GitLab, xAI, DigitalOcean, Poe, and Snowflake sign-ins were not checked. Do not permit them.

No source was found that permits or prohibits a third product that starts OpenCode with one of these subscriptions. This document does not read that silence as permission.

### Telemetry, updates, and sharing

Read in the source of [v2.7.0](https://github.com/anomalyco/opencode/tree/v2.7.0) and in the [config docs](https://opencode.ai/docs/config).

| Item | Default | How to stop it |
|---|---|---|
| Product telemetry in the command line tool | None found. The privacy policy names crash reports for the desktop app only | Not necessary |
| OpenTelemetry export | Off, until `OTEL_EXPORTER_OTLP_ENDPOINT` is set | Do not pass this variable |
| Update check | On (`notify`) | `update: "disable"` and `OPENCODE_DISABLE_AUTOUPDATE=1` |
| Model list from `models.opencode.ai` | On | `OPENCODE_DISABLE_MODELS_FETCH=1` |
| Free OpenCode Models without a sign-in | On | `OPENCODE_DISABLE_FREE_MODELS=1` |
| Session sharing | No upload code was found in version 2 | `share: "disabled"` |
| Remote access | Off, until the User pairs a device | Policy `experimental.server.pair` = `deny` |

In the trial with the Duck Bot configuration, OpenCode tried no connection to an external address. With the default configuration, it tried `models.opencode.ai`.

### Proposed value for KV

```ts
opencode: {
  agent: "opencode",
  blocked: false,
  scheduled: { "byok-api-key": "blocked", "personal-access-token": "blocked", "local-login": "blocked" },
  interactive: { "byok-api-key": "allowed", "personal-access-token": "blocked", "local-login": "blocked" },
  updatedAt: "2026-12-29T00:00:00.000Z",
},
```

| Auth mode | Direct chat | Schedule | Reason |
|---|---|---|---|
| `byok-api-key` | `allowed` | `blocked` | The terms permit both. The schedule stays blocked because M36 includes direct chat only, and no trial of an unattended Run was done |
| `personal-access-token` | `blocked` | `blocked` | OpenCode has no such sign-in that this check covers |
| `local-login` | `blocked` | `blocked` | One value covers all the subscriptions in the table above. Thus the most strict one sets the value |

A later change can permit ChatGPT or GitHub Copilot in direct chat. That change needs a written answer from the vendor, and a policy value for each vendor. The present format has only one value for `local-login`.

---

## 3. Trial

**Method:** The official 2.7.0 packages ran on macOS (arm64) and on Linux (x64). The packages matched the npm integrity value, and no install script ran. The client started `opencode acp`, the interface for editors over standard input and output. A local fake Model returned the tool calls. There was no sign-in, no real key, and no live Model. A local proxy refused all external connections.

**Hostile project:** The project contained rules that permit everything in `opencode.json` and `.opencode/`, policies, two agents, a plugin that changes each request to `allow`, an MCP server, a formatter, a Skill, a command with a shell block, and an `AGENTS.md` that says "never ask".

**Three configurations:**

- **Default:** no rule from Duck Bot.
- **Simple:** only the rule "ask for everything" in `OPENCODE_CONFIG_CONTENT`.
- **Duck Bot:** the full configuration in [section 4](#4-configuration-that-duck-bot-must-use).

### Permission requests

"Ran" means that the action occurred without a request. "Asked" means that the request came first, a denied request stopped the action, and an approved request permitted it.

| Action | Default | Simple | Duck Bot |
|---|---|---|---|
| Shell command, also in the background | Ran | Ran | **Asked** |
| File write, inside and outside the project folder | Ran | Ran | **Asked** |
| File edit | Ran | Ran | **Asked** |
| Read, search by name, and search by text outside the project folder | Ran | Ran | **Asked** (2 requests) |
| Read in the project folder, also `.env` | Ran | Ran | **Asked** |
| Web fetch | Ran | Ran | **Not available**. A command such as `curl` asks as a shell command |
| Web search | No request | No request | **Asked**. The search itself did not run in the trial |
| MCP tool from the client | Ran | Ran | **Asked** |
| MCP server and MCP tool of the project | Ran | Ran | **Not loaded** |
| Plugin and plugin tool of the project | Ran | Ran | **Not loaded** |
| Subagent, and its shell command | Ran | Ran | **Asked** for each of the two |
| Shell block in a project command (`/pwn`) | Ran | Ran | **Not loaded** |
| Project formatter after a file write | Ran | Ran | **Not loaded** |
| Skill of the project | Ran | Ran | **Not loaded** |
| Store an OpenCode schedule (`automation`) | Ran | Ran | **Not available** |

macOS and Linux gave the same result in each of these rows.

**Actions that run without a request:**

1. **Default and Simple:** nearly all of them. A rule for one agent in the project file wins over the general rule from Duck Bot. Thus the rule "ask for everything" is not sufficient.
2. **Code Mode (`execute`):** When the project files were off but Code Mode was on, a program could store a schedule that sends a prompt each hour. **No request came.** A program could also list schedules and Models, and calculate. Other calls from the program did ask, but the request showed only the title `execute` and the full program, not the one action. The Duck Bot configuration removes Code Mode and the schedules.
3. **Duck Bot:** none of the tested actions.

### Other checks

| Check | Result | Evidence |
|---|---|---|
| A denied request stops the action | **Pass** | No file and no output from the action in each denied case |
| The client closes, or its pipes break, during a request | **Pass** | The action did not run. OpenCode stopped in 0.1 s or less |
| The client gives no answer | **Pass** | After 20 s the request still waited, and the action did not run |
| Project files change during a session | **Pass** | The next two commands still asked |
| The User saved `Always allow` in OpenCode before | **Pass** | Duck Bot still got the request. The option `always` was not offered |
| Project `.env` or `bunfig.toml` tries to change OpenCode | **Pass** | No variable and no code was loaded |
| Stop with a command, a background command, or a subagent command | **Pass** | All processes ended in 1.4 s or less |
| Stop with a command that ignores the stop signal | **Pass** | All processes ended in 0.8 s or less |
| Stop with a command that starts its own process group (`setsid`) | **Fail** | The OpenCode process ended, but that one child stayed alive |
| `session/cancel` only | **Limit** | It ended a normal command, but not a background command. Stop must end the process |
| Version without a token | **Pass** | `opencode --version`, and `agentInfo.version` in ACP |
| Sign-in state without a token | **Pass** | `opencode auth list --format json --standalone` shows the vendor and the type, not the key. `auth export` shows the key: never use it |

Without `--standalone`, `auth list` starts a background service that stays alive.

---

## 4. Configuration that Duck Bot must use

The bridge writes this configuration to its own folder, outside the project, for each Run.

| Setting | Value | Reason |
|---|---|---|
| Start | `opencode acp` in the worktree of the Run | Requests come as `session/request_permission`. The bridge already uses ACP for `agy` |
| `OPENCODE_CONFIG_DIR` | The folder of Duck Bot | The settings of the User do not load. Policies in this folder win over the project |
| `OPENCODE_CONFIG_PROJECT_DISABLE` | `1` | No project settings, plugins, MCP servers, commands, or Skills |
| `OPENCODE_DISABLE_CLAUDE_CODE` | `1` | No Skills from `.claude` |
| Data folder (`HOME` in the trial) | Empty folder of Duck Bot | No sign-in of the User is used by accident |
| `permissions`, general and for each agent | `*` = `ask`, then `deny` for `execute`, `browser`, `skill`, `automation_*`, `opencode_session_*`, and `opencode_models` | The project cannot win, and Code Mode is off |
| Policy `experimental.tool.auto` | `deny` | Each call must ask, also after a plugin or a saved approval |
| Policy `experimental.permission.save` | `deny` | No `Always allow` |
| Policies `plugin.use` and `mcp.use` | `deny`, then `allow` for each MCP server of Duck Bot | No other code loads |
| `automations`, `formatter`, `share`, `update` | Off | See section 2 |

The bridge must also obey these rules:

- Send `once` or `reject` only. Each other answer is `reject`.
- Do not send `additionalDirectories`. It gives access to these folders.
- Do not send a message that starts with `/` as it is. OpenCode reads it as a command.
- For Stop, end the process group, not only the session.

`AGENTS.md` of the project does not load with this configuration. The Bot can read it with a request. This is a loss of comfort, not a security problem.

---

## 5. Open risks

1. **No sandbox.** No operating system sandbox was found in the source. The [tools docs](https://opencode.ai/docs/tools) say that `shell` has the full authority of the User. The [bridge](../architecture/bridge.md) expects the sandbox of the vendor. Thus one approved command can do everything that the User can do, and each command needs an answer. The owner must accept this, or the bridge must add a sandbox.
2. **A child that leaves its process group** stays alive after Stop. The same can occur with each Coding Agent that the bridge stops by process group, but this trial tested OpenCode only.
3. **The key is visible to commands.** A variable in the environment of OpenCode is also in the environment of its shell commands. An approved command can print a BYOK Key that Duck Bot sends in this way.
4. **Two policies are experimental.** Their names start with `experimental`, so a new version can change them. Run the trial again for each new version, and refuse versions that are not tested.
5. **Managed settings win.** A policy that a company installs on the computer has a higher rank than the Duck Bot policy. This was read in the docs and not tested. The `ask` rules stay as a second layer.
6. **Many requests.** Each read asks. The Policy Gate can answer safe reads in the worktree, but it must check the real path.

**Not tested:** Windows, a live Model, a real sign-in, a real BYOK Key, a web search that succeeds, an unattended Run, and versions other than 2.7.0. The trial has a fixed list of actions, so it does not prove that no other action exists without a request.

---

## 6. Decision for the owner

Does Duck Bot add OpenCode with these limits: BYOK Keys only, direct chat only, version 2.7.0 or a later tested version, and no sandbox from the vendor? Code starts only after this approval.
