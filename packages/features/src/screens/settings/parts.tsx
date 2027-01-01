import { ApiError } from "@duckbot/data";
import {
  ActionDialog,
  AppLogo,
  Box,
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  InlineEmpty,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Skeleton,
  Icon,
  Input,
  PLATFORM,
  Text,
  toast,
  useRetry,
  type AppLogoName,
} from "@duckbot/ui";
import { KeyRound, Search } from "lucide-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import { useUnsaved } from "./unsaved";

/**
 * Enter submits a single-line field: `onKeyDown` on web, `onSubmitEditing` on native. Spread on
 * the input. (Shared screens use no `<form>`: React Native has none.)
 */
export function submitOnEnter(submit: () => void): Record<string, unknown> {
  if ((PLATFORM as string) === "native") return { onSubmitEditing: submit };
  return {
    onKeyDown: (e: {
      key: string;
      repeat?: boolean;
      preventDefault: () => void;
      nativeEvent?: { isComposing?: boolean };
    }) => {
      if (e.key !== "Enter" || e.nativeEvent?.isComposing) return;
      e.preventDefault();
      // A key that the User holds down is one action.
      if (e.repeat) return;
      submit();
    },
  };
}

/** Plain message from any thrown value. Server messages are short English sentences. */
export function errorMessage(error: unknown, fallback = "Something went wrong. Try again."): string {
  if (error instanceof ApiError) return error.message || fallback;
  // `fetch` throws it without a network. Its text is different in each browser.
  if (error instanceof TypeError || (error instanceof Error && error.message.startsWith("fetch failed: java.")))
    return "Check your connection. Then try again.";
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** A failed action that has no field: the error shows in a Toast. */
export const showError = (error: unknown) => toast.error(errorMessage(error));

/** The last save of each setting, and the Toast of its failure. */
const lastSaves = new Map<string, { toast?: string | number }>();

/**
 * Saves a choice that shows at once. A failure shows one Toast with `Try again`. A newer save of the same `key`
 * closes that Toast, and an older failure does not show after it.
 */
export function saveOrToast(options: {
  key: string;
  title: string;
  description: (error: unknown) => string;
  /** `mutateAsync`: the callbacks of `mutate` do not run after Settings closes. */
  save: () => Promise<unknown>;
}): void {
  const { key, title, description, save } = options;
  const before = lastSaves.get(key);
  if (before?.toast !== undefined) toast.dismiss(before.toast);
  const now: { toast?: string | number } = {};
  lastSaves.set(key, now);
  save().catch((error: unknown) => {
    if (lastSaves.get(key) !== now) return;
    now.toast = toast.error(title, {
      description: description(error),
      action: { label: "Try again", onClick: () => saveOrToast(options) },
    });
  });
}

export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

/** The shortest value that can be a key. */
const MIN_SECRET = 8;

/**
 * Write-only Secret value for a form (ADR 0008): kept in a ref, never in React state. The input
 * remounts empty after `take()`.
 */
export function useMaskedValue() {
  const value = useRef("");
  const [generation, setGeneration] = useState(0);
  const [ready, setReady] = useState(false);
  const [typed, setTyped] = useState(false);
  return {
    ready,
    /** The field has text. The User loses it when the page closes: a Secret is never a draft. */
    typed,
    generation,
    onChange(next: string) {
      value.current = next;
      setReady(next.length >= MIN_SECRET);
      setTyped(next !== "");
    },
    /** The value stays in the field, for a password that the User can correct. */
    read: () => value.current,
    take(): string | null {
      const secret = value.current;
      if (secret.length < MIN_SECRET) return null;
      value.current = "";
      setReady(false);
      setTyped(false);
      setGeneration((g) => g + 1);
      return secret;
    },
  };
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
  onSubmit,
}: {
  label: string;
  placeholder?: string;
  submitLabel?: string;
  pending?: boolean;
  error?: string | null;
  autoFocus?: boolean;
  onSubmit: (value: string) => void;
}) {
  const masked = useMaskedValue();
  const { question } = useUnsaved(masked.typed);
  const errorId = useId();
  const submit = () => {
    if (pending) return;
    const secret = masked.take();
    if (secret) onSubmit(secret);
  };
  return (
    <Box className="flex w-full flex-row items-start gap-2">
      <Box className="flex min-w-0 flex-1 flex-col gap-1.5">
        <InputGroup>
          <InputGroupInput
            key={masked.generation}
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
            onChange={(e: { target: { value: string } }) => masked.onChange(e.target.value)}
            {...submitOnEnter(submit)}
          />
        </InputGroup>
        {error ? (
          <Text id={errorId} className="text-sm text-destructive">
            {error}
          </Text>
        ) : null}
      </Box>
      <Box className="my-1 flex flex-row gap-2">
        <Button disabled={!masked.ready} loading={pending} loadingLabel="Saving…" onClick={submit}>
          {submitLabel}
        </Button>
      </Box>
      {question}
    </Box>
  );
}

