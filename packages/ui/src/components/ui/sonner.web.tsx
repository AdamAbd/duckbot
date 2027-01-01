import type * as React from "react";
import { useSyncExternalStore } from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react";

/** M8 Theme: follow the `.dark` class on <html> (set by `createDocumentTheme`). */
function subscribeDark(onChange: () => void): () => void {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined") return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const isDark = () => typeof document !== "undefined" && document.documentElement.classList.contains("dark");

/**
 * Sonner toaster. Duck Bot overrides: the app Theme (M8), 14 px title and description (Sonner
 * defaults to 13 px), `surface` radius, neutral icons. Toasts show at the top right, below the Top Bar.
 */
const OFFSET = { top: 80, right: 24 };
const NARROW_OFFSET = { top: 72 };
const Toaster = ({ ...props }: ToasterProps) => {
  const dark = useSyncExternalStore(subscribeDark, isDark, () => false);
  return (
    <Sonner
      theme={dark ? "dark" : "light"}
      className="toaster group"
      position="top-right"
      offset={OFFSET}
      mobileOffset={NARROW_OFFSET}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-surface)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast text-sm! font-sans shadow-solid-menu!",
          title: "text-sm! font-medium!",
          actionButton:
            "h-7! rounded-control! border! border-primary-border! bg-linear-to-b! from-primary-top! to-primary! px-2! text-xs! font-medium! text-primary-foreground! shadow-solid-primary!",
          description: "text-sm! text-muted-foreground!",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };

/** `toast()` from sonner, re-exported so screens import one package. */
export { toast } from "sonner";
