import { useState } from "react";
import { usePlatform, ShareId, useModelSlots, useBots, useBotSettings, useSkills, useRoutines } from "@duckbot/data";
import {
  AppLogo,
  useIsMobile,
  Button,
  Icon,
  Box,
  DuckAvatar,
  InlineEmpty,
  Input,
  DetailHeader,
  ListCard,
  ListRow,
  SectionHeader,
  Text,
} from "@duckbot/ui";
import { DeleteBotDialog } from "../../bot/delete-bot-dialog";
import { DeleteBotRow } from "../../bot/pages/profile";
import { botCharacter } from "../../bots/contacts";
import { allowsSkillVersion, interactiveBrain, type Bot } from "@duckbot/domain";
import { Plus, Brain, BookOpen, Clock } from "lucide-react";
import { MODEL_LOGOS } from "../catalog";
import { AGENT_LOGOS } from "../../computer/bridge";
import { useOverlayNavigation } from "../navigation";
import { SearchField, NotReady, submitOnEnter } from "../parts";
import { CopyRow } from "./copy-update";
import { CopySetup } from "../../bots/copy-setup";
import { BotSharing } from "./sharing";
import type { SettingsPageProps } from "../settings-tab";

export function BotsBar({ params, open }: Pick<SettingsPageProps, "params" | "open">) {
  const nav = useOverlayNavigation();
  const narrow = useIsMobile();
  const desktop = usePlatform().kind === "desktop";
  return (
    <>
      <SearchField
        className={
          desktop && params["show"]
            ? "h-11 rounded-control! border-transparent bg-sidebar-accent md:h-10"
            : !params["show"] && params["q"]
              ? "h-11 rounded-full border-transparent bg-track md:h-9"
              : "h-11 rounded-full border-transparent bg-track md:h-10"
        }
        placeholder={narrow || !params["show"] ? "Search Bots" : "Search your Bots"}
        value={params["q"] ?? ""}
        onChange={(value) => open({ ...params, q: value }, { replace: true })}
      />
      <Button
        className="size-11 rounded-full md:size-8"
        size="icon"
        variant="outline"
        aria-label="New Bot"
        onClick={() => nav.navigate("/chat?new=bot")}
      >
        <Icon as={Plus} />
      </Button>
    </>
  );
}

function SharedBotLink({ origin }: { origin: string }) {
  const nav = useOverlayNavigation();
  const [link, setLink] = useState("");
  const [invalid, setInvalid] = useState(false);
  function openLink() {
    // Accept only generated links. Never open or fetch a pasted URL.
    const prefix = origin + "/share/";
    const value = link.trim();
    const id = ShareId.safeParse(value.slice(prefix.length));
    if (!value.startsWith(prefix) || !id.success) {
      setInvalid(true);
      return;
    }
    nav.navigate("/share/" + id.data);
  }
  return (
    <Box className="flex flex-col gap-2">
      <Box className="flex flex-row items-center gap-2">
        <Input
          className="min-w-0 flex-1"
          aria-label="Shared Bot link"
          placeholder="Paste a Shared Bot link"
          aria-invalid={invalid || undefined}
          value={link}
          onChange={(event: { target: { value: string } }) => {
            setInvalid(false);
            setLink(event.target.value);
          }}
          {...submitOnEnter(openLink)}
        />
        <Button variant="outline" onClick={openLink} disabled={!link.trim()}>
          Open link
        </Button>
      </Box>
      {invalid ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">Paste a Shared Bot link from this server.</Text>
        </Box>
      ) : null}
    </Box>
  );
}

function OwnBot({ bot, open }: { bot: Bot; open: () => void }) {
  const mobile = usePlatform().kind === "mobile";
  return (
    <ListRow
      media={<DuckAvatar character={botCharacter(bot)} size={mobile ? 36 : 40} />}
      title={bot.name}
      description={bot.description}
      value={bot.isShared ? "Shared" : undefined}
      chevron
      onSelect={open}
    />
  );
}

export function YourBotsPage({ params, open }: SettingsPageProps) {
  const narrow = useIsMobile();
  const platform = usePlatform();
  const bots = useBots();
  const q = params["q"] ?? "";
  if (!bots.data) return <NotReady queries={[bots]} />;
  const query = q.trim().toLowerCase();
  const matches = bots.data.filter((bot) => bot.name.toLowerCase().includes(query));
  return (
    <Box className={platform.kind === "web" ? "flex flex-col gap-6" : "flex flex-col gap-6 md:pt-1"}>
      {narrow ? null : (
        <Box className="flex flex-row items-center gap-2">
          <BotsBar params={params} open={open} />
        </Box>
      )}
      {platform.kind === "desktop" && platform.apiOrigin ? <SharedBotLink origin={platform.apiOrigin} /> : null}
      {matches.length ? (
        [false, true].map((copy) => {
          const group = matches.filter((bot) => !!bot.isCopy === copy);
          if (!group.length && (query || !copy)) return null;
          return (
            <Box key={String(copy)} className="flex flex-col gap-2">
              <SectionHeader title={copy ? "Added from others" : "Made by you"} />
              {group.length ? (
                <ListCard>
                  {group.map((bot) =>
                    bot.isCopy ? (
                      <CopyRow key={bot.id} bot={bot} open={() => open({ bot: bot.slug, q })} />
                    ) : (
                      <OwnBot key={bot.id} bot={bot} open={() => open({ bot: bot.slug, q })} />
                    ),
                  )}
                </ListCard>
              ) : (
                <Text className="text-sm text-muted-foreground">Copies of Bots from other people appear here.</Text>
              )}
            </Box>
          );
        })
      ) : (
        <InlineEmpty title="No Bots found" description="Try another name." />
      )}
    </Box>
  );
}

