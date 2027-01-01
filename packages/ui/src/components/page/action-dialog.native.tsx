import { ScrollView, View } from "react-native";
import { ChevronLeft, X } from "lucide-react-native";
import { Text, Icon } from "../../lib/rn";
import { Button, ButtonAction } from "../ui/button.native";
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
  onBack,
  onClose,
  media,
  illustration,
  footerLink,
  description,
  children,
  error,
  primaryAction,
  secondaryAction,
  danger = false,
}: ActionDialogProps) {
  const hasBody = Boolean(children || error);
  const locked = !!primaryAction?.loading && !primaryAction.cancelWhileLoading;
  const change = (next: boolean) => {
    if (next || !locked) onOpenChange(next);
  };
  const second =
    secondaryAction !== undefined
      ? secondaryAction
      : primaryAction
        ? { label: "Cancel", disabled: locked, onAction: () => change(false) }
        : null;
  const heading = <DrawerTitle className="shrink text-left font-semibold">{title}</DrawerTitle>;
  const detail = description ? <DrawerDescription className="text-left">{description}</DrawerDescription> : null;
  const header = (
    <DrawerHeader
      className={
        illustration ? "items-start gap-1 pb-0" : onClose ? "items-start gap-1 pt-1 pb-3" : "items-start gap-1"
      }
    >
      {illustration ? <View className="mb-3 w-full">{illustration}</View> : null}
      <View className={media ? "w-full flex-row items-center gap-3" : "w-full flex-row items-center gap-2"}>
        {onBack ? (
          <Button size="icon-lg" variant="outline" aria-label="Back" onPress={onBack}>
            <Icon as={ChevronLeft} />
          </Button>
        ) : null}
        {media}
        {media ? (
          <View className="min-w-0 flex-1">
            {heading}
            {detail}
          </View>
        ) : (
          heading
        )}
        {onClose ? (
          <Button
            className="ml-auto"
            size="icon-lg"
            variant="outline"
            aria-label="Close"
            disabled={locked}
            onPress={onClose}
          >
            <Icon as={X} />
          </Button>
        ) : null}
      </View>
      {media ? null : detail}
    </DrawerHeader>
  );
  return (
    <Drawer open={open} onOpenChange={change}>
      <DrawerContent dismissable={!locked}>
        {illustration && hasBody ? null : header}
        {hasBody ? (
          <ScrollView
            className="shrink grow-0"
            contentContainerClassName={primaryAction || second ? "gap-4 px-4" : "gap-4 px-4 pb-4"}
            keyboardShouldPersistTaps="handled"
          >
            {illustration ? <View className="-mx-4">{header}</View> : null}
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
            {footerLink}
          </DrawerFooter>
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}