/** The masked, uncontrolled input of `useMaskedValue`. */
export function MaskedField({
  keyIcon,
  id,
  label,
  placeholder = "Paste value",
  autoComplete = "off",
  masked,
  autoFocus,
  disabled,
  error,
  onEnter,
}: {
  id: string;
  label: string;
  placeholder?: string;
  /** For a password of the User. A Secret has none. */
  autoComplete?: "off" | "current-password" | "new-password";
  keyIcon?: boolean;
  masked: ReturnType<typeof useMaskedValue>;
  autoFocus?: boolean;
  disabled?: boolean;
  error?: string | null;
  onEnter: () => void;
}) {
  // A new input is empty, so forget the value of the last one. For example, the dialog became a drawer.
  const clear = useEffectEvent(() => masked.onChange(""));
  useEffect(() => clear(), []);
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} className={(PLATFORM as string) === "web" ? "text-foreground" : undefined}>
        {label}
      </FieldLabel>
      <InputGroup>
        {keyIcon ? (
          <InputGroupAddon>
            <Icon as={KeyRound} />
          </InputGroupAddon>
        ) : null}
        <InputGroupInput
          key={masked.generation}
          className={
            (PLATFORM as string) === "web" ? (keyIcon ? "text-sm! text-foreground" : "text-foreground") : undefined
          }
          id={id}
          type="password"
          autoComplete={autoComplete}
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          autoFocus={autoFocus}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e: { target: { value: string } }) => masked.onChange(e.target.value)}
          {...submitOnEnter(onEnter)}
        />
      </InputGroup>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

/** A text field with its label. Its error is below it, in the place of `hint`, and the text stays. */
export function TextField({
  id,
  label,
  name = label,
  value,
  placeholder,
  error,
  hint,
  autoFocus,
  inputMode,
  action,
  leading,
  onChange,
  onBlur,
  onEnter,
}: {
  id: string;
  label: string;
  /** Name for a screen reader. Default: the label. */
  name?: string;
  value: string;
  placeholder?: string;
  error?: string | null;
  hint?: string;
  autoFocus?: boolean;
  inputMode?: "url" | "email";
  /** A button beside the field. */
  action?: ReactNode;
  leading?: ReactNode;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onEnter?: () => void;
}) {
  const Control = leading ? InputGroupInput : Input;
  const input = (
    <Control
      id={id}
      aria-label={name}
      autoFocus={autoFocus}
      inputMode={inputMode}
      value={value}
      placeholder={placeholder}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      onChange={(e: { target: { value: string } }) => onChange(e.target.value)}
      onBlur={onBlur}
      {...(onEnter ? submitOnEnter(onEnter) : {})}
    />
  );
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {leading ? (
        <InputGroup>
          <InputGroupAddon>{leading}</InputGroupAddon>
          {input}
        </InputGroup>
      ) : action ? (
        <Box className="flex flex-row items-center gap-2">
          {input}
          {action}
        </Box>
      ) : (
        input
      )}
      {error ? (
        <FieldError id={`${id}-error`}>{error}</FieldError>
      ) : hint ? (
        <FieldDescription>{hint}</FieldDescription>
      ) : null}
    </Field>
  );
}

/** Confirm an action that deletes, removes or disconnects something. Its button is red. */
export function ConfirmDialog({
  wide = false,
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
  wide?: boolean;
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
    <ActionDialog
      wide={wide}
      danger
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      error={error}
      primaryAction={{
        label: confirmLabel,
        disabled,
        loading: pending,
        loadingLabel: pendingLabel,
        onAction: onConfirm,
      }}
    />
  );
}

/** Search field with an optional count on the right (`4 models`, `3 results`). */
export function SearchField({
  value,
  onChange,
  placeholder,
  count,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  count?: string;
  label?: string;
  className?: string;
}) {
  return (
    <InputGroup className={className ? `flex-1 ${className}` : "flex-1"}>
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
export function RetryButton({
  label = "Try again",
  variant = "outline",
  onRetry,
}: {
  label?: string;
  variant?: "default" | "outline";
  onRetry: () => unknown;
}) {
  const { waiting, retry } = useRetry(onRetry);
  return (
    <Button variant={variant} loading={waiting} loadingLabel="Loading…" onClick={retry}>
      {label}
    </Button>
  );
}

type Loading = Pick<UseQueryResult, "data" | "error" | "isError" | "isPaused" | "refetch">;

/** No data, and no request that can bring it. Without a network, a first request waits and has no error. */
export const failedToLoad = (query: Pick<Loading, "data" | "isError" | "isPaused">) =>
  query.data === undefined && (query.isError || query.isPaused);

/**
 * A page that does not have all its data: placeholders, or one error. Show it only while `data` is absent. After a
 * failed refresh, the page keeps its last data.
 */
export function NotReady({ queries, rows }: { queries: readonly Loading[]; rows?: number }) {
  const failed = queries.filter(failedToLoad);
  if (!failed[0]) return <LoadingRows rows={rows} />;
  return <ErrorState error={failed[0].error} onRetry={() => Promise.all(failed.map((q) => q.refetch()))} />;
}

/** A failed save that has no field. The page shows the saved choice again. */
export function SaveError({
  children,
  retryLabel,
  retryName,
  pending,
  onRetry,
}: {
  children: string;
  retryLabel?: string;
  /** Name of the button for a screen reader. */
  retryName?: string;
  pending?: boolean;
  onRetry: () => void;
}) {
  return (
    <Box role="alert" className="flex flex-row flex-wrap items-center gap-2">
      <Text className="text-sm text-destructive">{children}</Text>
      <Button
        variant="outline"
        size="sm"
        aria-label={retryName}
        loading={pending}
        loadingLabel="Retrying…"
        onClick={onRetry}
      >
        {retryLabel ?? "Try again"}
      </Button>
    </Box>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => unknown }) {
  return (
    <InlineEmpty
      title="Could not load this page"
      description={error ? errorMessage(error) : "Check your connection. Then try again."}
    >
      {onRetry ? <RetryButton onRetry={onRetry} /> : null}
    </InlineEmpty>
  );
}
