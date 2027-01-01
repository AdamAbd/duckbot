import {
  ApiError,
  useApiClient,
  useMe,
  useApprovals,
  useBots,
  useDesk,
  useDeskItem,
  useDismissDeskItem,
  useMemoryChangelog,
  useNotificationPrompt,
  usePlatform,
  useResolveMissedRun,
  useResolveProposal,
  useUndoMemoryChange,
} from "@duckbot/data";
import {
  accountQuestion,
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
import { Inbox, ListFilter } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppPage } from "../../app/app-page";
import { useFeaturesConfig } from "../../app/config";
import { useDocumentTitle } from "../../app/route-frame";
import { ApprovalBlock, useApprovalActions } from "../chat/approval-block";
import { approvalDescription, approvalResult, approvalRows, emailPreview } from "../chat/thread-model";
import { SecretRequestBlock } from "../chat/secret-card";
import { useDataDownloadActions } from "../settings/data-download";
import { deskFilterOf, useRememberDeskFilter } from "./desk-filter";
import { FilterPill } from "./filter-pill";
import { LoadFailure, Loaded } from "./load-failure";
import { ItemRemoved, PageFailure } from "./page-recovery";
import { reportUserActivity } from "../../app/user-activity";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { answerError, characterOf, dayKey, hm, shortDay, useBotIndex, useNowAt, useTimezone } from "./shared";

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
  "data-download": "Downloads",
};
const TYPE_OPTIONS = [
  { value: "all", label: "All types" },
  ...Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
];

