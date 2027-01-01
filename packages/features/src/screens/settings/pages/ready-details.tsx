import { useState } from "react";
import { useAddReadyBot, useBots, useReadyBots } from "@duckbot/data";
import { APP_CATALOG, appName, type Bot } from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  Button,
  DetailHeader,
  DuckAvatar,
  Icon,
  InlineEmpty,
  ListCard,
  ListRow,
  SectionHeader,
  Text,
  toast,
  useIsMobile,
} from "@duckbot/ui";
import { BadgeCheck, BookOpen, Clock, MessageSquare, ShieldCheck } from "lucide-react";
import { CopyName, SkillSource } from "../../bots/shared";
import { scheduleText } from "../../chat/thread-model";
import { appLogo } from "../catalog";
import { useHeaderAction } from "../header";
import { useOverlayNavigation } from "../navigation";
import { Logo } from "../parts";
import type { SettingsPageProps } from "../settings-tab";
import { CatalogMessage, Loading, type Publication } from "./ready-bots";

export function ReadyDetailsPage(props: SettingsPageProps) {
  const catalog = useReadyBots();
  const bots = useBots();
  if (!catalog.data) return catalog.isError ? <CatalogMessage retry={() => void catalog.refetch()} /> : <Loading />;
  const bot = catalog.data.find((b) => b.id === props.params["ready"]);
  if (!bot) return <InlineEmpty title="This Bot is unavailable" description="Choose another Bot in the catalog." />;
  return (
    <Details
      key={bot.id + ":" + bot.version}
      {...props}
      bot={bot}
      copy={bots.data?.filter((item) => item.readyId === bot.id).at(-1)}
      refresh={() => void catalog.refetch()}
    />
  );
}

function Details({
  params,
  open,
  bot,
  copy,
  refresh,
}: SettingsPageProps & { bot: Publication; copy: Bot | undefined; refresh: () => void }) {
  const { snapshot, questions, apps, limits } = bot;
  const { name, character, skills, routines } = snapshot;
  const narrow = useIsMobile();
  const nav = useOverlayNavigation();
  const [expanded, setExpanded] = useState("");
  const [chosen, setChosen] = useState(name);
  const add = useAddReadyBot();
  const connect = apps.filter((a) => a.need === "Needed");
  function dialog(show: boolean) {
    add.reset();
    open({ ready: bot.id, q: params["q"] ?? "", add: show ? "1" : "" }, { replace: !show });
  }
  const label = copy ? "Open chat" : "Add Bot";
  const action = () => (copy ? nav.navigate("/chat/" + copy.slug) : dialog(true));
  useHeaderAction(narrow ? { label, onAction: action, narrowBottom: true, variant: "default" } : null);
  return (
    <Box className="flex flex-col gap-5 md:pt-1">
      <DetailHeader
        title={name}
        media={<DuckAvatar character={character} size={60} />}
        description={
          <Box className="flex flex-row items-center gap-1.5">
            <Text className="text-sm text-muted-foreground">By Duck Bot</Text>
            <Icon as={BadgeCheck} className="size-4" />
          </Box>
        }
        action={
          narrow ? null : (
            <Button size="sm" onClick={action}>
              {label}
            </Button>
          )
        }
      />
      <Text className="text-sm [overflow-wrap:anywhere]">{bot.details ?? bot.description}</Text>
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Try asking" />
        <ListCard>
          {questions.map((question, i) => (
            <ListRow
              key={question + i}
              title={question}
              media={<Icon as={MessageSquare} className="size-4 text-muted-foreground" />}
            />
          ))}
        </ListCard>
      </Box>
      {apps.length ? (
        <Box className="flex flex-col gap-2">
          <SectionHeader title="Works with" />
          <ListCard>
            {apps.map(({ toolkit, need, purpose }) => (
              <ListRow
                className="py-3.5"
                key={toolkit}
                media={<Logo app={appLogo(toolkit)} name={appName(toolkit)} />}
                title={appName(toolkit)}
                description={purpose ?? APP_CATALOG.find((app) => app.toolkit === toolkit)?.description}
                value={need}
              />
            ))}
          </ListCard>
        </Box>
      ) : null}
      {limits.length ? (
        <Box className="flex flex-col gap-2">
          <SectionHeader title="Limits" />
          <ListCard>
            {limits.map((limit, i) => (
              <ListRow key={limit + i} title={limit} media={<Icon as={ShieldCheck} className="size-4" />} />
            ))}
          </ListCard>
        </Box>
      ) : null}
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Comes with" />
        <ListCard>
          <ListRow
            media={<Icon as={BookOpen} className="size-4" />}
            title={skills.length + (skills.length === 1 ? " Skill" : " Skills")}
            chevron={!!skills.length}
            onSelect={skills.length ? () => setExpanded(expanded === "skills" ? "" : "skills") : undefined}
          />
          {expanded === "skills" ? skills.map((skill) => <SkillSource key={skill.slug} skill={skill} />) : null}
          <ListRow
            className="py-3.5"
            media={<Icon as={Clock} className="size-4" />}
            title={routines.length + (routines.length === 1 ? " Routine" : " Routines")}
            description={routines.length ? "Off until you turn them on" : undefined}
            chevron={!!routines.length}
            onSelect={routines.length ? () => setExpanded(expanded === "routines" ? "" : "routines") : undefined}
          />
          {expanded === "routines"
            ? routines.map((r, i) => (
                <ListRow
                  key={r.title + i}
                  title={r.title}
                  description={scheduleText(r.schedule) + " · " + r.timezone}
                />
              ))
            : null}
        </ListCard>
      </Box>
      {copy ? (
        <Button variant="outline" onClick={() => dialog(true)}>
          Add another copy
        </Button>
      ) : null}
      <ActionDialog
        wide
        open={params["add"] === "1"}
        onOpenChange={dialog}
        title={copy ? "Add another copy of " + name + "?" : "Add " + name + "?"}
        description="You get your own copy. You can change it later."
        error={add.isError ? "Could not add this Bot. Check the latest version and try again." : undefined}
        primaryAction={{
          label: "Add Bot",
          loading: add.isPending,
          loadingLabel: "Adding…",
          disabled: !chosen.trim(),
          onAction: () =>
            add.mutate(
              { name: chosen.trim(), id: bot.id, version: bot.version, ...(copy ? { after: copy.id } : {}) },
              {
                onSuccess: () => {
                  open({}, { replace: true });
                  toast.success("Bot added");
                },
                onError: refresh,
              },
            ),
        }}
      >
        <ListCard>
          <CopyName character={character} name={chosen} setName={setChosen} pending={add.isPending} compact />
          {connect.map(({ toolkit }) => (
            <ListRow
              key={toolkit}
              className="py-3.5"
              media={<Logo app={appLogo(toolkit)} name={appName(toolkit)} />}
              title={appName(toolkit)}
              description="You can also do this later in the chat"
              actions={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={add.isPending}
                  onClick={() => open({ app: toolkit }, { tab: "apps" })}
                >
                  Connect
                </Button>
              }
            />
          ))}
          <ListRow
            className="py-3.5"
            title="Ask for changes"
            description="You approve changes first."
            media={<Icon as={ShieldCheck} className="size-4" />}
          />
        </ListCard>
      </ActionDialog>
    </Box>
  );
}
