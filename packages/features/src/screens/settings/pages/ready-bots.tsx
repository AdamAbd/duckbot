import { readyTopics, useReadyBots, useBots, type RouteResponse } from "@duckbot/data";
import { appName, type Bot } from "@duckbot/domain";
import {
  Box,
  Button,
  CatalogStrip,
  DuckAvatar,
  Icon,
  ListCard,
  ListRow,
  SectionHeader,
  Skeleton,
  Text,
  useIsMobile,
} from "@duckbot/ui";
import { BadgeCheck, Search, TriangleAlert } from "lucide-react";
import { useHeaderAction } from "../header";
import { useOverlayNavigation } from "../navigation";
import type { SettingsPageProps } from "../settings-tab";
import { BotsBar } from "./bots";

export type Publication = RouteResponse<"readyBots">[number];

function count(n: number) {
  return n + " Bot" + (n === 1 ? "" : "s");
}

function matches(bot: Publication, words: string[]) {
  const fields = [bot.snapshot.name, bot.topic, ...bot.apps.flatMap(({ toolkit }) => [toolkit, appName(toolkit)])]
    .join(" ")
    .toLowerCase();
  return words.every((word) => fields.includes(word));
}

export function ReadyBotsPage({ params, open }: SettingsPageProps) {
  const bots = useBots();
  const catalog = useReadyBots();
  const narrow = useIsMobile();
  const nav = useOverlayNavigation();
  const q = params["q"]?.trim() ?? "";
  useHeaderAction({
    label: bots.data ? "Your " + count(bots.data.length) : "Your Bots",
    variant: "outline",
    onAction: () => open({ show: "mine" }),
  });
  if (catalog.isError && !catalog.data) return <CatalogMessage retry={() => void catalog.refetch()} />;
  const items = [...(catalog.data ?? [])].sort((a, b) => a.place - b.place);
  const results = q ? items.filter((bot) => matches(bot, q.toLowerCase().split(/\s+/))) : items;
  const copies = new Map(bots.data?.map((item) => [item.readyId, item]));
  function card(bot: Publication, picture = false) {
    const copy = copies.get(bot.id);
    return (
      <ReadyCard key={bot.id} bot={bot} copy={copy} picture={picture} details={() => open({ ready: bot.id, q })} />
    );
  }
  const badge = (
    <Box className="flex flex-row items-center gap-1.5">
      <Icon as={BadgeCheck} className="size-4" />
      <Text className="text-sm text-muted-foreground">All made and tested by Duck Bot</Text>
    </Box>
  );
  return (
    <Box className="flex flex-col gap-5">
      {!narrow ? (
        <Box className="flex flex-row items-center gap-2">
          <BotsBar params={params} open={open} />
        </Box>
      ) : null}
      {!catalog.data ? (
        <Loading />
      ) : !results.length ? (
        <CatalogMessage query={q} make={() => nav.navigate("/chat?new=bot")} />
      ) : q ? (
        <Box className="flex flex-col gap-1">
          <SectionHeader title={count(results.length)} />
          {results.map((bot) => (
            <Box key={bot.id} className="border-t border-divider pt-1">
              {card(bot)}
            </Box>
          ))}
        </Box>
      ) : (
        readyTopics.map((name) => {
          const group = items.filter((b) => b.topic === name);
          if (!group.length) return null;
          if (name === "Start here")
            return (
              <Box key={name} className="flex flex-col gap-2.5">
                <SectionHeader title={name} action={narrow ? null : badge} />
                {narrow ? badge : null}
                <CatalogStrip>{group.slice(0, 3).map((bot) => card(bot, true))}</CatalogStrip>
                {group.slice(3).map((bot) => card(bot))}
              </Box>
            );
          return (
            <Box key={name} className="flex flex-col gap-1">
              <SectionHeader
                title={name}
                action={
                  <Button variant="ghost" className="h-5 p-0" onClick={() => open({ q: name })}>
                    <Text className="text-sm font-normal text-muted-foreground">View all</Text>
                  </Button>
                }
              />
              <Box className="flex flex-col gap-x-6 gap-y-1 md:flex-row md:flex-wrap">
                {group.slice(0, 2).map((bot) => card(bot))}
              </Box>
            </Box>
          );
        })
      )}
    </Box>
  );
}

