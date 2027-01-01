import { useBots, useSettingsOfBots } from "@duckbot/data";
import type { Bot, BotSettings } from "@duckbot/domain";
import {
  Box,
  ExampleBackdrop,
  Button,
  PLATFORM,
  DuckAvatar,
  Icon,
  InlineEmpty,
  ListCard,
  ListRow,
  ListSection,
  Text,
} from "@duckbot/ui";
import { ArrowRight } from "lucide-react";
import { useRef } from "react";
import { botCharacter } from "../../bots/contacts";
import { useGiveFirstPrompt } from "../../chat/first-prompt";
import { useOverlayNavigation } from "../navigation";
import { LoadingRows, RetryButton } from "../parts";

/** Parts that the page of an App and the page of a Skill have. */

/** Each Bot with its settings. An App or a Skill is on for a Bot until the User turns it off. */
export function useBotsAndSettings() {
  const bots = useBots();
  const list = bots.data ?? [];
  const settings = useSettingsOfBots(list.map((b) => b.slug));
  return {
    all: list.map((bot, i) => ({ bot, settings: settings[i]?.data })),
    isPending: bots.isPending || settings.some((s) => s.isPending),
    isError: bots.isError || settings.some((s) => s.isError),
    retry: () => Promise.all([bots.refetch(), ...settings.filter((s) => s.isError).map((s) => s.refetch())]),
  };
}

/** The Bots that can use one App or one Skill. */
export function useBotsWith(isOn: (settings: BotSettings) => boolean) {
  const { all, ...state } = useBotsAndSettings();
  return { ...state, bots: all.flatMap((b) => (b.settings && isOn(b.settings) ? [b.bot] : [])) };
}
type BotsWith = ReturnType<typeof useBotsWith>;

interface PromptChat {
  bot: Bot | undefined;
  /** It is not known yet which Bot gets the prompt. */
  isPending: boolean;
  openChat: (prompt?: string) => void;
}

/** Opens the chat with one Bot. A second click does nothing. */
export function usePromptChat(used: BotsWith): PromptChat {
  const nav = useOverlayNavigation();
  const giveFirstPrompt = useGiveFirstPrompt();
  const started = useRef(false);
  const chief = used.bots.find((b) => b.role === "chief-of-staff");
  // Another Bot gets the prompt only when all settings say that the Chief of Staff cannot use it.
  const bot = chief ?? (used.isPending || used.isError ? undefined : used.bots[0]);
  return {
    bot,
    isPending: !bot && used.isPending,
    openChat: (prompt) => {
      if (!bot || started.current) return;
      started.current = true;
      if (prompt) giveFirstPrompt(bot.slug, prompt);
      nav.navigate(`/chat/${bot.slug}`);
    },
  };
}

/**
 * The prompts keep their place while the Bots load. If they came later, they would move the parts below them, and a
 * click on `Add account` could start a chat.
 */
export function Prompts({ prompts, chat }: { prompts: readonly string[]; chat: PromptChat }) {
  if (!chat.bot && !chat.isPending) return null;
  if ((PLATFORM as string) === "native") {
    return (
      <Box className="relative flex-col gap-2.5 overflow-hidden rounded-surface p-4">
        <ExampleBackdrop kind="skill" />
        {prompts.map((prompt) => (
          <Button
            key={prompt}
            variant="ghost"
            className="h-auto min-h-13 justify-between gap-3 rounded-xl bg-card py-3 pr-3 pl-4"
            aria-label={prompt}
            disabled={!chat.bot}
            onClick={() => chat.openChat(prompt)}
          >
            <Text className="min-w-0 flex-1 font-medium">
              {prompt.startsWith("/") && prompt.includes(" ") ? (
                <>
                  {prompt.slice(0, prompt.indexOf(" "))}
                  <Text className="font-normal">{prompt.slice(prompt.indexOf(" "))}</Text>
                </>
              ) : (
                prompt
              )}
            </Text>
            <Box className="size-7 items-center justify-center rounded-full bg-track">
              <Icon as={ArrowRight} className="size-4" />
            </Box>
          </Button>
        ))}
      </Box>
    );
  }
  return (
    <Box className="rounded-surface bg-muted p-4">
      <ListCard>
        {prompts.map((prompt) => (
          <ListRow
            key={prompt}
            title={prompt}
            value={<Icon as={ArrowRight} />}
            onSelect={chat.bot ? () => chat.openChat(prompt) : undefined}
          />
        ))}
      </ListCard>
    </Box>
  );
}

export function UsedBy({ legend, used, view }: { legend: string; used: BotsWith; view: "apps" | "skills" }) {
  const nav = useOverlayNavigation();
  if (used.isPending)
    return (
      <ListSection legend={legend}>
        <LoadingRows rows={1} />
      </ListSection>
    );
  if (used.isError)
    return (
      <InlineEmpty title="Bots did not load">
        <RetryButton onRetry={used.retry} />
      </InlineEmpty>
    );
  if (used.bots.length === 0)
    return (
      <ListSection legend={legend}>
        <Text className="text-sm text-muted-foreground">{`No Bot uses it. Turn it on in the ${view === "apps" ? "Apps" : "Skills"} page of a Bot.`}</Text>
      </ListSection>
    );
  return (
    <ListSection
      legend={legend}
      items={used.bots.map((bot) => ({
        id: bot.id,
        media: (
          <DuckAvatar
            character={botCharacter(bot)}
            size={(PLATFORM as string) === "native" ? (view === "skills" ? 16 : 36) : 20}
          />
        ),
        title: bot.name,
        chevron: true,
        onSelect: () => nav.navigate(`/chat/${bot.slug}?panel=profile&view=${view}`),
      }))}
    />
  );
}
