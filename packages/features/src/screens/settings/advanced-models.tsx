import { useModelCatalog } from "@duckbot/data";
import { type AdvancedSlot, type ModelCatalog, type ModelRef, type ModelSlots, shownSlots } from "@duckbot/domain";
import { Box, Collapsible, CollapsibleContent, CollapsibleTrigger, Icon, Text, useIsMobile } from "@duckbot/ui";
import {
  AudioLines,
  ChevronDown,
  ChevronUp,
  Image,
  ListChecks,
  Mic,
  SlidersHorizontal,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { MODEL_LOGOS, modelLabel, modelStopText, vendorLabel } from "./catalog";
import { Logo } from "./parts";
import { PictureOptionsName } from "./picture-options";
import { CardBody, PickerButton, type Choice } from "./slot-cards";
import { SlotPicker, type SlotPickerProps } from "./slot-picker";
import { VoiceName } from "./voices";

const ROWS: Record<
  AdvancedSlot,
  { title: string; description: string; icon: LucideIcon; about: NonNullable<SlotPickerProps["about"]> }
> = {
  decision: {
    title: "Decision model",
    description: "Picks who replies in a Group.",
    icon: ListChecks,
    about: [
      { title: "Used for", text: "Picks the Bots that reply in a Group in Auto mode." },
      { title: "Not sure?", text: "The Background model decides." },
    ],
  },
  image: {
    title: "Image model",
    description: "Makes and edits pictures.",
    icon: Image,
    about: [
      { title: "Used for", text: "Pictures that you ask a Bot for, up to 4 in one answer." },
      {
        title: "Your description",
        text: "Goes to the provider of this model, with the picture that you want to change.",
      },
      { title: "Not set", text: "Your Bots can't make images." },
    ],
  },
  speech: {
    title: "Speech model",
    description: "Reads answers aloud.",
    icon: Volume2,
    about: [
      { title: "Used for", text: "Read aloud in the menu of an answer." },
      { title: "Your text", text: "The answer goes to the provider of this model. Duck Bot does not store the audio." },
      { title: "Not set", text: "Read aloud is hidden." },
    ],
  },
  realtime: {
    title: "Realtime model",
    description: "Talks with you live.",
    icon: AudioLines,
    about: [
      { title: "Live voice", text: "Pick a model to see its voices." },
      { title: "Not set", text: "Live voice stays off." },
    ],
  },
  transcription: {
    title: "Transcription model",
    description: "Turns voice into text.",
    icon: Mic,
    about: [
      { title: "Used for", text: "Voice messages. You check the text first." },
      { title: "Your voice", text: "Goes to the provider of this model. Duck Bot does not store it." },
      { title: "Not set", text: "The microphone button is hidden." },
    ],
  },
};

/** The function of a slot, or the stop date of the Model in use. */
function describe(id: AdvancedSlot, model: ModelRef | null | undefined, catalog: ModelCatalog): string {
  return (model && modelStopText(model, catalog)?.line) || ROWS[id].description;
}

export interface AdvancedModelsProps extends Pick<
  SlotPickerProps,
  "slots" | "vendors" | "pending" | "error" | "onChange" | "onAddProvider" | "onOpenProvider"
> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The row with the open picker. */
  slot: AdvancedSlot | null;
  onSlot: (slot: AdvancedSlot | null) => void;
}

interface AdvancedListProps extends Omit<AdvancedModelsProps, "open" | "onOpenChange" | "slot" | "onChange"> {
  /** The choices in Settings. */
  defaults: ModelSlots;
  slot: string | null;
  onChange: (slot: AdvancedSlot, edit: Parameters<SlotPickerProps["onChange"]>[0]) => void;
}

/** One row that opens the picker of its slot. */
function AdvancedRow({
  id,
  phone,
  divider,
  slot,
  onSlot,
  picker,
  children,
  stacked,
}: Pick<AdvancedListProps, "slot" | "onSlot"> & {
  id: AdvancedSlot;
  phone: boolean;
  divider: boolean;
  picker: ReactNode;
  children: ReactNode;
  stacked?: boolean;
}) {
  return (
    <Box>
      {divider ? <Box className="mx-4 h-px bg-divider" /> : null}
      <PickerButton
        title={ROWS[id].title}
        phone={phone}
        align="end"
        advanced
        className={`w-full flex-row gap-3 rounded-none border-0 shadow-none focus-visible:ring-inset ${stacked || phone ? "items-start p-3.5" : "items-center px-4 py-3"}`}
        open={slot === id}
        onOpenChange={(next) => onSlot(next ? id : null)}
        picker={picker}
      >
        {children}
      </PickerButton>
    </Box>
  );
}

