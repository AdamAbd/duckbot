import { DetailAction } from "./detail-action";
import { skillDate } from "../../skill-date";
import {
  ApiError,
  queryKeys,
  useBots,
  usePlatform,
  useInstallSkill,
  useRemoveSkill,
  useReviewSkill,
  useRepositorySkills,
  useReviewSkillUpdate,
  useSkillCatalog,
  useSkillFile,
  useSkillChecks,
  useSkills,
} from "@duckbot/data";
import {
  ACTION_CLASS_LABELS,
  DELETE_DESCRIPTION,
  allowsSkillVersion,
  isSkillScript,
  skillVersion,
  type ActionClass,
  type CatalogSkill,
  type Skill,
  type SkillFileChange,
  type SkillOrigin,
  type SkillReview,
  type SkillUpdate,
} from "@duckbot/domain";
import {
  ActionDialog,
  useIsMobile,
  Alert,
  AlertDescription,
  AlertTitle,
  Box,
  Button,
  Catalog,
  CatalogCard,
  CatalogSection,
  ChatMessage,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DetailHeader,
  PLATFORM,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyTitle,
  EmptyHeader,
  EmptyDescription,
  Field,
  FieldError,
  Icon,
  InlineEmpty,
  Input,
  ListCard,
  ListRow,
  ListSection,
  SectionHeader,
  Text,
} from "@duckbot/ui";
import { useForm, useSelector } from "@tanstack/react-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot as BotIcon,
  BookOpen,
  ChevronDown,
  ChevronRight,
  File,
  FileText as FileTextIcon,
  Folder,
  FileCode,
  BadgeCheck,
  Check,
  Ellipsis,
  TriangleAlert,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { botCharacter } from "../../bots/contacts";
import { BrowseSkills, SkillCounts, InstalledSkillCounts } from "./skill-catalog";
import { SkillSafety, failedCheck } from "./skill-safety";
import { AddSkillMenu, type SkillSourcePage } from "./add-skill-menu";
import { UploadFiles } from "./upload-files";
import { SkillSelectionError, type UploadFilesProps } from "./upload-files.types";
import { useHeaderAction } from "../header";
import {
  ConfirmDialog,
  LoadingRows,
  RetryButton,
  errorMessage,
  failedToLoad,
  isConflict,
  submitOnEnter,
} from "../parts";
import { useUnsaved } from "../unsaved";
import { looksLikeLink, parseSkillLink } from "../skill-link";
import { Prompts, UsedBy, useBotsAndSettings, useBotsWith, usePromptChat } from "./detail-parts";

/** A review lives in the query cache between `Add a skill` and the review page (1 hour). */
export const skillReviewKey = (slug: string) => ["skills", "review", slug] as const;

function reviewError(error: unknown) {
  const message = errorMessage(error);
  return /^Something went wrong/i.test(message)
    ? "Could not review this Skill. Paste a GitHub folder link that contains one SKILL.md and try again."
    : message;
}

const ReviewError = ({ error }: { error: unknown }) => (
  <Box role="alert">
    <Text className="text-sm text-destructive">{reviewError(error)}</Text>
  </Box>
);

function useStartReview(onReady: (slug: string) => void) {
  const qc = useQueryClient();
  const review = useReviewSkill();
  const repository = useRepositorySkills();
  const [from, setFrom] = useState<string | null>(null);
  const update = useReviewSkillUpdate();
  const keep = (r: SkillReview) => {
    qc.setQueryData(skillReviewKey(r.slug), r);
    onReady(r.slug);
  };
  const pending = repository.isPending || review.isPending || update.isPending;
  return {
    repository: repository.data,
    selected: review.isPending && "path" in review.variables ? review.variables.path : undefined,
    choose: (path: string) => {
      const { data, variables } = repository;
      if (pending || !data || !variables) return;
      review.mutate({ ...variables, repo: data.repo, path, expectedCommit: data.commitSha }, { onSuccess: keep });
    },
    reset: () => {
      repository.reset();
      review.reset();
      update.reset();
    },
    /** `example`: the name on an example button. */
    fromLink: (next: string, example: string | null = null) => {
      const input = parseSkillLink(next);
      if (!input || pending) return false;
      setFrom(example);
      review.reset();
      repository.reset();
      if (input.source === "github" && !input.path) repository.mutate(input);
      else review.mutate(input, { onSuccess: keep });
      return true;
    },
    forUpdate: (slug: string) => {
      if (!review.isPending && !update.isPending) update.mutate(slug, { onSuccess: keep });
    },
    pending,
    /** The server checks the link in the field. */
    checkingLink: repository.isPending || (review.isPending && !repository.data && from === null),
    /** The example that the server checks now. */
    checkingExample: review.isPending ? from : null,
    /** The Skill whose newest version the server reads now. */
    checkingUpdate: update.isPending ? update.variables : null,
    error: repository.error ?? review.error ?? update.error,
  };
}

