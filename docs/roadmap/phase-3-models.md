# Phase 3 proposal: Model Options and Advanced Models

[Models flowchart in Figma](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180814) · Code and vendor check 24 December 2026

**Status:** The owner approved the Settings layout on 24 December 2026. It is in the Figma library and in lanes 10.01 to 10.08. The Models page of each Bot is in lanes 12.10 and 12.13 of the [Bot settings flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2253-180828). The owner also made the four decisions below. The owner approved the chat screens for M37 and M44 on the same day. The milestones M36, M37, and M44 are still a proposal. No Development Plan board exists yet. The Models of a provider are in groups by type ([#204](https://github.com/AdamAbd/duckbot/issues/204)). The global Decision Model selects the Bots in a Group ([#209](https://github.com/AdamAbd/duckbot/issues/209)). Its slot is hidden until a live comparison passes ([#212](https://github.com/AdamAbd/duckbot/issues/212)). Each Bot can have its own Advanced Models ([#211](https://github.com/AdamAbd/duckbot/issues/211)). The User can speak a message on web and Desktop ([#213](https://github.com/AdamAbd/duckbot/issues/213)). The User can open, copy, and download a sent picture ([#214](https://github.com/AdamAbd/duckbot/issues/214)). Each Coding Agent on each computer has its own row ([#197](https://github.com/AdamAbd/duckbot/issues/197)). A Bot can make and edit pictures ([#220](https://github.com/AdamAbd/duckbot/issues/220)). A Run of a Coding Agent starts only on the computer that the User selects ([#208](https://github.com/AdamAbd/duckbot/issues/208)). The other work of M37 and M44 has not started.

**Goal:** The User sees only the options that each Model supports. The User can also select Models for decisions, images, and voice.

## Milestone summary

| Item | Result for the User | Depends on |
|---|---|---|
| M36 | The User selects a Model, its options, and the computer that runs it in one picker. | [Effort work](./phase-3-expansion.md#effort-work) |
| M37 | The User opens `Advanced` and selects Models for decisions, images, speech, and transcription. | M36, EG-01, EG-02, EG-06 |
| M44 | The User talks with a Bot live. | M37 |

## Settings layout

Settings → Models has these parts:

1. Three cards: `Main model`, `Background model`, and `Backup model`.
2. A foldable `Advanced` part. It is closed by default.
3. `Providers`, with one row for each vendor.
4. `Coding agents`, with one row for each Coding Agent on each computer.

On mobile, a search bar stays at the bottom of the page. The round `+` button is at its right and adds a provider. The Apps page uses the same layout.

The detail page of a provider shows its Models in groups: `Chat`, `Image`, `Speech`, `Transcription`, and `Decision`. M44 adds `Realtime`. It shows only the groups that the provider has.

- Each group is a card that folds. Its header shows the number of Models that are on. `Chat` opens first.
- The tabs `All`, `On`, and `Off` show the number of Models in each list.
- The search finds Models in each group and opens the groups with results. The tab numbers then count the results.
- A Model that is in use shows `In use` and has no switch. The User must first select a different Model in its slot.

The `Advanced` part is not the Advanced Mode switch in Settings → General. Advanced Mode does not hide or show it.

Bot Panel → `Models` uses the same cards. Its Advanced Models are in an open list, because the list is short. `Default` is first in each picker and shows the Model that Settings uses.

## Decisions

The owner made these decisions on 24 December 2026.

| ID | Question | Decision |
|---|---|---|
| OD-15.1 | Can a Decision Model do the Auto-Review check? | No. The Background Model keeps this check. The owner can decide again after a test with Duck Bot data |
| OD-15.2 | Can one Bot override the Advanced Models? | Yes. Each Bot can have its own choice. `Default` uses the global choice and is the start value. This replaces the first answer, `No`, of the same day |
| OD-15.3 | When does live voice start? | In its own milestone, M44. `Realtime` stays hidden until then |
| OD-15.4 | Does Duck Bot support OpenCode? | Yes, after a vendor policy check. OpenCode must send its permission requests to Duck Bot |

---

## M36: Model options and Coding Agents

**Result for the User:** One picker shows the Models, the supported options, and the computer for each Coding Agent.

**Depends on:** The Effort work. It supplies the capabilities of each Model.

### Current state

- `Effort` has five levels, and a Model can have a Fast speed ([Extra Effort and Fast speed](#extra-effort-and-fast-speed)).
- `CodingAgent` contains `claude-code`, `codex`, and `agy` (`packages/domain/src/vendor-policy.ts`).
- A Model Slot stores the vendor, the Model, Effort, and speed. For a Coding Agent, it also stores the computer ([Computer of a Coding Agent](#computer-of-a-coding-agent)).
- The picker has search and favorites ([#202](https://github.com/AdamAbd/duckbot/issues/202)). `UserHub` stores the favorites, not the Model slot.
- Each provider orders its Models with `sortProviderModels()` ([#500](https://github.com/AdamAbd/duckbot/issues/500)): favorites and selected Model first, active Models from newest to oldest, undated active Models by name, `Stops soon`, then `Stopped`. Special variants stay out of the default list and remain searchable.

### Scope

| Area | Work |
|---|---|
| Capabilities | Store the supported options of each Model in the Model catalog. Hide an option that the Model does not support |
| Effort | Done. Add `Extra` between `High` and `Max`. Show it only when the vendor supports it |
| Speed | Done. Add `Standard` and `Fast`. Show a bolt icon and `Fast` on the Model card |
| Coding Agent options | Done. `Ultracode` is not in the picker, see the decisions below. The Figma lists are examples |
| Access | Done. The picker has no access options, such as `Full access`, `Read only`, `Build`, or `Plan`. The Policy of each Bot controls actions. The allowed folders control files. `Read only` for Codex stays in the project picker of the chat ([ADR 0012](../adr/0012-interactive-agent-brain.md#computer-of-a-coding-agent)) |
| OpenCode mode | Always start OpenCode in the mode that can work. The Policy Gate then checks each action. If OpenCode cannot send its permission requests to Duck Bot, do not add it |
| Computers | Done. Show one row for each Coding Agent on each computer. Two computers with Codex give two rows. The detail page shows one computer |
| Computer color | Done, but not in the open picker. Save the name and one color for each computer in the account. Select a free color automatically. [M40](./phase-3-cli.md#m40-coding-agents-for-each-computer) lets the User change it. Always show its name in the list and in the open picker |
| Hidden agents | Done. Hide a Coding Agent that has no paired computer. If its computer is offline, show the row as `Offline` |
| OpenCode | Add it after the vendor policy check (OD-15.4). Add its vendor policy to KV ([ADR 0005](../adr/0005-scheduled-coding-agents-cloud-scheduler.md)) |
| Custom provider | Done. Accept a name, an address, a BYOK Key, and a typed Model ID. Use the existing `openai-compatible` vendor. See [Custom providers](#custom-providers) |
| Favorites | Done for BYOK Models. Let the User mark a Model. Show favorites first in the picker. A Coding Agent on a computer cannot be a favorite now |

### Exit criteria

- Each option in the picker changes the request to the vendor or the Coding Agent. A test checks each one.
- A Model without Effort or speed support shows neither control.
- No picker option changes what a Bot can do or which files it can use.
- Codex on two computers shows two rows. A Run starts only on the selected computer.
- When the User removes the last computer of a Coding Agent, its row disappears. The Bot shows a clear message.
- Existing Model Slots work without a change from the User.

### Coding Agents on each computer

[#197](https://github.com/AdamAbd/duckbot/issues/197) adds them. [harness.md](../architecture/harness.md) describes the behavior. These are defaults that the owner can change:

- The colors come from the Figma dialog `Name and color`, in its order. The app uses the nearest theme color with enough contrast in light and dark.
- When all eight colors are in use, the server repeats the color with the fewest computers.
- The details page has no Model switches and no count, such as `4 of 4 on`. Codex and Antigravity show `CLI default`, because Duck Bot does not know their list. Codex also shows the Model that the User entered.
- `Refresh` never starts a Computer that is paused, because that can cost money.
- The colors are eight classes of the Tailwind theme, not tokens of `packages/tokens`. The `tint` tokens are too pale for a dot.
- The computer shows its name from the device. [M40](./phase-3-cli.md#m40-coding-agents-for-each-computer) lets the User change it, and must then keep the name of the User when the Desktop connects.

### Computer of a Coding Agent

[#208](https://github.com/AdamAbd/duckbot/issues/208) adds it. [ADR 0012](../adr/0012-interactive-agent-brain.md#computer-of-a-coding-agent) has the rules, and [harness.md](../architecture/harness.md) describes the behavior. These are defaults that the owner can change:

- The computer of the slot replaces `Runs on` for the Coding Agent, also when `Runs on` is Duck Bot cloud. The Policy and the allowed folders still control access.
- `Read only` stays in the project picker of the chat. It is an access choice, so it is not in the Model picker.
- When the selected project is on a different computer than the Coding Agent, nothing starts. The User selects the project again.
- An Approval for one computer never starts work on a different one, also when both have the same name.
- After a removal, the slot keeps the old ID until the User makes a choice. BYOK Models answer, and the card tells the User.
- An older app keeps the saved computer, also when it changes the Coding Agent. It cannot show the computer. Antigravity does not keep a cloud Computer.
- The picker does not offer Antigravity on a cloud Computer, because it needs a Desktop.
- A Coding Agent on a computer cannot be a favorite. This part was optional.

### Stopped Models

Decisions for [#271](https://github.com/AdamAbd/duckbot/issues/271) (29 December 2026). The owner can change them.

- Lists of suggested and starter Models have no Model that stops in the next 90 days. The code has the vendor page for each date and each starter Model.
- A saved choice stays, and Settings shows the date and the replacement. Duck Bot never changes the choice by itself, because a different Model can cost more.
- A stop date does not stop a request. The date can be wrong or move, and a refused request costs nothing. Google and Workers AI continue to answer for some stopped Models with a newer one. The Speech Models of OpenAI are the exception ([#268](https://github.com/AdamAbd/duckbot/issues/268)).
- A Model that the User turned on stays in the pickers after its date, with the note `Stopped`.
- A Group or a Channel shows only that the Bot could not finish, as for each other failure.

### Extra Effort and Fast speed

[#207](https://github.com/AdamAbd/duckbot/issues/207) adds the two options. [harness.md](../architecture/harness.md) describes the behavior. These are defaults that the owner can change.

The vendor documents, read on 29 December 2026:

| Vendor | `Extra` | Fast | Source |
|---|---|---|---|
| OpenAI | `xhigh`, from GPT-5.2 on, but not GPT-5.5 mini | `service_tier: "fast"` | [Reasoning](https://developers.openai.com/api/docs/guides/reasoning), [Fast mode](https://developers.openai.com/api/docs/guides/fast-mode), [pricing](https://developers.openai.com/api/docs/pricing) |
| Anthropic | `xhigh`, for Claude 4.7 and later | `speed: "fast"` for Fable 5.2, Mythos 5.2, and Opus 5.5 | [Effort](https://platform.claude.com/docs/en/build-with-claude/effort), [Fast mode](https://platform.claude.com/docs/en/build-with-claude/fast-mode) |
| Google | `XHIGH`, for Gemini 4 Neon, Gemini 4 Hydrogen, and Gemini Helium | Not in Duck Bot | [Thinking](https://aistudio.google.com/docs/thinking), [API description](https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta), [Priority](https://aistudio.google.com/docs/priority-inference) |
| OpenRouter | `xhigh`, for the same Models | `service_tier: "fast"`, for the same OpenAI and Anthropic Models, but not GPT-4o and GPT-4.1 | [Reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), [Service tiers](https://openrouter.ai/docs/guides/features/service-tiers) |
| Claude Code | `--effort xhigh` for Sonnet and Opus | Not in Duck Bot | [Model configuration](https://code.claude.com/docs/en/model-config) |
| Codex | `model_reasoning_effort="xhigh"` | `service_tier="fast"` for the GPT-6 Models with a Fast rate | [Configuration](https://learn.chatgpt.com/docs/config-file/config-reference), [pricing](https://learn.chatgpt.com/docs/pricing) |

AI Gateway passes a request to the vendor in the format of the vendor ([provider endpoints](https://developers.cloudflare.com/ai-gateway/usage/providers/)). Its pages do not name the speed fields.

Decisions:

- For Codex, `Extra` and `Max` both show, but not for a known Model without `xhigh`. `Max` says `same as Extra` when the Codex Model has no `max`, or when Duck Bot does not know the Model.
- GPT-5.2 to GPT-5.5 have `xhigh` but no `max`. GPT-5.5 mini has neither. Before, `Max` sent `high` to them. A saved `Max` stays visible with `Same as High`, and its request does not change. A new choice offers `Extra` as the highest level. A change to a different Model of this group changes `Max` to `Extra`.
- `Ultracode` is not in the picker. Claude Code documents it as a setting that starts workflows with many agents. That can use much more of the plan than one Effort level. A Run with an API key uses bare mode, and its page gives only the shell and file tools. The Figma screens do not have it.
- Fast is not in the picker for Google: the page of priority processing names only the Interactions API, and chat uses `generateContent`.
- Fast is not in the picker for Claude Code. It needs Opus 5.5, and Duck Bot gives Claude Code only the names `sonnet`, `opus`, and `haiku`.
- Fast is not in the picker for Opus 5, which needs an agreement with Anthropic.
- Fast is not in the picker for Vercel AI Gateway. Its list of Models was not in the check.
- Codex shows Fast only when the User enters a Model ID that has it. Duck Bot does not know the default Model of the CLI.
- Each vendor has a higher price or a higher use of the plan for Fast. The Figma screens have no text for it, so the picker shows `Fast can cost more.`
- An empty Background Model uses the Main Model with its Effort, at Standard speed. Fast can cost more, and nobody waits for background work.
- Claude Code Haiku shows no Effort. The Claude Code documents now give it levels, but that change is not in #207.

### Custom providers

[#203](https://github.com/AdamAbd/duckbot/issues/203) adds them. [harness.md](../architecture/harness.md) describes the behavior. These are defaults that the owner can change:

- The earlier `openai-compatible` provider stays beside the new ones. Duck Bot does not change it, so its Model Slots and its key continue to work.
- The connection test sends an empty chat request after the list of Models. Some servers show their list without a key, and then only this request finds a wrong key.
- An account can have 20 custom providers. Two of them cannot have the same name.
- A Model from the live list has no Effort levels. The User selects them, because the list does not give them.
- An address that sends a redirect gives an error. The User must enter the final address.

---

## M37: Advanced Models

**Result for the User:** A Bot can make images, read replies aloud, and change voice to text. Small decisions can use a special Model.

**Depends on:** M36 for the picker. EG-01, EG-02, and EG-06 for Policy and Approvals.

| Model | Function | When it is not set |
|---|---|---|
| Decision | Sorts, picks, and checks | The Background Model does this work |
| Image | Makes and edits pictures | The Bot makes no pictures |
| Speech | Reads replies aloud | The `Read aloud` action is hidden |
| Transcription | Changes voice to text | The microphone button is hidden |

### Current state

- The Background Model does the Auto-Review check. It must reply with the text `ALLOW` (`packages/harness/src/permissions/auto-review.ts`).
- The Decision Model selects the Bots that reply in a Group in `Auto` mode. Without it, the Background Model selects them ([harness.md](../architecture/harness.md)).
- The harness installs `@tanstack/ai` 1.15.0. This version exports `decide`, `generateImage`, `generateSpeech`, and `generateTranscription`.
- `modelType()` gives the type of each Model ([harness.md](../architecture/harness.md)). Use it to fill the picker of an Advanced Model.
- The Transcription Model writes a spoken message in the Composer on web and Desktop ([chat.md](../architecture/chat.md#speak-to-type)). Mobile does not have this yet.
- The Speech Model reads a Bot reply aloud on web and Desktop ([chat.md](../architecture/chat.md#read-aloud)). Mobile does not have this yet.
- The Image Model makes and edits pictures ([chat.md](../architecture/chat.md#made-pictures)). The mobile code is not verified on a device yet.
- The code has no live voice function.

### Delivery order

1. Decision. It selects the Bots that reply in a Group. It needs no new chat UI.
2. Image.
3. Transcription, then speech.

### Scope

| Area | Work |
|---|---|
| Data | Add four optional Advanced Models to the global settings, and an optional override for each Bot. A Bot without an override uses the global choice. Keep Main, Background, and Backup unchanged |
| Decision | Use `decide()` with `choice`, `score`, and `boolean` |
| Image | Use `generateImage()`. Offer quality and shape. Save each picture in R2 as an attachment, with its `width` and `height`. The chat shows, opens, copies, and downloads it as a sent picture ([chat.md](../architecture/chat.md#large-picture)) |
| Speech | Use `generateSpeech()`. Offer only the voices of the selected Model. Add `Read aloud` to the More menu and the mobile menu of a Bot reply |
| Transcription | Use `generateTranscription()`. Put the text in the Composer. The User sends it |
| Keys | Keep BYOK Keys on the server. Tell the User which vendor receives the audio or picture |
| Usage | Count each call for its Bot. Show no money amounts |

### Design

Lanes 21.01 to 21.04 and 21.07 of the [Images and voice flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937083) show the screens. The components are in the library section `Images and voice`.

| Part | Rule |
|---|---|
| Image | The empty picture has the final size, so that the chat does not move. One answer has a maximum of 4 pictures |
| Image actions | `Download`, `Copy`, and `Make again`. A click opens the picture large |
| Image not made | A failure offers `Try again`. A refusal gives the reason and has no `Try again`, because the answer stays the same |
| Read aloud | A small player above the Composer has pause, speed, and Close. It says `AI voice` |
| Speak to type | The microphone replaces the Composer with a wave. ✓ writes the words. The User reads them and then sends them |
| Words not written | The recording stays on the device, and `Try again` uses it |
| No Model yet | One card offers `Choose Model` and `Not now` |
| Microphone blocked | One line offers the settings of the browser or the phone |

### First vendors

Check the Model IDs again before work starts.

`typesafeDecider` needs a new package. `elevenlabsSpeech` needs `@tanstack/ai` 1.16.0, so Duck Bot has its own small adapter.

| Model | First adapters | Source |
|---|---|---|
| Decision | Jev through `openRouterDecider` or `typesafeDecider` | [OpenRouter](https://openrouter.ai/typesafe/jev-1.16) |
| Image | `openaiImage`, `geminiImage`, `openRouterImage` | [TanStack AI](https://github.com/tanstack/ai/blob/main/docs/media/image-generation-advanced.md) |
| Speech | `elevenlabsSpeech`. `openaiSpeech` until 6 January 2027 | [TanStack AI](https://github.com/tanstack/ai/blob/main/docs/media/text-to-speech.md) |
| Transcription | `openaiTranscription`. The limit is 25 MB for each file | [TanStack AI](https://github.com/tanstack/ai/blob/main/docs/media/transcription-advanced.md) |

### Rules for the Advanced Models of one Bot

Decisions for [#211](https://github.com/AdamAbd/duckbot/issues/211) (28 December 2026). The owner can change them.

- The lead Bot of a Group selects the Bots, so its choice of the Decision Model counts. This applies also when the lead Bot is not one of the Bots that reply.
- `None` is a choice of its own: this Bot uses no Model, also when Settings has one. Figma does not show it. The picker has it after `Default`, only when Settings has a Model or `None` is the saved choice.
- When Settings has no Model, a Bot on `Default` shows `Not set`.
- Each later slot uses the same saved data and the same list. Its ticket adds the slot to `AdvancedSlot` and adds its options, for example a voice, to `AdvancedAssignment`.

### Workers AI Advanced Models

Settings and the Bot Panel offer these enabled Models ([#423](https://github.com/AdamAbd/duckbot/issues/423)).
Duck Bot uses the [Run API](https://developers.cloudflare.com/api/resources/ai/methods/run/) in the account of the User.

| Slot | Model | Request and result |
|---|---|---|
| Image | [FLUX.1 Schnell](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/) | A prompt gives a Base64 picture in `result.image`. This Model cannot edit a picture. |
| Speech | [Aura-2 EN](https://developers.cloudflare.com/workers-ai/models/aura-2-en/) | Text and a speaker from the Model schema give MP3 audio. |
| Transcription | [Whisper Large V3 Turbo](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/) | A [Base64 recording](https://developers.cloudflare.com/workers-ai/guides/tutorials/build-a-workers-ai-whisper-with-chunking/) gives words in `result.text`. |

Other Models can have different schemas. They stay on the provider page until Duck Bot supports them.

### Vercel AI Gateway Advanced Models

The picker offers these enabled Models ([#422](https://github.com/AdamAbd/duckbot/issues/422)).
The BYOK Key goes directly to Vercel AI Gateway.

| Slot | Model | Request and result |
|---|---|---|
| Image | `openai/gpt-image-2` | [Images](https://vercel.com/docs/ai-gateway/modalities/image-generation/openai#image-only-models) makes and edits pictures. Duck Bot reads `data[].b64_json`. |
| Image | `google/gemini-3.1-flash-image-preview` | [Chat Completions](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions/image-generation) makes pictures. Duck Bot reads the inline picture from `message.images`. |
| Speech | `deepgram/aura-2` | [Speech](https://vercel.com/docs/ai-gateway/modalities/text-to-speech) returns Base64 MP3 audio. Duck Bot lists the [English voices](https://developers.deepgram.com/docs/tts-models). |
| Transcription | `openai/gpt-transcribe` | [Transcription](https://vercel.com/docs/ai-gateway/modalities/speech-to-text) takes a Base64 recording and its media type. Duck Bot reads `text`. |

Speech and Transcription use version 4 of the REST API. The Model ID goes in the `ai-model-id` header.
Duck Bot reads only the first [2,000 characters](https://developers.deepgram.com/reference/text-to-speech/speak-request) with Aura-2 at Vercel.
Other Models stay out of these pickers. A type in the list alone does not confirm the request format.

### Rules for the Transcription Model

Decisions for [#213](https://github.com/AdamAbd/duckbot/issues/213) (28 December 2026). The owner can change them.

- The providers are OpenAI, Workers AI, and Vercel AI Gateway.
- In a Group, the first Bot that has a Transcription Model and is not paused writes the words. The lead Bot is the first one. In a Channel and a Thread, the order is the order of the members. The call counts in the Usage of that Bot.
- A paused Bot has no microphone button. Pause also stops a request that is in progress, and the recording stays on the device.
- OpenAI stops `whisper-1` and the `gpt-4o` transcription models on 2027-02-26. It recommends `gpt-transcribe`, which the catalog already has ([OpenAI](https://developers.openai.com/api/docs/guides/speech-to-text), read on 2026-12-29).
- A model that counts seconds, such as `whisper-1`, has no tokens. Its row in Usage shows 0 tokens.
- The recording stops at 25 MB, and Duck Bot keeps the part before the limit. The User selects `Write words` or `×`. The limit is 25,000,000 bytes.
- A web page cannot open the settings of its browser. The line tells the User to allow the microphone there, and has `Try again`. Desktop on macOS and Windows has `Open settings`.
- The wave replaces the Composer. A line about a problem shows above the Composer, so that the User can still type or stop the Bot. In Figma, this line replaces the Composer.
- Figma does not show the text about the vendor. It also has no line for a missing microphone, for a recording without words, or for the limit.
- During an edit of a sent message, the microphone button is hidden. Words that come during an edit wait for the draft.

### Rules for the Speech Model

Decisions for [#216](https://github.com/AdamAbd/duckbot/issues/216) (29 December 2026). The owner can change them.

- The providers are Workers AI, Vercel AI Gateway, and ElevenLabs. OpenAI works only for a saved choice. ElevenLabs has its own BYOK Key, and the key goes only to `api.elevenlabs.io`, or through AI Gateway when the server uses it. It has only Speech Models, so onboarding and the chat pickers do not offer it.
- The voice is part of the choice. Without a saved voice, or when the Model does not have it, the first voice in the list speaks.
- OpenAI has no voice list, so its voices are in `packages/domain/src/speech.ts`. ElevenLabs gives the voices of the User. A professional voice shows only when the vendor trained it for the Model.
- When the key cannot read the voice list, a call uses the saved voice. The picker then shows that it cannot load the voices.
- One call reads 4,000 characters at most. OpenAI takes 4,096, and ElevenLabs counts each character. The player tells the User when it reads only the first part.
- The Bot that wrote the reply reads it. A reply of a Bot that is not a member now has no `Read aloud`. A paused Bot cannot read, and a pause stops a call in progress.
- The audio is MP3, because each supported browser and WebView plays it. Duck Bot does not store it.
- `tts-1` and ElevenLabs send no token count. Their rows in Usage show 0 tokens.
- Figma does not show the text about the vendor or the long text. It has a button that plays a sample of a voice. This button is not in the code, because each sample costs money.
- **OpenAI stops all its Speech Models on 2027-01-06.** These are `tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`, `gpt-4o-mini-tts-2025-03-20`, and `gpt-4o-mini-tts-2025-12-15`. The replacement `gpt-realtime-2.1-mini` cannot use this API ([OpenAI](https://developers.openai.com/api/docs/deprecations), read again on 2026-12-29).
- **Owner decision (29 December 2026, [#268](https://github.com/AdamAbd/duckbot/issues/268)):** ElevenLabs stays available after OpenAI stops its Speech Models. Duck Bot does not use the Realtime API for `Read aloud`.
  - The picker offers ElevenLabs, Workers AI, and Vercel AI Gateway. A User with only an OpenAI key reads the reason.
  - The page of the OpenAI provider still lists its Speech Models, as it lists the Speech Models of Google. The picker does not offer them.
  - A saved OpenAI Model stays, for all Bots and for one Bot. Its row and its picker show the date. The server still accepts a new choice of OpenAI, because an earlier app can send it.
  - OpenAI gives no time zone. So Duck Bot sends requests until the end of 6 January 2027 in UTC. On that day, a request can fail with the usual `Try again`.
  - After that day, Duck Bot sends no request to OpenAI. `Read aloud` tells that the Models stopped, and `Choose Model` opens the choice.
  - The picker also excludes OpenAI Speech Models at OpenRouter and Vercel AI Gateway.
  - Figma does not show these texts.
- **The default voices of ElevenLabs end on 2026-12-31.** So the code has no voice ID of ElevenLabs.

### Rules for the Image Model

Decisions for [#220](https://github.com/AdamAbd/duckbot/issues/220) (29 December 2026). The owner decided the limit of 20 MB. The owner can change the other decisions.

- The providers are OpenAI, Google, OpenRouter, Workers AI, and Vercel AI Gateway.
- A made picture has a maximum of 20 MB. Duck Bot does not save a larger one, and the chat shows a message. The limit of 5 MB for files that the User attaches does not change.
- Quality and shape are part of the choice. `Auto` sends no option, so the vendor decides. Duck Bot does not send a saved option that the Model does not have.
- OpenAI and Google have no list of options, so the options are in `packages/domain/src/pictures.ts`. OpenRouter gives a list for each Model. When this list does not load, Duck Bot sends no request, because the User could pay for a wrong one.
- A Bot can make pictures in its own chat, in a Group, in a Channel, and in a Routine. It cannot make them in a Handoff, because the result of a Handoff is text. It also cannot make them in a Heartbeat, a Trigger, or a Run from an email, because text from outside must not spend money.
- A Coding Agent as the Main Model has no tools of Duck Bot, so it makes no pictures.
- **Owner decision (29 December 2026):** a Bot can make pictures without an Approval, with a maximum of 4 in one answer. The User asks for a picture, and it changes nothing outside Duck Bot.
- Each picture is one paid call. No call starts again by itself. After a restart, a picture that was not ready shows `Try again`.
- After a failure or a refusal, the Bot makes no more pictures in that answer.
- `Make again` replaces the picture. The earlier picture stays until the new one is saved, and it also stays when the new call fails.
- An edit uses a PNG, JPEG, or WebP picture of the same conversation, up to 10 MB.
- In a Group, Channel, or Thread, the message comes when its pictures are finished. The empty frame shows only in the chat of one Bot.
- A refusal shows a reason that Duck Bot writes. It never shows or logs the text of the vendor.
- The tokens of each call count for the Bot in Usage, also when the call fails. Usage does not count the calls.
- Figma does not show the text about the vendor, and it has no text for a picture that is too large.

Options and stop dates, read on 29 December 2026:

| Provider | Quality | Shape | Models that stop | Source |
|---|---|---|---|---|
| OpenAI | `low`, `medium`, `high`. The 2.6 Models also have `xhigh` and `max` | `1:1`, `3:2`, `2:3` | **`gpt-image-2` on 2027-02-10.** Use `gpt-image-2.6-sunburst` or `gpt-image-2.6-flare`. `gpt-image-1`, `gpt-image-1-mini`, `gpt-image-1.5`, and DALL·E stopped in 2026 | [Guide](https://developers.openai.com/api/docs/guides/image-generation), [stop dates](https://developers.openai.com/api/docs/deprecations) |
| Google | A size from `512` to `8K`. The sizes are different for each Model | From 10 to 14 shapes, for example `16:9` | **`gemini-2.5-flash-image` on 2027-03-15.** `gemini-3.1-flash-image` is in the list without a date. Use `gemini-nano-banana-3`. All Imagen Models stopped | [Guide](https://ai.google.dev/gemini-api/docs/image-generation), [stop dates](https://ai.google.dev/gemini-api/docs/deprecations) |
| OpenRouter | From the list of the Model: quality levels, or sizes | From the list of the Model | Not in its documentation | [Guide](https://openrouter.ai/docs/guides/overview/multimodal/image-generation), [errors](https://openrouter.ai/docs/api/reference/errors-and-debugging) |

Not verified: OpenRouter does not document the error text of its image service. AI Gateway does not document the image services of Google and OpenRouter that Duck Bot calls, so these requests go directly to the vendor.

### Rules for the Decision Model

Decisions for [#209](https://github.com/AdamAbd/duckbot/issues/209) (28 December 2026). The owner can change them.

- The scope is the selection of Bots in a Group. Desk sorting and tool selection are not in this ticket, so Settings does not name them.
- `@tanstack/ai` 1.15.0 has `decide()`, so no version changes. `openRouterDecider` always calls `openrouter.ai`. Duck Bot has its own small adapter, because the request must also work with the emulator. AI Gateway does not document the Decisions API, so the request goes directly to OpenRouter.
- OpenRouter is the only provider for now. The server refuses a Decision Model of a different provider.
- "Not sure" is a probability between 0.3 and 0.7 for one Bot or more. This is a first value: no live comparison exists yet.
- The time limit is 5 seconds.

Decisions for [#212](https://github.com/AdamAbd/duckbot/issues/212) (29 December 2026). The owner can change them.

- The [labeled test set](../analysis/decision-model-cases.md) has 52 synthetic messages in 5 languages. The owner did not check the labels yet.
- A choice is correct only when exactly the labeled Bots reply. When no Bot is clear, the lead Bot replies alone.
- When the Decision Model is not sure, the choice of the Background Model counts, as in a Group.
- The Decision Model passes when it makes no more wrong choices than the Background Model, and decides half of the messages or more. Without the second rule, a Model that is never sure passes.
- The best limit for `not sure` has the fewest wrong choices, then the most sure answers. When more limits have the same result, the middle one counts.
- The set also selects the limit, so the result can be a little too good. A limit is valid only for the tested Model ID.
- Until the comparison passes, the `Decision` slot is hidden in Settings and in the Bot Panel. A Model that a User saved before keeps its slot and continues to work. The User can change or remove it. When nobody has a saved Model, the slot goes away. The server continues to accept the slot, because an earlier app shows it.
- The owner starts the comparison with [these steps](../testing.md#decision-model-comparison).

**Result of the live comparison:** No live result exists. The answers in `decision-answers.synthetic.json` are synthetic. They prove only the calculation.

| Item | Value |
|---|---|
| Date | |
| Decision Model ID | |
| Background Model ID | |
| Wrong choices with the Decision Model | |
| Wrong choices of the Background Model | |
| Limit for `not sure` | |

Jev is a decision Model from TypeSafe. It returns a typed answer with a probability: yes or no, one choice, or a score. It writes no text.

- Use it to select Bots in a Group, to sort Desk items, and to select tools. Do not use it for Auto-Review (OD-15.1).
- It never replaces the Policy Gate. `Ask` and `Deny` stay `Ask` and `Deny`.
- When it is not sure, or when it fails, the Background Model decides.
- Do not trust its probability as an exact value. [One OpenRouter test](https://openrouter.ai/blog/insights/jev-vs-claude-opus-5-classification/) measured 81.0% accuracy for Jev alone and says that its confidence is not a calibrated probability. The OpenRouter Model page says that it is calibrated.
- Set the limit for "not sure" with the live comparison before release.

### Exit criteria

- A Bot on `Default` uses a new global choice immediately. A Bot with its own choice does not change.
- When the User selects `Default` again, the Bot uses the global choice.
- With no Advanced Model set, each existing test passes and each request stays the same.
- On one labeled test set, the Decision Model makes no more wrong choices than the Background Model.
- Auto-Review never calls the Decision Model.
- After a Decision Model timeout, error, or unsure result, the Background Model decides.
- The User makes one picture, plays one reply, and dictates one message on web, Desktop, and Android.
- Tests find zero BYOK Keys in client traffic.

---

## M44: Live voice

**Result for the User:** The User talks with a Bot live.

**Depends on:** M37 for the `Advanced` part and the keys.

**Scope**

- Add the `Realtime` slot to `Advanced` in Settings and to the Models page of each Bot. When it is not set, live voice is hidden. Show the `Realtime` group in the provider details.
- Create a short-lived token on the server with `realtimeToken()`. Connect the client with `useRealtimeChat()`.
- Send each tool call from live voice through the Policy Gate. A spoken `yes` is not an Approval.
- Start with `openaiRealtime`. `grokRealtime` needs a new package ([TanStack AI](https://github.com/tanstack/ai/blob/main/docs/media/realtime-chat.md)). Check the Model IDs again before work starts.

**Design**

Lanes 21.05, 21.06, and 21.08 of the [Images and voice flowchart](https://www.figma.com/design/ACFt6HTke8lBkPzMUw17VG/Duck-Bot?node-id=2478-937083) show the screens.

- The wave button in an empty Composer starts the call. The first time, a dialog says which vendor gets the sound and that Duck Bot saves the words, not the sound.
- On desktop, the call replaces the Composer, and the chat stays readable. On mobile, it uses the full screen, and the User can make it small.
- The states are `Listening`, `Thinking`, `Speaking`, `You are muted`, `Needs your Approval`, and `Connecting again…`. Each state has words, not only a color.
- For an Approval, the Bot says that it needs a tap on the screen.
- After a lost connection, the call stays open for one minute and tries again.
- After the call, one card shows the time and the result. `Read the words` opens the text.

**Exit criteria**

- An expired realtime token cannot open a session.
- A live voice request for a `send` action opens an Approval card. Speech alone cannot approve it.
- Tests find zero BYOK Keys in client traffic.

---

## After approval

Remove the `Planned` notes from [GLOSSARY.md](../../GLOSSARY.md), [harness.md](../architecture/harness.md), and [routes.md](../architecture/routes.md) when each part ships. Add a Development Plan board. Speech also supplies the voice briefings in [OD-11.6](./phase-3-expansion.md#open-decisions).
