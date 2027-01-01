import { skillDate } from "../../skill-date";
import { useSkillCatalog } from "@duckbot/data";
import { SKILL_TOPICS, type CatalogSkill, type Skill } from "@duckbot/domain";
import { Box, Button, DetailHeader, Icon, InlineEmpty, PLATFORM, Text, useIsMobile } from "@duckbot/ui";
import {
  BadgeCheck,
  ChartPie,
  ChevronRight,
  Check,
  Clapperboard,
  Code,
  Database,
  FileText,
  Globe,
  LayoutGrid,
  Megaphone,
  Palette,
  Pencil,
  Smartphone,
  Users,
  type LucideIcon,
} from "lucide-react";

const topics = {
  Official: [BadgeCheck, "From the makers"],
  Writing: [Pencil, "Posts, plans and docs"],
  Design: [Palette, "Screens and slides"],
  Code: [Code, "Tests and reviews"],
  Files: [FileText, "PDF, Word and Excel"],
  Marketing: [Megaphone, "Pages and launches"],
  Video: [Clapperboard, "Clips and captions"],
  Data: [ChartPie, "Tables and charts"],
  Meetings: [Users, "Notes and recaps"],
  Websites: [Globe, "React and Next.js"],
  "Mobile apps": [Smartphone, "iOS and Android"],
  Databases: [Database, "Queries and changes"],
  "All topics": [LayoutGrid, "12 topics"],
} satisfies Record<(typeof SKILL_TOPICS)[number] | "All topics", [LucideIcon, string]>;

const counts = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function sameCatalogSource(skill: Skill, entry: CatalogSkill) {
  return (
    skill.source !== "upload" && skill.repo.toLowerCase() === entry.repo.toLowerCase() && skill.path === entry.path
  );
}

export function SkillCounts({ entry }: { entry: CatalogSkill }) {
  return (
    <Box className="flex flex-row flex-wrap gap-6 rounded-xl border border-border bg-card p-4 text-sm">
      <Box className="flex flex-col gap-0.5">
        <Text className="font-semibold">{entry.installs.toLocaleString("en-US")}</Text>
        <Text className="text-muted-foreground">Installs · {skillDate(entry.installsAt)}</Text>
      </Box>
      {entry.stars !== null && entry.starsAt ? (
        <Box className="flex flex-col gap-0.5">
          <Text className="font-semibold">{entry.stars.toLocaleString("en-US")}</Text>
          <Text className="text-muted-foreground">GitHub stars · {skillDate(entry.starsAt)}</Text>
        </Box>
      ) : null}
    </Box>
  );
}

export function InstalledSkillCounts({ skill }: { skill: Skill }) {
  const catalog = useSkillCatalog();
  const entry = catalog.data?.find((item) => sameCatalogSource(skill, item) && item.commitSha === skill.commitSha);
  return entry ? <SkillCounts entry={entry} /> : null;
}

