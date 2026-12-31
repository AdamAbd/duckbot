import { useBots, useCreateBot, useCreateChannel, useCreateGroup } from "@duckbot/data";
import type { BotCharacter } from "@duckbot/domain";
import {
  ActionDialog,
  Box,
  Checkbox,
  DuckAvatar,
  Field,
  FieldDescription,
  FieldLabel,
  InlineEmpty,
  Input,
  Label,
  Spinner,
  ToggleGroup,
  ToggleGroupItem,
} from "@duckbot/ui";
import { useState } from "react";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { RetryButton, errorMessage } from "../settings/parts";
import { botCharacter } from "./contacts";

/**
 * `?new=bot`, `?new=group` (Figma D0701A) and `?new=channel` (Figma D0701C): three dialogs with their
 * own name and button. The menu of `+` in the sidebar opens them. A new Bot starts read-only; the User
 * changes its Policy in the Bot Panel.
 */

export type NewKind = "bot" | "group" | "channel";

export function newKindOf(value: string | undefined): NewKind | null {
  return value === "bot" || value === "group" || value === "channel" ? value : null;
}

const TEXTS = {
  bot: {
    title: "New Bot",
    description: "A new Bot starts read-only. Change its Policy in the Bot Panel.",
    name: "Name",
    example: "Research Bot",
    create: "Create",
  },
  group: {
    title: "New Group",
    description: "Talk with your Bots at the same time.",
    name: "Group name",
    example: "Launch team",
    create: "Create Group",
  },
  channel: {
    title: "New Channel",
    description: "A place where Bots post and reply in Threads.",
    name: "Channel name",
    example: "pricing-desk",
    create: "Create Channel",
  },
} satisfies Record<NewKind, Record<string, string>>;

/** The server refuses fewer Bots. */
const MIN_BOTS = { group: 2, channel: 1 };
const MIN_TEXT = { group: "Select two or more Bots.", channel: "Select one or more Bots." };

const CHARACTERS: readonly BotCharacter[] = ["research-bot", "code-bot", "chief-of-staff"];

const DUCK_LABELS: Record<BotCharacter, string> = {
  "research-bot": "Research duck",
  "code-bot": "Code duck",
  "chief-of-staff": "Chief duck",
};

type ChangeEvent = { target: { value: string } };

export function NewDialog({ kind }: { kind: NewKind }) {
  const nav = useNavigation();
  const setSearch = useSearchUpdater();
  const bots = useBots();
  const createBot = useCreateBot();
  const createGroup = useCreateGroup();
  const createChannel = useCreateChannel();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [character, setCharacter] = useState<BotCharacter>("research-bot");
  const [members, setMembers] = useState<string[]>([]);
  const list = bots.data ?? [];
  const close = () => setSearch({ new: undefined });
  const pending = createBot.isPending || createGroup.isPending || createChannel.isPending;
  const error = createBot.error ?? createGroup.error ?? createChannel.error;
  const text = TEXTS[kind];
  const ready = name.trim().length > 0 && (kind === "bot" || members.length >= MIN_BOTS[kind]);

  const submit = () => {
    if (!ready || pending) return;
    const trimmed = name.trim();
    const about = description.trim();
    if (kind === "bot")
      createBot.mutate(
        { name: trimmed, character, ...(about ? { description: about } : {}) },
        { onSuccess: (bot) => nav.navigate(`/chat/${bot.slug}`) },
      );
    else if (kind === "group")
      createGroup.mutate({ name: trimmed, bots: members }, { onSuccess: (g) => nav.navigate(`/groups/${g.id}`) });
    else
      createChannel.mutate(
        { name: trimmed, bots: members, ...(about ? { description: about } : {}) },
        { onSuccess: (c) => nav.navigate(`/channels/${c.slug}`) },
      );
  };

  const toggle = (slug: string, on: boolean) =>
    setMembers((m) => (on ? [...m.filter((s) => s !== slug), slug] : m.filter((s) => s !== slug)));

  return (
    <ActionDialog
      wide={kind !== "bot"}
      open
      onOpenChange={(open) => (open ? undefined : close())}
      title={text.title}
      description={text.description}
      error={error ? errorMessage(error) : null}
      primaryAction={{
        label: text.create,
        disabled: !ready,
        loading: pending,
        loadingLabel: "Creating…",
        onAction: submit,
      }}
    >
      <Box className="flex flex-col gap-5">
        <Field>
          <FieldLabel htmlFor="new-name">{text.name}</FieldLabel>
          <Input
            id="new-name"
            maxLength={80}
            placeholder={text.example}
            value={name}
            onChange={(e: ChangeEvent) => setName(e.target.value)}
          />
        </Field>
        {kind !== "group" ? (
          <Field>
            <FieldLabel htmlFor="new-description">
              {kind === "bot" ? "Description" : "Description (optional)"}
            </FieldLabel>
            <Input
              id="new-description"
              maxLength={kind === "bot" ? 500 : 300}
              placeholder={kind === "bot" ? "Finds sources and checks facts." : "What this Channel is for."}
              value={description}
              onChange={(e: ChangeEvent) => setDescription(e.target.value)}
            />
          </Field>
        ) : null}
        {kind === "bot" ? (
          <Field>
            <FieldLabel>Duck</FieldLabel>
            <ToggleGroup
              type="single"
              size="sm"
              value={character}
              onValueChange={(v: string) => (v ? setCharacter(v as BotCharacter) : undefined)}
              aria-label="Duck"
            >
              {CHARACTERS.map((c) => (
                <ToggleGroupItem key={c} value={c} aria-label={DUCK_LABELS[c]}>
                  <DuckAvatar character={c} size={20} />
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
        ) : (
          <Field>
            <FieldLabel>Bots</FieldLabel>
            <FieldDescription>{MIN_TEXT[kind]}</FieldDescription>
            {bots.isPending ? <Spinner /> : null}
            {bots.isError && !bots.data ? (
              <InlineEmpty title="Could not load your Bots">
                <RetryButton label="Retry" onRetry={() => bots.refetch()} />
              </InlineEmpty>
            ) : null}
            <Box className="flex flex-col gap-2">
              {list.map((b) => (
                <Box key={b.slug} className="flex flex-row items-center gap-2">
                  <Checkbox
                    id={`member-${b.slug}`}
                    checked={members.includes(b.slug)}
                    onCheckedChange={(on: boolean) => toggle(b.slug, on === true)}
                  />
                  <DuckAvatar character={botCharacter(b)} size={20} />
                  <Label htmlFor={`member-${b.slug}`} className="text-sm font-normal">
                    {b.name}
                  </Label>
                </Box>
              ))}
            </Box>
            {bots.data && list.length < MIN_BOTS[kind] ? (
              <FieldDescription>You have too few Bots. Make a new Bot first.</FieldDescription>
            ) : null}
          </Field>
        )}
      </Box>
    </ActionDialog>
  );
}

/** Host for `AppPage`: renders the dialog while `?new=` is set. */
export function NewOverlay() {
  const nav = useNavigation();
  const kind = newKindOf(nav.search.new);
  return kind ? <NewDialog key={kind} kind={kind} /> : null;
}
