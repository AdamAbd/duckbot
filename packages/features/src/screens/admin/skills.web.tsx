import { AdminBack } from "./admin-back.web";
import { useState } from "react";
import { useAdminSkills, useInstallSource, useChangeCatalog, useRepositorySkills } from "@duckbot/data";
import type { AdminSkill, SkillRepository } from "@duckbot/domain";
import {
  ActionDialog,
  Button,
  Card,
  InlineEmpty,
  Input,
  Switch,
  useIsMobile,
  ListCard,
  ListRow,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@duckbot/ui";
import { ChevronRight, Plus, Search } from "lucide-react";
import { parseSkillLink } from "../settings/skill-link";
import { SkillEditor } from "./skill-editor.web";

function AddSkill({ close, open }: { close: () => void; open: (entry: AdminSkill) => void }) {
  const [link, setLink] = useState("");
  const [repo, setRepo] = useState<SkillRepository>();
  const [path, select] = useState("");
  const [error, setError] = useState("");
  const find = useRepositorySkills();
  const create = useChangeCatalog();
  const busy = find.isPending || create.isPending;
  function submit() {
    if (busy) return;
    setError("");
    if (repo) {
      create.mutate(
        { action: "create", repo: repo.repo, path, commitSha: repo.commitSha },
        { onSuccess: open, onError: (err) => setError(err.message) },
      );
      return;
    }
    const input = parseSkillLink(link);
    if (!input || input.source !== "github" || !link.includes("/")) {
      setError("Paste a GitHub link.");
      return;
    }
    find.mutate(input, {
      onSuccess: (result) => {
        if (!result.paths.length) {
          setError("No Skill here. The repository needs a SKILL.md file.");
          return;
        }
        setRepo(result);
        select(result.paths.includes(input.path) ? input.path : result.paths[0]!);
      },
      onError: (err) => setError(err.message),
    });
  }
  return (
    <ActionDialog
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
      title="Add a Skill"
      description="Paste a GitHub link. Duck Bot reads the files and saves a draft."
      primaryAction={{
        label: repo ? "Save draft" : "Find Skills",
        loading: busy,
        disabled: !link.trim(),
        onAction: submit,
      }}
    >
      <label className="grid gap-1.5 font-medium">
        GitHub link
        <Input
          className="rounded-full font-normal"
          aria-label="GitHub link"
          disabled={busy}
          value={link}
          aria-invalid={!!error}
          onChange={(event) => {
            setLink(event.target.value);
            setRepo(undefined);
            setError("");
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit();
          }}
        />
        {error ? (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        ) : null}
      </label>
      {repo ? (
        <Card className="max-h-64 gap-0 divide-y overflow-y-auto px-3 py-0">
          {repo.paths.map((folder) => (
            <label className="flex items-center gap-3 py-3" key={folder}>
              <input
                type="radio"
                name="folder"
                disabled={busy}
                checked={path === folder}
                value={folder}
                onChange={() => select(folder)}
                className="size-4 accent-primary"
              />
              <span className="min-w-0 wrap-anywhere">
                <strong className="font-medium">{folder.split("/").at(-1) || repo.repo}</strong>
                <span className="block text-muted-foreground">{folder ? folder + "/" : ""}SKILL.md</span>
              </span>
            </label>
          ))}
        </Card>
      ) : null}
    </ActionDialog>
  );
}
const labels = { draft: "Draft", off: "Off", stopped: "Stopped", live: "Live" };
const columns =
  "grid grid-cols-[1.7rem_1fr_3rem] items-center gap-2 md:grid-cols-[3rem_2fr_1fr_0.6fr_1fr_1fr_0.6fr_1rem]";
function CheckSummary({ checks }: { checks: AdminSkill["checks"] }) {
  const failed = checks.filter((check) => check.result === "fail").length;
  const warnings = checks.filter((check) => check.result === "warn").length;
  if (failed) return <span className="text-destructive">{failed} failed</span>;
  if (warnings || !checks.length)
    return (
      <span className="text-warning">
        {warnings ? warnings + " warning" + (warnings > 1 ? "s" : "") : "No results"}
      </span>
    );
  return <span>{checks.length} passed</span>;
}

function PhoneStatus({ entry }: { entry: AdminSkill }) {
  const { checks, status } = entry;
  const failed = checks.some((check) => check.result === "fail");
  const warning = !checks.length || checks.some((check) => check.result === "warn");
  const issue = status === "live" && (failed || warning);
  const tone = failed ? "text-destructive" : "text-warning";
  return (
    <span className={"flex items-center gap-1.5 " + (issue ? tone : "text-foreground")}>
      <span
        aria-hidden
        className={
          "size-2 rounded-full " + (issue ? "bg-current" : status === "live" ? "bg-green-500" : "bg-muted-foreground")
        }
      />
      {issue ? <CheckSummary checks={checks} /> : labels[status]}
    </span>
  );
}

export function AdminSkills() {
  const phone = useIsMobile();
  const catalog = useAdminSkills();
  const source = useInstallSource();
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, edit] = useState<AdminSkill>();
  const entries = catalog.data ?? [];
  const visible = entries.filter(
    (entry) =>
      (filter === "All" || filter === entry.status) &&
      [entry.name, entry.publisher, entry.topic, entry.repo, entry.path]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const count = (status: AdminSkill["status"]) => entries.filter((item) => item.status === status).length;
  const installSwitch = entries[0]?.counts ? (
    <label className="flex items-center gap-3">
      Use Duck Bot installs for all Skills
      <Switch
        aria-label="Use Duck Bot installs for all Skills"
        checked={entries[0].counts.counted}
        disabled={source.isPending}
        onCheckedChange={(on: boolean) => source.mutate(on)}
      />
    </label>
  ) : null;
  if (editing) {
    const previous = entries.find(
      (item) =>
        item.id !== editing.id &&
        item.repo === editing.repo &&
        item.path === editing.path &&
        (item.status === "live" || item.status === "stopped"),
    );
    return (
      <SkillEditor key={editing.id} entry={editing} previous={previous} open={edit} close={() => edit(undefined)} />
    );
  }
  return (
    <>
      {phone ? <AdminBack /> : null}
      <div className="grid grid-cols-1 gap-5 md:gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">Skills</h1>
            <p className="max-md:sr-only md:mt-1 md:text-muted-foreground">
              {count("live")} live, {count("draft")} draft, {count("off")} off, {count("stopped")} stopped
            </p>
          </div>
          {!phone ? installSwitch : null}
        </header>
        {source.isError ? <p role="alert">Could not change the install counts. Try again.</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={filter} onValueChange={setFilter}>
            <TabsList aria-label="Status" className="h-9!">
              {Object.entries({ All: "All", live: "Live", draft: "Drafts", off: "Off", stopped: "Stopped" }).map(
                ([value, label]) => (
                  <TabsTrigger className="h-[30px]! px-3! border-0" value={value} key={value}>
                    {label}
                  </TabsTrigger>
                ),
              )}
            </TabsList>
          </Tabs>
          <div className="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-10 max-md:flex max-md:gap-2 max-md:bg-background max-md:px-4 max-md:py-3 md:contents">
            <div className="relative w-64 max-w-full max-md:flex-1 md:ml-auto">
              <Search aria-hidden size={16} className="absolute top-3.5 md:top-2.5 left-2.5 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search Skills"
                placeholder="Search Skills"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-11 md:h-9 rounded-full border-0 max-md:bg-track max-md:text-sm md:bg-input-fill pl-8"
              />
            </div>
            {entries.length ? (
              <Button
                size="icon"
                className="max-md:size-11"
                variant="outline"
                aria-label="Add a Skill"
                onClick={() => setAdding(true)}
              >
                <Plus />
              </Button>
            ) : null}
          </div>
        </div>
        {catalog.isPending ? (
          <p>Loading Skills…</p>
        ) : catalog.isError ? (
          <InlineEmpty title="Skills did not load">
            <Button variant="outline" onClick={() => void catalog.refetch()}>
              Try again
            </Button>
          </InlineEmpty>
        ) : !entries.length ? (
          <InlineEmpty title="No Skills yet">
            <Button onClick={() => setAdding(true)}>Add a Skill</Button>
          </InlineEmpty>
        ) : !visible.length ? (
          <InlineEmpty title="No Skills match" />
        ) : phone ? (
          <ListCard className="bg-raised">
            {visible.map((item) => (
              <ListRow
                key={item.id}
                className="py-3 wrap-anywhere [&_[data-slot=item-actions]]:gap-3 [&_[data-slot=item-actions]]:text-muted-foreground"
                title={item.name}
                actionLabel={item.name}
                description={
                  item.status === "draft" || !item.counts
                    ? "By " + item.publisher
                    : item.counts.added.toLocaleString() + " added"
                }
                value={<PhoneStatus entry={item} />}
                chevron
                onSelect={() => edit(item)}
              />
            ))}
          </ListCard>
        ) : (
          <Card className="gap-0 divide-y px-4 py-2">
            <div className={columns + " py-2 text-xs text-muted-foreground"}>
              <span>Place</span>
              <span>Skill</span>
              <span className="hidden md:block">Topic</span>
              <span className="hidden md:block">Added</span>
              <span className="hidden md:block">Used this week</span>
              <span className="hidden md:block">Checks</span>
              <span>Status</span>
            </div>
            {visible.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-label={item.name}
                className={columns + " py-3 text-left hover:bg-muted"}
                onClick={() => edit(item)}
              >
                <span>{item.status === "live" ? item.rank : "–"}</span>
                <span className="min-w-0 wrap-anywhere">
                  <strong className="font-medium">{item.name}</strong>
                  <span className="block text-muted-foreground">By {item.publisher}</span>
                </span>
                <span className="hidden text-muted-foreground md:block">{item.topic}</span>
                <span className="hidden md:block">
                  {item.status === "draft" ? "–" : (item.counts?.added.toLocaleString() ?? "–")}
                </span>
                <span className="hidden md:block">
                  {item.status === "draft" ? "–" : (item.counts?.used.toLocaleString() ?? "–")}
                </span>
                <span className="hidden md:block">
                  <CheckSummary checks={item.checks} />
                </span>
                <span>{labels[item.status]}</span>
                <ChevronRight className="hidden md:block" size={16} />
              </button>
            ))}
          </Card>
        )}
        {phone ? <div className="pb-16">{installSwitch}</div> : null}
        {adding ? (
          <AddSkill
            close={() => setAdding(false)}
            open={(item) => {
              setAdding(false);
              edit(item);
            }}
          />
        ) : null}
      </div>
    </>
  );
}
