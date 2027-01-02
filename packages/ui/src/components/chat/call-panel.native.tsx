import { ChevronDown, MessageSquare, Mic, MicOff, X } from "lucide-react-native";
import { useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { Icon, SafeAreaView, Text } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import { Spinner } from "../ui/spinner.native";
import type { CallPanelProps } from "./call-panel.types";

const bars = [3, 34, 7, 12, 3, 8, 18, 22, 31, 16, 4, 9, 3, 16, 36, 12, 28, 10, 4, 8, 14, 32, 10, 32, 3, 8, 3, 20];

export function CallPanel({
  name,
  character,
  state,
  thinking,
  again,
  waiting,
  approval,
  approvalInView,
  muted,
  toggleMute,
  captions,
  caption,
  toggleCaptions,
  seconds,
  end,
}: CallPanelProps) {
  const [small, setSmall] = useState(false);
  const time = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  const mute = muted ? "Unmute" : "Mute";
  const minimize = () => setSmall(true);
  const card = waiting ? approval : null;
  if (small)
    return (
      <View className="w-full gap-2">
        {waiting && !approvalInView ? (
          <ScrollView className="max-h-72" nestedScrollEnabled>
            {card}
          </ScrollView>
        ) : null}
        {captions ? <Text numberOfLines={2}>{caption}</Text> : null}
        <View className="min-h-12 flex-row items-center rounded-full border border-border bg-card px-1.5 shadow-sm">
          <Pressable
            role="button"
            accessibilityLabel={"Expand call, " + state}
            className="min-h-11 flex-1 flex-row items-center gap-3 pl-1"
            onPress={() => setSmall(false)}
          >
            <DuckAvatar character={character} size={28} />
            <Text accessibilityLiveRegion="polite" className="shrink font-medium">
              {state} · {time}
            </Text>
          </Pressable>
          <View className="size-11 items-center justify-center">
            <Button
              size="icon"
              variant={muted ? "default" : "outline"}
              aria-label={mute}
              disabled={again}
              onPress={toggleMute}
              className="rounded-full"
            >
              <Icon as={muted ? MicOff : Mic} />
            </Button>
          </View>
          <View className="size-11 items-center justify-center">
            <Button size="icon" variant="danger" aria-label="End call" onPress={end} className="rounded-full">
              <Icon as={X} />
            </Button>
          </View>
        </View>
      </View>
    );
  return (
    <Modal visible onRequestClose={minimize} statusBarTranslucent navigationBarTranslucent>
      <SafeAreaView className="flex-1 bg-background">
        <View className="px-4 pt-2">
          <Button
            aria-label="Make call small"
            variant="outline"
            size="icon-lg"
            className="size-11 rounded-full"
            onPress={minimize}
          >
            <Icon as={ChevronDown} />
          </Button>
        </View>
        <ScrollView className="flex-1" contentContainerClassName="px-4 pb-6">
          <View className={waiting ? "items-center pt-5" : "items-center pt-24"}>
            <DuckAvatar character={character} size={waiting ? 80 : 160} className={waiting ? "-my-2" : "-my-4"} />
            <Text accessibilityLiveRegion="polite" className="mt-3.5 text-center text-2xl font-semibold">
              {state}
            </Text>
            <Text className="mt-2 text-center text-muted-foreground">
              {again ? "The call stays open for a minute" : waiting ? "Tap Approve or Deny" : name + " · " + time}
            </Text>
          </View>
          <View className="mt-6">
            {waiting ? (
              card
            ) : again ? (
              <Spinner className="size-5 self-center" />
            ) : (
              <View aria-hidden className="flex-row items-center justify-center gap-[3px]">
                {bars.map((height, index) => (
                  <View
                    key={index}
                    className="w-[3px] rounded-full bg-foreground"
                    style={{
                      height: muted || thinking ? Math.max(3, Math.round(height * 0.3)) : height,
                      opacity: muted ? 0.65 : 1,
                    }}
                  />
                ))}
              </View>
            )}
          </View>
          {captions ? (
            <Text className="mt-6 text-center" accessibilityLiveRegion="polite">
              {caption}
            </Text>
          ) : null}
        </ScrollView>
        <View className="flex-row justify-center gap-6 pb-11">
          {(
            [
              [mute, muted ? MicOff : Mic, toggleMute, muted],
              ["Captions", MessageSquare, toggleCaptions, captions],
              ["End", X, end, false],
            ] as const
          ).map(([label, icon, press, selected]) => (
            <View key={label} className="w-16 items-center gap-2">
              <Button
                size="icon-lg"
                className="size-16 rounded-full"
                variant={label === "End" ? "danger" : selected ? "default" : "outline"}
                disabled={again && label === mute}
                aria-label={label === "End" ? "End call" : label}
                aria-pressed={label === "Captions" ? captions : undefined}
                onPress={press}
              >
                <Icon as={icon} className="size-5" />
              </Button>
              <Text>{label}</Text>
            </View>
          ))}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
