import { Check, Mic, TriangleAlert, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Icon, Text } from "../../lib/rn";
import { Button } from "../ui/button.native";
import type { ComposerDictation } from "./composer.types";

function Wave({ startedAt, level }: { startedAt: number; level: () => number }) {
  const [bars, setBars] = useState<number[]>([]);
  useEffect(() => {
    const timer = setInterval(() => {
      const value = level();
      setBars((old) => [...old, value].slice(-90));
    }, 100);
    return () => clearInterval(timer);
  }, [level]);
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  return (
    <>
      <View className="h-6 flex-1 flex-row items-center justify-end gap-0.5 overflow-hidden">
        {bars.map((bar, i) => (
          <View
            key={i}
            className="w-[3px] shrink-0 rounded-full bg-foreground"
            style={{ height: Math.round(3 + 18 * bar) }}
          />
        ))}
      </View>
      <Text className="text-sm tabular-nums text-muted-foreground">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </Text>
    </>
  );
}

/** Figma 21.07 L62, L64 and L65. Keep the draft available while a recording waits for a retry. */
export function DictationBar({ dictation: d }: { dictation: ComposerDictation }) {
  const cancel = (
    <Button size="icon" variant="ghost" aria-label="Discard recording" onPress={d.onCancel}>
      <Icon as={X} size={16} />
    </Button>
  );
  return (
    <View className="gap-1.5">
      {d.note ? <Text className="px-4 text-center text-xs text-muted-foreground">{d.note}</Text> : null}
      <View className="min-h-12 flex-row items-center gap-3 rounded-control border border-input bg-background px-2 shadow-md">
        {d.state === "line" ? (
          <>
            <View className="pl-1.5">
              <Icon as={d.icon === "alert" ? TriangleAlert : Mic} size={16} />
            </View>
            <Text className="flex-1 py-2 text-sm text-foreground">{d.text}</Text>
            {d.action ? (
              <Button size="sm" variant="outline" onPress={d.action.onAction}>
                <Text className="text-sm text-foreground">{d.action.label}</Text>
              </Button>
            ) : null}
            {cancel}
          </>
        ) : (
          <>
            {cancel}
            {d.state === "recording" ? (
              <>
                <Wave startedAt={d.startedAt} level={d.level} />
                <Button size="icon" aria-label="Write words" onPress={d.onDone}>
                  <Icon as={Check} size={16} className="text-primary-foreground" />
                </Button>
              </>
            ) : (
              <Text className="flex-1 text-sm text-muted-foreground">
                {d.state === "writing"
                  ? "Writing your words…"
                  : d.state === "saving"
                    ? "Saving the recording…"
                    : "Starting the microphone…"}
              </Text>
            )}
          </>
        )}
      </View>
    </View>
  );
}
