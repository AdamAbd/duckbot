import {
  useApiClient,
  useBots,
  useInstallSkill,
  useRemoveSkill,
  useReviewSkill,
  useReviewSkillUpdate,
  useSkills,
} from "@duckbot/data";
import type { ActionClass, Skill, SkillReview } from "@duckbot/domain";
import {
  Box,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldError,
  Icon,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  ListSection,
  Text,
  InlineEmpty,
  SectionHeader,
} from "@duckbot/ui";
import { useForm } from "@tanstack/react-form";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Ellipsis, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useHeaderAction } from "../header";
import { ConfirmDialog, ErrorState, LoadingRows, SearchField, errorMessage, submitOnEnter } from "../parts";
import { looksLikeLink, parseSkillLink } from "../skill-link";

/** A review lives in the query cache between `Add a skill` and the review page (1 hour). */
export const skillReviewKey = (slug: string) => ["skills", "review", slug] as const;

function reviewError(error: unknown) {
  const message = errorMessage(error);
  return /^Something went wrong/i.test(message)
    ? "Could not review this Skill. Paste a GitHub folder link that contains one SKILL.md and try again."
    : message;
}

function useStartReview(onReady: (slug: string) => void) {
  const qc = useQueryClient();
  const review = useReviewSkill();
  const [from, setFrom] = useState<string | null>(null);
  const update = useReviewSkillUpdate();
  const keep = (r: SkillReview) => {
    qc.setQueryData(skillReviewKey(r.slug), r);
    onReady(r.slug);
  };
  return {
    reset: () => {
      review.reset();
      update.reset();
    },
    /** `example`: the name on an example button. */
    fromLink: (next: string, example: string | null = null) => {
      const input = parseSkillLink(next);
      if (!input || review.isPending || update.isPending) return false;
      setFrom(example);
      review.mutate(input, { onSuccess: keep });
      return true;
    },
    forUpdate: (slug: string) => {
      if (!review.isPending && !update.isPending) update.mutate(slug, { onSuccess: keep });
    },
    pending: review.isPending || update.isPending,
    /** The server checks the link in the field. */
    checkingLink: review.isPending && from === null,
    /** The example that the server checks now. */
    checkingExample: review.isPending ? from : null,
    error: review.error ?? update.error,
  };
}

/** Which Bots use each Skill (everything is on unless a Bot turned it off). */
function useSkillUsers(): Map<string, string[]> | null {
  const api = useApiClient();
  const bots = useBots();
  const settings = useQueries({
    queries: (bots.data ?? []).map((b) => ({
      queryKey: ["bots", b.slug, "settings"],
      queryFn: () => api.getBotSettings(b.slug),
    })),
  });
  if (!bots.data || settings.some((s) => !s.data)) return null;
  return new Map(bots.data.map((b, i) => [b.slug, settings[i]?.data?.disabledSkills ?? []]));
}

function usedBy(skill: Skill, bots: { slug: string; name: string }[], off: Map<string, string[]> | null): string {
  if (!off) return "";
  const names = bots.filter((b) => !(off.get(b.slug) ?? []).includes(skill.slug)).map((b) => b.name);
  if (names.length === 0) return "No Bot uses it yet";
  if (names.length === 1) return `Used by ${names[0]}`;
  return `Used by ${names.length} Bots`;
}

