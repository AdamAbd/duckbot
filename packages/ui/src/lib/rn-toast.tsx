/**
 * Native toast store behind `rn-sonner.ts` (Metro maps `sonner` there on Android and iOS). Same calls as web:
 * `toast()`, `toast.success/error/info/warning/loading/message`, `toast.dismiss`, `toast.promise`.
 * `Toaster` (from `@duckbot/ui`) renders the queue at the top, or at the bottom in Settings: 14 px text, surface radius.
 */
import * as React from "react";

export interface ToastItem {
  id: string | number;
  title: React.ReactNode;
  description?: React.ReactNode;
  kind: "default" | "success" | "error" | "info" | "warning" | "loading";
  duration: number;
  action?: ToastAction | undefined;
}

interface ToastAction {
  label: React.ReactNode;
  onClick: () => void;
}

interface ToastOptions {
  id?: string | number;
  description?: React.ReactNode;
  duration?: number;
  action?: ToastAction;
}

let items: ToastItem[] = [];
const listeners = new Set<(items: ToastItem[]) => void>();
let seq = 0;

function emit() {
  for (const l of listeners) l(items);
}

function show(kind: ToastItem["kind"], title: React.ReactNode, options: ToastOptions = {}): string | number {
  const id = options.id ?? ++seq;
  const item: ToastItem = {
    id,
    title,
    description: options.description,
    action: options.action,
    kind,
    duration: options.duration ?? (kind === "loading" ? Infinity : 4000),
  };
  items = [...items.filter((t) => t.id !== id), item].slice(-3);
  emit();
  if (Number.isFinite(item.duration)) setTimeout(() => dismiss(id), item.duration);
  return id;
}

function dismiss(id?: string | number) {
  items = id === undefined ? [] : items.filter((t) => t.id !== id);
  emit();
}

type ToastFn = ((title: React.ReactNode, options?: ToastOptions) => string | number) & {
  success: (title: React.ReactNode, options?: ToastOptions) => string | number;
  error: (title: React.ReactNode, options?: ToastOptions) => string | number;
  info: (title: React.ReactNode, options?: ToastOptions) => string | number;
  warning: (title: React.ReactNode, options?: ToastOptions) => string | number;
  loading: (title: React.ReactNode, options?: ToastOptions) => string | number;
  message: (title: React.ReactNode, options?: ToastOptions) => string | number;
  dismiss: (id?: string | number) => void;
  promise: <T>(
    promise: Promise<T> | (() => Promise<T>),
    msgs: {
      loading?: React.ReactNode;
      success?: React.ReactNode | ((v: T) => React.ReactNode);
      error?: React.ReactNode | ((e: unknown) => React.ReactNode);
    },
  ) => Promise<T>;
};

export const toast: ToastFn = Object.assign(
  (title: React.ReactNode, options?: ToastOptions) => show("default", title, options),
  {
    success: (t: React.ReactNode, o?: ToastOptions) => show("success", t, o),
    error: (t: React.ReactNode, o?: ToastOptions) => show("error", t, o),
    info: (t: React.ReactNode, o?: ToastOptions) => show("info", t, o),
    warning: (t: React.ReactNode, o?: ToastOptions) => show("warning", t, o),
    loading: (t: React.ReactNode, o?: ToastOptions) => show("loading", t, o),
    message: (t: React.ReactNode, o?: ToastOptions) => show("default", t, o),
    dismiss,
    promise: async <T,>(
      p: Promise<T> | (() => Promise<T>),
      msgs: {
        loading?: React.ReactNode;
        success?: React.ReactNode | ((v: T) => React.ReactNode);
        error?: React.ReactNode | ((e: unknown) => React.ReactNode);
      },
    ) => {
      const id = show("loading", msgs.loading ?? "Loading…");
      try {
        const value = await (typeof p === "function" ? p() : p);
        const s = msgs.success;
        show("success", typeof s === "function" ? s(value) : (s ?? "Done"), { id });
        return value;
      } catch (error) {
        const e = msgs.error;
        show("error", typeof e === "function" ? e(error) : (e ?? "Something went wrong"), { id });
        throw error;
      }
    },
  },
);

export function useToasts(): ToastItem[] {
  return React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
    () => items,
  );
}
