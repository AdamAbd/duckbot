import {
  useActivityLog,
  useDeleteLongTerm,
  useExportMemory,
  useLongTermMemory,
  useMemoryChangelog,
  useMemorySummary,
  usePlatform,
  useProfile,
  useProfileProposals,
  useResolveProposal,
  useSetProfileEntry,
  useUndoMemoryChange,
  type Platform,
} from "@duckbot/data";
import type { MemoryChangelogEntry, MemoryExportFile } from "@duckbot/domain";
import {
  ActionDialog,
  ActivityLogRow,
  Box,
  Button,
  DeskCard,
  Empty,
  ExportFormat,
  InlineEmpty,
  Input,
  ListCard,
  ListRow,
  ListSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Text,
  type ExportFormatValue,
} from "@duckbot/ui";
import type { UseQueryResult } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { LoadFailure } from "../desk/load-failure";
import { answerError, characterOf, dayKey, hm, shortDay, useBotIndex, useTimezone } from "../desk/shared";
import { ConfirmDialog } from "../settings/parts";

/**
 * Memory screens (lane D: D5 drills, D9, D10, D11). Self-contained bodies that the Bot Panel host
 * (Wave 3-F2) renders for `?panel=memory&view=<drill>` and `&export=memory`:
 *
 *   <BotPanelHost renderMemory={(drill, bot) => <MemoryDrillView drill={drill} bot={bot} onClose={...} />} />
 *
 * Data only through @duckbot/data hooks; Profile Proposal cards come from the server store.
 */

export type MemoryDrillName = "profile" | "long-term" | "changes" | "activity" | "export";

export function MemoryDrillView({
  drill,
  bot,
  open = true,
  onClose,
}: {
  drill: MemoryDrillName;
  bot: string;
  /** Export only: the dialog is open. */
  open?: boolean;
  /** Leaves the export dialog (back to the Memory tab). */
  onClose?: () => void;
}) {
  switch (drill) {
    case "profile":
      return <ProfileView bot={bot} />;
    case "long-term":
      return <LongTermView bot={bot} />;
    case "changes":
      return <ChangesView bot={bot} />;
    case "activity":
      return <ActivityView bot={bot} />;
    case "export":
      return <MemoryExportDialog bot={bot} open={open} onOpenChange={(next) => (!next ? onClose?.() : undefined)} />;
  }
}

/** Counts for the Memory tab cards (`12 facts it always knows`, `48 things it learned`, `9 things today`). */
export function useMemoryCounts(bot: string) {
  const summary = useMemorySummary(bot);
  const s = summary.data;
  return {
    profile: s ? `${s.profileCount} ${s.profileCount === 1 ? "fact" : "facts"} it always knows` : undefined,
    longTerm: s ? `${s.longTermCount} ${s.longTermCount === 1 ? "thing" : "things"} it learned` : undefined,
    activity: s ? `${s.activityToday} ${s.activityToday === 1 ? "thing" : "things"} today` : undefined,
    dreaming: s?.dreaming,
  };
}

/** A list of Memory. A failed request is an error, never an empty list. Old rows stay below the error. */
function Loaded({
  queries,
  subject,
  children,
}: {
  queries: ReadonlyArray<Pick<UseQueryResult, "data" | "isError" | "isPaused" | "refetch">>;
  subject: string;
  children: ReactNode;
}) {
  const failed = queries.filter((q) => q.isError || q.isPaused);
  const ready = queries.every((q) => q.data !== undefined);
  return (
    <>
      {failed.length > 0 ? (
        <LoadFailure
          subject={subject}
          description="Check your connection, then try again."
          onRetry={() => Promise.all(failed.map((q) => q.refetch()))}
        />
      ) : null}
      {ready ? (
        children
      ) : failed.length > 0 ? null : (
        <Empty>
          <Spinner />
        </Empty>
      )}
    </>
  );
}

function useBotName(bot: string): string {
  return useBotIndex().bySlug.get(bot)?.name ?? "Your Bot";
}

const Intro = ({ children }: { children: ReactNode }) => <Text className="text-muted-foreground">{children}</Text>;

// ------------------------------------------------------------ Profile + D11

