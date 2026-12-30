import { useBots, useBotSettings, useSkills, useRoutines } from "@duckbot/data";
import { Box, DuckAvatar, InlineEmpty, DetailHeader, ListCard, ListRow, SectionHeader, Text } from "@duckbot/ui";
import { DeleteBotDialog } from "../../bot/delete-bot-dialog";
import { DeleteBotRow } from "../../bot/pages/profile";
import { botCharacter } from "../../bots/contacts";
import type { Bot } from "@duckbot/domain";
import { useHeaderAction } from "../header";
import { useOverlayNavigation } from "../navigation";
import { SearchField, NotReady } from "../parts";
import type { SettingsPageProps } from "../settings-tab";

export function YourBotsPage({ params, open }: SettingsPageProps) {
  const bots = useBots();
  const q = params["q"] ?? "";
  if (!bots.data) return <NotReady queries={[bots]} />;
  const query = q.trim().toLowerCase();
  const matches = bots.data.filter((bot) => bot.name.toLowerCase().includes(query));
  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-row">
        <SearchField placeholder="Search Bots" value={q} onChange={(value) => open({ q: value }, { replace: true })} />
      </Box>
      {matches.length ? (
        <Box className="flex flex-col gap-2">
          <SectionHeader title="Made by you" count={matches.length} />
          <ListCard>
            {matches.map((bot) => (
              <ListRow
                key={bot.id}
                media={<DuckAvatar character={botCharacter(bot)} size={32} />}
                title={bot.name}
                description={bot.description}
                chevron
                onSelect={() => open({ bot: bot.slug, q })}
              />
            ))}
          </ListCard>
        </Box>
      ) : (
        <InlineEmpty title="No Bots found" description="Try another name." />
      )}
      {!q.trim() ? (
        <Box className="flex flex-col gap-2">
          <SectionHeader title="From others" />
          <Text className="text-sm text-muted-foreground">Copies of Bots from other people appear here.</Text>
        </Box>
      ) : null}
    </Box>
  );
}

export function YourBotPage({ params, open }: SettingsPageProps) {
  const bots = useBots();
  const bot = bots.data?.find((b) => b.slug === params["bot"]);
  const nav = useOverlayNavigation();
  useHeaderAction(
    bot ? { label: "Open chat", variant: "default", onAction: () => nav.navigate(`/chat/${bot.slug}`) } : null,
  );
  if (!bots.data) return <NotReady queries={[bots]} />;
  const q = params["q"] ?? "";
  const slug = params["bot"]!;
  return (
    <>
      {!bot ? (
        <InlineEmpty title="This Bot is gone" description="Choose another Bot in Your Bots." />
      ) : (
        <Box className="flex flex-col gap-6">
          <DetailHeader
            title={bot.name}
            description="Made by you"
            media={<DuckAvatar character={botCharacter(bot)} size={52} />}
          />
          {bot.description ? <Text className="text-sm [overflow-wrap:anywhere]">{bot.description}</Text> : null}
          <BotSkills bot={bot} />
          <BotRoutines bot={bot} />
          <DeleteBotRow bot={bot} onDelete={() => open({ ...params, delete: "1" })} />
        </Box>
      )}
      <DeleteBotDialog
        key={slug}
        bot={bot}
        open={params["delete"] === "1"}
        onClose={() => open({ bot: slug, q }, { replace: true })}
        onDeleted={() => open({ q }, { replace: true })}
      />
    </>
  );
}

function BotSkills({ bot }: { bot: Bot }) {
  const settings = useBotSettings(bot.slug);
  const skills = useSkills();
  if (!settings.data || !skills.data) return <NotReady queries={[settings, skills]} rows={2} />;
  const { disabledSkills } = settings.data;
  const enabled = skills.data.filter((skill) => !disabledSkills.includes(skill.slug));
  return (
    <Box className="flex flex-col gap-2">
      <SectionHeader title="Skills" count={enabled.length} />
      {enabled.length ? (
        <ListCard>
          {enabled.map((skill) => (
            <ListRow key={skill.slug} title={skill.name} description={skill.description} />
          ))}
        </ListCard>
      ) : (
        <Text className="text-sm text-muted-foreground">No Skills yet</Text>
      )}
    </Box>
  );
}

function BotRoutines({ bot }: { bot: Bot }) {
  const result = useRoutines({ bot: bot.slug });
  if (!result.data) return <NotReady queries={[result]} rows={2} />;
  const { routines } = result.data;
  return (
    <Box className="flex flex-col gap-2">
      <SectionHeader title="Routines" count={routines.length} />
      {routines.length ? (
        <ListCard>
          {routines.map((r) => (
            <ListRow key={r.id} title={r.title} description={r.status === "paused" ? "Paused" : "Active"} />
          ))}
        </ListCard>
      ) : (
        <Text className="text-sm text-muted-foreground">No Routines yet</Text>
      )}
    </Box>
  );
}
