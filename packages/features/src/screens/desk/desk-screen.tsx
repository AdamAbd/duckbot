import {
  ApiError,
  useApprovals,
  useBots,
  useDesk,
  useDismissDeskItem,
  useMemoryChangelog,
  useNotificationPrompt,
  useResolveMissedRun,
  useResolveProposal,
  useUndoMemoryChange,
} from "@duckbot/data";
import {
  effectiveApprovalStatus,
  routineCard,
  type Bot,
  DeskItemType,
  type DeskItem,
  type MemoryChangelogEntry,
} from "@duckbot/domain";
import {
  Box,
  Button,
  DeskCard,
  DeskCardHeader,
  DreamingDiffCard,
  DuckAvatar,
  Empty,
  FilterMenu,
  GroupHeader,
  Icon,
  InlineEmpty,
  PageContent,
  PageTarget,
  Spinner,
  TopBar,
  type ActionProps,
  type DeskCardProps,
  type DreamingChange,
} from "@duckbot/ui";
import { CircleAlert, Inbox, ListFilter, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AppPage } from "../../app/app-page";
import { useDocumentTitle } from "../../app/route-frame";
import { ApprovalBlock, useApprovalActions } from "../chat/approval-block";
import { approvalDescription, approvalResult, approvalRows, emailPreview } from "../chat/thread-model";
import { SecretRequestBlock } from "../chat/secret-card";
import { deskFilterOf, useRememberDeskFilter } from "./desk-filter";
import { LoadFailure, Loaded } from "./load-failure";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { answerError, characterOf, dayKey, hm, shortDay, useBotIndex, useTimezone } from "./shared";

/**
 * `/desk` (lane D): `Needs you` and `Done while you were away`, Bot and Type filters
 * (`?bot=&type=`) in one menu in the Top Bar. Every card comes from the server Desk store. It looks for changes each 10 seconds.
 * Approve or Deny runs exactly the one action of that Approval (the server ApprovalStore decides).
 */

/** The order of the menu: first what needs the User, then results. */
const TYPE_LABELS: Record<DeskItemType, string> = {
  approval: "Approvals",
  "secret-request": "Keys",
  "missed-run": "Missed runs",
  "profile-proposal": "Profile",
  "usage-warning": "Usage",
  routine: "Routines",
  "channel-reply": "Channel replies",
  dreaming: "Dreaming",
};
const TYPE_OPTIONS = [
  { value: "all", label: "All types" },
  ...Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
];

