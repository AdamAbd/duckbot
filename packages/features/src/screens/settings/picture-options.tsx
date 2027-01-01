import { usePictureOptions } from "@duckbot/data";
import {
  fixedPictureOptions,
  pictureOptionsInUse,
  pictureQualityLabel,
  type AdvancedAssignment,
} from "@duckbot/domain";
import { Box, Icon, Text, ToggleGroup, ToggleGroupItem } from "@duckbot/ui";
import { Check } from "lucide-react";
import { NotReady } from "./parts";

const AUTO = "auto";
/** One row has space for `Auto` and this many shapes. More go below each other. */
const ONE_ROW = 3;

/** Duck Bot has the options of OpenAI and Google. OpenRouter sends the options of each Model. */
function useOptions({ model, quality, shape }: AdvancedAssignment) {
  const fixed = fixedPictureOptions(model);
  const query = usePictureOptions(fixed ? null : model);
  const options = fixed ?? query.data;
  return { query, options, used: options && pictureOptionsInUse(options, { quality, shape }) };
}

/** The quality and the shape below the name of the Model in a row of Settings (Figma 10.09 G40). */
export function PictureOptionsName({ choice }: { choice: AdvancedAssignment }) {
  const { used } = useOptions(choice);
  return used ? (
    <Text as="span" className="min-w-0 truncate text-left text-sm font-normal text-muted-foreground">
      {[pictureQualityLabel(used.quality), used.shape].filter(Boolean).join(" · ")}
    </Text>
  ) : null;
}

/** Only the options of the Model in use. `Auto` sends no option, so the Model decides. */
export function PictureOptionsPicker({
  choice,
  compact,
  itemClass,
  onChange,
}: {
  choice: AdvancedAssignment;
  compact: boolean;
  itemClass: string;
  onChange: (change: Pick<AdvancedAssignment, "quality" | "shape">) => void;
}) {
  const { query, options, used } = useOptions(choice);
  if (!options || !used) return <NotReady queries={[query]} rows={3} />;
  const { quality = AUTO, shape = AUTO } = used;
  const saved = (next: string) => (next === AUTO ? undefined : next);
  const qualityTrack = compact && options.quality.length <= ONE_ROW;
  const row = options.shape.length <= ONE_ROW;
  return (
    <>
      {options.quality.length > 0 ? (
        <Box className="flex flex-col gap-2">
          <Text className="text-sm font-medium">Quality</Text>
          <ToggleGroup
            type="single"
            orientation={qualityTrack ? "horizontal" : "vertical"}
            variant={qualityTrack ? "track" : "default"}
            aria-label="Quality"
            value={quality}
            onValueChange={(next: string) => {
              // An empty value is a second press on the choice in use.
              if (next) onChange({ quality: saved(next) });
            }}
            className={qualityTrack ? "w-full" : "w-full flex-col items-stretch gap-1 md:gap-0.5"}
          >
            {[AUTO, ...options.quality].map((value) => (
              <ToggleGroupItem key={value} value={value} className={qualityTrack ? "min-w-0 flex-1 px-1" : itemClass}>
                <Text as="span" className={qualityTrack ? "text-sm" : "min-w-0 flex-1 text-left text-sm"}>
                  {pictureQualityLabel(saved(value))}
                </Text>
                {!qualityTrack && value === AUTO && quality !== AUTO ? (
                  <Text as="span" className="text-sm text-muted-foreground">
                    Default
                  </Text>
                ) : null}
                {!qualityTrack && quality === value ? <Icon as={Check} /> : null}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Box>
      ) : null}
      {options.shape.length > 0 ? (
        <Box className="flex flex-col gap-2">
          <Text className="text-sm font-medium">Shape</Text>
          <ToggleGroup
            type="single"
            variant={row ? "track" : "outline"}
            aria-label="Shape"
            value={shape}
            onValueChange={(next: string) => {
              if (next) onChange({ shape: saved(next) });
            }}
            className={row ? "w-full" : "w-full flex-row flex-wrap gap-1"}
          >
            {[AUTO, ...options.shape].map((value) => (
              <ToggleGroupItem key={value} value={value} className={row ? "min-w-0 flex-1 px-1" : "px-2"}>
                <Text as="span" className="text-sm">
                  {value === AUTO ? "Auto" : value}
                </Text>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Box>
      ) : null}
      {options.quality.length + options.shape.length === 0 ? (
        <Text className="text-sm text-muted-foreground">This model has no options.</Text>
      ) : null}
    </>
  );
}