function RepositorySkills({
  start,
  installed = [],
  catalog = [],
  showTitle = true,
}: {
  showTitle?: boolean;
  start: ReturnType<typeof useStartReview>;
  installed?: Skill[] | undefined;
  catalog?: CatalogSkill[] | undefined;
}) {
  const native = (PLATFORM as string) === "native";
  const narrow = useIsMobile();
  const source = start.repository;
  if (!source) return null;
  if (!source.paths.length)
    return (
      <Box role="alert">
        <Text className="text-sm text-muted-foreground">No SKILL.md in this repository.</Text>
      </Box>
    );
  const legend = showTitle ? `Skills in ${source.repo}` : "";
  const items = source.paths.map((path) => {
    const matches = (item: Skill | CatalogSkill) =>
      item.repo.toLowerCase() === source.repo.toLowerCase() && item.path === path;
    const entry = catalog.find((item) => matches(item) && item.commitSha === source.commitSha);
    const added = installed.some(matches);
    return {
      id: path || "/",
      name: entry?.name ?? (path || source.repo).split("/").at(-1)!,
      credit: publisher(source) + (entry ? " · " + entry.installs.toLocaleString("en-US") : ""),
      title: (
        <Text as="span" className="text-sm font-medium [overflow-wrap:anywhere]">
          {entry?.name ?? (path || source.repo).split("/").at(-1)!}{" "}
          <Text as="span" className="text-sm font-normal text-muted-foreground">
            {publisher(source)}
          </Text>
        </Text>
      ),
      description: entry ? entry.description : path || "Repository root",
      value: entry ? entry.installs.toLocaleString("en-US") : undefined,
      actions: added ? (
        <>
          <Icon as={Check} className="size-4" />
          <Text className="sr-only">Installed</Text>
        </>
      ) : (
        <Button
          size="sm"
          variant="outline"
          aria-label={`Review ${path || "repository root"}`}
          disabled={start.pending}
          loading={start.selected === path}
          loadingLabel="Checking…"
          onClick={() => start.choose(path)}
        >
          {entry && !native ? "Add" : "Review"}
        </Button>
      ),
    };
  });
  if (!native && !narrow) return <ListSection legend={legend} items={items} />;
  return (
    <Box>
      {legend ? <Text className="font-medium">{legend}</Text> : null}
      {items.map((item, i) => (
        <Box
          key={item.id}
          className={
            (native ? "" : "flex ") +
            (i ? "flex-row items-center gap-3 border-t border-divider py-3" : "flex-row items-center gap-3 py-3")
          }
        >
          <Box className={native ? "min-w-0 flex-1" : "flex min-w-0 flex-1 flex-col wrap-anywhere"}>
            <Text className="font-medium">{item.name}</Text>
            <Text className="text-muted-foreground">{item.description}</Text>
            <Text className="text-muted-foreground">{item.credit}</Text>
          </Box>
          {item.actions}
        </Box>
      ))}
    </Box>
  );
}

/** Private drafts keep the Bot name at the time of the review. */
const maker = (repo: string) => (repo.startsWith("Bot:") ? repo.slice(4) : null);

export const publisher = (skill: Pick<Skill, "repo"> & Partial<Pick<Skill, "source">>) =>
  skill.source === "upload"
    ? maker(skill.repo)
      ? `Made by ${maker(skill.repo)}`
      : "Added by you"
    : `By ${skill.repo.split("/")[0]}`;

/** The update of the version that is installed now. An answer from before an update does not count. */
export const updateFor = (skill: Skill, updates: SkillUpdate[] | undefined) =>
  updates?.find((u) => u.slug === skill.slug && u.fromCommitSha === skill.commitSha);

function NotLoaded({ onRetry }: { onRetry: () => unknown }) {
  return (
    <InlineEmpty
      tile
      icon={<Icon as={BookOpen} className="size-6" />}
      title="Skills did not load"
      description="Check your connection. Then try again."
    >
      <RetryButton onRetry={onRetry} />
    </InlineEmpty>
  );
}

