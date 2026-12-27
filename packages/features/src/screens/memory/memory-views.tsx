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
  ActivityLogRow,
  Box,
  Button,
  DeskCard,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  ExportFormat,
  Input,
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
import { useState } from "react";
import { characterOf, dayKey, hm, shortDay, useBotIndex, useTimezone } from "../desk/shared";
import { showError } from "../settings/parts";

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
  onClose,
}: {
  drill: MemoryDrillName;
  bot: string;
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
      return <MemoryExportDialog bot={bot} open onOpenChange={(open) => (!open ? onClose?.() : undefined)} />;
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

function Loading() {
  return (
    <Empty>
      <Spinner />
    </Empty>
  );
}

function Nothing({ title, description }: { title: string; description: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

// ------------------------------------------------------------ Profile + D11

export function ProfileView({ bot }: { bot: string }) {
  const profile = useProfile(bot);
  const proposals = useProfileProposals(bot, "pending");
  const setEntry = useSetProfileEntry(bot);
  const resolve = useResolveProposal(bot);
  const bots = useBotIndex();
  const tz = useTimezone();
  const info = bots.bySlug.get(bot);
  if (profile.isLoading) return <Loading />;
  const entries = profile.data ?? [];
  return (
    <Box className="flex flex-col gap-5">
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
          secondaryAction={{
            label: "Deny",
            disabled: resolve.isPending,
            loading: resolve.isPending && resolve.variables.id === p.id && !resolve.variables.approved,
            loadingLabel: "Denying…",
            onAction: () => resolve.mutate({ id: p.id, approved: false }, { onError: showError }),
          }}
          primaryAction={{
            label: "Approve",
            disabled: resolve.isPending,
            loading: resolve.isPending && resolve.variables.id === p.id && resolve.variables.approved,
            loadingLabel: "Approving…",
            onAction: () => resolve.mutate({ id: p.id, approved: true }, { onError: showError }),
          }}
        />
      ))}
      {entries.length === 0 ? (
        <Nothing title="Nothing yet" description="Your Bot asks before it adds a fact about you." />
      ) : (
        <ListSection
          legend="About you"
          items={entries.map((e) => ({
            id: e.key,
            title: e.key,
            description: e.value,
            actions: (
              <Button
                variant="ghost"
                size="sm"
                disabled={setEntry.isPending}
                loading={setEntry.isPending && setEntry.variables.key === e.key}
                loadingLabel="Removing…"
                onClick={() => setEntry.mutate({ key: e.key, value: null }, { onError: showError })}
              >
                Remove
              </Button>
            ),
          }))}
        />
      )}
    </Box>
  );
}

// ---------------------------------------------------------- Long-term memory

const SOURCE_LABEL = { remember: "You asked", dreaming: "Dreaming", user: "You added" } as const;

