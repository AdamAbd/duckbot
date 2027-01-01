import { useBotSettings, useSkillChecks, useSkills } from "@duckbot/data";
import { matchesSkillReview, type Bot } from "@duckbot/domain";
import { Box, Icon, ListSection, PLATFORM, Switch, Text } from "@duckbot/ui";
import { Plus } from "lucide-react";
import { CopiedSkills } from "../../bots/copy-setup";
import { publisher, updateFor } from "../../settings/pages/skills";
import { NotReady, errorMessage } from "../../settings/parts";
import { Lead, useOptimisticSettings } from "./parts";

/** `Skills` of one Bot (Figma 12.02 J7). A Skill that is off stays installed for the other Bots. */
export function BotSkillsView({ bot, onMore }: { bot: Bot; onMore: () => void }) {
  const settings = useBotSettings(bot.slug);
  const skills = useSkills();
  const checks = useSkillChecks();
  const optimistic = useOptimisticSettings(bot.slug);
  if (!settings.data || !skills.data) return <NotReady queries={[settings, skills]} rows={3} />;
  const s = settings.data;
  const toggle = (slug: string, on: boolean) => {
    const others = (optimistic.latest() ?? s).disabledSkills.filter((x) => x !== slug);
    const disabledSkills = on ? others : [...others, slug];
    optimistic.update({ disabledSkills }, { disabledSkills });
  };
  return (
    <Box className={(PLATFORM as string) === "web" ? "flex flex-col gap-6" : "flex flex-col gap-5"}>
      <Lead>Pick the Skills {bot.name} can use.</Lead>
      <CopiedSkills bot={bot.slug} skills={s.copy?.skills ?? []} />
      {skills.data.length > 0 ? (
        <ListSection
          items={skills.data
            .filter((skill) => !s.copy?.skills.some((pending) => pending.slug === skill.slug))
            .map((skill) => {
              const matches = matchesSkillReview(s, skill);
              return {
                id: skill.slug,
                title: skill.name,
                description: skill.stopReason
                  ? "Stopped by Duck Bot · " + skill.stopReason
                  : matches
                    ? `${publisher(skill)}${updateFor(skill, checks.data?.updates) ? " · Update ready" : ""}`
                    : "Off · The installed version differs from the version you reviewed.",
                actions: (
                  <Switch
                    aria-label={skill.name}
                    disabled={!!skill.stopReason || !matches}
                    checked={!skill.stopReason && matches && !s.disabledSkills.includes(skill.slug)}
                    onCheckedChange={(on: boolean) => toggle(skill.slug, on)}
                  />
                ),
              };
            })}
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