export function BrowseSkills({
  entries,
  installed,
  query,
  show,
  onShow,
  onOpen,
  onAdd,
  busy,
  checking,
}: {
  entries: CatalogSkill[];
  installed: Skill[];
  query: string;
  show?: string;
  onShow: (name: string) => void;
  onOpen: (slug: string) => void;
  onAdd: (entry: CatalogSkill) => void;
  busy: boolean;
  checking?: string | undefined;
}) {
  const narrow = useIsMobile();
  const all = show === "All topics" && !query;
  const topic = SKILL_TOPICS.find((item) => item === show);
  const cards = all ? SKILL_TOPICS : [...SKILL_TOPICS.slice(0, narrow ? 3 : 5), "All topics" as const];
  const native = (PLATFORM as string) === "native";
  const buttons = cards.map((name) => {
    const [icon, note] = topics[name];
    return (
      <Button
        key={name}
        variant="outline"
        className={
          native
            ? "h-auto min-h-25 min-w-0 flex-1 flex-col items-start gap-0 rounded-xl p-3.5"
            : "h-auto min-h-25 flex-col items-start gap-0 rounded-xl p-3.5 text-left whitespace-normal"
        }
        onClick={() => onShow(name)}
      >
        {native ? (
          <Box className="mb-2.5 w-full flex-row items-center justify-between">
            <Icon as={icon} className="size-5" strokeWidth={1.6} />
            {name === "All topics" ? <Icon as={ChevronRight} className="size-4 text-muted-foreground" /> : null}
          </Box>
        ) : (
          <Icon as={icon} className="mb-2.5 size-5" />
        )}
        <Text as="span" className="text-sm font-medium">
          {name}
        </Text>
        <Text as="span" className="text-sm font-normal text-muted-foreground">
          {note}
        </Text>
      </Button>
    );
  });
  const words = query.split(/\s+/);
  const matches = entries.filter((entry) => {
    if (topic && topic !== entry.topic) return false;
    const text = [entry.name, entry.description, entry.publisher, entry.topic, entry.slug].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  return (
    <>
      {all || topic ? (
        <DetailHeader title={topic ?? "All topics"} description={topic ? topics[topic][1] : undefined} />
      ) : null}
      {!query && !topic ? (
        native ? (
          <Box className="gap-3">
            {buttons.map((button, i) =>
              i % 2 === 0 ? (
                <Box key={button.key} className="flex-row gap-3">
                  {button}
                  {buttons[i + 1]}
                </Box>
              ) : null,
            )}
          </Box>
        ) : (
          <Box className="grid grid-cols-2 gap-3 md:grid-cols-3">{buttons}</Box>
        )
      ) : null}
      {all ? null : !matches.length ? (
        <InlineEmpty title="No Skills found" description="Try another topic or paste a GitHub link." />
      ) : (
        <Box className={native ? "flex-col" : "flex flex-col divide-y divide-divider text-sm"}>
          {!topic ? (
            <Box className="flex flex-row justify-between pb-2">
              <Text className="font-medium">{query ? "Results" : "Most installed"}</Text>
              <Text className="hidden pr-14 text-xs text-muted-foreground md:block">Installs</Text>
            </Box>
          ) : null}
          {matches.map((entry) => {
            const source = installed.find((skill) => sameCatalogSource(skill, entry));
            const found = source?.commitSha === entry.commitSha ? source : undefined;
            const action = source ? "Review" : "Add";
            const open = () => (found ? onOpen(found.slug) : onAdd(entry));
            return (
              <Box
                key={entry.id}
                className={
                  native
                    ? "flex-row items-center gap-3 border-t border-divider py-3"
                    : "flex flex-row items-center gap-3 py-2.5"
                }
              >
                <Text className="min-w-5 text-muted-foreground">{entry.rank}</Text>
                <Button
                  variant="ghost"
                  className="h-auto min-w-0 flex-1 flex-col items-start gap-0 rounded-md p-0 text-left font-normal whitespace-normal [overflow-wrap:anywhere]"
                  aria-label={`${entry.name} By ${entry.publisher} ${entry.description}${narrow ? " · " + counts.format(entry.installs) : ""}`}
                  disabled={busy}
                  onClick={open}
                >
                  <Text as="span" className="flex flex-wrap items-center gap-x-1.5">
                    <Text as="span" className="font-medium">
                      {entry.name}
                    </Text>
                    {entry.topic === "Official" ? <Icon as={BadgeCheck} className="size-4" /> : null}
                    {!narrow ? (
                      <Text as="span" className="font-normal text-muted-foreground">
                        By {entry.publisher}
                      </Text>
                    ) : null}
                  </Text>
                  <Text as="span" className="font-normal text-muted-foreground">
                    {entry.description}
                  </Text>
                  {narrow ? (
                    <Text as="span" className="font-normal text-muted-foreground">
                      By {entry.publisher} · {counts.format(entry.installs)}
                    </Text>
                  ) : null}
                </Button>
                {!narrow ? <Text className="text-muted-foreground">{counts.format(entry.installs)}</Text> : null}
                {found ? (
                  <Box className="flex w-12 items-end">
                    <Icon as={Check} className="size-4" />
                    <Text className="sr-only">Installed</Text>
                  </Box>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`${action} ${entry.name}`}
                    disabled={busy}
                    loading={checking === entry.id}
                    loadingLabel="Checking…"
                    onClick={open}
                  >
                    {action}
                  </Button>
                )}
              </Box>
            );
          })}
        </Box>
      )}
    </>
  );
}
