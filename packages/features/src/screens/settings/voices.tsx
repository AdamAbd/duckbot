import { useSpeechVoices } from "@duckbot/data";
import { fixedVoices, voiceInUse, type AdvancedAssignment } from "@duckbot/domain";
import { Box, Icon, PLATFORM, Text, ToggleGroup, ToggleGroupItem } from "@duckbot/ui";
import { Check } from "lucide-react";
import { NotReady } from "./parts";

/** The voices of the selected Speech Model (Figma 10.10 G41). Duck Bot has the list of OpenAI. ElevenLabs sends its own. */
function useVoices({ model, voice }: AdvancedAssignment) {
  const fixed = fixedVoices(model);
  const query = useSpeechVoices(fixed ? null : model);
  const voices = fixed ?? query.data;
  return { query, voices, used: voices && voiceInUse(voices, voice) };
}

/** The voice below the name of the Model in a row of Settings. */
export function VoiceName({ choice }: { choice: AdvancedAssignment }) {
  const { used } = useVoices(choice);
  return used ? (
    <Text as="span" className="min-w-0 truncate text-left text-sm font-normal text-muted-foreground">
      {used.name}
    </Text>
  ) : null;
}

/** Only the voices of the Model in use. A saved voice that this Model does not have shows as the first voice. */
export function VoiceList({
  choice,
  itemClass,
  onChange,
}: {
  choice: AdvancedAssignment;
  itemClass: string;
  onChange: (voice: string) => void;
}) {
  const { query, voices, used } = useVoices(choice);
  return (
    <Box className="flex flex-col gap-2">
      <Text className="text-sm font-medium">Voice</Text>
      {!voices ? (
        <NotReady queries={[query]} rows={3} />
      ) : voices.length === 0 ? (
        <Text className="text-sm text-muted-foreground">No voices for this model. Add one at the provider.</Text>
      ) : (
        <ToggleGroup
          type="single"
          orientation="vertical"
          aria-label="Voice"
          value={used?.id ?? ""}
          onValueChange={(next: string) => {
            // An empty value is a second press on the voice in use.
            if (next) onChange(next);
          }}
          className={`w-full flex-col flex-nowrap items-stretch gap-1 ${(PLATFORM as string) === "web" ? "max-h-64 overflow-y-auto rounded-none md:gap-0.5" : ""}`}
        >
          {voices.map((voice) => (
            <ToggleGroupItem key={voice.id} value={voice.id} className={`${itemClass} shrink-0`}>
              <Text as="span" className="min-w-0 flex-1 truncate text-left text-sm">
                {voice.name}
              </Text>
              {used?.id === voice.id ? <Icon as={Check} /> : null}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
    </Box>
  );
}
