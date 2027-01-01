import { ChevronLeft, X } from "lucide-react-native";
import { ScrollView, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs.native";
import type { BotPanelProps, BotPanelView } from "./bot-panel.types";

/** Mobile: the content of the Bot Panel, in a drawer. Same parts and copy as on web. */
export function BotPanel({ bot, character, view, onViewChange, drillIn, onClose, children, className }: BotPanelProps) {
  return (
    <View aria-label={drillIn ? drillIn.title : bot} className={cn("min-h-0 w-full flex-1 flex-col", className)}>
      <View className="shrink-0 flex-col gap-3 px-6 pt-2.5 pb-4">
        <View className="min-h-10 flex-row items-center gap-3">
          {drillIn ? (
            <Button variant="ghost" size="icon-sm" aria-label="Back" className="-ml-2" onPress={drillIn.onBack}>
              <Icon as={ChevronLeft} />
            </Button>
          ) : (
            <DuckAvatar character={character} size={32} />
          )}
          <Text role="heading" numberOfLines={1} className="min-w-0 flex-1 text-base font-semibold">
            {drillIn ? drillIn.title : bot}
          </Text>
          {onClose ? (
            <Button variant="ghost" size="icon-sm" aria-label="Close" onPress={onClose}>
              <Icon as={X} />
            </Button>
          ) : null}
        </View>
        {drillIn ? null : (
          <Tabs value={view} onValueChange={(v: string) => onViewChange?.(v as BotPanelView)}>
            <TabsList className="self-stretch py-[9px]">
              <TabsTrigger value="profile" className="min-h-[30px] flex-1">
                Profile
              </TabsTrigger>
              <TabsTrigger value="policy" className="min-h-[30px] flex-1">
                Policy
              </TabsTrigger>
              <TabsTrigger value="memory" className="min-h-[30px] flex-1">
                Memory
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </View>
      <ScrollView className="min-h-0 flex-1" contentContainerClassName="px-6 pb-6" keyboardShouldPersistTaps="handled">
        <View className="w-full flex-col gap-4">{children}</View>
      </ScrollView>
    </View>
  );
}
