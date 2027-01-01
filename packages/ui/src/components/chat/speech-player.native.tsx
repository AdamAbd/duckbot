import { Pause, Play, TriangleAlert, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Icon, Text } from "../../lib/rn";
import { Button } from "../ui/button.native";
import { Progress } from "../ui/progress.native";
import { Spinner } from "../ui/spinner.native";
import { speechClock, speechPercent, type SpeechPlayerProps } from "./speech-player.types";

function Position({ playing, position }: { playing: boolean; position: SpeechPlayerProps["position"] }) {
  const [, paint] = useState(0);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => paint((n) => n + 1), 250);
    return () => clearInterval(timer);
  }, [playing]);
  const now = position();
  return (
    <View className="min-w-0 flex-1 gap-1.5">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="font-medium">AI voice</Text>
        <Text className="text-muted-foreground">{`${speechClock(now.at)} / ${speechClock(now.length)}`}</Text>
      </View>
      <Progress value={speechPercent(now)} />
    </View>
  );
}

/** Read aloud on a phone (Figma 21.07 L61). */
export function SpeechPlayer({
  state,
  note,
  problem,
  position,
  speed,
  disabled = false,
  onToggle,
  onSpeed,
  onRetry,
  onChoose,
  onClose,
}: SpeechPlayerProps) {
  return (
    <View className="w-full gap-1.5">
      {note ? <Text className="px-4 text-center text-xs text-muted-foreground">{note}</Text> : null}
      <View
        aria-label="Read aloud"
        className="min-h-12 w-full flex-row items-center gap-2.5 rounded-full border border-input bg-background px-2"
      >
        {state === "failed" ? (
          <>
            <Icon as={TriangleAlert} size={16} />
            <Text role="alert" className="min-w-0 flex-1">
              {problem}
            </Text>
            {onRetry ? (
              <Button variant="outline" size="sm" onPress={onRetry}>
                Try again
              </Button>
            ) : null}
            {onChoose ? (
              <Button variant="outline" size="sm" onPress={onChoose}>
                Choose Model
              </Button>
            ) : null}
          </>
        ) : (
          <>
            {state === "loading" ? (
              <Spinner />
            ) : (
              <Button
                size="icon"
                className="rounded-full"
                aria-label={state === "playing" ? "Pause" : "Play"}
                disabled={disabled}
                onPress={onToggle}
              >
                <Icon as={state === "playing" ? Pause : Play} className="text-primary-foreground" />
              </Button>
            )}
            {state === "loading" ? (
              <Text className="flex-1 font-medium">AI voice</Text>
            ) : (
              <Position playing={state === "playing"} position={position} />
            )}
            <Button
              variant="outline"
              size="sm"
              className="rounded-full px-1.5"
              aria-label={`Speed ${speed}×`}
              onPress={onSpeed}
            >
              {`${speed}×`}
            </Button>
          </>
        )}
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Close" onPress={onClose}>
          <Icon as={X} />
        </Button>
      </View>
    </View>
  );
}
