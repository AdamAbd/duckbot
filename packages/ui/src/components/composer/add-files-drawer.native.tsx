import { Camera, Folder, Image } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Icon, Text } from "../../lib/rn";
import { Drawer, DrawerContent, DrawerTitle } from "../ui/drawer.native";
import type { AttachSource } from "./composer.types";

const SOURCES = [
  { from: "photos", label: "Photos", icon: Image },
  { from: "camera", label: "Camera", icon: Camera },
  { from: "files", label: "Files", icon: Folder },
] as const satisfies { from: AttachSource; label: string; icon: unknown }[];

/** Mobile (L44): the drawer of `+` in the Composer. */
export function AddFilesDrawer({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (from: AttachSource) => void;
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <View className="gap-4 p-6">
          <DrawerTitle className="font-semibold">Add files</DrawerTitle>
          <View className="flex-row gap-2">
            {SOURCES.map(({ from, label, icon }) => (
              <Pressable
                key={from}
                aria-label={label}
                className="h-24 flex-1 items-center justify-center gap-2 rounded-2xl border border-border bg-subtle"
                onPress={() => {
                  onOpenChange(false);
                  onPick(from);
                }}
              >
                <Icon as={icon} className="size-6" />
                <Text className="font-medium">{label}</Text>
              </Pressable>
            ))}
          </View>
          <Text className="text-xs text-muted-foreground">Up to 4 files, 5 MB each</Text>
        </View>
      </DrawerContent>
    </Drawer>
  );
}
