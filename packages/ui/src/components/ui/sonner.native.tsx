import { CircleCheck, Info, OctagonX, TriangleAlert } from "lucide-react-native";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COLOR, Text, cn, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";
import { toast, useToasts, type ToastItem } from "../../lib/rn-toast";

function KindIcon({ kind }: { kind: ToastItem["kind"] }) {
  const color = kind === "error" ? COLOR.destructive : COLOR.foreground;
  if (kind === "success") return <CircleCheck size={16} color={color} />;
  if (kind === "error") return <OctagonX size={16} color={color} />;
  if (kind === "warning") return <TriangleAlert size={16} color={color} />;
  if (kind === "info") return <Info size={16} color={color} />;
  if (kind === "loading") return <ActivityIndicator size={16} color={COLOR.mutedForeground} />;
  return null;
}

/** Toast host. Mount once near the root; `toast()` from `sonner` works the same on native. */
function Toaster({ className, position }: BoxProps & { position?: string }) {
  const list = useToasts();
  const insets = useSafeAreaInsets();
  const bottom = position?.startsWith("bottom");
  if (list.length === 0) return null;
  return (
    <View
      pointerEvents="box-none"
      className={cn("absolute inset-x-0 items-center gap-2 px-4", bottom ? "bottom-0" : "top-0", className)}
      style={bottom ? { paddingBottom: insets.bottom + 8 } : { paddingTop: insets.top + 56 + 8 }}
    >
      {list.map((t) => (
        <Pressable
          key={t.id}
          onPress={() => toast.dismiss(t.id)}
          className="w-full max-w-mobile-content flex-row items-start gap-2 rounded-surface border border-border bg-popover p-4 shadow-solid-menu"
        >
          <KindIcon kind={t.kind} />
          <View className="flex-1 gap-0.5">
            {typeof t.title === "string" ? <Text className="font-medium">{t.title}</Text> : t.title}
            {t.description ? (
              typeof t.description === "string" ? (
                <Text className="text-muted-foreground">{t.description}</Text>
              ) : (
                t.description
              )
            ) : null}
          </View>
          {t.action ? (
            <Button
              size="xs"
              className="self-center px-2"
              onPress={() => {
                t.action?.onClick();
                toast.dismiss(t.id);
              }}
            >
              <Text className="text-xs">{t.action.label}</Text>
            </Button>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

export { Toaster };

/** `toast()` with the sonner API (native implementation). */
export { toast } from "../../lib/rn-toast";
