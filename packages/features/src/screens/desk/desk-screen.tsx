import {
  useApprovals,
  useDesk,
  useDismissDeskItem,
  useMemoryChangelog,
  useNotificationPrompt,
  useResolveDeskApproval,
  useResolveMissedRun,
  useResolveProposal,
  useUndoMemoryChange,
} from "@duckbot/data";
import {
  mustReadApproval,
  type Bot,
  type DeskItem,
  type DeskItemType,
  type MemoryChangelogEntry,
} from "@duckbot/domain";
import {
  Box,
  DeskCard,
  DreamingDiffCard,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  FilterBar,
  FilterSelect,
  GroupHeader,
  PageContent,
  PageTarget,
  PageHeader,
  Spinner,
  TopBar,
  type DeskCardProps,
  type DreamingChange,
} from "@duckbot/ui";
import { useEffect, useRef, useState } from "react";
import { AppPage } from "../../app/app-page";
import { useDocumentTitle } from "../../app/route-frame";
import { ApprovalBlock } from "../chat/approval-block";
import { SecretRequestBlock } from "../chat/secret-card";
import { showError } from "../settings/parts";
import { LoadFailure } from "./load-failure";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { characterOf, dayKey, hm, shortDay, useBotIndex, useTimezone } from "./shared";

/**
 * `/desk` (lane D): `Needs you` and `Done while you were away`, Bot and Type filters
 * (`?bot=&type=`). Every card comes from the server Desk store; approve/deny here runs exactly the
 * one action of that Approval (the server ApprovalStore decides).
 */

const TYPE_OPTIONS: ReadonlyArray<{ value: DeskItemType | "all"; label: string }> = [
  { value: "all", label: "All types" },
  { value: "approval", label: "Approvals" },
  { value: "secret-request", label: "Keys" },
  { value: "missed-run", label: "Missed runs" },
  { value: "profile-proposal", label: "Profile" },
  { value: "usage-warning", label: "Usage" },
  { value: "routine", label: "Routines" },
  { value: "dreaming", label: "Dreaming" },
];

