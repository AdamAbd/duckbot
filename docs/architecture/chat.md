# Chat UX and Chat Components

This document defines how a chat with a Bot looks and behaves. The same rules apply in a 1:1 chat, a Group, a Channel, and the Thread Panel. Chat components come from shadcn AI Elements with TanStack AI ([ADR 0011](../adr/0011-chat-components-shadcn-ai-elements.md)).

Decided on 2026-12-10. Figma reference: page `02 · Chat and replies`. Group and Channel screens are on page `07 · Groups and Channels`.

## Messages

A direct chat, Group, or Thread opens with the newest 50 messages.
A Channel opens with the newest 50 opening messages. Each Reply Summary counts all replies.
The Thread Panel keeps the opening message separate from its replies.
The Surface gets members and settings separately from message pages.
Scroll up to load 50 more messages.
The first visible message stays in place. After the User loads older pages, the first page shows `Start of chat`.
If a page fails, select `Try again`. The messages on the screen stay available.
A Quote or a link with `?message=<id>` opens the page around that message.
Use `?thread=<id>&message=<id>` for a reply in a Channel.
Scroll in either direction or select `Return to latest`.
Older clients can omit `page` to get all messages. This limit does not change the context of the Bot.

A direct chat shows messages as soon as they arrive. The Worked Trace can load later.
The User can write a draft while the turn details load. Send waits for the first answer with turn details.
If this request fails, the messages stay visible. Select `Try again` to load only the turn details.

- Bot replies are grey bubbles in a 1:1 chat. In Groups and Channels, each Bot has its own **Bot Tint**. User messages are dark bubbles.
- A tool call separates the progress update and the result into two Bot bubbles. Both share one Worked Trace.
- Groups and Channels add a small header (Bot avatar, name, and time) above a Bot bubble. The name always shows, because color alone cannot identify a Bot. A deleted Bot keeps its name and has a grey bubble.
- Bot text renders with `@tanstack/markdown/react` and `shadcn/typeset` inside `BubbleContent`.

## Worked Trace

Each Bot work turn has exactly one **Worked Trace** row ([GLOSSARY.md](../../GLOSSARY.md)).
The row shows while the Bot works. It goes away when the work ends without a problem.
For a Coding Agent, this row shows the agent name and elapsed time. When the row goes away, the computer, the folder, and the file changes stay.
Open it to see Bot steps, agent steps, and the latest output or file changes.
Approvals stay outside the row.

| Turn state | What the row shows |
|---|---|
| Working | The name of the current step and the elapsed time (for example, `Checking Gmail · 12s`). The row never shows thinking text |
| Done | No row. Only the reply stays |
| Done, opened with `Show steps` | An open row: `Worked for 1m 12s`, with the steps as plain sentences |
| Done in Advanced Mode | One folded row: `Worked for 1m 12s`. Select it to open the steps |
| Step failed | The row stays open and shows the failed step |
| Stopped | One folded row that says the User stopped the turn |
| Routine result | The same rules as a reply |