/** Catalog and installed Skills. One with an update is first. */
export function SkillsPage({
  q,
  onQueryChange,
  onAdd,
  onOpen,
  onReview,
  onReviewUpdate,
  show,
  onShow,
  onCatalog,
}: {
  show: string;
  onShow: (show: string) => void;
  onCatalog: (slug: string) => void;
  q: string;
  onQueryChange: (q: string) => void;
  onAdd: (page: SkillSourcePage) => void;
  onOpen: (slug: string) => void;
  onReview: (slug: string) => void;
  onReviewUpdate: (slug: string) => void;
}) {
  const skills = useSkills();
  const checks = useSkillChecks();
  const bots = useBotsAndSettings();
  const start = useStartReview(onReview);
  const update = useStartReview(onReviewUpdate);
  const catalog = useSkillCatalog();
  const selection = useReviewSkill();
  const qc = useQueryClient();
  const installed = show === "installed";
  const [topic, setTopic] = useState<string | null>(null);
  const topics = new Map<string, string>();
  if (installed) {
    for (const skill of skills.data ?? []) {
      const entry = catalog.data?.find((item) => item.repo === skill.repo && item.path === skill.path);
      if (entry) topics.set(skill.slug, entry.topic);
    }
  }
  const categories = [...new Set(topics.values())].map((id) => ({ id, label: id }));
  const selected = !q && categories.some(({ id }) => id === topic) ? topic : null;
  const narrow = useIsMobile();
  const repositoryTitle = narrow && !show && !!start.repository;
  const browse = !installed && !!catalog.data?.length;
  useHeaderAction(
    !installed &&
      !repositoryTitle &&
      !((PLATFORM as string) === "native" && show === "All topics") &&
      skills.data?.length
      ? {
          label: `${skills.data.length} installed`,
          onAction: () => onShow("installed"),
        }
      : null,
  );
  // After a failed refresh, the Skills that are on the page stay.
  if (failedToLoad(skills)) return <NotLoaded onRetry={() => skills.refetch()} />;

  const isLink = q.includes("/") && looksLikeLink(q) && parseSkillLink(q) !== null;
  if (installed && !q && skills.data?.length === 0 && (PLATFORM as string) !== "native")
    return (
      <Catalog
        search={q}
        onSearchChange={onQueryChange}
        searchLabel="Search installed skills"
        add={<AddSkillMenu onSelect={onAdd} />}
      >
        <InlineEmpty
          className="flex-none pt-16 md:pt-40"
          tile
          icon={<Icon as={BookOpen} className="size-6" />}
          title="No Skills yet"
          description="Add one from the catalog or GitHub."
        >
          <Button variant="outline" size="sm" onClick={() => onShow("")}>
            See Skills
          </Button>
        </InlineEmpty>
      </Catalog>
    );
  if (skills.data?.length === 0 && !q && (installed || catalog.data?.length === 0))
    return (
      <InlineEmpty
        tile
        icon={<Icon as={BookOpen} className="size-6" />}
        title="No Skills yet"
        description="A Skill teaches your Bots how to do a task."
      >
        <Button variant="outline" size="sm" onClick={() => onAdd("skill")}>
          Add Skill
        </Button>
      </InlineEmpty>
    );

  const line = (skill: Skill) => {
    if (bots.isPending || bots.isError) return publisher(skill);
    const count = bots.all.filter((b) => b.settings && allowsSkillVersion(b.settings, skill)).length;
    return `${publisher(skill)} · ${count} ${count === 1 ? "Bot" : "Bots"}`;
  };
  const query = q.trim().toLowerCase();
  const shown = (skills.data ?? []).filter(
    (s) =>
      !isLink &&
      (!selected || topics.get(s.slug) === selected) &&
      (!query || `${s.name} ${s.description} ${s.repo}`.toLowerCase().includes(query)),
  );
  const stopped = shown.filter((skill) => skill.stopReason);
  const ready = shown
    .filter((skill) => !skill.stopReason)
    .flatMap((skill) => {
      const found = updateFor(skill, checks.data?.updates);
      return found ? [{ skill, update: found }] : [];
    });
  const others = shown.filter((s) => !s.stopReason && !ready.some((r) => r.skill === s));
  const error = start.error ?? update.error ?? selection.error;
  return (
    <Catalog
      showSearch={!installed}
      categories={categories}
      category={selected}
      onCategoryChange={setTopic}
      hideWideSearch={browse && !!show && !q}
      search={q}
      onSearchChange={(value) => {
        start.reset();
        update.reset();
        selection.reset();
        onQueryChange(value);
      }}
      searchLabel={
        installed
          ? "Search installed skills"
          : (PLATFORM as string) === "native"
            ? "Search, or paste a link"
            : narrow
              ? "Search, or paste a GitHub link"
              : "Search skills, or paste a GitHub link"
      }
      add={<AddSkillMenu onSelect={onAdd} />}
      loading={skills.isPending}
    >
      {isLink && !start.repository?.paths.length ? (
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
                  {parseSkillLink(q)?.path ? "Review" : "Find Skills"}
                </Button>
              ),
            },
          ]}
        />
      ) : null}
      <RepositorySkills start={start} installed={skills.data} catalog={catalog.data} showTitle={!repositoryTitle} />
      {error ? <ReviewError error={error} /> : null}
      {!isLink && !installed && catalog.isPending ? <LoadingRows rows={4} /> : null}
      {!isLink && !installed && failedToLoad(catalog) ? (
        <InlineEmpty
          className="md:pt-40"
          title="Can't load Skills"
          description="Installed Skills and GitHub links still work."
        >
          <RetryButton onRetry={() => catalog.refetch()} />
        </InlineEmpty>
      ) : null}
      {!isLink && browse && catalog.data ? (
        <BrowseSkills
          entries={catalog.data}
          installed={skills.data ?? []}
          query={query}
          show={show}
          onShow={onShow}
          busy={selection.isPending}
          checking={
            selection.isPending && selection.variables.source === "catalog" ? selection.variables.id : undefined
          }
          onOpen={onOpen}
          onAdd={(entry) =>
            selection.mutate(
              { source: "catalog", id: entry.id, expectedCommit: entry.commitSha },
              {
                onSuccess: (review) => {
                  qc.setQueryData(skillReviewKey(review.slug), review);
                  onCatalog(review.slug);
                },
              },
            )
          }
        />
      ) : null}
      {!browse && stopped.length ? (
        <CatalogSection title="Stopped by Duck Bot" warning>
          {stopped.map((skill) => (
            <CatalogCard
              key={skill.slug}
              data-testid={`skill-${skill.slug}`}
              title={skill.name}
              description={publisher(skill)}
              onSelect={() => onOpen(skill.slug)}
              action={
                <Button variant="outline" size="sm" onClick={() => onOpen(skill.slug)}>
                  Open
                </Button>
              }
            />
          ))}
        </CatalogSection>
      ) : null}
      {!browse && ready.length ? (
        <CatalogSection title="Update ready">
          {ready.map(({ skill, update: next }) => (
            <CatalogCard
              key={skill.slug}
              data-testid={`skill-${skill.slug}`}
              title={skill.name}
              description={next.version ? `${publisher(skill)} · Version ${next.version}` : line(skill)}
              onSelect={() => onOpen(skill.slug)}
              action={
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Review ${skill.name}`}
                  disabled={update.pending}
                  loading={update.checkingUpdate === skill.slug}
                  loadingLabel="Checking…"
                  onClick={() => update.forUpdate(skill.slug)}
                >
                  Review
                </Button>
              }
            />
          ))}
        </CatalogSection>
      ) : null}
      {!browse && others.length ? (
        <CatalogSection title="Installed">
          {others.map((skill) => (
            <CatalogCard
              key={skill.slug}
              data-testid={`skill-${skill.slug}`}
              title={skill.name}
              description={line(skill)}
              onSelect={() => onOpen(skill.slug)}
            />
          ))}
        </CatalogSection>
      ) : null}
      {!browse && (installed || (!catalog.isPending && !catalog.isError)) && shown.length === 0 && !isLink ? (
        <InlineEmpty title="No Skills found" description="Paste a GitHub link to add one." />
      ) : null}
    </Catalog>
  );
}

/** `Changes one script`, `Changes 2 scripts and 1 more file`. */
function changeSummary(changes: readonly SkillFileChange[]): string {
  if (!changes.length) return "New version with the same files";
  const scripts = changes.filter((c) => isSkillScript(c.path)).length;
  const others = changes.length - scripts;
  const count = (n: number, one: string) => (n === 1 ? `one ${one}` : `${n} ${one}s`);
  if (!scripts) return `Changes ${count(others, "file")}`;
  return `Changes ${count(scripts, "script")}${others ? ` and ${count(others, "more file")}` : ""}`;
}

/** Three first prompts. They fit each Skill, because Duck Bot does not know what a Skill needs. */
const skillPrompts = (slug: string) => [
  `/${slug}`,
  `/${slug} Show me an example first.`,
  `/${slug} Tell me what you need from me.`,
];

const isManifest = (path: string) => path.toLowerCase() === "skill.md";

function InstalledFile({ skill, path }: { skill: Skill; path: string }) {
  const file = useSkillFile(skill.slug, skill.installedAt, path);
  if (failedToLoad(file))
    return (
      <InlineEmpty title="The file did not load">
        <RetryButton onRetry={() => file.refetch()} />
      </InlineEmpty>
    );
  if (!file.data)
    return (
      <Box className="p-4">
        <LoadingRows rows={1} />
      </Box>
    );
  return <FileText content={file.data.content} truncated={file.data.truncated} />;
}

/** Wide web shows one plain text file beside the paths in this version. */
function InstalledFiles({ skill, files }: { skill: Skill; files: Skill["files"] }) {
  const [selected, setSelected] = useState(files[0]?.path);
  const groups = new Map<string, Skill["files"]>();
  for (const file of files) {
    const folder = file.path.slice(0, file.path.lastIndexOf("/") + 1);
    const group = groups.get(folder) ?? [];
    group.push(file);
    groups.set(folder, group);
  }
  return (
    <Box className="flex flex-col gap-2">
      <SectionHeader title="Files" action={<Text className="text-muted-foreground">{files.length}</Text>} />
      <ListCard>
        <Box className="grid grid-cols-[12.5rem_minmax(0,1fr)] divide-x divide-divider">
          <Box className="max-h-64 overflow-y-auto p-2">
            {Array.from(groups, ([folder, entries]) => (
              <Box key={folder}>
                {folder ? (
                  <Box className="flex items-center gap-2 px-2 py-1.5">
                    <Icon as={Folder} className="size-4 shrink-0 text-muted-foreground" />
                    <Text className="wrap-anywhere">{folder.slice(0, -1)}</Text>
                  </Box>
                ) : null}
                {entries.map(({ path, isScript }) => (
                  <Button
                    key={path}
                    variant="ghost"
                    aria-label={path}
                    aria-pressed={path === selected}
                    onClick={() => setSelected(path)}
                    className={
                      "h-auto min-h-8 w-full justify-start gap-2 rounded-lg px-2 py-1.5 text-left font-normal whitespace-normal aria-pressed:bg-track " +
                      (folder ? "pl-9" : "")
                    }
                  >
                    <Icon as={isScript ? FileCode : FileTextIcon} className="size-4 shrink-0" />
                    <Text as="span" className="min-w-0 wrap-anywhere">
                      {path.slice(folder.length)}
                    </Text>
                  </Button>
                ))}
              </Box>
            ))}
          </Box>
          <Box className="min-w-0 [&_pre]:font-sans [&_pre]:wrap-anywhere [&>div]:bg-transparent">
            {selected ? <InstalledFile skill={skill} path={selected} /> : null}
          </Box>
        </Box>
      </ListCard>
    </Box>
  );
}

/** One installed Skill (Figma G34, G35, M31). */
export function SkillPage({
  slug,
  onReview,
  onLeave,
}: {
  slug: string;
  onReview: (slug: string) => void;
  /** Shows the installed Skills. */
  onLeave: () => void;
}) {
  const skills = useSkills();
  const checks = useSkillChecks();
  const skill = skills.data?.find((s) => s.slug === slug);
  const narrow = useIsMobile();
  const used = useBotsWith((settings) => !!skill && allowsSkillVersion(settings, skill));
  const chat = usePromptChat(used);
  const { bot, openChat } = chat;
  const start = useStartReview(onReview);
  const remove = useRemoveSkill();
  const [removing, setRemoving] = useState(false);
  const platform = usePlatform().kind;
  const headerMenu = platform === "mobile" || (narrow && platform === "web");
  const skillName = skill?.name;
  const menu = useMemo(
    () => (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              {...(headerMenu
                ? { variant: "outline" as const, size: "icon" as const, roundIcon: true }
                : { variant: "ghost" as const, size: "icon-sm" as const })}
              aria-label={`${skillName} options`}
            >
              <Icon as={Ellipsis} />
            </Button>
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(true)}>
            Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    [headerMenu, skillName],
  );
  const manifest = skill?.files.find((f) => isManifest(f.path));
  const text = useSkillFile(slug, skill?.installedAt ?? "", manifest?.path ?? "", { enabled: !!manifest }).data
    ?.content;

  // After a failed refresh, the Skills that are on the page stay.
  if (failedToLoad(skills)) return <NotLoaded onRetry={() => skills.refetch()} />;
  if (skills.isPending || (!skill && remove.isPending)) return <LoadingRows rows={4} />;
  if (!skill)
    return (
      <InlineEmpty title="This Skill is not installed">
        <Button variant="outline" onClick={onLeave}>
          Show installed Skills
        </Button>
      </InlineEmpty>
    );

  const update = updateFor(skill, checks.data?.updates);
  const missing = checks.data?.missing.some((m) => m.slug === slug && m.fromCommitSha === skill.commitSha);
  const commit = `commit ${skill.commitSha.slice(0, 7)}`;
  const version = text ? skillVersion(text) : null;
  const files = [...skill.files].sort((a, b) => Number(isManifest(b.path)) - Number(isManifest(a.path)));
  const information = [
    {
      id: "publisher",
      title: "Publisher",
      value: skill.source === "upload" ? (maker(skill.repo) ?? "You") : skill.repo.split("/")[0],
    },
    { id: "source", title: "Source", value: skillSource(skill) },
    ...(skill.source === "upload" ? [] : [{ id: "ref", title: "Branch or tag", value: sourceValue(refText(skill)) }]),
    {
      id: "version",
      title: "Version",
      value:
        skill.source === "upload"
          ? skill.commitSha.slice(0, 12)
          : version
            ? `${version}, ${commit}`
            : `Commit ${commit.slice(7)}`,
    },
    { id: "installed", title: "Installed", value: skillDate(skill.installedAt) },
  ];
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader
        title={skill.name}
        description={
          <Box className="flex flex-col gap-0.5">
            {skill.description ? <Text className="text-sm text-muted-foreground">{skill.description}</Text> : null}
            <Text className="text-sm text-muted-foreground">{publisher(skill)}</Text>
          </Box>
        }
        action={
          skill.stopReason ? null : (
            <Box className="flex flex-row items-center gap-2">
              <DetailAction
                headerMenu={headerMenu ? menu : null}
                label="Try in chat"
                disabled={!bot}
                onAction={() => openChat()}
              />
              {!headerMenu ? menu : null}
            </Box>
          )
        }
      />
      {skill.source !== "upload" && (!skill.stopReason || (PLATFORM as string) === "native") ? (
        <InstalledSkillCounts skill={skill} />
      ) : null}
      {skill.stopReason ? (
        <>
          <Box
            role="alert"
            className="flex flex-row items-start gap-3 rounded-xl border border-border bg-card p-3.5 md:items-center"
          >
            <Icon as={TriangleAlert} className="size-4 shrink-0 text-warning" />
            <Box className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Text className="font-medium text-warning">Duck Bot stopped this Skill</Text>
              <Text className="text-muted-foreground [overflow-wrap:anywhere]">
                {skill.stopReason}
                {/[.!?]$/.test(skill.stopReason) ? "" : "."} Your Bots no longer use it.
              </Text>
              {narrow ? (
                <Button className="mt-2 self-start" size="sm" variant="outline" onClick={() => setRemoving(true)}>
                  Remove
                </Button>
              ) : null}
            </Box>
            {narrow ? null : (
              <Button size="sm" variant="outline" onClick={() => setRemoving(true)}>
                Remove
              </Button>
            )}
          </Box>
          <SkillSafety review={skill} stopped />
        </>
      ) : (
        <Prompts prompts={skillPrompts(slug)} chat={chat} />
      )}
      {update ? (
        <ListCard>
          <ListRow
            title={update.version ? `Update ${update.version} is ready` : "An update is ready"}
            description={changeSummary(update.changes)}
            actions={
              <Button
                variant="outline"
                size="sm"
                loading={start.pending}
                loadingLabel="Checking…"
                onClick={() => start.forUpdate(slug)}
              >
                Review
              </Button>
            }
          />
        </ListCard>
      ) : null}
      {missing && !skill.stopReason ? (
        <SourceAlert title="Duck Bot cannot find the source">
          {`${originText(skill)} is not on GitHub now. The installed Skill still works, but it gets no updates.`}
        </SourceAlert>
      ) : null}
      {start.error ? <ReviewError error={start.error} /> : null}
      {!skill.stopReason ? (
        <Capabilities actionClasses={skill.actionClasses} upload={skill.source === "upload"} />
      ) : null}
      {platform === "web" && !narrow && !skill.stopReason ? (
        <InstalledFiles key={skill.slug + skill.installedAt} skill={skill} files={files} />
      ) : (
        <Box className="flex flex-col gap-1.5">
          <SectionHeader title="Files" count={files.length} />
          <FileList>
            {files.map((f) => (
              <FileRow
                key={f.path}
                path={f.path}
                note={fileNote(f)}
                defaultOpen={!skill.stopReason && isManifest(f.path)}
              >
                <InstalledFile skill={skill} path={f.path} />
              </FileRow>
            ))}
          </FileList>
        </Box>
      )}
      {!skill.stopReason ? <UsedBy legend="Used by" used={used} view="skills" /> : null}
      {platform === "web" && !narrow ? (
        <Box className="flex flex-col gap-1">
          <SectionHeader title="Information" />
          {information.map(({ id, title, value }) => (
            <Box
              key={id}
              className="grid grid-cols-[8rem_minmax(0,1fr)] gap-4 border-b border-divider py-3 last:border-0"
            >
              <Text className="text-muted-foreground">{title}</Text>
              <Text className="wrap-anywhere">{value}</Text>
            </Box>
          ))}
        </Box>
      ) : (
        <ListSection legend="Information" items={information} />
      )}
      <ConfirmDialog
        wide={(PLATFORM as string) !== "native"}
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${skill.name}?`}
        description="Bots can no longer use this Skill."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={remove.isPending}
        error={remove.error ? errorMessage(remove.error) : null}
        onConfirm={() => remove.mutate(slug, { onSuccess: onLeave })}
      />
    </Box>
  );
}

const EXAMPLES = ["ponytail", "grill-me"];

export function UploadSkillPage({ onReview }: { onReview: (slug: string) => void }) {
  const qc = useQueryClient();
  const review = useReviewSkill();
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const [archive, setArchive] = useState("");
  const message = problem || (review.error ? errorMessage(review.error) : "");
  const missing = message.startsWith("No SKILL.md. ");
  const choose: UploadFilesProps["onChoose"] = async (selection, folder) => {
    setProblem("");
    review.reset();
    setReading(true);
    try {
      const files = await selection;
      if (!files.length) return;
      if (files.length > 50) return setProblem("Choose up to 50 files.");
      if (folder && files.some((f) => f.size > 256 * 1024)) return setProblem("Each file must be 256 KB or smaller.");
      if (files.reduce((n, f) => n + f.size, 0) > (folder ? 1024 : 1152) * 1024)
        return setProblem("Choose a Skill up to 1 MB.");
      if (!folder && (files.length !== 1 || !files[0]!.path.toLowerCase().endsWith(".zip")))
        return setProblem("Choose one .zip file.");
      setArchive(folder ? "" : files[0]!.path);
      const input = folder
        ? { files: await Promise.all(files.map(async (f) => ({ path: f.path, data: await f.read() }))) }
        : { zip: await files[0]!.read() };
      review.mutate(
        { source: "upload", ...input },
        {
          onSuccess: (r) => {
            qc.setQueryData(skillReviewKey(r.slug), r);
            onReview(r.slug);
          },
        },
      );
    } catch (error) {
      setProblem(
        error instanceof SkillSelectionError ? error.message : "Could not read these files. Choose them again.",
      );
    } finally {
      setReading(false);
    }
  };
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader title="Upload a Skill" description="Only your Bots can use it." />
      {message ? (
        <Box role="alert" className="flex flex-col gap-0.5 rounded-surface border border-border p-3.5">
          <Text className="text-sm font-medium text-destructive [overflow-wrap:anywhere]">
            {missing ? (archive ? `No SKILL.md in ${archive}` : "No SKILL.md") : message}
          </Text>
          {missing ? (
            <Text className="text-sm text-muted-foreground">{message.slice("No SKILL.md. ".length)}</Text>
          ) : null}
        </Box>
      ) : null}
      <UploadFiles onChoose={choose} pending={reading || review.isPending} />
      {reading || review.isPending ? <Text className="text-sm text-muted-foreground">Checking files…</Text> : null}
    </Box>
  );
}

export function MakeSkillPage({ onReview }: { onReview: (slug: string) => void }) {
  const bots = useBots();
  const bot = bots.data?.find((b) => b.role === "chief-of-staff") ?? bots.data?.[0];
  const qc = useQueryClient();
  const review = useReviewSkill();
  const [task, setTask] = useState("");
  const { question, release } = useUnsaved(!!task);
  if (bots.isPending) return <LoadingRows rows={2} />;
  if (!bot)
    return (
      <InlineEmpty title="No Bot available">
        <RetryButton onRetry={() => bots.refetch()} />
      </InlineEmpty>
    );
  const send = () => {
    if (!task.trim() || review.isPending) return;
    review.mutate(
      { source: "bot", bot: bot.slug, task },
      {
        onSuccess: (draft) => {
          qc.setQueryData(skillReviewKey(draft.slug), draft);
          release();
          onReview(draft.slug);
        },
      },
    );
  };
  return (
    <Box className="flex flex-col gap-4">
      <ChatMessage
        sender="bot"
        header={{ name: bot.name, character: botCharacter(bot) }}
        text="What should the Skill do? Describe the task without Secrets. I’ll write the files for you to review."
      />
      {review.isPending ? (
        <>
          <Text className="text-sm text-muted-foreground">Writing files…</Text>
        </>
      ) : (
        <Box className="flex flex-row items-center gap-2">
          <Input
            className={(PLATFORM as string) === "native" ? "min-w-0 flex-1" : undefined}
            aria-label="Describe the task"
            placeholder="Describe the task"
            value={task}
            maxLength={4000}
            onChange={(e: { target: { value: string } }) => setTask(e.target.value)}
            {...submitOnEnter(send)}
          />
          <Button aria-label="Send task" disabled={!task.trim()} onClick={send}>
            Send
          </Button>
        </Box>
      )}
      {review.error ? <ReviewError error={review.error} /> : null}
      {question}
    </Box>
  );
}

export function AddSkillPage({
  onReview,
  onUpload,
  onMake,
}: {
  onMake: () => void;
  onReview: (slug: string) => void;
  onUpload: () => void;
}) {
  const start = useStartReview((slug) => {
    release();
    onReview(slug);
  });
  const form = useForm({
    defaultValues: { link: "" },
    onSubmit: ({ value }) => {
      start.fromLink(value.link);
    },
  });
  const { question, release } = useUnsaved(useSelector(form.store, (s) => s.values.link !== ""));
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
                  aria-invalid={field.state.meta.errors.length > 0 || undefined}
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
                  {parseSkillLink(field.state.value)?.path === "" ? "Find Skills" : "Install"}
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
        <RepositorySkills start={start} />
        {start.error ? <ReviewError error={start.error} /> : null}
        <Text className="text-sm text-muted-foreground">
          Nothing installs until you check its files on the next page.
        </Text>
        {question}
      </Box>
      <ListSection
        items={[
          {
            id: "upload",
            title: "Upload files",
            description: "A folder or a .zip file",
            onSelect: onUpload,
            chevron: true,
          },
          {
            id: "make",
            media: <Icon as={BotIcon} />,
            title: "Make with a Bot",
            description: "Describe the task in a chat",
            onSelect: onMake,
            chevron: true,
          },
        ]}
      />
    </Box>
  );
}

const CAPABILITY_COPY: Record<ActionClass, string> = {
  read: "Looks things up in your Apps and files.",
  write: "Creates and edits. Your Policy decides if it asks.",
  send: "Email, chat and posts. Your Policy decides if it asks.",
  execute: "Can run a script on a Computer even without a slash command. Your Policy controls Approval.",
  spend: "Requires your Approval unless your Policy blocks spending.",
  destructive: `${DELETE_DESCRIPTION} Requires your Approval.`,
};

function fileNote(f: { path: string; isScript: boolean; content?: string | null }): string {
  if (f.path.toLowerCase().endsWith("skill.md")) return "Steps the Bot follows";
  if (f.isScript) return "Script. Runs only on a Computer.";
  if (f.content === null) return "Binary file";
  return "Text file";
}

/** ListRow truncates string values. A branch or path must be readable in full. */
const sourceValue = (value: string) =>
  (PLATFORM as string) === "native" ? (
    <Text className="min-w-0 shrink text-right text-muted-foreground">{value}</Text>
  ) : (
    <Text as="span" className="min-w-0 wrap-anywhere">
      {value}
    </Text>
  );

function skillSource(skill: Skill) {
  const label = sourceAddress(skill);
  if ((PLATFORM as string) === "native" || skill.source !== "github") return sourceValue(label);
  const parts = [...skill.repo.split("/"), "tree", skill.commitSha, ...skill.path.split("/")];
  const path = parts.filter(Boolean).map(encodeURIComponent).join("/");
  return (
    <a href={`https://github.com/${path}`} target="_blank" rel="noreferrer" className="min-w-0 wrap-anywhere underline">
      {label}
    </a>
  );
}

const sourceAddress = ({ source, repo, path }: Pick<Skill, "source" | "repo" | "path">) =>
  source === "upload"
    ? maker(repo)
      ? "Private Skill"
      : "Uploaded files"
    : `${source === "github" ? "github.com" : "skills.sh"}/${repo}${path ? `/${path}` : ""}`;

/** A link with a commit gets no updates. */
const refText = ({ ref, commitSha }: Pick<Skill, "ref" | "commitSha">) =>
  ref === null
    ? "Default branch"
    : /^[0-9a-f]{7,40}$/.test(ref) && commitSha.startsWith(ref)
      ? "Fixed commit, no updates"
      : ref;

const originText = (origin: SkillOrigin) =>
  origin.source === "upload"
    ? (maker(origin.repo) ?? "your upload")
    : `${sourceAddress(origin)} (${origin.ref ?? "default branch"})`;

const SourceAlert = ({ title, children }: { title: string; children: string }) => (
  <Alert variant="warning">
    <Icon as={TriangleAlert} />
    <AlertTitle>{title}</AlertTitle>
    <AlertDescription className="[overflow-wrap:anywhere]">{children}</AlertDescription>
  </Alert>
);

/** `added`: the Action Classes that the installed version does not have. */
function Capabilities({
  actionClasses,
  added = [],
  upload = false,
}: {
  actionClasses: ActionClass[];
  added?: ActionClass[];
  upload?: boolean;
}) {
  return (
    <ListSection
      legend="What it can do"
      items={
        actionClasses.length > 0
          ? actionClasses.map((c) => ({
              id: c,
              title: ACTION_CLASS_LABELS[c],
              description:
                upload && c === "execute"
                  ? "Can run a script on a Computer even without a slash command. Always requires your Approval."
                  : CAPABILITY_COPY[c],
              ...(added.includes(c) ? { value: "New", valueTone: "warning" as const } : {}),
            }))
          : [{ id: "none", title: "Only instructions", description: "No tools or scripts." }]
      }
    />
  );
}

/** Outside text. It is always plain text: no Markdown, no HTML and no links. */
function FileText({ content, truncated = false }: { content: string | null; truncated?: boolean }) {
  if (content === null)
    return <Text className="bg-muted px-4 py-3 text-sm text-muted-foreground">This file is not text.</Text>;
  return (
    <Box className="bg-muted">
      {truncated ? (
        <Text className="px-4 pt-3 text-sm text-muted-foreground">This file is long. Only its first part shows.</Text>
      ) : null}
      <Text as="pre" className="max-h-64 overflow-auto px-4 py-3 font-mono text-sm whitespace-pre-wrap">
        {content}
      </Text>
    </Box>
  );
}

const FileList = ({ children }: { children: ReactNode }) => (
  <ListSection>
    <Box className="flex flex-col divide-y divide-border">{children}</Box>
  </ListSection>
);

function FileRow({
  path,
  note,
  defaultOpen = false,
  children,
}: {
  path: string;
  note: string;
  defaultOpen?: boolean;
  /** Without it, the row does not open. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const lines = (
    <>
      <Text as="span" className="font-medium [overflow-wrap:anywhere]">
        {path}
      </Text>
      <Text as="span" className="text-muted-foreground">
        {note}
      </Text>
    </>
  );
  const label =
    (PLATFORM as string) === "native" ? (
      <Box className="min-w-0 flex-1 flex-col gap-0.5">{lines}</Box>
    ) : (
      <Text as="span" className="flex min-w-0 flex-1 flex-col gap-0.5">
        {lines}
      </Text>
    );
  if (!children) return <Box className="flex w-full flex-row items-center px-4 py-3 text-sm">{label}</Box>;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex w-full flex-row items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted/50">
        <Icon as={(PLATFORM as string) === "native" ? File : FileTextIcon} className="size-4 shrink-0" />
        {label}
        <Icon as={open ? ChevronDown : ChevronRight} className="size-4 shrink-0" />
      </CollapsibleTrigger>
      <CollapsibleContent>{open ? children : null}</CollapsibleContent>
    </Collapsible>
  );
}

const CHANGE_NOTE: Record<SkillFileChange["kind"], string> = { added: "New", changed: "Changed", removed: "Removed" };

export function SkillReviewPage({
  slug,
  onInstalled,
  onRestart,
  upload = false,
}: {
  upload?: boolean;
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
  const installed = useSkills().data?.find((s) => s.slug === slug);
  const gone = install.error instanceof ApiError && [404, 409].includes(install.error.status);
  const expired = gone || !review || ended === review.reviewId || !(expiresAt > Date.now());
  useEffect(() => {
    if (upload && expired && !install.isPending && !install.isSuccess) onRestart();
  }, [upload, expired, install.isPending, install.isSuccess, onRestart]);
  // Another source never installs from the header: the User confirms it in a dialog.
  const [confirming, setConfirming] = useState(false);
  const sending = useRef(false);
  const blocked = !!review && (!!failedCheck(review) || install.isError);
  const submit = useCallback(() => {
    if (!review || blocked || sending.current || !(expiresAt > Date.now())) return;
    if (review.replacesSource && !confirming) return setConfirming(true);
    const body = { reviewId: review.reviewId, ...(review.replacesSource ? { confirmSourceChange: true } : {}) };
    sending.current = true;
    install.mutate(body, {
      onSuccess: () => {
        qc.removeQueries({ queryKey: skillReviewKey(slug) });
        onInstalled();
      },
      // The installed version is not the one on the screen before this review.
      onError: (error) => {
        if (isConflict(error)) void qc.invalidateQueries({ queryKey: queryKeys.skills });
      },
    });
  }, [review, blocked, expiresAt, confirming, install, qc, slug, onInstalled]);
  const narrow = useIsMobile();
  useHeaderAction(
    narrow && review && !expired && !blocked
      ? {
          label: review.updatesCommitSha ? "Update" : "Install",
          narrowBottom: true,
          variant: "default",
          loading: install.isPending,
          loadingLabel: review.updatesCommitSha
            ? "Updating…"
            : (PLATFORM as string) === "native"
              ? "Installing…"
              : "Checking…",
          onAction: submit,
        }
      : null,
  );

  if (!review || expired) {
    return (
      <Empty className="min-h-full md:pb-28">
        <EmptyHeader className="gap-1">
          <EmptyTitle className="font-semibold">
            {isConflict(install.error) ? "This Skill changed" : "Skill review expired"}
          </EmptyTitle>
          <EmptyDescription className="leading-5">Add the Skill again to start a new review.</EmptyDescription>
        </EmptyHeader>
        <Button variant="outline" onClick={onRestart}>
          Add Skill
        </Button>
      </Empty>
    );
  }
  const installAction =
    !narrow && !blocked ? (
      <Button
        size="sm"
        loading={install.isPending}
        loadingLabel={
          review.updatesCommitSha ? "Updating…" : (PLATFORM as string) === "native" ? "Installing…" : "Checking…"
        }
        onClick={submit}
      >
        {review.updatesCommitSha ? "Update" : "Install"}
      </Button>
    ) : null;
  const kinds = new Map(review.changes?.map((c) => [c.path, c.kind]));
  // The changes are first, and a removed file has no text.
  const files = [...review.files].sort((a, b) => Number(kinds.has(b.path)) - Number(kinds.has(a.path)));
  const removed = review.changes?.filter((c) => c.kind === "removed") ?? [];
  const added =
    review.updatesCommitSha && installed
      ? review.actionClasses.filter((c) => !installed.actionClasses.includes(c))
      : [];
  return (
    <Box className="flex flex-col gap-6" data-testid="skill-review">
      {review.replacesSource ? (
        <SourceAlert title="This is a different source">
          {`The installed ${installed?.name ?? review.name} comes from ${originText(review.replacesSource)}.`}
        </SourceAlert>
      ) : null}
      {review.source === "upload" ? (
        <>
          <DetailHeader
            title={review.name}
            action={installAction}
            description={
              <Box className="flex flex-col gap-0.5">
                {review.description ? (
                  <Text className="text-sm text-muted-foreground">{review.description}</Text>
                ) : null}
                <Text className="text-sm text-muted-foreground">{`${publisher(review)} · Version ${review.commitSha.slice(0, 12)}`}</Text>
              </Box>
            }
          />
          <Capabilities actionClasses={review.actionClasses} added={added} upload />
        </>
      ) : (
        <>
          {review.catalog ? (
            <>
              <DetailHeader
                title={review.catalog.name}
                action={installAction}
                description={
                  <Box className="flex flex-col gap-0.5">
                    <Text
                      className={(PLATFORM as string) === "native" ? "font-normal text-muted-foreground" : undefined}
                    >
                      {review.catalog.description}
                    </Text>
                    <Box className="flex flex-row items-center gap-1">
                      <Text
                        className={(PLATFORM as string) === "native" ? "font-normal text-muted-foreground" : undefined}
                      >
                        By {review.catalog.publisher}
                      </Text>
                      {review.catalog.topic === "Official" ? (
                        <>
                          <Icon as={BadgeCheck} className="size-4" />
                          <Text className="sr-only">Official</Text>
                        </>
                      ) : null}
                    </Box>
                  </Box>
                }
              />
              <SkillCounts entry={review.catalog} />
            </>
          ) : (
            <DetailHeader
              title={review.name}
              action={installAction}
              description={
                <Box className="flex flex-col gap-0.5">
                  {review.description ? (
                    <Text
                      className={(PLATFORM as string) === "native" ? "font-normal text-muted-foreground" : undefined}
                    >
                      {review.description}
                    </Text>
                  ) : null}
                  <Text className={(PLATFORM as string) === "native" ? "font-normal text-muted-foreground" : undefined}>
                    {publisher(review)}
                  </Text>
                </Box>
              }
            />
          )}
          <SkillSafety review={review} />
          <Capabilities actionClasses={review.actionClasses} added={added} />
        </>
      )}
      <Box className="flex flex-col gap-1.5">
        <SectionHeader
          title="Files"
          action={
            review.changes ? (
              <Text className="text-sm text-muted-foreground">
                {review.changes.length ? changeSummary(review.changes) : "No file changed"}
              </Text>
            ) : undefined
          }
        />
        <FileList>
          {removed.map((c) => (
            <FileRow key={c.path} path={c.path} note={CHANGE_NOTE.removed} />
          ))}
          {files.map((f) => {
            const kind = kinds.get(f.path);
            return (
              <FileRow key={f.path} path={f.path} note={kind ? `${CHANGE_NOTE[kind]} · ${fileNote(f)}` : fileNote(f)}>
                <FileText content={f.content} />
              </FileRow>
            );
          })}
        </FileList>
      </Box>
      {review.source !== "upload" ? (
        <ListSection
          items={[
            {
              id: "source",
              title: "Source",
              description: `${originText(review)} · pinned to commit ${review.commitSha.slice(0, 7)}`,
            },
          ]}
        />
      ) : (
        <ListSection
          items={[
            {
              id: "checks",
              title: "Safety checks",
              description: "None. Read the files before you install this Skill. Scripts always need your Approval.",
            },
          ]}
        />
      )}
      {install.error ? <Text className="text-sm text-destructive">{errorMessage(install.error)}</Text> : null}
      {review.replacesSource && !blocked ? (
        <ActionDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Change the source of ${installed?.name ?? review.name}?`}
          description={`It comes from ${originText(review.replacesSource)} now. These files and later updates come from ${originText(review)}.`}
          error={install.error ? errorMessage(install.error) : null}
          primaryAction={{
            label: "Change source",
            loading: install.isPending,
            loadingLabel: "Updating…",
            onAction: submit,
          }}
        />
      ) : null}
    </Box>
  );
}
