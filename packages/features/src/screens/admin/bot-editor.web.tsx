import { loadBot } from "./load-bot";
import { BotStatus, useTestTime } from "./bot-status.web";
import { useState, type ReactNode } from "react";
import { ReadyDraft, readyTopics, type AdminBot, useAdminSkills, useChangeReadyBot } from "@duckbot/data";
import { APP_CATALOG, BotCharacter } from "@duckbot/domain";
import { ActionDialog, Button, Card, DuckAvatar, Input, Textarea, appLogo } from "@duckbot/ui";
import { ChevronDown, ChevronLeft, Plus, TriangleAlert } from "lucide-react";
import { useNavigation } from "../../navigation";
import { Logo } from "../settings/parts";

export function BotHeader({
  title,
  description,
  back,
  children,
}: {
  title: string;
  description: string;
  back: () => void;
  children: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="icon" className="size-9" aria-label="Go back" onClick={back}>
        <ChevronLeft />
      </Button>
      <div className="min-w-0 grow basis-52 wrap-anywhere">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <span className="text-muted-foreground">{description}</span>
      </div>
      <div className="flex flex-wrap gap-3 max-md:w-full max-md:justify-end">{children}</div>
    </header>
  );
}

const empty: ReadyDraft = {
  name: "",
  description: "",
  character: "code-bot",
  instructions: "",
  topic: "Start here",
  place: 1,
  examples: [],
  apps: [],
  skills: [],
  routines: [],
  limits: [],
};
const field = "grid gap-1.5 font-medium";
const control = "h-[38px]! rounded-full! text-sm! font-normal border-border! px-3";
function Text({
  label,
  value,
  update,
  long = false,
}: {
  label: string;
  value: string;
  update: (v: string) => void;
  long?: boolean;
}) {
  return (
    <label className={field}>
      {label}
      {long ? (
        <Textarea
          className="min-h-[116px] resize-none rounded-xl border-border! px-3 text-sm! font-normal"
          value={value}
          onChange={(e) => update(e.target.value)}
        />
      ) : (
        <Input className={control} value={value} onChange={(e) => update(e.target.value)} />
      )}
    </label>
  );
}
function Choice({
  label,
  value,
  update,
  children,
}: {
  label: string;
  value: string;
  update: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <label className={field}>
      {label}
      <span className="relative grid min-w-0">
        <select
          className={control + " min-w-0 appearance-none border bg-card pr-9!"}
          value={value}
          onChange={(e) => update(e.target.value)}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          size={16}
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground"
        />
      </span>
    </label>
  );
}