- `Show steps` is in the More menu of the reply. It opens the row in its usual place, above the reply. `Hide steps` closes it.
- The choice is for one message on this screen. Duck Bot does not save it.
- A Turn with a good reply and a failed step counts as failed, so its row stays open.
- A Turn that fails after its last step also keeps its row.
- If the reply is only a card, there is no bubble, so there is no `Show steps`. Advanced Mode shows the steps of this Turn.
- `stepsOnRequest()` in `packages/features/src/screens/chat/thread-model.ts` is the one rule for all Surfaces.
- Failures, Approvals, and questions from the Bot never fold. They stay visible in the thread after the turn ends.
- When a step fails, the row keeps its error badge (for example, `1 failed`), and the failure stays visible below it.
- The Worked Trace replaces the separate "is writing…" status line. The Handoff Card stays separate (see [Bot Tint and Handoffs](#bot-tint-and-handoffs)).
- Simple Mode shows the steps as sentences only.
- The User turns on Advanced Mode in Settings -> `General`. One switch applies to all Bots.
- Advanced Mode can open a step to show its input and output (Tool pattern). It also shows the thinking text of the Bot between the steps (Reasoning pattern). The thinking text shows only in the open Worked Trace, never in the working row.

## Bot Tint and Handoffs

- The server gives a new Bot the tint that the Bots of the User use least, and saves it. At equal use, the first tint in the list wins. A User with more than eight Bots sees a tint two times.
- Each client reads the tint from the Bot list. Thus a Bot has the same tint in each Group, each Channel, and on each Surface.
- A working Bot shows one progress row with its name, its work, and the time. In a Group, `Next:` shows the Bots that reply after it.
- An open Handoff in a Group or Channel shows one progress row with the two Bots, the task, and the time. In a 1:1 chat, the row shows the receiving Bot, its step, and the time. The `…` menu has `Pause` and `Reassign`.
- `Pause` stops the receiving Bot, and also the work that this Bot handed to other Bots.
- `Reassign` does the same, then gives the task to the new Bot. If the work already ended, or another change is in progress, the server refuses it. Thus the same work never starts two times.
- At the Round Limit, no Bot replies until the User selects an action or sends a message. `Continue 3 rounds` adds three rounds. `Request summary` gives one summary from one Bot. If that Bot cannot reply, the next Bot gives it.
- The Thread Panel and the Bot Panel never show together.

## New Chat

A new chat has no special empty layout. It is a normal thread, and the Composer stays at the bottom.

- **1:1 chat:** The thread starts with a short introduction from the Bot. Up to three Suggestion Chips show below that bubble.
- **Group:** Each Bot in the Group posts one short introduction. The Suggestion Chips show below the last introduction only.
- **Channel:** The first post is a welcome from Chief of Staff. The other Bots post their introductions as replies in the thread of that post.
- The first message from the User appears below the introduction. The Suggestion Chips go away, and nothing else moves.
- Introduction messages have no `Retry` and no `Show steps`.

## Sending While the Bot Works

- A message that the User sends while the Bot works steers the current turn. The Bot reads it before its next step.
- The message shows `Waiting…` under the bubble until the Bot reads it.
- If a chat Approval waits, a new message closes it. The action does not run, and the card shows `Not approved · You sent a new message`. After Stop, the card shows `Not approved · You stopped the work`. Desk shows the same result.
- Duck Bot has no queue and no queue setting.

## Composer

- While the Bot works, a round, neutral Stop icon button replaces Send in the same place.
- The Composer stays the Tiptap Composer ([harness.md](./harness.md#composer)). Duck Bot does not use the AI Elements Prompt Input and has no model selector in the Composer.

### Live Call

The User selects an OpenAI Realtime Model and voice in Settings → Models → Advanced or in the Bot Panel.
An empty Composer in direct chat then shows a wave button on web, Desktop and Android.
An older Android app without WebRTC hides the button.
The first call on this device names OpenAI. `Not now` sends nothing.
The server checks the session and Bot before it gets a five-minute token with the BYOK Key.
The Surface uses the token for WebRTC. Duck Bot does not store the sound.

Android shows the notice before each call. Only `Start` can request microphone access.
After a refusal, `Settings` opens the system permissions for Duck Bot.
The call fills the screen. Android Back or the down button makes the call small.
Tap the small view to return. Both views show the Approval with the ID from the current action.
The User must tap the card to approve. A spoken answer cannot approve the action.
Android uses communication audio mode and requests audio focus for the call.
The system selects the audio route. Duck Bot does not scan for Bluetooth devices.
Duck Bot uses the Android `WAKE_LOCK` permission to keep the screen on in both call views.
A short notification can lower the volume. It does not end the call.
A phone call, temporary or permanent loss of audio focus, manual screen lock or background operation ends the call.
Duck Bot releases the screen lock request when the call ends.
Duck Bot saves the final words it received. It cannot recover speech that OpenAI did not transcribe.
The app uses no microphone service in the background.

The call replaces the Composer. The User can mute the microphone, show captions, or end the call.
A recoverable OpenAI error leaves the call open. WebRTC has ten seconds to recover from a temporary disconnection.
A failed peer or closed channel stops the microphone. The call shows `Connecting again…` for up to one minute.
Each attempt gets a fresh token. The first attempt starts after one second. Later attempts wait five seconds.
The server allows six starts and up to 16 total token requests per User per minute. A reconnect keeps the original clock and mute setting.
OpenAI gets up to 8,000 characters of recent redacted words and up to four short tool results from this call.
The Surface requests Stop for an interrupted action. It never submits that action again.
After one minute, the call ends.
Duck Bot saves the final words with speaker names when the User ends the call or the connection ends.
The server accepts up to 1,000,000 characters per call. It removes Secrets before it splits the text.
It starts another User message if the next speaker line takes the message above 32,000 characters.
It also splits a single long line if necessary. A Toast reports a save failure.
If the server stays offline, the Surface cannot save the words or show the saved card.
Each call has one ID. Another save with that ID cannot replace the words or increase Usage.
Usage counts one saved call for this Bot. Each tool Run still counts as a Run.
The card shows the duration and the last Bot reply, a save status or a lost connection.
Select `Read the words` to open the full text. Older apps show the speaker lines.
Calls from earlier versions stay readable as chat text.

The OpenAI adapter in TanStack AI 1.5.0 hides remote channel closure and treats server and transport errors alike.
The Bun patch for this version reports channel closure and WebRTC failure. It identifies OpenAI error events separately.
The patch also accepts an Android peer and microphone. WebRTC plays remote audio directly on Android.
It releases the native stream on disconnect. Remove the patch when the adapter supports these functions. Run the fake peer tests before you update the adapter.

Leaving the chat, closing the page, or signing out stops the call without a save.
OpenAI gets the sound, tool descriptions, input schemas and redacted results. It gets no earlier chat messages.
The first call after this change shows the new notice.
The Surface forwards one tool call at a time. The Bot saves the vendor call ID before work starts.
A repeated ID reads the same Run. The server assigns a separate ID to the tool in that Run.
The chat Policy Gate checks the tool. The normal chat card shows each required Approval.
Only a card answer can approve the saved input. Speech cannot approve it.
End requests Stop for active work and closes a waiting Approval. Stop cannot undo an action that already ran.
A failed connection can prevent delivery of Stop. An unanswered Approval then expires.
The Bot does not retry a refusal, cancellation or failure.
A chat message from another Surface during an action waits. The chat Model answers it after the action ends.
Use chat for `request_secret`. Its masked form needs a separate answer.
Use chat for `coding_agent`, `terminal`, `run_skill_script`, `delegate_task` and `make_pictures`.
These tools can take a long time or start separate Runs.

### Speak to type

Figma reference: screens `B51` to `B55` on lane 21.04. Web and Desktop only. Mobile has no microphone button yet.

- The microphone button shows when the Bot has a [Transcription Model](../roadmap/phase-3-models.md#rules-for-the-transcription-model), and the device can record.
- A line with a wave replaces the Composer. A small text above it tells which vendor gets the recording.
- A line about a problem, such as a failed request, shows above the Composer. The User can still type.
- `✓` writes the words after the text that is already in the Composer. Duck Bot never sends the message by itself.
- `×`, another conversation, and sign-out close the microphone. Nothing goes to the vendor before `✓`.
- After `✓`, the recording is in IndexedDB of this device until its words are in the Composer. After a failure, a reload, or a visit to another conversation, the line shows `Try again` and `×`. When the vendor does not have the Model any more, `Choose Model` replaces `Try again` until the User selects a different one. No request starts by itself.
- `×`, sign-out, and `Delete Bot` remove the recording. Duck Bot does not store the audio on the server.
- The code is `dictation.ts` and `use-dictation.ts` in `packages/features/src/screens/chat`, and `dictation-bar.web.tsx` in `packages/ui`.

### Read aloud

Figma reference: screens `B47` to `B50` on lane 21.03. Web and Desktop only. Mobile has no audio player yet.

- `Read aloud` shows in both menus of a Bot reply when that Bot has a [Speech Model](../roadmap/phase-3-models.md#rules-for-the-speech-model) and is not paused. In a Group, Channel, or Thread, each Bot reads its own replies.
- The player is above the Composer where the User started it. It has pause, speed, and Close, and always says `AI voice`. A small text tells which vendor gets the text.
- One reply plays at a time. The player closes at the end of the reply, when the message goes away, when the User leaves the conversation, and on sign-out.
- The speed changes on the device. A pause, or a second `Read aloud` of the same reply, makes no new call. The audio stays in the memory of the page until a reload or sign-out.
- A failure shows one line with `Try again`. No call starts by itself, because the User pays.
- When the vendor stopped the Model, the line tells this and has `Choose Model` in the place of `Try again`. The button opens the choice in Settings, or in the Bot Panel when the Bot has its own Model.
- While the microphone records, the voice stops. `Play` works again after the recording.
- A browser can refuse to play sound after a slow answer. The player then waits with `Play`.
- The code is `read-aloud.ts` and `use-read-aloud.tsx` in `packages/features/src/screens/chat`, and `speech-player.web.tsx` in `packages/ui`.

### Made pictures

Figma reference: screens `B41` to `B47` on lane 21.03, and `L58` to `L60` on mobile.

- The User asks a Bot for a picture, or for a change to a picture of the conversation. One answer has a maximum of 4 pictures. The pictures are above the text of the answer.
- The empty frame has its final size and shows `Making the image…`. The picture replaces it, and the chat does not move. A picture with a different shape is complete in the frame.
- `Download`, `Copy`, and `Make again` are below each picture. A press on the picture opens the [large picture](#large-picture).
- The line below the frame tells which vendor gets the description, and the picture of an edit. After an edit, it says for example `OpenAI got your picture.`
- A failure shows `Try again`. A refusal shows the reason without `Try again`. No call starts by itself, because the User pays.
- Without an Image Model, the Bot makes no request. One card has `Choose Model`, which opens Settings → Models, and `Not now`, which closes the card.
- When the vendor does not have the Image Model any more, a card gives the reason. `Choose Model` opens the picker in Settings, or the Bot Panel when the Bot has its own Image Model. An earlier picture stays.
- `Stop` in the Composer stops the pictures of the answer. After `Try again` or `Make again`, the frame has its own `Stop`.
- `Make again` keeps the earlier picture until the new one is saved.
- In a Group, Channel, or Thread, the message comes with its finished pictures.
- In an archived Group or Channel, a picture keeps only `Download` and `Copy`.
- The code is `made-pictures.tsx` in `packages/features/src/screens/chat`, and `chat-picture.web.tsx` and `chat-picture.native.tsx` in `packages/ui`. For the server, see [harness.md](./harness.md).

## Attachments

Approved on 2026-12-23. Figma reference: screens `B24`, `B25`, `B29` to `B34`, `L35`, `L36`, and `L44` to `L49` on page `02 · Chat and replies`.

### Limits

- The User can attach up to four files. Each file can contain up to 5 MiB.
- The Composer accepts text, Markdown, CSV, JSON, PDF, PNG, JPEG, and WebP files.
- The Bot uses the first 32,000 characters of each text file.

### Add Files

- **Desktop:** Use `+`, paste an image, or drop files on the chat panel. The drop overlay covers the full chat panel.
- **Mobile:** `+` opens a drawer with `Photos`, `Camera`, and `Files`.
- Each file shows as an **Attachment Tile** above the text. Desktop tiles are 64 px high. Mobile tiles are 96 × 96 px.
- Select a tile to open a preview of the file.

### File Names in the Text

- The Composer does not add a file name by itself.
- The User types `@` and selects a file, or drags a tile into the text. The list shows files of this message first, then Bots and Apps. With the keyboard, use `@`.
- The name stays in the sent message. The Model receives the name at the same position in the text.
- A File Name belongs to one file, not to its text. Two files with the same name each keep their own File Name. Select a File Name in a sent message to open its file.
- If two files have the same name, each file of the message gets a number in the Model input. For example: `plan.pdf (file 2)`.
- The name is User content. It never becomes Markdown, a link, or HTML. The Model input shows it in quotes on one line.
- The saved text has the plain name, and the file list of the message has its positions (`at`). `withFileNames()` and `fileNameParts()` in `packages/domain/src/chat-files.ts` write and read them. An app that does not know the positions shows the plain name.
- In the Composer, a File Name is the token `[[file:<id>:<name>]]` of `file-names.ts` in `packages/ui`. Only drafts and the Composer have this token. A saved message never has it.
- On mobile, the File Name of a sent message has no icon, because React Native has no view inside text.

| Event | What happens to the name |
|---|---|
| The upload runs, waits, or fails | The name stays |
| The User selects `Cancel send` | The name and the file stay |
| The User removes the file, also while the message waits | The name goes away. `Undo` restores both at the same position |
| The message goes out, or the Toast closes | `Undo` is not possible anymore. Only then does the server delete the removed file |
| The User starts or stops an edit, or the project picker opens or closes | `Undo` goes away, because the Composer starts again |
| The User removes the file while the project picker is open | The name leaves the text of the picker too. `Undo` restores both |
| The User adds files until there are four | `Undo` goes away, because there is no place for the file |
| The app starts again with a saved draft | The files are gone. The name stays as plain text |
| Copy of the message | The copy has the plain name |
| `Edit` | The names stay, and `@` lists the files of the message. The User cannot add or remove files |

### States

An ongoing state stays on the tile. A one-time event shows as a Toast. The Composer has no separate note line.

| State | What the User sees | Where |
|---|---|---|
| Uploading | A progress ring and the percentage | Tile |
| Upload failed | A red tile. Select it to try again. Send is off until the User retries or removes the file | Tile |
| Offline | `Waiting`. The upload starts again when the connection returns | Tile |
| Loading old messages | A placeholder with the same size as the tile | Tile |
| Picture that does not come after it started to load | `Not available`, or `Couldn't load`. The tile keeps its size, so the chat does not move | Tile |
| File that the Bot cannot read, for example because it is not in storage | `Not available` | Tile |
| Text file above the character limit | `Read in part` | Tile |
| File too large or type not supported | The file name and the reason. The other files stay | Toast |
| More than four files | The first four files stay. The Toast gives the number of files that were not added | Toast |
| Named file removed | The name leaves the text too. `Undo` restores the file and the name | Toast |

Desktop Toasts show at the top right, below the Top Bar. Mobile Toasts show at the top of the screen. In Settings, Toasts show at the bottom, so that they do not cover Close.

A Coding Agent gets only the text of a message. So a picture or a PDF shows `Not available` when a Coding Agent answers. The User can still see the picture: the text is on its lower part. If the message is too long for the Coding Agent, it gets no file, and each tile shows `Not available`.

### Upload

- The class `ChatUploads` (`packages/features/src/screens/chat/chat-uploads.ts`) keeps the state of each draft file: `waiting`, `uploading`, `failed`, or `ready`, and the bytes sent. The Composer and Send read the state there. It also holds the message that waits for its files.
- The percentage comes from the bytes that the device sent. If the platform does not report bytes, the tile shows no number.
- The Surface selects the ID of the file. A second upload with the same ID stores no second file.
- When the connection goes away, an upload that runs shows `Waiting`. When the connection returns, each waiting upload starts one time. If the server refuses a file, only the User starts it again.
- Sign-out stops the uploads and deletes the waiting files from memory.

### Preview

- `GET /api/bots/:bot/attachments?id=` returns the bytes of a file of the signed-in User. Groups and Channels have the same route below `/api/groups/:group` and `/api/channels/:channel`. The response is a download with a CSP sandbox, so a browser never opens it as a page.
- The answer is the same (`404`) for another User, another conversation, and a file that does not exist. No cache keeps the file, because another User can sign in on the same browser.
- The download has the original name of the file. The name is in the header only in its encoded form.
- The server reads the type and the size in pixels of a picture from its bytes (`pictureInfo()` in `packages/domain`). It corrects a wrong picture type, and it refuses other content. The file in the message has `width` and `height`. Older messages do not have them.
- The preview runs no content of the file. An image is an image element. Text, also HTML and Markdown, shows as plain text. PDF.js draws a PDF on canvases, without its scripts, forms, and links.
- The User can open a file that the Bot could not read, while the file is in storage.
- The preview shows the first 200,000 characters of a text and the first 20 pages of a PDF.
- `Esc`, Back on Android, and Close close the preview.

### Large picture

Figma reference: screen `B44` on page `21 · Images and voice`. A [made picture](#made-pictures) uses the same view.

- A picture opens large on a dark page. `Copy`, `Download`, and Close are at the top right. A press on the dark page also closes it.
- The frame has its final size before the picture loads. It uses `width` and `height`, and it is not larger than the page. Without them, the frame has a fixed size of 3:2.
- **Copy:** The clipboard gets a PNG, also from a JPEG or a WebP picture. If the Surface has no clipboard for pictures, there is no `Copy`. If it refuses, a Toast tells the User to download the picture.
- **Download:** The web uses the download of the browser. Desktop saves the file in Downloads with the command `save_file`, and a Toast says it. A file with the same name stays, and the new file gets a number. Android asks for a folder. iOS opens the share sheet.
- A missing picture shows `This file isn't available anymore.`
- **Mobile:** The picture fills a page with the colors of the application, and Close is at the left. The page has its full size before the picture loads.

### Send

- If the User sends during an upload, the message waits. It goes out one time when all uploads finish.
- Send becomes a stop button with a progress ring. Select it to cancel. The text and the files stay in the Composer.
- During the wait, the User cannot change the text or add files. The User can remove a file.
- If an upload fails, the message does not go out. The User retries or removes the file, and selects Send again.
- If the connection stops, the message waits until it returns.
- If the User opens another page, the message still goes out. `send-later.ts` sends it over its own socket.
- After a reload, the text is a draft and the files are gone. Duck Bot never sends this draft by itself.
- Sign-out deletes a message that waits.
- If the Bot works during the wait, both buttons show. `Cancel send` with an × takes the place of `+`, and Stop stays in its place. The message then steers the current Turn.
- If the User drops or pastes files during an edit or a wait, a Toast says why they were not added.
- Sent tiles show above the bubble. They use the same tile size, also for images.
- The message stores file references. The Bot reads the files from R2 for the current Turn. It reads the files of each message that it did not answer yet.
- If the Bot cannot read one file, it answers from the other files and names the missing file.

### Groups, Channels, and Threads

The Composer of a Group, a Channel, and a Thread has the same files, limits, states, preview, and File Names. These rules are different:

- **Owner:** A file belongs to the Group or the Channel, not to one Bot. Each Bot that answers reads the same file. A Thread uses the files of its Channel. The R2 key is `attachments/<user>/<group or channel>/<file>`, from `chatFileKey()`.
- **Check:** Before the server saves a message, `requireChatFiles()` looks for each file under the key of the signed-in User and of this conversation. A file of another User or of another conversation gives `400`. The server also refuses a text that ends with a file list.
- **Input of a Bot:** The transcript has the name of each file. The Bot reads the files of the messages after its last answer, the newest message first. It reads at most 20 files and 20 MiB for one answer. It names a file that it did not read.
- **States:** A tile shows the result of the last Bot that read the file.
- **Mentions:** `@code-bot` in a File Name does not wake the Bot.
- **Drop:** Files that the User drops on the Thread Panel go to the Thread. Files that the User drops on the page go to the Channel.
- **Send after the User left the page:** The message goes out as an HTTP request, without a socket.
- **Failed message:** A failed message with files shows above the Composer. `Retry` sends the same message with the same files. `Discard` deletes the files only if the server refused the message. After a lost connection, the server can already have the message.
- **Deletion:** `Delete` of a Group or a Channel also deletes its files ([cloudflare.md](./cloudflare.md#group-and-channel-deletion)).
- If the Bot can read no file, it answers the text of the message and names each missing file.
- The Model input says which file is not available. It also says when it has only the first part of a text.
- The server keeps `Not available` and `Read in part` with the message, so they stay after a reload. Each new read of the files updates them.

### In the Code

These parts are design only:

- The preview and the download of a PDF in the mobile application

## Message Actions

Approved on 2026-12-23. Figma reference: screens `B35` to `B40` and `L50` to `L57` on page `02 · Chat and replies`.

### Where the Actions Are

- **Desktop:** A small bar shows beside the bubble on hover or keyboard focus. It is on the right of a Bot bubble and on the left of a User bubble. The thread does not move.
- The bar has four icons: React, Reply, Copy, and More. There is no row of actions under the bubble.
- **Mobile:** Press and hold a message. The message lifts and the rest of the screen dims. Quick reactions show above it, and a menu shows below it.
- A long message shows only its first 300 px while the mobile menu is open.
- **Keyboard:** Use Tab to go to a message. Press `E` to react, `R` to reply, or `C` to copy. Press Tab again to go to the bar. After a menu closes, the focus goes back to its button.
- Press `↑` or `↓` on a message to mark another paragraph for `Copy this part`.
- On a touch screen, the web app also opens the mobile menu after press and hold.
- `messageActions()` in `packages/features/src/screens/chat/message-actions.ts` is the one list of actions for each message. The bar, the More menu, and the mobile menu read it. An email card has its own list, `emailActions()`, because it copies plain text only.
- A message of a Bot that is only a card has no bubble, so it has no actions. `Retry` then shows on the last bubble of the same reply, if there is one.
- On a phone, `Select text` shows the Markdown source, because only a text field gives the selected words to the app.

| Message | Desktop More menu | Mobile menu |
|---|---|---|
| Bot reply | `Copy this part`, `Read aloud`, `Show steps`, `Retry` | `Reply`, `Copy`, `Select text`, `Read aloud`, `Show steps`, `Retry` |
| User message | `Copy this part`, `Edit` | `Reply`, `Copy`, `Select text`, `Edit` |

- `Read aloud` shows only with a Speech Model ([Read aloud](#read-aloud)).
- `Retry` replaces the earlier reply. The thread does not keep the earlier attempt.
- In Groups, Channels, and Threads, the menus have no `Retry` and no `Edit`. Other Bots can have replied to the message.
- `Edit` shows only on the last message of the User. `↑` in the Composer does the same.
- In Groups, Channels, and Threads, `Show steps` shows the steps below the bubble. They load only then. It also shows in Advanced Mode, because these conversations have no Worked Trace row after the work ends.
- In an archived Group or Channel, a message has only the copy actions, `Read aloud`, and `Show steps`.
- While a reply streams in, React and Reply work. Copy waits for the end of the reply.

### Reactions

- The User can select one of six quick emojis or open all emojis. The full list is a popover on desktop and a drawer with search on mobile.
- Each person has one reaction on a message. A new emoji replaces the old one. Select your reaction again to remove it.
- A reply can have more than one bubble, for example with a step between them. The reaction and `React` are on its last bubble.
- The reaction overlaps the bottom edge of the bubble by 10 px.
- In Groups, Channels, and Threads, the same emojis stack with a count. The stack with the reaction of the User has a dark border.
- A reaction does not start a Turn. The Bot sees it at its next Turn.
- A reaction never approves or denies an Approval. Only the buttons on the card do that.
- A Bot can react to a short message, such as a thank you, and send no reply. It adds one emoji at most.
- A Bot never adds a reaction to a failure or an Approval.
- The Bot's Durable Object keeps the reactions: one for each author and message. Each change goes to all open Surfaces as `duckbot.reaction-updated`.
- The Durable Object of a Group or a Channel keeps the reactions of its messages. A change goes to all open Surfaces as `duckbot.group-updated` or `duckbot.channel-updated`. It wakes no Bot and does not change the Round Limit.
- Each Bot of a Group or a Thread reads a new reaction of the User one time, at its next Turn. If the message is too old for the Turn, the Bot gets the first words of the message.
- In an archived Group or Channel, the reactions show, but the User cannot change them.
- The server accepts exactly one emoji of the Unicode list. It does not trust the client.
- The Model reads the reaction of the User as one line of data beside the message. The line says that it is not an instruction.
- The Bot reacts when its complete reply is one emoji and it used no tool. Duck Bot then saves no message, so there is no bubble, no unread count, and no Desk item. If the Bot reacted to that message before, the emoji is a normal reply.
- `Retry` and `Edit` delete messages. The reactions on these messages go away too, and also the reaction that was the old answer of the Bot.
- Offline, the reaction is faded. It goes out one time when the connection returns. It is only in memory: a sign-out or a reload removes it.
- If the save fails, the reaction goes away. A Toast shows `Couldn't react` with `Try again`.

### Reply

- `Reply` puts a **Quote** above the text in the Composer. Swipe right on a message does the same on mobile.
- A quote of a message shows its first line. A quote of selected text shows only those words. A quote of a message that has only files shows the file names.
- Press Esc or select `×` to remove the quote. The typed text stays. A second Reply replaces the quote.
- After Send, the quote shows above the bubble. Select it to go to the original message.
- If `Retry` replaced the original message, the quote keeps its text but is not a link.
- A reply that the User sends while the Bot works steers the current Turn.
- `Edit` on a message with a quote shows the quote again. The User can remove it there.
- A message that the server did not save yet, and the first message of a new Bot, have no Reply. During an edit, or while a message waits for its files, Reply shows the Toast `Couldn't reply`.
- The quote is part of the draft. It stays after a reload, and a message that waits for its files keeps it.
- The server keeps the quote with the message, not in its text. An older app shows the message without the quote. If an older app edits the message, the quote goes away.
- In Groups and Threads, the quote starts with the name of the author. The server finds the author from the original message, and does not trust the client.
- An opening message of a Channel has no quote. `Reply` on it opens its Thread, with the quote in the Composer of the Thread.
- In the mobile app, a quote in a Thread is not a link.
- A quote keeps 2,000 characters at most. The server ignores a quote that is not correct, and the message still goes out.
- The Model reads the quote as one line of data before the message. The line says that it is not an instruction. A quote is never an Approval.

### Copy

- `Copy` copies the full message as Markdown and as rich text. The mobile app copies only the Markdown, because its clipboard keeps one form.
- `Copy this part` copies one paragraph. The paragraph under the pointer is marked. A code block copies in full, without its language label.
- Select text to see a small bar with `Reply` and `Copy` above the words. A selection across two messages shows only `Copy`.
- **Mobile:** `Select text` shows two handles. Move them to crop the text, then select `Reply` or `Copy`.
- A Toast shows `Copied`.

### In the Code

The bar, the More menu, the mobile menu, all copy actions, reactions, and Reply are in the code for direct chat, Groups, Channels, and Threads. `Send with` and Advanced Mode are in Settings -> `General`.

## Other Designed States

These states have Figma screens. Each one uses the components in [ADR 0011](../adr/0011-chat-components-shadcn-ai-elements.md).

- **Approval during a Turn**. Show one inline card. Dock it above the Composer only when the card leaves the visible area. The docked card shows `Approve`, `Deny`, and `Show all values`, which opens the inline card. If the User must read the values first, it shows `Show` and `Deny`.
- **Which account?** One inline card shows the accounts of the App, with the name first and the vendor identity below it. A tap selects one account. It does not approve the action. The card then shows `You selected Work · alex@example.com`. A new message closes the question. The docked card shows `Show` and `Deny` ([rules](harness.md#which-account)).
- **Question from the Bot:** The question attaches to the Composer, and the User answers there.
- **Live updates:** A Bot sends the saved message, the Turn, and the chat positions before and after the change. Each Surface applies a change once. It checks each list after a running read ends. A gap or an unknown event starts a new read. Older servers can still send a change without its data. The Surface then loads the changed list.
- **Scroll position:** Chat opens at the latest message. A short chat starts directly above the Composer, with the empty space at the top. New text stays above the Composer until the User scrolls up. After that, no new text and no `Stop` moves the messages.
- **Stop:** The draft, the scroll position, and the part of the reply that the Bot wrote stay.
- **Jump button:** The User scrolled up, and a reply comes or becomes longer. A button shows `New reply` and goes to the end. It has no text for an Approval, because the docked Approval card already asks the User.
- **Error in the thread:** One error card. It has one button, but a vendor limit has none. A Model key error shows `Update key` and opens its provider. An App with an expired sign-in shows `Reconnect <App>`. All other errors show `Try again`.
  - A custom MCP server shows `<App> did not connect`, with `Reconnect <App>` when its sign-in expired, or `Try again`.
  - A vendor limit shows `<App> reached its limit`. The card shows when the App works again, if the vendor supplies the time.
  - A Coding Agent without a computer shows `Codex has no computer`, with `Choose Model`. If the selected project is on a different computer than the Coding Agent, nothing starts. The card shows `The computer changed` and has no button.
  - The server saves the reason with the Turn (`problem` of `TurnState` in [work.ts](../../packages/domain/src/work.ts)), so the card stays after a reload.
  - When AI Gateway refuses the server, the card shows `The server could not reach the model. Your key is not the problem.` The operator must correct the token.
  - After a failed App tool, the server asks Composio one time if the sign-in still works.
  - After the User repairs the key or the sign-in, the card shows `Try again`. An older reply has no `Try again`, because a new try repeats only the newest message.
  - A switch to the Backup Model is a notice without a button: `Main model didn't answer`. It names no cause. The Bot answered.
  - A Model that its vendor stopped shows `Model not available`, for example `OpenAI stopped GPT-5 mini on 11 December 2026.` Without a known date, the card says that the vendor does not offer the Model now. `Choose Model` opens the picker in Settings, or the Bot Panel when the Bot has its own Model. If the Backup Model answered, the card says so. After another choice, a failed Turn shows `Try again`, and the card of an answered Turn goes away.
  - Groups, Channels, and Threads show the same card for a stopped Model, one for each Bot that has this problem. It is below the line `<Bot> couldn't finish.`, or below the answer of the Backup Model. It has no `Try again`. After another choice, the card of a failed Bot stays without its button.
  - The Channel view has no replies, so it shows a failure below the opening message until the User replies in the Thread. All other failures of a Bot show only the line, without a reason.
- **History does not load:** An error with `Try again`, and not an empty chat. If the chat already shows messages, they stay below the error.
- **Connection lost:** A notice shows after 1.5 seconds, not on the first dropped frame. The Composer continues to work.
  - Each Surface reads the saved messages and state when it connects.
  - For each working Turn, the Surface requests all parts after the last sequence number it received.
  - The Bot replays each part in order. The Surface accepts only the next sequence number.
  - If the Turn exceeds the [replay limit](cloudflare.md#live-text), the Bot continues to send new parts.
  - A Surface that missed a part waits for the saved reply. It never joins text across a gap.
  - `Retry` and `Edit` delete the old reply, so they do not wait for the connection. A message tells the User to try again.
- **Message not sent in direct chat:** The message stays on the device until the server confirms it.
  - The Run ID of the message is its idempotency key. A new connection sends the message again, and the server saves it one time.
  - A message also goes out after the User leaves the chat.
  - If the app closed before the confirmation, the message shows above the Composer with `Discard` and `Retry`.
- **Message not sent in a Group, a Channel, or a Thread:** The text returns to the Composer with an error and `Retry`.
  - `Retry` uses the same [idempotency key](../../packages/data/README.md#idempotency-key). A lost answer creates no second message.
  - If the Composer has newer text, that text stays. The failed message shows above the Composer with `Discard` and `Retry`.
  - The message stays on the device until the server confirms it. It returns after the User leaves the page.
  - On web and Desktop, it also returns after the User closes the app. Mobile keeps it in memory only, as it does for drafts.
  - An edited text or another quote makes a new message with a new key. `Retry` sends the same quote.
  - Sign-out deletes the message. See [Drafts and sign-out](#drafts-and-sign-out).
  - An archived conversation has no Composer. The failed text shows above the archive line with `Discard`.
- **Refresh failed in a Group, a Channel, or a Thread:** The saved messages stay. An error with `Retry` shows above them.
- **Dividers:** System dividers (for example, a day) and a `New since you left` divider.
- **Plan before a large job:** The Bot shows its plan (Plan pattern) before it starts.
- **Sources:** A row of source chips under the reply (Sources pattern). Not in Phase 3, because no server data supplies them.

## Report Card

A Bot can publish a Report behind a public link. The card shows in direct chat, in Groups, and in Channels, after the reply of the Bot.

- The card says if the link is on or off. The server has this state (`GET /api/reports/:id`), so it is the same after a reload and on each Surface. An open card reads it again every 30 seconds.
- While the link is on, the card shows `Open report` and `Turn off link`.
- `Turn off link` asks first. After the confirmation, the server deletes the page. The User also cannot open it, and cannot turn the link on again.
- After a failed request, the dialog shows a message. The card shows the state of the server.
- In direct chat, the card comes from the saved result of `publish_report`, never from Model text. A Group and a Channel get a card from the server.
- A Report that a different Bot publishes during a Handoff has no card yet. Reports that a Bot published in a Group or a Channel before this change have no card.

## Drafts and Sign-out

Composer drafts and unsent messages stay on the device. Each storage key contains the ID of the User. `UserText` in `packages/features/src/app/user-text.ts` is the only code that reads and writes them.

- Sign-out deletes all drafts and unsent messages of the User, from storage and from memory. A new sign-out control must use `useLogOut`. It asks before it deletes changes in Settings and in the Bot Panel, and starts the deletion.
- If the sign-out request fails, the User stays signed in and keeps the text.
- After sign-out, a late answer or another open tab writes nothing back. The other tab signs out too.
- If the session ends without sign-out, the text stays on the device. Only the same User gets it back.
- Browser settings, for example the Theme, stay.

## Incoming Email

An allowed email shows as a card in the chat of the Bot. The answer of the Bot and its Approval follow the card, in the same chat.

- The card shows the time, the subject, the name and address of the sender, the Bot address, and the first lines. `Show email` opens the full text, up to 20,000 characters.
- All values come from outside, so each Surface shows them as plain text. HTML, Markdown, links, and remote pictures do not work. The server removes characters that hide or reorder text.
- The server saves the values in the field `email` of the text part ([chat.ts](../../packages/domain/src/chat.ts)). The card needs no email service. An older app shows the text of the message.
- `Copy` is the only action. There is no `Edit` and no `Retry`, because the Run can already have sent something.
- The Run reads only its own email thread, because an allowed sender can be a different person. When the Bot writes to one more person from this Run, that answer shares the same context.
- A message that the User sends during this Run starts its own Turn. The Run does not read it.
- Other Turns in this chat read the email as marked text from outside.
- A refused email leaves nothing in the chat. A second delivery of an email whose Run started adds nothing.
- An email to two Bots starts one Run in each Bot. Each chat shows its own card.
- When the Bot is paused, or has no Runs left today, the card shows and no work starts. The Bot does not start it later by itself.
- If no Run started, the next delivery of the same email starts it on the same card. A Run that started never starts again, also after a failure or `Stop`.
- After a server failure, the mail server of the sender gets a temporary error, so it can deliver the email again. Only a refused email gets a permanent error.
- The card does not count as unread. The answer does.

## Sidebar Rows

- Rows have no status dots.
- Rows keep the numeric unread badge. Above 99 it shows `99+`. The open conversation has no badge while its page is visible.
- The description line shows the first of these: `Needs your Approval` (orange), `Paused`, or the last message. A message of the User starts with `You:`. An incoming email shows `Email from <name>: <subject>`. Without a message, it shows the description or the members.
- The list does not show the current step or a failed Run yet.
- The time of the last message is on the right, in the timezone of the User: `09:41` today, `Mon` in the six days before, and `8 Dec` for an older day.
- `Recent` has the newest last message first. A conversation without a message uses its creation time.
- The server supplies the data. See [Conversation Summary](cloudflare.md#conversation-summary). The open conversation updates over its socket. For the others, the list refreshes every 15 seconds while the page is visible.

## Check for missed changes

Each Bot, Group, and Channel stores a position in SQLite.
A message change, a Reaction, or a change to work advances the position in the same transaction.
HTTP reads return the position in `x-duckbot-position`. The WebSocket greeting includes `position`.
The client waits for each active read and compares its position with the greeting.
It loads the resource again if the read is older or either position is missing.
The client keeps messages and turns fresh for five minutes. Live events still update the open chat.

## Implementation Notes

A validation test ran on 2026-12-10 on Instabox box `coba`. It used `@tanstack/ai` 1.12.0 and 1.13.1, `@tanstack/ai-client` 1.5.0, `@tanstack/ai-react` 1.4.0, `@shadcn/helpers` 0.3.0, and real shadcn `Message`, `Bubble`, and `Trace` files. Result: `tsc` 0 errors, Vitest 7 of 7 passed.

### Test Helpers

- `@shadcn/helpers/tanstack-ai` 0.3.0 declares peer dependencies on `@tanstack/ai` 0.40. It has zero runtime imports from that package and works on 1.12 and 1.13.
- Use it only for development, demos, and Storybook replay. It must not be a production dependency.
- Allow the peer range with a pnpm override. The `overrides` field with the `:peer` selector needs pnpm 12.28 or later. Older pnpm 12 versions need `peerDependencyRules.allowedVersions`.
- Always pass `threadId` to `useChat`. TanStack AI requires it since 1.0.
- The helper writer does not support approval or interrupt events. For those tests, use a thin local `ConnectConnectionAdapter`.
- Unit tests keep using `fakeText()` from `@tanstack/ai/testing`.

### Approvals and Interrupts

- Server tools without `approvalSchema` emit interrupts with `kind: "server-tool-approval"`. Client tools emit `kind: "tool-approval"`. Server tools with `approvalSchema` emit `kind: "generic"`. The Approval filter must accept all three kinds.
- The Duck Bot WebSocket adapter must pass `runId`, `parentRunId`, and `resume` into the server `chat()` call.
  - Without `runId`, the interrupt becomes `generic` with `canResolve: false`.
  - Without `parentRunId`, resume fails with `InterruptResumeValidationError`.
- A click on `Approve` calls `resolveInterrupt`. The card shows "Approved" only after server `ApprovalStore` confirms the decision.

### Rendering Parts

- `createChatUI` automatic parts look up only `toolsComponents[part.name]`. It has no wildcard, so dynamic tools (MCP and Composio) render nothing.
- Use the `<UI.Message>` render-prop form instead. An unknown tool must fall back to a Trace line.
- The new shadcn `Message` uses `align: "start" | "end"`.
- `Bubble` wraps text in `BubbleContent`.
- TanStack AI text parts use `content`, thinking parts use `type: "thinking"`, and each `tool-call` part joins its `tool-result` part by `toolCallId`.

### Tool State to Trace Status

`TraceLine` status accepts `running`, `error`, and `pending`. No status means done.

| TanStack AI state | `TraceLine` status |
|---|---|
| `awaiting-input`, `input-streaming`, `input-complete` | `running` |
| `approval-requested` | `pending` |
| `approval-responded` | `running` |
| `complete` | none (done) |
| `error`, or a result with `state: "error"` | `error` |
| Result with `outcome: "denied"` | Denied line (not done) |
| Result with `outcome: "cancelled"` | Stopped line (not done) |

A cancelled tool result must never map to "output available".
