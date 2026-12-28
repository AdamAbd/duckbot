import { queryKeys, useUpdateBotSettings } from "@duckbot/data";
import type { BotSettings } from "@duckbot/domain";
import { Box, ListSection, Text, type ListSectionItem, SectionHeader } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

/** Bot Panel lists: one card per row (J1–J9), with an optional legend. */
export function Cards({ legend, items, action }: { legend?: string; items: ListSectionItem[]; action?: ReactNode }) {
  return (
    <Box className="flex flex-col gap-2">
      {legend || action ? <SectionHeader title={legend} action={action} /> : null}
      {items.map((item) => (
        <ListSection key={item.id} items={[item]} />
      ))}
    </Box>
  );
}

export function Lead({ children }: { children: ReactNode }) {
  return <Text className="text-sm text-muted-foreground">{children}</Text>;
}

/** Harmless toggles update the cache first and roll back on error. */
export function useOptimisticSettings(bot: string) {
  const qc = useQueryClient();
  const update = useUpdateBotSettings(bot);
  const key = queryKeys.botSettings(bot);
  return {
    /** The newest values. The screen can be one render behind after two quick changes. */
    latest: () => qc.getQueryData<BotSettings>(key),
    update: (patch: Partial<BotSettings>, body: Parameters<typeof update.mutate>[0]) => {
      const previous = qc.getQueryData<BotSettings>(key);
      if (previous) qc.setQueryData<BotSettings>(key, { ...previous, ...patch });
      update.mutate(body, { onError: () => qc.setQueryData(key, previous) });
    },
    error: update.error,
  };
}
