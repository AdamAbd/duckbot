import {
  queryKeys,
  useApiClient,
  useBotShare,
  useBotSettings,
  useRoutines,
  useSkills,
  type RouteBody,
  type RouteResponse,
} from "@duckbot/data";
import { useQueryClient } from "@tanstack/react-query";
import { APP_CATALOG, allowsSkillVersion, appName, type Bot } from "@duckbot/domain";
import { ActionDialog, Box, Text, Button, Icon, ListCard, ListRow, SectionHeader, copyText, toast } from "@duckbot/ui";
import { BookOpen, RefreshCw, Link, ShieldCheck, Share, UserRound, X, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NotReady, SearchField } from "../parts";

type Check = Extract<RouteResponse<"changeShare">, { action: "check" }>;
type Issue = Check["issues"][number];
function key(issue: Issue) {
  return issue.section + "/" + issue.kind;
}
function count(n: number, noun: string) {
  return n + " " + noun + (n === 1 ? "" : "s");
}

export function BotSharing({ bot, open, setOpen }: { bot: Bot; open: boolean; setOpen: (value: boolean) => void }) {
  const [update, setUpdate] = useState<RouteResponse<"getShare">>(null);
  const state = useBotShare(bot.slug, bot.id);
  const link = state.data;
  if (link === undefined) return <NotReady queries={[state]} rows={1} />;
  async function copy(url: string) {
    if (await copyText(url)) toast.success("Link copied", { id: "sharing-" + bot.id });
    else toast.error("Could not copy the link.");
  }
  return (
    <Box className="flex flex-col gap-2">
      <SectionHeader title="Sharing" />
      <ListCard>
        {link ? (
          <>
            <ListRow
              media={<Icon as={Link} className="size-4" />}
              title="Shared with a link"
              description={link.copies === 1 ? "1 person added a copy" : link.copies + " people added a copy"}
              actions={
                <Button size="sm" variant="outline" onClick={() => void copy(link.url)}>
                  Copy link
                </Button>
              }
            />
            <ListRow
              media={<Icon as={RefreshCw} className="size-4" />}
              title="Update the shared version"
              description="People can choose when to update their copies."
              onSelect={() => setUpdate(link)}
              chevron
            />
            <ListRow
              media={<Icon as={X} className="size-4" />}
              title="Stop sharing"
              onSelect={() => {
                toast.dismiss("sharing-" + bot.id);
                setOpen(true);
              }}
              chevron
            />
          </>
        ) : (
          <ListRow
            media={<Icon as={Share} className="size-4" />}
            title="Share this Bot"
            description="Others get their own copy"
            onSelect={() => setOpen(true)}
            chevron
          />
        )}
      </ListCard>
      {update ? (
        <ShareDialog
          bot={bot}
          link={null}
          update={update}
          close={() => setUpdate(null)}
          refresh={() => void state.refetch()}
        />
      ) : open ? (
        <ShareDialog bot={bot} link={link} close={() => setOpen(false)} refresh={() => void state.refetch()} />
      ) : null}
    </Box>
  );
}