export function DeskScreen() {
  useDocumentTitle("Desk");
  useRememberDeskFilter();
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const bots = useBotIndex();
  const filter = deskFilterOf(nav.search);
  const { bot: botSlug, type } = filter;
  const filterBot = botSlug ? bots.bySlug.get(botSlug) : undefined;
  const desk = useDesk(filter, { live: true });
  const needsYou = desk.data?.needsYou ?? [];
  const done = desk.data?.doneWhileAway ?? [];
  const empty = needsYou.length === 0 && done.length === 0;
  // The Bot of the filter does not exist now, for example after `Delete Bot`: it has no items.
  const noBot = Boolean(botSlug) && desk.error instanceof ApiError && desk.error.status === 404;
  const failed = !noBot && (desk.isError || desk.isPaused);
  useAskNotificationsOnce(needsYou.length);

  const renderItem = (item: DeskItem) => {
    const card = <DeskItemCard key={item.id} item={item} bot={bots.byId.get(item.botId)} />;
    // A Task links to its Approval by the id of the Approval.
    const target = item.id === nav.search.item || item.refId === nav.search.item;
    return target ? <PageTarget key={item.id}>{card}</PageTarget> : card;
  };

  const setFilter = (key: "bot" | "type") => (value: string) =>
    setSearch({ item: undefined, [key]: value === "all" ? undefined : value });
  const failure = (
    <LoadFailure
      subject="Desk"
      description="Check your connection, then try again."
      icon={<Icon as={CircleAlert} />}
      onRetry={() => desk.refetch()}
    />
  );

  return (
    <AppPage
      active="desk"
      topBar={
        <TopBar
          title="Desk"
          actions={
            <FilterMenu
              label="Filter Desk"
              groups={[
                {
                  label: "Bot",
                  value: botSlug ?? "all",
                  onValueChange: setFilter("bot"),
                  options: [
                    { value: "all", label: "All bots" },
                    ...bots.list.map((b) => ({ value: b.slug, label: b.name, character: characterOf(b) })),
                  ],
                },
                { label: "Type", value: type ?? "all", onValueChange: setFilter("type"), options: TYPE_OPTIONS },
              ]}
            />
          }
        />
      }
    >
      <PageContent>
        {botSlug || type ? (
          <Box className="flex flex-row flex-wrap gap-2">
            {botSlug ? (
              <FilterPill name={filterBot?.name ?? botSlug} bot={filterBot} onRemove={() => setFilter("bot")("all")} />
            ) : null}
            {type ? <FilterPill name={TYPE_LABELS[type]} onRemove={() => setFilter("type")("all")} /> : null}
          </Box>
        ) : null}
        {failed ? failure : null}
        {desk.isLoading ? (
          <Empty>
            <Spinner />
          </Empty>
        ) : empty || noBot ? (
          failed ? null : botSlug || type ? (
            <InlineEmpty
              tile
              icon={<Icon as={ListFilter} />}
              title="Nothing matches this filter"
              description="Other items can still wait on Desk."
            >
              <Button variant="outline" onClick={() => setSearch({ item: undefined, bot: undefined, type: undefined })}>
                Clear filters
              </Button>
            </InlineEmpty>
          ) : (
            <InlineEmpty
              tile
              icon={<Icon as={Inbox} />}
              title="All caught up"
              description="Your Bots post here when they finish something or need you."
            />
          )
        ) : type === "dreaming" ? (
          <DreamingFeed items={done} bots={bots.byId} />
        ) : (
          <Box className="flex flex-col gap-6">
            {needsYou.length > 0 ? (
              <Box className="flex flex-col gap-3">
                <GroupHeader size="lg" label="Needs you" count={needsYou.length} />
                {needsYou.map(renderItem)}
              </Box>
            ) : null}
            {done.length > 0 ? (
              <Box className="flex flex-col gap-3">
                <GroupHeader size="lg" label="Done while you were away" />
                {done.map(renderItem)}
              </Box>
            ) : null}
          </Box>
        )}
      </PageContent>
    </AppPage>
  );
}

/** An active filter. A Bot that does not exist shows its slug, so the User can always remove it. */
function FilterPill({ name, bot, onRemove }: { name: string; bot?: Bot | undefined; onRemove: () => void }) {
  return (
    <Button variant="outline" aria-label={`Remove filter: ${name}`} onClick={onRemove}>
      {bot ? <DuckAvatar character={characterOf(bot)} size={16} /> : null}
      {name}
      <Icon as={X} />
    </Button>
  );
}

/**
 * D7: ask for browser notification permission once, the first time a Bot needs the User (never at
 * sign-up). The browser draws its own prompt. Desktop and mobile skip this (native notifications).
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

/**
 * An Approval on Desk. The Desk item only says that it exists: the request, its status, and its
 * result come from the `ApprovalStore`, with the same rows and texts as in chat.
 */
