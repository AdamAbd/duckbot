import { useState } from "react";
import { useChangeCatalog, useSkillComparison } from "@duckbot/data";
import {
  ACTION_CLASS_LABELS,
  CatalogEdit,
  SKILL_CHECKS,
  SKILL_TOPICS,
  type AdminSkill,
  type ActionClass,
} from "@duckbot/domain";
import { skillDate } from "../skill-date";
import {
  useIsMobile,
  ActionDialog,
  Button,
  Card,
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@duckbot/ui";
import { ChevronLeft, TriangleAlert } from "lucide-react";

import { SkillChanges } from "./skill-changes.web";
import { TurnOff } from "./turn-off.web";

const results = [
  ["none", "Select result", "bg-muted-foreground"],
  ["pass", "Passed", "bg-green-500"],
  ["warn", "Warning", "bg-warning"],
  ["fail", "Failed", "bg-destructive"],
] as const;
const field = "grid gap-1.5 font-medium";
const input = "rounded-full! text-sm! font-normal";

function SkillActivity({
  counts,
  phone,
  stopped,
}: {
  counts: NonNullable<AdminSkill["counts"]>;
  phone: boolean;
  stopped: boolean;
}) {
  const weekly = (value: number) => value.toLocaleString() + " this week";
  const rate = (failed: number, runs: number) => ((100 * failed) / runs).toFixed(1) + "%";
  const tiles = [
    ["Added", counts.added.toLocaleString(), weekly(counts.addedWeek)],
    [
      phone ? "Used" : "Used this week",
      counts.used.toLocaleString(),
      phone
        ? stopped
          ? "No Bot can use it now"
          : "This week"
        : counts.added
          ? Math.round((100 * counts.used) / counts.added) + "% of the Users who added it"
          : null,
    ],
    ["Removed", counts.removed.toLocaleString(), weekly(counts.removedWeek)],
    [
      "Failed Runs",
      counts.runsWeek ? rate(counts.failedWeek, counts.runsWeek) : "No Runs",
      counts.runsWeek && counts.previousRuns ? "Was " + rate(counts.previousFailed, counts.previousRuns) : null,
    ],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(([label, value, note]) => (
        <div key={label} className="grid content-start gap-0.5 rounded-xl border px-4 py-3.5 shadow-xs">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-2xl font-semibold">{value}</dd>
          {note ? <dd className="text-xs text-muted-foreground">{note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

function Source({ entry }: { entry: AdminSkill }) {
  const rows = {
    Repository: entry.repo,
    Folder: entry.path || "/",
    Version: entry.commitSha.slice(0, 7),
    Files: entry.fileCount + " files, " + Math.ceil(entry.bytes / 1024) + " KB",
    Actions: entry.actions.map((action) => ACTION_CLASS_LABELS[action as ActionClass] ?? action).join(", ") || "None",
  };
  return (
    <Card className="p-4">
      <h2 className="font-medium">Source</h2>
      <dl className="grid gap-3">
        {Object.entries(rows).map(([key, value]) => (
          <div key={key} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{key}</dt>
            <dd className="text-right wrap-anywhere" title={key === "Version" ? entry.commitSha : value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

type Result = CatalogEdit["checks"][number];

export function SkillEditor({
  entry,
  previous,
  open,
  close,
}: {
  entry: AdminSkill;
  previous: AdminSkill | undefined;
  open: (draft: AdminSkill) => void;
  close: () => void;
}) {
  const phone = useIsMobile();
  const [checks, setChecks] = useState<Result[]>(entry.checks);
  const [confirm, setConfirm] = useState<CatalogEdit>();
  const [error, setError] = useState("");
  const change = useChangeCatalog();
  const failed = checks.find((item) => item.result === "fail");
  const missing = SKILL_CHECKS.filter((name) => !checks.some((item) => item.name === name));
  const missingNotice = missing.length
    ? "No result from " + missing.join(", ") + ". Users see the missing checks."
    : "";
  const live = entry.status === "live";
  const { id, revision } = entry;
  const stopped = entry.status === "stopped";
  const restoring = stopped || entry.status === "off";
  const action = restoring ? "Turn on" : "Publish";
  const current = live || stopped;
  const comparison = useSkillComparison(current ? id : previous?.id, current ? undefined : id);
  const changes = comparison.data;
  const requiresPass = stopped || previous?.status === "stopped";
  const blocked = !!failed || (requiresPass && (missing.length > 0 || checks.some((check) => check.result !== "pass")));
  const newVersion = entry.status === "draft" && previous;

  const saveButton = (
    <Button
      type="submit"
      variant={live ? "default" : "outline"}
      size={phone ? "action" : "sm"}
      loading={change.isPending && !confirm}
    >
      Save
    </Button>
  );

  async function save(fields: CatalogEdit, publish = false) {
    if (change.isPending) return;
    try {
      const saved = await change.mutateAsync({ action: "save", id, revision, fields });
      if (publish) await change.mutateAsync({ action: "publish", id, revision: saved.revision });
      close();
    } catch (err) {
      setConfirm(undefined);
      setError(err instanceof Error ? err.message : "Open the Skill again.");
    }
  }
  return (
    <form
      className="grid grid-cols-1 gap-5 md:gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const parsed = CatalogEdit.safeParse({
          name: data.get("name"),
          description: data.get("description"),
          topic: data.get("topic"),
          rank: Number(data.get("rank")),
          installs: Number(data.get("installs")),
          stars: data.get("stars") ? Number(data.get("stars")) : null,
          checks,
        });
        if (!parsed.success) {
          setError("Check the text and numbers.");
          return;
        }
        if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "publish") {
          if (!blocked) setConfirm(parsed.data);
        } else if (!newVersion) void save(parsed.data);
      }}
    >
      <header className="flex flex-wrap items-center gap-3 max-md:gap-y-3.5 max-md:pt-1.5">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="max-md:size-11"
          aria-label="Back to Skills"
          onClick={close}
          disabled={change.isPending}
        >
          <ChevronLeft />
        </Button>
        <div className="min-w-0 grow basis-52 wrap-anywhere max-md:order-last max-md:basis-full max-md:space-y-0.5">
          <h1 className="text-2xl font-semibold">
            {newVersion ? "New version of " : ""}
            {entry.name}
          </h1>
          <span className="block text-muted-foreground">
            {newVersion
              ? previous.commitSha.slice(0, 7) + " to " + entry.commitSha.slice(0, 7)
              : (live ? "Live" : stopped ? "Stopped" : restoring ? "Off" : "Draft") + " · By " + entry.publisher}
          </span>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
          {live || entry.status === "off" ? <TurnOff entry={entry} close={close} /> : null}
          {newVersion ? (
            <Button type="button" variant="outline" size="sm" onClick={close} disabled={change.isPending}>
              Not now
            </Button>
          ) : phone && current ? null : (
            saveButton
          )}
          {!live ? (
            <Button
              type="submit"
              name="publish"
              className="max-md:h-11 max-md:px-5 max-md:disabled:border-transparent max-md:disabled:shadow-none max-md:disabled:bg-track max-md:disabled:bg-none max-md:disabled:text-muted-foreground max-md:disabled:opacity-100"
              size="sm"
              disabled={blocked || change.isPending}
            >
              {action}
            </Button>
          ) : null}
        </div>
      </header>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      {requiresPass ? (
        <Card className="flex-row items-center gap-3 px-4 py-3">
          <TriangleAlert size={16} className="shrink-0 text-warning" />
          <div>
            <strong className="font-medium text-warning">Stopped for everyone</strong>
            <p className="wrap-anywhere max-md:text-muted-foreground">{entry.stopReason ?? previous?.stopReason}</p>
            <p>
              {stopped
                ? "You can turn it on after all checks pass."
                : "All checks must pass. Only the new version can run."}
            </p>
          </div>
        </Card>
      ) : null}
      {comparison.isError ? <p className="text-warning">Could not compare the files. Open this Skill again.</p> : null}
      {current && changes?.files && (changes.files.length > 0 || stopped) ? (
        <Card className="flex-row items-center gap-3 px-4 py-3">
          <TriangleAlert size={16} className="text-warning" />
          <div className="mr-auto">
            <strong className="font-medium text-warning">A new version is out</strong>
            <p>
              {!changes.files.length
                ? "No file changed"
                : changes.files.length === 1
                  ? "1 file changed"
                  : changes.files.length + " files changed"}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={change.isPending}
            onClick={() =>
              change.mutate(
                { action: "create", repo: entry.repo, path: entry.path, commitSha: changes.commitSha },
                { onSuccess: open, onError: (err) => setError(err.message) },
              )
            }
          >
            Review
          </Button>
        </Card>
      ) : null}
      {newVersion ? (
        <Card className="flex-row items-center gap-3 px-4 py-3">
          <TriangleAlert size={16} className="shrink-0 text-warning" />
          <div>
            <strong className="font-medium text-warning">The old check results do not count</strong>
            <p className="text-muted-foreground">Add the results for this version.</p>
          </div>
        </Card>
      ) : null}
      {!current && changes?.files ? <SkillChanges comparison={changes} fileCount={entry.fileCount} /> : null}
      {failed ? (
        <Card role="alert" className="flex-row items-center gap-3 px-4 py-3">
          <TriangleAlert size={16} className="text-warning" />
          <div>
            <strong className="font-medium text-warning">
              {live ? "Saving turns this Skill off" : "You can’t publish this Skill"}
            </strong>
            <p className="text-muted-foreground">
              {failed.name} failed. Users can’t install a Skill with a failed check.
            </p>
          </div>
        </Card>
      ) : null}
      {(live || (phone && stopped)) && entry.counts ? (
        <SkillActivity counts={entry.counts} phone={phone} stopped={stopped} />
      ) : null}
      <div className="grid grid-cols-1 items-start gap-3 max-md:gap-5 lg:grid-cols-2">
        {newVersion ? (
          <Card className="p-4 lg:col-start-2 lg:row-start-1">
            <h2 className="font-medium">What happens next</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-3">
              <dt className="text-muted-foreground">New Actions</dt>
              <dd className="text-right wrap-anywhere">
                {entry.actions
                  .filter((action) => !newVersion.actions.includes(action))
                  .map((action) => ACTION_CLASS_LABELS[action as ActionClass] ?? action)
                  .join(", ") || "None"}
              </dd>
              <dt className="text-muted-foreground">How they get it</dt>
              <dd className="text-right">They select Update</dd>
            </dl>
          </Card>
        ) : null}
        <Card className={newVersion ? "order-last p-4" : "p-4"}>
          <h2 className="font-medium">What Users see</h2>
          <label className={field}>
            Name
            <Input className={input} name="name" required maxLength={100} defaultValue={entry.name} />
          </label>
          <label className={field}>
            Short description
            <Input className={input} name="description" required maxLength={320} defaultValue={entry.description} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={field}>
              Topic
              <Select name="topic" defaultValue={entry.topic}>
                <SelectTrigger aria-label="Topic" className="h-10! w-full font-normal">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SKILL_TOPICS.map((topic) => (
                    <SelectItem key={topic} value={topic}>
                      {topic}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className={field}>
              Place
              <Input className={input} name="rank" type="number" min={1} required defaultValue={entry.rank} />
            </label>
          </div>
          <label className={field}>
            Installs on skills.sh
            <Input className={input} name="installs" type="number" min={0} required defaultValue={entry.installs} />
            <span className="text-xs font-normal text-muted-foreground">
              You entered this number on {skillDate(entry.installsAt)}
            </span>
          </label>
          <label className={field}>
            GitHub stars
            <Input className={input} name="stars" type="number" min={0} defaultValue={entry.stars ?? ""} />
            {entry.starsAt ? (
              <span className="text-xs font-normal text-muted-foreground">
                You entered this number on {skillDate(entry.starsAt)}
              </span>
            ) : null}
          </label>
        </Card>
        <div className={newVersion ? "order-first grid gap-3" : "grid gap-3 max-md:contents"}>
          <Card className="gap-3 p-4 max-md:order-first">
            <header>
              <h2 className="font-medium">Safety checks</h2>
              <p className="text-muted-foreground">
                {live || (phone && stopped) || newVersion
                  ? "For version " + entry.commitSha.slice(0, 7)
                  : "Copy the results from skills.sh"}
              </p>
            </header>
            {live && !failed && missingNotice ? (
              <p role="alert" className="text-warning">
                {missingNotice} Users can still install this Skill.
              </p>
            ) : null}
            {SKILL_CHECKS.map((name) => {
              const current = checks.find((item) => item.name === name);
              const other = checks.filter((item) => item.name !== name);
              const saved = entry.checks.find((item) => item.name === name);
              return (
                <div key={name} className="grid gap-2">
                  <label className="flex items-center justify-between gap-2">
                    <span>
                      {name}
                      {saved ? (
                        <span className="block text-xs text-muted-foreground">{skillDate(saved.date)}</span>
                      ) : null}
                    </span>
                    <Select
                      value={current?.result ?? "none"}
                      onValueChange={(value) => {
                        const result = results.find(([id]) => id === value)?.[0];
                        setChecks(result && result !== "none" ? [...other, { name, result }] : other);
                      }}
                    >
                      <SelectTrigger
                        aria-label={name}
                        className="h-9! max-md:h-[34px]! max-md:border-border max-md:shadow-none font-normal"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {results.map(([id, label, color]) => (
                          <SelectItem key={id} value={id}>
                            <span className="flex items-center gap-2">
                              {id !== "none" ? <span aria-hidden className={"size-2 rounded-full " + color} /> : null}
                              {label}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                  {current && current.result !== "pass" ? (
                    <Input
                      aria-label={name + " reason"}
                      placeholder="Reason (optional)"
                      maxLength={240}
                      value={current.reason ?? ""}
                      onChange={(event) => setChecks([...other, { ...current, reason: event.target.value }])}
                    />
                  ) : null}
                </div>
              );
            })}
          </Card>
          {newVersion ? null : <Source entry={entry} />}
        </div>
        {newVersion ? (
          <div className="order-last lg:col-start-2 lg:row-start-2">
            <Source entry={entry} />
          </div>
        ) : null}
      </div>
      {phone && current ? saveButton : null}
      <ActionDialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open) setConfirm(undefined);
        }}
        title={action + " " + (confirm?.name ?? entry.name) + "?"}
        description={("Users can add it now. " + missingNotice).trim()}
        primaryAction={{
          label: action,
          loading: change.isPending,
          onAction: () => {
            if (confirm) void save(confirm, true);
          },
        }}
      />
    </form>
  );
}