export function DeskScreen() {
  useDocumentTitle("Desk");
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const bots = useBotIndex();
  const botSlug = nav.search.bot;
  const type = TYPE_OPTIONS.some((t) => t.value === nav.search.type) ? (nav.search.type as DeskItemType) : undefined;
  const desk = useDesk({ ...(botSlug ? { bot: botSlug } : {}), ...(type ? { type } : {}) });
  const needsYou = desk.data?.needsYou ?? [];
  const done = desk.data?.doneWhileAway ?? [];
  useAskNotificationsOnce(needsYou.length);

  const renderItem = (item: DeskItem) => {
    const card = <DeskItemCard key={item.id} item={item} bot={bots.byId.get(item.botId)} />;
    // A Task links to its Approval by the id of the Approval.
    const target = item.id === nav.search.item || item.refId === nav.search.item;
    return target ? <PageTarget key={item.id}>{card}</PageTarget> : card;
  };

  const botOptions = [
    { value: "all", label: "All bots" },
    ...bots.list.map((b) => ({ value: b.slug, label: b.name, character: characterOf(b) })),
  ];

  return (
    <AppPage active="desk" topBar={<TopBar />}>
      <PageContent>
        <PageHeader title="Desk" description="What your Bots finished and what needs you." />
        <FilterBar>
          <FilterSelect
            label="Bot"
            options={botOptions}
            value={botSlug ?? "all"}
            onValueChange={(v) => setSearch({ item: undefined, bot: v === "all" ? undefined : v })}
          />
          <FilterSelect
            label="Type"
            options={TYPE_OPTIONS.map((t) => ({ value: t.value, label: t.label }))}
            value={type ?? "all"}
            onValueChange={(v) => setSearch({ item: undefined, type: v === "all" ? undefined : v })}
          />
        </FilterBar>
        {(desk.isError || desk.isPaused) && (needsYou.length > 0 || done.length > 0) ? (
          <LoadFailure subject="Desk" onRetry={() => desk.refetch()} />
        ) : null}
        {desk.isLoading ? (
          <Empty>
            <Spinner />
          </Empty>
        ) : (desk.isError || desk.isPaused) && needsYou.length === 0 && done.length === 0 ? (
          <LoadFailure subject="Desk" onRetry={() => desk.refetch()} />
        ) : needsYou.length === 0 && done.length === 0 ? (
          <Empty className="border border-border">
            <EmptyHeader>
              <EmptyTitle>All caught up</EmptyTitle>
              <EmptyDescription>Your Bots post here when they finish something or need you.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : type === "dreaming" ? (
          <DreamingFeed items={done} bots={bots.byId} />
        ) : (
          <Box className="flex flex-col gap-6">
            {needsYou.length > 0 ? (
              <Box className="flex flex-col gap-3">
                <GroupHeader label="Needs you" meta={String(needsYou.length)} />
                {needsYou.map(renderItem)}
              </Box>
            ) : null}
            {done.length > 0 ? (
              <Box className="flex flex-col gap-3">
                <GroupHeader label="Done while you were away" meta={String(done.length)} />
                {done.map(renderItem)}
              </Box>
            ) : null}
          </Box>
        )}
      </PageContent>
    </AppPage>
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

/** The full chat card in Desk, for an Approval whose values the User must see first. */
function DeskApproval({ bot, id }: { bot: Bot; id: string }) {
  const list = useApprovals(bot.slug);
  const resolve = useResolveDeskApproval();
  const approval = list.data?.find((a) => a.id === id);
  if (list.isPending) return <Spinner />;
  if (!approval) return <LoadFailure subject="the Approval" onRetry={() => list.refetch()} />;
  return (
    <ApprovalBlock
      bot={bot.slug}
      approval={approval}
      botName={bot.name}
      busy={resolve.isPending ? (resolve.variables.approved ? "approving" : "denying") : null}
      now={Date.now()}
      onAnswer={(approved, answer) =>
        resolve.mutate({ bot: bot.slug, id, approved, ...answer }, { onError: showError })
      }
    />
  );
}

function DeskItemCard({ item, bot }: { item: DeskItem; bot: Bot | undefined }) {
  const nav = useNavigation();
  const tz = useTimezone();
  const dismiss = useDismissDeskItem();
  const approval = useResolveDeskApproval();
  const missed = useResolveMissedRun();
  const proposal = useResolveProposal(bot?.slug ?? "");
  const slug = bot?.slug ?? "";
  const open = item.state === "open";
  const at = hm(item.updatedAt, tz);
  const busy = dismiss.isPending || approval.isPending || missed.isPending || proposal.isPending;
  const common = {
    bot: bot?.name ?? "Your Bot",
    character: characterOf(bot),
    title: item.title,
    ...(item.body ? { body: item.body } : {}),
  };
  const openChat = { label: "Open chat", onAction: () => nav.navigate(`/chat/${slug}`), disabled: !slug };
  const gotIt = {
    label: "Got it",
    onAction: () => dismiss.mutate(item.id, { onError: showError }),
    disabled: busy,
    loading: dismiss.isPending,
    loadingLabel: "Closing…",
  };
  let props: DeskCardProps;

  switch (item.type) {
    case "approval":
      if (open && (item.meta.toolName === "send_email" || mustReadApproval(item.meta.toolName)))
        return bot ? <DeskApproval bot={bot} id={item.refId} /> : <Spinner />;
      props = open
        ? {
            ...common,
            kind: "needs-you",
            source: `${item.meta.source ?? "Inbox"} · Waiting since ${hm(item.meta.waitingSince ?? item.createdAt, tz)}`,
            secondaryAction: {
              label: "Deny",
              disabled: busy,
              loading: approval.isPending && !approval.variables.approved,
              loadingLabel: "Denying…",
              onAction: () => approval.mutate({ bot: slug, id: item.refId, approved: false }, { onError: showError }),
            },
            primaryAction: {
              label: "Approve",
              disabled: busy,
              loading: approval.isPending && approval.variables.approved,
              loadingLabel: "Approving…",
              onAction: () => approval.mutate({ bot: slug, id: item.refId, approved: true }, { onError: showError }),
            },
          }
        : {
            ...common,
            kind: item.state === "expired" ? "expired" : "done",
            source: `${item.meta.source ?? "Inbox"} · ${at}`,
            secondaryAction: gotIt,
            primaryAction: openChat,
          };
      break;
    case "secret-request":
      if (open)
        return (
          <Box className="flex flex-col gap-3">
            <SecretRequestBlock
              poll
              requestId={item.refId}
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
              onAction: () => missed.mutate({ bot: slug, id: item.refId, action: "skip" }, { onError: showError }),
            },
            primaryAction: {
              label: "Run now",
              disabled: busy,
              loading: missed.isPending && missed.variables.action === "run",
              loadingLabel: "Starting…",
              onAction: () => missed.mutate({ bot: slug, id: item.refId, action: "run" }, { onError: showError }),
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
              onAction: () => proposal.mutate({ id: item.refId, approved: false }, { onError: showError }),
            },
            primaryAction: {
              label: "Approve",
              disabled: busy,
              loading: proposal.isPending && proposal.variables.approved,
              loadingLabel: "Approving…",
              onAction: () => proposal.mutate({ id: item.refId, approved: true }, { onError: showError }),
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
          onAction: () => nav.navigate({ pathname: "/desk", search: { type: "dreaming" } }),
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
            <GroupHeader label={label} meta="Dreaming" />
            <DreamingRun bot={bots.get(item.botId)} runId={item.meta.runId ?? item.refId} />
          </Box>
        );
      })}
    </Box>
  );
}

function DreamingRun({ bot, runId }: { bot: Bot | undefined; runId: string }) {
  const slug = bot?.slug ?? "";
  const changes = useMemoryChangelog(slug, runId);
  const undo = useUndoMemoryChange(slug);
  const [pending, setPending] = useState<string[]>([]);
  const open = (changes.data ?? []).filter((c) => c.undoneAt === null);
  const n = open.length;
  return (
    <DreamingDiffCard
      title="Memory updated overnight"
      description={n === 1 ? "1 change" : `${n} changes`}
      changes={open.map(toChange)}
      pendingIds={pending}
      onUndo={(id) => {
        setPending((p) => [...p, id]);
        // `mutateAsync`: the callbacks of `mutate` run only for the last of two Undo clicks.
        undo
          .mutateAsync(id)
          .catch(showError)
          .finally(() => setPending((p) => p.filter((x) => x !== id)));
      }}
    />
  );
}