function ReadyCard({
  bot,
  copy,
  picture,
  details,
}: {
  bot: Publication;
  copy: Bot | undefined;
  picture: boolean;
  details: () => void;
}) {
  const nav = useOverlayNavigation();
  const { name, character } = bot.snapshot;
  const action = (
    <Button size="sm" variant="outline" onClick={copy ? () => nav.navigate("/chat/" + copy.slug) : details}>
      {copy ? "Open chat" : "Add"}
    </Button>
  );
  if (!picture)
    return (
      <Box className="flex min-w-0 flex-row items-center gap-3 md:basis-[47%] md:grow">
        <ListRow
          className="min-w-0 flex-1 flex-nowrap px-0 py-2"
          media={<DuckAvatar character={character} size={40} />}
          title={name}
          description={bot.description}
          onSelect={details}
        />
        {action}
      </Box>
    );
  return (
    <Box className="flex w-59 shrink-0 flex-col gap-3 overflow-hidden rounded-surface border border-border bg-raised pb-3.5 shadow-solid-raised md:min-w-0 md:flex-1">
      <Button
        aria-label={name}
        variant="ghost"
        className="h-auto flex-1 flex-col items-stretch justify-start gap-3 rounded-none border-0 p-0 text-left whitespace-normal"
        onClick={details}
      >
        <Box className="flex h-28 w-full items-center justify-center bg-track">
          <DuckAvatar character={character} size={72} />
        </Box>
        <Box className="flex w-full flex-col gap-0.5 px-3.5">
          <Text className="text-sm font-medium [overflow-wrap:anywhere]">{name}</Text>
          <Text className="min-h-10 text-sm font-normal text-muted-foreground [overflow-wrap:anywhere]">
            {bot.description}
          </Text>
        </Box>
      </Button>
      <Box className="flex flex-col px-3.5">{action}</Box>
    </Box>
  );
}

export function CatalogMessage({ query, make, retry }: { query?: string; make?: () => void; retry?: () => void }) {
  const narrow = useIsMobile();
  return (
    <Box className="flex flex-col items-center gap-3 pt-18 pb-10">
      <Icon as={retry ? TriangleAlert : Search} className="size-6 text-muted-foreground" />
      <Box className="flex flex-col gap-0.5">
        <Text className="text-center text-sm font-medium [overflow-wrap:anywhere]">
          {retry ? "Could not load the Bots" : query ? "No Bot for “" + query + "”" : "No Bots yet"}
        </Text>
        <Text className="text-center text-sm text-muted-foreground">
          {retry
            ? "Your own Bots still work."
            : narrow
              ? "Tell Duck Bot what you need."
              : "Tell Duck Bot what you need, and it makes one with you."}
        </Text>
      </Box>
      <Button size="sm" variant="outline" onClick={retry ?? make}>
        {retry ? "Try again" : "Make a Bot"}
      </Button>
    </Box>
  );
}

export function Loading() {
  return (
    <>
      <CatalogStrip>
        {[1, 2, 3].map((i) => (
          <Box
            key={i}
            className="flex w-59 shrink-0 flex-col gap-3 overflow-hidden rounded-surface border border-border bg-raised pb-3.5 md:flex-1"
          >
            <Skeleton className="h-28 rounded-none bg-track" />
            <Box className="flex flex-col gap-2 px-3.5">
              <Skeleton className="h-3.5 w-24 rounded-md bg-track" />
              <Skeleton className="h-3 w-37.5 rounded-md bg-track" />
              <Skeleton className="h-3 w-30 rounded-md bg-track" />
            </Box>
          </Box>
        ))}
      </CatalogStrip>
      {[1, 2].map((i) => (
        <Box key={i} className="flex flex-col gap-2.5">
          <Skeleton className="h-4 w-30 rounded-md bg-track" />
          <ListCard>
            {[1, 2].map((j) => (
              <Box key={j} className="flex flex-row items-center gap-3 px-3.5 py-4">
                <Skeleton className="size-8 rounded-full bg-track" />
                <Box className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-35 rounded-md bg-track" />
                  <Skeleton className="h-3 w-55 max-w-full rounded-md bg-track" />
                </Box>
              </Box>
            ))}
          </ListCard>
        </Box>
      ))}
    </>
  );
}
