import { House, RefreshCw } from "lucide-react-native";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { useRetry } from "../../hooks/use-retry";
import { SafeAreaView, Text } from "../../lib/rn";
import { BrandMark } from "../brand/brand.native";
import { DuckAvatar } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import type { StatusLayoutProps } from "./status-layout.types";

export function StatusLayout({ status, title, description, onHome, onRetry }: StatusLayoutProps) {
  const { width } = useWindowDimensions();
  const missing = status === 404;
  const { waiting, retry } = useRetry(onRetry);
  const size = Math.min(128, Math.round(width * 0.36));
  const duck = Math.round((size * 88) / 128);
  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
        <View className="flex-row items-center gap-2 px-5 pt-5">
          <BrandMark size={32} />
          <Text className="font-medium">Duck Bot</Text>
        </View>
        <View className="grow items-center justify-center gap-6 px-5 pt-6 pb-20">
          <View className="items-center justify-center" style={{ width: size * 2.5, height: size * 1.125 }}>
            <Text
              allowFontScaling={false}
              className="font-bold"
              style={{ fontSize: size, lineHeight: size, letterSpacing: -size * 0.06, includeFontPadding: false }}
            >
              {status}
            </Text>
            <DuckAvatar
              character={missing ? "research-bot" : "code-bot"}
              size={duck}
              style={{ position: "absolute", left: "70%", bottom: 0 }}
            />
          </View>
          <View className="max-w-sm items-center gap-2">
            <Text role="heading" className="text-center text-2xl font-semibold">
              {title}
            </Text>
            <Text className="text-center text-sm leading-5 text-muted-foreground">{description}</Text>
          </View>
          <View className="flex-row flex-wrap justify-center gap-2">
            {!missing && onRetry ? (
              <Button className="h-auto min-h-11 px-4 py-2" loading={waiting} loadingLabel="Loading…" onPress={retry}>
                <RefreshCw />
                Try again
              </Button>
            ) : null}
            <Button className="h-auto min-h-11 px-4 py-2" variant={missing ? "default" : "outline"} onPress={onHome}>
              <House />
              Go home
            </Button>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
