import { ApiError } from "@duckbot/data";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AppLogo,
  Box,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Skeleton,
  Icon,
  PLATFORM,
  Text,
  toast,
  type AppLogoName,
} from "@duckbot/ui";
import { ChevronRight, Search } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

/**
 * Enter submits a single-line field: `onKeyDown` on web, `onSubmitEditing` on native. Spread on
 * the input. (Shared screens use no `<form>`: React Native has none.)
 */
export function submitOnEnter(submit: () => void): Record<string, unknown> {
  if ((PLATFORM as string) === "native") return { onSubmitEditing: submit };
  return {
    onKeyDown: (e: { key: string; preventDefault: () => void; nativeEvent?: { isComposing?: boolean } }) => {
      if (e.key !== "Enter" || e.nativeEvent?.isComposing) return;
      e.preventDefault();
      submit();
    },
  };
}

/** Plain message from any thrown value. Server messages are short English sentences. */
export function errorMessage(error: unknown, fallback = "Something went wrong. Try again."): string {
  if (error instanceof ApiError) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** A failed action that has no field: the error shows in a Toast. */
export const showError = (error: unknown) => toast.error(errorMessage(error));

export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

/**
 * Masked, write-only Secret input (ADR 0008). The value never enters React state: the input is
 * uncontrolled, the value is read once on submit, the input is cleared, and the value goes to
 * `onSubmit` (which sends it straight to Vault). Nothing renders it back.
 */
export function SecretInput({
  label,
  placeholder = "Paste key",
  submitLabel = "Save",
  pending = false,
  error,
  autoFocus,
  minLength = 8,
  onCancel,
  blocked = false,
  onSubmit,
}: {
  label: string;
  placeholder?: string;
  submitLabel?: string;
  pending?: boolean;
  error?: string | null;
  autoFocus?: boolean;
  minLength?: number;
  onCancel?: () => void;
  blocked?: boolean;
  onSubmit: (value: string) => void;
}) {
  // The value lives in a ref (never React state) until submit, then the field remounts empty.
  const value = useRef("");
  const [generation, setGeneration] = useState(0);
  const [ready, setReady] = useState(false);
  const errorId = useId();
  const submit = () => {
    if (blocked || pending || value.current.length < minLength) return;
    const secret = value.current;
    value.current = "";
    setReady(false);
    setGeneration((g) => g + 1);
    onSubmit(secret);
  };
  return (
    <Box className={onCancel ? "flex w-full flex-col gap-4" : "flex w-full flex-row items-start gap-2"}>
      <Box className="flex min-w-0 flex-1 flex-col gap-1.5">
        <InputGroup>
          <InputGroupInput
            key={generation}
            type="password"
            name="secret"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label={label}
            placeholder={placeholder}
            autoFocus={autoFocus}
            disabled={pending}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(e: { target: { value: string } }) => {
              value.current = e.target.value;
              setReady(e.target.value.length >= minLength);
            }}
            {...submitOnEnter(submit)}
          />
        </InputGroup>
        {error ? (
          <Text id={errorId} className="text-sm text-destructive">
            {error}
          </Text>
        ) : null}
      </Box>
      <Box className={onCancel ? "flex flex-row justify-end gap-2" : "flex h-10 flex-row items-center gap-2"}>
        {onCancel ? (
          <Button variant="outline" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button disabled={!ready || blocked} loading={pending} loadingLabel="Saving…" onClick={submit}>
          {submitLabel}
        </Button>
      </Box>
    </Box>
  );
}

/**
 * Confirm a destructive action (Delete, Remove, Disconnect). The confirm button is red. A request
 * that started cannot stop, so `Cancel` and Esc wait for its answer.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pendingLabel,
  pending = false,
  disabled,
  error,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  /** For example `Removing…`. */
  pendingLabel: string;
  pending?: boolean;
  /** The action is not available. */
  disabled?: boolean;
  error?: string | null;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next: boolean) => (pending && !next ? undefined : onOpenChange(next))}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <Text className="text-sm text-destructive">{error}</Text> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="danger"
            disabled={disabled}
            loading={pending}
            loadingLabel={pendingLabel}
            onClick={(e?: { preventDefault?: () => void }) => {
              e?.preventDefault?.();
              onConfirm();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Search field with an optional count on the right (`4 models`, `3 results`). */
export function SearchField({
  value,
  onChange,
  placeholder,
  count,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  count?: string;
  label?: string;
}) {
  return (
    <InputGroup className="flex-1">
      <InputGroupAddon>
        <Icon as={Search} />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        aria-label={label ?? placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e: { target: { value: string } }) => onChange(e.target.value)}
      />
      {count ? (
        <InputGroupAddon align="inline-end">
          <InputGroupText>{count}</InputGroupText>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

/** Right side of a drill row: muted text and a chevron. */
export function Drill({ children, tone }: { children?: ReactNode; tone?: "destructive" }) {
  return (
    <Box className="flex flex-row items-center gap-1">
      {typeof children === "string" ? (
        <Text
          as="span"
          className={tone === "destructive" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
        >
          {children}
        </Text>
      ) : (
        children
      )}
      <Icon as={ChevronRight} className="size-4 text-foreground" />
    </Box>
  );
}

/** Logo or a neutral initial tile. */
export function Logo({ app, name, size = 16 }: { app: AppLogoName | null; name: string; size?: number }) {
  if (app) return <AppLogo app={app} size={size} label={name} />;
  return (
    <Box className="flex size-4 flex-row items-center justify-center">
      <Text as="span" className="text-xs font-medium text-muted-foreground">
        {name.slice(0, 1).toUpperCase()}
      </Text>
    </Box>
  );
}

/** Section legend with an optional count (`Connected 4`) and a right-side action. */
export function Legend({ children, count, action }: { children: ReactNode; count?: number; action?: ReactNode }) {
  return (
    <Box className="flex flex-row items-center justify-between gap-2">
      <Text as="h3" className="text-sm font-medium">
        {children}
        {count !== undefined ? (
          <Text as="span" className="font-normal text-muted-foreground">{` ${count}`}</Text>
        ) : null}
      </Text>
      {action}
    </Box>
  );
}

export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <Box className="flex flex-col gap-2" role="progressbar" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-14 w-full rounded-surface" />
      ))}
    </Box>
  );
}

/** Loads again. `onRetry` returns its promise, so the button can show Loading. */
export function RetryButton({ label = "Try again", onRetry }: { label?: string; onRetry: () => unknown }) {
  const [waiting, setWaiting] = useState(false);
  return (
    <Button
      variant="outline"
      loading={waiting}
      loadingLabel="Loading…"
      onClick={() => {
        setWaiting(true);
        void Promise.resolve(onRetry())
          .catch(() => undefined)
          .finally(() => setWaiting(false));
      }}
    >
      {label}
    </Button>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => unknown }) {
  return (
    <Empty className="border border-border">
      <EmptyHeader>
        <EmptyTitle>Could not load this page</EmptyTitle>
        <EmptyDescription>{errorMessage(error)}</EmptyDescription>
      </EmptyHeader>
      {onRetry ? <RetryButton onRetry={onRetry} /> : null}
    </Empty>
  );
}

export function EmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <Empty className="border border-border">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {children}
    </Empty>
  );
}
