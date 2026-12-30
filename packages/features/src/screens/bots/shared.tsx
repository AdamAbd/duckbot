import { ApiError, useAddCopy, useSharedBot, type RouteResponse } from "@duckbot/data";
import { appName } from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  Button,
  DetailHeader,
  DuckAvatar,
  Icon,
  InlineEmpty,
  Input,
  ListCard,
  ListRow,
  LogoTile,
  SectionHeader,
  Text,
  useIsMobile,
} from "@duckbot/ui";
import { ChevronLeft, Clock, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useRouteParams } from "../../app/route-frame";
import { useNavigation } from "../../navigation";
import { appLogo } from "../settings/catalog";

export function SharedBotPage() {
  const { id = "" } = useRouteParams();
  const nav = useNavigation();
  const query = useSharedBot(id);
  const back = () => nav.navigate("/?settings=bots");
  const closed = query.error instanceof ApiError && query.error.status === 404;
  return (
    <Box className="flex h-dvh flex-col items-center overflow-y-auto md:bg-muted/40 md:p-8">
      <Box className="flex w-full max-w-xl shrink-0 flex-col gap-6 bg-background p-4 md:my-auto md:rounded-xl md:border md:p-6 md:shadow-sm">
        {query.isError ? (
          <InlineEmpty
            title={closed ? "This Bot is no longer shared" : "This link is unavailable"}
            description={
              closed ? "Ask the maker for a new link or pick another Bot." : "Check your connection and try again."
            }
          >
            <Button onClick={closed ? back : () => void query.refetch()}>
              {closed ? "See all Bots" : "Try again"}
            </Button>
          </InlineEmpty>
        ) : query.data ? (
          <Details key={query.data.version} id={id} bot={query.data} back={back} refresh={() => void query.refetch()} />
        ) : (
          <Text>Opening link…</Text>
        )}
      </Box>
    </Box>
  );
}

function Details({
  id,
  bot,
  back,
  refresh,
}: {
  id: string;
  bot: RouteResponse<"readShare">;
  back: () => void;
  refresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(bot.name);
  const narrow = useIsMobile();
  const nav = useNavigation();
  const add = useAddCopy(id);
  const button = <Button onClick={() => setOpen(true)}>Add Bot</Button>;
  return (
    <>
      <Button variant="ghost" className="self-start" onClick={back}>
        <Icon as={ChevronLeft} />
        Bots
      </Button>
      <DetailHeader
        title={bot.name}
        description="Shared Bot"
        media={<DuckAvatar character={bot.character} size={60} />}
        action={narrow ? null : button}
      />
      {bot.instructions ? (
        <Text className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{bot.instructions}</Text>
      ) : null}
      {bot.apps?.length ? (
        <Box className="flex flex-col gap-2">
          <SectionHeader title="Needs" />
          <ListCard>
            {bot.apps.map((app) => (
              <ListRow
                key={app}
                media={<LogoTile app={appLogo(app)} name={appName(app)} size={32} />}
                title={appName(app)}
                description="You choose which account to allow."
              />
            ))}
          </ListCard>
        </Box>
      ) : null}
      {bot.skills.length ? (
        <Box className="flex flex-col gap-2">
          <SectionHeader title="Skills" />
          <ListCard>
            {bot.skills.map((skill) => (
              <ListRow
                key={skill.slug}
                title={skill.name}
                description={skill.repo + " · " + skill.commitSha.slice(0, 8)}
              />
            ))}
          </ListCard>
        </Box>
      ) : null}
      {bot.routines.length ? (
        <Box className="flex flex-col gap-2">
          <SectionHeader title="Routines" />
          <ListCard>
            {bot.routines.map((routine, i) => (
              <ListRow
                key={routine.title + i}
                media={<Icon as={Clock} />}
                title={routine.title}
                description={routine.schedule + " · " + routine.timezone + " · Off"}
              />
            ))}
          </ListCard>
        </Box>
      ) : null}
      <Text className="text-sm text-muted-foreground">
        Another person made this Bot. Check its instructions before you allow access.
      </Text>
      {narrow ? button : null}
      <ActionDialog
        open={open}
        onOpenChange={setOpen}
        title={"Add " + bot.name + "?"}
        description="You get your own copy. The maker cannot see your chats or data."
        error={add.isError ? "Could not add this Bot. Try again." : undefined}
        primaryAction={{
          label: "Add Bot",
          loading: add.isPending,
          loadingLabel: "Adding…",
          disabled: !name.trim(),
          onAction: () =>
            add.mutate(
              { name: name.trim(), version: bot.version },
              {
                onSuccess: (copy) => nav.navigate("/chat/" + copy.slug),
                onError: (error) => {
                  if (error instanceof ApiError && [404, 409].includes(error.status)) refresh();
                },
              },
            ),
        }}
      >
        <Box className="flex flex-row items-center gap-2">
          <DuckAvatar character={bot.character} size={40} />
          <Input
            aria-label="Bot name"
            className="min-w-0 flex-1"
            maxLength={80}
            value={name}
            onChange={(e: { target: { value: string } }) => setName(e.target.value)}
          />
        </Box>
        <ListCard>
          <ListRow
            title="Ask for changes"
            description="You approve changes before the Bot makes them."
            media={<Icon as={ShieldCheck} />}
          />
          <ListRow
            title="Routines are off"
            description="Review Skills and allow Apps in chat."
            media={<Icon as={Clock} />}
          />
        </ListCard>
      </ActionDialog>
    </>
  );
}