export function SkillsPage({ onAdd, onReview }: { onAdd: (link?: string) => void; onReview: (slug: string) => void }) {
  const skills = useSkills();
  const bots = useBots();
  const off = useSkillUsers();
  const remove = useRemoveSkill();
  const start = useStartReview(onReview);
  const [q, setQ] = useState("");
  const [confirm, setConfirm] = useState<Skill | null>(null);

  if (skills.isPending) return <LoadingRows rows={4} />;
  if (skills.isError) return <ErrorState error={skills.error} onRetry={() => skills.refetch()} />;
  const query = q.trim().toLowerCase();
  const isLink = looksLikeLink(q) && parseSkillLink(q) !== null;
  const shown = skills.data.filter(
    (s) => !query || isLink || `${s.name} ${s.description}`.toLowerCase().includes(query),
  );
  const botList = (bots.data ?? []).map((b) => ({ slug: b.slug, name: b.name }));

  return (
    <Box className="flex flex-col gap-4">
      <Box className="flex flex-row items-center gap-2">
        <SearchField
          value={q}
          onChange={(value) => {
            start.reset();
            setQ(value);
          }}
          placeholder="Search skills, or paste a GitHub link"
        />
        <Button variant="outline" size="sm" onClick={() => onAdd()}>
          <Icon as={Plus} />
          Add skill
        </Button>
      </Box>
      {isLink ? (
        <ListSection
          items={[
            {
              id: "link",
              title: q.trim(),
              description: "Check every file before it installs",
              actions: (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={start.pending}
                  loading={start.checkingLink}
                  loadingLabel="Checking…"
                  onClick={() => start.fromLink(q)}
                >
                  Review
                </Button>
              ),
            },
          ]}
        />
      ) : null}
      {start.error ? <Text className="text-sm text-destructive">{reviewError(start.error)}</Text> : null}
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Installed" count={skills.data.length} />
        {shown.length === 0 ? (
          <Text className="text-sm text-muted-foreground">
            {skills.data.length === 0 ? "No skills yet. Add one from GitHub or skills.sh." : "No skills match."}
          </Text>
        ) : (
          <Box className="grid grid-cols-2 gap-x-4">
            {shown.map((s) => (
              <Item key={s.slug} size="sm" className="px-0 py-1.5" data-testid={`skill-${s.slug}`}>
                <ItemContent className="min-w-0">
                  <ItemTitle>{s.name}</ItemTitle>
                  <ItemDescription className="truncate">{usedBy(s, botList, off) || s.description}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button variant="ghost" size="icon-sm" aria-label={`${s.name} options`}>
                          <Icon as={Ellipsis} />
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => start.forUpdate(s.slug)}>Check for update</DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(s)}>
                        Remove
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </ItemActions>
              </Item>
            ))}
          </Box>
        )}
      </Box>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => (o ? undefined : setConfirm(null))}
        title={`Remove ${confirm?.name ?? ""}?`}
        description="Its files leave Duck Bot and no Bot can use it."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : null}
        onConfirm={() => confirm && remove.mutate(confirm.slug, { onSuccess: () => setConfirm(null) })}
      />
    </Box>
  );
}

const EXAMPLES = ["ponytail", "grill-me"];

export function AddSkillPage({ onReview }: { onReview: (slug: string) => void }) {
  const start = useStartReview(onReview);
  const form = useForm({
    defaultValues: { link: "" },
    onSubmit: ({ value }) => {
      start.fromLink(value.link);
    },
  });
  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-col gap-2">
        <Text as="h3" className="text-sm font-medium">
          From a GitHub link
        </Text>
        <form.Field
          name="link"
          validators={{ onChange: ({ value }) => (value && !parseSkillLink(value) ? "Use a GitHub link" : undefined) }}
        >
          {(field) => (
            <Field data-invalid={field.state.meta.errors.length > 0 || undefined}>
              <Box className="flex flex-row items-start gap-2">
                <Input
                  aria-label="GitHub link"
                  placeholder="github.com/owner/skill"
                  value={field.state.value}
                  onChange={(e: { target: { value: string } }) => {
                    start.reset();
                    field.handleChange(e.target.value);
                  }}
                  {...submitOnEnter(() => void form.handleSubmit())}
                  onBlur={field.handleBlur}
                />
                <Button
                  className="my-1"
                  onClick={() => void form.handleSubmit()}
                  disabled={!field.state.value || field.state.meta.errors.length > 0 || start.pending}
                  loading={start.checkingLink}
                  loadingLabel="Checking…"
                >
                  Install
                </Button>
              </Box>
              {field.state.meta.errors.length > 0 ? (
                <FieldError>Use a GitHub link like github.com/owner/skill.</FieldError>
              ) : null}
            </Field>
          )}
        </form.Field>
        <Box className="flex flex-row gap-2">
          {EXAMPLES.map((name) => (
            <Button
              key={name}
              variant="outline"
              size="sm"
              disabled={start.pending}
              loading={start.checkingExample === name}
              loadingLabel="Checking…"
              onClick={() => start.fromLink(name, name)}
            >
              Review {name}
            </Button>
          ))}
        </Box>
        {start.error ? <Text className="text-sm text-destructive">{reviewError(start.error)}</Text> : null}
        <Text className="text-sm text-muted-foreground">
          Nothing installs until you check its files on the next page.
        </Text>
      </Box>
    </Box>
  );
}

