import { ApiError, ShareId, useAddCopy, usePlatform, useSharedBot, type RouteResponse } from "@duckbot/data";
import { appName, type SharedSkill } from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  Button,
  DetailHeader,
  DuckAvatar,
  Empty,
  EmptyTitle,
  EmptyDescription,
  Icon,
  InlineEmpty,
  Input,
  ListCard,
  ListRow,
  SectionHeader,
  Text,
  useIsMobile,
} from "@duckbot/ui";
import { Clock, Pencil, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Redirect, useRouteParams } from "../../app/route-frame";
import { homePath, useSession } from "../../app/session";
import { scheduleText } from "../chat/thread-model";
import { useHeaderAction } from "../settings/header";
import { useOverlayNavigation } from "../settings/navigation";
import type { SettingsPageProps } from "../settings/settings-tab";
import { appLogo } from "../settings/catalog";
import { Logo } from "../settings/parts";

export function SharedBotPage() {
  const { id = "" } = useRouteParams();
  const { me } = useSession();
  return <Redirect to={homePath(me) + "?settings=bots&sharedBot=" + encodeURIComponent(id)} />;
}

export function SharedBotPreview({ params, open }: SettingsPageProps) {
  const id = ShareId.safeParse(params["sharedBot"]);
  if (!id.success) return <InlineEmpty title="This link is unavailable" description="Check the link and try again." />;
  return <Preview key={id.data} id={id.data} back={() => open({})} />;
}

function Preview({ id, back }: { id: string; back: () => void }) {
  const desktop = usePlatform().kind === "desktop";
  const query = useSharedBot(id);
  const closed = query.error instanceof ApiError && query.error.status === 404;
  if (closed) {
    return (
      <Empty className="min-h-full gap-3 md:min-h-0 md:flex-none md:pt-31">
        <DuckAvatar character={!desktop ? "research-bot" : "chief-of-staff"} size={72} />
        <EmptyTitle role="heading" aria-level={2} className="text-2xl font-semibold tracking-normal">
          This Bot is no longer shared
        </EmptyTitle>
        <EmptyDescription className={!desktop ? "leading-5 text-foreground" : "leading-5"}>
          Ask the maker for a new link, or pick another Bot.
        </EmptyDescription>
        <Button size="sm" onClick={back}>
          See all Bots
        </Button>
      </Empty>
    );
  }
  if (query.isError) {
    return (
      <InlineEmpty title="This link is unavailable" description="Check your connection and try again.">
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </InlineEmpty>
    );
  }
  if (!query.data) return <Text>Opening link…</Text>;
  return (
    <Box className="flex flex-col gap-6 md:pt-1">
      <Details key={query.data.version} id={id} bot={query.data} refresh={() => void query.refetch()} />
    </Box>
  );
}

function Details({ id, bot, refresh }: { id: string; bot: RouteResponse<"readShare">; refresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(bot.name);
  const narrow = useIsMobile();
  const nav = useOverlayNavigation();
  const add = useAddCopy(id);
  const platform = usePlatform();
  const bottom = narrow && platform.kind !== "desktop";
  useHeaderAction(
    bottom ? { label: "Add Bot", variant: "default", narrowBottom: true, onAction: () => setOpen(true) } : null,
  );
  const button = (
    <Button size={narrow ? "default" : "sm"} onClick={() => setOpen(true)}>
      Add Bot
    </Button>
  );
  return (
    <>
      <DetailHeader
        title={bot.name}
        description={bot.makerName ? "Made by " + bot.makerName : "Shared Bot"}
        className="[overflow-wrap:anywhere]"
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
                media={<Logo app={appLogo(app)} name={appName(app)} />}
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
              <SkillSource key={skill.slug} skill={skill} />
            ))}
          </ListCard>
        </Box>
      ) : null}
      {bot.routines.length ? (
        <Box className="flex flex-col gap-2">
          <SectionHeader
            title="Routines"
            action={<Text className="text-sm text-muted-foreground">Off until you turn them on</Text>}
          />
          <ListCard>
            {bot.routines.map((routine, i) => (
              <ListRow
                key={routine.title + i}
                media={<Icon as={Clock} />}
                title={routine.title}
                description={scheduleText(routine.schedule) + " · " + routine.timezone}
              />
            ))}
          </ListCard>
        </Box>
      ) : null}
      <Text className="text-sm text-muted-foreground">
        Another person made this Bot. Check its instructions before you allow access.
      </Text>
      {narrow && !bottom ? button : null}
      <ActionDialog
        wide
        open={open}
        onOpenChange={setOpen}
        title={"Add " + bot.name + "?"}
        description={
          bot.makerName
            ? `You get your own copy. ${bot.makerName.split(/\s+/)[0]} can’t see your chats or data.`
            : "You get your own copy. The maker cannot see your chats or data."
        }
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
        <ListCard>
          <CopyName character={bot.character} name={name} setName={setName} pending={add.isPending} />
          <ListRow title="Ask for changes" description="You approve changes first." media={<Icon as={ShieldCheck} />} />
          <ListRow
            title="Routines are off"
            description={platform.kind !== "desktop" ? "Turn them on later" : "Turn them on later."}
            media={<Icon as={Clock} />}
          />
        </ListCard>
      </ActionDialog>
    </>
  );
}

export function SkillSource({ skill }: { skill: SharedSkill }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <Box>
      <ListRow
        title={skill.name}
        description={skill.repo + " · " + skill.commitSha.slice(0, 8)}
        onSelect={() => setExpanded(!expanded)}
        chevron
      />
      {expanded ? (
        <Box className="flex flex-col gap-1 px-3.5 pb-3 text-sm [overflow-wrap:anywhere]">
          <Text>{skill.source === "github" ? "GitHub" : "skills.sh"}</Text>
          {skill.path ? <Text>{skill.path}</Text> : null}
          <Text className="font-mono text-xs">{skill.commitSha}</Text>
          <Text className="text-muted-foreground">This Skill stays off until you review and enable it.</Text>
        </Box>
      ) : null}
    </Box>
  );
}

export function CopyName({
  character,
  name,
  setName,
  pending,
  compact,
}: {
  character: RouteResponse<"readShare">["character"];
  name: string;
  setName: (name: string) => void;
  pending: boolean;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <ListRow
      className={compact ? "py-3.5" : undefined}
      media={<DuckAvatar character={character} size={compact ? 32 : 40} />}
      title={
        editing ? (
          <Input
            autoFocus
            aria-label="Bot name"
            className="min-w-0 flex-1"
            maxLength={80}
            value={name}
            disabled={pending}
            onChange={(e: { target: { value: string } }) => setName(e.target.value)}
          />
        ) : (
          <Text className="text-sm font-medium [overflow-wrap:anywhere]">{name}</Text>
        )
      }
      actions={
        editing ? null : (
          <Button
            size="icon"
            variant="ghost"
            aria-label="Edit Bot name"
            disabled={pending}
            onClick={() => setEditing(true)}
          >
            <Icon as={Pencil} />
          </Button>
        )
      }
    />
  );
}
