import { Minimize2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { Box, Icon, Text } from "../ui/box.web";
import { Button } from "../ui/button.web";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog.web";
import type { OutputScrollProps, OutputWindowProps } from "./output-window.types";

export function OutputScroll({ children, lastSeq, pendingGaps }: OutputScrollProps) {
  const ref = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const track = () => {
      follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 24;
    };
    node.addEventListener("scroll", track);
    return () => node.removeEventListener("scroll", track);
  }, []);
  useEffect(() => {
    const node = ref.current;
    if (node && follow.current) node.scrollTop = node.scrollHeight;
  }, [lastSeq, pendingGaps]);
  return (
    <Box
      ref={ref}
      data-testid="run-output"
      role="region"
      aria-label="Run output"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-auto overscroll-contain bg-primary px-6 py-5 text-primary-foreground select-text dark:bg-background dark:text-foreground"
    >
      {children}
    </Box>
  );
}

export function OutputWindow({
  title,
  avatar,
  label,
  description,
  onClose,
  status,
  actions,
  children,
}: OutputWindowProps) {
  return (
    <Dialog
      open
      onOpenChange={(open: boolean) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh w-screen max-w-none flex-col gap-4 rounded-none bg-[#d4d3ce] p-3 sm:max-w-none sm:gap-5 sm:px-6 sm:py-5 dark:bg-background short-landscape:gap-3 short-landscape:pt-4 short-landscape:pb-5 short-landscape:px-4"
      >
        <Box className="flex shrink-0 flex-row items-center justify-between gap-3 short-landscape:absolute short-landscape:bottom-3 short-landscape:left-4 short-landscape:max-w-[35%]">
          <Box className="flex h-12 min-w-0 max-w-[60%] short-landscape:sr-only flex-row items-center gap-2 rounded-full bg-popover pr-4 pl-2 shadow-sm ring-1 ring-border">
            {avatar}
            <Box className="min-w-0">
              <Text className="truncate text-sm font-semibold">{label}</Text>
              <DialogDescription className="truncate text-xs">{description}</DialogDescription>
            </Box>
          </Box>
          {status}
        </Box>
        <Box className="flex min-h-0 w-full max-w-[960px] short-landscape:max-w-[620px] flex-1 flex-col self-center overflow-hidden rounded-xl bg-muted shadow-xl ring-1 ring-border">
          <Box className="relative flex h-9 short-landscape:h-6.5 shrink-0 flex-row items-center justify-center">
            <Box className="absolute left-3.5 flex flex-row gap-1.5">
              <Box className="size-2.5 rounded-full bg-foreground/20" />
              <Box className="size-2.5 rounded-full bg-foreground/20" />
              <Box className="size-2.5 rounded-full bg-foreground/20" />
            </Box>
            <DialogTitle className="text-muted-foreground">{title}</DialogTitle>
          </Box>
          {children}
        </Box>
        <Box className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 sm:pt-2 sm:pb-1 short-landscape:py-0">
          {actions}
          <Button
            variant="outline"
            size="icon"
            className="size-11 justify-self-end rounded-full shadow-lg"
            aria-label="Close"
            onClick={onClose}
          >
            <Icon as={Minimize2} className="size-4.5" />
            <Text as="span" className="sr-only">
              Close
            </Text>
          </Button>
        </Box>
      </DialogContent>
    </Dialog>
  );
}
