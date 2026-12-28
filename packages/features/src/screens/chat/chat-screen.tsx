import {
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
import { ProjectPicker } from "../computer/project-picker";
import { useIsMutating } from "@tanstack/react-query";
import {
  Box,
  ChatDivider,
  duckStateFor,
  ChatMessage,
  ChatMessageFooter,
  ChatTurn,
  Composer,
  ConnectionNotice,
  GenUi,
  splitGenUi,
  escapeMarkdown,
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
  ModelError,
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
import { AppPage } from "../../app/app-page";
import { BotTextWithGenUi, useGenUiFormSubmit } from "./genui-block";
import { useFeaturesConfig } from "../../app/config";
import { NotFoundScreen, useDocumentTitle, useRouteParams } from "../../app/route-frame";
import { useSendWith } from "../../app/send-with";
import { useSession } from "../../app/session";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { appLogo } from "../settings/catalog";
import { CodingRunCard } from "../computer/coding-run-card";
import { useNow } from "../desk/shared";
import { WorkPanel } from "../work/work-panel";
import { activeModel, isWork } from "./active-model";
import { ApprovalBlock, useApprovalActions } from "./approval-block";
import { A4_CHIP_LABELS, useOnboardingItems } from "./onboarding";
import { IncomingEmailCard } from "./email-card";
import { ReportCard } from "./report-card";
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
import { copySelection, messageActions } from "./message-actions";
import { useQuoteDraft } from "./quote-draft";
import { useReactions } from "./reaction-outbox";
import { composerText } from "./composer-text";
import { useSeenMessages } from "../bots/contacts";
import { useBotChat } from "./use-bot-chat";
import { useComposerDraft } from "./use-composer-draft";
import { HandoffDock, useOpenHandoffs } from "../bots/handoff";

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
  const row = session.me?.bots.find((b) => b.slug === bot);
  if (!row) return <NotFoundScreen />;
  return <ChatThread key={bot} bot={bot} botName={row.name} character={row.character ?? "chief-of-staff"} />;
}

function ChatThread({ bot, botName, character }: { bot: string; botName: string; character: DuckCharacter }) {
  useDocumentTitle(botName);
  const session = useSession();
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const { storage } = useFeaturesConfig();
  const chat = useBotChat(bot);
  const reactionsOf = useReactions(bot, botName, chat.status);
  const botId = useBots().data?.find((b) => b.slug === bot)?.id;
  useSeenMessages(
    "bot",
    botId,
    chat.input.messages.map((m) => m.createdAt),
  );
  const platform = usePlatform();
  const settings = useBotSettings(bot);
  const onboarding = useOnboarding();
  const applyOnboarding = useApplyOnboarding();
  const approvals = useApprovalActions(bot);
  const apps = useSuggestions(bot, "@");
  const skills = useSuggestions(bot, "/");
  // Skills and Apps change in Settings while this thread stays mounted: refresh both pickers
  // whenever a mutation settles, so a just-installed Skill shows on the next `/`.
  const mutating = useIsMutating();
  const refetchApps = apps.refetch;
  const refetchSkills = skills.refetch;
  useEffect(() => {
    if (mutating > 0) return;
    void refetchApps();
    void refetchSkills();
  }, [mutating, refetchApps, refetchSkills]);
  const listRef = useRef<MessageListHandle>(null);
  const [view, setView] = useState<MessageListView>({ visibleIds: [], atEnd: true });
  const [editing, setEditing] = useState<{ id: string; text: string; quote?: QuoteData | undefined } | null>(null);
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  const draftKey = `bot.${bot}`;
  const draftStore = useComposerDraft(draftKey);
  const [quote, setQuote] = useQuoteDraft(draftKey);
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
      if (text) leaveOnboarding(() => chat.send({ ...message, text }));
    },
  });
  const [newReply, setNewReply] = useState(false);
  /** Items with open steps after `Show steps`. Only this screen knows it. */
  const [shownSteps, setShownSteps] = useState<ReadonlySet<string>>(new Set());
  const dropRef = useRef<HTMLDivElement>(null);
  const dragCounter = useRef(0);
  const [dragging, setDragging] = useState(false);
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
  const attachRef = useRef(addFiles);
  attachRef.current = addFiles;

  useEffect(() => {
    if ((PLATFORM as string) !== "web") {
      dragCounter.current = 0;
      setDragging(false);
      return;
    }
    const el = dropRef.current;
    if (!el) return;
    const target = el.closest?.("main") ?? el;
    const hasFiles = (e: DragEvent) =>
      Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files"));
    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounter.current += 1;
      setDragging(!locked);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragCounter.current = Math.max(0, dragCounter.current - 1);
      if (dragCounter.current === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounter.current = 0;
      setDragging(false);
      const dropped = Array.from(e.dataTransfer?.files ?? []);
      if (dropped.length > 0) attachRef.current(dropped);
    };
    target.addEventListener("dragenter", onDragEnter);
    target.addEventListener("dragover", onDragOver);
    target.addEventListener("dragleave", onDragLeave);
    target.addEventListener("drop", onDrop);
    return () => {
      target.removeEventListener("dragenter", onDragEnter);
      target.removeEventListener("dragover", onDragOver);
      target.removeEventListener("dragleave", onDragLeave);
      target.removeEventListener("drop", onDrop);
      dragCounter.current = 0;
      setDragging(false);
    };
  }, [locked]);

  const working = chat.active?.status === "working";
  const now = useNow(working ? 1000 : 30_000);
  const sendWith = useSendWith();
  const mode = session.me?.user.advancedMode ? "advanced" : "simple";
  const items = useMemo(() => buildThread({ ...chat.input, mode, now }), [chat.input, mode, now]);

  // "New since you left" (B26): Bot replies that arrived since the thread was last seen at the
  // end. Decided once, on the first load, so replies streaming in now never get the divider.
  const seenKey = `duckbot.seen.${bot}`;
  const [lastSeen] = useState(() => {
    const raw = storage.get(seenKey);
    return raw ? Number(raw) : null;
  });
  const [dividerId, setDividerId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (dividerId !== undefined || chat.loading) return;
    const i = firstNewIndex(items, lastSeen);
    setDividerId(i > 0 ? items[i]!.id : null);
  }, [dividerId, chat.loading, items, lastSeen]);
  useEffect(() => {
    if (view.atEnd && items.length > 0) storage.set(seenKey, String(Date.now()));
  }, [view.atEnd, items.length, storage, seenKey]);

  // Jump Button: a reply arrived while the User reads older messages (B18).
  const lastBotId = [...items].reverse().find((i) => i.kind === "bot")?.id;
  const prevLastBot = useRef(lastBotId);
  useEffect(() => {
    if (lastBotId !== prevLastBot.current && !view.atEnd) setNewReply(true);
    prevLastBot.current = lastBotId;
  }, [lastBotId, view.atEnd]);
  useEffect(() => {
    if (view.atEnd) setNewReply(false);
  }, [view.atEnd]);

  const lastUser = lastUserMessage(items);
  const canRetry = !answersEmail(items);
  const idle = !chat.active;
  const step = onboarding.data?.step;

  const leaveOnboarding = useCallback(
    (then?: () => void) => {
      if (step && step !== "done" && step !== "a2-choose-model" && step !== "a3-enter-key") {
        applyOnboarding.mutate({ action: "skip" }, { onSettled: then });
      } else then?.();
    },
    [applyOnboarding, step],
  );

  const [draft, setDraft] = useState<string | null>(null);
  const [projectPrompt, setProjectPrompt] = useState<{
    text: string;
    quote?: QuoteData | undefined;
    kept?: boolean;
  } | null>(null);
  const composerKey = editing ? `edit-${editing.id}` : draft !== null ? "restored" : "compose";
  const { endUndo } = uploads;
  useEffect(() => endUndo(), [endUndo, composerKey, projectPrompt]);
  /** The text of the project picker for the Composer. The User can remove a file while the picker is open. */
  const promptText = (text: string) => withTokens(keepFileNames(splitFileNames(text), uploads.uploads)).trim();
  const slots = useModelSlots();
  const agent =
    settings.data && slots.data ? interactiveBrain(slots.data, settings.data.brain).agent : settings.data?.brain?.agent;
  const sendText = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    leaveOnboarding(() => chat.send({ text: trimmed }));
  };

  const onSubmit = (message: ComposerSubmit) => {
    if (editing && original) {
      const text = composerText(message.markdown);
      if (text || original.files.length)
        chat.edit(editing.id, withFileNames(splitFileNames(text), original.files), editing.quote);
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
      settings.data?.execution === "desktop" &&
      (/^\/project\s+./i.test(text) ||
        (!settings.data.workingFolder &&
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

  const onboardingItems = useOnboardingItems(onboarding.data, botName, {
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
            onRetry: isLast && idle && !editing ? chat.retry : undefined,
          }
        : undefined;
    const traceDisplay = !item.stepsOnRequest ? "auto" : shownSteps.has(item.id) ? "open" : "hidden";
    return (
      <ChatTurn className={dim ? "opacity-50" : undefined}>
        {item.before.map((s, i) => renderSegment(s, `b${i}`, moreFor(s)))}
        {item.agentTrace ? (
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
        {item.after.map((s, i) => renderSegment(s, `a${i}`, moreFor(s)))}
        {item.problem?.kind === "model-key" ? (
          <ModelError
            onRetry={canRetry ? chat.retry : undefined}
            onUpdateKey={() => setSearch({ settings: "models" })}
          />
        ) : item.problem?.kind === "model" ? (
          <ErrorCard
            title="Couldn't finish"
            description={item.problem.description}
            retryLabel="Model settings"
            onRetry={() => setSearch({ settings: "models" })}
          />
        ) : item.problem?.kind === "failed" ? (
          <ErrorCard
            title="Couldn't finish"
            description="Something went wrong on my side."
            onRetry={isLast && idle ? chat.retry : undefined}
          />
        ) : item.problem?.kind === "failover" ? (
          <ErrorCard
            title="Main model hit a rate limit"
            description="Your backup model is answering instead. Nothing was lost."
            retryLabel="Model settings"
            onRetry={() => setSearch({ settings: "models" })}
          />
        ) : null}
      </ChatTurn>
    );
  };

  const renderItem = (item: ThreadItem, index: number): ReactNode => {
    if (item.kind === "bot")
      return renderBot(item, index === lastBotIndex && canRetry, Boolean(editing) && index > editIndex);
    if (item.kind === "email") return <IncomingEmailCard email={item.email} createdAt={item.createdAt} />;
    const { text, files } = splitChatFiles(item.text);
    const isLast = lastUser?.id === item.id;
    const react = item.pending ? undefined : reactionsOf(item.id, item.reactions);
    const actions = messageActions({
      react: react?.picker,
      onReply: item.pending ? undefined : replyTo({ messageId: item.id, author: "user", text, files }),
      text: text || files.map((f) => f.name).join(", "),
      source: files.some((f) => f.at)
        ? fileNameParts(text, files)
            .map((part) => (typeof part === "string" ? part : escapeMarkdown(part.name)))
            .join("")
        : undefined,
      onlyFiles: !text,
      onEdit:
        isLast && idle && !item.pending && !item.waiting && !uploads.sending
          ? () => {
              draftStore.flush();
              setEditing(editing?.id === item.id ? null : { id: item.id, text: item.text, quote: item.quote });
            }
          : undefined,
    });
    const attachments = <SentFiles bot={bot} files={files} states={item.fileStates} onOpen={setPreview} />;
    const quoted = item.quote && itemOfMessage(items, item.quote.messageId);
    return (
      <ChatTurn>
        {item.quote ? (
          <Quote text={item.quote.text} onSelect={quoted && (() => listRef.current?.scrollToItem(quoted.id))} />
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

  const showIntro = step === "done" && items.length === 0 && !chat.loading;
  const firstName = session.me?.user.name.split(/\s+/)[0] ?? "";
  const introText = `Hi${firstName ? ` ${firstName}` : ""}, I'm your ${botName}. I keep your inbox, calendar and tasks moving.`;
  const reconnecting = useReconnectWarning(chat.status === "reconnecting");
  const docked = pendingApprovals.find(
    (p) =>
      !view.visibleIds.includes(p.itemId) && (platform.kind !== "mobile" || !view.atEnd || view.visibleIds.length > 0),
  );
  // M5: open Handoffs (Pause / Reassign) dock above the Composer when nothing else needs the User.
  const handoffs = useOpenHandoffs(bot);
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
      desktopId={settings.data.desktopId}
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
  ) : handoffs.length > 0 ? (
    <HandoffDock bot={bot} />
  ) : undefined;

  const showQuestion = !priorityDock && Boolean(questionSource);
  const dockedNode =
    priorityDock ??
    (questionSource ? <GenUi key={latest?.id} source={questionSource} onReply={sendText} /> : undefined);
  const listItems: MessageListItem[] = [
    ...onboardingItems,
    ...(showIntro
      ? [
          {
            id: "intro",
            node: (
              <ChatTurn>
                <ChatMessage sender="bot" text={introText} actions={messageActions({ text: introText })} />
                <SuggestionChips suggestions={B1_CHIPS} onPick={sendText} />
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

  // A docked card already says "Needs your Approval"; the Jump Button only flags new replies (B18).
  const jump =
    !view.atEnd && newReply && !dockedNode ? (
      <JumpButton kind="new-reply" onJump={() => listRef.current?.scrollToEnd()} className="mx-auto self-center" />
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
        <Composer
          key={composerKey}
          placeholder={placeholder}
          state={working ? "running" : "idle"}
          sendWith={sendWith}
          onSubmit={onSubmit}
          onStop={chat.stop}
          defaultValue={original ? original.text : (draft ?? draftStore.getCurrent()) || undefined}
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
          mentionItems={[...fileItems, ...appItems]}
          skillItems={skillItems}
          attachments={editing ? undefined : uploads.files}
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
        />
      }
    >
      <Box ref={dropRef} className="relative flex min-h-0 flex-1 flex-col">
        {chat.loadError ? (
          <ErrorCard
            title="Couldn't load this chat"
            description="Check your connection."
            onRetry={chat.refetchAll}
            className="mx-auto mt-6 max-w-chat-column"
          />
        ) : (
          <MessageSelection actions={SELECTION_ACTIONS}>
            <MessageList
              items={listItems}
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
      {preview ? <ChatFilePreview key={preview.id} bot={bot} file={preview} onClose={() => setPreview(null)} /> : null}
    </AppPage>
  );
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