function DeskApproval({
  item,
  bot,
  gotIt,
  gotItError,
}: {
  item: DeskItem;
  bot: Bot;
  gotIt: ActionProps;
  gotItError: { error?: string };
}) {
  const nav = useNavigation();
  const tz = useTimezone();
  const list = useApprovals(bot.slug);
  const actions = useApprovalActions(bot.slug, { inline: true });
  const now = useNowAt(list.data?.find((a) => a.id === item.refId)?.expiresAt);
  const approval = list.data?.find((a) => a.id === item.refId);
  const status = approval && effectiveApprovalStatus(approval, new Date(now));
  // Desk knows the answer first: the Approvals here are from before it, or this item is new.
  const { refetch } = list;
  const needsRefetch = list.isSuccess && (item.state === "open" ? !approval : status === "pending");
  useEffect(() => {
    if (needsRefetch) void refetch();
  }, [needsRefetch, refetch]);

  const source = item.meta.source ?? "Inbox";
  const common = { bot: bot.name, character: characterOf(bot), title: approval?.summary || item.title };
  if (item.state !== "open" || (status && status !== "pending")) {
    const expired = status === "expired" || item.state === "expired";
    return (
      <DeskCard
        {...common}
        kind={expired ? "expired" : "done"}
        source={`${source} · ${expired ? "Expired " : ""}${hm(item.updatedAt, tz)}`}
        {...(approval && status && status !== "pending" ? { body: approvalResult({ ...approval, status }) } : {})}
        {...gotItError}
        secondaryAction={gotIt}
        primaryAction={{ label: "Open chat", onAction: () => nav.navigate(`/chat/${bot.slug}`) }}
      />
    );
  }
  if (list.isPending || (needsRefetch && list.isFetching)) return <Spinner />;
  if (!approval) return <LoadFailure subject="the Approval" onRetry={() => list.refetch()} />;
  const busy = actions.busy[approval.id] ?? null;
  const error = actions.errors[approval.id] ?? null;
  const waiting = `${source} · Waiting since ${hm(item.meta.waitingSince ?? item.createdAt, tz)}`;
  const answer = (approved: boolean, values?: Parameters<typeof actions.answer>[2]) =>
    actions.answer(approval.id, approved, values);
  // An email can change before `Send`, and a new Routine has times to select: both keep the chat card.
  if (emailPreview(approval) || routineCard(approval))
    return (
      <ApprovalBlock
        bot={bot.slug}
        approval={approval}
        botName={bot.name}
        busy={busy}
        error={error}
        meta={<DeskCardHeader bot={common.bot} character={common.character} source={waiting} />}
        now={now}
        onAnswer={answer}
      />
    );
  return (
    <DeskCard
      {...common}
      kind="needs-you"
      source={waiting}
      body={approvalDescription(bot.name, approval)}
      details={approvalRows(approval)}
      {...(error ? { error } : {})}
      primaryAction={{
        label: "Approve",
        disabled: busy !== null,
        loading: busy === "approving",
        loadingLabel: "Approving…",
        onAction: () => answer(true),
      }}
      secondaryAction={{
        label: "Deny",
        disabled: busy !== null,
        loading: busy === "denying",
        loadingLabel: "Denying…",
        onAction: () => answer(false),
      }}
    />
  );
}

/** The current time, updated when `at` passes, so an expired Approval loses its buttons. */
function useNowAt(at: string | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const wait = at ? Date.parse(at) - Date.now() : -1;
    if (wait < 0) return;
    const timer = setTimeout(() => setNow(Date.now()), wait + 50);
    return () => clearTimeout(timer);
  }, [at]);
  return now;
}

