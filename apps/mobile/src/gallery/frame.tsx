import type { ReactNode } from "react";
import { Text, View } from "react-native";

export interface GallerySection {
  id: string;
  title: string;
  /** Full-screen demos (shell, settings, auth) render without the padded column. */
  bare?: boolean;
  footer?: ReactNode;
  render: () => ReactNode;
}

/** A labelled group inside a gallery section. */
export function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Text className="font-sans text-sm font-medium text-muted-foreground">{label}</Text>
      {children}
    </View>
  );
}