function ShareDialog({
  bot,
  link,
  update,
  close,
  refresh,
}: {
  bot: Bot;
  link: RouteResponse<"getShare">;
  update?: NonNullable<RouteResponse<"getShare">>;
  close: () => void;
  refresh: () => void;
}) {
  const api = useApiClient();
  const qc = useQueryClient();
  const skills = useSkills();
  const settings = useBotSettings(bot.slug);
  const routines = useRoutines({ bot: bot.slug });
  const enabled = skills.data?.filter(
    (skill) => skill.source !== "upload" && settings.data && allowsSkillVersion(settings.data, skill),
  );
  const [search, setSearch] = useState("");
  const [apps, setApps] = useState<string[]>(update?.apps ?? []);
  const options = search.trim()
    ? APP_CATALOG.filter(
        (app) => app.name.toLowerCase().includes(search.trim().toLowerCase()) && !apps.includes(app.toolkit),
      ).slice(0, 5)
    : [];
  const [review, setReview] = useState<Check>();
  const [removed, setRemoved] = useState<string[]>([]);
  const [phase, setPhase] = useState<"idle" | "checking" | "saving">("idle");
  const [error, setError] = useState<string>();
  const cancelled = useRef(false);
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);
  function cancel() {
    cancelled.current = true;
    close();
  }
  async function submit(body: RouteBody<"changeShare">) {
    setError(undefined);
    setPhase(body.action === "check" ? "checking" : "saving");
    try {
      if (body.action === "publish" && update) body = { ...body, update: { id: update.id, version: update.version } };
      const result = await api.changeShare(bot.slug, body.action !== "stop" && apps.length ? { ...body, apps } : body);
      if (cancelled.current) return;
      if (result.action === "saved") {
        void qc.invalidateQueries({ queryKey: queryKeys.bots });
        if (update) toast.success("Shared version updated", { id: "sharing-" + bot.id });
        refresh();
        close();
        return;
      }
      if (!result.issues.length) {
        await submit({ action: "publish", revision: result.revision, remove: [] });
        return;
      }
      setReview(result);
      setPhase("idle");
    } catch {
      if (cancelled.current) return;
      setError("Could not confirm sharing. Try again.");
      setReview(undefined);
      setRemoved([]);
      setPhase("idle");
      refresh();
    }
  }
  const saving = phase === "saving";
  const checking = phase === "checking";
  const remaining = review?.issues.filter((item) => !removed.includes(key(item))) ?? [];
  const required = remaining.some((issue) => issue.required);
  const ready = enabled && settings.data && routines.data;
  const publish = (remove: string[]) => {
    if (review) void submit({ action: "publish", revision: review.revision, remove });
  };
  return (
    <ActionDialog
      wide
      open
      onOpenChange={(next) => {
        if (!next) cancel();
      }}
      title={
        link
          ? "Stop sharing " + bot.name + "?"
          : review
            ? "Check this before you share"
            : update
              ? "Update the shared version?"
              : "Share " + bot.name + "?"
      }
      description={
        link
          ? link.copies === 0
            ? "The link stops working. Existing copies stay with the people who added them."
            : link.copies === 1
              ? "The link stops working. The person who added a copy keeps it."
              : `The link stops working. The ${link.copies} copies that people already have stay with them.`
          : review
            ? "Remove private text from this copy only. Your Bot stays the same."
            : update
              ? "The link stays the same. Each person can review the changes before they update."
              : "Anyone with the link can sign in to see this Bot."
      }
      error={error}
      danger={!!review && remaining.length > 0}
      primaryAction={{
        label: link
          ? "Stop sharing"
          : review && remaining.length
            ? remaining.length === 1
              ? "Remove"
              : "Remove all"
            : checking
              ? "Checking…"
              : update
                ? "Update"
                : "Create link",
        disabled: checking || (!link && !ready),
        loading: saving,
        loadingLabel: link ? "Stopping…" : update ? "Updating…" : "Creating…",
        onAction: () => {
          if (link) void submit({ action: "stop", id: link.id });
          else if (review) publish(review.issues.map(key));
          else void submit({ action: "check" });
        },
      }}
      secondaryAction={
        review && remaining.length && !required
          ? { label: "Share anyway", disabled: saving, onAction: () => publish(removed) }
          : undefined
      }
    >
      {link ? null : review ? (
        <ListCard>
          {review.issues.map((issue) => {
            const id = key(issue);
            const done = removed.includes(id);
            return (
              <ListRow
                key={id}
                title={issue.kind}
                description={done ? "Removed" : issue.required ? "Must remove · " + issue.section : issue.section}
                actions={
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => setRemoved(done ? removed.filter((v) => v !== id) : [...removed, id])}
                  >
                    {done ? "Undo" : "Remove"}
                  </Button>
                }
              />
            );
          })}
        </ListCard>
      ) : (
        <>
          <Box className="flex flex-col gap-2">
            <Text className="text-sm text-muted-foreground">People with the link can see your display name.</Text>
            <SectionHeader title="They get" />
            <ListCard>
              <ListRow media={<Icon as={UserRound} className="size-4" />} title="Name, picture and instructions" />
              <ListRow
                media={
                  <Icon
                    as={checking ? LoaderCircle : BookOpen}
                    className={checking ? "size-4 animate-spin" : "size-4"}
                  />
                }
                title={
                  ready
                    ? count(enabled.length, "Skill") + " and " + count(routines.data.routines.length, "Routine")
                    : "Skills and Routines"
                }
              />
            </ListCard>
          </Box>
          <Box className="flex flex-col gap-2">
            <SectionHeader title="Apps this Bot needs (optional)" />
            <SearchField placeholder="Find an App" value={search} onChange={setSearch} />
            {apps.length || options.length ? (
              <ListCard>
                {apps.map((app) => (
                  <ListRow
                    key={app}
                    title={appName(app)}
                    actions={
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={checking}
                        onClick={() => setApps(apps.filter((item) => item !== app))}
                      >
                        Remove
                      </Button>
                    }
                  />
                ))}
                {options.map((app) => (
                  <ListRow
                    key={app.toolkit}
                    title={app.name}
                    actions={
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={checking}
                        onClick={() => {
                          setApps([...apps, app.toolkit]);
                          setSearch("");
                        }}
                      >
                        Add
                      </Button>
                    }
                  />
                ))}
              </ListCard>
            ) : null}
          </Box>
          <Box className="flex flex-col gap-2">
            <SectionHeader title="Never shared" />
            <ListCard>
              <ListRow
                media={<Icon as={ShieldCheck} className="size-4" />}
                title="Chats, Memory, Vault, accounts and files"
                description="Uploaded Skills and Skills made by a Bot stay private."
              />
            </ListCard>
          </Box>
        </>
      )}
    </ActionDialog>
  );
}