const CAPABILITY_COPY: Record<ActionClass, { title: string; description: string }> = {
  read: { title: "Reads data", description: "Looks things up in your Apps and files." },
  write: { title: "Changes things", description: "Creates and edits. Your Policy decides if it asks." },
  send: { title: "Sends messages", description: "Email, chat and posts. Your Policy decides if it asks." },
  execute: { title: "Runs a script", description: "Needs a Desktop or Computer. Asks you first." },
  spend: { title: "Spends money", description: "Requires your Approval unless your Policy blocks spending." },
  destructive: { title: "Deletes things", description: "Always asks you first." },
};

function fileNote(f: SkillReview["files"][number]): string {
  if (f.path.toLowerCase().endsWith("skill.md")) return "Steps the Bot follows";
  if (f.isScript) return "Script. Runs only on a Desktop or Computer.";
  if (f.content === null) return "Binary file";
  return "Text file";
}

export function SkillReviewPage({
  slug,
  onInstalled,
  onRestart,
}: {
  slug: string;
  onInstalled: () => void;
  onRestart: () => void;
}) {
  const qc = useQueryClient();
  const install = useInstallSkill();
  const { data: review } = useQuery<SkillReview | null>({
    queryKey: skillReviewKey(slug),
    queryFn: () => qc.getQueryData<SkillReview>(skillReviewKey(slug)) ?? null,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
  });
  const expiresAt = review ? Date.parse(review.expiresAt) : 0;
  const [ended, setEnded] = useState<string>();
  useEffect(() => {
    if (!review) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const delay = expiresAt - Date.now();
      if (delay > 0) timer = setTimeout(check, Math.min(delay, 2_147_483_647));
      else setEnded(review.reviewId);
    };
    check();
    return () => clearTimeout(timer);
  }, [expiresAt, review]);
  const expired = !review || ended === review.reviewId || !(expiresAt > Date.now());
  const submit = useCallback(() => {
    if (!review || !(expiresAt > Date.now())) return;
    install.mutate(review.reviewId, {
      onSuccess: () => {
        qc.removeQueries({ queryKey: skillReviewKey(slug) });
        onInstalled();
      },
    });
  }, [review, expiresAt, install, qc, slug, onInstalled]);
  useHeaderAction(
    review && !expired
      ? {
          label: review.updatesCommitSha ? "Update" : "Install",
          variant: "default",
          loading: install.isPending,
          loadingLabel: review.updatesCommitSha ? "Updating…" : "Installing…",
          onAction: submit,
        }
      : null,
  );

  if (!review || expired) {
    return (
      <InlineEmpty title="This review ended" description="Add the Skill again to check its files.">
        <Button variant="outline" onClick={onRestart}>
          Add Skill
        </Button>
      </InlineEmpty>
    );
  }
  const where = review.source === "github" ? `github.com/${review.repo}` : `skills.sh/${review.repo}`;
  const location = review.path ? `${where}/${review.path}` : where;
  return (
    <Box className="flex flex-col gap-6" data-testid="skill-review">
      <ListSection
        legend="Source"
        items={[
          {
            id: "source",
            title: review.name,
            description: `${location} · pinned to commit ${review.commitSha.slice(0, 7)}`,
          },
        ]}
      />
      <ListSection legend="Files">
        <Box className="flex flex-col divide-y divide-border">
          {review.files.map((f) => (
            <Collapsible key={f.path}>
              <CollapsibleTrigger className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted/50">
                <Text as="span" className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Text as="span" className="font-medium">
                    {f.path}
                  </Text>
                  <Text as="span" className="text-muted-foreground">
                    {fileNote(f)}
                  </Text>
                </Text>
                <Icon as={ChevronDown} className="size-4 shrink-0" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <Text
                  as="pre"
                  className="max-h-64 overflow-auto bg-muted px-4 py-3 font-mono text-sm whitespace-pre-wrap"
                >
                  {f.content ?? "This file is not text."}
                </Text>
              </CollapsibleContent>
            </Collapsible>
          ))}
        </Box>
      </ListSection>
      <ListSection
        legend="What it can do"
        items={
          review.actionClasses.length > 0
            ? review.actionClasses.map((c) => ({ id: c, ...CAPABILITY_COPY[c] }))
            : [{ id: "none", title: "Only instructions", description: "No tools or scripts." }]
        }
      />
      {install.error ? <Text className="text-sm text-destructive">{errorMessage(install.error)}</Text> : null}
    </Box>
  );
}
