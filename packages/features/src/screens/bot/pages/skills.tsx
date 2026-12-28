import { useBotSettings, useSkillUpdates, useSkills } from "@duckbot/data";
import type { Bot } from "@duckbot/domain";
import { Box, Icon, ListSection, Switch, Text } from "@duckbot/ui";
import { Plus } from "lucide-react";
import { publisher, updateFor } from "../../settings/pages/skills";
import { ErrorState, LoadingRows, errorMessage } from "../../settings/parts";
import { Lead, useOptimisticSettings } from "./parts";

/** `Skills` of one Bot (Figma 12.02 J7). A Skill that is off stays installed for the other Bots. */
export function BotSkillsView({ bot, onMore }: { bot: Bot; onMore: () => void }) {
  const settings = useBotSettings(bot.slug);
  const skills = useSkills();
  const updates = useSkillUpdates();
  const optimistic = useOptimisticSettings(bot.slug);
  if (settings.isPending || skills.isPending) return <LoadingRows rows={3} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  if (skills.isError) return <ErrorState error={skills.error} onRetry={() => skills.refetch()} />;
  const s = settings.data;
  const toggle = (slug: string, on: boolean) => {
    const others = (optimistic.latest() ?? s).disabledSkills.filter((x) => x !== slug);
    const disabledSkills = on ? others : [...others, slug];
    optimistic.update({ disabledSkills }, { disabledSkills });
  };
  return (
    <Box className="flex flex-col gap-5">
      <Lead>Pick the Skills {bot.name} can use.</Lead>
      {skills.data.length > 0 ? (
        <ListSection
          items={skills.data.map((skill) => ({
            id: skill.slug,
            title: skill.name,
            description: `${publisher(skill)}${updateFor(skill, updates.data) ? " · Update ready" : ""}`,
            actions: (
              <Switch
                aria-label={skill.name}
                checked={!s.disabledSkills.includes(skill.slug)}
                onCheckedChange={(on: boolean) => toggle(skill.slug, on)}
              />
            ),
          }))}
        />
      ) : null}
      {optimistic.error ? <Text className="text-sm text-destructive">{errorMessage(optimistic.error)}</Text> : null}
      <ListSection
        items={[
          {
            id: "more",
            media: <Icon as={Plus} className="size-4" />,
            title: "More skills",
            description: "Add in Settings",
            chevron: true,
            onSelect: onMore,
          },
        ]}
      />
    </Box>
  );
}
