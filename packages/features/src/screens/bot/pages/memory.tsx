import { useBotSettings } from "@duckbot/data";
import { Box, Icon, ListCard, ListRow, PLATFORM, SectionHeader, Switch, Text } from "@duckbot/ui";
import { Bed, BedSingle, Bookmark, Clock, Download, RotateCcw, User, UserRound } from "lucide-react";
import { LoadFailure } from "../../desk/load-failure";
import { answerError } from "../../desk/shared";
import { useMemoryCounts } from "../../memory/memory-views";
import type { MemoryDrill } from "../bot-route";
import { useOptimisticSettings } from "./parts";

/** `Memory`: what the Bot knows with live counts, Dreaming, and Export (Figma 12.02 J4, 12.04 N4). */
export function MemoryTab({ bot, onOpen }: { bot: string; onOpen: (view: MemoryDrill) => void }) {
  const counts = useMemoryCounts(bot);
  return (
    <Box className="flex flex-col gap-6">
      <Box className="flex flex-col gap-2">
        <SectionHeader title="What it knows" />
        <ListCard>
          <ListRow
            media={<Icon as={(PLATFORM as string) === "web" ? UserRound : User} className="size-4" />}
            title="About you"
            description={counts.profile ?? "Facts it always knows"}
            chevron
            onSelect={() => onOpen("profile")}
          />
          <ListRow
            media={<Icon as={Bookmark} className="size-4" />}
            title="Long-term memory"
            description={counts.longTerm ?? "Things it learned"}
            chevron
            onSelect={() => onOpen("long-term")}
          />
          <ListRow
            media={<Icon as={RotateCcw} className="size-4" />}
            title="Changes"
            description="See and undo each change"
            chevron
            onSelect={() => onOpen("changes")}
          />
          <ListRow
            media={<Icon as={Clock} className="size-4" />}
            title="Activity log"
            description={counts.activity ?? "What it did each day"}
            chevron
            onSelect={() => onOpen("activity")}
          />
        </ListCard>
      </Box>
      <Dreaming bot={bot} />
      <ListCard>
        <ListRow
          media={<Icon as={Download} className="size-4" />}
          title="Export Memory"
          chevron
          onSelect={() => onOpen("export")}
        />
      </ListCard>
    </Box>
  );
}

/** The switch of this Bot. The time of Dreaming stays. */
function Dreaming({ bot }: { bot: string }) {
  const settings = useBotSettings(bot);
  const { latest, update, error } = useOptimisticSettings(bot);
  const s = settings.data;
  return (
    <Box className="flex flex-col gap-2">
      <SectionHeader title="Overnight" />
      {s || !(settings.isError || settings.isPaused) ? (
        <ListCard>
          <ListRow
            media={<Icon as={(PLATFORM as string) === "web" ? Bed : BedSingle} className="size-4" />}
            title="Dreaming"
            description="Reviews the day each night"
            // No switch before the setting is here: `off` could be wrong.
            actions={
              s ? (
                <Switch
                  aria-label="Dreaming"
                  checked={s.dreaming.enabled}
                  onCheckedChange={(enabled: boolean) => {
                    const dreaming = { ...(latest() ?? s).dreaming, enabled };
                    update({ dreaming }, { dreaming });
                  }}
                />
              ) : undefined
            }
          />
        </ListCard>
      ) : (
        <LoadFailure subject="the Dreaming setting" onRetry={() => settings.refetch()} />
      )}
      {error ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">{answerError(error, "Could not save. Try again.")}</Text>
        </Box>
      ) : null}
    </Box>
  );
}
