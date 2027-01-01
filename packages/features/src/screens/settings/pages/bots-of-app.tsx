import { isAppOff, isAppOnForBot, type AppConnection, type Bot, type BotSettings } from "@duckbot/domain";
import { ActionDialog, Box, Button, PLATFORM, DuckAvatar, InlineEmpty, ListSection } from "@duckbot/ui";
import { useState } from "react";
import { botCharacter } from "../../bots/contacts";
import { AccountSwitches, accountNames, useAppSwitches } from "../../bot/pages/app-switches";
import { LoadingRows, RetryButton } from "../parts";
import { useBotsAndSettings } from "./detail-parts";

/** `Choose the accounts this Bot can use.` (Figma G83) */
function BotAccountsDialog({
  bot,
  app,
  settings,
  onClose,
}: {
  bot: Bot;
  app: AppConnection;
  settings: BotSettings;
  onClose: () => void;
}) {
  const switches = useAppSwitches(bot.slug, settings);
  return (
    <ActionDialog
      wide={(PLATFORM as string) !== "native"}
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={`${bot.name} and ${app.name}`}
      description="Choose the accounts this Bot can use."
    >
      {/* The sign-in is on the page below this dialog. */}
      <AccountSwitches bot={bot} app={app} settings={settings} switches={switches} onSignIn={onClose} />
      {isAppOff(app, settings) ? (
        <Box className="flex flex-row">
          <Button variant="outline" size="sm" onClick={() => switches.setApp(app, true)}>
            {`Turn on ${app.name}`}
          </Button>
        </Box>
      ) : null}
    </ActionDialog>
  );
}

/** Each Bot with the accounts of this App that it can use. A Bot without one is here too, so the User can turn one on. */
export function BotsOfApp({ legend, app }: { legend: string; app: AppConnection }) {
  const { all, isPending, isError, retry } = useBotsAndSettings();
  const isMissing = all.length === 0 || all.some((b) => !b.settings);
  const [openBot, setOpenBot] = useState<string | null>(null);
  // The rows keep their place while the settings load, so nothing moves under a click.
  if (isPending && all.length === 0)
    return (
      <ListSection legend={legend}>
        <LoadingRows rows={1} />
      </ListSection>
    );
  // A failed new read keeps the values, and the dialog that is open.
  if (isError && isMissing)
    return (
      <InlineEmpty title="Bots did not load">
        <RetryButton onRetry={retry} />
      </InlineEmpty>
    );
  const selected = all.find((b) => b.bot.id === openBot);
  return (
    <>
      <ListSection
        legend={legend}
        items={all.map(({ bot, settings }) => ({
          id: bot.id,
          media: <DuckAvatar character={botCharacter(bot)} size={36} />,
          title: bot.name,
          description: !settings ? "Loading…" : isAppOnForBot(app, settings) ? accountNames(app, settings) : "Off",
          chevron: true,
          ...(settings ? { onSelect: () => setOpenBot(bot.id) } : {}),
        }))}
      />
      {selected?.settings ? (
        <BotAccountsDialog bot={selected.bot} app={app} settings={selected.settings} onClose={() => setOpenBot(null)} />
      ) : null}
    </>
  );
}
