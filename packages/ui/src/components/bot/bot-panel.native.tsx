import { ChevronLeft, X } from "lucide-react-native";
import { ScrollView, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs.native";
import type { BotPanelProps, BotPanelView } from "./bot-panel.types";

/** Mobile: Bot settings is a full screen (lane M), not a 400 px side panel. Same parts and copy. */
export function BotPanel({
  bot,
  character,
  status,
  view,
  onViewChange,
  drillIn,
  onClose,
  children,
  className,
}: BotPanelProps) {
  return (
    <View aria-label={drillIn ? drillIn.title : bot} className={cn("w-full flex-1 flex-col bg-background", className)}>
      <View className="h-header shrink-0 flex-row items-center gap-2 px-4">
        {drillIn ? (
          <>
            <Button variant="ghost" size="icon-sm" aria-label="Back" onPress={drillIn.onBack}>
              <Icon as={ChevronLeft} />
            </Button>
            <Text role="heading" numberOfLines={1} className="min-w-0 flex-1 font-semibold">
              {drillIn.title}
            </Text>
          </>
        ) : (
          <View className="flex-1" />
        )}
        {onClose ? (
          <Button variant="ghost" size="icon-sm" aria-label="Close" onPress={onClose}>
            <Icon as={X} />
          </Button>
        ) : null}
      </View>
      {drillIn ? null : (
        <View className="shrink-0 flex-col items-center gap-1 px-4 pb-4">
          <DuckAvatar character={character} size={48} />
          <Text role="heading" className="mt-2 font-semibold">
            {bot}
          </Text>
          {status ? <Text className="text-center text-muted-foreground">{status}</Text> : null}
          <Tabs value={view} onValueChange={(v: string) => onViewChange?.(v as BotPanelView)} className="mt-3">
            <TabsList>
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="policy">Policy</TabsTrigger>
              <TabsTrigger value="memory">Memory</TabsTrigger>
            </TabsList>
          </Tabs>
        </View>
      )}
      <ScrollView className="min-h-0 flex-1" contentContainerClassName="px-4 pb-4" keyboardShouldPersistTaps="handled">
        <View className="w-full max-w-mobile-content flex-col gap-4 self-center">{children}</View>
      </ScrollView>
    </View>
  );
}