function DeskItemCard({ item, bot }: { item: DeskItem; bot: Bot | undefined }) {
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const tz = useTimezone();
  const dismiss = useDismissDeskItem();
  const missed = useResolveMissedRun();
  const proposal = useResolveProposal(bot?.slug ?? "");
  const slug = bot?.slug ?? "";
  const open = item.state === "open";
  const at = hm(item.updatedAt, tz);
  const busy = dismiss.isPending || missed.isPending || proposal.isPending;
  const failure = dismiss.error
    ? answerError(dismiss.error, "Couldn't close this item. Try again.")
    : missed.error
      ? answerError(
          missed.error,
          missed.variables?.action === "run"
            ? "Couldn't start the Run. Try again."
            : "Couldn't skip this Run. Try again.",
        )
      : proposal.error
        ? answerError(proposal.error, "Couldn't send your answer. Try again.")
        : undefined;
  const failed = failure ? { error: failure } : {};
  const common = {
    ...failed,
    bot: bot?.name ?? "Your Bot",
    character: characterOf(bot),
    title: item.title,
    ...(item.body ? { body: item.body } : {}),
  };
  const openChat = { label: "Open chat", onAction: () => nav.navigate(`/chat/${slug}`), disabled: !slug };
  const gotIt = {
    label: "Got it",
    onAction: () => dismiss.mutate(item.id),
    disabled: busy,
    loading: dismiss.isPending,
    loadingLabel: "Closing…",
  };
  let props: DeskCardProps;

  switch (item.type) {
    case "approval":
      return bot ? <DeskApproval item={item} bot={bot} gotIt={gotIt} gotItError={failed} /> : <Spinner />;
    case "secret-request":
      if (open)
        return (
          <Box className="flex flex-col gap-3">
            <SecretRequestBlock
              poll
              requestId={item.refId}
              meta={
                <DeskCardHeader
                  bot={common.bot}
                  character={common.character}
                  source={`Key · Waiting since ${hm(item.createdAt, tz)}`}
                />
              }
              description={`${common.bot} asked for it. Saved to your Vault. Chat, Memory and logs never see the value.`}
            />
          </Box>
        );
      props = {
        ...common,
        kind: "done",
        source: `Key · ${at}`,
        secondaryAction: gotIt,
        primaryAction: openChat,
      };
      break;
    case "missed-run":
      props = open
        ? {
            ...common,
            kind: "needs-you",
            source: `${item.meta.source ?? "Routine"} · Missed`,
            secondaryAction: {
              label: "Skip",
              disabled: busy,
              loading: missed.isPending && missed.variables.action === "skip",
              loadingLabel: "Skipping…",
              onAction: () => missed.mutate({ bot: slug, id: item.refId, action: "skip" }),
            },
            primaryAction: {
              label: "Run now",
              disabled: busy,
              loading: missed.isPending && missed.variables.action === "run",
              loadingLabel: "Starting…",
              onAction: () => missed.mutate({ bot: slug, id: item.refId, action: "run" }),
            },
          }
        : {
            ...common,
            kind: "done",
            source: `${item.meta.source ?? "Routine"} · ${at}`,
            secondaryAction: gotIt,
            primaryAction: openChat,
          };
      break;
    case "profile-proposal":
      props = open
        ? {
            ...common,
            kind: "proposal",
            source: `${item.meta.source ?? "Dreaming"} · ${hm(item.createdAt, tz)}`,
            ...(item.meta.field ? { field: item.meta.field } : {}),
            change: { from: item.meta.from || "None", to: item.meta.to || "None" },
            secondaryAction: {
              label: "Deny",
              disabled: busy,
              loading: proposal.isPending && !proposal.variables.approved,
              loadingLabel: "Denying…",
              onAction: () => proposal.mutate({ id: item.refId, approved: false }),
            },
            primaryAction: {
              label: "Approve",
              disabled: busy,
              loading: proposal.isPending && proposal.variables.approved,
              loadingLabel: "Approving…",
              onAction: () => proposal.mutate({ id: item.refId, approved: true }),
            },
          }
        : {
            ...common,
            kind: "done",
            source: `${item.meta.source ?? "Dreaming"} · ${at}`,
            secondaryAction: gotIt,
            primaryAction: openChat,
          };
      break;
    case "usage-warning":
      props = {
        ...common,
        kind: "usage",
        source: `Usage · Checked ${hm(item.meta.checkedAt ?? item.updatedAt, tz)}`,
        secondaryAction: gotIt,
        primaryAction:
          item.meta.source === "coding-agent"
            ? {
                label: "View usage",
                onAction: () => nav.navigate({ pathname: "/desk", search: { ...nav.search, settings: "usage" } }),
              }
            : {
                label: "Change limit",
                disabled: !slug,
                onAction: () => nav.navigate({ pathname: `/chat/${slug}`, search: { panel: "policy", view: "runs" } }),
              },
      };
      break;
    case "dreaming":
      props = {
        ...common,
        kind: "done",
        source: `${item.meta.source ?? "Dreaming"} · ${at}`,
        secondaryAction: gotIt,
        primaryAction: {
          label: "See changes",
          onAction: () => setSearch({ item: undefined, type: "dreaming" }),
        },
      };
      break;
    case "channel-reply":
      // M6 (I6): new Bot replies in a Channel Thread. `Open chat` opens the Thread Panel.
      props = {
        ...common,
        kind: "done",
        source: `${item.meta.source ?? "Channel"} · ${at}`,
        secondaryAction: gotIt,
        primaryAction: {
          label: "Open chat",
          disabled: !item.meta.channel,
          onAction: () =>
            nav.navigate({
              pathname: `/channels/${item.meta.channel}`,
              search: item.meta.threadId ? { thread: item.meta.threadId } : {},
            }),
        },
      };
      break;
    default:
      props = {
        ...common,
        kind: "done",
        source: `${item.meta.source ?? "Routine"} · ${at}`,
        secondaryAction: gotIt,
        primaryAction: openChat,
      };
  }
  return <DeskCard {...props} />;
}

