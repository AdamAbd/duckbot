import { useSharedBot } from "@duckbot/data";
import { Box, Button, DuckAvatar, InlineEmpty, Text } from "@duckbot/ui";
import { useRouteParams } from "../../app/route-frame";
import { useNavigation } from "../../navigation";

export function SharedBotPage() {
  const { id = "" } = useRouteParams();
  const nav = useNavigation();
  const query = useSharedBot(id);
  const bot = query.data;
  return (
    <Box className="flex h-full items-center justify-center overflow-y-auto p-6">
      <Box className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl border p-6">
        {query.isError ? (
          <InlineEmpty title="This link is unavailable" description="Check the link with the person who shared it." />
        ) : bot ? (
          <>
            <DuckAvatar character={bot.character} size={60} />
            <Text className="text-base font-medium [overflow-wrap:anywhere]">{bot.name}</Text>
            <Text className="text-sm text-muted-foreground">
              Shared Bot · {bot.skills.length} Skills · {bot.routines.length} Routines
            </Text>
          </>
        ) : (
          <Text>Opening link…</Text>
        )}
        <Button variant="outline" onClick={() => nav.navigate("/")}>
          Back to Duck Bot
        </Button>
      </Box>
    </Box>
  );
}
