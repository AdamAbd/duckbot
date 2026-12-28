import { useBotSettings, useSkills } from "@duckbot/data";
import type { Bot } from "@duckbot/domain";
import { Box, Icon, Switch, Text, type ListSectionItem } from "@duckbot/ui";
import { BookOpen, Plus } from "lucide-react";
import { ErrorState, LoadingRows, errorMessage } from "../../settings/parts";
import { Cards, Lead, useOptimisticSettings } from "./parts";

export function BotSkillsView({ bot, onMore }: { bot: Bot; onMore: () => void }) {
  const settings = useBotSettings(bot.slug);
  const skills = useSkills();
  const optimistic = useOptimisticSettings(bot.slug);
  if (settings.isPending || skills.isPending) return <LoadingRows rows={3} />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  if (skills.isError) return <ErrorState error={skills.error} onRetry={() => skills.refetch()} />;
  const s = settings.data;
  const items: ListSectionItem[] = [
    ...skills.data.map((k) => ({
      id: k.slug,
      media: <Icon as={BookOpen} className="size-4" />,
      title: k.name,
      description: k.description || undefined,
      actions: (
        <Switch
          aria-label={k.name}
          checked={!s.disabledSkills.includes(k.slug)}
          onCheckedChange={(on: boolean) => {
            const next = on
              ? s.disabledSkills.filter((x) => x !== k.slug)
              : [...new Set([...s.disabledSkills, k.slug])];
            optimistic.update({ disabledSkills: next }, { disabledSkills: next });
          }}
        />
      ),
    })),
    {
      id: "more",
      media: <Icon as={Plus} className="size-4" />,
      title: "More skills",
      description: "Add in Settings",
      chevron: true,
      onSelect: onMore,
    },
  ];
  return (
    <Box className="flex flex-col gap-5">
      <Lead>Pick the Skills {bot.name} can use.</Lead>
      <Cards items={items} />
      {optimistic.error ? <Text className="text-sm text-destructive">{errorMessage(optimistic.error)}</Text> : null}
    </Box>
  );
}
