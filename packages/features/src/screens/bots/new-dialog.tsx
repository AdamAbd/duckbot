import { useBots, useCreateBot, useCreateChannel, useCreateGroup } from "@duckbot/data";
import type { BotCharacter } from "@duckbot/domain";
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DuckAvatar,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Label,
  Text,
  ToggleGroup,
  ToggleGroupItem,
} from "@duckbot/ui";
import { useState } from "react";
import { useNavigation, useSearchUpdater } from "../../navigation";
import { errorMessage } from "../settings/parts";
import { botCharacter } from "./contacts";

/**
 * `?new=bot|group|channel` (Design Backlog: Bot, Group and Channel creation). The smallest flow
 * built from existing parts: one Dialog, a three-way toggle, a name, and member checkboxes.
 * A new Bot starts read-only; the User changes its Policy in the Bot Panel.
 */

export type NewKind = "bot" | "group" | "channel";

export function newKindOf(value: string | undefined): NewKind | null {
  return value === "bot" || value === "group" || value === "channel" ? value : null;
}

const TITLES: Record<NewKind, { title: string; description: string }> = {
  bot: { title: "New Bot", description: "A new Bot starts read-only. Change its Policy in the Bot Panel." },
  group: { title: "New Group", description: "Talk with two or more Bots at the same time." },
  channel: { title: "New Channel", description: "A place where Bots post and reply in threads." },
};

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
  const minMembers = kind === "group" ? 2 : 1;
  const ready = name.trim().length > 0 && (kind === "bot" || members.length >= minMembers);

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
    // A request that started cannot stop, so the dialog waits for its answer.
    <Dialog open onOpenChange={(open: boolean) => (!open && !pending ? close() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{TITLES[kind].title}</DialogTitle>
          <DialogDescription>{TITLES[kind].description}</DialogDescription>
        </DialogHeader>
        <Box className="flex flex-col gap-5">
          <ToggleGroup
            type="single"
            variant="track"
            size="sm"
            value={kind}
            onValueChange={(v: string) => (newKindOf(v) ? setSearch({ new: v }, { replace: true }) : undefined)}
            aria-label="What to create"
          >
            <ToggleGroupItem value="bot">Bot</ToggleGroupItem>
            <ToggleGroupItem value="group">Group</ToggleGroupItem>
            <ToggleGroupItem value="channel">Channel</ToggleGroupItem>
          </ToggleGroup>
          <Field>
            <FieldLabel htmlFor="new-name">Name</FieldLabel>
            <Input
              id="new-name"
              placeholder={kind === "bot" ? "Research Bot" : kind === "group" ? "Launch team" : "pricing-desk"}
              value={name}
              onChange={(e: ChangeEvent) => setName(e.target.value)}
            />
          </Field>
          {kind !== "group" ? (
            <Field>
              <FieldLabel htmlFor="new-description">Description</FieldLabel>
              <Input
                id="new-description"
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
              <FieldDescription>
                {kind === "group" ? "Pick at least two Bots." : "The Chief of Staff posts the welcome."}
              </FieldDescription>
            </Field>
          )}
          {error ? <Text className="text-sm text-destructive">{errorMessage(error)}</Text> : null}
        </Box>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={close}>
            Cancel
          </Button>
          <Button disabled={!ready} loading={pending} loadingLabel="Creating…" onClick={submit}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Host for `AppPage`: renders the dialog while `?new=` is set. */
export function NewOverlay() {
  const nav = useNavigation();
  const kind = newKindOf(nav.search.new);
  return kind ? <NewDialog key={kind} kind={kind} /> : null;
}