/** The foldable `Advanced` part of Settings → Models (Figma 10.04 G38, 10.07 M37). Not Advanced Mode. */
export function AdvancedModels({ open, onOpenChange, slot, onSlot, ...picker }: AdvancedModelsProps) {
  const phone = useIsMobile();
  const catalog = useModelCatalog();
  const shown = shownSlots(picker.slots.advanced);
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="w-full overflow-hidden rounded-surface border border-border bg-card shadow-solid-card"
    >
      <CollapsibleTrigger className="focus-line flex min-h-16 w-full flex-row items-center gap-3 md:gap-3.5 px-4 py-3 text-left text-sm hover:bg-muted/50 focus-visible:ring-inset">
        <Icon as={SlidersHorizontal} className="size-4 shrink-0 md:size-5" />
        <Box className="flex min-w-0 flex-1 flex-col">
          <Text as="span" className="text-sm font-medium">
            Advanced
          </Text>
          <Text as="span" className="text-sm text-muted-foreground">
            {shown.includes("decision") ? "Decision, image and voice models." : "Image and voice models."}
          </Text>
        </Box>
        <Icon as={open ? ChevronUp : ChevronDown} className="size-4 shrink-0" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        {open
          ? shown.map((id) => {
              const { title, icon, about } = ROWS[id];
              const saved = picker.slots.advanced?.[id];
              const model = saved?.model;
              const choice = (
                <Box
                  className={phone ? "mt-2 flex flex-row items-center gap-2" : "flex w-48 flex-row items-center gap-2"}
                >
                  {model ? <Logo app={MODEL_LOGOS[model.vendor] ?? null} name={vendorLabel(model.vendor)} /> : null}
                  <Box className={phone ? "flex min-w-0 flex-1 flex-row items-center gap-2" : "flex min-w-0 flex-col"}>
                    <Text
                      as="span"
                      className={`min-w-0 truncate text-left text-sm font-medium ${phone ? "flex-1" : ""}`}
                    >
                      {model ? modelLabel(model.model) : "None"}
                    </Text>
                    {(id === "speech" || id === "realtime") && saved ? <VoiceName choice={saved} /> : null}
                    {id === "image" && saved ? <PictureOptionsName choice={saved} /> : null}
                  </Box>
                </Box>
              );
              return (
                <AdvancedRow
                  key={id}
                  id={id}
                  phone={phone}
                  divider
                  slot={slot}
                  onSlot={onSlot}
                  picker={<SlotPicker slot={id} title={title} empty="None" about={about} phone={phone} {...picker} />}
                >
                  <Icon as={icon} />
                  <Box className="flex min-w-0 flex-1 flex-col">
                    <Text as="span" className="text-left text-sm font-medium">
                      {title}
                    </Text>
                    <Text as="span" className="text-left text-sm font-normal text-muted-foreground">
                      {describe(id, model, catalog)}
                    </Text>
                    {phone ? choice : null}
                  </Box>
                  {phone ? null : choice}
                  <Icon as={ChevronDown} />
                </AdvancedRow>
              );
            })
          : null}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The Advanced Models of one Bot in an open list (Figma 12.10 J22, 12.13 N18). `slots` has only its own choices. */
export function AdvancedList({ defaults, slot, onSlot, onChange, ...picker }: AdvancedListProps) {
  const phone = useIsMobile();
  const catalog = useModelCatalog();
  return (
    <Box className="w-full overflow-hidden rounded-surface border border-border bg-card shadow-solid-card">
      {shownSlots(defaults.advanced, picker.slots.advanced).map((id, i) => {
        const { title, about, icon } = ROWS[id];
        const own = picker.slots.advanced?.[id];
        const global = defaults.advanced?.[id]?.model ?? null;
        const model = own === undefined ? global : own?.model;
        const choice: Choice = model
          ? {
              logo: { app: MODEL_LOGOS[model.vendor] ?? null, name: vendorLabel(model.vendor) },
              name: modelLabel(model.model),
              ...(own === undefined ? { options: "Default" } : {}),
            }
          : { name: own === null ? "None" : "Not set", muted: own !== null };
        return (
          <AdvancedRow
            key={id}
            id={id}
            phone={phone}
            stacked
            divider={i > 0}
            slot={slot}
            onSlot={onSlot}
            picker={
              <SlotPicker
                slot={id}
                title={title}
                defaultModel={global}
                about={about}
                phone={phone}
                onChange={(edit) => onChange(id, edit)}
                {...picker}
              />
            }
          >
            <CardBody card={{ title, icon, description: describe(id, model, catalog) }} choice={choice} stacked />
          </AdvancedRow>
        );
      })}
    </Box>
  );
}
