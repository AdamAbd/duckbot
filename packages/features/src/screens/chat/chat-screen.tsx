import { ScreenView } from "../computer/screen-view";
import {
  useApiClient,
  useApplyOnboarding,
  useBotSettings,
  useBots,
  useModelSlots,
  useNotificationPrompt,
  useOnboarding,
  usePlatform,
  useSuggestions,
} from "@duckbot/data";
import { ChatFilePreview, SentFiles, draftPreview, filePickerItem, type PreviewFile } from "./file-tiles";
import { useChatFiles } from "./use-chat-files";
import {
  resolveAdvancedModel,
  fixedVoices,
  voiceInUse,
  fileNameParts,
  interactiveBrain,
  keepFileNames,
  mustReadApproval,
  quoteOf,
  splitChatFiles,
  type Quote as QuoteData,
  type QuoteSource,
  withFileNames,
} from "@duckbot/domain";
import { agentDesktopOf } from "../computer/computer-name";
import { ProjectPicker } from "../computer/project-picker";
import {
  Box,
  Button,
  Text,
  ChatDivider,
  duckStateFor,
  ChatMessage,
  ChatMessageFooter,
  ChatTurn,
  Composer,
  ConnectionNotice,
  GenUi,
  splitGenUi,
  fileNameToken,
  type FileNameRef,
  splitFileNames,
  DockedApproval,
  ErrorCard,
  FileDropOverlay,
  FieldDescription,
  PLATFORM,
  Quote,
  JumpButton,
  MessageList,
  Spinner,
  SuggestionChips,
  TopBar,
  WorkedTrace,
  toast,
  MessageActions,
  MessageSelection,
  type ComposerSubmit,
  type MessageListHandle,
  type MessageListItem,
  type MessageListView,
  type DuckCharacter,
  type PickerItem,
} from "@duckbot/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CopySetup } from "../bots/copy-setup";
import { AppPage } from "../../app/app-page";
import { BotTextWithGenUi, useGenUiFormSubmit } from "./genui-block";
import { useFeaturesConfig } from "../../app/config";
import { NotFoundScreen, Redirect, useDocumentTitle, useRouteParams } from "../../app/route-frame";
import { useSendWith } from "../../app/send-with";
import { homePath, useSession } from "../../app/session";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { appLogo } from "../settings/catalog";
import { RunOutputDialog } from "../computer/run-output";
import { CodingRunCard } from "../computer/coding-run-card";
import { useNow } from "../desk/shared";
import { WorkPanel } from "../work/work-panel";
import { activeModel, isWork } from "./active-model";
import { ApprovalBlock, useApprovalActions } from "./approval-block";
import { A4_CHIP_LABELS, useOnboardingItems } from "./onboarding";
import { IncomingEmailCard } from "./email-card";
import { ReportCard } from "./report-card";
import { MadePictures } from "./made-pictures";
import { ProblemCard } from "./problem-card";
import { SecretRequestBlock } from "./secret-card";
import {
  answersEmail,
  buildThread,
  dockedDescription,
  firstNewIndex,
  itemOfMessage,
  lastBubble,
  lastUserMessage,
  messageText,
  type BotItem,
  type BotSegment,
  type ThreadItem,
} from "./thread-model";
import { copySelection, messageActions, userMessageText } from "./message-actions";
import { useQuoteDraft } from "./quote-draft";
import { useReactions } from "./reaction-outbox";
import { useSendFirstPrompt } from "./first-prompt";
import { composerText } from "./composer-text";
import { useSeenMessages } from "../bots/contacts";
import type { ReadyMessage } from "./chat-uploads";
import { useBotChat } from "./use-bot-chat";
import { useComposerDraft } from "./use-composer-draft";
import type { LiveCallCloseReason } from "./live-call.types";
import { LiveCall, LiveCallCard } from "./live-call";
import { blockedMicrophone, isRecording, useDictation } from "./use-dictation";
import { useReadAloud, useSpeechPlayer } from "./use-read-aloud";
import { useFileDrop } from "./use-file-drop";
import { HandoffRow } from "../bots/handoff";
import { UnsentMessages, removeRefusedFiles } from "../bots/surface-composer";

/** True once `value` stayed true for `ms` (Connection Notice shows only after a short delay). */
export function useReconnectWarning(value: boolean): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!value) {
      setOn(false);
      return;
    }
    const id = setTimeout(() => setOn(true), 1500);
    return () => clearTimeout(id);
  }, [value]);
  return on;
}

const withoutProject = (text: string) => text.replace(/^\/project\s+/i, "");
/** The Composer shows each File Name as a token. */
const withTokens = (parts: readonly (string | FileNameRef)[]) =>
  parts.map((p) => (typeof p === "string" ? p : fileNameToken(p))).join("");

const SELECTION_ACTIONS = [copySelection];

const B1_CHIPS = ["Triage my inbox", "Plan my week", "Find a time with Sam"] as const;

