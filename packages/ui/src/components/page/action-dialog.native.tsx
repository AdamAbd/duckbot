import { ScrollView, View } from "react-native";
import { Text } from "../../lib/rn";
import { ButtonAction } from "../ui/button.native";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "../ui/drawer.native";
import type { ActionDialogProps, DialogAction } from "./action-dialog.types";

function ActionButton({ action, tone }: { action: DialogAction; tone: "primary" | "secondary" | "danger" }) {
  return (
    <ButtonAction
      tone={tone}
      className="w-full"
      disabled={action.disabled ?? false}
      loading={action.loading ?? false}
      {...(action.loadingLabel ? { loadingLabel: action.loadingLabel } : {})}
      onPress={action.onAction}
    >
      {action.label}
    </ButtonAction>
  );
}

export function ActionDialog({
  open,
  onOpenChange,
  title,
  media,
  description,
  children,
  error,
  primaryAction,
  secondaryAction,
  danger = false,
}: ActionDialogProps) {
  const hasBody = Boolean(children || error);
  const locked = primaryAction?.loading ?? false;
  const change = (next: boolean) => {
    if (next || !locked) onOpenChange(next);
  };
  const second =
    secondaryAction !== undefined
      ? secondaryAction
      : primaryAction
        ? { label: "Cancel", disabled: locked, onAction: () => change(false) }
        : null;
  return (
    <Drawer open={open} onOpenChange={change}>
      <DrawerContent dismissable={!locked}>
        <DrawerHeader className="items-start gap-1">
          <View className="flex-row items-center gap-2">
            {media}
            <DrawerTitle className="shrink text-left font-semibold">{title}</DrawerTitle>
          </View>
          {description ? <DrawerDescription className="text-left">{description}</DrawerDescription> : null}
        </DrawerHeader>
        {hasBody ? (
          <ScrollView
            className="shrink grow-0"
            contentContainerClassName="gap-4 px-4 py-1"
            keyboardShouldPersistTaps="handled"
          >
            {children}
            {error ? (
              <Text role="alert" className="text-destructive">
                {error}
              </Text>
            ) : null}
          </ScrollView>
        ) : null}
        {primaryAction || second ? (
          <DrawerFooter className={hasBody ? undefined : "pt-0"}>
            {primaryAction ? <ActionButton action={primaryAction} tone={danger ? "danger" : "primary"} /> : null}
            {second ? <ActionButton action={second} tone="secondary" /> : null}
          </DrawerFooter>
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}
