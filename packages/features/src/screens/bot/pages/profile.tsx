import { useApps, useMcpServers, useSkills } from "@duckbot/data";
import {
  allowsSkillVersion,
  appsOfUser,
  isAppOnForBot,
  isMcpServerOn,
  type Bot,
  type BotSettings,
} from "@duckbot/domain";
import {
  Box,
  Button,
  ButtonAction,
  Field,
  FieldError,
  FieldLabel,
  Icon,
  Input,
  ListCard,
  ListRow,
  PLATFORM,
  SectionHeader,
  Skeleton,
  Text,
  Textarea,
  useIsMobile,
} from "@duckbot/ui";
import { BookOpen, Brain, BrainCircuit, Calendar, Laptop, Link, Link2, Trash2 } from "lucide-react";
import { LoadFailure } from "../../desk/load-failure";
import { appLogo } from "../../settings/catalog";
import { Logo, submitOnEnter } from "../../settings/parts";
import type { ProfileView } from "../bot-route";
import { useBotProfile } from "../use-bot-profile";

const RUNS_ON: Record<BotSettings["execution"], string> = {
  cloud: "Cloud",
  desktop: "Desktop",
  computer: "Instabox",
};

type Change = { target: { value: string } };

/** Name and Instructions. `Save` and `Cancel` show only when there is a change. */
function Identity({ profile }: { profile: ReturnType<typeof useBotProfile> }) {
  const { settings, name, instructions, nameError, instructionsError, saving } = profile;
  const phone = useIsMobile();
  // In a drawer, the buttons are 44 px high and use the full width.
  const SaveButton = phone ? ButtonAction : Button;
  return (
    <Box className="flex flex-col gap-4">
      <Field data-invalid={nameError ? true : undefined}>
        <FieldLabel htmlFor="bot-name">Name</FieldLabel>
        <Input
          id="bot-name"
          aria-label="Name"
          value={name}
          readOnly={saving}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? "bot-name-error" : undefined}
          onChange={(e: Change) => profile.edit("name", e.target.value)}
          {...submitOnEnter(() => void profile.save())}
        />
        {nameError ? <FieldError id="bot-name-error">{nameError}</FieldError> : null}
      </Field>
      {instructions !== undefined ? (
        <Field data-invalid={instructionsError ? true : undefined}>
          <FieldLabel htmlFor="bot-instructions">Instructions</FieldLabel>
          <Textarea
            id="bot-instructions"
            aria-label="Instructions"
            value={instructions}
            readOnly={saving}
            placeholder="No instructions yet"
            className="max-h-80 min-h-16 resize-none"
            aria-invalid={instructionsError ? true : undefined}
            aria-describedby={instructionsError ? "bot-instructions-error" : undefined}
            onChange={(e: Change) => profile.edit("instructions", e.target.value)}
          />
          {instructionsError ? <FieldError id="bot-instructions-error">{instructionsError}</FieldError> : null}
        </Field>
      ) : settings.isError || settings.isPaused ? (
        <LoadFailure subject="the instructions" onRetry={() => settings.refetch()} />
      ) : (
        <Box role="progressbar" aria-label="Loading">
          <Skeleton className="h-16 w-full rounded-surface" />
        </Box>
      )}
      {profile.failed ? (
        <Box role="alert">
          <Text className="text-sm text-destructive">Could not save. Your changes are still here.</Text>
        </Box>
      ) : null}
      {profile.changed ? (
        <Box className={phone ? "flex flex-col gap-2" : "flex flex-row gap-2"}>
          <SaveButton
            disabled={Boolean(nameError ?? instructionsError)}
            loading={saving}
            loadingLabel="Saving…"
            onClick={() => void profile.save()}
          >
            {profile.failed ? "Try again" : "Save"}
          </SaveButton>
          <SaveButton
            {...(phone ? { tone: "secondary" } : { variant: "outline" })}
            disabled={saving}
            onClick={profile.cancel}
          >
            Cancel
          </SaveButton>
        </Box>
      ) : null}
    </Box>
  );
}

