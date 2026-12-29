import {
  accountsOnForBot,
  allAppAccounts,
  appAccountLabel,
  appAccounts,
  isMcpServerOn,
  type AppAccount,
  type AppConnection,
  type Bot,
  type BotSettings,
} from "@duckbot/domain";
import { Box, Button, ListSection, Switch, Text } from "@duckbot/ui";
import { connectionProblem } from "../../settings/pages/app-connect";
import { errorMessage } from "../../settings/parts";
import { useOptimisticSettings } from "./parts";

/** The App and account switches of one Bot. Bot Panel and Settings use this hook, so both show the same values. */
export function useAppSwitches(bot: string, saved: BotSettings) {
  const optimistic = useOptimisticSettings(bot);
  const now = () => optimistic.latest() ?? saved;
  const save = (patch: Partial<BotSettings>, choices?: Record<string, boolean>) =>
    choices
      ? optimistic.update(
          { ...patch, appAccountChoices: { ...now().appAccountChoices, ...choices } },
          { ...patch, appAccountChoices: choices },
        )
      : optimistic.update(patch, patch);
  const toggled = (list: readonly string[], id: string, on: boolean) => {
    const others = list.filter((x) => x !== id);
    return on ? others : [...others, id];
  };
  return {
    error: optimistic.error,
    setApp: (app: string, on: boolean, choices?: Record<string, boolean>) =>
      save({ disabledApps: toggled(now().disabledApps, app, on) }, choices),
    setAccount: (id: string, on: boolean) => save({}, { [id]: on }),
    setMcpServer: (id: string, on: boolean) => {
      const disabledMcpServers = toggled(now().disabledMcpServers, id, on);
      // A copied Bot needs its own `on`: without a value, a server is off for it.
      const needsChoice = on && !isMcpServerOn(id, { ...now(), disabledMcpServers });
      save({ disabledMcpServers }, needsChoice ? { [id]: true } : undefined);
    },
  };
}

const joinNames = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The names of the accounts that are on for the Bot, for example `Work, Personal`. */
export const accountNames = (app: AppConnection, settings: BotSettings): string =>
  accountsOnForBot(app, settings.appAccountChoices)
    .flatMap((a) => a.name ?? a.identity ?? [])
    .join(", ") || "Connected";

/** Without a name, the address is the title. */
const addressBelow = (account: AppAccount) => (account.name === null ? undefined : (account.identity ?? undefined));

/** What the switches mean now. */
function switchesText(bot: string, app: AppConnection, settings: BotSettings): string | null {
  if (settings.disabledApps.includes(app.toolkit))
    return `${bot} cannot use ${app.name}. Your accounts stay connected.`;
  const all = appAccounts(app);
  const on = accountsOnForBot(app, settings.appAccountChoices);
  const names = (accounts: typeof all) => joinNames(accounts.map((a) => appAccountLabel(a, app.name)));
  if (on.length === 0) return `${bot} cannot use ${app.name} until you turn on an account.`;
  const working = on.filter((a) => a.status === "connected");
  if (working.length === 0) return `${bot} cannot use ${app.name} until you sign in again.`;
  if (working.length < on.length) return `${bot} uses ${names(working)} until you sign in again.`;
  if (on.length > 1) return "When it is not clear, the Bot asks which account to use.";
  if (all.length === 1) return null;
  const only = `${bot} uses ${names(on)} only.`;
  // An account that needs a sign-in shows that in its row.
  const off = all.filter((a) => !on.includes(a) && a.status === "connected");
  if (off.length === 0) return only;
  return `${only} ${off.length === 1 ? `${names(off)} stays` : "The other accounts stay"} connected.`;
}

/** One switch for each account of an App (Figma J25, N22 to N25, G83). The App switch wins, and the values stay. */
export function AccountSwitches({
  bot,
  app,
  settings,
  switches,
  legend,
  onSignIn,
}: {
  bot: Bot;
  app: AppConnection;
  settings: BotSettings;
  switches: ReturnType<typeof useAppSwitches>;
  legend?: string;
  onSignIn: () => void;
}) {
  const isAppOff = settings.disabledApps.includes(app.toolkit);
  const on = new Set(accountsOnForBot(app, settings.appAccountChoices).map((a) => a.id));
  const text = switchesText(bot.name, app, settings);
  return (
    <Box className="flex flex-col gap-1.5">
      <ListSection
        {...(legend ? { legend } : {})}
        items={appAccounts(app).map((account) => {
          const label = appAccountLabel(account, app.name);
          const connected = account.status === "connected";
          return {
            id: account.id,
            title: label,
            description: connected ? (
              addressBelow(account)
            ) : (
              <Text as="span" className="text-destructive">
                {connectionProblem(account)}
              </Text>
            ),
            actions: connected ? (
              <Switch
                aria-label={label}
                checked={!isAppOff && on.has(account.id)}
                disabled={isAppOff}
                onCheckedChange={(next: boolean) => switches.setAccount(account.id, next)}
              />
            ) : (
              <Button variant="outline" size="sm" aria-label={`Sign in to ${app.name} as ${label}`} onClick={onSignIn}>
                Sign in
              </Button>
            ),
          };
        })}
      />
      {text ? <Text className="text-sm text-muted-foreground">{text}</Text> : null}
      {switches.error ? <Text className="text-sm text-destructive">{errorMessage(switches.error)}</Text> : null}
    </Box>
  );
}

/** A server from before #230 sends no account IDs. Then there is only the switch of the App. */
export const hasAccountSwitches = (app: AppConnection | undefined): app is AppConnection =>
  app !== undefined && appAccounts(app).length > 0 && allAppAccounts(app).every((a) => a.id);