export function DeskScreen() {
  const mobile = usePlatform().kind === "mobile";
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

  // A Task links to its Approval by the id of the Approval.
  const linked = nav.search.item;
  const api = useApiClient();
  const userId = useMe().data?.user.id;
  useEffect(() => {
    if (linked && userId) void reportUserActivity(api, userId);
  }, [api, linked, userId]);
  const closeLink = () => setSearch({ item: undefined }, { replace: true });
  const isTarget = (item: DeskItem) => item.id === linked || item.refId === linked;
  const renderItem = (item: DeskItem) => {
    const card = (
      <DeskItemCard
        key={item.id}
        item={item}
        bot={bots.byId.get(item.botId)}
        {...(isTarget(item) ? { onClose: closeLink } : {})}
      />
    );
    return isTarget(item) ? <PageTarget key={item.id}>{card}</PageTarget> : card;
  };
  // The item of the link is not on Desk: the User closed it, or it is gone. After `Got it` here, it stays closed.
  const [listed, setListed] = useState<string>();
  const inList = [...needsYou, ...done].some(isTarget);
  if (listed !== linked && (inList || !linked)) setListed(linked);
  const away = linked && desk.data && !inList && listed !== linked ? linked : null;

  const setFilter = (key: "bot" | "type") => (value: string) =>
    setSearch({ item: undefined, [key]: value === "all" ? undefined : value });
  // Approvals, or one item from a notification or a Task: the mobile page shows Back and no tab bar (OD-10.6).
  const back = nav.search.item ? nav.back : type === "approval" ? () => setSearch({ type: undefined }) : undefined;
  const failure = <PageFailure subject="Desk" onRetry={() => desk.refetch()} />;

  return (
    <AppPage
      active="desk"
      hasBack={Boolean(back)}
      topBar={
        <TopBar
          title="Desk"
          onBack={back}
          actions={
            <FilterMenu
              label="Filter Desk"
              wide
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
      <PageContent className={!mobile && empty && !away ? "min-h-full" : undefined}>
        {botSlug || type ? (
          <Box className="flex flex-row flex-wrap gap-2">
            {botSlug ? (
              <FilterPill name={filterBot?.name ?? botSlug} bot={filterBot} onRemove={() => setFilter("bot")("all")} />
            ) : null}
            {type ? <FilterPill name={TYPE_LABELS[type]} onRemove={() => setFilter("type")("all")} /> : null}
          </Box>
        ) : null}
        {failed ? failure : null}
        {away ? <LinkedItem key={away} id={away} bots={bots.byId} refresh={desk.refetch} close={closeLink} /> : null}
        {desk.isLoading ? (
          <Empty>
            <Spinner />
          </Empty>
        ) : empty || noBot ? (
          failed || away ? null : botSlug || type ? (
            <InlineEmpty
              tile={mobile ? true : "muted"}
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
              tile={mobile ? true : "muted"}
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

/** The item of a link (`?item=`) that is not in the lists of Desk: its result, or that it no longer exists. */
function LinkedItem({
  id,
  bots,
  refresh,
  close,
}: {
  id: string;
  bots: Map<string, Bot>;
  refresh: () => unknown;
  close: () => void;
}) {
  const item = useDeskItem(id);
  // The lists can be older than the notification. Then the card shows there.
  const load = useEffectEvent(refresh);
  useEffect(() => void load(), []);
  if (item.dismissing) return null;
  if (item.data)
    return (
      <PageTarget>
        <DeskItemCard item={item.data} bot={bots.get(item.data.botId)} onClose={close} />
      </PageTarget>
    );
  if (item.error instanceof ApiError && item.error.status === 404)
    return (
      <ItemRemoved
        item="Item"
        description="It is not on Desk, or it belongs to a different account."
        backLabel="Show all of Desk"
        onBack={close}
      />
    );
  if (item.isError || item.isPaused) return <LoadFailure subject="this item" onRetry={() => item.refetch()} />;
  return <Spinner />;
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
  const actions = useApprovalActions(bot.slug);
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
    const result =
      approval && status && status !== "pending"
        ? approvalResult({ ...approval, status })
        : !approval && !list.isPending
          ? expired
            ? "No answer in 24 hours."
            : ANSWERED
          : undefined;
    return (
      <DeskCard
        {...common}
        kind={expired ? "expired" : "done"}
        source={`${source} · ${expired ? "Expired " : ""}${hm(item.updatedAt, tz)}`}
        {...(result ? { body: result } : {})}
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
  // An email can change before `Send`, a new Routine has times to select, and a question has accounts: they keep the chat card.
  if (emailPreview(approval) || routineCard(approval) || accountQuestion(approval))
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
      details={approvalRows(approval, bot.name)}
      needsApproval={busy === null}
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

const ANSWERED = "This was already answered.";
/** Their text asks for an answer, so it is wrong after the answer. */
const ASKS: readonly DeskItemType[] = ["missed-run", "profile-proposal"];

/** `onClose`: after `Got it`, for the card of the link (`?item=`). */
function DeskItemCard({ item, bot, onClose }: { item: DeskItem; bot: Bot | undefined; onClose?: () => void }) {
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const tz = useTimezone();
  const dismiss = useDismissDeskItem(item.id);
  const missed = useResolveMissedRun();
  const proposal = useResolveProposal(bot?.slug ?? "");
  const file = useDataDownloadActions();
  const { openWebAccount } = useFeaturesConfig();
  const slug = bot?.slug ?? "";
  const open = item.state === "open";
  const at = hm(item.updatedAt, tz);
  const web = usePlatform().kind === "web";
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
    ...(!open && ASKS.includes(item.type) ? { body: ANSWERED } : item.body ? { body: item.body } : {}),
  };
  const openChat = { label: "Open chat", onAction: () => nav.navigate(`/chat/${slug}`), disabled: !slug };
  const gotIt = {
    label: "Got it",
    // The card can be gone before the answer, so the callback of `mutate` would not run.
    onAction: () => void dismiss.mutateAsync(item.id).then(onClose, () => undefined),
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
        source: web && item.meta.source ? item.meta.source : `${item.meta.source ?? "Channel"} · ${at}`,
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
    case "data-download": {
      // M42: about the account, so the card does not have the name of the Bot that keeps it.
      const ready = item.meta.result === "ready";
      props = {
        ...common,
        bot: "Duck Bot",
        kind: item.state === "expired" ? "expired" : "done",
        source: `Account · ${at}`,
        ...(item.state === "expired" ? { body: "The 7 days are over. The file is deleted." } : {}),
        secondaryAction: gotIt,
        ...(!ready || item.state === "expired"
          ? { primaryAction: { label: ready ? "Prepare a new file" : "Try again", onAction: file.openDialog } }
          : {
              primaryAction: {
                label: openWebAccount ? "Download on web" : "Download",
                onAction: () => void file.download(item.refId),
              },
            }),
      };
      break;
    }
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
