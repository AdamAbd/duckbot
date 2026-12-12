import { cva } from "class-variance-authority";
import { PanelLeft } from "lucide-react-native";
import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { ModalRoot, ModalSurface } from "../../lib/rn-modal";
import { Text, TextClassContext, call, cn, createBox, pressHandler, textChildren, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";
import { Input } from "./input.native";
import { Separator } from "./separator.native";
import { Skeleton } from "./skeleton.native";

interface SidebarState {
  state: "expanded" | "collapsed";
  open: boolean;
  setOpen: (open: boolean) => void;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
}
const SidebarContext = React.createContext<SidebarState | null>(null);

function useSidebar(): SidebarState {
  const ctx = React.useContext(SidebarContext);
  if (!ctx) throw new Error("useSidebar must be used within a SidebarProvider.");
  return ctx;
}

/** On phones the sidebar is always the mobile variant: a left drawer. */
function SidebarProvider({
  className,
  children,
  open,
  defaultOpen = true,
  onOpenChange,
}: BoxProps & {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: unknown;
}) {
  const [inner, setInner] = React.useState(defaultOpen);
  const [openMobile, setOpenMobile] = React.useState(false);
  const current = typeof open === "boolean" ? open : inner;
  const value = React.useMemo<SidebarState>(
    () => ({
      state: current ? "expanded" : "collapsed",
      open: current,
      setOpen: (next) => {
        setInner(next);
        call(onOpenChange, next);
      },
      openMobile,
      setOpenMobile,
      isMobile: true,
      toggleSidebar: () => setOpenMobile((o) => !o),
    }),
    [current, onOpenChange, openMobile],
  );
  return (
    <SidebarContext.Provider value={value}>
      <View className={cn("flex-1 flex-row", className)}>{children}</View>
    </SidebarContext.Provider>
  );
}

function Sidebar({
  className,
  children,
}: BoxProps & { side?: "left" | "right"; variant?: string; collapsible?: string }) {
  const { openMobile, setOpenMobile } = useSidebar();
  return (
    <ModalRoot open={openMobile} onOpenChange={setOpenMobile}>
      <ModalSurface placement="left" className={cn("w-72 bg-sidebar", className)}>
        <TextClassContext.Provider value="text-sidebar-foreground">
          <View className="flex-1">{children}</View>
        </TextClassContext.Provider>
      </ModalSurface>
    </ModalRoot>
  );
}

function SidebarTrigger({ className, onClick, onPress }: BoxProps & { onClick?: never; onPress?: never }) {
  const { toggleSidebar } = useSidebar();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Toggle Sidebar"
      className={className}
      onPress={(e: never) => {
        call(onClick, e);
        call(onPress, e);
        toggleSidebar();
      }}
    >
      <PanelLeft />
    </Button>
  );
}
function SidebarRail() {
  return null;
}
const SidebarInset = createBox("flex-1 bg-background");
function SidebarInput({ className, ...props }: BoxProps) {
  return <Input className={cn("h-8 bg-background", className)} {...props} />;
}
const SidebarHeader = createBox("gap-2 p-2");
const SidebarFooter = createBox("gap-2 p-2");
function SidebarSeparator({ className }: BoxProps) {
  return <Separator className={cn("mx-2 w-auto bg-sidebar-border", className)} />;
}
function SidebarContent({ className, children }: BoxProps) {
  return (
    <ScrollView className="flex-1" contentContainerClassName={cn("gap-2", className)}>
      {children}
    </ScrollView>
  );
}
const SidebarGroup = createBox("w-full p-2");
function SidebarGroupLabel({ className, children }: BoxProps) {
  return (
    <View className={cn("h-8 justify-center px-2", className)}>
      {textChildren(children, "text-xs font-medium text-muted-foreground")}
    </View>
  );
}
const SidebarGroupAction = createBox("absolute right-3 top-3.5 size-5 items-center justify-center rounded-control");
const SidebarGroupContent = createBox("w-full");
const SidebarMenu = createBox("w-full gap-1");
const SidebarMenuItem = createBox("relative");

const sidebarMenuButtonVariants = cva(
  "w-full flex-row items-center gap-2 overflow-hidden rounded-control px-2 py-0 active:bg-sidebar-accent",
  {
    variants: {
      variant: { default: "", outline: "border border-sidebar-border bg-background" },
      size: { default: "h-8", sm: "h-7", lg: "h-12" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function SidebarMenuButton({
  className,
  children,
  isActive,
  variant,
  size,
  onClick,
  onPress,
}: BoxProps & {
  isActive?: boolean;
  variant?: "default" | "outline";
  size?: "default" | "sm" | "lg";
  onClick?: never;
  onPress?: never;
  tooltip?: unknown;
}) {
  return (
    <Pressable
      aria-selected={isActive}
      onPress={pressHandler({ onClick, onPress })}
      className={cn(sidebarMenuButtonVariants({ variant, size }), isActive && "bg-sidebar-accent", className)}
    >
      <TextClassContext.Provider value={cn("text-sm", isActive && "font-medium")}>
        {textChildren(children)}
      </TextClassContext.Provider>
    </Pressable>
  );
}
const SidebarMenuAction = createBox("absolute right-1 top-1.5 size-5 items-center justify-center rounded-control");
function SidebarMenuBadge({ className, children }: BoxProps) {
  return (
    <View
      className={cn("absolute right-1 top-1.5 h-5 min-w-5 items-center justify-center rounded-control px-1", className)}
    >
      <Text className="text-xs font-medium">{children}</Text>
    </View>
  );
}
function SidebarMenuSkeleton({ className, showIcon = false }: BoxProps & { showIcon?: boolean }) {
  return (
    <View className={cn("h-8 flex-row items-center gap-2 rounded-control px-2", className)}>
      {showIcon ? <Skeleton className="size-4 rounded-control" /> : null}
      <Skeleton className="h-4 flex-1" />
    </View>
  );
}
const SidebarMenuSub = createBox("mx-3.5 gap-1 border-l border-sidebar-border px-2.5 py-0.5");
const SidebarMenuSubItem = createBox("relative");
function SidebarMenuSubButton({
  className,
  children,
  isActive,
  onClick,
  onPress,
}: BoxProps & { isActive?: boolean; onClick?: never; onPress?: never; size?: "sm" | "md" }) {
  return (
    <Pressable
      onPress={pressHandler({ onClick, onPress })}
      className={cn(
        "h-7 flex-row items-center gap-2 rounded-control px-2 active:bg-sidebar-accent",
        isActive && "bg-sidebar-accent",
        className,
      )}
    >
      {textChildren(children)}
    </Pressable>
  );
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
};
