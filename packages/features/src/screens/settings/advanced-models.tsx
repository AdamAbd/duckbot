import { AdvancedSlot, type ModelSlots } from "@duckbot/domain";
import { Box, Collapsible, CollapsibleContent, CollapsibleTrigger, Icon, Text, useIsMobile } from "@duckbot/ui";
import { ChevronDown, ChevronUp, ListChecks, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { MODEL_LOGOS, modelLabel, vendorLabel } from "./catalog";
import { Logo } from "./parts";
import { CardBody, PickerButton, type Choice } from "./slot-cards";
import { SlotPicker, type SlotPickerProps } from "./slot-picker";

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
};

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

/** The foldable `Advanced` part of Settings → Models (Figma 10.04 G38, 10.07 M37). Not Advanced Mode. */
export function AdvancedModels({ open, onOpenChange, slot, onSlot, ...picker }: AdvancedModelsProps) {
  const phone = useIsMobile();
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="w-full overflow-hidden rounded-surface border border-border bg-card shadow-solid-card"
    >
      <CollapsibleTrigger className="focus-line flex min-h-16 w-full flex-row items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted/50 focus-visible:ring-inset">
        <Icon as={SlidersHorizontal} className="size-4 shrink-0" />
        <Box className="flex min-w-0 flex-1 flex-col">
          <Text as="span" className="text-sm font-medium">
            Advanced
          </Text>
          <Text as="span" className="text-sm text-muted-foreground">
            Optional models for special work.
          </Text>
        </Box>
        <Icon as={open ? ChevronUp : ChevronDown} className="size-4 shrink-0" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        {open
          ? AdvancedSlot.options.map((id) => {
              const { title, description, icon, about } = ROWS[id];
              const model = picker.slots.advanced?.[id]?.model;
              const choice = (
                <Box
                  className={phone ? "mt-2 flex flex-row items-center gap-2" : "flex w-48 flex-row items-center gap-2"}
                >
                  {model ? <Logo app={MODEL_LOGOS[model.vendor] ?? null} name={vendorLabel(model.vendor)} /> : null}
                  <Text as="span" className="min-w-0 truncate text-left text-sm font-medium">
                    {model ? modelLabel(model.model) : "None"}
                  </Text>
                </Box>
              );
              return (
                <Box key={id} className="px-4">
                  <Box className="h-px w-full bg-divider" />
                  <PickerButton
                    title={title}
                    phone={phone}
                    align="end"
                    className={`w-full flex-row gap-3 rounded-none border-0 px-0 py-3 shadow-none ${phone ? "" : "items-center"}`}
                    open={slot === id}
                    onOpenChange={(next) => onSlot(next ? id : null)}
                    picker={<SlotPicker slot={id} title={title} empty="None" about={about} phone={phone} {...picker} />}
                  >
                    <Icon as={icon} />
                    <Box className="flex min-w-0 flex-1 flex-col">
                      <Text as="span" className="text-left text-sm font-medium">
                        {title}
                      </Text>
                      <Text as="span" className="text-left text-sm font-normal text-muted-foreground">
                        {description}
                      </Text>
                      {phone ? choice : null}
                    </Box>
                    {phone ? null : choice}
                    <Icon as={ChevronDown} />
                  </PickerButton>
                </Box>
              );
            })
          : null}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The Advanced Models of one Bot in an open list (Figma 12.10 J22, 12.13 N18). `slots` has only its own choices. */
export function AdvancedList({
  defaults,
  slot,
  onSlot,
  ...picker
}: Omit<AdvancedModelsProps, "open" | "onOpenChange"> & { defaults: ModelSlots }) {
  const phone = useIsMobile();
  return (
    <Box className="w-full overflow-hidden rounded-surface border border-border bg-card shadow-solid-card">
      {AdvancedSlot.options.map((id, i) => {
        const { title, about, ...card } = ROWS[id];
        const own = picker.slots.advanced?.[id];
        const global = defaults.advanced?.[id]?.model ?? null;
        const model = own === undefined ? global : own?.model;
        const choice: Choice = model
          ? {
              logo: { app: MODEL_LOGOS[model.vendor] ?? null, name: vendorLabel(model.vendor) },
              name: modelLabel(model.model),
              ...(own === undefined ? { options: "Default" } : {}),
            }
          : { name: own === null ? "None" : "Not set" };
        return (
          <Box key={id} className="px-4">
            {i > 0 ? <Box className="h-px w-full bg-divider" /> : null}
            <PickerButton
              title={title}
              phone={phone}
              align="end"
              className="w-full flex-row gap-3 rounded-none border-0 px-0 py-3 shadow-none"
              open={slot === id}
              onOpenChange={(next) => onSlot(next ? id : null)}
              picker={
                <SlotPicker slot={id} title={title} defaultModel={global} about={about} phone={phone} {...picker} />
              }
            >
              <CardBody card={{ title, ...card }} choice={choice} stacked />
            </PickerButton>
          </Box>
        );
      })}
    </Box>
  );
}