function Rows<T>({
  title,
  items,
  add,
  change,
  summary,
  fields,
  hint,
}: {
  title: string;
  items: T[];
  add: T;
  change: (items: T[]) => void;
  summary: (item: T) => ReactNode;
  fields: (item: T, set: (value: T) => void) => ReactNode;
  hint?: string;
}) {
  const [edit, setEdit] = useState<{ index: number; value: T }>();
  return (
    <Card className="gap-2 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-medium">{title}</h2>
          {hint && <p className="text-muted-foreground">{hint}</p>}
        </div>
        <Button
          size="icon"
          variant="outline"
          className="size-7"
          aria-label={"Add to " + title}
          onClick={() => setEdit({ index: items.length, value: add })}
        >
          <Plus />
        </Button>
      </div>
      {items.map((item, index) => (
        <button
          type="button"
          key={JSON.stringify(item) + index}
          className="flex items-center gap-3 rounded py-0.5 text-left wrap-anywhere hover:bg-muted"
          onClick={() => setEdit({ index, value: item })}
        >
          {summary(item)}
        </button>
      ))}
      {edit && (
        <ActionDialog
          open
          title={title}
          onOpenChange={(open) => {
            if (!open) setEdit(undefined);
          }}
          primaryAction={{
            label: "Done",
            onAction: () => {
              const next = items.slice();
              next[edit.index] = edit.value;
              change(next);
              setEdit(undefined);
            },
          }}
        >
          <div className="grid gap-3">
            {fields(edit.value, (value) => setEdit({ ...edit, value }))}
            {edit.index < items.length && (
              <Button
                variant="outline"
                onClick={() => {
                  change(items.filter((_, i) => i !== edit.index));
                  setEdit(undefined);
                }}
              >
                Remove
              </Button>
            )}
          </div>
        </ActionDialog>
      )}
    </Card>
  );
}
const right = "ml-auto shrink-0 text-muted-foreground";
export function BotEditor({ bot }: { bot?: AdminBot }) {
  const nav = useNavigation();
  const catalog = useAdminSkills();
  const skills = catalog.data ?? [];
  const [draft, setDraft] = useState(bot?.draft ?? empty);
  const [changes, setChanges] = useState("");
  const [error, setError] = useState("");
  const change = useChangeReadyBot();
  const busy = change.isPending;
  const update = (patch: Partial<ReadyDraft>) => setDraft({ ...draft, ...patch });
  const dirty = !bot || JSON.stringify(draft) !== JSON.stringify(bot.draft);
  const version = (bot?.version ?? 1) + Number(!!bot?.live);
  const live = version - 1;
  const holders = bot?.holders === 1 ? "One User has this Bot and" : `The ${bot?.holders ?? 0} Users who have this Bot`;
  const test = dirty ? null : bot?.test;
  const when = useTestTime(test?.at);
  const failed = test?.results.filter((result) => !result.passed).length;
  const path = "/admin/bots";
  const current = path + "/" + bot?.id;
  const ready =
    !!bot &&
    !bot.live &&
    !!test &&
    !failed &&
    draft.skills.every((id) => {
      const skill = skills.find((s) => s.id === id);
      return skill?.status === "live" && skill.checks.length && skill.checks.every((c) => c.result === "pass");
    });
  async function save(run: boolean) {
    const parsed = ReadyDraft.safeParse(draft);
    if (!parsed.success) {
      setError(
        "Check " +
          (parsed.error.issues[0]?.path.join(" ") || "the draft") +
          ". Each Bot needs an example question and an expected phrase.",
      );
      return;
    }
    setError("");
    try {
      const saved = !bot
        ? await change.mutateAsync({ action: "create", draft: parsed.data })
        : dirty || bot.live
          ? await change.mutateAsync({ action: "save", id: bot.id, revision: bot.revision, draft: parsed.data })
          : bot;
      if (run) await change.mutateAsync({ action: "test", id: saved.id, revision: saved.revision });
      nav.navigate(path + "/" + saved.id + (run ? "/test" : ""));
    } catch {
      setError("Could not save or test this Bot. Open it again.");
    }
  }
  return (
    <div className="grid gap-6">
      <BotHeader
        title={draft.name || "New Bot"}
        description={
          bot?.off
            ? `Off. You edit version ${version}.`
            : live
              ? `Version ${live} is live. You edit version ${version}.`
              : "Draft version 1"
        }
        back={() => nav.navigate(path)}
      >
        {bot && live > 0 && !bot.off && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || dirty}
            onClick={() => nav.navigate(path + "?off=" + bot.id)}
          >
            Turn off
          </Button>
        )}
        {dirty && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void save(false)}>
            Save
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void save(true)}>
          {busy ? "Working…" : "Run test"}
        </Button>
        <Button size="sm" disabled={busy || !ready} onClick={() => nav.navigate(current + "?publish=1")}>
          Publish
        </Button>
      </BotHeader>
      {(error || change.error) && <p role="alert">{change.error?.message || error}</p>}
      <fieldset disabled={busy} className="grid min-w-0 items-start gap-3 lg:grid-cols-2">
        <div className="grid min-w-0 gap-3">
          <Card className="gap-4 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <DuckAvatar character={draft.character} size={48} />
              <div className="grow">
                <h2 className="font-medium">What Users see</h2>
                <p className="text-muted-foreground">Picture and text of the card</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  update({
                    character:
                      BotCharacter.options[
                        (BotCharacter.options.indexOf(draft.character) + 1) % BotCharacter.options.length
                      ]!,
                  })
                }
              >
                Change picture
              </Button>
            </div>
            {!bot && draft === empty && (
              <label className={field}>
                Load a Duck Bot draft
                <input
                  type="file"
                  accept=".json"
                  disabled={!catalog.data}
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    try {
                      setDraft(loadBot(JSON.parse(await file.text()), skills));
                      setError("");
                    } catch {
                      setError("Check the draft file. Each Skill must be live and pass its checks.");
                    }
                  }}
                />
              </label>
            )}
            <Text label="Name" value={draft.name} update={(name) => update({ name })} />
            <Text
              label="Short description"
              value={draft.description}
              update={(description) => update({ description })}
            />
            <Text
              label="Bot details"
              value={draft.details ?? ""}
              update={(details) => update({ details: details || undefined })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Choice
                label="Topic"
                value={draft.topic}
                update={(topic) => update({ topic: topic as ReadyDraft["topic"] })}
              >
                {readyTopics.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Choice>
              <Choice label="Place" value={String(draft.place)} update={(value) => update({ place: Number(value) })}>
                {Array.from({ length: 999 }, (_, index) => (
                  <option key={index + 1}>{index + 1}</option>
                ))}
              </Choice>
            </div>
            <Text
              long
              label="Instructions"
              value={draft.instructions}
              update={(instructions) => update({ instructions })}
            />
          </Card>
          <Rows
            title="Limits"
            items={draft.limits}
            add=""
            change={(limits) => update({ limits })}
            summary={(v) => v}
            fields={(value, set) => <Text label="Limit" value={value} update={set} />}
          />
        </div>
        <div className="grid min-w-0 gap-3">
          {test && nav.search["publish"] !== "1" && (
            <Card className="flex-row items-center gap-3 px-4 py-3">
              {!!failed && <TriangleAlert className="text-warning" size={16} />}
              <div className="grow">
                <p className={failed ? "text-warning" : ""}>
                  {failed ? `${failed} of ${test.results.length} questions failed` : "All questions passed"}
                </p>
                <p className="text-muted-foreground">
                  Version {bot?.version}, {when}.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => nav.navigate(current + "/test")}>
                See test
              </Button>
            </Card>
          )}
          <Rows
            title="Example questions"
            items={draft.examples}
            add={{ question: "", expected: "", fixture: "" }}
            change={(examples) => update({ examples })}
            summary={(e) => e.question}
            fields={(e, set) => (
              <>
                <Text label="Question" value={e.question} update={(question) => set({ ...e, question })} />
                <Text
                  label="Expected phrase in the answer"
                  value={e.expected}
                  update={(expected) => set({ ...e, expected })}
                />
                <Text
                  long
                  label="Sample data only. Do not enter private data."
                  value={e.fixture}
                  update={(fixture) => set({ ...e, fixture })}
                />
              </>
            )}
          />
          <Rows<ReadyDraft["apps"][number]>
            title="Apps"
            items={draft.apps}
            add={{ toolkit: "gmail", need: "Needed" }}
            change={(apps) => update({ apps })}
            summary={(a) => (
              <>
                <Logo app={appLogo(a.toolkit)} name={a.toolkit} />
                {APP_CATALOG.find((x) => x.toolkit === a.toolkit)?.name}
                <span className={right}>{a.need}</span>
              </>
            )}
            fields={(a, set) => (
              <>
                <Choice label="App" value={a.toolkit} update={(toolkit) => set({ ...a, toolkit })}>
                  {APP_CATALOG.map((x) => (
                    <option key={x.toolkit} value={x.toolkit}>
                      {x.name}
                    </option>
                  ))}
                </Choice>
                <Choice
                  label="Access"
                  value={a.need}
                  update={(need) => set({ ...a, need: need === "Needed" ? "Needed" : "Optional" })}
                >
                  <option>Needed</option>
                  <option>Optional</option>
                </Choice>
                <Text
                  label="What the App does"
                  value={a.purpose ?? ""}
                  update={(purpose) => set({ ...a, purpose: purpose || undefined })}
                />
              </>
            )}
          />
          <Rows
            title="Skills"
            hint="Each Skill must pass its checks first"
            items={draft.skills}
            add={skills[0]?.id ?? ""}
            change={(ids) => update({ skills: ids })}
            summary={(id) => {
              const skill = skills.find((s) => s.id === id);
              return (
                <>
                  {skill?.name ?? "Missing Skill"}
                  <span className={right}>
                    {!skill?.checks.length ? (
                      "No results"
                    ) : skill.status !== "live" || skill.checks.some((c) => c.result !== "pass") ? (
                      "Needs review"
                    ) : (
                      <BotStatus tone="passed">{skill.checks.length} passed</BotStatus>
                    )}
                  </span>
                </>
              );
            }}
            fields={(id, set) => (
              <Choice label="Skill version" value={id} update={set}>
                {skills.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.commitSha.slice(0, 7)} · {s.status}
                  </option>
                ))}
              </Choice>
            )}
          />
          <Rows
            title="Routines"
            items={draft.routines}
            add={{ title: "", prompt: "", schedule: "0 9 * * *", timezone: "UTC" }}
            change={(routines) => update({ routines })}
            summary={(r) => (
              <>
                {r.title}
                <span className={right}>Off at the start</span>
              </>
            )}
            fields={(r, set) => (
              <>
                <Text label="Title" value={r.title} update={(title) => set({ ...r, title })} />
                <Text label="Instructions" value={r.prompt} update={(prompt) => set({ ...r, prompt })} />
                <Text label="Schedule (cron)" value={r.schedule} update={(schedule) => set({ ...r, schedule })} />
                <Text label="Time zone" value={r.timezone} update={(timezone) => set({ ...r, timezone })} />
              </>
            )}
          />
        </div>
      </fieldset>
      {bot && ready && nav.search["publish"] === "1" && (
        <ActionDialog
          wide
          open
          title={`Publish version ${version}?`}
          description={
            bot.holders
              ? `New Users get version ${version}. ${holders} can select Update.`
              : `New Users get version ${version}.`
          }
          onOpenChange={(open) => {
            if (!open) nav.navigate(current);
          }}
          error={change.error?.message}
          primaryAction={{
            label: "Publish",
            loading: busy,
            disabled: !changes.trim(),
            onAction: () =>
              change.mutate(
                { action: "publish", id: bot.id, revision: bot.revision, changes },
                { onSuccess: () => nav.navigate(path) },
              ),
          }}
        >
          <Text label="What changed" value={changes} update={setChanges} />
          <p className="-mt-2 text-xs text-muted-foreground">Users read this before they update</p>
        </ActionDialog>
      )}
    </div>
  );
}