export function ProfileView({ bot }: { bot: string }) {
  const profile = useProfile(bot);
  const proposals = useProfileProposals(bot, "pending");
  const setEntry = useSetProfileEntry(bot);
  const resolve = useResolveProposal(bot);
  const bots = useBotIndex();
  const tz = useTimezone();
  const [removing, setRemoving] = useState("");
  const [asking, setAsking] = useState(false);
  const info = bots.bySlug.get(bot);
  const entries = profile.data ?? [];
  return (
    <Box className="flex flex-col gap-5">
      <Loaded queries={[profile, proposals]} subject="your profile">
        {(proposals.data ?? []).map((p) => (
          <DeskCard
            key={p.id}
            kind="proposal"
            bot={info?.name ?? "Your Bot"}
            character={characterOf(info)}
            source={`Dreaming · ${hm(p.createdAt, tz)}`}
            title="Update your profile?"
            field={p.key}
            change={{ from: p.currentValue ?? "None", to: p.proposedValue ?? "None" }}
            {...(p.reason ? { body: p.reason } : {})}
            {...(resolve.error && resolve.variables.id === p.id
              ? { error: answerError(resolve.error, "Couldn't send your answer. Try again.") }
              : {})}
            secondaryAction={{
              label: "Deny",
              disabled: resolve.isPending,
              loading: resolve.isPending && resolve.variables.id === p.id && !resolve.variables.approved,
              loadingLabel: "Denying…",
              onAction: () => resolve.mutate({ id: p.id, approved: false }),
            }}
            primaryAction={{
              label: "Approve",
              disabled: resolve.isPending,
              loading: resolve.isPending && resolve.variables.id === p.id && resolve.variables.approved,
              loadingLabel: "Approving…",
              onAction: () => resolve.mutate({ id: p.id, approved: true }),
            }}
          />
        ))}
        {entries.length === 0 ? (
          <InlineEmpty title="No saved items" description="Your Bot asks before it adds a fact about you." />
        ) : (
          <ListSection
            items={entries.map((e) => ({
              id: e.key,
              title: e.key,
              description: e.value,
              actions: (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEntry.reset();
                    setRemoving(e.key);
                    setAsking(true);
                  }}
                >
                  Remove
                </Button>
              ),
            }))}
          />
        )}
      </Loaded>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Remove ${removing}?`}
        description="Your Bots forget this fact. You can undo it in Memory changes."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={setEntry.isPending}
        error={setEntry.error ? answerError(setEntry.error, "Could not remove this fact. Try again.") : null}
        onConfirm={() => setEntry.mutate({ key: removing, value: null }, { onSuccess: () => setAsking(false) })}
      />
    </Box>
  );
}

// ---------------------------------------------------------- Long-term memory

const SOURCE_LABEL = { remember: "You asked", dreaming: "Dreaming", user: "You added" } as const;

/** The User cannot edit an entry: `Forget` it, or tell the Bot the correction in chat. */
export function LongTermView({ bot }: { bot: string }) {
  const [q, setQ] = useState("");
  const memories = useLongTermMemory(bot, q.trim());
  const forget = useDeleteLongTerm(bot);
  const tz = useTimezone();
  const name = useBotName(bot);
  const [target, setTarget] = useState({ id: "", content: "" });
  const [asking, setAsking] = useState(false);
  const list = memories.data ?? [];
  return (
    <Box className="flex flex-col gap-4">
      <Intro>{`What ${name} keeps about your work.`}</Intro>
      <Input
        value={q}
        onChange={(e: { target: { value: string } }) => setQ(e.target.value)}
        placeholder="Search memory"
        aria-label="Search memory"
      />
      <Loaded queries={[memories]} subject="long-term memory">
        {list.length === 0 ? (
          <InlineEmpty
            title={q.trim() ? "No matches" : "No saved items"}
            description={q.trim() ? "Try other words." : "Saved items will appear here."}
          />
        ) : (
          <ListSection
            items={list.map((m) => ({
              id: m.id,
              title: m.content,
              description: `${SOURCE_LABEL[m.source]} · ${shortDay(dayKey(m.updatedAt, tz))}`,
              actions: (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    forget.reset();
                    setTarget(m);
                    setAsking(true);
                  }}
                >
                  Forget
                </Button>
              ),
            }))}
          />
        )}
      </Loaded>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Forget this item?"
        description={target.content}
        confirmLabel="Forget"
        pendingLabel="Forgetting…"
        pending={forget.isPending}
        error={forget.error ? answerError(forget.error, "Could not forget this item. Try again.") : null}
        onConfirm={() => forget.mutate(target.id, { onSuccess: () => setAsking(false) })}
      />
    </Box>
  );
}

// ------------------------------------------------------------- Changes (undo)

function changeVerb(c: MemoryChangelogEntry): string {
  if (c.layer === "profile") return c.after === null ? "Profile removed" : "Profile set";
  return c.op === "add" ? "Added" : c.op === "update" ? "Updated" : "Removed";
}

export function ChangesView({ bot }: { bot: string }) {
  const changes = useMemoryChangelog(bot);
  const undo = useUndoMemoryChange(bot);
  const tz = useTimezone();
  const name = useBotName(bot);
  const list = changes.data ?? [];
  return (
    <Box className="flex flex-col gap-4">
      <Intro>{`What ${name} added or removed.`}</Intro>
      <Loaded queries={[changes]} subject="memory changes">
        {list.length === 0 ? (
          <InlineEmpty title="No changes" description="Memory changes will appear here." />
        ) : (
          <ListCard>
            {list.map((c) => (
              <Box key={c.id}>
                <ListRow
                  title={
                    c.layer === "profile" ? `${c.targetId}: ${c.after ?? c.before ?? ""}` : (c.after ?? c.before ?? "")
                  }
                  description={`${changeVerb(c)} · ${SOURCE_LABEL[c.source]} · ${shortDay(dayKey(c.createdAt, tz))} ${hm(c.createdAt, tz)}`}
                  {...(c.undoneAt === null
                    ? {
                        actions: (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={undo.isPending}
                            loading={undo.isPending && undo.variables === c.id}
                            loadingLabel="Undoing…"
                            onClick={() => undo.mutate(c.id)}
                          >
                            Undo
                          </Button>
                        ),
                      }
                    : { value: "Undone" })}
                />
                {undo.error && undo.variables === c.id ? (
                  <Box role="alert" className="px-3.5 pb-3">
                    <Text className="text-destructive">
                      {answerError(undo.error, "Could not undo this change. Try again.")}
                    </Text>
                  </Box>
                ) : null}
              </Box>
            ))}
          </ListCard>
        )}
      </Loaded>
    </Box>
  );
}

// ------------------------------------------------------------ D10 Activity log

export function ActivityView({ bot }: { bot: string }) {
  const tz = useTimezone();
  const [day, setDay] = useState<string | undefined>(undefined);
  const [q, setQ] = useState("");
  const search = q.trim();
  const log = useActivityLog(bot, search ? { q: search } : day ? { day } : {});
  const today = dayKey(new Date(), tz);
  const name = useBotName(bot);
  const current = day ?? today;
  // The selected day stays in the menu when its log does not load.
  const days = [...new Set([today, current, ...(log.data?.days ?? [])])].sort().reverse();
  const entries = log.data?.entries ?? [];
  return (
    <Box className="flex flex-col gap-4">
      <Intro>
        {current === today ? `What ${name} did and saw today.` : `What ${name} did and saw on ${shortDay(current)}.`}
      </Intro>
      <Box className="flex flex-row items-center gap-2">
        <Select value={current} onValueChange={(v: string) => setDay(v === today ? undefined : v)}>
          <SelectTrigger size="sm" aria-label="Day">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {days.map((d) => (
              <SelectItem key={d} value={d}>
                {d === today ? "Today" : shortDay(d)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          className="flex-1"
          value={q}
          onChange={(e: { target: { value: string } }) => setQ(e.target.value)}
          placeholder="Search past days"
          aria-label="Search past days"
        />
      </Box>
      <Loaded queries={[log]} subject="the activity log">
        {entries.length === 0 ? (
          <InlineEmpty
            title={search ? "No matches" : "Nothing yet"}
            description={search ? "Try other words." : "What your Bot does shows here."}
          />
        ) : (
          <Box className="flex flex-col">
            {entries.map((e) => (
              <ActivityLogRow
                key={e.id}
                time={search && e.day !== today ? `${shortDay(e.day)} ${hm(e.createdAt, tz)}` : hm(e.createdAt, tz)}
                title={e.summary}
                {...(e.detail ? { detail: e.detail } : {})}
              />
            ))}
          </Box>
        )}
      </Loaded>
      <Text className="text-xs text-muted-foreground">Older days are archived and still searchable.</Text>
    </Box>
  );
}

// ------------------------------------------------------------- D9 Export

/** Save the export: a download on web and Desktop; mobile gets the file text (share sheet seam). */
export function saveExport(platform: Platform, file: MemoryExportFile): boolean {
  if (platform.kind === "mobile" || typeof document === "undefined" || typeof URL.createObjectURL !== "function") {
    return false;
  }
  const url = URL.createObjectURL(new Blob([file.content], { type: `${file.mimeType};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function MemoryExportDialog({
  bot,
  open,
  onOpenChange,
}: {
  bot: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [format, setFormat] = useState<ExportFormatValue>("markdown");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // The dialog opens again without the old error.
  if (!open && failed) setFailed(false);
  const exporter = useExportMemory(bot);
  const platform = usePlatform();
  const name = useBotName(bot);
  const save = async () => {
    setSaving(true);
    setFailed(false);
    try {
      const file = await exporter.mutateAsync(format);
      if (platform.saveFile) {
        if (!(await platform.saveFile(file))) return;
      } else if (!saveExport(platform, file)) {
        setFailed(true);
        return;
      }
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Export memory"
      description={`${name}'s profile, activity log, long-term memory and changes.`}
      error={failed ? "Could not save the file. Try again." : null}
      primaryAction={{
        label: failed ? "Retry" : "Export",
        loading: saving,
        loadingLabel: "Exporting…",
        onAction: () => void save(),
      }}
    >
      <ExportFormat value={format} onValueChange={setFormat} />
    </ActionDialog>
  );
}
