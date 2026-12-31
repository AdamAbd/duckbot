import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { router, useLocalSearchParams } from "expo-router";
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "../../../../packages/ui/src/lib/rn";
import { featureSections } from "./features";
import type { GallerySection } from "./frame";
import { listSections } from "./lists";
import { primitiveSections } from "./primitives";
import { screenSections } from "./screens";

const SECTIONS: GallerySection[] = [...screenSections, ...featureSections, ...listSections, ...primitiveSections];

/**
 * Component gallery: every native component in its variants, plus the mobile-only screens.
 * Deep link a section for screenshots: `duckbot:///dev/gallery?section=chat`.
 */
export function Gallery() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const current = SECTIONS.find((s) => s.id === section);
  const open = (id?: string) => router.setParams({ section: id ?? "" });

  if (current?.bare) {
    return <View className="flex-1 bg-background">{current.render()}</View>;
  }
  if (current) {
    return (
      <SafeAreaView edges={current.footer ? ["top"] : ["top", "bottom"]} className="flex-1 bg-background">
        <View className="h-header flex-row items-center gap-2 px-2">
          <Pressable
            aria-label="Back"
            onPress={() => open()}
            className="size-9 items-center justify-center rounded-control active:bg-muted"
          >
            <ChevronLeft size={20} />
          </Pressable>
          <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-sm font-semibold text-foreground">
            {current.title}
          </Text>
        </View>
        <KeyboardAvoidingView behavior="padding" className="flex-1">
          <ScrollView contentContainerClassName="px-4 pb-10" keyboardShouldPersistTaps="handled">
            <View className="w-full max-w-mobile-content gap-6 self-center">{current.render()}</View>
          </ScrollView>
          {current.footer}
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView contentContainerClassName="items-center px-4 py-4">
        <View className="w-full max-w-mobile-content gap-6">
          <View className="gap-1">
            <Text className="font-sans text-2xl font-semibold text-foreground">Components</Text>
            <Text className="font-sans text-sm text-muted-foreground">Every native component of @duckbot/ui.</Text>
          </View>
          <View className="overflow-hidden rounded-surface border border-border bg-card">
            {SECTIONS.map((s, i) => (
              <Pressable
                key={s.id}
                onPress={() => open(s.id)}
                className={`min-h-12 flex-row items-center gap-3 px-4 py-3 active:bg-muted ${i > 0 ? "border-t border-border" : ""}`}
              >
                <Text className="min-w-0 flex-1 font-sans text-sm text-foreground">{s.title}</Text>
                <ChevronRight size={16} />
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