// ----------------------------------------------------------- D4 Dreaming

function toChange(c: MemoryChangelogEntry): DreamingChange {
  return {
    id: c.id,
    kind: c.op === "add" ? "added" : c.op === "update" ? "updated" : "removed",
    text: c.after ?? c.before ?? "",
  };
}

function DreamingFeed({ items, bots }: { items: DeskItem[]; bots: Map<string, Bot> }) {
  const tz = useTimezone();
  const today = dayKey(new Date(), tz);
  return (
    <Box className="flex flex-col gap-6">
      {items.map((item) => {
        const day = dayKey(item.createdAt, tz);
        const label = day === today ? "Last night" : shortDay(day);
        return (
          <Box key={item.id} className="flex flex-col gap-3">
            <GroupHeader size="lg" label={label} meta="Dreaming" />
            <DreamingRun bot={bots.get(item.botId)} runId={item.meta.runId ?? item.refId} />
          </Box>
        );
      })}
    </Box>
  );
}

function DreamingRun({ bot, runId }: { bot: Bot | undefined; runId: string }) {
  const bots = useBots();
  return bot ? (
    <DreamingChanges slug={bot.slug} runId={runId} />
  ) : bots.isError || bots.isPaused ? (
    <LoadFailure subject="these changes" onRetry={() => bots.refetch()} />
  ) : (
    <Spinner />
  );
}

function DreamingChanges({ slug, runId }: { slug: string; runId: string }) {
  const changes = useMemoryChangelog(slug, runId);
  const undo = useUndoMemoryChange(slug);
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const open = (changes.data ?? []).filter((c) => c.undoneAt === null);
  const failed = changes.isError || changes.isPaused;
  return (
    <Loaded queries={[changes]} subject="these changes">
      {failed && open.length === 0 ? null : (
        <DreamingDiffCard
          title="Memory updated overnight"
          count={open.length}
          changes={open.map(toChange)}
          error={error}
          pendingIds={pending}
          onUndo={(id) => {
            setError(undefined);
            setPending((p) => [...p, id]);
            // `mutateAsync`: the callbacks of `mutate` run only for the last of two Undo clicks.
            undo
              .mutateAsync(id)
              .catch((e: unknown) => setError(answerError(e, "Couldn't undo this change. Try again.")))
              .finally(() => setPending((p) => p.filter((x) => x !== id)));
          }}
        />
      )}
    </Loaded>
  );
}