export function ChatScreen() {
  const { bot = "" } = useRouteParams();
  const session = useSession();
  const { search } = useNavigation();
  const platform = usePlatform();
  const found = session.me?.bots.find((b) => b.slug === bot);
  const [last, setLast] = useState(found);
  if (found && found !== last) setLast(found);
  // The Bot was deleted while its chat was open, here or on another Surface. The Delete Bot dialog closes first:
  // it can still show that the deletion is not complete.
  const gone = !found && last?.slug === bot;
  if (gone && search["delete"] === undefined) return <Redirect to={homePath(session.me)} />;
  const row = found ?? (gone ? last : undefined);
  if (!row) return <NotFoundScreen />;
  if (platform.kind !== "mobile" && search["view"] === "screen") return <ScreenView key={bot} bot={bot} />;
  return <ChatThread key={bot} bot={bot} botName={row.name} character={row.character ?? "chief-of-staff"} />;
}

function ChatThread({ bot, botName, character }: { bot: string; botName: string; character: DuckCharacter }) {
  useDocumentTitle(botName);
  const session = useSession();
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const { storage } = useFeaturesConfig();
  const draftKey = `bot.${bot}`;
  const chat = useBotChat(bot, draftKey);
  const api = useApiClient();
  const reactionsOf = useReactions(bot, botName, chat.status);
  const botId = useBots().data?.find((b) => b.slug === bot)?.id;
  useSeenMessages(
    "bot",
    botId,
    chat.input.messages.map((m) => m.createdAt),
  );
  const platform = usePlatform();
  const settings = useBotSettings(bot);
  const onboardingDone = session.me?.onboardingDone;
  const onboarding = useOnboarding(!onboardingDone);
  const applyOnboarding = useApplyOnboarding();
  const { store } = chat;
  const approvals = useApprovalActions(bot, {
    heard: (id) => (store.getState().approvals[id] ?? "pending") !== "pending",
  });
  const [pickers, setPickers] = useState({ "@": false, "/": false });
  const openPicker = useCallback((trigger: "@" | "/") => {
    setPickers((seen) => (seen[trigger] ? seen : { ...seen, [trigger]: true }));
  }, []);
  const apps = useSuggestions(bot, pickers["@"] ? "@" : null);
  const skills = useSuggestions(bot, pickers["/"] ? "/" : null);
  const listRef = useRef<MessageListHandle>(null);
  const [view, setView] = useState<MessageListView>({ visibleIds: [], atEnd: true });
  const [editing, setEditing] = useState<{
    id: string;
    text: string;
    quote?: QuoteData | undefined;
    /** Changes when the text goes back to the editor. */
    returned?: number;
  } | null>(null);
  const [outputId, setOutputId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  const draftStore = useComposerDraft(draftKey, nav.focused);
  const [quote, setQuote] = useQuoteDraft(draftKey);
  const dictation = useDictation(draftKey, [bot]);
  const [call, setCall] = useState<"joining" | "active" | LiveCallCloseReason | null>(null);
  const player = useSpeechPlayer(draftKey, isRecording(dictation.dictation) || call === "active" || call === "joining");
  const readAloud = useReadAloud(
    draftKey,
    bot,
    [bot],
    chat.load === "ready" ? chat.input.messages.map((m) => m.id) : undefined,
  );
  /** The message in the editor. The Composer shows its File Names as tokens. */
  const original = useMemo(() => {
    if (!editing) return null;
    const { text, files } = splitChatFiles(editing.text);
    return { files, text: withTokens(fileNameParts(text, files)) };
  }, [editing]);
  const uploads = useChatFiles(bot, {
    connected: chat.status !== "reconnecting",
    open: chat.status === "open",
    draftKey,
    onSend: (message) => {
      draftStore.clear();
      setQuote(undefined);
      setDraft(null);
      const text = message.text.trim();
      if (text) send({ ...message, text });
    },
  });
  const [newReply, setNewReply] = useState(false);
  /** Items with open steps after `Show steps`. Only this screen knows it. */
  const [shownSteps, setShownSteps] = useState<ReadonlySet<string>>(new Set());
  const dropRef = useRef<HTMLDivElement>(null);
  const changeQuote = (next: QuoteData | undefined) => {
    uploads.touch();
    setQuote(next);
  };
  const replyTo = (source: QuoteSource) => (words?: string) => {
    if (editing || uploads.sending) {
      toast.error("Couldn't reply", {
        description: editing ? "Send or cancel your edit first." : "Your message waits for its files. Cancel it first.",
      });
      return;
    }
    const next = quoteOf(source, words);
    if (next) changeQuote(next);
  };
  /** The Composer cannot take files during an edit or a wait. */
  const addFiles = (files: File[]) => {
    const reason = editing
      ? "Send or cancel your edit first."
      : uploads.sending
        ? "Your message waits for its files. Cancel it to add more."
        : null;
    if (reason) toast.error("Files weren't added", { description: reason });
    else uploads.attach(files);
  };
  const locked = Boolean(editing) || uploads.sending;
  const dragging = useFileDrop(dropRef, { locked, onDrop: addFiles });

  const working = chat.active?.status === "working";
  const now = useNow(working ? 1000 : 30_000);
  const sendWith = useSendWith();
  const mode = session.me?.user.advancedMode ? "advanced" : "simple";
  const items = useMemo(() => buildThread({ ...chat.input, mode, now }), [chat.input, mode, now]);

  // "New since you left" (B26): Bot replies that arrived since the thread was last seen at the
  // end. Decided once, on the first load, so replies streaming in now never get the divider.
  const seenKey = `duckbot.seen.${session.me?.user.id ?? ""}.${bot}`;
  const [lastSeen] = useState(() => {
    const raw = storage.get(seenKey);
    return raw ? Number(raw) : null;
  });
  const [dividerId, setDividerId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (dividerId !== undefined || chat.load !== "ready") return;
    const i = firstNewIndex(items, lastSeen);
    setDividerId(i > 0 ? items[i]!.id : null);
  }, [dividerId, chat.load, items, lastSeen]);
  useEffect(() => {
    if (!chat.history.detached && view.atEnd && items.length > 0) storage.set(seenKey, String(Date.now()));
  }, [chat.history.detached, view.atEnd, items.length, storage, seenKey]);

  // Jump Button: a reply came, or became longer, while the User reads older messages (B18).
  const newestReply = items.filter((item) => item.kind === "bot").at(-1);
  const replySize = newestReply ? replyLength([newestReply]) : 0;
  const previousReply = useRef(newestReply?.id);
  const prevReplySize = useRef(replySize);
  useEffect(() => {
    if (
      !chat.history.detached &&
      !view.atEnd &&
      (replySize > prevReplySize.current || (newestReply && previousReply.current !== newestReply.id))
    )
      setNewReply(true);
    previousReply.current = newestReply?.id;
    prevReplySize.current = replySize;
  }, [replySize, view.atEnd, newestReply?.id, chat.history.detached]);
  useEffect(() => {
    if (view.atEnd) setNewReply(false);
  }, [view.atEnd]);

  const { history } = chat;
  const jumped = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!history.target) {
      jumped.current = undefined;
      return;
    }
    if (jumped.current === history.target) return;
    const item = itemOfMessage(items, history.target);
    if (!item) return;
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToItem(item.id, true);
      jumped.current = history.target;
    });
    return () => cancelAnimationFrame(frame);
  }, [items, history.target]);
  const lastUser = history.detached ? null : lastUserMessage(items);
  const canRetry = !history.detached && !answersEmail(items);
  const idle = chat.turnsReady && !chat.active;
  const step = onboardingDone ? "done" : onboarding.data?.step;

  const inOnboarding = Boolean(step && step !== "done" && step !== "a2-choose-model" && step !== "a3-enter-key");
  const leaveOnboarding = () => {
    if (inOnboarding) applyOnboarding.mutate({ action: "skip" });
  };
  /** The first message also ends the onboarding, before the server gets the message. */
  const send = (message: ReadyMessage) =>
    chat.send(message, inOnboarding ? () => applyOnboarding.mutateAsync({ action: "skip" }) : undefined);

  /** Retry and Edit delete the old reply, so they must not wait for the connection and go out later. */
  const online = (failure: string) => {
    if (chat.status !== "open") toast.error(failure, { description: "Check your connection and try again." });
    return chat.status === "open";
  };
  const retry = () => {
    if (online("Couldn't try again")) chat.retry();
  };

  const [draft, setDraft] = useState<string | null>(null);
  const [projectPrompt, setProjectPrompt] = useState<{
    text: string;
    quote?: QuoteData | undefined;
    kept?: boolean;
  } | null>(null);
  const composerKey = editing ? `edit-${editing.id}-${editing.returned ?? 0}` : draft !== null ? "restored" : "compose";
  const { endUndo } = uploads;
  useEffect(() => endUndo(), [endUndo, composerKey, projectPrompt]);
  /** The text of the project picker for the Composer. The User can remove a file while the picker is open. */
  const promptText = (text: string) => withTokens(keepFileNames(splitFileNames(text), uploads.uploads)).trim();
  const slots = useModelSlots();
  const live =
    (platform.kind !== "mobile" || platform.prepareLiveCall) && slots.data && settings.data && !settings.data.paused
      ? resolveAdvancedModel(slots.data, settings.data.brain, "realtime")
      : null;
  const voice = live && voiceInUse(fixedVoices(live.model) ?? [], live.voice)?.id;
  // Removing the Model or pausing the Bot ends this attempt permanently.
  if (!voice && call !== null) setCall(null);
  const startCall = () => setCall("joining");
  const closeCall = () => setCall(null);
  const chosen = settings.data && slots.data ? interactiveBrain(slots.data, settings.data.brain) : settings.data?.brain;
  const agent = chosen?.agent;
  /** The Desktop of the Coding Agent and the folder of the Bot there. Null: it runs on a cloud Computer or not at all. */
  const agentDesktop = agentDesktopOf(settings.data, chosen?.agentComputer);
  const sendText = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !chat.turnsReady) return;
    send({ text: trimmed });
  };
  useSendFirstPrompt(
    bot,
    chat.turnsReady && chat.status === "open" && (onboardingDone || !onboarding.isPending),
    sendText,
  );

  const onSubmit = (message: ComposerSubmit) => {
    if (editing && original) {
      const text = composerText(message.markdown);
      const edited = withFileNames(splitFileNames(text), original.files);
      if (!online("Couldn't change your message")) {
        setEditing({ ...editing, text: edited, returned: (editing.returned ?? 0) + 1 });
        return;
      }
      if (text || original.files.length) chat.edit(editing.id, edited, editing.quote);
      setEditing(null);
      return;
    }
    const { kept } = message;
    if (!kept) setDraft(null);
    const text = composerText(message.markdown);
    if (kept) {
      // The text stays in the Composer, also after a reload or on another page.
      draftStore.onChange(message.markdown);
      draftStore.flush();
    }
    if (
      !working &&
      agent &&
      agentDesktop &&
      (/^\/project\s+./i.test(text) ||
        (!agentDesktop.workingFolder &&
          /\b(repo(sitory)?|codebase|pull request|project|proyek|fix (the )?bug|perbaiki bug)\b/i.test(text)))
    ) {
      // As the text, the Quote leaves the Composer, unless the Composer keeps them.
      setProjectPrompt({ text: withoutProject(text), quote, kept });
      if (!kept) setQuote(undefined);
      return;
    }
    // The open picker is for the text that this message has now.
    if (projectPrompt?.kept) setProjectPrompt(null);
    uploads.send({ text, quote, kept });
    if (kept) leaveOnboarding();
  };

  const submitGenUiForm = useGenUiFormSubmit(sendText);

  const onboardingItems = useOnboardingItems(onboardingDone ? undefined : onboarding.data, botName, {
    onChip: (chip) => {
      if (chip === "connect") {
        applyOnboarding.mutate(
          { action: "connect-email-calendar" },
          { onError: () => toast.error("Couldn't start that. Try again.") },
        );
      } else if (chip === "routine") sendText(A4_CHIP_LABELS.routine);
      else leaveOnboarding();
    },
  });

  const pendingApprovals = items.flatMap((item) =>
    item.kind === "bot"
      ? [...item.before, ...item.after]
          .filter((s): s is Extract<BotSegment, { kind: "approval" }> => s.kind === "approval")
          .filter((s) => s.approval.status === "pending" && Date.parse(s.approval.expiresAt) > now)
          .map((s) => ({ approval: s.approval, itemId: item.id }))
      : [],
  );
  useAskNotificationsOnce(platform.kind === "web" ? pendingApprovals.length : 0);

  const latest = items.at(-1);
  const lastSegment = latest?.kind === "bot" ? (latest.after.at(-1) ?? latest.before.at(-1)) : undefined;
  const question =
    idle && !editing && lastSegment?.kind === "text" && !lastSegment.message.streaming
      ? splitGenUi(lastSegment.message.text)
      : null;
  const questionSource =
    question?.closed && /^\s*root\s*=\s*Question\s*\(/.test(question.source ?? "") ? question.source : null;
  /** The question shows above the Composer, so its message has no bubble. */
  const onlyQuestion = (segment: BotSegment) =>
    segment === lastSegment && showQuestion && !question?.before && !question?.after;
  const renderSegment = (
    segment: BotSegment,
    key: string,
    more?: Pick<Parameters<typeof messageActions>[0], "steps" | "onRetry">,
  ): ReactNode => {
    switch (segment.kind) {
      case "text": {
        if (onlyQuestion(segment)) return null;
        const react = segment.react && reactionsOf(segment.react.messageId, segment.react.reactions);
        return (
          <BotTextWithGenUi
            key={key}
            text={
              segment === lastSegment && showQuestion && question
                ? [question.before, question.after].filter(Boolean).join("\n")
                : segment.message.text
            }
            pastTurn={segment !== lastSegment}
            streaming={segment.message.streaming}
            onReply={sendText}
            onSubmitForm={submitGenUiForm}
            reactions={react?.reactions}
            actions={messageActions({
              react: react?.picker,
              onReply: replyTo({
                messageId: segment.messageId,
                author: "bot",
                text: messageText(segment.message.text),
              }),
              text: segment.message.streaming ? undefined : messageText(segment.message.text),
              onReadAloud: segment.message.streaming ? undefined : readAloud(bot, segment.react?.messageId),
              ...more,
            })}
          />
        );
      }
      case "approval":
        return (
          <ApprovalBlock
            key={key}
            bot={bot}
            approval={segment.approval}
            botName={botName}
            busy={approvals.busy[segment.approval.id] ?? null}
            error={approvals.errors[segment.approval.id] ?? null}
            onAnswer={(approved, answer) => approvals.answer(segment.approval.id, approved, answer)}
            now={now}
          />
        );
      case "secret":
        return <SecretRequestBlock key={key} requestId={segment.requestId} />;
      case "report":
        return <ReportCard key={key} reportId={segment.reportId} title={segment.title} url={segment.url} />;
      case "pictures":
        return (
          <MadePictures key={`pictures-${segment.pictures[0]?.id}`} bot={bot} place={bot} pictures={segment.pictures} />
        );
    }
  };

  const toggleSteps = (id: string) =>
    setShownSteps((shown) => {
      const next = new Set(shown);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const renderBot = (item: BotItem, isLast: boolean, dim: boolean) => {
    const texts = [...item.before, ...item.after].filter((s) => s.kind === "text");
    const streaming = texts.some((s) => s.message.streaming);
    const last = lastBubble(item);
    const { stepsOf } = item;
    const moreFor = (s: BotSegment) =>
      s === last && !streaming
        ? {
            steps: stepsOf ? { shown: shownSteps.has(stepsOf), onToggle: () => toggleSteps(stepsOf) } : undefined,
            onRetry: isLast && idle && !editing ? retry : undefined,
          }
        : undefined;
    const traceDisplay = !item.stepsOnRequest ? "auto" : shownSteps.has(item.id) ? "open" : "hidden";
    return (
      <ChatTurn className={dim ? "opacity-50" : undefined}>
        {item.before.map((s, i) => renderSegment(s, `b${i}`, moreFor(s)))}
        {item.handoff ? (
          <HandoffRow bot={bot} handoff={item.handoff} />
        ) : item.agentTrace ? (
          <CodingRunCard
            key={item.agentTrace.run.id}
            bot={bot}
            runId={item.agentTrace.run.id}
            initialRun={item.agentTrace.run}
            steps={item.agentTrace.steps}
            mode={mode}
            traceDisplay={traceDisplay}
            store={chat.store}
          />
        ) : item.trace && traceDisplay !== "hidden" ? (
          <WorkedTrace {...item.trace} mode={mode} defaultOpen={traceDisplay === "open" || undefined} />
        ) : null}
        {item.outputRuns?.map((run) =>
          run.id === item.agentTrace?.run.id ? null : (
            <Box key={run.id} className="flex flex-row flex-wrap items-center gap-2">
              <Text className="min-w-0 text-sm [overflow-wrap:anywhere]">{run.title || run.computerName || "Run"}</Text>
              <Button size="sm" variant="outline" onClick={() => setOutputId(run.id)}>
                See output
              </Button>
            </Box>
          ),
        )}
        {item.after.map((s, i) => renderSegment(s, `a${i}`, moreFor(s)))}
        {item.problem ? (
          <ProblemCard bot={bot} problem={item.problem} onRetry={isLast && idle && !editing ? retry : undefined} />
        ) : null}
      </ChatTurn>
    );
  };

  const renderItem = (item: ThreadItem, index: number): ReactNode => {
    if (item.kind === "bot")
      return renderBot(item, index === lastBotIndex && canRetry, Boolean(editing) && index > editIndex);
    if (item.kind === "email") return <IncomingEmailCard email={item.email} createdAt={item.createdAt} />;
    if (item.call) return <LiveCallCard bot={bot} call={item.call} text={item.text} />;
    const { text, files } = splitChatFiles(item.text);
    const isLast = lastUser?.id === item.id;
    const react = item.pending ? undefined : reactionsOf(item.id, item.reactions);
    const actions = messageActions({
      react: react?.picker,
      onReply: item.pending ? undefined : replyTo({ messageId: item.id, author: "user", text, files }),
      ...userMessageText(text, files),
      onEdit:
        isLast && idle && !item.pending && !item.waiting && !uploads.sending
          ? () => {
              draftStore.flush();
              setEditing(editing?.id === item.id ? null : { id: item.id, text: item.text, quote: item.quote });
            }
          : undefined,
    });
    const attachments = <SentFiles place={bot} files={files} states={item.fileStates} onOpen={setPreview} />;
    const quoted = item.quote && itemOfMessage(items, item.quote.messageId);
    return (
      <ChatTurn>
        {item.quote ? (
          <Quote
            text={item.quote.text}
            onSelect={
              quoted
                ? () => listRef.current?.scrollToItem(quoted.id)
                : history.hasOlder || history.detached
                  ? () => history.open(item.quote!.messageId)
                  : undefined
            }
          />
        ) : null}
        {text ? (
          <>
            {attachments}
            <ChatMessage
              sender="user"
              text={text}
              fileNames={files.map(({ id, name, at = [] }) => ({ id, name, at }))}
              onOpenFile={(id) => setPreview(files.find((f) => f.id === id) ?? null)}
              actions={actions}
              reactions={react?.reactions}
            />
          </>
        ) : (
          <MessageActions sender="user" actions={actions} reactions={react?.reactions} className="self-end">
            {attachments}
          </MessageActions>
        )}
        {item.waiting ? <ChatMessageFooter type="waiting" status="Waiting…" /> : null}
      </ChatTurn>
    );
  };
  const editIndex = editing ? items.findIndex((i) => i.id === editing.id) : -1;
  // Retry repeats the newest message, so an older reply never has it. The Bot can answer with only a reaction.
  const lastBotIndex = items.at(-1)?.kind === "bot" ? items.length - 1 : -1;

  const showIntro = step === "done" && items.length === 0 && chat.load === "ready";
  const firstName = session.me?.user.name.split(/\s+/)[0] ?? "";
  const introText = settings.data?.copy
    ? "Hi! I’m " + botName + ". What would you like to work on?"
    : `Hi${firstName ? ` ${firstName}` : ""}, I'm your ${botName}. I keep your inbox, calendar and tasks moving.`;
  const reconnecting = useReconnectWarning(chat.status === "reconnecting");
  const docked = pendingApprovals.find(
    (p) =>
      !view.visibleIds.includes(p.itemId) && (platform.kind !== "mobile" || !view.atEnd || view.visibleIds.length > 0),
  );
  const priorityDock = reconnecting ? (
    <ConnectionNotice />
  ) : docked ? (
    <DockedApproval
      meta={`${pendingApprovals.indexOf(docked) + 1} of ${pendingApprovals.length}`}
      title={docked.approval.summary}
      description={dockedDescription(docked.approval)}
      status={approvals.busy[docked.approval.id] ?? "pending"}
      error={approvals.errors[docked.approval.id] ?? undefined}
      onShow={() => listRef.current?.scrollToItem(docked.itemId)}
      // The dock does not show the values of this Approval: the User answers on the card.
      {...(mustReadApproval(docked.approval.toolName)
        ? {}
        : { onApprove: () => approvals.answer(docked.approval.id, true) })}
      onDeny={() => approvals.answer(docked.approval.id, false)}
    />
  ) : projectPrompt && settings.data && agent ? (
    <ProjectPicker
      bot={bot}
      desktopId={agentDesktop?.desktopId}
      slotDesktop={!!chosen?.agentComputer}
      codex={agent === "codex"}
      onCancel={() => {
        if (!projectPrompt.kept) {
          const text = promptText(projectPrompt.text);
          draftStore.onChange(text);
          setDraft(text);
          if (!quote) setQuote(projectPrompt.quote);
        }
        setProjectPrompt(null);
      }}
      onSend={(project) => {
        setProjectPrompt(null);
        const current = draftStore.getCurrent();
        if (projectPrompt.kept) {
          // The User can change the text while the picker is open.
          uploads.send({ text: withoutProject(composerText(current)), project, quote, kept: true });
          return;
        }
        const { text } = projectPrompt;
        if (uploads.uploads.every((u) => u.status === "ready")) {
          uploads.send({ text, project, quote: projectPrompt.quote });
          // The Composer can have a Quote for the next message.
          if (quote) setQuote(quote);
          return;
        }
        // The User added files after Send: the text goes back to the Composer, and waits with them.
        const draftText = [promptText(text), current].filter(Boolean).join("\n\n");
        draftStore.onChange(draftText);
        draftStore.flush();
        setDraft(draftText);
        const both = quote ?? projectPrompt.quote;
        setQuote(both);
        // With new text in the Composer, the User selects Send again.
        if (!current) uploads.send({ text, project, quote: both, kept: true });
      }}
    />
  ) : undefined;

  const showQuestion = !priorityDock && Boolean(questionSource);
  const topDock =
    priorityDock ??
    (questionSource ? <GenUi key={latest?.id} source={questionSource} onReply={sendText} /> : undefined);
  const dockedNode =
    chat.failed.length > 0 || player ? (
      <Box className="flex w-full flex-col gap-2">
        {chat.failed.length > 0 ? (
          <UnsentMessages
            items={chat.failed}
            onRetry={(item) => chat.turnsReady && chat.resend(item.key)}
            onDiscard={(item) => {
              chat.discard(item.key);
              removeRefusedFiles(api, bot, item);
            }}
          />
        ) : null}
        {topDock}
        {player}
      </Box>
    ) : (
      topDock
    );
  const listItems: MessageListItem[] = [
    ...(history.paged && !history.hasOlder
      ? [
          {
            id: "history-start",
            node: <Text className="text-center text-xs text-muted-foreground">Start of chat</Text>,
          },
        ]
      : []),
    ...onboardingItems,
    ...(showIntro
      ? [
          {
            id: "intro",
            node: (
              <ChatTurn>
                <ChatMessage sender="bot" actions={messageActions({ text: introText })}>
                  <Text className="text-sm [overflow-wrap:anywhere]">{introText}</Text>
                </ChatMessage>
                {settings.data?.copy ? (
                  <Box className="w-full pt-3">
                    <CopySetup bot={bot} settings={settings.data} />
                  </Box>
                ) : (
                  <SuggestionChips suggestions={B1_CHIPS} onPick={sendText} />
                )}
              </ChatTurn>
            ),
          },
        ]
      : []),
    ...items.flatMap((item, i) => {
      const out: MessageListItem[] = [];
      if (dividerId && item.id === dividerId) out.push({ id: "new-since", node: <ChatDivider kind="new" /> });
      out.push({
        id: item.id,
        node: renderItem(item, i),
      });
      return out;
    }),
    ...(editing
      ? [{ id: "edit-note", node: <FieldDescription>Sending will replace this reply.</FieldDescription> }]
      : []),
  ];

  // The docked Approval has its own button to the newest work.
  const jump =
    history.detached || (history.paged && !view.atEnd && !newReply && !docked) ? (
      <JumpButton
        label="Return to latest"
        className="mx-auto self-center"
        onJump={() => {
          history.open(undefined);
          if (nav.search["message"] || nav.search["messageId"]) setSearch({ message: undefined, messageId: undefined });
          requestAnimationFrame(() => listRef.current?.scrollToEnd());
        }}
      />
    ) : !view.atEnd && newReply && !docked ? (
      <JumpButton onJump={() => listRef.current?.scrollToEnd()} className="mx-auto self-center" />
    ) : undefined;

  const fileItems = (original?.files ?? uploads.uploads.map(draftPreview)).map(filePickerItem);
  const appItems: PickerItem[] = (apps.data ?? []).map((s) =>
    s.kind === "bot"
      ? {
          id: s.id,
          label: s.label,
          description: s.description,
          group: "Bots",
          character: s.character ?? "research-bot",
        }
      : {
          id: s.id,
          label: s.label,
          description: s.description || (s.available ? "" : "Not connected"),
          group: "Apps",
          ...(appLogo(s.id) ? { logo: appLogo(s.id)! } : {}),
        },
  );
  const skillItems: PickerItem[] = (skills.data ?? []).map((s) => ({
    id: s.id,
    label: s.label,
    description: s.description,
    group: "Skills",
  }));

  const placeholder = editing ? "Edit your message" : working ? "Add to this while it works" : `Message ${botName}`;

  const workOpen = nav.search["panel"] === "work";
  const workPanel = workOpen ? (
    <WorkPanel bot={bot} botName={botName} character={character} store={chat.store} />
  ) : null;
  const web = (PLATFORM as string) === "web";

  return (
    <AppPage
      active="chats"
      // On mobile, Work is a drawer. A right panel covers the full screen there.
      rightPanel={web ? workPanel : null}
      topBar={
        <TopBar
          identity={{
            name: botName,
            characters: [character],
            ...activeModel(slots.data, settings.data?.brain, chat.input.turns),
            // M8 animated duckvatar: thinking, working (a step runs), or waiting (Approval).
            state: duckStateFor({
              status: chat.active?.status ?? null,
              step: chat.active && "steps" in chat.active && chat.active.steps.some(isWork) ? "step" : null,
            }),
            onSelect: () => setSearch({ panel: "profile", view: undefined }),
          }}
          onBack={() => nav.navigate("/chat")}
          onWork={() => setSearch({ panel: workOpen ? undefined : "work", view: undefined })}
          workOpen={workOpen}
          onMore={() => setSearch({ panel: "profile", view: undefined })}
        />
      }
      composer={
        <>
          {voice && (call === "joining" || call === "active") ? (
            <LiveCall
              bot={bot}
              name={botName}
              character={character}
              voice={voice}
              renderApproval={(id) => {
                const card = pendingApprovals.find(({ approval }) => approval.id === id);
                return card
                  ? {
                      card: renderSegment({ kind: "approval", approval: card.approval }, id),
                      inView: view.visibleIds.includes(card.itemId),
                    }
                  : null;
              }}
              onConnected={() => setCall("active")}
              onClose={(reason) => setCall(reason ?? null)}
            />
          ) : null}
          {call === "active" && voice ? null : (
            <Composer
              key={editing ? composerKey : `${composerKey}-${draftStore.revision}`}
              placeholder={placeholder}
              state={working ? "running" : "idle"}
              sendDisabled={!chat.turnsReady}
              sendWith={sendWith}
              onSubmit={onSubmit}
              onStop={chat.stop}
              defaultValue={original ? original.text : draftStore.getCurrent() || undefined}
              sending={uploads.sending ? { progress: uploads.progress } : undefined}
              onCancelSend={uploads.cancel}
              clearKey={editing ? undefined : uploads.clears}
              onChange={
                editing
                  ? undefined
                  : (value) => {
                      uploads.touch();
                      draftStore.onChange(value);
                    }
              }
              autoFocus={Boolean(editing)}
              onPickerOpen={openPicker}
              mentionItems={[...fileItems, ...appItems]}
              skillItems={skillItems}
              attachments={editing ? undefined : uploads.files}
              showKeyboard={platform.showKeyboard}
              quote={editing ? editing.quote : quote}
              onRemoveQuote={() => (editing ? setEditing({ ...editing, quote: undefined }) : changeQuote(undefined))}
              onAttach={addFiles}
              attachOff={Boolean(editing)}
              onOpenAttachment={(id) => {
                const upload = uploads.uploads.find((u) => u.id === id);
                if (upload) setPreview(draftPreview(upload));
              }}
              onAttachPress={editing ? undefined : uploads.pick}
              onRetryAttachment={uploads.retry}
              onRemoveAttachment={(id) =>
                uploads.remove(
                  id,
                  [projectPrompt?.text ?? "", draftStore.getCurrent()]
                    .flatMap(splitFileNames)
                    .some((part) => typeof part !== "string" && part.id === id),
                )
              }
              onEditLast={
                idle && lastUser && !uploads.sending
                  ? () => {
                      draftStore.flush();
                      setEditing({ id: lastUser.id, text: lastUser.text, quote: lastUser.quote });
                    }
                  : undefined
              }
              docked={dockedNode}
              {...dictation}
              onCall={idle && voice && !editing && !dictation.dictation && !call ? startCall : undefined}
              dictation={
                dictation.dictation ??
                (call === "blocked"
                  ? blockedMicrophone(platform.openMicrophoneSettings, platform.kind === "mobile", closeCall, startCall)
                  : call === "failed" || call === "ended" || call === "interrupted"
                    ? {
                        state: "line",
                        icon: "alert",
                        text:
                          call === "interrupted"
                            ? "The call stopped when the app or audio changed."
                            : call === "ended"
                              ? "The call ended."
                              : "Can’t start the call.",
                        onCancel: closeCall,
                      }
                    : undefined)
              }
              onMic={uploads.sending || editing ? undefined : dictation.onMic}
              // The words are for the draft. They wait until the edit ends.
              addText={editing ? undefined : dictation.addText}
            />
          )}
        </>
      }
    >
      <Box ref={dropRef} className="relative flex min-h-0 flex-1 flex-col">
        {chat.load === "ready" && chat.refreshFailed && chat.status === "open" ? (
          <Box role="alert" className="mx-auto w-full max-w-chat-column px-4 pt-4">
            <ErrorCard
              title="Couldn't load new messages"
              description="Check your connection."
              onRetry={chat.refetchAll}
            />
          </Box>
        ) : null}
        {chat.load === "ready" && chat.turnsFailed && !chat.refreshFailed ? (
          <Box role="alert" className="flex flex-row items-center justify-center gap-2">
            <FieldDescription>Couldn’t load turn details.</FieldDescription>
            <Button size="sm" variant="ghost" onClick={chat.retryTurns}>
              Try again
            </Button>
          </Box>
        ) : null}
        {history.failed ? (
          <Box className="mx-auto w-full max-w-chat-column px-4" role="alert">
            <ErrorCard title="Couldn't load messages" description="Check your connection." onRetry={history.retry} />
          </Box>
        ) : history.loading ? (
          // Above the list, not in it: the message that the User reads does not move.
          <Box
            role="status"
            aria-label="Loading messages"
            className="absolute inset-x-0 top-2 z-10 flex flex-row justify-center"
          >
            <Spinner />
          </Box>
        ) : null}
        {chat.load === "failed" ? (
          <Box role="alert" className="mx-auto mt-6 w-full max-w-chat-column px-4">
            <ErrorCard title="Couldn't load this chat" description="Check your connection." onRetry={chat.refetchAll} />
          </Box>
        ) : chat.load === "loading" && listItems.length === 0 ? (
          <Box className="flex flex-1 items-center justify-center">
            <Spinner />
          </Box>
        ) : (
          <MessageSelection actions={SELECTION_ACTIONS}>
            <MessageList
              key={history.detached ? history.target : "latest"}
              startAt={history.detached ? "start" : "end"}
              items={listItems}
              onStartReached={history.hasOlder && !history.failed ? history.older : undefined}
              onEndReached={history.detached && !history.failed ? history.newer : undefined}
              waitingForDetails={!chat.turnsReady}
              label={botName}
              footer={jump}
              hideScrollButton
              onViewChange={setView}
              handleRef={listRef}
            />
          </MessageSelection>
        )}
      </Box>
      {web ? null : workPanel}
      {dragging ? <FileDropOverlay /> : null}
      {outputId ? (
        <RunOutputDialog bot={bot} runId={outputId} store={chat.store} onClose={() => setOutputId(null)} />
      ) : null}
      {preview ? (
        <ChatFilePreview key={preview.id} place={bot} file={preview} onClose={() => setPreview(null)} />
      ) : null}
    </AppPage>
  );
}

/** Length of all replies: it becomes larger when the Bot writes. An Approval has its own docked card. */
function replyLength(items: readonly ThreadItem[]): number {
  return items
    .flatMap((i) => (i.kind === "bot" ? [...i.before, ...i.after] : []))
    .reduce((sum, s) => sum + (s.kind === "text" ? s.message.text.length : s.kind === "approval" ? 0 : 1), 0);
}

/**
 * Web only: ask for browser notification permission once, when the first Approval needs the User
 * (never at sign-up). The browser draws its own prompt. Desktop and mobile use native notifications.
 */
function useAskNotificationsOnce(needsYouCount: number) {
  const prompt = useNotificationPrompt(needsYouCount);
  const asked = useRef(false);
  useEffect(() => {
    if (!prompt.shouldAsk || asked.current) return;
    asked.current = true;
    void prompt.allow();
  }, [prompt]);
}