/** `Profile`: the name, the instructions, and the pages of the Bot (Figma 12.01 J1, 12.03 N1). */
export function ProfileTab({
  bot,
  onDrill,
  onDelete,
  onOpenRoutines,
}: {
  bot: Bot;
  onDrill: (view: ProfileView) => void;
  onDelete: () => void;
  onOpenRoutines: () => void;
}) {
  const web = (PLATFORM as string) === "web";
  const profile = useBotProfile(bot);
  const settings = profile.settings.data;
  const skills = useSkills().data;
  const apps = useApps().data;
  const servers = useMcpServers().data;
  // No value before the data is here: `None yet` would be wrong.
  const { agent, main, background, backup, advanced = {} } = settings?.brain ?? {};
  // `None` for an Advanced Model is an own choice too.
  const overrides = [agent ?? main, background, backup].filter(Boolean).length + Object.keys(advanced).length;
  const onApps =
    settings && apps && servers
      ? [
          ...appsOfUser(apps.connections, servers)
            .filter((c) => isAppOnForBot(c, settings))
            .map((c) => ({ id: c.toolkit, app: c.toolkit, name: c.name })),
          ...servers
            .filter((m) => !m.app && isMcpServerOn({ id: m.id }, settings))
            .map((m) => ({ id: m.id, app: "", name: m.name })),
        ]
      : undefined;
  const onSkills = settings && skills ? skills.filter((s) => allowsSkillVersion(settings, s)).length : undefined;
  return (
    <Box className="flex flex-col gap-6">
      <Identity profile={profile} />
      <Box className="flex flex-col gap-2">
        <SectionHeader title="Works with" />
        <ListCard className={web ? "[&_[data-slot=item]]:min-h-[50px]" : undefined}>
          <ListRow
            media={<Icon as={web ? Brain : BrainCircuit} className="size-4" />}
            title="Models"
            value={
              settings
                ? overrides > 0
                  ? `${overrides} own ${overrides === 1 ? "model" : "models"}`
                  : "Default models"
                : undefined
            }
            chevron
            onSelect={() => onDrill("models")}
          />
          <ListRow
            media={<Icon as={web ? Link : Link2} className="size-4" />}
            title="Apps"
            value={
              onApps?.length ? (
                <Box className="flex flex-row items-center gap-1">
                  {onApps.slice(0, 3).map((c) => (
                    <Logo key={c.id} app={appLogo(c.app)} name={c.name} />
                  ))}
                </Box>
              ) : onApps ? (
                "None yet"
              ) : undefined
            }
            chevron
            onSelect={() => onDrill("apps")}
          />
          <ListRow
            media={<Icon as={BookOpen} className="size-4" />}
            title="Skills"
            value={
              onSkills === undefined
                ? undefined
                : web
                  ? String(onSkills)
                  : `${onSkills} ${onSkills === 1 ? "skill" : "skills"}`
            }
            chevron
            onSelect={() => onDrill("skills")}
          />
          <ListRow
            media={<Icon as={Laptop} className="size-4" />}
            title="Computers"
            value={settings ? RUNS_ON[settings.execution] : undefined}
            chevron
            onSelect={() => onDrill("computers")}
          />
          <ListRow
            media={<Icon as={Calendar} className="size-4" />}
            title="Routines"
            value="See schedule"
            chevron
            onSelect={onOpenRoutines}
          />
        </ListCard>
      </Box>
      <DeleteBotRow bot={bot} onDelete={onDelete} />
    </Box>
  );
}

export function DeleteBotRow({ bot, onDelete }: { bot: Bot; onDelete: () => void }) {
  return bot.role === "chief-of-staff" ? null : (
    <ListCard>
      <ListRow
        media={<Icon as={Trash2} className="size-4" />}
        title="Delete Bot"
        description="Removes its chats and Memory"
        chevron
        onSelect={onDelete}
      />
    </ListCard>
  );
}