export function YourBotPage({ params, open }: SettingsPageProps) {
  const web = usePlatform().kind === "web";
  const bots = useBots();
  const bot = bots.data?.find((b) => b.slug === params["bot"]);
  const nav = useOverlayNavigation();
  if (!bots.data) return <NotReady queries={[bots]} />;
  const q = params["q"] ?? "";
  const slug = params["bot"]!;
  return (
    <>
      {!bot ? (
        <InlineEmpty title="This Bot is gone" description="Choose another Bot in Your Bots." />
      ) : (
        <Box className={web ? "flex flex-col gap-6" : "flex flex-col gap-6 md:pt-1"}>
          <DetailHeader
            title={bot.name}
            description={bot.isCopy ? (bot.makerName ? "Made by " + bot.makerName : "Shared Bot") : bot.description}
            className="[overflow-wrap:anywhere]"
            media={<DuckAvatar character={botCharacter(bot)} size={60} />}
            action={
              <Button size="sm" variant="outline" onClick={() => nav.navigate(`/chat/${bot.slug}`)}>
                Open chat
              </Button>
            }
          />
          <BotSharing
            key={bot.id}
            bot={bot}
            open={params["share"] === "1" && params["delete"] !== "1"}
            setOpen={(next) => open(next ? { bot: slug, q, share: "1" } : { bot: slug, q }, { replace: !next })}
          />
          <BotSetup bot={bot} />
          <DeleteBotRow bot={bot} onDelete={() => open({ ...params, delete: "1" })} />
        </Box>
      )}
      <DeleteBotDialog
        key={slug}
        bot={bot}
        open={params["delete"] === "1"}
        onClose={() => open({ bot: slug, q }, { replace: true })}
        onDeleted={() => open({ show: "mine", q }, { replace: true })}
      />
    </>
  );
}

function BotSetup({ bot }: { bot: Bot }) {
  const hideEmptyCounts = usePlatform().kind !== "desktop";
  const nav = useOverlayNavigation();
  const settings = useBotSettings(bot.slug);
  const slots = useModelSlots();
  const skills = useSkills();
  const routines = useRoutines({ bot: bot.slug });
  const current = settings.data;
  const enabled = current && skills.data?.filter((skill) => allowsSkillVersion(current, skill));
  const brain = settings.data?.brain;
  const defaults = slots.data;
  const agent = defaults && brain && interactiveBrain(defaults, brain).agent;
  const vendors = new Set(
    defaults && brain
      ? [brain.main ?? defaults.main, brain.background ?? defaults.background, brain.backup ?? defaults.backup].flatMap(
          (slot) => (slot ? [slot.model.vendor] : []),
        )
      : [],
  );
  return (
    <Box className="flex flex-col gap-2">
      {settings.data?.copy ? <CopySetup bot={bot.slug} settings={settings.data} /> : null}
      <SectionHeader title="Set up" />
      <ListCard>
        <ListRow
          className="min-h-[50px]"
          media={<Icon as={Brain} className="size-4" />}
          title="Models"
          value={
            <>
              {agent ? <AppLogo app={AGENT_LOGOS[agent]} size={16} label={agent} /> : null}
              {Array.from(vendors, (vendor) => {
                const logo = MODEL_LOGOS[vendor];
                return logo ? <AppLogo key={vendor} app={logo} size={16} label={vendor} /> : null;
              })}
            </>
          }
          chevron
          onSelect={() => nav.navigate(`/chat/${bot.slug}?panel=profile&view=models`)}
        />
        <ListRow
          className="min-h-[50px]"
          media={<Icon as={BookOpen} className="size-4" />}
          title="Skills"
          value={hideEmptyCounts && !enabled?.length ? undefined : enabled?.length.toString()}
          chevron
          onSelect={() => nav.navigate(`/chat/${bot.slug}?panel=profile&view=skills`)}
        />
        <ListRow
          className="min-h-[50px]"
          media={<Icon as={Clock} className="size-4" />}
          title="Routines"
          value={
            hideEmptyCounts && !routines.data?.routines.length ? undefined : routines.data?.routines.length.toString()
          }
          chevron
          onSelect={() => nav.navigate(`/routines?bot=${encodeURIComponent(bot.slug)}`)}
        />
      </ListCard>
    </Box>
  );
}
