import { queryKeys, useSignOut } from "@duckbot/data";
import { ActionDialog, toast, type ActionDialogProps } from "@duckbot/ui";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { LeaveGuard } from "../../navigation";
import { useOverlayNavigation } from "./navigation";

/**
 * The parameters of the address that a page belongs to: those of Settings or of the Bot Panel. A change of another
 * parameter does not close the page, so it asks nothing. `null`: the control is not in Settings or in the Bot Panel.
 */
export const UnsavedPlace = createContext<readonly string[] | null>(null);

interface OpenText {
  isUnsaved: () => boolean;
  /** True: the User agreed to lose the text, or the text is saved. */
  setReleased: (released: boolean) => void;
}
/** Each mounted place with text that is not saved. It never has the text. */
const openTexts = new Set<OpenText>();

/** The only warning before typed text goes away. */
function Question({
  open,
  title,
  description,
  confirmLabel,
  onAnswer,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onAnswer: (leave: boolean) => void;
}) {
  return (
    <ActionDialog
      danger
      open={open}
      onOpenChange={(next) => (next ? undefined : onAnswer(false))}
      title={title}
      description={description}
      primaryAction={{ label: confirmLabel, onAction: () => onAnswer(true) }}
      secondaryAction={{ label: "Keep editing", onAction: () => onAnswer(false) }}
    />
  );
}

/**
 * Asks before the User loses a change that is not saved. It covers each change of the address (×, Back, Escape, a click
 * outside, another page), and `useLogOut`. Use `leave` for a dialog that has no address. Render `question` in the page
 * or in the dialog. A change that comes back as a draft needs no question.
 */
export function useUnsaved(unsaved: boolean) {
  const nav = useOverlayNavigation();
  const names = useContext(UnsavedPlace);
  const [asking, setAsking] = useState(false);
  const answer = useRef<((leave: boolean) => void) | null>(null);
  const released = useRef(false);
  const placeOf = (pathname: string, get: (name: string) => string | null | undefined) =>
    JSON.stringify([pathname, ...(names ?? []).map((name) => get(name) ?? null)]);
  const latest = useRef({ unsaved, place: "" });
  latest.current = { unsaved, place: placeOf(nav.pathname, (name) => nav.search.get(name)) };

  const [text] = useState<OpenText>(() => ({
    isUnsaved: () => latest.current.unsaved && !released.current,
    setReleased: (next) => {
      released.current = next;
    },
  }));
  const settle = (leave: boolean) => {
    const done = answer.current;
    answer.current = null;
    setAsking(false);
    if (leave) released.current = true;
    done?.(leave);
  };
  const ask = () =>
    new Promise<boolean>((resolve) => {
      // The User started to leave a second time. Only the last one counts.
      answer.current?.(false);
      answer.current = resolve;
      setAsking(true);
    });
  const guard = useRef<LeaveGuard>(async () => true);
  guard.current = async (next) =>
    !text.isUnsaved() || placeOf(next.pathname, (name) => next.search[name]) === latest.current.place || ask();

  const register = nav.guard;
  const active = unsaved && names !== null;
  useEffect(() => {
    if (!active) return;
    // A new change after the last one was saved.
    released.current = false;
    openTexts.add(text);
    const stop = register?.((next) => guard.current(next));
    return () => {
      openTexts.delete(text);
      stop?.();
    };
  }, [active, register, text]);
  useEffect(
    () => () => {
      // The page is gone, so nothing is left to keep.
      answer.current?.(true);
      answer.current = null;
    },
    [],
  );

  return {
    /** Runs `close` now, or after the User agrees to lose the text. */
    leave: (close: () => void) => {
      if (!unsaved || released.current) return close();
      void ask().then((leave) => (leave ? close() : undefined));
    },
    /** Call it after a save, before the page closes. */
    release: () => text.setReleased(true),
    question: (
      <Question
        open={asking}
        title="Discard your changes?"
        description="Your changes are not saved."
        confirmLabel="Discard"
        onAnswer={settle}
      />
    ),
  };
}

/** A dialog with fields. ×, Escape, Back and a click outside ask first if `unsaved`. `Cancel` does not ask. */
export function FormDialog({
  unsaved,
  onClose,
  children,
  ...dialog
}: Omit<ActionDialogProps, "open" | "onOpenChange"> & { unsaved: boolean; onClose: () => void; children?: ReactNode }) {
  const { primaryAction } = dialog;
  const waiting = primaryAction?.loading ?? false;
  const { leave, release, question } = useUnsaved(unsaved && !waiting);
  const cancel = () => {
    release();
    onClose();
  };
  return (
    <ActionDialog
      {...(primaryAction ? { secondaryAction: { label: "Cancel", disabled: waiting, onAction: cancel } } : {})}
      {...dialog}
      open
      onOpenChange={(open) => (open ? undefined : leave(onClose))}
    >
      {children}
      {question}
    </ActionDialog>
  );
}

/**
 * `Log out` of each control. Sign-out deletes the text that is not saved, also the drafts of a Bot, so it asks first.
 * A message in the Composer needs no question (docs/architecture/chat.md, Drafts and Sign-out).
 */
export function useLogOut(onSignedOut: () => void) {
  const qc = useQueryClient();
  const signOut = useSignOut();
  const inFlight = useRef(false);
  const [asking, setAsking] = useState(false);
  const run = () => {
    if (inFlight.current) return;
    inFlight.current = true;
    // The new page must not ask again.
    for (const text of openTexts) text.setReleased(true);
    signOut.mutate(undefined, {
      onSettled: () => {
        inFlight.current = false;
      },
      onSuccess: onSignedOut,
      onError: () => {
        for (const text of openTexts) text.setReleased(false);
        toast.error("Could not log out. Try again.");
      },
    });
  };
  return {
    pending: signOut.isPending,
    logOut: () => {
      if (signOut.isPending) return;
      const typed = [...openTexts].some((text) => text.isUnsaved());
      if (typed || qc.getQueryCache().findAll({ queryKey: queryKeys.allDrafts }).length > 0) setAsking(true);
      else run();
    },
    question: (
      <Question
        open={asking}
        title="Log out and discard your changes?"
        description="Some of your changes are not saved."
        confirmLabel="Log out"
        onAnswer={(leave) => {
          setAsking(false);
          if (leave) run();
        }}
      />
    ),
  };
}
