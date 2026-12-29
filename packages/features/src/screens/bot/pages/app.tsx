import { useApps, useBotSettings, useMcpServers } from "@duckbot/data";
import {
  appConnectionType,
  appsOfUser,
  isAppOff,
  type AppConnection,
  type Bot,
  type BotSettings,
} from "@duckbot/domain";
import { Box, Button, DetailHeader, Icon, InlineEmpty, ListSection, LogoTile, Switch } from "@duckbot/ui";
import { Link2 } from "lucide-react";
import { appLogo } from "../../settings/catalog";
import { LoadingRows, NotReady } from "../../settings/parts";
import { AccountSwitches, hasAccountSwitches, useAppSwitches } from "./app-switches";

/** One App of one Bot: the switch of the App, and one for each account (Figma 12.11 J25, 12.14 N22 to N25). */
export function BotAppView({ bot, toolkit, onManage }: { bot: Bot; toolkit: string; onManage: () => void }) {
  const settings = useBotSettings(bot.slug);
  const apps = useApps();
  const mcp = useMcpServers();
  if (!settings.data || !apps.data) return <NotReady queries={[settings, apps]} rows={3} />;
  // A late list would add accounts under the pointer.
  if (mcp.isPending && !mcp.isPaused) return <LoadingRows rows={3} />;
  const app = appsOfUser(apps.data.connections, mcp.data ?? []).find((c) => c.toolkit === toolkit);
  // Without the MCP servers, the switch of the App would leave its other accounts on.
  if (!mcp.data && appConnectionType(toolkit) === "mcp") return <NotReady queries={[mcp]} rows={3} />;
  const item = apps.data.catalog.find((a) => a.toolkit === toolkit);
  if (!hasAccountSwitches(app))
    return (
      <InlineEmpty title="No accounts to choose here" description="Settings shows how this App connects.">
        <Button variant="outline" onClick={onManage}>
          Open in Settings
        </Button>
      </InlineEmpty>
    );
  return <Accounts bot={bot} app={app} settings={settings.data} description={item?.description} onManage={onManage} />;
}

function Accounts({
  bot,
  app,
  settings,
  description,
  onManage,
}: {
  bot: Bot;
  app: AppConnection;
  settings: BotSettings;
  description: string | undefined;
  onManage: () => void;
}) {
  const switches = useAppSwitches(bot.slug, settings);
  return (
    <Box className="flex flex-col gap-6">
      <DetailHeader
        media={<LogoTile app={appLogo(app.toolkit)} name={app.name} size={48} />}
        title={app.name}
        description={description}
        action={
          <Switch
            aria-label={app.name}
            checked={!isAppOff(app, settings)}
            onCheckedChange={(on: boolean) => switches.setApp(app, on)}
          />
        }
      />
      <AccountSwitches
        legend="Accounts"
        bot={bot}
        app={app}
        settings={settings}
        switches={switches}
        onSignIn={onManage}
      />
      <ListSection
        items={[
          {
            id: "manage",
            media: <Icon as={Link2} className="size-4" />,
            title: "Manage accounts",
            description: "Add, rename or disconnect in Settings",
            chevron: true,
            onSelect: onManage,
          },
        ]}
      />
    </Box>
  );
}