export function LongTermView({ bot }: { bot: string }) {
  const [q, setQ] = useState("");
  const memories = useLongTermMemory(bot, q.trim());
  const forget = useDeleteLongTerm(bot);
  const tz = useTimezone();
  const list = memories.data ?? [];
  return (
    <Box className="flex flex-col gap-4">
      <Input
        value={q}
        onChange={(e: { target: { value: string } }) => setQ(e.target.value)}
        placeholder="Search memory"
        aria-label="Search memory"
      />
      {memories.isLoading ? (
        <Loading />
      ) : list.length === 0 ? (
        <Nothing
          title={q ? "No matches" : "Nothing yet"}
          description={q ? "Try other words." : "Ask your Bot to remember something."}
        />
      ) : (
        <ListSection
          items={list.map((m) => ({
            id: m.id,
            title: m.content,
            description: `${SOURCE_LABEL[m.source]} · ${shortDay(dayKey(m.updatedAt, tz))}`,
            actions: (
              <Button
                variant="ghost"
                size="sm"
                disabled={forget.isPending}
                loading={forget.isPending && forget.variables === m.id}
                loadingLabel="Forgetting…"
                onClick={() => forget.mutate(m.id, { onError: showError })}
              >
                Forget
              </Button>
            ),
          }))}
        />
      )}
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
  const [error, setError] = useState<string | null>(null);
  if (changes.isLoading) return <Loading />;
  const list = changes.data ?? [];
  if (list.length === 0) return <Nothing title="No changes yet" description="Each change to memory shows here." />;
  return (
    <Box className="flex flex-col gap-3">
      {error ? <Text className="text-destructive">{error}</Text> : null}
      <ListSection
        items={list.map((c) => ({
          id: c.id,
          title: c.layer === "profile" ? `${c.targetId}: ${c.after ?? c.before ?? ""}` : (c.after ?? c.before ?? ""),
          description: `${changeVerb(c)} · ${SOURCE_LABEL[c.source]} · ${shortDay(dayKey(c.createdAt, tz))} ${hm(c.createdAt, tz)}`,
          actions:
            c.undoneAt === null ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={undo.isPending}
                loading={undo.isPending && undo.variables === c.id}
                loadingLabel="Undoing…"
                onClick={() => {
                  setError(null);
                  undo.mutate(c.id, { onError: (e) => setError(e instanceof Error ? e.message : "Try again") });
                }}
              >
                Undo
              </Button>
            ) : (
              <Text className="text-muted-foreground">Undone</Text>
            ),
        }))}
      />
    </Box>
  );
}

// ------------------------------------------------------------ D10 Activity log

export function ActivityView({ bot }: { bot: string }) {
  const tz = useTimezone();
  const bots = useBotIndex();
  const [day, setDay] = useState<string | undefined>(undefined);
  const [q, setQ] = useState("");
  const query = q.trim() ? { q: q.trim() } : day ? { day } : {};
  const log = useActivityLog(bot, query);
  const today = dayKey(new Date(), tz);
  const days = log.data?.days ?? [];
  const name = bots.bySlug.get(bot)?.name ?? "Your Bot";
  const current = day ?? today;
  const entries = log.data?.entries ?? [];
  return (
    <Box className="flex flex-col gap-4">
      <Text className="text-muted-foreground">
        {current === today ? `What ${name} did and saw today.` : `What ${name} did and saw on ${shortDay(current)}.`}
      </Text>
      <Box className="flex flex-row items-center gap-2">
        <Select value={current} onValueChange={(v: string) => setDay(v === today ? undefined : v)}>
          <SelectTrigger size="sm" aria-label="Day">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={today}>Today</SelectItem>
            {days
              .filter((d) => d !== today)
              .map((d) => (
                <SelectItem key={d} value={d}>
                  {shortDay(d)}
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
      {log.isLoading ? (
        <Loading />
      ) : entries.length === 0 ? (
        <Nothing title="Nothing yet" description="What your Bot does shows here." />
      ) : (
        <Box className="flex flex-col">
          {entries.map((e) => (
            <ActivityLogRow
              key={e.id}
              time={q.trim() && e.day !== today ? `${shortDay(e.day)} ${hm(e.createdAt, tz)}` : hm(e.createdAt, tz)}
              title={e.summary}
              {...(e.detail ? { detail: e.detail } : {})}
            />
          ))}
        </Box>
      )}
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
  const exporter = useExportMemory(bot);
  const platform = usePlatform();
  const bots = useBotIndex();
  const name = bots.bySlug.get(bot)?.name ?? "Your Bot";
  return (
    // The export cannot stop after it starts, so the dialog waits for it.
    <Dialog open={open} onOpenChange={(next: boolean) => (saving && !next ? undefined : onOpenChange(next))}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Export memory</DialogTitle>
          <DialogDescription>{`${name}'s profile, activity log, long-term memory and changes.`}</DialogDescription>
        </DialogHeader>
        {failed ? <Text className="text-destructive">Could not save the file. Try again.</Text> : null}
        <ExportFormat value={format} onValueChange={setFormat} />
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={saving}
            loadingLabel="Exporting…"
            onClick={async () => {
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
            }}
          >
            {failed ? "Retry" : "Export"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
